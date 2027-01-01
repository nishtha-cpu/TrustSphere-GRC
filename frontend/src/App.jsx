import React, { useEffect, useState } from 'react';
import { useAuth } from './context/AuthContext';
import { canAccessView, getDefaultViewForUser } from './utils/roleUtils';
import LoginPage from './pages/LoginPage';
import ComplianceDashboardPage from './pages/ComplianceDashboardPage';
import RiskRegister from './pages/RiskRegister';
import RiskMatrixPage from './pages/RiskMatrixPage';
import AuditManagementPage from './pages/AuditManagementPage';
import AuditDetailsPage from './pages/AuditDetailsPage';
import PolicyManagementPage from './pages/PolicyManagementPage';
import PolicyDetailsPage from './pages/PolicyDetailsPage';
import ComplianceAutomationPage from './pages/ComplianceAutomationPage';
import ConsentManagementPage from './pages/ConsentManagementPage';
import ConsentDetailsPage from './pages/ConsentDetailsPage';
import DSRManagementPage from './pages/DSRManagementPage';
import PreferenceCenterPage from './pages/PreferenceCenterPage';
import DPIAManagementPage from './pages/DPIAManagementPage';
import CookieManagementPage from './pages/CookieManagementPage';
import RoPAManagementPage from './pages/RoPAManagementPage';
import DataInventoryPage from './pages/DataInventoryPage';
import TPRMManagementPage from './pages/TPRMManagementPage';
import IncidentManagementPage from './pages/IncidentManagementPage';
import './App.css';

export default function App() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const defaultView = getDefaultViewForUser(user);
  const [currentView, setCurrentView] = useState(defaultView);
  const [selectedAuditId, setSelectedAuditId] = useState(null);
  const [selectedPolicyId, setSelectedPolicyId] = useState(null);
  const [selectedConsentId, setSelectedConsentId] = useState(null);

  const authUserKey = user
    ? `${user.userId || user.id || user.email || ''}:${(user.roles || []).map((r) => r?.code || r).join(',')}`
    : '';

  useEffect(() => {
    setCurrentView(getDefaultViewForUser(user));
    setSelectedAuditId(null);
    setSelectedPolicyId(null);
    setSelectedConsentId(null);
  }, [authUserKey]);

  const handleViewAudit = (auditId) => {
    setSelectedAuditId(auditId);
    setCurrentView('audit-details');
  };

  const handleViewPolicy = (policyId) => {
    setSelectedPolicyId(policyId);
    setCurrentView('policy-details');
  };

  const handleViewConsent = (consentId) => {
    setSelectedConsentId(consentId);
    setCurrentView('consent-details');
  };

  if (isLoading) {
    return (
      <div className="login-container">
        <div className="loading-spinner">Authenticating...</div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginPage />;
  }

  const activeView = canAccessView(user, currentView) ? currentView : defaultView;

  if (activeView === 'dashboard') {
    return <ComplianceDashboardPage onNavigate={setCurrentView} />;
  }

  if (activeView === 'matrix') {
    return <RiskMatrixPage onNavigate={setCurrentView} />;
  }

  if (activeView === 'audits') {
    return (
      <AuditManagementPage
        onNavigate={setCurrentView}
        onViewAudit={handleViewAudit}
      />
    );
  }

  if (activeView === 'audit-details') {
    return (
      <AuditDetailsPage
        auditId={selectedAuditId}
        onNavigate={setCurrentView}
        onBack={() => setCurrentView('audits')}
      />
    );
  }

  if (activeView === 'policies') {
    return (
      <PolicyManagementPage
        onNavigate={setCurrentView}
        onViewPolicy={handleViewPolicy}
      />
    );
  }

  if (activeView === 'policy-details') {
    return (
      <PolicyDetailsPage
        policyId={selectedPolicyId}
        onNavigate={setCurrentView}
        onBack={() => setCurrentView('policies')}
      />
    );
  }

  if (activeView === 'compliance') {
    return <ComplianceAutomationPage onNavigate={setCurrentView} />;
  }

  if (activeView === 'consent') {
    return (
      <ConsentManagementPage
        onNavigate={setCurrentView}
        onViewConsent={handleViewConsent}
      />
    );
  }

  if (activeView === 'consent-details') {
    return (
      <ConsentDetailsPage
        consentId={selectedConsentId}
        onNavigate={setCurrentView}
        onBack={() => setCurrentView('consent')}
      />
    );
  }

  if (activeView === 'dsr' || activeView === 'dprm') {
    return <DSRManagementPage onNavigate={setCurrentView} />;
  }

  if (activeView === 'preferences') {
    return <PreferenceCenterPage onNavigate={setCurrentView} />;
  }

  if (activeView === 'dpia') {
    return <DPIAManagementPage onNavigate={setCurrentView} />;
  }

  if (activeView === 'cookie') {
    return <CookieManagementPage onNavigate={setCurrentView} />;
  }

  if (activeView === 'ropa') {
    return <RoPAManagementPage onNavigate={setCurrentView} />;
  }

  if (activeView === 'datainventory') {
    return <DataInventoryPage onNavigate={setCurrentView} />;
  }

  if (activeView === 'tprm') {
    return <TPRMManagementPage onNavigate={setCurrentView} />;
  }

  if (activeView === 'incident') {
    return <IncidentManagementPage onNavigate={setCurrentView} />;
  }

  if (activeView === 'register') {
    return <RiskRegister onNavigate={setCurrentView} />;
  }

  return <PreferenceCenterPage onNavigate={setCurrentView} />;
}
