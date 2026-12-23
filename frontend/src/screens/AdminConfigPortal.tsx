import React, { useState, useEffect } from 'react';
import {
  fetchAdminConfig,
  updateAdminConfig,
  sendTestEmail,
  fetchStaffUsers,
  createStaffUser,
  sendStaffInvite,
  updateStaffUser,
  deactivateStaffUser,
  fetchFeeCatalog,
  updateFeeCatalog,
  testCreditRegistryConnection
} from '../services/api';
import {
  Users,
  Key,
  Mail,
  Shield,
  ShieldCheck,
  Sliders,
  Send,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Plus,
  UserCheck,
  UserX,
  Lock,
  ExternalLink,
  Server,
  Zap,
  Globe,
  Receipt,
  Trash2,
  DollarSign,
  Percent,
  Edit3,
  Save,
  Copy
} from 'lucide-react';

export const DEFAULT_FEE_CATALOG = [
  {
    id: "fee_mgt_legal",
    name: "Mgt/Legal fees",
    fee_type: "PERCENTAGE",
    rate: 2.0,
    is_mandatory_default: true,
    description: "Facility management, loan underwriting documentation & legal charges (2.0% of principal)"
  },
  {
    id: "fee_processing",
    name: "Processing fee",
    fee_type: "PERCENTAGE",
    rate: 2.0,
    is_mandatory_default: true,
    description: "Credit appraisal and facility processing fee (2.0% of principal)"
  },
  {
    id: "fee_tracking",
    name: "Tracking fee",
    fee_type: "FLAT",
    rate: 150000.0,
    is_mandatory_default: false,
    description: "Asset & vehicle GPS tracking unit installation and monitoring"
  },
  {
    id: "fee_stamp_duty",
    name: "Stamp Duty",
    fee_type: "PERCENTAGE",
    rate: 0.125,
    is_mandatory_default: true,
    description: "Statutory stamp duty on loan agreement & security deed (0.125% of principal)"
  },
  {
    id: "fee_vat",
    name: "VAT on fees (7.5%)",
    fee_type: "PERCENTAGE_OF_FEES",
    rate: 7.5,
    is_mandatory_default: true,
    description: "Federal Inland Revenue Service (FIRS) 7.5% Value Added Tax on management & processing fees"
  },
  {
    id: "fee_credit_life",
    name: "Credit Life Insurance",
    fee_type: "PERCENTAGE",
    rate: 1.0,
    is_mandatory_default: false,
    description: "Obligor credit life assurance protection policy"
  },
  {
    id: "fee_comprehensive_ins",
    name: "Comprehensive insurance",
    fee_type: "PERCENTAGE",
    rate: 3.5,
    is_mandatory_default: false,
    description: "Comprehensive collateral/asset insurance policy with Opticom noted as first loss payee"
  }
];

export const DEFAULT_STAFF_USERS = [
  { id: 'usr_admin', username: 'admin', name: 'Opticom System Administrator', email: 'admin@opticomfinance.com', role: 'ADMIN', department: 'Enterprise Security & IT', is_active: true, permissions: ['*'] },
  { id: 'usr_md', username: 'md', name: 'Folashade Tinubu (Managing Director)', email: 'folashade.tinubu@opticomfinance.com', role: 'MD', department: 'Executive Management', is_active: true, permissions: ['*'] },
  { id: 'usr_analyst', username: 'analyst', name: 'Babatunde Adebayo', email: 'tunde.adebayo@opticomfinance.com', role: 'ANALYST', department: 'Credit Underwriting', is_active: true, permissions: ['cam:create', 'cam:edit', 'case:read'] },
  { id: 'usr_hrm', username: 'hrm', name: 'Chidinma Okafor', email: 'chidinma.okafor@opticomfinance.com', role: 'HRM', department: 'Risk Management', is_active: true, permissions: ['approval:risk_review', 'case:read'] },
  { id: 'usr_bd', username: 'bd', name: 'Dapo Adeleke (Head of Business Development)', email: 'dapo.adeleke@opticomfinance.com', role: 'HEAD_OF_BD', department: 'Business Development', is_active: true, permissions: ['approval:recommend', 'bd:endorse', 'fees:manage'] },
  { id: 'usr_bcc', username: 'bcc', name: 'Emeka Nnamdi (BCC Chair)', email: 'emeka.nnamdi@opticomfinance.com', role: 'BCC', department: 'Board Credit Committee', is_active: true, permissions: ['approval:approve_unlimited', 'case:read'] },
  { id: 'usr_treasury', username: 'treasury', name: 'Ibrahim Musa (Treasury Lead)', email: 'ibrahim.musa@opticomfinance.com', role: 'TREASURY', department: 'Treasury Operations', is_active: true, permissions: ['treasury:nav_confirm', 'treasury:loandisc_sync'] }
];

export const AdminConfigPortal: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'USERS' | 'SSO' | 'MFA' | 'EMAIL' | 'POLICY' | 'FEES'>('USERS');
  const [loading, setLoading] = useState<boolean>(true);
  const [configs, setConfigs] = useState<Record<string, any>>({});
  const [users, setUsers] = useState<any[]>(() => {
    try {
      const cached = localStorage.getItem('ofl_staff_users');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch { }
    return DEFAULT_STAFF_USERS;
  });
  const [feeCatalog, setFeeCatalog] = useState<any[]>(() => {
    try {
      const cached = localStorage.getItem('ofl_fee_catalog');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch { }
    return DEFAULT_FEE_CATALOG;
  });
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // User modal state
  const [isAddUserOpen, setIsAddUserOpen] = useState<boolean>(false);
  const [newUser, setNewUser] = useState({
    username: '',
    email: '',
    name: '',
    role: 'ANALYST',
    customRole: '',
    department: 'Credit Underwriting',
    pin: '',
    send_invite: true
  });
  const [creatingUser, setCreatingUser] = useState<boolean>(false);
  const [latestInvite, setLatestInvite] = useState<{
    name: string;
    email: string;
    invite_url: string;
  } | null>(null);
  const [copiedInvite, setCopiedInvite] = useState<boolean>(false);
  const [invitingUserId, setInvitingUserId] = useState<string | null>(null);

  // Fee catalog modal & edit states
  const [isAddFeeOpen, setIsAddFeeOpen] = useState<boolean>(false);
  const [newFee, setNewFee] = useState({
    name: '',
    fee_type: 'PERCENTAGE',
    rate: 1.0,
    is_mandatory_default: true,
    description: ''
  });
  const [savingFees, setSavingFees] = useState<boolean>(false);

  // Email test state
  const [testRecipient, setTestRecipient] = useState<string>('admin@opticomfinance.com');
  const [testingEmail, setTestingEmail] = useState<boolean>(false);
  const [testResult, setTestResult] = useState<any | null>(null);

  // Form states for configuration sections
  const [ssoForm, setSsoForm] = useState<any>({});
  const [mfaForm, setMfaForm] = useState<any>({});
  const [emailForm, setEmailForm] = useState<any>({});
  const [smsForm, setSmsForm] = useState<any>({});
  const [policyForm, setPolicyForm] = useState<any>({});
  const [webhookForm, setWebhookForm] = useState<any>({
    besto_webhook_secret: 'OPTICOM_DEFAULT_WEBHOOK_SECRET_2026',
    youverify_webhook_secret: 'tKQglemsJkFw4Ci6HoVMQstDsm13ZwfuYXNG',
    require_hmac_in_dev: false
  });
  const [bureauForm, setBureauForm] = useState<any>({
    provider: 'CREDIT_REGISTRY',
    sandbox_mode: false,
    preferred_bureau: 'creditregistry',
    enquiry_reason: 'borrower_existing_credit',
    creditregistry_base_url: 'https://api.creditregistry.com/nigeria/AutoCred/live/v8',
    creditregistry_subscriber_id: '',
    creditregistry_email: '',
    creditregistry_password: '',
    creditregistry_product: 203,
    creditregistry_enquiry_reason: 'PersonalLoan',
    creditregistry_history_months: 84,
    creditregistry_min_relevance: 80,
    creditregistry_max_records: 10,
    creditregistry_id_mode: 'correlated',
    min_acceptable_score: 600,
    max_delinquency_days_allowed: 30,
    auto_pull_guarantor: true,
    direct_crc_base_url: '',
    direct_crc_subscriber_code: '',
    direct_crc_client_id: '',
    direct_crc_secret_key: ''
  });
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [testingCreditRegistry, setTestingCreditRegistry] = useState(false);
  const [creditRegistryTestResult, setCreditRegistryTestResult] = useState<any | null>(null);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 4000);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [configData, userData, feeData] = await Promise.all([
        fetchAdminConfig(),
        fetchStaffUsers(),
        fetchFeeCatalog().catch(() => [])
      ]);
      setConfigs(configData);
      const activeUsers = Array.isArray(userData) && userData.length > 0 ? userData : DEFAULT_STAFF_USERS;
      setUsers(activeUsers);
      try { localStorage.setItem('ofl_staff_users', JSON.stringify(activeUsers)); } catch { }

      const activeFees = Array.isArray(feeData) && feeData.length > 0 ? feeData : DEFAULT_FEE_CATALOG;
      setFeeCatalog(activeFees);
      try { localStorage.setItem('ofl_fee_catalog', JSON.stringify(activeFees)); } catch { }

      if (configData.SSO_CONFIG?.value) setSsoForm({ ...configData.SSO_CONFIG.value });
      if (configData.MFA_CONFIG?.value) setMfaForm({ ...configData.MFA_CONFIG.value });
      if (configData.EMAIL_CLIENT?.value) setEmailForm({ ...configData.EMAIL_CLIENT.value });
      if (configData.SMS_GATEWAY?.value) setSmsForm({ ...configData.SMS_GATEWAY.value });
      if (configData.CREDIT_BUREAU_CONFIG?.value) {
        setBureauForm({
          provider: 'CREDIT_REGISTRY',
          sandbox_mode: false,
          preferred_bureau: 'creditregistry',
          creditregistry_base_url: 'https://api.creditregistry.com/nigeria/AutoCred/live/v8',
          creditregistry_subscriber_id: '',
          creditregistry_email: '',
          creditregistry_password: '',
          creditregistry_product: 203,
          creditregistry_enquiry_reason: 'PersonalLoan',
          creditregistry_history_months: 84,
          creditregistry_min_relevance: 80,
          creditregistry_max_records: 10,
          creditregistry_id_mode: 'correlated',
          min_acceptable_score: 600,
          max_delinquency_days_allowed: 30,
          auto_pull_guarantor: true,
          ...configData.CREDIT_BUREAU_CONFIG.value
        });
      }
      if (configData.WEBHOOK_INTEGRATIONS?.value) {
        setWebhookForm({
          besto_webhook_secret: 'OPTICOM_DEFAULT_WEBHOOK_SECRET_2026',
          youverify_webhook_secret: 'tKQglemsJkFw4Ci6HoVMQstDsm13ZwfuYXNG',
          require_hmac_in_dev: false,
          ...configData.WEBHOOK_INTEGRATIONS.value
        });
      }
      if (configData.CREDIT_THRESHOLDS?.value) {
        setPolicyForm({
          besto_max: 2000000,
          direct_min: 2000000.01,
          analyst_limit: 2000000,
          hrm_limit: 5000000,
          md_limit: 20000000,
          bcc_limit: 20000000,
          cbn_mpr: 23.0,
          commercial_margin: 5.0,
          effective_apr: 28.0,
          upfront_fee_pct: 4.5,
          ...configData.CREDIT_THRESHOLDS.value
        });
      }
    } catch (err: any) {
      showToast(err.detail || 'Failed to load administrative configurations. Offline defaults loaded.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSaveAllPricingAndFees = async () => {
    setSavingFees(true);
    try {
      // 1. Update master fee catalog
      const resFee = await updateFeeCatalog(feeCatalog);
      const updatedFees = resFee.fees || feeCatalog;
      setFeeCatalog(updatedFees);
      try { localStorage.setItem('ofl_fee_catalog', JSON.stringify(updatedFees)); } catch { }

      // 2. Update credit policy & CBN pricing parameters (MPR, Spread, APR)
      await updateAdminConfig('CREDIT_THRESHOLDS', policyForm);
      try { localStorage.setItem('ofl_pricing_policy', JSON.stringify(policyForm)); } catch { }

      showToast('All pricing parameters (CBN MPR, APR) and master fee schedule saved successfully.');
      const refreshed = await fetchAdminConfig();
      setConfigs(refreshed);
    } catch (err: any) {
      try { localStorage.setItem('ofl_fee_catalog', JSON.stringify(feeCatalog)); } catch { }
      try { localStorage.setItem('ofl_pricing_policy', JSON.stringify(policyForm)); } catch { }
      showToast(err.detail || 'Saved fee catalog and pricing locally.', 'success');
    } finally {
      setSavingFees(false);
    }
  };

  const handleSaveConfig = async (key: string, formValue: any) => {
    setSavingKey(key);
    try {
      const res = await updateAdminConfig(key, formValue);
      showToast(`Configuration for ${key} saved successfully.`);
      // Reload configurations to reflect state
      const refreshed = await fetchAdminConfig();
      setConfigs(refreshed);
    } catch (err: any) {
      showToast(err.detail || `Failed to update ${key}.`, 'error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleTestCreditRegistry = async () => {
    setTestingCreditRegistry(true);
    setCreditRegistryTestResult(null);
    try {
      const result = await testCreditRegistryConnection();
      setCreditRegistryTestResult(result);
      showToast(result.message || 'CreditRegistry connection test completed.', result.success ? 'success' : 'error');
    } catch (err: any) {
      const result = { success: false, status: 'REQUEST_FAILED', message: err.detail || err.message || 'Connection test request failed.' };
      setCreditRegistryTestResult(result);
      showToast(result.message, 'error');
    } finally {
      setTestingCreditRegistry(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedRole = newUser.role === 'CUSTOM'
      ? newUser.customRole.trim().toUpperCase().replace(/\s+/g, '_')
      : newUser.role;
    if (!newUser.username || !newUser.email || !newUser.name || !resolvedRole) {
      showToast('Please fill all required user fields and role.', 'error');
      return;
    }
    if (!newUser.send_invite && !newUser.pin.trim()) {
      showToast('Enter an initial PIN/password or enable email activation invite link.', 'error');
      return;
    }
    setCreatingUser(true);
    try {
      const res = await createStaffUser({
        username: newUser.username,
        email: newUser.email,
        name: newUser.name,
        role: resolvedRole,
        department: newUser.department,
        pin: newUser.send_invite ? undefined : newUser.pin,
        send_invite: newUser.send_invite
      });
      if (res.invite_url) {
        setLatestInvite({
          name: newUser.name,
          email: newUser.email,
          invite_url: res.invite_url
        });
        setCopiedInvite(false);
        showToast(`Account provisioned for ${newUser.name}. Activation invite emailed to ${newUser.email}.`);
      } else {
        showToast(`Staff account for ${newUser.name} created successfully.`);
      }
      setIsAddUserOpen(false);
      setNewUser({
        username: '',
        email: '',
        name: '',
        role: 'ANALYST',
        customRole: '',
        department: 'Credit Underwriting',
        pin: '',
        send_invite: true
      });
      const updatedUsers = await fetchStaffUsers();
      setUsers(updatedUsers);
    } catch (err: any) {
      showToast(err.detail || 'Failed to create user account.', 'error');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleSendInvite = async (u: any) => {
    setInvitingUserId(u.id);
    try {
      const res = await sendStaffInvite(u.id);
      if (res.invite_url) {
        setLatestInvite({
          name: u.name,
          email: u.email,
          invite_url: res.invite_url
        });
        setCopiedInvite(false);
      }
      showToast(`Activation invite link sent to ${u.email}.`);
      const updatedUsers = await fetchStaffUsers();
      setUsers(updatedUsers);
    } catch (err: any) {
      showToast(err.detail || 'Failed to send activation invite.', 'error');
    } finally {
      setInvitingUserId(null);
    }
  };

  const handleToggleUserActive = async (userId: string, currentActive: boolean) => {
    try {
      await updateStaffUser(userId, { is_active: !currentActive });
      showToast(`User account status updated.`);
      const updatedUsers = await fetchStaffUsers();
      setUsers(updatedUsers);
    } catch (err: any) {
      showToast(err.detail || 'Failed to update user status.', 'error');
    }
  };

  const handleTestEmail = async () => {
    if (!testRecipient) {
      showToast('Please provide a recipient email.', 'error');
      return;
    }
    setTestingEmail(true);
    setTestResult(null);
    try {
      const result = await sendTestEmail(testRecipient, emailForm);
      setTestResult(result);
      if (result.success) {
        showToast('Diagnostic email verification passed!');
      } else {
        showToast(result.message || 'Diagnostic verification encountered an error.', 'error');
      }
    } catch (err: any) {
      setTestResult({
        success: false,
        message: err.detail || 'Email test request failed.',
        diagnostics: { error: String(err) }
      });
      showToast('Email connection diagnostic failed.', 'error');
    } finally {
      setTestingEmail(false);
    }
  };

  return (
    <div style={{ width: '100%', paddingBottom: '3rem' }}>
      {/* Toast Notification */}
      {toastMessage && (
        <div style={{
          position: 'fixed',
          top: '20px',
          right: '24px',
          zIndex: 9999,
          background: toastMessage.type === 'success' ? '#064e3b' : '#7f1d1d',
          color: '#ffffff',
          padding: '0.85rem 1.4rem',
          borderRadius: '8px',
          boxShadow: '0 10px 25px rgba(0,0,0,0.4)',
          border: `1px solid ${toastMessage.type === 'success' ? 'var(--brand-teal)' : '#ef4444'}`,
          display: 'flex',
          alignItems: 'center',
          gap: '0.65rem',
          fontSize: '0.88rem',
          fontWeight: 600,
          animation: 'fadeIn 0.3s ease-out'
        }}>
          {toastMessage.type === 'success' ? <CheckCircle2 size={18} color="var(--brand-teal)" /> : <AlertTriangle size={18} color="#ef4444" />}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Hero Header */}
      <div className="card" style={{ marginBottom: '1.5rem', background: 'linear-gradient(135deg, rgba(0, 150, 204, 0.08) 0%, rgba(0, 150, 204, 0.02) 100%)', border: '1px solid rgba(0, 150, 204, 0.22)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '0.4rem' }}>
              <span className="badge badge-teal" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <Sliders size={12} /> ENTERPRISE ADMINISTRATION
              </span>
              <span className="badge" style={{ background: 'rgba(0, 150, 204, 0.1)', color: 'var(--brand-cerulean)', border: '1px solid rgba(0, 150, 204, 0.2)' }}>
                RC: 347832
              </span>
            </div>
            <h1 style={{ fontSize: '1.65rem', fontWeight: 800, color: 'var(--text-highlight)', margin: 0 }}>
              Opticom Platform Administration & Internal Configuration
            </h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '0.35rem', maxWidth: '780px' }}>
              Configure corporate identity federation (SSID/SSO), multi-factor authentication policies, custom outbound email & notification gateways, staff underwriting authority levels, and credit system parameters.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <button
              className="btn btn-secondary btn-sm"
              onClick={loadData}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}
            >
              <RefreshCw size={14} className={loading ? 'pulse' : ''} />
              <span>Refresh Config</span>
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1.5rem', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '0.25rem', overflowX: 'auto' }}>
          <button
            className={`tab-btn ${activeTab === 'USERS' ? 'active' : ''}`}
            onClick={() => setActiveTab('USERS')}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.6rem 1rem', fontSize: '0.84rem' }}
          >
            <Users size={16} /> Staff & User Management ({users.length})
          </button>

          <button
            className={`tab-btn ${activeTab === 'EMAIL' ? 'active' : ''}`}
            onClick={() => setActiveTab('EMAIL')}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.6rem 1rem', fontSize: '0.84rem' }}
          >
            <Mail size={16} /> Custom Corporate Email & SMTP
          </button>

          <button
            className={`tab-btn ${activeTab === 'SSO' ? 'active' : ''}`}
            onClick={() => setActiveTab('SSO')}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.6rem 1rem', fontSize: '0.84rem' }}
          >
            <Key size={16} /> SSO / SSID Federation
          </button>

          <button
            className={`tab-btn ${activeTab === 'MFA' ? 'active' : ''}`}
            onClick={() => setActiveTab('MFA')}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.6rem 1rem', fontSize: '0.84rem' }}
          >
            <ShieldCheck size={16} /> MFA & Access Control
          </button>

          <button
            className={`tab-btn ${activeTab === 'POLICY' ? 'active' : ''}`}
            onClick={() => setActiveTab('POLICY')}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.6rem 1rem', fontSize: '0.84rem' }}
          >
            <Sliders size={16} /> Credit Limits & Webhooks
          </button>

          <button
            className={`tab-btn ${activeTab === 'FEES' ? 'active' : ''}`}
            onClick={() => setActiveTab('FEES')}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.6rem 1rem', fontSize: '0.84rem' }}
          >
            <Receipt size={16} /> Fee Schedule, Pricing (MPR/APR) &amp; Bespoke Fees ({feeCatalog.length})
          </button>
        </div>
      </div>

      {/* TAB 1: USERS & STAFF ACCESS MANAGEMENT */}
      {activeTab === 'USERS' && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
            <div>
              <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0, color: 'var(--text-highlight)' }}>
                Opticom Staff Directory & Role-Based Access Control (RBAC)
              </h2>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0.25rem 0 0 0' }}>
                Manage internal underwriters, risk officers, BCC members, and executive committee credentials.
              </p>
            </div>
            <button
              className="btn btn-primary btn-sm"
              onClick={() => setIsAddUserOpen(true)}
              style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}
            >
              <Plus size={15} /> Add Staff Account
            </button>
          </div>

          {/* Generated Activation Invite Link Banner */}
          {latestInvite && (
            <div style={{
              marginBottom: '1.25rem',
              padding: '1rem 1.25rem',
              borderRadius: '8px',
              background: 'rgba(0, 150, 204, 0.08)',
              border: '1px solid rgba(0, 150, 204, 0.35)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.55rem'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--brand-cerulean)' }}>
                  Activation Invite Link Ready for {latestInvite.name} ({latestInvite.email})
                </div>
                <button
                  type="button"
                  onClick={() => setLatestInvite(null)}
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  ✕
                </button>
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                An email containing this single-use 72-hour activation link has been dispatched. You can also copy it below:
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <input
                  type="text"
                  readOnly
                  className="form-input"
                  value={latestInvite.invite_url}
                  style={{ fontFamily: 'var(--font-mono)', fontSize: '0.76rem', flex: 1 }}
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}
                  onClick={() => {
                    navigator.clipboard?.writeText(latestInvite.invite_url);
                    setCopiedInvite(true);
                    setTimeout(() => setCopiedInvite(false), 2500);
                  }}
                >
                  <Copy size={13} />
                  {copiedInvite ? 'Copied!' : 'Copy Invite Link'}
                </button>
              </div>
            </div>
          )}

          {/* Add User Modal */}
          {isAddUserOpen && (
            <div className="card" style={{ marginBottom: '1.5rem', background: 'rgba(0, 196, 159, 0.04)', border: '1px solid var(--brand-teal)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0, color: 'var(--brand-teal-light)' }}>
                  Create New Internal Staff Account
                </h3>
                <button
                  onClick={() => setIsAddUserOpen(false)}
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleCreateUser}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label">Full Name *</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. Dapo Adeleke"
                      value={newUser.name}
                      onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Corporate Email Address *</label>
                    <input
                      type="email"
                      className="form-input"
                      placeholder="e.g. dapo.adeleke@opticom.ng"
                      value={newUser.email}
                      onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Username / Staff Identifier *</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. dadeleke"
                      value={newUser.username}
                      onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Assigned Role *</label>
                    <select
                      className="form-select"
                      value={newUser.role}
                      onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
                    >
                      <option value="BDO">Business Development Officer (BDO)</option>
                      <option value="ANALYST">Credit Analyst (Recommend &amp; Review)</option>
                      <option value="HEAD_OF_BD">Head of Business Development (Commercial Sanction)</option>
                      <option value="HRM">Head of Risk Management (Risk Review &amp; Endorsement)</option>
                      <option value="MD">Managing Director (Final Sanction &le; ₦20m)</option>
                      <option value="BCC">BCC Chair / Member (Board Sanction &gt; ₦20m)</option>
                      <option value="OPERATIONS">Credit Operations (Offer &amp; CPs)</option>
                      <option value="TREASURY">Treasury Disbursement</option>
                      <option value="AUDITOR">Compliance Auditor (Read-Only Inspection)</option>
                      <option value="IT_OWNER">IT Integration Owner / DevOps</option>
                      <option value="ADMIN">System Administrator (Full Settings)</option>
                      <option value="CUSTOM">+ Custom Internal Role Title...</option>
                    </select>
                  </div>

                  {newUser.role === 'CUSTOM' && (
                    <div className="form-group">
                      <label className="form-label">Custom Role Identifier *</label>
                      <input
                        type="text"
                        className="form-input"
                        placeholder="e.g. LEGAL_COUNSEL or COMPLIANCE_OFFICER"
                        value={newUser.customRole}
                        onChange={(e) => setNewUser({ ...newUser, customRole: e.target.value })}
                        required
                      />
                    </div>
                  )}

                  <div className="form-group">
                    <label className="form-label">Department</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. Credit Underwriting"
                      value={newUser.department}
                      onChange={(e) => setNewUser({ ...newUser, department: e.target.value })}
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Account Onboarding Mode</label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.45rem', cursor: 'pointer', fontSize: '0.84rem', fontWeight: 600 }}>
                      <input
                        type="checkbox"
                        checked={newUser.send_invite}
                        onChange={(e) => setNewUser({ ...newUser, send_invite: e.target.checked })}
                      />
                      <span>Send Activation Invite Link via Email</span>
                    </label>
                    {!newUser.send_invite && (
                      <input
                        type="password"
                        autoComplete="new-password"
                        className="form-input"
                        style={{ marginTop: '0.45rem' }}
                        placeholder="Set initial PIN / Password (e.g. 2026)"
                        value={newUser.pin}
                        onChange={(e) => setNewUser({ ...newUser, pin: e.target.value })}
                        required={!newUser.send_invite}
                      />
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setIsAddUserOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    disabled={creatingUser}
                  >
                    {creatingUser ? 'Creating Account...' : 'Provision Account'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Users Table */}
          <div style={{ overflowX: 'auto' }}>
            <table className="table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>Staff Member</th>
                  <th>Username / Email</th>
                  <th>Role & Authority</th>
                  <th>Department</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div style={{ fontWeight: 600, color: 'var(--text-highlight)' }}>{u.name}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>ID: {u.id}</div>
                    </td>
                    <td>
                      <div style={{ fontSize: '0.85rem', color: 'var(--brand-teal-light)' }}>{u.username}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{u.email}</div>
                    </td>
                    <td>
                      <span className={`badge ${u.role === 'MD' ? 'badge-primary' :
                        u.role === 'BCC' ? 'badge-warning' :
                          u.role === 'HRM' ? 'badge-teal' :
                            u.role === 'ADMIN' ? 'badge-danger' : 'badge-neutral'
                        }`}>
                        {u.role}
                      </span>
                    </td>
                    <td style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                      {u.department || 'Credit Operations'}
                    </td>
                    <td>
                      {u.activation_status === 'PENDING_ACTIVATION' ? (
                        <span className="badge badge-warning" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                          <Mail size={11} /> PENDING INVITE
                        </span>
                      ) : u.is_active ? (
                        <span className="badge badge-teal" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                          <CheckCircle2 size={11} /> ACTIVE
                        </span>
                      ) : (
                        <span className="badge badge-danger">DEACTIVATED</span>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <button
                          className="btn btn-primary btn-sm"
                          style={{ fontSize: '0.74rem', padding: '0.25rem 0.55rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                          disabled={invitingUserId === u.id}
                          onClick={() => handleSendInvite(u)}
                        >
                          <Send size={11} />
                          {invitingUserId === u.id ? 'Sending...' : u.activation_status === 'PENDING_ACTIVATION' ? 'Resend Invite' : 'Send Invite'}
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          style={{ fontSize: '0.74rem', padding: '0.25rem 0.6rem' }}
                          onClick={() => handleToggleUserActive(u.id, u.is_active)}
                        >
                          {u.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: CUSTOM OUTBOUND EMAIL & SMTP CLIENT */}
      {activeTab === 'EMAIL' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(440px, 100%), 1fr))', gap: '1.5rem' }}>
          {/* Email Server Configuration Form */}
          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '1.25rem' }}>
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '8px',
                background: 'rgba(0, 196, 159, 0.12)',
                color: 'var(--brand-teal)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                <Server size={22} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0, color: 'var(--text-highlight)' }}>
                  Custom Corporate Email Client (SMTP / API)
                </h2>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0 }}>
                  Configure Opticom's private corporate mail server or transactional gateway.
                </p>
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: '1rem' }}>
              <label className="form-label">Integration Mode (Email Service API vs Corporate SMTP)</label>
              <select
                className="form-select"
                value={emailForm.mode || 'SENDGRID'}
                onChange={(e) => {
                  const nextMode = e.target.value;
                  const presetMap: Record<string, { provider_name: string; api_endpoint: string }> = {
                    SENDGRID: { provider_name: 'SendGrid Email Service API', api_endpoint: 'https://api.sendgrid.com/v3/mail/send' },
                    DEFAULT_SENDGRID: { provider_name: 'SendGrid / Google Cloud Managed API', api_endpoint: 'https://api.sendgrid.com/v3/mail/send' },
                    RESEND: { provider_name: 'Resend Transactional Email API', api_endpoint: 'https://api.resend.com/emails' },
                    POSTMARK: { provider_name: 'Postmark Server Email API', api_endpoint: 'https://api.postmarkapp.com/email' },
                    CUSTOM_API: { provider_name: 'Custom Internal Email Service HTTP API', api_endpoint: emailForm.api_endpoint || '' },
                    CUSTOM_SMTP: { provider_name: 'Opticom Exchange Mail Server', api_endpoint: '' }
                  };
                  const preset = presetMap[nextMode] || { provider_name: '', api_endpoint: '' };
                  setEmailForm({
                    ...emailForm,
                    mode: nextMode,
                    provider_name: preset.provider_name || emailForm.provider_name,
                    api_endpoint: preset.api_endpoint !== undefined ? preset.api_endpoint : emailForm.api_endpoint
                  });
                }}
              >
                <option value="SENDGRID">SendGrid Email Service API (v3 REST API — Recommended)</option>
                <option value="RESEND">Resend Transactional Email API (REST API)</option>
                <option value="POSTMARK">Postmark Server Email API (REST API)</option>
                <option value="CUSTOM_API">Custom Email Service HTTP API (Amazon SES / Mailgun / Webhook)</option>
                <option value="DEFAULT_SENDGRID">Google Cloud / SendGrid Managed Gateway (Legacy Preset)</option>
                <option value="CUSTOM_SMTP">Corporate SMTP Server (Microsoft 365, Exchange, Private Postfix)</option>
              </select>
            </div>

            <div className="form-group" style={{ marginBottom: '1rem' }}>
              <label className="form-label">Mail Client / Provider Name</label>
              <input
                type="text"
                name="email_provider_name"
                autoComplete="off"
                className="form-input"
                placeholder="e.g. SendGrid Production Gateway or Opticom Exchange Mail Server"
                value={emailForm.provider_name || ''}
                onChange={(e) => setEmailForm({ ...emailForm, provider_name: e.target.value })}
              />
            </div>

            {(emailForm.mode === 'SENDGRID' || emailForm.mode === 'DEFAULT_SENDGRID' || emailForm.mode === 'RESEND' || emailForm.mode === 'POSTMARK' || emailForm.mode === 'CUSTOM_API') ? (
              <div style={{
                padding: '1rem',
                borderRadius: '8px',
                background: 'rgba(0, 150, 204, 0.06)',
                border: '1px solid rgba(0, 150, 204, 0.25)',
                marginBottom: '1rem'
              }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--brand-cerulean)', marginBottom: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Transactional Email Service API Credentials
                </div>

                <div className="form-group" style={{ marginBottom: '0.85rem' }}>
                  <label className="form-label">Email Service API Endpoint URL</label>
                  <input
                    type="url"
                    name="email_api_endpoint"
                    autoComplete="off"
                    className="form-input"
                    placeholder="https://api.sendgrid.com/v3/mail/send"
                    value={emailForm.api_endpoint || ''}
                    onChange={(e) => setEmailForm({ ...emailForm, api_endpoint: e.target.value })}
                  />
                </div>

                <div className="form-group" style={{ marginBottom: '0.5rem' }}>
                  <label className="form-label">Email Service API Key / Bearer Token</label>
                  <input
                    type="password"
                    name="email_api_key_secret"
                    autoComplete="new-password"
                    className="form-input"
                    placeholder="Enter SendGrid / Resend / Postmark API Key (masked once saved)"
                    value={emailForm.api_key || ''}
                    onChange={(e) => setEmailForm({ ...emailForm, api_key: e.target.value })}
                  />
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                    Stored encrypted in Opticom configuration repository. Dispatches internal staff alerts (Analyst, BD, HRM, MD, BCC, Treasury) and customer/guarantor legal documents alongside In-App notifications.
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label">SMTP Server Host</label>
                    <input
                      type="text"
                      name="email_smtp_host"
                      autoComplete="off"
                      className="form-input"
                      placeholder="e.g. mail.opticomfinance.com or smtp.office365.com"
                      value={emailForm.smtp_host || ''}
                      onChange={(e) => setEmailForm({ ...emailForm, smtp_host: e.target.value })}
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Port</label>
                    <input
                      type="number"
                      name="email_smtp_port"
                      autoComplete="off"
                      className="form-input"
                      placeholder="587"
                      value={emailForm.smtp_port || 587}
                      onChange={(e) => setEmailForm({ ...emailForm, smtp_port: parseInt(e.target.value) || 587 })}
                    />
                  </div>
                </div>

                <div className="form-group" style={{ marginBottom: '1rem' }}>
                  <label className="form-label">Transport Encryption Security</label>
                  <select
                    className="form-select"
                    value={emailForm.security || 'STARTTLS'}
                    onChange={(e) => setEmailForm({ ...emailForm, security: e.target.value })}
                  >
                    <option value="STARTTLS">STARTTLS (Port 587 Recommended)</option>
                    <option value="SSL_TLS">SSL / TLS (Port 465)</option>
                    <option value="NONE">Unencrypted Plain (Internal Intranet Port 25)</option>
                  </select>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label">SMTP Username / Account ID</label>
                    <input
                      type="text"
                      name="email_smtp_username_cfg"
                      autoComplete="off"
                      className="form-input"
                      placeholder="e.g. customercare@opticomfinance.com"
                      value={emailForm.username || ''}
                      onChange={(e) => setEmailForm({ ...emailForm, username: e.target.value })}
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">SMTP Password / App Secret</label>
                    <input
                      type="password"
                      name="email_smtp_password_cfg"
                      autoComplete="new-password"
                      className="form-input"
                      placeholder="••••••••••••"
                      value={emailForm.password || ''}
                      onChange={(e) => setEmailForm({ ...emailForm, password: e.target.value })}
                    />
                  </div>
                </div>
              </>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '1rem', marginBottom: '1rem' }}>
              <div className="form-group">
                <label className="form-label">Sender Display Name</label>
                <input
                  type="text"
                  name="email_from_name"
                  autoComplete="off"
                  className="form-input"
                  placeholder="Opticom Finance Credit Operations"
                  value={emailForm.from_name || ''}
                  onChange={(e) => setEmailForm({ ...emailForm, from_name: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Sender Email Address</label>
                <input
                  type="email"
                  name="email_from_email"
                  autoComplete="off"
                  className="form-input"
                  placeholder="info@opticomfinance.com"
                  value={emailForm.from_email || ''}
                  onChange={(e) => setEmailForm({ ...emailForm, from_email: e.target.value })}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '1rem', alignItems: 'center', marginBottom: '1.25rem' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Reply-To Address (Optional)</label>
                <input
                  type="email"
                  name="email_reply_to"
                  autoComplete="off"
                  className="form-input"
                  placeholder="customercare@opticomfinance.com"
                  value={emailForm.reply_to || ''}
                  onChange={(e) => setEmailForm({ ...emailForm, reply_to: e.target.value })}
                />
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '1.35rem', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={emailForm.enabled !== false}
                  onChange={(e) => setEmailForm({ ...emailForm, enabled: e.target.checked })}
                />
                <span>Dual Notification Dispatch Active</span>
              </label>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                className="btn btn-primary"
                onClick={() => handleSaveConfig('EMAIL_CLIENT', emailForm)}
                disabled={savingKey === 'EMAIL_CLIENT'}
              >
                {savingKey === 'EMAIL_CLIENT' ? 'Saving Credentials...' : 'Save Email API / Server Configuration'}
              </button>
            </div>
          </div>

          {/* Real-time Diagnostic Test Email Card */}
          <div className="card" style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '1.25rem' }}>
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '8px',
                background: 'rgba(0, 150, 204, 0.12)',
                color: 'var(--brand-cerulean)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                <Zap size={22} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0, color: 'var(--text-highlight)' }}>
                  Live Diagnostic Email Verification
                </h2>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0 }}>
                  Test handshake, TLS negotiation, authentication, and end-to-end delivery.
                </p>
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: '1.25rem' }}>
              <label className="form-label">Destination Test Recipient</label>
              <div className="input-action-row">
                <input
                  type="email"
                  className="form-input"
                  placeholder="e.g. compliance@opticom.ng"
                  value={testRecipient}
                  onChange={(e) => setTestRecipient(e.target.value)}
                />
                <button
                  className="btn btn-primary"
                  onClick={handleTestEmail}
                  disabled={testingEmail}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', whiteSpace: 'nowrap', flexShrink: 0 }}
                >
                  <Send size={15} />
                  <span>{testingEmail ? 'Testing...' : 'Send Test'}</span>
                </button>
              </div>
            </div>

            {/* Diagnostic Result Card */}
            {testResult && (
              <div style={{
                padding: '1rem',
                borderRadius: '8px',
                background: testResult.success ? 'rgba(0, 196, 159, 0.08)' : 'rgba(239, 68, 68, 0.08)',
                border: `1px solid ${testResult.success ? 'var(--brand-teal)' : '#ef4444'}`,
                animation: 'fadeIn 0.3s ease-out'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                  {testResult.success ? <CheckCircle2 size={18} color="var(--brand-teal)" /> : <AlertTriangle size={18} color="#ef4444" />}
                  <span style={{ fontWeight: 700, fontSize: '0.9rem', color: testResult.success ? 'var(--brand-teal-light)' : '#f87171' }}>
                    {testResult.success ? 'Diagnostic Passed (200 OK)' : 'Connection / Delivery Error'}
                  </span>
                  {testResult.latency_ms && (
                    <span className="badge badge-neutral" style={{ marginLeft: 'auto', fontSize: '0.75rem' }}>
                      ⚡ {testResult.latency_ms} ms
                    </span>
                  )}
                </div>

                <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '0.75rem' }}>
                  {testResult.message}
                </p>

                {testResult.diagnostics && (
                  <div style={{ background: 'var(--bg-dark)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', padding: '0.75rem', borderRadius: '6px', fontSize: '0.76rem', fontFamily: 'monospace' }}>
                    <div><strong>Server:</strong> {testResult.diagnostics.host}:{testResult.diagnostics.port}</div>
                    <div><strong>Transport:</strong> {testResult.diagnostics.security}</div>
                    <div><strong>Provider:</strong> {testResult.provider}</div>
                    <div><strong>Recipient:</strong> {testResult.diagnostics.recipient}</div>
                  </div>
                )}
              </div>
            )}

            {/* SMS Gateway Mini Card */}
            <div style={{ marginTop: '1.5rem', paddingTop: '1.5rem', borderTop: '1px solid var(--border-subtle)' }}>
              <h3 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-highlight)', marginBottom: '0.75rem' }}>
                Transactional SMS Gateway (Termii Nigeria / Twilio)
              </h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '0.75rem', marginBottom: '0.75rem' }}>
                <div className="form-group">
                  <label className="form-label">SMS Provider</label>
                  <select
                    className="form-select"
                    value={smsForm.provider || 'TERMII_NIGERIA'}
                    onChange={(e) => setSmsForm({ ...smsForm, provider: e.target.value })}
                  >
                    <option value="TERMII_NIGERIA">Termii Nigeria (Local NGN Routes)</option>
                    <option value="TWILIO">Twilio Global Messaging</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Sender ID</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="OPTICOM"
                    value={smsForm.sender_id || 'OPTICOM'}
                    onChange={(e) => setSmsForm({ ...smsForm, sender_id: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleSaveConfig('SMS_GATEWAY', smsForm)}
                  disabled={savingKey === 'SMS_GATEWAY'}
                >
                  {savingKey === 'SMS_GATEWAY' ? 'Saving SMS Config...' : 'Save SMS Gateway'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SSO & IDENTITY FEDERATION */}
      {activeTab === 'SSO' && (
        <div className="card" style={{ width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '1.25rem' }}>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: '8px',
              background: 'rgba(234, 179, 8, 0.12)',
              color: '#eab308',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}>
              <Globe size={22} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0, color: 'var(--text-highlight)' }}>
                Enterprise Single Sign-On (SSID / Tenant Federation)
              </h2>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0 }}>
                Federate corporate employee authentication with Google Workspace, Microsoft Entra ID, or Okta.
              </p>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1rem' }}>
            <div className="form-group">
              <label className="form-label">SSO Identity Provider</label>
              <select
                className="form-select"
                value={ssoForm.provider || 'google-workspace'}
                onChange={(e) => setSsoForm({ ...ssoForm, provider: e.target.value })}
              >
                <option value="google-workspace">Google Workspace / Cloud Identity (Recommended)</option>
                <option value="azure-ad">Microsoft Entra ID (Azure Active Directory)</option>
                <option value="okta">Okta Workforce Identity</option>
                <option value="custom-saml">Custom SAML 2.0 / OIDC</option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">Tenant ID / SSID Domain</label>
              <input
                type="text"
                className="form-input"
                placeholder="e.g. opticom.ng"
                value={ssoForm.tenant_id || ''}
                onChange={(e) => setSsoForm({ ...ssoForm, tenant_id: e.target.value })}
              />
            </div>
          </div>

          <div className="form-group" style={{ marginBottom: '1rem' }}>
            <label className="form-label">OAuth2 / OIDC Client ID</label>
            <input
              type="text"
              className="form-input"
              placeholder="e.g. opticom-google-sso-client-id-2026.apps.googleusercontent.com"
              value={ssoForm.client_id || ''}
              onChange={(e) => setSsoForm({ ...ssoForm, client_id: e.target.value })}
            />
          </div>

          <div className="form-group" style={{ marginBottom: '1rem' }}>
            <label className="form-label">OAuth2 / OIDC Client Secret</label>
            <input
              type="password"
              className="form-input"
              placeholder="••••••••••••"
              value={ssoForm.client_secret || ''}
              onChange={(e) => setSsoForm({ ...ssoForm, client_secret: e.target.value })}
            />
          </div>

          <div className="form-group" style={{ marginBottom: '1rem' }}>
            <label className="form-label">Authorized Redirect URI</label>
            <input
              type="text"
              className="form-input"
              value={ssoForm.redirect_uri || 'https://credit.opticom.ng/api/v1/auth/sso-callback'}
              onChange={(e) => setSsoForm({ ...ssoForm, redirect_uri: e.target.value })}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1.25rem' }}>
            <div className="form-group">
              <label className="form-label">Default Role for New Users</label>
              <select
                className="form-select"
                value={ssoForm.default_role || 'ANALYST'}
                onChange={(e) => setSsoForm({ ...ssoForm, default_role: e.target.value })}
              >
                <option value="ANALYST">Credit Analyst</option>
                <option value="HRM">Head of Risk Management</option>
                <option value="BCC">BCC Member</option>
              </select>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', marginTop: '1.5rem', gap: '0.5rem' }}>
              <input
                type="checkbox"
                id="autoProvision"
                checked={ssoForm.auto_provision_users ?? true}
                onChange={(e) => setSsoForm({ ...ssoForm, auto_provision_users: e.target.checked })}
              />
              <label htmlFor="autoProvision" style={{ fontSize: '0.82rem', color: 'var(--text-primary)', cursor: 'pointer' }}>
                Auto-provision corporate accounts on first SSO login
              </label>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              className="btn btn-primary"
              onClick={() => handleSaveConfig('SSO_CONFIG', ssoForm)}
              disabled={savingKey === 'SSO_CONFIG'}
            >
              {savingKey === 'SSO_CONFIG' ? 'Saving SSO Settings...' : 'Save SSO / SSID Configuration'}
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: MFA & ACCESS CONTROL */}
      {activeTab === 'MFA' && (
        <div className="card" style={{ width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '1.25rem' }}>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: '8px',
              background: 'rgba(16, 185, 129, 0.12)',
              color: '#10b981',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}>
              <Lock size={22} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0, color: 'var(--text-highlight)' }}>
                Multi-Factor Authentication (MFA) & Session Policy
              </h2>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0 }}>
                Enforce step-up security verification for high-risk credit decisions and sanction authorities.
              </p>
            </div>
          </div>

          <div className="form-group" style={{ marginBottom: '1.25rem' }}>
            <label className="form-label">MFA Enforcement Policy</label>
            <select
              className="form-select"
              value={mfaForm.enforcement || 'HIGH_RISK_ONLY'}
              onChange={(e) => setMfaForm({ ...mfaForm, enforcement: e.target.value })}
            >
              <option value="HIGH_RISK_ONLY">HIGH-RISK ONLY (Enforced for BCC, MD Approvals & Treasury Disbursements)</option>
              <option value="ALL_STAFF">ALL STAFF (Mandatory 2FA on every login)</option>
              <option value="NONE">OPTIONAL / ADVISORY (Staff can enable voluntarily)</option>
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1.25rem' }}>
            <div className="form-group">
              <label className="form-label">Session Lifetime (Minutes)</label>
              <input
                type="number"
                className="form-input"
                placeholder="720"
                value={mfaForm.session_timeout_minutes || 720}
                onChange={(e) => setMfaForm({ ...mfaForm, session_timeout_minutes: parseInt(e.target.value) || 720 })}
              />
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Default: 720 mins (12-hour shift token)</span>
            </div>

            <div className="form-group">
              <label className="form-label">Max Failed Attempts Before Lockout</label>
              <input
                type="number"
                className="form-input"
                placeholder="5"
                value={mfaForm.max_failed_attempts || 5}
                onChange={(e) => setMfaForm({ ...mfaForm, max_failed_attempts: parseInt(e.target.value) || 5 })}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              className="btn btn-primary"
              onClick={() => handleSaveConfig('MFA_CONFIG', mfaForm)}
              disabled={savingKey === 'MFA_CONFIG'}
            >
              {savingKey === 'MFA_CONFIG' ? 'Saving Policy...' : 'Save MFA & Security Policy'}
            </button>
          </div>
        </div>
      )}

      {/* TAB 5: POLICY THRESHOLDS & WEBHOOKS */}
      {activeTab === 'POLICY' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', width: '100%' }}>

          {/* Pricing Hub Reference Notice */}
          <div style={{
            background: 'rgba(0, 150, 204, 0.06)',
            border: '1px solid rgba(0, 150, 204, 0.22)',
            borderRadius: '8px',
            padding: '0.85rem 1.15rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '0.84rem',
            flexWrap: 'wrap',
            gap: '0.75rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
              <span style={{
                background: '#0096cc',
                color: '#ffffff',
                fontSize: '0.68rem',
                fontWeight: 800,
                padding: '3px 8px',
                borderRadius: '4px',
                letterSpacing: '0.04em'
              }}>
                INTEREST PRICING
              </span>
              <span style={{ color: 'var(--text-highlight)' }}>
                Monetary Policy Rate (<strong>23% MPR</strong>), Risk Margin (<strong>5%</strong>), and Effective Lending Rate (<strong>28% APR</strong>) are configured in the <strong>Fee Schedule &amp; Bespoke</strong> hub.
              </span>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ fontSize: '0.78rem', padding: '0.35rem 0.75rem', fontWeight: 600 }}
              onClick={() => setActiveTab('FEES')}
            >
              Open Fee Schedule &amp; Pricing Hub →
            </button>
          </div>

          {/* SECTION 1: CREDIT ORIGINATION THRESHOLDS & APPROVAL LIMITS */}
          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '1.25rem' }}>
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '8px',
                background: 'rgba(239, 68, 68, 0.12)',
                color: '#ef4444',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                <Sliders size={22} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0, color: 'var(--text-highlight)' }}>
                  Credit Origination Thresholds &amp; Approval Limits
                </h2>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0 }}>
                  Deterministic limits enforced outside the AI narrative generator (PRD Sections 7 &amp; 17).
                </p>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.25rem', marginBottom: '1.25rem' }}>
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>BESTO Boundary Upper Limit (₦)</label>
                <input
                  type="number"
                  className="form-input"
                  style={{ fontFamily: 'var(--font-mono)', fontSize: '0.92rem' }}
                  value={policyForm.besto_max || 2000000}
                  onChange={(e) => setPolicyForm({ ...policyForm, besto_max: parseFloat(e.target.value) || 2000000 })}
                />
                <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Applications &le; ₦2M originate in BESTO</span>
              </div>

              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>OFL Direct Lower Threshold (₦)</label>
                <input
                  type="number"
                  className="form-input"
                  style={{ fontFamily: 'var(--font-mono)', fontSize: '0.92rem' }}
                  value={policyForm.direct_min || 2000000.01}
                  onChange={(e) => setPolicyForm({ ...policyForm, direct_min: parseFloat(e.target.value) || 2000000.01 })}
                />
                <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Applications &gt; ₦2M originate via Direct Portal</span>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.25rem', marginBottom: '1.25rem' }}>
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.8rem' }}>Analyst Limit (₦)</label>
                <input
                  type="number"
                  className="form-input"
                  style={{ fontFamily: 'var(--font-mono)', fontSize: '0.9rem' }}
                  value={policyForm.analyst_limit || 2000000}
                  onChange={(e) => setPolicyForm({ ...policyForm, analyst_limit: parseFloat(e.target.value) || 2000000 })}
                />
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Recommend &amp; review only</span>
              </div>

              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.8rem' }}>HRM Mandate Limit (₦)</label>
                <input
                  type="number"
                  className="form-input"
                  style={{ fontFamily: 'var(--font-mono)', fontSize: '0.9rem' }}
                  value={policyForm.hrm_limit || 5000000}
                  onChange={(e) => setPolicyForm({ ...policyForm, hrm_limit: parseFloat(e.target.value) || 5000000 })}
                />
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Initial risk review &amp; route to Head of BD</span>
              </div>

              <div className="form-group">
                <label className="form-label" style={{ color: '#0096cc', fontWeight: 700, fontSize: '0.8rem' }}>MD Mandate Limit (₦)</label>
                <input
                  type="number"
                  className="form-input"
                  style={{ borderColor: '#0096cc', fontWeight: 700, fontFamily: 'var(--font-mono)', fontSize: '0.9rem' }}
                  value={policyForm.md_limit || 20000000}
                  onChange={(e) => setPolicyForm({ ...policyForm, md_limit: parseFloat(e.target.value) || 20000000 })}
                />
                <span style={{ fontSize: '0.72rem', color: '#0096cc', fontWeight: 600 }}>Final sanction for facilities &le; ₦20M</span>
              </div>

              <div className="form-group">
                <label className="form-label" style={{ color: '#ef4444', fontWeight: 700, fontSize: '0.8rem' }}>BCC Sanction Limit (₦)</label>
                <input
                  type="number"
                  className="form-input"
                  style={{ borderColor: '#ef4444', fontWeight: 700, fontFamily: 'var(--font-mono)', fontSize: '0.9rem' }}
                  value={policyForm.bcc_limit || 20000000}
                  onChange={(e) => setPolicyForm({ ...policyForm, bcc_limit: parseFloat(e.target.value) || 20000000 })}
                />
                <span style={{ fontSize: '0.72rem', color: '#ef4444', fontWeight: 600 }}>Board Credit Committee required &gt; ₦20M</span>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '0.75rem', borderTop: '1px solid var(--border-subtle)' }}>
              <button
                className="btn btn-primary"
                onClick={() => handleSaveConfig('CREDIT_THRESHOLDS', policyForm)}
                disabled={savingKey === 'CREDIT_THRESHOLDS'}
              >
                {savingKey === 'CREDIT_THRESHOLDS' ? 'Saving Thresholds...' : 'Save Credit Origination Thresholds'}
              </button>
            </div>
          </div>

          {/* SECTION 2: INBOUND PARTNER WEBHOOKS & SECURITY GATEWAYS */}
          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '1.25rem' }}>
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '8px',
                background: 'rgba(0, 150, 204, 0.12)',
                color: '#0096cc',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                <Globe size={22} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0, color: 'var(--text-highlight)' }}>
                  Inbound Partner Webhooks &amp; Cryptographic Gateway
                </h2>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0 }}>
                  Cryptographic HMAC-SHA256 signature keys for BESTO retail ingestion and Youverify KYC callback verification.
                </p>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.25rem', marginBottom: '1.25rem' }}>
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>BESTO Retail Inbound Webhook Secret</label>
                <input
                  type="password"
                  className="form-input"
                  style={{ fontFamily: 'var(--font-mono)' }}
                  value={webhookForm.besto_webhook_secret || ''}
                  onChange={(e) => setWebhookForm({ ...webhookForm, besto_webhook_secret: e.target.value })}
                />
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  Shared secret for authenticating automated loan intake from BESTO
                </span>
              </div>

              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Youverify KYC Callback Secret</label>
                <input
                  type="password"
                  className="form-input"
                  style={{ fontFamily: 'var(--font-mono)' }}
                  value={webhookForm.youverify_webhook_secret || ''}
                  onChange={(e) => setWebhookForm({ ...webhookForm, youverify_webhook_secret: e.target.value })}
                />
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  Cryptographic signature used to verify asynchronous identity status webhooks
                </span>
              </div>
            </div>

            <div style={{
              background: 'var(--bg-dark)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '6px',
              padding: '0.85rem 1rem',
              marginBottom: '1.25rem'
            }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-highlight)', marginBottom: '0.5rem' }}>
                Registered Webhook Receiver Endpoints:
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', fontSize: '0.75rem', fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <span style={{ background: 'rgba(5, 150, 105, 0.15)', color: '#10b981', padding: '2px 6px', borderRadius: '4px', fontWeight: 700 }}>POST</span>
                  <span>/api/v1/intake/webhook/besto</span>
                  <span style={{ color: 'var(--text-muted)', marginLeft: 'auto' }}>BESTO Ingestion Listener</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <span style={{ background: 'rgba(5, 150, 105, 0.15)', color: '#10b981', padding: '2px 6px', borderRadius: '4px', fontWeight: 700 }}>POST</span>
                  <span>/api/v1/exceptions/youverify/webhook</span>
                  <span style={{ color: 'var(--text-muted)', marginLeft: 'auto' }}>Youverify Identity Callback</span>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '0.75rem', borderTop: '1px solid var(--border-subtle)' }}>
              <button
                className="btn btn-primary"
                onClick={() => handleSaveConfig('WEBHOOK_INTEGRATIONS', webhookForm)}
                disabled={savingKey === 'WEBHOOK_INTEGRATIONS'}
              >
                {savingKey === 'WEBHOOK_INTEGRATIONS' ? 'Saving Webhooks...' : 'Save Webhook Security Parameters'}
              </button>
            </div>
          </div>

          {/* SECTION 3: CREDITREGISTRY NIGERIA & CREDIT BUREAU POLICY */}
          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '1.25rem' }}>
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '8px',
                background: 'rgba(16, 185, 129, 0.12)',
                color: '#059669',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                <Shield size={22} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0, color: 'var(--text-highlight)' }}>
                  CreditRegistry Nigeria (AutoCred v8) &amp; Score Policy
                </h2>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0 }}>
                  Configure the AutoCred v8 gateway, applicant matching, report depth, SMARTScore cut-offs, and delinquency limits.
                </p>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.25rem', marginBottom: '1.25rem' }}>
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Integration Route</label>
                <select
                  className="form-input"
                  value={bureauForm.provider || 'CREDIT_REGISTRY'}
                  onChange={(e) => setBureauForm({ ...bureauForm, provider: e.target.value })}
                >
                  <option value="CREDIT_REGISTRY">Primary: CreditRegistry Nigeria (AutoCred API v8 — Opticom)</option>
                  <option value="YOUVERIFY_BUREAU">Fallback: Youverify Credit Report (CRC / FirstCentral)</option>
                  <option value="DIRECT_CRC_LIVECONNECT">Optional: Direct CRC LiveConnect</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Execution Mode</label>
                <select
                  className="form-input"
                  value={bureauForm.sandbox_mode ? 'SANDBOX' : 'LIVE'}
                  onChange={(e) => setBureauForm({ ...bureauForm, sandbox_mode: e.target.value === 'SANDBOX' })}
                >
                  <option value="LIVE">Live API (Production Endpoint)</option>
                  <option value="SANDBOX">Deterministic UAT Sandbox Simulator</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Minimum Acceptable Bureau Score (100–999)</label>
                <input
                  type="number"
                  min={100}
                  max={999}
                  className="form-input"
                  style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}
                  value={bureauForm.min_acceptable_score ?? 600}
                  onChange={(e) => setBureauForm({ ...bureauForm, min_acceptable_score: parseInt(e.target.value || '600', 10) })}
                />
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Scores below this cut-off trigger LOW_BUREAU_SCORE exception</span>
              </div>

              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Max Allowed Delinquency Days</label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  className="form-input"
                  style={{ fontFamily: 'var(--font-mono)' }}
                  value={bureauForm.max_delinquency_days_allowed ?? 30}
                  onChange={(e) => setBureauForm({ ...bureauForm, max_delinquency_days_allowed: parseInt(e.target.value || '30', 10) })}
                />
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Flags active arrears / NPL past threshold</span>
              </div>

              {bureauForm.provider === 'YOUVERIFY_BUREAU' && (
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Enquiry Reason (Youverify API)</label>
                  <input
                    type="text"
                    className="form-input"
                    style={{ fontFamily: 'var(--font-mono)' }}
                    placeholder="borrower_existing_credit"
                    value={bureauForm.enquiry_reason || 'borrower_existing_credit'}
                    onChange={(e) => setBureauForm({ ...bureauForm, enquiry_reason: e.target.value })}
                  />
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Mandatory Youverify parameter (e.g. borrower_existing_credit)</span>
                </div>
              )}
            </div>

            {(bureauForm.provider === 'CREDIT_REGISTRY' || !bureauForm.provider) && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', padding: '1rem', background: 'var(--bg-dark)', borderRadius: '8px', border: '1px solid var(--border-subtle)', marginBottom: '1rem' }}>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>CreditRegistry AutoCred v8 URL</label>
                  <input
                    type="text"
                    className="form-input"
                    style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}
                    value={bureauForm.creditregistry_base_url || ''}
                    onChange={(e) => setBureauForm({ ...bureauForm, creditregistry_base_url: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Subscriber ID</label>
                  <input
                    type="text"
                    className="form-input"
                    style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}
                    value={bureauForm.creditregistry_subscriber_id || ''}
                    onChange={(e) => setBureauForm({ ...bureauForm, creditregistry_subscriber_id: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Registered Agent Email</label>
                  <input
                    type="text"
                    className="form-input"
                    style={{ fontFamily: 'var(--font-mono)' }}
                    value={bureauForm.creditregistry_email || ''}
                    onChange={(e) => setBureauForm({ ...bureauForm, creditregistry_email: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Agent Password / API Secret</label>
                  <input
                    type="password"
                    className="form-input"
                    placeholder="Enter CreditRegistry API Password..."
                    value={bureauForm.creditregistry_password || ''}
                    onChange={(e) => setBureauForm({ ...bureauForm, creditregistry_password: e.target.value })}
                  />
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Required for live AutoCred v8 `/api/Login`. Keep credentials in server-side configuration.</span>
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Report Product ID</label>
                  <input
                    type="number"
                    min={200}
                    max={399}
                    className="form-input"
                    style={{ fontFamily: 'var(--font-mono)' }}
                    value={bureauForm.creditregistry_product ?? 203}
                    onChange={(e) => setBureauForm({ ...bureauForm, creditregistry_product: parseInt(e.target.value || '203', 10) })}
                  />
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Opticom&apos;s confirmed subscription is 203 (GetReport203).</span>
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Report ID Mode</label>
                  <select
                    className="form-input"
                    value={bureauForm.creditregistry_id_mode || 'correlated'}
                    onChange={(e) => setBureauForm({ ...bureauForm, creditregistry_id_mode: e.target.value })}
                  >
                    <option value="correlated">CorrelationID (recommended)</option>
                    <option value="registryid">RegistryID</option>
                  </select>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>CorrelationID groups lender records for the same person.</span>
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>AutoCred Enquiry Reason</label>
                  <select
                    className="form-input"
                    value={bureauForm.creditregistry_enquiry_reason || 'PersonalLoan'}
                    onChange={(e) => setBureauForm({ ...bureauForm, creditregistry_enquiry_reason: e.target.value })}
                  >
                    <option value="BusinessCredit">BusinessCredit</option>
                    <option value="PersonalLoan">PersonalLoan</option>
                    <option value="KYCCheck">KYCCheck</option>
                    <option value="CreditCardApplication">CreditCardApplication</option>
                    <option value="CreditReportOrderByOwner">CreditReportOrderByOwner</option>
                    <option value="AutoLoanOrLease">AutoLoanOrLease</option>
                    <option value="MortgageCredit">MortgageCredit</option>
                    <option value="EmploymentApplication">EmploymentApplication</option>
                    <option value="EquipmentLoanOrLease">EquipmentLoanOrLease</option>
                    <option value="ApplianceCredit">ApplianceCredit</option>
                    <option value="MicroLoan">MicroLoan</option>
                    <option value="NanoLoan">NanoLoan</option>
                    <option value="OverdraftAccountApplication">OverdraftAccountApplication</option>
                    <option value="ExistingAccountMonitoring">ExistingAccountMonitoring</option>
                    <option value="LineLimitReview">LineLimitReview</option>
                    <option value="HirePurchase">HirePurchase</option>
                    <option value="Insurance">Insurance</option>
                    <option value="MarketingOffer">MarketingOffer</option>
                    <option value="ApartmentRental">ApartmentRental</option>
                    <option value="CommercialPropertyRental">CommercialPropertyRental</option>
                    <option value="RegulatoryRequest">RegulatoryRequest</option>
                    <option value="TelecomService">TelecomService</option>
                    <option value="UtilityService">UtilityService</option>
                    <option value="SalaryAdvance">SalaryAdvance</option>
                    <option value="DebtConsolidation">DebtConsolidation</option>
                    <option value="StudentLoan">StudentLoan</option>
                    <option value="HomeEquityLoan">HomeEquityLoan</option>
                    <option value="Dispute">Dispute</option>
                    <option value="BankAccountApplication">BankAccountApplication</option>
                    <option value="Search">Search</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>History Length (Months)</label>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    className="form-input"
                    style={{ fontFamily: 'var(--font-mono)' }}
                    value={bureauForm.creditregistry_history_months ?? 84}
                    onChange={(e) => setBureauForm({ ...bureauForm, creditregistry_history_months: parseInt(e.target.value || '84', 10) })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Minimum Match Relevance</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    className="form-input"
                    style={{ fontFamily: 'var(--font-mono)' }}
                    value={bureauForm.creditregistry_min_relevance ?? 80}
                    onChange={(e) => setBureauForm({ ...bureauForm, creditregistry_min_relevance: parseInt(e.target.value || '80', 10)})}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Maximum Matches</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    className="form-input"
                    style={{ fontFamily: 'var(--font-mono)' }}
                    value={bureauForm.creditregistry_max_records ?? 10}
                    onChange={(e) => setBureauForm({ ...bureauForm, creditregistry_max_records: parseInt(e.target.value || '10', 10)})}
                  />
                </div>
              </div>
            )}

            <div style={{ marginBottom: '1rem' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', fontWeight: 600, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={bureauForm.auto_pull_guarantor !== false}
                  onChange={(e) => setBureauForm({ ...bureauForm, auto_pull_guarantor: e.target.checked })}
                />
                Automatically pull Guarantor BVN credit report alongside Applicant when Guarantor BVN is provided
              </label>
            </div>

            {bureauForm.provider === 'DIRECT_CRC_LIVECONNECT' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', padding: '1rem', background: 'var(--bg-dark)', borderRadius: '8px', border: '1px solid var(--border-subtle)', marginBottom: '1rem' }}>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Direct CRC Base URL</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="https://api.crccreditbureau.com/..."
                    value={bureauForm.direct_crc_base_url || ''}
                    onChange={(e) => setBureauForm({ ...bureauForm, direct_crc_base_url: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>Subscriber / Institution Code</label>
                  <input
                    type="text"
                    className="form-input"
                    value={bureauForm.direct_crc_subscriber_code || ''}
                    onChange={(e) => setBureauForm({ ...bureauForm, direct_crc_subscriber_code: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>CRC Client ID</label>
                  <input
                    type="text"
                    className="form-input"
                    value={bureauForm.direct_crc_client_id || ''}
                    onChange={(e) => setBureauForm({ ...bureauForm, direct_crc_client_id: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>CRC Secret Key</label>
                  <input
                    type="password"
                    className="form-input"
                    value={bureauForm.direct_crc_secret_key || ''}
                    onChange={(e) => setBureauForm({ ...bureauForm, direct_crc_secret_key: e.target.value })}
                  />
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-subtle)', flexWrap: 'wrap' }}>
              <div style={{ fontSize: '0.78rem', color: creditRegistryTestResult?.success ? '#047857' : 'var(--text-secondary)' }} aria-live="polite">
                {!creditRegistryTestResult && 'Tests saved credentials only; no applicant BVN is submitted.'}
                {creditRegistryTestResult && (
                  <>
                    <strong>{creditRegistryTestResult.status}</strong>: {creditRegistryTestResult.message}
                    {creditRegistryTestResult.transaction_id && ` Transaction ID: ${creditRegistryTestResult.transaction_id}`}
                  </>
                )}
              </div>
              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                <button
                  className="btn btn-secondary"
                  onClick={handleTestCreditRegistry}
                  disabled={testingCreditRegistry || savingKey === 'CREDIT_BUREAU_CONFIG'}
                  title="Uses the saved CreditRegistry credentials and does not submit an applicant lookup."
                >
                  {testingCreditRegistry ? 'Testing CreditRegistry Login...' : 'Test CreditRegistry Connection'}
                </button>
              <button
                className="btn btn-primary"
                onClick={() => handleSaveConfig('CREDIT_BUREAU_CONFIG', bureauForm)}
                disabled={savingKey === 'CREDIT_BUREAU_CONFIG'}
              >
                {savingKey === 'CREDIT_BUREAU_CONFIG' ? 'Saving Bureau Policy...' : 'Save Credit Bureau Settings'}
              </button>
              </div>
            </div>
          </div>

        </div>
      )}

      {/* TAB 6: MASTER & BESPOKE FACILITY FEES WITH CENTRALIZED MPR / APR PRICING */}
      {activeTab === 'FEES' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', width: '100%' }}>

          {/* SECTION 1: CBN BENCHMARK & COMMERCIAL PRICING POLICY (MPR / APR) */}
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <div style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '8px',
                  background: 'rgba(0, 150, 204, 0.12)',
                  color: '#0096cc',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}>
                  <Zap size={22} />
                </div>
                <div>
                  <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0, color: 'var(--text-highlight)' }}>
                    Central Bank of Nigeria (CBN) Benchmark &amp; Commercial Pricing Policy
                  </h2>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0.2rem 0 0 0' }}>
                    Decide regulatory Monetary Policy Rate (MPR), commercial risk spread, and effective lending rates (APR) driving all calculators and case workflows.
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleSaveAllPricingAndFees}
                disabled={savingFees}
                style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700 }}
              >
                <Save size={15} /> {savingFees ? 'Saving Pricing & Fees...' : 'Save All Pricing & Fee Schedules'}
              </button>
            </div>

            {/* Live Pricing Formula Banner */}
            <div style={{
              background: 'linear-gradient(135deg, rgba(0, 150, 204, 0.08) 0%, rgba(4, 19, 38, 0.04) 100%)',
              border: '1px solid rgba(0, 150, 204, 0.25)',
              borderRadius: '8px',
              padding: '0.85rem 1rem',
              marginBottom: '1.25rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.75rem'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                <span style={{
                  background: '#0096cc',
                  color: '#ffffff',
                  fontSize: '0.68rem',
                  fontWeight: 800,
                  padding: '3px 8px',
                  borderRadius: '4px',
                  letterSpacing: '0.04em'
                }}>
                  ACTIVE PRICING FORMULA
                </span>
                <span style={{ fontSize: '0.84rem', color: 'var(--text-highlight)' }}>
                  CBN MPR (<strong>{policyForm.cbn_mpr ?? 23.0}%</strong>) + Risk Spread (<strong>{policyForm.commercial_margin ?? 5.0}%</strong>) =
                  <strong style={{ color: '#0096cc', marginLeft: '0.4rem', fontSize: '1.05rem', fontFamily: 'var(--font-mono)' }}>
                    {policyForm.effective_apr ?? 28.0}% APR
                  </strong>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginLeft: '0.6rem' }}>
                    ({((policyForm.effective_apr ?? 28.0) / 12).toFixed(2)}% Monthly Rate / MPR equivalent)
                  </span>
                </span>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem' }}
                onClick={() => {
                  const mpr = policyForm.cbn_mpr ?? 23.0;
                  const margin = policyForm.commercial_margin ?? 5.0;
                  const autoApr = Math.round((mpr + margin) * 100) / 100;
                  setPolicyForm({ ...policyForm, effective_apr: autoApr });
                  showToast(`Synchronized APR: ${mpr}% + ${margin}% = ${autoApr}% APR`);
                }}
              >
                Sync APR = MPR + Spread
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '1rem' }}>
              <div className="form-group">
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                  <span>CBN MPR Benchmark (%)</span>
                </label>
                <input
                  type="number"
                  step="0.25"
                  className="form-input"
                  style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}
                  value={policyForm.cbn_mpr ?? 23.0}
                  onChange={(e) => {
                    const mpr = parseFloat(e.target.value) || 0;
                    const margin = policyForm.commercial_margin ?? 5.0;
                    setPolicyForm({
                      ...policyForm,
                      cbn_mpr: mpr,
                      effective_apr: Math.round((mpr + margin) * 100) / 100
                    });
                  }}
                />
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  CBN Monetary Policy Rate
                </span>
              </div>

              <div className="form-group">
                <label className="form-label">
                  Commercial Risk Margin (%)
                </label>
                <input
                  type="number"
                  step="0.25"
                  className="form-input"
                  style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}
                  value={policyForm.commercial_margin ?? 5.0}
                  onChange={(e) => {
                    const margin = parseFloat(e.target.value) || 0;
                    const mpr = policyForm.cbn_mpr ?? 23.0;
                    setPolicyForm({
                      ...policyForm,
                      commercial_margin: margin,
                      effective_apr: Math.round((mpr + margin) * 100) / 100
                    });
                  }}
                />
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  Opticom commercial risk spread
                </span>
              </div>

              <div className="form-group">
                <label className="form-label" style={{ color: '#0096cc', fontWeight: 700 }}>
                  Effective Lending Rate (APR %)
                </label>
                <input
                  type="number"
                  step="0.25"
                  className="form-input"
                  style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, borderColor: '#0096cc', color: '#0096cc' }}
                  value={policyForm.effective_apr ?? 28.0}
                  onChange={(e) => setPolicyForm({ ...policyForm, effective_apr: parseFloat(e.target.value) || 0 })}
                />
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  Applied across loan calculators
                </span>
              </div>

              <div className="form-group">
                <label className="form-label" style={{ color: '#10b981', fontWeight: 700 }}>
                  Monthly Equivalent Rate (MPR %)
                </label>
                <input
                  type="text"
                  readOnly
                  className="form-input"
                  style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, background: 'rgba(16, 185, 129, 0.08)', borderColor: '#10b981', color: '#10b981' }}
                  value={`${((policyForm.effective_apr ?? 28.0) / 12).toFixed(2)}% / month`}
                />
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  Annual APR broken down monthly
                </span>
              </div>
            </div>
          </div>

          {/* SECTION 2: OPTICOM MASTER FEE SCHEDULE & BESPOKE FEE CATALOG */}
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <div style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '8px',
                  background: 'rgba(16, 185, 129, 0.12)',
                  color: '#10b981',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}>
                  <Receipt size={22} />
                </div>
                <div>
                  <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0, color: 'var(--text-highlight)' }}>
                    Opticom Master Fee Schedule &amp; Bespoke Fee Catalog
                  </h2>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0.2rem 0 0 0' }}>
                    Configure basic Opticom standard charges and define bespoke fees that can be selected or customized in credit case workflows.
                  </p>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.65rem' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setIsAddFeeOpen(true)}
                  style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                >
                  <Plus size={15} /> Add Bespoke Fee
                </button>

                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleSaveAllPricingAndFees}
                  disabled={savingFees}
                  style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}
                >
                  <Save size={15} /> {savingFees ? 'Saving...' : 'Save All Pricing & Fee Schedules'}
                </button>
              </div>
            </div>

            {/* Statutory VAT Notice Banner */}
            <div style={{
              background: 'rgba(0, 150, 204, 0.06)',
              border: '1px solid rgba(0, 150, 204, 0.25)',
              borderRadius: '8px',
              padding: '0.75rem 1rem',
              marginBottom: '1.25rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '0.82rem'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <span style={{ background: '#0096cc', color: '#fff', fontSize: '0.7rem', fontWeight: 800, padding: '2px 7px', borderRadius: '4px' }}>
                  STATUTORY FIRS RULE
                </span>
                <span style={{ color: 'var(--text-highlight)' }}>
                  VAT (<strong>7.5%</strong>) is legally computed on facility service fees (Management &amp; Processing charges) rather than the debt principal.
                </span>
              </div>
              <span style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>
                RC: 347832
              </span>
            </div>

            {/* Modal: Add Bespoke Fee */}
            {isAddFeeOpen && (
              <div className="card" style={{ marginBottom: '1.5rem', background: 'rgba(16, 185, 129, 0.04)', border: '1px solid #10b981' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                  <h3 style={{ fontSize: '0.98rem', fontWeight: 700, margin: 0, color: '#10b981' }}>
                    + Define New Bespoke Facility Fee
                  </h3>
                  <button
                    onClick={() => setIsAddFeeOpen(false)}
                    style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1.1rem' }}
                  >
                    ✕
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label">Fee Title / Name *</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. Collateral Valuation Fee"
                      value={newFee.name}
                      onChange={(e) => setNewFee({ ...newFee, name: e.target.value })}
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Calculation Basis *</label>
                    <select
                      className="form-select"
                      value={newFee.fee_type}
                      onChange={(e) => setNewFee({ ...newFee, fee_type: e.target.value })}
                    >
                      <option value="PERCENTAGE">Percentage of Principal (%)</option>
                      <option value="FLAT">Flat Fixed Amount (₦)</option>
                      <option value="PERCENTAGE_OF_FEES">Percentage of Service Fees (%)</option>
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label">
                      Default Rate / Quantum ({newFee.fee_type === 'FLAT' ? '₦' : '%'}) *
                    </label>
                    <input
                      type="number"
                      step={newFee.fee_type === 'FLAT' ? '1000' : '0.005'}
                      className="form-input"
                      value={newFee.rate}
                      onChange={(e) => setNewFee({ ...newFee, rate: parseFloat(e.target.value) || 0 })}
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Description / Legal Basis</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. Independent valuation of pledged real estate or movable assets"
                      value={newFee.description}
                      onChange={(e) => setNewFee({ ...newFee, description: e.target.value })}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.82rem' }}>
                    <input
                      type="checkbox"
                      checked={newFee.is_mandatory_default}
                      onChange={(e) => setNewFee({ ...newFee, is_mandatory_default: e.target.checked })}
                    />
                    <span>Selected / Mandatory by default on new credit cases</span>
                  </label>

                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setIsAddFeeOpen(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        if (!newFee.name.trim()) {
                          showToast('Please enter a valid fee name.', 'error');
                          return;
                        }
                        const id = `fee_bespoke_${Date.now()}`;
                        const updated = [...feeCatalog, { ...newFee, id }];
                        setFeeCatalog(updated);
                        setIsAddFeeOpen(false);
                        setNewFee({
                          name: '',
                          fee_type: 'PERCENTAGE',
                          rate: 1.0,
                          is_mandatory_default: true,
                          description: ''
                        });
                        showToast(`Bespoke fee "${newFee.name}" added to catalog. Click "Save Fee Catalog" to persist.`);
                      }}
                    >
                      Add to Catalog
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Master Fee Catalog Table */}
            <div style={{ overflowX: 'auto', border: '1px solid var(--border-subtle)', borderRadius: '8px' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-dark)', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th style={{ padding: '0.75rem 1rem' }}>#</th>
                    <th style={{ padding: '0.75rem 1rem' }}>Fee Title</th>
                    <th style={{ padding: '0.75rem 1rem' }}>Calculation Basis</th>
                    <th style={{ padding: '0.75rem 1rem' }}>Rate / Quantum</th>
                    <th style={{ padding: '0.75rem 1rem' }}>Default State</th>
                    <th style={{ padding: '0.75rem 1rem' }}>Description</th>
                    <th style={{ padding: '0.75rem 1rem', textAlign: 'center' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {feeCatalog.map((item, idx) => (
                    <tr
                      key={item.id || idx}
                      style={{ borderBottom: '1px solid var(--border-subtle)', background: idx % 2 === 0 ? 'transparent' : 'rgba(255, 255, 255, 0.01)' }}
                    >
                      <td style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)' }}>{idx + 1}</td>
                      <td style={{ padding: '0.75rem 1rem', fontWeight: 600, color: 'var(--text-highlight)' }}>
                        <input
                          type="text"
                          className="form-input"
                          style={{ padding: '0.25rem 0.5rem', fontSize: '0.8rem', width: '180px' }}
                          value={item.name}
                          onChange={(e) => {
                            const updated = [...feeCatalog];
                            updated[idx] = { ...updated[idx], name: e.target.value };
                            setFeeCatalog(updated);
                          }}
                        />
                      </td>
                      <td style={{ padding: '0.75rem 1rem' }}>
                        <span style={{
                          fontSize: '0.72rem',
                          padding: '2px 6px',
                          borderRadius: '4px',
                          fontWeight: 600,
                          background: item.fee_type === 'PERCENTAGE'
                            ? 'rgba(0, 150, 204, 0.12)'
                            : item.fee_type === 'FLAT'
                              ? 'rgba(234, 179, 8, 0.12)'
                              : 'rgba(16, 185, 129, 0.12)',
                          color: item.fee_type === 'PERCENTAGE'
                            ? '#0096cc'
                            : item.fee_type === 'FLAT'
                              ? '#eab308'
                              : '#10b981'
                        }}>
                          {item.fee_type === 'PERCENTAGE' ? '% of Principal' : item.fee_type === 'FLAT' ? 'Flat Fixed (₦)' : '% of Fees (VAT)'}
                        </span>
                      </td>
                      <td style={{ padding: '0.75rem 1rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                          <input
                            type="number"
                            step={item.fee_type === 'FLAT' ? '1000' : '0.005'}
                            className="form-input"
                            style={{ padding: '0.25rem 0.5rem', fontSize: '0.8rem', width: '100px', fontFamily: 'var(--font-mono)' }}
                            value={item.rate}
                            onChange={(e) => {
                              const updated = [...feeCatalog];
                              updated[idx] = { ...updated[idx], rate: parseFloat(e.target.value) || 0 };
                              setFeeCatalog(updated);
                            }}
                          />
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                            {item.fee_type === 'FLAT' ? '₦' : '%'}
                          </span>
                        </div>
                      </td>
                      <td style={{ padding: '0.75rem 1rem' }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={!!item.is_mandatory_default}
                            onChange={(e) => {
                              const updated = [...feeCatalog];
                              updated[idx] = { ...updated[idx], is_mandatory_default: e.target.checked };
                              setFeeCatalog(updated);
                            }}
                          />
                          <span style={{ fontSize: '0.76rem', color: item.is_mandatory_default ? 'var(--text-highlight)' : 'var(--text-muted)' }}>
                            {item.is_mandatory_default ? 'Default Active' : 'Optional / Manual'}
                          </span>
                        </label>
                      </td>
                      <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)', maxWidth: '240px' }}>
                        <input
                          type="text"
                          className="form-input"
                          style={{ padding: '0.25rem 0.5rem', fontSize: '0.76rem', width: '100%' }}
                          value={item.description || ''}
                          onChange={(e) => {
                            const updated = [...feeCatalog];
                            updated[idx] = { ...updated[idx], description: e.target.value };
                            setFeeCatalog(updated);
                          }}
                        />
                      </td>
                      <td style={{ padding: '0.75rem 1rem', textAlign: 'center' }}>
                        {item.id?.startsWith('fee_bespoke_') ? (
                          <button
                            type="button"
                            onClick={() => {
                              const updated = feeCatalog.filter((_, i) => i !== idx);
                              setFeeCatalog(updated);
                              showToast(`Removed bespoke fee "${item.name}".`);
                            }}
                            style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer' }}
                            title="Delete Bespoke Fee"
                          >
                            <Trash2 size={15} />
                          </button>
                        ) : (
                          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Core Standard</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Live Interactive Fee Calculator on Sample Principal */}
            <div style={{ marginTop: '1.5rem', padding: '1rem', background: 'var(--bg-dark)', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
              <h3 style={{ fontSize: '0.9rem', fontWeight: 700, margin: '0 0 0.75rem 0', color: 'var(--text-highlight)' }}>
                Live Model Verification: Sample Facility Deduction Simulator (₦10,000,000)
              </h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem', fontSize: '0.8rem' }}>
                <div style={{ padding: '0.75rem', background: 'var(--bg-card)', borderRadius: '6px' }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Sample Principal</div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-highlight)', fontFamily: 'var(--font-mono)' }}>
                    ₦10,000,000.00
                  </div>
                </div>

                <div style={{ padding: '0.75rem', background: 'var(--bg-card)', borderRadius: '6px' }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Management + Processing (4%)</div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#0096cc', fontFamily: 'var(--font-mono)' }}>
                    ₦400,000.00
                  </div>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Mgt ₦200k + Proc ₦200k</div>
                </div>

                <div style={{ padding: '0.75rem', background: 'var(--bg-card)', borderRadius: '6px' }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>VAT on Fees (7.5%)</div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#eab308', fontFamily: 'var(--font-mono)' }}>
                    ₦30,000.00
                  </div>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>7.5% of ₦400k service fees</div>
                </div>

                <div style={{ padding: '0.75rem', background: 'var(--bg-card)', borderRadius: '6px' }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Stamp Duty (0.125%)</div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#8b5cf6', fontFamily: 'var(--font-mono)' }}>
                    ₦12,500.00
                  </div>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Statutory agreement stamp</div>
                </div>

                <div style={{ padding: '0.75rem', background: 'var(--bg-card)', borderRadius: '6px', border: '1px solid #10b981' }}>
                  <div style={{ color: '#10b981', fontSize: '0.72rem', fontWeight: 700 }}>Base Upfront Total &amp; Net Disbursed</div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#10b981', fontFamily: 'var(--font-mono)' }}>
                    ₦9,557,500.00
                  </div>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Total Deductions: ₦442,500.00 (4.425%)</div>
                </div>
              </div>
            </div>

          </div>
        </div>
      )}

    </div>
  );
};
