import React, { useState } from 'react';
import { recordCookieConsent } from '../../services/cookieService';

const STORAGE_KEY = 'trustsphere_cookie_consent';

function loadSavedPreferences() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.categories) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

export default function CookieConsentBanner({ onConsentSaved }) {
  const saved = loadSavedPreferences();
  const [showPreferences, setShowPreferences] = useState(false);
  const [acceptedCategories, setAcceptedCategories] = useState(() => (
    saved?.categories || {
      essential: true,
      functional: false,
      performance: false,
      analytics: false,
      advertising: false
    }
  ));
  const [savedStatus, setSavedStatus] = useState(Boolean(saved));
  const [saveError, setSaveError] = useState('');

  const handleSave = async (allAccepted = false) => {
    setSaveError('');
    const nextCategories = {
      essential: true,
      functional: allAccepted ? true : Boolean(acceptedCategories.functional),
      performance: allAccepted ? true : Boolean(acceptedCategories.performance),
      analytics: allAccepted ? true : Boolean(acceptedCategories.analytics),
      advertising: allAccepted ? true : Boolean(acceptedCategories.advertising)
    };

    const existingSession = loadSavedPreferences()?.session_identifier;
    const session = existingSession || `SESS_${Math.random().toString(36).substring(2, 10)}`;
    const payload = {
      session_identifier: session,
      essential_accepted: true,
      functional_accepted: nextCategories.functional,
      performance_accepted: nextCategories.performance,
      analytics_accepted: nextCategories.analytics,
      advertising_accepted: nextCategories.advertising,
      language: navigator.language || 'en'
    };

    try {
      await recordCookieConsent(payload);
      setAcceptedCategories(nextCategories);
      setSavedStatus(true);
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ session_identifier: session, categories: nextCategories })
        );
      } catch {
        // Ignore storage quota errors
      }
      if (onConsentSaved) onConsentSaved(payload);
    } catch (err) {
      console.error('Consent save error:', err);
      setSaveError(err.message || 'Failed to save cookie preferences');
    }
  };

  return (
    <div className="cookie-banner-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem', flexWrap: 'wrap', gap: '0.5rem' }}>
        <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)' }}>Cookie &amp; Privacy Consent Preferences</h3>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          {savedStatus && (
            <span data-testid="cookie-consent-saved" className="status-badge status-granted">
              Preferences Saved
            </span>
          )}
          <span className="status-badge status-planned">
            BRD Compliant Banner
          </span>
        </div>
      </div>

      <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
        We use essential and analytics cookies to optimize user experience and adhere to DPDP &amp; GDPR compliance regulations.
      </p>

      {saveError && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: '0.75rem' }}>
          {saveError}
        </div>
      )}

      {showPreferences && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.6rem', marginBottom: '1rem', padding: '0.85rem', background: 'var(--bg-subtle)', border: '1px solid var(--card-border)', borderRadius: '8px', color: 'var(--text-main)' }}>
          <label style={{ fontSize: '0.82rem', opacity: 0.75, display: 'flex', alignItems: 'center', gap: '0.4rem' }}><input type="checkbox" checked disabled /> Essential (Required)</label>
          <label style={{ fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}><input type="checkbox" checked={acceptedCategories.functional} onChange={(e) => setAcceptedCategories({ ...acceptedCategories, functional: e.target.checked })} /> Functional</label>
          <label style={{ fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}><input type="checkbox" checked={acceptedCategories.performance} onChange={(e) => setAcceptedCategories({ ...acceptedCategories, performance: e.target.checked })} /> Performance</label>
          <label style={{ fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}><input type="checkbox" checked={acceptedCategories.analytics} onChange={(e) => setAcceptedCategories({ ...acceptedCategories, analytics: e.target.checked })} /> Analytics</label>
          <label style={{ fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}><input type="checkbox" checked={acceptedCategories.advertising} onChange={(e) => setAcceptedCategories({ ...acceptedCategories, advertising: e.target.checked })} /> Advertising</label>
        </div>
      )}

      <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button type="button" className="btn-secondary" style={{ padding: '0.45rem 0.85rem', fontSize: '0.82rem' }} onClick={() => setShowPreferences(!showPreferences)}>
          {showPreferences ? 'Hide Options' : 'Customize Preferences'}
        </button>
        <button type="button" className="btn-secondary" style={{ padding: '0.45rem 0.85rem', fontSize: '0.82rem' }} onClick={() => handleSave(false)}>
          Save Selection
        </button>
        <button type="button" className="btn-primary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.82rem' }} onClick={() => handleSave(true)}>
          Accept All
        </button>
      </div>
    </div>
  );
}
