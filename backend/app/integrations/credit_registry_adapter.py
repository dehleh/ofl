"""
CreditRegistry Nigeria AutoCred API v8 Integration Adapter
----------------------------------------------------------
Direct integration for Opticom Finance House's primary credit bureau provider:
  Base URL:      https://api.creditregistry.com/nigeria/AutoCred/live/v8

Flow:
  1. POST /api/Login         -> obtain short-lived SessionCode
  2. POST /api/FindSummary   -> resolve the best correlated match by 11-digit BVN
  3. POST /api/GetReport203  -> fetch AccountData + SMARTScore + ScoreFactors + PDF summary
  4. POST /api/Logout        -> clean session teardown in finally block
"""
import logging
import re
from typing import Any, Dict, List, Optional, Tuple
import httpx

from ..config import settings
from ..database import generate_uuid, utc_now
from ..core.config_manager import ConfigManager
from .secret_manager_service import GCPSecretManagerService

logger = logging.getLogger("ofl.credit_registry")


def _safe_float(val: Any, default: float = 0.0) -> float:
    if val is None or isinstance(val, bool):
        return default
    if isinstance(val, (int, float)):
        return float(val)
    cleaned = str(val).replace(",", "").replace("₦", "").replace("NGN", "").strip()
    if not cleaned:
        return default
    try:
        return float(cleaned)
    except ValueError:
        return default


def _safe_int(val: Any, default: Optional[int] = 0) -> Optional[int]:
    if val is None or isinstance(val, bool):
        return default
    if isinstance(val, (int, float)):
        return int(val)
    cleaned = str(val).replace(",", "").strip()
    if not cleaned:
        return default
    try:
        return int(float(cleaned))
    except ValueError:
        return default


def normalize_creditregistry_base_url(url: Optional[str]) -> str:
    """
    Normalizes either the Swagger index URL
    (https://api.creditregistry.com/nigeria/AutoCred/live/v8/index.html)
    or bare API root URL into the clean AutoCred v8 API base URL.
    """
    raw = (url or settings.CREDITREGISTRY_API_URL or "https://api.creditregistry.com/nigeria/AutoCred/live/v8").strip()
    raw = re.sub(r"/index\.html/?$", "", raw, flags=re.IGNORECASE)
    raw = re.sub(r"/swagger.*$", "", raw, flags=re.IGNORECASE)
    return raw.rstrip("/")


class CreditRegistryAdapter:
    """
    Production client & normalizer for CreditRegistry Nigeria AutoCred API v8.
    Outputs Opticom's canonical bureau report dictionary consumed by
    FinancialEngine, CaseWorkspace, and VertexAICamService.
    """

    VALID_ENQUIRY_REASONS = {
        "KYCCheck",
        "PersonalLoan",
        "MicroLoan",
        "NanoLoan",
        "BusinessCredit",
        "CreditCardApplication",
        "CreditReportOrderByOwner",
        "Dispute",
        "BankAccountApplication",
        "OverdraftAccountApplication",
        "AutoLoanOrLease",
        "MortgageCredit",
        "EmploymentApplication",
        "EquipmentLoanOrLease",
        "ApplianceCredit",
        "ExistingAccountMonitoring",
        "LineLimitReview",
        "HirePurchase",
        "Insurance",
        "MarketingOffer",
        "ApartmentRental",
        "CommercialPropertyRental",
        "RegulatoryRequest",
        "TelecomService",
        "UtilityService",
        "SalaryAdvance",
        "DebtConsolidation",
        "StudentLoan",
        "HomeEquityLoan",
        "Search",
    }

    @classmethod
    def test_connection(cls, db) -> Dict[str, Any]:
        """Validate saved AutoCred credentials with Login/Logout only; never submit a BVN."""
        config = ConfigManager.get_config_value(db, "CREDIT_BUREAU_CONFIG") or {}
        base_url = normalize_creditregistry_base_url(
            config.get("creditregistry_base_url") or settings.CREDITREGISTRY_API_URL
        )
        subscriber_id = (
            GCPSecretManagerService.get_secret("CRED_REG_SUBID", settings.CREDITREGISTRY_SUBSCRIBER_ID)
            or config.get("creditregistry_subscriber_id")
            or settings.CREDITREGISTRY_SUBSCRIBER_ID
            or ""
        ).strip()
        email = (
            GCPSecretManagerService.get_secret("CRED_REG_EMAIL", settings.CREDITREGISTRY_EMAIL)
            or config.get("creditregistry_email")
            or settings.CREDITREGISTRY_EMAIL
            or ""
        ).strip()
        password = (
            GCPSecretManagerService.get_secret("CRED_REG_PWD", settings.CREDITREGISTRY_PASSWORD)
            or config.get("creditregistry_password")
            or settings.CREDITREGISTRY_PASSWORD
            or ""
        ).strip()

        if not subscriber_id or not email or not password:
            return {
                "success": False,
                "status": "NOT_CONFIGURED",
                "message": "CreditRegistry subscriber ID, agent email, and password must be saved before testing.",
            }

        session_code = None
        transaction_id = None
        try:
            with httpx.Client(timeout=20.0) as client:
                response = client.post(
                    f"{base_url}/api/Login",
                    json={"EmailAddress": email, "SubscriberID": subscriber_id, "Password": password},
                )
                body = response.json() if response.content else {}
                transaction_id = body.get("TransactionID")
                session_code = body.get("SessionCode") if body.get("Success") else None
                if response.status_code in (200, 201) and body.get("Success") and session_code:
                    return {
                        "success": True,
                        "status": "CONNECTED",
                        "message": "CreditRegistry login succeeded. No applicant lookup was made.",
                        "transaction_id": transaction_id,
                    }

                provider_message = " ".join(str(item) for item in (body.get("Errors") or []))
                provider_message = f"{provider_message} {body.get('InfoMessage') or ''} {body.get('Message') or ''}".lower()
                if any(word in provider_message for word in ("password", "credential", "subscriber", "email", "unauthorized")):
                    message = "CreditRegistry rejected the login. Check the saved subscriber ID, agent email, and password."
                else:
                    message = f"CreditRegistry login failed with HTTP {response.status_code}."
                return {
                    "success": False,
                    "status": "LOGIN_FAILED",
                    "message": f"CreditRegistry login failed: {message}",
                    "transaction_id": transaction_id,
                    "status_code": response.status_code,
                }
        except (httpx.RequestError, ValueError) as exc:
            return {
                "success": False,
                "status": "CONNECTION_FAILED",
                "message": f"CreditRegistry connection test could not complete: {type(exc).__name__}.",
            }
        finally:
            if session_code:
                try:
                    with httpx.Client(timeout=8.0) as client:
                        client.post(f"{base_url}/api/Logout", json={"SessionCode": session_code})
                except httpx.RequestError:
                    logger.warning("CreditRegistry logout failed after connection test.")

    @staticmethod
    def score_band(score: Optional[int]) -> str:
        if score is None:
            return "NO_HIT"
        if score >= 750:
            return "PRIME"
        if score >= 650:
            return "GOOD"
        if score >= 550:
            return "FAIR"
        return "SUBPRIME"

    @classmethod
    def normalize_enquiry_reason(cls, reason: Optional[str]) -> str:
        val = (reason or settings.CREDITREGISTRY_ENQUIRY_REASON or "PersonalLoan").strip()
        if val in cls.VALID_ENQUIRY_REASONS:
            return val
        mapping = {
            "borrower_existing_credit": "BusinessCredit",
            "credit_underwriting": "BusinessCredit",
            "kyc": "KYCCheck",
            "personal": "PersonalLoan",
            "business": "BusinessCredit",
        }
        return mapping.get(val.lower(), settings.CREDITREGISTRY_ENQUIRY_REASON or "PersonalLoan")

    @staticmethod
    def _extract_dpd(acc: Dict[str, Any], is_delinquent_bucket: bool = False) -> int:
        for key in ("Days_Overdue", "DaysOverdue", "DaysInArrears", "MaxDaysOverdue"):
            if acc.get(key) is not None:
                parsed = _safe_int(acc.get(key), default=None)
                if parsed is not None:
                    return max(0, parsed)

        status_text = " ".join(
            str(acc.get(k) or "")
            for k in ("Account_Status", "Delinquency_Statements", "Legal_Status", "PaymentProfile")
        )
        m = re.search(r"(\d+)\s*\+?\s*(?:dpd|days?)", status_text, flags=re.IGNORECASE)
        if m:
            return int(m.group(1))

        lower = status_text.lower()
        if "lost" in lower or "written off" in lower or "write-off" in lower:
            return 180
        if "doubtful" in lower:
            return 120
        if "substandard" in lower or "delinquent" in lower or "past due" in lower or is_delinquent_bucket:
            return 60
        return 0

    @classmethod
    def _normalize_accounts(
        cls,
        raw_list: List[Dict[str, Any]],
        default_status: str,
        is_delinquent_bucket: bool = False
    ) -> Tuple[List[Dict[str, Any]], float, int]:
        accounts: List[Dict[str, Any]] = []
        est_monthly_debt = 0.0
        max_dpd = 0

        for acc in raw_list or []:
            bal = _safe_float(acc.get("Balance") or acc.get("Current_Balance") or acc.get("Outstanding_Balance"))
            orig = _safe_float(acc.get("Credit_Limit") or acc.get("Original_Amount") or acc.get("Loan_Amount"))
            pmt = _safe_float(acc.get("Minimum_Installment") or acc.get("Payment") or acc.get("Installment_Amount"))
            dpd = cls._extract_dpd(acc, is_delinquent_bucket=is_delinquent_bucket)
            overdue_amt = _safe_float(acc.get("Amount_Overdue") or acc.get("Overdue_Balance") or acc.get("Past_Due_Amount"))
            if is_delinquent_bucket and overdue_amt == 0.0 and bal > 0:
                overdue_amt = bal

            status_val = str(
                acc.get("Account_Status")
                or acc.get("Legal_Status")
                or default_status
            ).strip() or default_status

            if bal > 0 and pmt == 0.0 and default_status != "Closed":
                pmt = round(bal / 12.0, 2)

            if default_status != "Closed" and (
                bal > 0 or "performing" in status_val.lower() or "active" in status_val.lower() or is_delinquent_bucket
            ):
                est_monthly_debt += pmt

            max_dpd = max(max_dpd, dpd)

            accounts.append({
                "institution": (
                    acc.get("CreditorName")
                    or acc.get("SubscriberName")
                    or acc.get("Creditor_Registry_ID")
                    or "Reporting Credit Institution"
                ),
                "facility_type": (
                    acc.get("Account_Type_Description")
                    or acc.get("Account_Type")
                    or acc.get("Purpose")
                    or "Commercial / Consumer Credit"
                ),
                "loan_amount": round(orig, 2),
                "effective_date": str(acc.get("Date_Opened") or acc.get("Date_First_Reported") or "N/A")[:10],
                "expiry_date": str(acc.get("Account_Status_Date") or acc.get("Term") or "N/A")[:10],
                "repayment_amount": round(pmt, 2),
                "outstanding_balance": round(bal, 2),
                "overdue_balance": round(overdue_amt, 2),
                "days_overdue": dpd,
                "status": status_val,
            })

        return accounts, round(est_monthly_debt, 2), max_dpd

    @classmethod
    def normalize_report_response(
        cls,
        raw_payload: Dict[str, Any],
        bvn: str,
        subject_name: Optional[str] = None,
        registry_id: Optional[str] = None,
        correlation_id: Optional[str] = None,
        id_mode: str = "correlated"
    ) -> Dict[str, Any]:
        """
        Normalizes CreditRegistry AutoCred v8 structured report JSON
        into Opticom's canonical bureau report dictionary.
        """
        account_data = raw_payload.get("AccountData") or {}
        performing_raw = account_data.get("PerformingAccounts") or []
        delinquent_raw = account_data.get("DelinquentAccounts") or []
        written_off_raw = account_data.get("WrittenOffAccounts") or []
        closed_raw = account_data.get("ClosedAccounts") or []

        perf_accounts, perf_pmt, perf_dpd = cls._normalize_accounts(performing_raw, "Performing", False)
        delinq_accounts, delinq_pmt, delinq_dpd = cls._normalize_accounts(delinquent_raw, "Delinquent", True)
        wo_accounts, wo_pmt, wo_dpd = cls._normalize_accounts(written_off_raw, "Written Off", True)
        closed_accounts, _, _ = cls._normalize_accounts(closed_raw, "Closed", False)

        all_accounts = delinq_accounts + wo_accounts + perf_accounts + closed_accounts
        active_accounts = delinq_accounts + wo_accounts + perf_accounts

        total_outstanding = round(sum(a["outstanding_balance"] for a in active_accounts), 2)
        total_overdue = round(sum(a["overdue_balance"] for a in (delinq_accounts + wo_accounts + perf_accounts)), 2)
        est_monthly_debt = round(perf_pmt + delinq_pmt + wo_pmt, 2)
        max_dpd = max(perf_dpd, delinq_dpd, wo_dpd, 0)

        smart_scores = raw_payload.get("SMARTScores") or raw_payload.get("SMARTScore") or []
        if isinstance(smart_scores, dict):
            smart_scores = [smart_scores]

        score_entry = smart_scores[0] if smart_scores else {}
        raw_score = (
            score_entry.get("GenericScore")
            or score_entry.get("Score")
            or score_entry.get("SMARTScore")
            or raw_payload.get("GenericScore")
        )
        score = _safe_int(raw_score, default=None)
        pop_segment = score_entry.get("PopulationSegment") or ("Thick" if score and score >= 100 else "Thin")

        raw_factors = raw_payload.get("ScoreFactors") or []
        factors: List[str] = []
        for f in raw_factors:
            if isinstance(f, dict):
                narrative = f.get("ScoreFactorNarrative") or f.get("Description") or f.get("ScoreFactorType")
                if narrative:
                    factors.append(str(narrative))
            elif isinstance(f, str) and f.strip():
                factors.append(f.strip())

        inquiries = raw_payload.get("Inquiries") or raw_payload.get("Enquiries") or []
        provider_reports = raw_payload.get("Reports") or []
        provider_pdf = next(
            (item for item in provider_reports if isinstance(item, dict) and item.get("PDFContent")),
            None
        )

        worst_status = "00 - Performing (Zero Arrears)"
        if wo_accounts:
            worst_status = f"Written Off / Loss ({max_dpd} DPD)"
        elif delinq_accounts or total_overdue > 0:
            worst_status = f"Delinquent / Past Due ({max_dpd} DPD)"
        elif not all_accounts:
            worst_status = "No Active Tradelines"

        band = cls.score_band(score)
        grading = (
            f"SMARTScore {band} ({pop_segment} File)"
            if score is not None
            else f"Thin File / No Hit ({pop_segment})"
        )

        return {
            "mode": "LIVE_CREDIT_REGISTRY_V8",
            "bureau_provider": "CreditRegistry Nigeria (AutoCred v8)",
            "score_scale": 999,
            "report_reference": raw_payload.get("TransactionID") or f"CR-NG-{generate_uuid()[:8].upper()}",
            "transaction_id": raw_payload.get("TransactionID"),
            "registry_id": registry_id or score_entry.get("RegistryID"),
            "correlation_id": correlation_id,
            "report_id_mode": id_mode,
            "provider_report_metadata": {
                "report_no": provider_pdf.get("ReportNo") if provider_pdf else None,
                "file_name": provider_pdf.get("FileName") if provider_pdf else None,
                "pdf_available": bool(provider_pdf)
            },
            "_provider_pdf_content": provider_pdf.get("PDFContent") if provider_pdf else None,
            "report_date": utc_now().isoformat(),
            "subject": {
                "name": subject_name or "Verified Obligor",
                "bvn": bvn,
                "dob": None
            },
            "score": score,
            "score_band": band,
            "risk_grading": grading,
            "factors": factors,
            "summary": {
                "total_active_loans": len(active_accounts),
                "total_closed_loans": len(closed_accounts),
                "total_outstanding_balance": total_outstanding,
                "total_overdue_balance": total_overdue,
                "worst_delinquency_status": worst_status,
                "max_days_overdue": max_dpd,
                "estimated_monthly_bureau_debt": est_monthly_debt,
                "inquiries_last_90_days": len(inquiries)
            },
            "accounts": all_accounts,
            "enquiries": inquiries
        }

    @classmethod
    def _build_sandbox_report(
        cls,
        bvn: str,
        subject_name: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Deterministic CreditRegistry AutoCred v8 UAT Simulator:
        - '999*': Subprime SMARTScore 485 + Delinquent NPL facility
        - '888*': Fair SMARTScore 615 + Heavy undisclosed monthly obligations
        - Default: Prime SMARTScore 748 + clean repayment history
        """
        clean_bvn = (bvn or "").strip()
        if clean_bvn.startswith("999"):
            raw_mock = {
                "TransactionID": f"CR-TXN-SBX-{generate_uuid()[:6].upper()}",
                "SMARTScores": [{"RegistryID": f"CR-{clean_bvn[:8]}", "GenericScore": 485, "PopulationSegment": "Thick"}],
                "ScoreFactors": [
                    {"ScoreFactorType": "Delinquency", "ScoreFactorNarrative": "Active delinquent loan obligation exceeding 120 days past due"},
                    {"ScoreFactorType": "Inquiries", "ScoreFactorNarrative": "Multiple recent credit applications in 90 days"}
                ],
                "AccountData": {
                    "DelinquentAccounts": [
                        {
                            "CreditorName": "Access Bank Plc",
                            "Account_Type_Description": "Working Capital Overdraft",
                            "Credit_Limit": 5_000_000.0,
                            "Balance": 2_400_000.0,
                            "Amount_Overdue": 1_850_000.0,
                            "Minimum_Installment": 450_000.0,
                            "Days_Overdue": 120,
                            "Date_Opened": "2024-04-12",
                            "Account_Status": "Non-Performing / Doubtful (120 DPD)"
                        }
                    ],
                    "ClosedAccounts": [
                        {
                            "CreditorName": "Fidelity Bank Plc",
                            "Account_Type_Description": "Term Loan",
                            "Credit_Limit": 3_000_000.0,
                            "Balance": 0.0,
                            "Date_Opened": "2022-01-10",
                            "Account_Status": "Closed"
                        }
                    ]
                },
                "Inquiries": [{"Date": "2026-11-15", "Subscriber": "Peer Lender Microfinance"}]
            }
        elif clean_bvn.startswith("888"):
            raw_mock = {
                "TransactionID": f"CR-TXN-SBX-{generate_uuid()[:6].upper()}",
                "SMARTScores": [{"RegistryID": f"CR-{clean_bvn[:8]}", "GenericScore": 615, "PopulationSegment": "Thick"}],
                "ScoreFactors": [{"ScoreFactorType": "Utilization", "ScoreFactorNarrative": "Elevated active facility debt burden across banks"}],
                "AccountData": {
                    "PerformingAccounts": [
                        {
                            "CreditorName": "Zenith Bank Plc",
                            "Account_Type_Description": "Asset Lease Facility",
                            "Credit_Limit": 9_500_000.0,
                            "Balance": 6_400_000.0,
                            "Minimum_Installment": 620_000.0,
                            "Date_Opened": "2025-02-01",
                            "Account_Status": "Performing"
                        }
                    ]
                },
                "Inquiries": []
            }
        else:
            raw_mock = {
                "TransactionID": f"CR-TXN-SBX-{generate_uuid()[:6].upper()}",
                "SMARTScores": [{"RegistryID": f"CR-{clean_bvn[:8]}", "GenericScore": 748, "PopulationSegment": "Thick"}],
                "ScoreFactors": [{"ScoreFactorType": "History", "ScoreFactorNarrative": "Consistent zero-arrears repayment track record on CreditRegistry"}],
                "AccountData": {
                    "PerformingAccounts": [
                        {
                            "CreditorName": "United Bank for Africa (UBA)",
                            "Account_Type_Description": "Commercial Working Capital Line",
                            "Credit_Limit": 15_000_000.0,
                            "Balance": 3_120_000.0,
                            "Minimum_Installment": 185_000.0,
                            "Date_Opened": "2024-06-15",
                            "Account_Status": "Performing"
                        }
                    ],
                    "ClosedAccounts": [
                        {
                            "CreditorName": "Stanbic IBTC Bank",
                            "Account_Type_Description": "Fleet Asset Finance",
                            "Credit_Limit": 12_000_000.0,
                            "Balance": 0.0,
                            "Date_Opened": "2023-03-01",
                            "Account_Status": "Closed / Liquidated"
                        }
                    ]
                },
                "Inquiries": []
            }

        normalized = cls.normalize_report_response(raw_mock, clean_bvn, subject_name, registry_id=f"CR-{clean_bvn[:8]}")
        normalized["mode"] = "SANDBOX_CREDIT_REGISTRY_V8"
        normalized["bureau_provider"] = "CreditRegistry Nigeria (AutoCred v8 Sandbox)"
        return normalized

    @classmethod
    def fetch_subject_report(
        cls,
        bvn: str,
        subject_name: Optional[str],
        sandbox_mode: bool,
        base_url: Optional[str] = None,
        subscriber_id: Optional[str] = None,
        email: Optional[str] = None,
        password: Optional[str] = None,
        product: int = 0,
        enquiry_reason: Optional[str] = None,
        history_months: int = 0,
        id_mode: Optional[str] = None,
        min_relevance: Optional[int] = None,
        max_records: Optional[int] = None
    ) -> Tuple[str, Dict[str, Any]]:
        """
        Executes a CreditRegistry AutoCred v8 lookup for a single individual (by 11-digit BVN).
        Returns (outcome, report_dict) where outcome in {'OK', 'NO_HIT', 'PERMISSION_REQUIRED', 'FAILED'}.
        """
        clean_bvn = (bvn or "").strip()
        if not clean_bvn or len(clean_bvn) not in (10, 11) or not clean_bvn.isdigit():
            return "FAILED", {
                "error": f"Valid 11-digit BVN is required for CreditRegistry lookup (received '{bvn}').",
                "retryable": False
            }

        is_test_trigger = clean_bvn.startswith("999") or clean_bvn.startswith("888") or clean_bvn.startswith("000")
        if clean_bvn.startswith("000"):
            return "FAILED", {
                "error": "Simulated CreditRegistry AutoCred v8 gateway timeout.",
                "retryable": True,
                "mode": "SANDBOX_CREDIT_REGISTRY_V8"
            }

        if sandbox_mode or is_test_trigger:
            return "OK", cls._build_sandbox_report(clean_bvn, subject_name)

        eff_sub_id = (
            GCPSecretManagerService.get_secret("CRED_REG_SUBID", settings.CREDITREGISTRY_SUBSCRIBER_ID)
            or subscriber_id or settings.CREDITREGISTRY_SUBSCRIBER_ID or ""
        ).strip()
        eff_email = (
            GCPSecretManagerService.get_secret("CRED_REG_EMAIL", settings.CREDITREGISTRY_EMAIL)
            or email or settings.CREDITREGISTRY_EMAIL or ""
        ).strip()
        eff_password = (
            GCPSecretManagerService.get_secret("CRED_REG_PWD", settings.CREDITREGISTRY_PASSWORD)
            or password or settings.CREDITREGISTRY_PASSWORD or ""
        ).strip()
        eff_product = int(product or settings.CREDITREGISTRY_PRODUCT or 203)
        eff_base_url = normalize_creditregistry_base_url(base_url)
        eff_reason = cls.normalize_enquiry_reason(enquiry_reason or settings.CREDITREGISTRY_ENQUIRY_REASON)
        eff_history_months = max(1, int(history_months or settings.CREDITREGISTRY_HISTORY_MONTHS or 84))
        eff_min_relevance = max(0, min(100, int(settings.CREDITREGISTRY_MIN_RELEVANCE if min_relevance is None else min_relevance)))
        eff_max_records = max(1, int(settings.CREDITREGISTRY_MAX_RECORDS if max_records is None else max_records))
        eff_id_mode = (id_mode or settings.CREDITREGISTRY_ID_MODE or "correlated").strip().lower()
        if eff_id_mode not in {"correlated", "registryid"}:
            eff_id_mode = "correlated"

        if not eff_sub_id or not eff_email or not eff_password:
            return "PERMISSION_REQUIRED", {
                "error": "CreditRegistry Agent Password / API Secret is not configured yet.",
                "action_required": "Configure the CreditRegistry URL, Subscriber ID, Agent Email, and password in the server-side Credit Bureau settings (or corresponding CRED_REG_* environment variables), or enable Sandbox Mode for internal UAT.",
                "retryable": True
            }

        session_code: Optional[str] = None
        provider_transaction_ids: List[str] = []
        result_report: Optional[Dict[str, Any]] = None
        try:
            with httpx.Client(timeout=30.0) as client:
                # Step 1: Login
                login_res = client.post(
                    f"{eff_base_url}/api/Login",
                    json={
                        "EmailAddress": eff_email,
                        "SubscriberID": eff_sub_id,
                        "Password": eff_password
                    }
                )
                login_body = login_res.json() if login_res.content else {}
                if login_body.get("TransactionID"):
                    provider_transaction_ids.append(str(login_body["TransactionID"]))
                if login_res.status_code not in (200, 201) or not login_body.get("Success", False) or not login_body.get("SessionCode"):
                    errs = "; ".join(str(e) for e in (login_body.get("Errors") or []))
                    msg = errs or login_body.get("InfoMessage") or login_body.get("Message") or f"HTTP {login_res.status_code}"
                    is_auth_err = login_res.status_code in (401, 403) or "password" in msg.lower() or "credential" in msg.lower() or "subscriber" in msg.lower()
                    return ("PERMISSION_REQUIRED" if is_auth_err else "FAILED"), {
                        "error": f"CreditRegistry Login failed: {msg}",
                        "transaction_id": login_body.get("TransactionID"),
                        "provider_transaction_ids": provider_transaction_ids,
                        "action_required": "Verify Subscriber ID, Agent Email, and Password under Platform Administration -> Credit Limits & Policy -> CreditRegistry Settings." if is_auth_err else None,
                        "status_code": login_res.status_code,
                        "retryable": True
                    }

                session_code = login_body["SessionCode"]

                # Step 2: FindSummary by BVN
                search_res = client.post(
                    f"{eff_base_url}/api/FindSummary",
                    json={
                        "SessionCode": session_code,
                        "CustomerQuery": clean_bvn,
                        "GetNoMatchReport": "No",
                        "MinRelevance": eff_min_relevance,
                        "MaxRecords": eff_max_records,
                        "EnquiryReason": eff_reason
                    }
                )
                search_body = search_res.json() if search_res.content else {}
                if search_body.get("TransactionID"):
                    provider_transaction_ids.append(str(search_body["TransactionID"]))
                if search_res.status_code not in (200, 201) or not search_body.get("Success", False):
                    errs = "; ".join(str(e) for e in (search_body.get("Errors") or []))
                    msg = errs or search_body.get("InfoMessage") or f"HTTP {search_res.status_code}"
                    return "FAILED", {
                        "error": f"CreditRegistry FindSummary failed: {msg}",
                        "transaction_id": search_body.get("TransactionID"),
                        "provider_transaction_ids": provider_transaction_ids,
                        "status_code": search_res.status_code,
                        "retryable": True
                    }

                matches = search_body.get("SearchResult") or []
                if not matches:
                    return "NO_HIT", {
                        "mode": "LIVE_CREDIT_REGISTRY_V8",
                        "bureau_provider": "CreditRegistry Nigeria (AutoCred v8)",
                        "score_scale": 999,
                        "report_reference": search_body.get("TransactionID") or f"CR-NOHIT-{generate_uuid()[:8].upper()}",
                        "transaction_id": search_body.get("TransactionID"),
                        "provider_transaction_ids": provider_transaction_ids,
                        "report_date": utc_now().isoformat(),
                        "subject": {"name": subject_name, "bvn": clean_bvn},
                        "score": None,
                        "score_band": "NO_HIT",
                        "risk_grading": "Thin File / No Bureau History",
                        "factors": ["No matching borrower profile found in CreditRegistry for the supplied BVN."],
                        "summary": {
                            "total_active_loans": 0,
                            "total_closed_loans": 0,
                            "total_outstanding_balance": 0.0,
                            "total_overdue_balance": 0.0,
                            "worst_delinquency_status": "No Hit",
                            "max_days_overdue": 0,
                            "estimated_monthly_bureau_debt": 0.0,
                            "inquiries_last_90_days": 0
                        },
                        "accounts": [],
                        "enquiries": []
                    }

                # Pick highest relevance match
                best_match = max(matches, key=lambda m: _safe_float(m.get("Relevance"), 0.0))
                registry_id = str(best_match.get("RegistryID") or "").strip()
                correlation_id = str(best_match.get("CorrelationID") or "").strip()
                matched_name = best_match.get("Name") or subject_name

                report_match_id = correlation_id if eff_id_mode == "correlated" and correlation_id else registry_id
                if not report_match_id:
                    return "NO_HIT", {
                        "mode": "LIVE_CREDIT_REGISTRY_V8",
                        "bureau_provider": "CreditRegistry Nigeria (AutoCred v8)",
                        "score_scale": 999,
                        "report_reference": search_body.get("TransactionID") or f"CR-NOHIT-{generate_uuid()[:8].upper()}",
                        "transaction_id": search_body.get("TransactionID"),
                        "provider_transaction_ids": provider_transaction_ids,
                        "report_date": utc_now().isoformat(),
                        "subject": {"name": matched_name, "bvn": clean_bvn},
                        "score": None,
                        "score_band": "NO_HIT",
                        "risk_grading": "No supported CreditRegistry match ID returned",
                        "factors": [],
                        "summary": {
                            "total_active_loans": 0,
                            "total_closed_loans": 0,
                            "total_outstanding_balance": 0.0,
                            "total_overdue_balance": 0.0,
                            "worst_delinquency_status": "No Hit",
                            "max_days_overdue": 0,
                            "estimated_monthly_bureau_debt": 0.0,
                            "inquiries_last_90_days": 0
                        },
                        "accounts": [],
                        "enquiries": []
                    }

                # Opticom's subscription is confirmed for product 8203 (GetReport203).
                report_payload = {
                    "SessionCode": session_code,
                    "CustomerRegistryIDList": [report_match_id],
                    "EnquiryReason": eff_reason,
                    "HistoryLengthInMonths": eff_history_months
                }
                rep_res = client.post(f"{eff_base_url}/api/GetReport{eff_product}", json=report_payload)
                report_body = rep_res.json() if rep_res.content else {}
                if report_body.get("TransactionID"):
                    provider_transaction_ids.append(str(report_body["TransactionID"]))
                if rep_res.status_code not in (200, 201) or not report_body.get("Success", False):
                    errs = "; ".join(str(e) for e in (report_body.get("Errors") or []))
                    last_err = errs or report_body.get("InfoMessage") or f"HTTP {rep_res.status_code}"
                    is_perm = "subscribe" in last_err.lower() or "permission" in last_err.lower() or "authorized" in last_err.lower()
                    return ("PERMISSION_REQUIRED" if is_perm else "FAILED"), {
                        "error": f"CreditRegistry GetReport{eff_product} failed ({last_err})",
                        "transaction_id": report_body.get("TransactionID"),
                        "provider_transaction_ids": provider_transaction_ids,
                        "action_required": f"Confirm the GetReport{eff_product} product subscription and available report units on Opticom's CreditRegistry account." if is_perm else None,
                        "retryable": True
                    }

                normalized_report = cls.normalize_report_response(
                    report_body,
                    clean_bvn,
                    subject_name=matched_name,
                    registry_id=registry_id,
                    correlation_id=correlation_id,
                    id_mode=("correlated" if eff_id_mode == "correlated" and correlation_id else "registryid")
                )
                normalized_report["find_summary_transaction_id"] = search_body.get("TransactionID")
                normalized_report["provider_transaction_ids"] = provider_transaction_ids
                result_report = normalized_report
                return "OK", normalized_report

        except httpx.RequestError as exc:
            return "FAILED", {
                "error": f"CreditRegistry connection failure: {str(exc)}",
                "retryable": True
            }
        finally:
            if session_code:
                try:
                    with httpx.Client(timeout=8.0) as cleanup_client:
                        logout_res = cleanup_client.post(
                            f"{eff_base_url}/api/Logout",
                            json={"SessionCode": session_code}
                        )
                        logout_body = logout_res.json() if logout_res.content else {}
                        if logout_body.get("TransactionID"):
                            provider_transaction_ids.append(str(logout_body["TransactionID"]))
                        if result_report is not None:
                            result_report["provider_transaction_ids"] = provider_transaction_ids
                except Exception:
                    pass
