"""
Test Suite: CreditRegistry Nigeria AutoCred API v8 Integration
Validates:
- Base URL normalization (stripping /index.html from Live Swagger URL)
- Server-side credential configuration and Opticom AutoCred v8 settings
- Live AutoCred v8 Login -> FindSummary -> correlated GetReport203 -> Logout flow
- SMARTScore (100-999), PerformingAccounts, DelinquentAccounts, ClosedAccounts, ScoreFactors normalization
- Missing Agent Password graceful PERMISSION_REQUIRED guidance & NO_HIT handling
- End-to-end case pull, FinancialEngine policy flags, guarantor pull, and CAM embedding
"""
import uuid
from unittest.mock import MagicMock, patch
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.main import app
from app.database import SessionLocal
from app.core.config_manager import ConfigManager
from app.models import (
    Customer, Application, CreditCase, CaseState,
    KYCCheck, FinancialAssessment, AuditEvent
)
from app.integrations.credit_registry_adapter import (
    CreditRegistryAdapter,
    normalize_creditregistry_base_url,
)
from app.integrations.vertex_ai_service import VertexAICamService

client = TestClient(app)


@pytest.fixture
def db_session():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _create_case(db: Session, bvn: str, existing_debt: float = 50_000.0, guarantor_bvn: str = "22446688001"):
    uid = uuid.uuid4().hex[:8]
    cust = Customer(
        name=f"CreditRegistry Test Obligor {uid}",
        email=f"cr_{uid}@opticomfinance.com",
        phone="08030001122",
        bvn=bvn,
        customer_type="CORPORATE"
    )
    db.add(cust)
    db.commit()

    app_rec = Application(
        customer_id=cust.id,
        amount=8_000_000.0,
        tenor=12,
        currency="NGN",
        purpose="Working Capital Expansion",
        applicant_type="SME",
        raw_payload={
            "guarantor_name": "Chukwudi Eze",
            "guarantor_bvn": guarantor_bvn,
            "guarantor_phone": "+2348039998877"
        }
    )
    db.add(app_rec)
    db.commit()

    case = CreditCase(
        case_number=f"OFL-CR-{uid.upper()}",
        application_id=app_rec.id,
        state=CaseState.ANALYST_REVIEW.value,
        revision=1
    )
    db.add(case)
    db.commit()

    fa = FinancialAssessment(
        case_id=case.id,
        formula_version="v2.0-opticom-cam-deterministic",
        input_snapshot={
            "requested_amount": 8_000_000.0,
            "tenor_months": 12,
            "applicant_type": "SME",
            "verified_monthly_income": 3_500_000.0,
            "existing_monthly_debt": existing_debt,
            "estimated_monthly_expenses": 600_000.0,
            "collateral_value": 12_000_000.0
        },
        calculated_ratios={"dsr": 0.25, "dscr": 3.5},
        policy_flags=[],
        performed_by="Initial Test Assessment"
    )
    db.add(fa)
    db.commit()
    db.refresh(case)
    return case, cust, app_rec


def _cleanup_case(db: Session, case_id: str, app_id: str, cust_id: str):
    try:
        db.query(AuditEvent).filter(AuditEvent.correlation_id.like("OFL-CR-%")).delete(synchronize_session=False)
        db.query(FinancialAssessment).filter(FinancialAssessment.case_id == case_id).delete()
        db.query(KYCCheck).filter(KYCCheck.case_id == case_id).delete()
        db.query(CreditCase).filter(CreditCase.id == case_id).delete()
        db.query(Application).filter(Application.id == app_id).delete()
        db.query(Customer).filter(Customer.id == cust_id).delete()
        db.commit()
    except Exception:
        db.rollback()


def test_base_url_normalization_and_defaults():
    assert (
        normalize_creditregistry_base_url("https://api.creditregistry.com/nigeria/AutoCred/live/v8/index.html")
        == "https://api.creditregistry.com/nigeria/AutoCred/live/v8"
    )
    assert (
        normalize_creditregistry_base_url("https://api.creditregistry.com/nigeria/AutoCred/live/v8/")
        == "https://api.creditregistry.com/nigeria/AutoCred/live/v8"
    )
    db = SessionLocal()
    try:
        cfg = ConfigManager.get_config_value(db, "CREDIT_BUREAU_CONFIG") or {}
        assert cfg.get("creditregistry_id_mode") == "correlated"
        assert cfg.get("creditregistry_product") == 203
    finally:
        db.close()


def test_credit_registry_missing_password_returns_action_required(db_session: Session):
    case, cust, app_rec = _create_case(db_session, bvn="22334455667")
    try:
        cr_cfg = {
            "provider": "CREDIT_REGISTRY",
            "sandbox_mode": False,
            "creditregistry_base_url": "https://api.creditregistry.com/nigeria/AutoCred/live/v8/index.html",
            "creditregistry_subscriber_id": "test-subscriber-id",
            "creditregistry_email": "agent@example.invalid",
            "creditregistry_password": "",
            "min_acceptable_score": 600,
            "max_delinquency_days_allowed": 30,
            "auto_pull_guarantor": True,
        }
        with patch("app.core.config_manager.ConfigManager.get_config_value", return_value=cr_cfg), \
             patch("app.integrations.credit_registry_adapter.settings.CREDITREGISTRY_PASSWORD", ""):
            res = client.post(
                f"/api/v1/cases/{case.id}/credit-bureau/pull",
                json={"consent_confirmed": True, "force_refresh": True}
            )
            assert res.status_code == 200
            body = res.json()
            assert body["provider"] == "CREDIT_REGISTRY"
            assert body["status"] == "PERMISSION_REQUIRED"
            assert "server-side" in body["bureau_report"]["action_required"]
    finally:
        _cleanup_case(db_session, case.id, app_rec.id, cust.id)


def test_credit_registry_live_login_search_report_and_fallback(db_session: Session):
    case, cust, app_rec = _create_case(db_session, bvn="22334455667", guarantor_bvn="22998877665")
    try:
        cr_cfg = {
            "provider": "CREDIT_REGISTRY",
            "sandbox_mode": False,
            "creditregistry_base_url": "https://api.creditregistry.com/nigeria/AutoCred/live/v8/index.html",
            "creditregistry_subscriber_id": "test-subscriber-id",
            "creditregistry_email": "agent@example.invalid",
            "creditregistry_password": "secret-cr-password",
            "creditregistry_product": 203,
            "creditregistry_enquiry_reason": "PersonalLoan",
            "creditregistry_history_months": 84,
            "creditregistry_id_mode": "correlated",
            "creditregistry_min_relevance": 80,
            "creditregistry_max_records": 10,
            "min_acceptable_score": 600,
            "max_delinquency_days_allowed": 30,
            "auto_pull_guarantor": True,
        }

        def _make_res(status_code: int, payload: dict):
            m = MagicMock()
            m.status_code = status_code
            m.content = b"{}"
            m.json.return_value = payload
            return m

        called_urls = []

        def _fake_post(url, json=None, **kwargs):
            called_urls.append((url, json))
            if url.endswith("/api/Login"):
                assert json["SubscriberID"] == "test-subscriber-id"
                assert json["EmailAddress"] == "agent@example.invalid"
                assert json["Password"] == "secret-cr-password"
                return _make_res(200, {"Success": True, "SessionCode": "SESS-OPT-999"})
            if url.endswith("/api/FindSummary"):
                assert json["SessionCode"] == "SESS-OPT-999"
                return _make_res(200, {
                    "Success": True,
                    "TransactionID": "CR-FIND-001",
                    "SearchResult": [{"Relevance": 100, "RegistryID": "REG-NG-777", "CorrelationID": "CORR-NG-777", "Name": "OPTICOM BORROWER LTD"}]
                })
            if url.endswith("/api/GetReport203"):
                assert json["CustomerRegistryIDList"] == ["CORR-NG-777"]
                assert json["EnquiryReason"] == "PersonalLoan"
                assert json["HistoryLengthInMonths"] == 84
                return _make_res(200, {
                    "Success": True,
                    "TransactionID": "CR-RPT-8881",
                    "SMARTScores": [{"RegistryID": "REG-NG-777", "GenericScore": 762, "PopulationSegment": "Thick"}],
                    "ScoreFactors": [{"ScoreFactorType": "Repayment", "ScoreFactorNarrative": "Zero delinquencies in last 24 months"}],
                    "AccountData": {
                        "PerformingAccounts": [
                            {
                                "CreditorName": "Zenith Bank Plc",
                                "Account_Type_Description": "Commercial Term Loan",
                                "Credit_Limit": 12_000_000.0,
                                "Balance": 3_600_000.0,
                                "Minimum_Installment": 320_000.0,
                                "Date_Opened": "2025-01-15T00:00:00",
                                "Account_Status": "Performing"
                            }
                        ],
                        "DelinquentAccounts": [],
                        "ClosedAccounts": [
                            {
                                "CreditorName": "GTBank Plc",
                                "Account_Type_Description": "Overdraft",
                                "Credit_Limit": 5_000_000.0,
                                "Balance": 0.0,
                                "Date_Opened": "2023-05-10T00:00:00",
                                "Account_Status": "Closed"
                            }
                        ]
                    },
                    "Inquiries": [{"Subscriber": "Opticom Finance Limited"}]
                })
            if url.endswith("/api/Logout"):
                return _make_res(200, {"Success": True})
            raise AssertionError(f"Unexpected URL: {url}")

        with patch("app.core.config_manager.ConfigManager.get_config_value", return_value=cr_cfg), \
             patch("app.integrations.credit_registry_adapter.httpx.Client") as mock_client_cls:
            mock_client_cls.return_value.__enter__.return_value.post.side_effect = _fake_post

            res = client.post(
                f"/api/v1/cases/{case.id}/credit-bureau/pull",
                json={"consent_confirmed": True, "guarantor_consent_confirmed": True, "force_refresh": True, "actor": "Credit Analyst"}
            )
            assert res.status_code == 200
            data = res.json()
            assert data["provider"] == "CREDIT_REGISTRY"
            assert data["status"] == "PASSED"
            rep = data["bureau_report"]
            assert rep["mode"] == "LIVE_CREDIT_REGISTRY_V8"
            assert rep["bureau_provider"] == "CreditRegistry Nigeria (AutoCred v8)"
            assert rep["score"] == 762
            assert rep["score_scale"] == 999
            assert rep["score_band"] == "PRIME"
            assert rep["summary"]["total_outstanding_balance"] == 3_600_000.0
            assert rep["summary"]["total_active_loans"] == 1
            assert rep["summary"]["total_closed_loans"] == 1
            assert rep["guarantor_bureau"]["checked"] is True
            assert rep["guarantor_bureau"]["score"] == 762

            # Verify CAM embeds CreditRegistry SMARTScore cleanly
            db_session.expire_all()
            refreshed_case = db_session.query(CreditCase).filter(CreditCase.id == case.id).first()
            latest_fa = (
                db_session.query(FinancialAssessment)
                .filter(FinancialAssessment.case_id == case.id)
                .order_by(FinancialAssessment.created_at.desc())
                .first()
            )
            cam = VertexAICamService.build_opticom_cam_template_data(refreshed_case, latest_fa, actor="Analyst")
            assert cam["credit_checks"]["bureau_score"] == 762
            assert cam["credit_checks"]["bureau_score_scale"] == 999
            assert "CreditRegistry" in cam["credit_checks"]["promoter_search"]

        # Verify Logout was executed in cleanup
        assert any(u.endswith("/api/Logout") for u, _ in called_urls)
    finally:
        _cleanup_case(db_session, case.id, app_rec.id, cust.id)


def test_credit_registry_delinquency_flagging_in_sandbox(db_session: Session):
    case, cust, app_rec = _create_case(db_session, bvn="99911223344", existing_debt=10_000.0, guarantor_bvn="22446688001")
    try:
        cr_cfg = {
            "provider": "CREDIT_REGISTRY",
            "sandbox_mode": True,
            "min_acceptable_score": 600,
            "max_delinquency_days_allowed": 30,
            "auto_pull_guarantor": True,
        }
        with patch("app.core.config_manager.ConfigManager.get_config_value", return_value=cr_cfg):
            res = client.post(
                f"/api/v1/cases/{case.id}/credit-bureau/pull",
                json={"consent_confirmed": True, "actor": "Credit Analyst"}
            )
            assert res.status_code == 200
            data = res.json()
            assert data["provider"] == "CREDIT_REGISTRY"
            assert data["status"] == "FLAGGED"
            assert data["bureau_report"]["score"] == 485
            flag_codes = {f["code"] for f in data["financial_assessment"]["policy_flags"]}
            assert "LOW_BUREAU_SCORE" in flag_codes
            assert "ACTIVE_NPL_OR_ARREARS" in flag_codes
            assert "UNDISCLOSED_BUREAU_DEBT" in flag_codes
    finally:
        _cleanup_case(db_session, case.id, app_rec.id, cust.id)


def test_credit_registry_connection_check_logs_in_and_out_without_bvn(db_session: Session):
    calls = []

    class FakeResponse:
        status_code = 200
        content = b"{}"

        def __init__(self, payload):
            self.payload = payload
            self.content = b"{}"

        def json(self):
            return self.payload

    def fake_post(url, json):
        calls.append((url, json))
        if url.endswith("/api/Login"):
            return FakeResponse({"Success": True, "SessionCode": "session-secret", "TransactionID": "CR-TX-1"})
        if url.endswith("/api/Logout"):
            return FakeResponse({"Success": True})
        raise AssertionError(f"Unexpected CreditRegistry endpoint: {url}")

    config = {
        "creditregistry_base_url": "https://api.creditregistry.com/nigeria/AutoCred/live/v8",
        "creditregistry_subscriber_id": "test-subscriber",
        "creditregistry_email": "bureau-test@example.invalid",
        "creditregistry_password": "test-password",
    }
    with patch("app.core.config_manager.ConfigManager.get_config_value", return_value=config), \
         patch("app.integrations.credit_registry_adapter.GCPSecretManagerService.get_secret", side_effect=lambda _name, default: default), \
         patch("app.integrations.credit_registry_adapter.httpx.Client") as mock_client_cls:
        mock_client_cls.return_value.__enter__.return_value.post.side_effect = fake_post
        result = CreditRegistryAdapter.test_connection(db_session)

    assert result["success"] is True
    assert result["status"] == "CONNECTED"
    assert result["transaction_id"] == "CR-TX-1"
    assert "session-secret" not in str(result)
    assert [url.rsplit("/", 1)[-1] for url, _ in calls] == ["Login", "Logout"]
    assert "CustomerQuery" not in calls[0][1]
