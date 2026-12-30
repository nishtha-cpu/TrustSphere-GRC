import React, { useEffect, useState } from 'react';
import Header from '../components/Header';
import PolicyTable from '../components/policy/PolicyTable';
import PolicyForm from '../components/policy/PolicyForm';
import {
  getPolicies,
  getPolicyDashboard,
  createPolicy,
  updatePolicy,
  deletePolicy,
} from '../services/policyService';
import { useAuth } from '../context/AuthContext';
import { hasAnyRole } from '../utils/roleUtils';

const WRITE_ROLES = ['POLICY_MGR', 'TENANT_ADMIN', 'SYSTEM_ADMIN'];
const DELETE_ROLES = ['TENANT_ADMIN', 'SYSTEM_ADMIN'];

export default function PolicyManagementPage({ onNavigate, onViewPolicy }) {
  const { user } = useAuth();
  const canWrite = hasAnyRole(user, WRITE_ROLES);
  const canDelete = hasAnyRole(user, DELETE_ROLES);

  const [policies, setPolicies] = useState([]);
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [selectedPolicy, setSelectedPolicy] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const loadPoliciesData = async () => {
    try {
      setLoading(true);
      setError(null);

      const params = {};
      if (search.trim()) params.search = search.trim();
      if (statusFilter) params.status = statusFilter;
      if (typeFilter) params.policy_type = typeFilter;

      const [listData, dashData] = await Promise.all([
        getPolicies(params),
        getPolicyDashboard().catch(() => null),
      ]);
      setPolicies(listData || []);
      if (dashData) setDashboard(dashData);
    } catch (err) {
      console.error('Failed to fetch policies:', err);
      setError(err.message || 'Failed to load policies');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      loadPoliciesData();
    }, 250);
    return () => clearTimeout(timer);
  }, [search, statusFilter, typeFilter]);

  const handleOpenCreate = () => {
    setSelectedPolicy(null);
    setShowForm(true);
  };

  const handleOpenEdit = (policy) => {
    setSelectedPolicy(policy);
    setShowForm(true);
  };

  const handleFormSubmit = async (formData) => {
    if (selectedPolicy && selectedPolicy.id) {
      await updatePolicy(selectedPolicy.id, formData);
    } else {
      await createPolicy(formData);
    }
  };

  const handleFormSuccess = () => {
    setShowForm(false);
    setSelectedPolicy(null);
    loadPoliciesData();
  };

  const handleDeletePolicy = async (policyId) => {
    if (deletingId) return;
    const confirmed = window.confirm(
      'Are you sure you want to delete this policy? This action will soft-delete the policy and hide it from active view.'
    );
    if (!confirmed) return;

    try {
      setDeletingId(policyId);
      await deletePolicy(policyId);
      await loadPoliciesData();
    } catch (err) {
      console.error('Failed to delete policy:', err);
      alert(`Error deleting policy: ${err.message}`);
    } finally {
      setDeletingId(null);
    }
  };

  const summary = dashboard?.summary || {
    total_policies: policies.length,
    draft_policies: policies.filter((p) => p.status === 'DRAFT').length,
    pending_approvals: policies.filter((p) => ['SUBMITTED_FOR_REVIEW', 'UNDER_REVIEW'].includes(p.status)).length,
    published_policies: policies.filter((p) => p.status === 'PUBLISHED').length,
    rejected_policies: policies.filter((p) => p.status === 'REJECTED').length,
    total_documents: 0,
  };

  return (
    <div className="app-container">
      <Header activeTab="policies" onNavigate={onNavigate} />

      <main className="main-content">
        <div className="page-header">
          <div>
            <h1 className="page-title">Policy Management &amp; Approval Governance</h1>
            <p className="page-subtitle">
              Author policies, manage immutable versions, upload controlled policy documents, and enforce review approvals
            </p>
          </div>
          {canWrite && (
            <button type="button" className="btn-primary" onClick={handleOpenCreate}>
              + Create Policy
            </button>
          )}
        </div>

        {/* Policy Dashboard KPI Cards (Live Database Summary) */}
        <div className="kpi-grid" style={{ marginBottom: '1.5rem' }} data-testid="policy-dashboard-kpis">
          <div className="kpi-card kpi-card-blue">
            <div>
              <div className="kpi-label">Total Policies</div>
              <div className="kpi-value kpi-value-blue">{summary.total_policies}</div>
              <div className="kpi-caption">{summary.total_documents || 0} documents attached</div>
            </div>
          </div>
          <div className="kpi-card kpi-card-amber">
            <div>
              <div className="kpi-label">Draft Policies</div>
              <div className="kpi-value kpi-value-amber">{summary.draft_policies}</div>
              <div className="kpi-caption">Awaiting submission</div>
            </div>
          </div>
          <div className="kpi-card kpi-card-purple">
            <div>
              <div className="kpi-label">Pending Approvals</div>
              <div className="kpi-value kpi-value-purple">{summary.pending_approvals}</div>
              <div className="kpi-caption">Submitted or in review</div>
            </div>
          </div>
          <div className="kpi-card kpi-card-green">
            <div>
              <div className="kpi-label">Published Policies</div>
              <div className="kpi-value kpi-value-green">{summary.published_policies}</div>
              <div className="kpi-caption">Active standards</div>
            </div>
          </div>
          <div className="kpi-card kpi-card-rose">
            <div>
              <div className="kpi-label">Rejected Policies</div>
              <div className="kpi-value kpi-value-rose">{summary.rejected_policies}</div>
              <div className="kpi-caption">Returned for fixes</div>
            </div>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="filter-bar" style={{ display: 'flex', gap: '0.85rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: '240px' }}>
            <input
              type="text"
              className="search-input"
              style={{ width: '100%' }}
              placeholder="Search by policy code or title..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div style={{ minWidth: '180px' }}>
            <select
              className="search-input"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by Policy Status"
            >
              <option value="">All Statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="SUBMITTED_FOR_REVIEW">Submitted for Review</option>
              <option value="UNDER_REVIEW">Under Review</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
              <option value="PUBLISHED">Published</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </div>

          <div style={{ minWidth: '180px' }}>
            <select
              className="search-input"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              aria-label="Filter by Policy Domain"
            >
              <option value="">All Domains</option>
              <option value="PRIVACY">Privacy</option>
              <option value="INFORMATION_SECURITY">Information Security</option>
              <option value="ACCESS_CONTROL">Access Control</option>
              <option value="DATA_RETENTION">Data Retention</option>
              <option value="INCIDENT_RESPONSE">Incident Response</option>
              <option value="BUSINESS_CONTINUITY">Business Continuity</option>
              <option value="ACCEPTABLE_USE">Acceptable Use</option>
              <option value="THIRD_PARTY">Third Party</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
        </div>

        {error && <div className="alert-error">{error}</div>}
        {loading && <div className="state-message">Loading governance policies...</div>}

        {!loading && (
          <PolicyTable
            policies={policies}
            onView={onViewPolicy}
            onEdit={handleOpenEdit}
            onDelete={handleDeletePolicy}
            deletingId={deletingId}
            canEdit={canWrite}
            canDelete={canDelete}
          />
        )}

        {/* Recently Updated Policies & Recent Version Activity */}
        {dashboard && (dashboard.recently_updated?.length > 0 || dashboard.recent_versions?.length > 0) && (
          <div className="overview-grid" style={{ marginTop: '1.5rem' }}>
            <div className="surface-card">
              <h3 className="card-title">Recently Updated Policies</h3>
              {dashboard.recently_updated?.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                  {dashboard.recently_updated.map((p) => (
                    <div key={p.id} className="doc-item-card" style={{ padding: '0.55rem 0.75rem' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.86rem', color: '#0f172a' }}>
                          {p.policy_code} &mdash; {p.title}
                        </div>
                        <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                          Owner: {p.owner_name} &bull; {new Date(p.updated_at).toLocaleDateString()}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '0.25rem 0.55rem', fontSize: '0.74rem' }}
                        onClick={() => onViewPolicy(p.id)}
                      >
                        Open
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="state-message">No recent policy updates.</div>
              )}
            </div>

            <div className="surface-card">
              <h3 className="card-title">Recent Version History</h3>
              {dashboard.recent_versions?.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                  {dashboard.recent_versions.map((v) => (
                    <div key={v.id} className="doc-item-card" style={{ padding: '0.55rem 0.75rem' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.86rem', color: '#0f172a' }}>
                          {v.policy_code} ({v.version_number})
                        </div>
                        <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                          {v.change_summary || v.version_label || 'Version update'} &bull; By {v.created_by_name}
                        </div>
                      </div>
                      <span className="status-pill status-draft">{v.status}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="state-message">No policy versions authored yet.</div>
              )}
            </div>
          </div>
        )}

        {/* Policy Form Modal */}
        {showForm && (
          <PolicyForm
            initialData={selectedPolicy}
            onClose={() => {
              setShowForm(false);
              setSelectedPolicy(null);
            }}
            onSuccess={handleFormSuccess}
            onSubmitForm={handleFormSubmit}
          />
        )}
      </main>
    </div>
  );
}
