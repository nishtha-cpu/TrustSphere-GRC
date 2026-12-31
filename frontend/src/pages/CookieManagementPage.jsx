import React, { useState, useEffect } from 'react';
import Header from '../components/Header';
import CookieConsentBanner from '../components/cookie/CookieConsentBanner';
import { listCookies, addCookie, getCookieAnalytics } from '../services/cookieService';

export default function CookieManagementPage({ onNavigate }) {
  const [cookies, setCookies] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showAddModal, setShowAddModal] = useState(false);

  const [formData, setFormData] = useState({
    name: '',
    domain: '',
    provider: '',
    category: 'ESSENTIAL',
    party_type: 'FIRST_PARTY',
    duration: '1 Year',
    description: ''
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const [cookieList, analyticsData] = await Promise.all([
        listCookies(),
        getCookieAnalytics()
      ]);
      setCookies(cookieList);
      setAnalytics(analyticsData);
    } catch (err) {
      setError(err.message || 'Failed to load cookie management data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleAdd = async (e) => {
    e.preventDefault();
    try {
      await addCookie(formData);
      setShowAddModal(false);
      loadData();
    } catch (err) {
      alert(err.message || 'Failed to add cookie');
    }
  };

  return (
    <div className="app-container">
      <Header activeTab="cookie" onNavigate={onNavigate} />
      <main className="main-content">
        <div className="page-header">
          <div>
            <h1 className="page-title">Cookie Discovery & Compliance Management</h1>
            <p className="page-subtitle">
              Inventory cookies, classify compliance categories, monitor banner acceptance rate, and track consent statistics.
            </p>
          </div>
          <button className="btn-primary" onClick={() => setShowAddModal(true)}>+ Register Cookie</button>
        </div>

        {/* Live Banner Demonstration */}
        <CookieConsentBanner onConsentSaved={() => loadData()} />

        {/* Analytics Summary */}
        {analytics && (
          <div className="kpi-grid">
            <div className="kpi-card kpi-card-purple">
              <div>
                <div className="kpi-label">Total Discovered Cookies</div>
                <div className="kpi-value kpi-value-purple">{analytics.total_cookies || 0}</div>
              </div>
            </div>
            <div className="kpi-card kpi-card-blue">
              <div>
                <div className="kpi-label">Banner Sessions Recorded</div>
                <div className="kpi-value kpi-value-blue">{analytics.analytics?.total_sessions || 0}</div>
              </div>
            </div>
            <div className="kpi-card kpi-card-green">
              <div>
                <div className="kpi-label">Banner Acceptance Rate</div>
                <div className="kpi-value kpi-value-green">{analytics.analytics?.consent_rate_percentage || 0}%</div>
              </div>
            </div>
          </div>
        )}

        {/* Inventory Table */}
        {loading ? (
          <div className="table-card table-state-container">
            <p className="state-message">Loading cookie inventory...</p>
          </div>
        ) : error ? (
          <div className="alert-error">{error}</div>
        ) : (
          <div className="table-card">
            <table className="risk-table">
              <thead>
                <tr>
                  <th>Cookie Name</th>
                  <th>Domain / Provider</th>
                  <th>Party Type</th>
                  <th>Category</th>
                  <th>Duration</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {cookies.map((c) => (
                  <tr key={c.id}>
                    <td className="risk-code">{c.name}</td>
                    <td>{c.domain} ({c.provider})</td>
                    <td>{c.party_type}</td>
                    <td>
                      <span className="status-badge status-granted">{c.category}</span>
                    </td>
                    <td>{c.duration}</td>
                    <td>{c.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Add Modal */}
        {showAddModal && (
          <div className="modal-backdrop" onClick={() => setShowAddModal(false)}>
            <div className="modal-card" style={{ maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2 className="modal-title">Register Discovered Cookie</h2>
                <button type="button" className="btn-close" onClick={() => setShowAddModal(false)}>&times;</button>
              </div>
              <form onSubmit={handleAdd} className="risk-form">
                <div className="form-group">
                  <label>Cookie Name</label>
                  <input type="text" value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label>Domain</label>
                  <input type="text" value={formData.domain} onChange={(e) => setFormData({ ...formData, domain: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label>Category</label>
                  <select value={formData.category} onChange={(e) => setFormData({ ...formData, category: e.target.value })}>
                    <option value="ESSENTIAL">Essential</option>
                    <option value="FUNCTIONAL">Functional</option>
                    <option value="PERFORMANCE">Performance</option>
                    <option value="ANALYTICS">Analytics</option>
                    <option value="ADVERTISING">Advertising</option>
                  </select>
                </div>
                <div className="modal-actions">
                  <button type="button" className="btn-secondary" onClick={() => setShowAddModal(false)}>Cancel</button>
                  <button type="submit" className="btn-primary">Register</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
