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
    <div style={{ background: '#0f172a', border: '1px solid #3b82f6', borderRadius: '10px', padding: '1.25rem', color: '#f8fafc', margin: '1rem 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
        <h3 style={{ fontSize: '1rem', fontWeight: 'bold' }}>🍪 Cookie &amp; Privacy Consent Preferences</h3>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          {savedStatus && (
            <span data-testid="cookie-consent-saved" style={{ fontSize: '0.75rem', background: 'rgba(16,185,129,0.2)', color: '#34d399', padding: '0.2rem 0.5rem', borderRadius: '4px' }}>
              Preferences Saved
            </span>
          )}
          <span style={{ fontSize: '0.75rem', background: 'rgba(59,130,246,0.2)', color: '#60a5fa', padding: '0.2rem 0.5rem', borderRadius: '4px' }}>
            BRD Compliant Banner
          </span>
        </div>
      </div>

      <p style={{ fontSize: '0.85rem', color: '#94a3b8', marginBottom: '1rem' }}>
        We use essential and analytics cookies to optimize user experience and adhere to DPDP &amp; GDPR compliance regulations.
      </p>

      {saveError && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: '0.75rem' }}>
          {saveError}
        </div>
      )}

      {showPreferences && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.5rem', marginBottom: '1rem', padding: '0.75rem', background: 'rgba(255,255,255,0.02)', borderRadius: '6px' }}>
          <label style={{ fontSize: '0.8rem', opacity: 0.7 }}><input type="checkbox" checked disabled /> Essential (Required)</label>
          <label style={{ fontSize: '0.8rem' }}><input type="checkbox" checked={acceptedCategories.functional} onChange={(e) => setAcceptedCategories({ ...acceptedCategories, functional: e.target.checked })} /> Functional</label>
          <label style={{ fontSize: '0.8rem' }}><input type="checkbox" checked={acceptedCategories.performance} onChange={(e) => setAcceptedCategories({ ...acceptedCategories, performance: e.target.checked })} /> Performance</label>
          <label style={{ fontSize: '0.8rem' }}><input type="checkbox" checked={acceptedCategories.analytics} onChange={(e) => setAcceptedCategories({ ...acceptedCategories, analytics: e.target.checked })} /> Analytics</label>
          <label style={{ fontSize: '0.8rem' }}><input type="checkbox" checked={acceptedCategories.advertising} onChange={(e) => setAcceptedCategories({ ...acceptedCategories, advertising: e.target.checked })} /> Advertising</label>
        </div>
      )}

      <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
        <button type="button" className="btn-secondary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={() => setShowPreferences(!showPreferences)}>
          {showPreferences ? 'Hide Options' : 'Customize Preferences'}
        </button>
        <button type="button" className="btn-secondary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={() => handleSave(false)}>
          Save Selection
        </button>
        <button type="button" className="btn-primary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={() => handleSave(true)}>
          Accept All
        </button>
      </div>
    </div>
  );
}
