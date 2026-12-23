"""Isolated N3m loan lifecycle smoke test through CAM and servicing."""
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.v1.cam_router import VertexAICamService
from app.database import Base, get_db
from app.main import app
from app.models import CAMVersion, CaseState, ConditionItem, CreditCase, LoanPerformance
from app.core.config_manager import ConfigManager


def test_3m_application_to_post_disbursement_monitoring():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    session_factory = sessionmaker(bind=engine)
    db = session_factory()
    app.dependency_overrides[get_db] = lambda: db
    client = TestClient(app, raise_server_exceptions=False)

    def fake_cam_draft(db, credit_case, financial_assessment, actor):
        cam = CAMVersion(
            case_id=credit_case.id,
            version=1,
            source_snapshot={"financial_assessment_id": financial_assessment.id},
            executive_summary="Isolated lifecycle smoke test CAM.",
            recommendation="SUBJECT_TO_APPROVAL",
            validation_status="DRAFT",
        )
        db.add(cam)
        db.flush()
        return cam

    try:
        with patch("app.integrations.youverify_adapter.settings.MOCK_YOUVERIFY_SANDBOX", True), \
             patch.object(VertexAICamService, "generate_draft_cam", side_effect=fake_cam_draft):
            intake = client.post("/api/v1/intake/direct", json={
                "applicant_name": "Lifecycle Test Borrower Ltd",
                "applicant_type": "SME",
                "email": "lifecycle.borrower@example.invalid",
                "phone": "08000000000",
                "bvn": "22334455667",
                "amount": 3_000_000,
                "tenor_months": 12,
                "purpose": "Working capital facility lifecycle test",
                "facility_type": "Working Capital",
                "monthly_income": 1_000_000,
                "existing_monthly_debt": 100_000,
                "estimated_monthly_expenses": 200_000,
                "collateral_description": "Commercial equipment",
                "collateral_value": 5_000_000,
            })
            assert intake.status_code == 201, intake.text
            case_id = intake.json()["case_id"]
            assert intake.json()["state"] == CaseState.KYC_PENDING.value

            kyc = client.post(f"/api/v1/cases/{case_id}/kyc/verify")
            assert kyc.status_code == 200, kyc.text
            assert kyc.json()["status"] == "PASSED"
            db.expire_all()
            credit_case = db.query(CreditCase).filter(CreditCase.id == case_id).one()
            assert credit_case.state == CaseState.ANALYST_REVIEW.value

            bureau_cfg = ConfigManager.get_config_value(db, "CREDIT_BUREAU_CONFIG") or {}
            bureau_cfg.update({"provider": "CREDIT_REGISTRY", "sandbox_mode": True, "auto_pull_guarantor": False})
            ConfigManager.update_configuration(db, "CREDIT_BUREAU_CONFIG", bureau_cfg, actor="E2E Test")
            bureau = client.post(f"/api/v1/cases/{case_id}/credit-bureau/pull", json={
                "consent_confirmed": True,
                "force_refresh": True,
                "actor": "Credit Analyst",
            })
            assert bureau.status_code == 200, bureau.text
            assert bureau.json()["bureau_report"]["bureau_provider"].startswith("CreditRegistry")
            assert bureau.json()["bureau_report"]["score"] == 748

            cam = client.post(f"/api/v1/cases/{case_id}/cam/generate", params={"actor": "Credit Analyst"})
            assert cam.status_code == 201, cam.text
            assert cam.json()["version"] == 1

            approvals = [
                ("ANALYST", "RECOMMEND_APPROVE", []),
                ("HEAD_OF_BD", "APPROVE", []),
                ("HRM", "RECOMMEND_APPROVE", []),
                ("MD", "APPROVE", ["Signed facility agreement"]),
            ]
            for role, decision, conditions in approvals:
                response = client.post(f"/api/v1/cases/{case_id}/approval", json={
                    "actor": f"E2E {role}",
                    "role": role,
                    "decision": decision,
                    "comments": "Isolated lifecycle scenario approval.",
                    "conditions_mandated": conditions,
                })
                assert response.status_code == 200, f"{role}: {response.text}"

            db.expire_all()
            credit_case = db.query(CreditCase).filter(CreditCase.id == case_id).one()
            assert credit_case.state == CaseState.OFFER_PENDING.value

            offer = client.post(f"/api/v1/cases/{case_id}/offer", json={
                "approved_amount": 3_000_000,
                "tenor_months": 12,
                "interest_rate_pct": 28,
            })
            assert offer.status_code == 200, offer.text
            accepted = client.post(f"/api/v1/cases/{case_id}/offer/action", json={
                "action": "ACCEPT",
                "acceptance_evidence": "Isolated digital acceptance for lifecycle test.",
            })
            assert accepted.status_code == 200, accepted.text

            conditions = db.query(ConditionItem).filter(ConditionItem.case_id == case_id).all()
            assert conditions, "Final approval should create the mandated condition precedent."
            for condition in conditions:
                resolved = client.put(f"/api/v1/cases/{case_id}/conditions/{condition.id}", json={
                    "status": "SATISFIED",
                    "evidence_ref": "E2E-TEST-EVIDENCE",
                    "verified_by": "E2E Operations",
                })
                assert resolved.status_code == 200, resolved.text

            disbursement = client.post(f"/api/v1/cases/{case_id}/treasury/confirm", json={
                "amount": 3_000_000,
                "disbursement_reference": "E2E-3M-DISBURSEMENT",
                "confirmation_evidence": "Treasury manually confirmed transfer in isolated test.",
                "actor": "E2E Treasury",
            })
            assert disbursement.status_code == 200, disbursement.text
            db.expire_all()
            credit_case = db.query(CreditCase).filter(CreditCase.id == case_id).one()
            assert credit_case.state == CaseState.DISBURSED_MONITORING.value

            performance = db.query(LoanPerformance).filter(LoanPerformance.case_id == case_id).one_or_none()
            assert performance is not None
            dossier = client.get(f"/api/v1/telemetry/loan-performance/{case_id}")
            assert dossier.status_code == 200, dossier.text
            assert dossier.json()["disbursed_principal"] == 3_000_000

            monitored = client.post(f"/api/v1/telemetry/loan-performance/{case_id}/monitoring-note", json={
                "note_type": "CALL_LOG",
                "note": "Borrower contacted for first-cycle repayment monitoring.",
                "actor": "E2E Monitoring",
                "role": "ANALYST",
            })
            assert monitored.status_code == 200, monitored.text

    finally:
        app.dependency_overrides.clear()
        db.close()
        engine.dispose()
