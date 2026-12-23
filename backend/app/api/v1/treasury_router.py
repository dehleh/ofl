"""Manual Treasury confirmation and activation of post-disbursement monitoring."""
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ...core.loan_performance_engine import LoanPerformanceEngine
from ...core.state_machine import TransitionService
from ...database import get_db
from ...models import CaseState, CreditCase, Disbursement, Offer
from ...schemas.schemas import TreasuryDisbursementRequest

router = APIRouter(prefix="/cases/{case_id}/treasury", tags=["Treasury Disbursement"])


@router.get("/packet")
def get_treasury_disbursement_packet(case_id: str, db: Session = Depends(get_db)):
    """Return the approved terms and condition status for the manual payment step."""
    credit_case = db.query(CreditCase).filter(
        (CreditCase.id == case_id) | (CreditCase.case_number == case_id)
    ).first()
    if not credit_case:
        raise HTTPException(status_code=404, detail="Case not found.")

    offer = db.query(Offer).filter(
        Offer.case_id == credit_case.id,
        Offer.status == "ACCEPTED"
    ).order_by(Offer.issued_at.desc()).first()
    return {
        "case_number": credit_case.case_number,
        "borrower_name": credit_case.application.customer.name,
        "approved_amount": offer.approved_amount if offer else credit_case.application.amount,
        "tenor_months": offer.tenor_months if offer else credit_case.application.tenor,
        "ready_for_disbursement": credit_case.state == CaseState.READY_FOR_DISBURSEMENT.value,
    }


@router.post("/confirm")
def confirm_manual_disbursement(
    case_id: str,
    payload: Optional[TreasuryDisbursementRequest] = None,
    db: Session = Depends(get_db),
):
    """Record that Treasury has manually disbursed funds, then start monitoring."""
    credit_case = db.query(CreditCase).filter(
        (CreditCase.id == case_id) | (CreditCase.case_number == case_id)
    ).first()
    if not credit_case:
        raise HTTPException(status_code=404, detail="Case not found.")

    if credit_case.state == CaseState.DISBURSED_MONITORING.value:
        existing = db.query(Disbursement).filter(
            Disbursement.case_id == credit_case.id,
            Disbursement.status.in_(["CONFIRMED", "RECONCILED"]),
        ).first()
        return {
            "message": "Disbursement is already recorded and monitoring is active.",
            "disbursement_id": existing.id if existing else None,
            "case_state": credit_case.state,
        }

    if credit_case.state != CaseState.READY_FOR_DISBURSEMENT.value:
        raise HTTPException(
            status_code=409,
            detail=f"Manual disbursement can only be confirmed when the case is Ready for Disbursement (current state: {credit_case.state}).",
        )

    req = payload or TreasuryDisbursementRequest()
    accepted_offer = db.query(Offer).filter(
        Offer.case_id == credit_case.id,
        Offer.status == "ACCEPTED",
    ).order_by(Offer.issued_at.desc()).first()
    approved_amount = float(accepted_offer.approved_amount if accepted_offer else credit_case.application.amount)
    amount = float(req.amount or approved_amount)
    if amount <= 0 or amount > approved_amount:
        raise HTTPException(status_code=422, detail="Disbursed amount must be greater than zero and cannot exceed the accepted facility amount.")

    reference = req.disbursement_reference or req.nav_reference
    if reference:
        duplicate = db.query(Disbursement).filter(Disbursement.nav_reference == reference).first()
        if duplicate:
            raise HTTPException(status_code=409, detail="Disbursement reference has already been recorded.")
    else:
        reference = f"OFL-DISB-{credit_case.case_number}-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}"

    disbursement = Disbursement(
        case_id=credit_case.id,
        amount=amount,
        nav_reference=reference,
        status="CONFIRMED",
        confirmation_evidence=req.confirmation_evidence or "Manual Treasury confirmation recorded in OFL.",
        recorded_by=req.actor or "Treasury Officer",
    )
    db.add(disbursement)
    db.flush()

    # Prepare the monitoring schedule in the same transaction as the confirmation.
    LoanPerformanceEngine.initialize_loan_performance(credit_case, db)
    ok, message = TransitionService.execute_transition(
        db=db,
        credit_case=credit_case,
        to_state=CaseState.DISBURSED_MONITORING.value,
        actor=req.actor or "Treasury Officer",
        role="TREASURY",
        reason=f"Manual disbursement confirmed under reference {reference}; post-disbursement monitoring started.",
        details={"disbursement_reference": reference, "amount": amount},
    )
    if not ok:
        db.rollback()
        raise HTTPException(status_code=409, detail=message)

    db.refresh(disbursement)
    return {
        "message": "Manual disbursement recorded. Post-disbursement monitoring is now active.",
        "disbursement_id": disbursement.id,
        "disbursement_reference": reference,
        "amount": amount,
        "case_state": credit_case.state,
    }
