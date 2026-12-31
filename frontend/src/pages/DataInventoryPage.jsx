import React, { useState, useEffect } from 'react';
import Header from '../components/Header';
import { listDataAssets, addDataAsset, listDataFlows, addDataFlow } from '../services/dataInventoryService';

export default function DataInventoryPage({ onNavigate }) {
  const [activeTab, setActiveTab] = useState('assets'); // 'assets' | 'flows'
  const [assets, setAssets] = useState([]);
  const [flows, setFlows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showAssetModal, setShowAssetModal] = useState(false);

  const [assetForm, setAssetForm] = useState({
    asset_name: '',
    asset_type: 'DATABASE',
    system_source: 'AWS RDS Postgres',
    data_categories: 'Customer PII, Payment Data',
    sensitivity_level: 'CONFIDENTIAL',
    location: 'US-East Cloud Data Center',
    retention_policy: '7 Years'
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const [assetList, flowList] = await Promise.all([
        listDataAssets(),
        listDataFlows()
      ]);
      setAssets(assetList);
      setFlows(flowList);
    } catch (err) {
      setError(err.message || 'Failed to load data inventory');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreateAsset = async (e) => {
    e.preventDefault();
    try {
      await addDataAsset(assetForm);
      setShowAssetModal(false);
      loadData();
    } catch (err) {
      alert(err.message || 'Failed to add data asset');
    }
  };

  return (
    <div className="app-container">
      <Header activeTab="datainventory" onNavigate={onNavigate} />
      <main className="main-content">
        <div className="page-header">
          <div>
            <h1 className="page-title">Data Asset Inventory & Data Flow Mapping</h1>
            <p className="page-subtitle">
              Classify personal data assets, map system data lineages, recipients, and encryption mechanisms.
            </p>
          </div>
          <button className="btn-primary" onClick={() => setShowAssetModal(true)}>+ Register Data Asset</button>
        </div>

        {/* Tab Selection */}
        <div className="tab-bar">
          <button
            className={`tab-btn ${activeTab === 'assets' ? 'active' : ''}`}
            onClick={() => setActiveTab('assets')}
          >
            Data Assets ({assets.length})
          </button>
          <button
            className={`tab-btn ${activeTab === 'flows' ? 'active' : ''}`}
            onClick={() => setActiveTab('flows')}
          >
            Data Flows ({flows.length})
          </button>
        </div>

        {loading ? (
          <div className="table-card table-state-container">
            <p className="state-message">Loading data inventory...</p>
          </div>
        ) : error ? (
          <div className="alert-error">{error}</div>
        ) : activeTab === 'assets' ? (
          <div className="table-card">
            <table className="risk-table">
              <thead>
                <tr>
                  <th>Asset Name</th>
                  <th>System Source</th>
                  <th>Data Categories</th>
                  <th>Sensitivity</th>
                  <th>Location</th>
                  <th>Retention</th>
                </tr>
              </thead>
              <tbody>
                {assets.map((a) => (
                  <tr key={a.id}>
                    <td className="risk-code">{a.asset_name} ({a.asset_type})</td>
                    <td>{a.system_source}</td>
                    <td style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>{a.data_categories}</td>
                    <td>
                      <span className={`status-badge ${a.sensitivity_level === 'RESTRICTED' || a.sensitivity_level === 'CONFIDENTIAL' ? 'status-cancelled' : 'status-granted'}`}>
                        {a.sensitivity_level}
                      </span>
                    </td>
                    <td>{a.location}</td>
                    <td>{a.retention_policy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-card">
            <table className="risk-table">
              <thead>
                <tr>
                  <th>Flow Name</th>
                  <th>Source Asset</th>
                  <th>Recipient / Target</th>
                  <th>Transfer Mechanism</th>
                  <th>Encryption</th>
                </tr>
              </thead>
              <tbody>
                {flows.map((f) => (
                  <tr key={f.id}>
                    <td style={{ fontWeight: 700, color: 'var(--kpi-green-text)' }}>{f.flow_name}</td>
                    <td>{f.source_asset_name} ({f.source_system})</td>
                    <td>{f.recipient_name}</td>
                    <td>{f.transfer_mechanism}</td>
                    <td className="risk-code">{f.encryption_status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Modal */}
        {showAssetModal && (
          <div className="modal-backdrop" onClick={() => setShowAssetModal(false)}>
            <div className="modal-card" style={{ maxWidth: '480px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2 className="modal-title">Register Data Asset</h2>
                <button type="button" className="btn-close" onClick={() => setShowAssetModal(false)}>&times;</button>
              </div>
              <form onSubmit={handleCreateAsset} className="risk-form">
                <div className="form-group">
                  <label>Asset Name</label>
                  <input type="text" value={assetForm.asset_name} onChange={(e) => setAssetForm({ ...assetForm, asset_name: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label>System / Source</label>
                  <input type="text" value={assetForm.system_source} onChange={(e) => setAssetForm({ ...assetForm, system_source: e.target.value })} required />
                </div>
                <div className="form-grid">
                  <div className="form-group">
                    <label>Sensitivity</label>
                    <select value={assetForm.sensitivity_level} onChange={(e) => setAssetForm({ ...assetForm, sensitivity_level: e.target.value })}>
                      <option value="PUBLIC">Public</option>
                      <option value="INTERNAL">Internal</option>
                      <option value="CONFIDENTIAL">Confidential</option>
                      <option value="RESTRICTED">Restricted</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Location</label>
                    <input type="text" value={assetForm.location} onChange={(e) => setAssetForm({ ...assetForm, location: e.target.value })} required />
                  </div>
                </div>
                <div className="modal-actions">
                  <button type="button" className="btn-secondary" onClick={() => setShowAssetModal(false)}>Cancel</button>
                  <button type="submit" className="btn-primary">Register Asset</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
