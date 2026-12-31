import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { extractRoleCodes, canAccessView } from '../utils/roleUtils';
import { getNotifications, markAllNotificationsRead, markNotificationRead } from '../services/complianceService';

const NAV_GROUPS = [
  {
    title: 'Governance & Risk',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
      { id: 'register', label: 'Risk Register', icon: 'shield' },
      { id: 'audits', label: 'Audits', icon: 'clipboard' },
      { id: 'policies', label: 'Policies', icon: 'file' },
      { id: 'compliance', label: 'Compliance', icon: 'checkCircle' },
    ],
  },
  {
    title: 'Privacy & Consent',
    items: [
      { id: 'consent', label: 'Consent', icon: 'checkCircle' },
      { id: 'preferences', label: 'Preference Center', icon: 'sliders' },
      { id: 'dprm', matchTabs: ['dsr', 'dprm'], label: 'DPRM', icon: 'users' },
      { id: 'cookie', label: 'Cookie', icon: 'cookie' },
      { id: 'dpia', label: 'PIA/DPIA', icon: 'activity' },
    ],
  },
  {
    title: 'Data & Assurance',
    items: [
      { id: 'ropa', label: 'RoPA', icon: 'layers' },
      { id: 'datainventory', label: 'Data Mapping', icon: 'database' },
      { id: 'tprm', label: 'TPRM', icon: 'briefcase' },
      { id: 'incident', label: 'Incidents', icon: 'alert' },
    ],
  },
];

function NavIcon({ name }) {
  const props = {
    width: 17,
    height: 17,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
  };

  switch (name) {
    case 'dashboard':
      return (
        <svg {...props}>
          <rect x="3" y="3" width="7" height="9" rx="1.5" />
          <rect x="14" y="3" width="7" height="5" rx="1.5" />
          <rect x="14" y="12" width="7" height="9" rx="1.5" />
          <rect x="3" y="16" width="7" height="5" rx="1.5" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...props}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      );
    case 'clipboard':
      return (
        <svg {...props}>
          <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
          <rect x="9" y="3" width="6" height="4" rx="1" />
          <path d="m9 14 2 2 4-4" />
        </svg>
      );
    case 'file':
      return (
        <svg {...props}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
      );
    case 'checkCircle':
      return (
        <svg {...props}>
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
          <polyline points="22 4 12 14.01 9 11.01" />
        </svg>
      );
    case 'sliders':
      return (
        <svg {...props}>
          <line x1="4" y1="21" x2="4" y2="14" />
          <line x1="4" y1="10" x2="4" y2="3" />
          <line x1="12" y1="21" x2="12" y2="12" />
          <line x1="12" y1="8" x2="12" y2="3" />
          <line x1="20" y1="21" x2="20" y2="16" />
          <line x1="20" y1="12" x2="20" y2="3" />
          <line x1="1" y1="14" x2="7" y2="14" />
          <line x1="9" y1="8" x2="15" y2="8" />
          <line x1="17" y1="16" x2="23" y2="16" />
        </svg>
      );
    case 'users':
      return (
        <svg {...props}>
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case 'cookie':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <circle cx="9" cy="10" r="1" />
          <circle cx="15" cy="9" r="1" />
          <circle cx="13" cy="15" r="1" />
          <circle cx="9" cy="15" r="1" />
        </svg>
      );
    case 'activity':
      return (
        <svg {...props}>
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
        </svg>
      );
    case 'layers':
      return (
        <svg {...props}>
          <polygon points="12 2 2 7 12 12 22 7 12 2" />
          <polyline points="2 17 12 22 22 17" />
          <polyline points="2 12 12 17 22 12" />
        </svg>
      );
    case 'database':
      return (
        <svg {...props}>
          <ellipse cx="12" cy="5" rx="9" ry="3" />
          <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
          <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
        </svg>
      );
    case 'briefcase':
      return (
        <svg {...props}>
          <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
          <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
        </svg>
      );
    default:
      return (
        <svg {...props}>
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      );
  }
}

export default function Header({ activeTab = 'dashboard', onNavigate }) {
  const { user, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [environment, setEnvironment] = useState('Production');
  const [showEnvMenu, setShowEnvMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const loadNotifications = async () => {
    try {
      const res = await getNotifications();
      setNotifications(Array.isArray(res?.data) ? res.data : []);
      setUnreadCount(Number(res?.unread_count || 0));
    } catch {
      // Keep graceful fallback for offline tests / unauthenticated renders
    }
  };

  useEffect(() => {
    if (user) {
      loadNotifications();
    }
  }, [user]);

  const handleToggleNotifications = () => {
    const next = !showNotifications;
    setShowNotifications(next);
    if (next && user) {
      loadNotifications();
    }
  };

  const handleMarkRead = async (id) => {
    try {
      await markNotificationRead(id);
      await loadNotifications();
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead();
      await loadNotifications();
    } catch {
      // ignore
    }
  };

  const getInitials = () => {
    if (!user) return 'U';
    if (user.first_name && user.last_name) {
      return `${user.first_name[0]}${user.last_name[0]}`.toUpperCase();
    }
    return user.email ? user.email[0].toUpperCase() : 'U';
  };

  const getUserDisplayName = () => {
    if (!user) return '';
    if (user.first_name && user.last_name) {
      return `${user.first_name} ${user.last_name}`;
    }
    return user.email || '';
  };

  const roleCodes = extractRoleCodes(user);
  const primaryRole = roleCodes[0] || 'USER';
  const tenantId = user?.tenantId ?? user?.tenant_id ?? 1;

  const activeNavItem = NAV_GROUPS.flatMap((g) => g.items).find(
    (item) => item.id === activeTab || (item.matchTabs && item.matchTabs.includes(activeTab))
  );

  const handleNavClick = (tabId) => {
    setSidebarOpen(false);
    if (onNavigate) onNavigate(tabId);
  };

  return (
    <>
      <div
        className={`sidebar-backdrop ${sidebarOpen ? 'open' : ''}`}
        onClick={() => setSidebarOpen(false)}
        aria-hidden="true"
      />

      <aside className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''}`} aria-label="Primary Sidebar Navigation">
        <div className="sidebar-brand">
          <div className="brand">
            <div className="brand-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                <circle cx="12" cy="11" r="2.5" />
              </svg>
            </div>
            <div className="brand-meta">
              <span className="brand-title">TrustSphere-GRC</span>
              <span className="brand-subtitle">Privacy &amp; Governance</span>
            </div>
          </div>
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
          >
            &times;
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Module Navigation">
          {NAV_GROUPS.map((group) => {
            const visibleItems = group.items.filter((item) => canAccessView(user, item.id));
            if (visibleItems.length === 0) return null;
            return (
              <div key={group.title} className="sidebar-group">
                <div className="sidebar-group-title">{group.title}</div>
                {visibleItems.map((item) => {
                  const isActive =
                    activeTab === item.id ||
                    (item.matchTabs && item.matchTabs.includes(activeTab));
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`nav-link ${isActive ? 'active' : ''}`}
                      onClick={() => handleNavClick(item.id)}
                      aria-current={isActive ? 'page' : undefined}
                    >
                      <NavIcon name={item.icon} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="compliance-status-pill" data-testid="sidebar-compliance-status">
            <div className="compliance-status-row">
              <span className="status-dot-live" aria-hidden="true" />
              <span>Compliance Guard Active</span>
            </div>
            <div className="compliance-status-sub">
              Tenant #{tenantId} &bull; DPDP / GDPR / ISO
            </div>
          </div>
        </div>
      </aside>

      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="mobile-menu-btn"
            onClick={() => setSidebarOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>

          <div className="topbar-brand-mobile">
            <div className="brand-icon" style={{ width: 28, height: 28, borderRadius: 7, fontSize: '0.85rem' }}>
              T
            </div>
            <span className="brand-title">TrustSphere-GRC</span>
          </div>

          <div className="topbar-breadcrumb">
            <span>TrustSphere-GRC</span>
            <span>/</span>
            <strong>{activeNavItem ? activeNavItem.label : 'Workspace'}</strong>
          </div>
        </div>

        <div className="topbar-right">
          <div className="env-wrapper">
            <button
              type="button"
              id="env-selector"
              className="env-selector-wrap env-selector-btn"
              onClick={() => setShowEnvMenu((prev) => !prev)}
              aria-label="Select workspace environment"
              aria-expanded={showEnvMenu}
            >
              <span className="env-dot" aria-hidden="true" />
              <span className="env-label-text">{environment} (Tenant #{tenantId})</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>

            {showEnvMenu && (
              <div className="env-popover" role="menu" aria-label="Workspace Environment Options">
                {['Production', 'Staging', 'Sandbox'].map((envName) => (
                  <button
                    key={envName}
                    type="button"
                    role="menuitem"
                    className={`env-option-btn ${environment === envName ? 'active' : ''}`}
                    onClick={() => {
                      setEnvironment(envName);
                      setShowEnvMenu(false);
                    }}
                  >
                    {envName}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="notif-wrapper">
            <button
              type="button"
              className="icon-pill-btn"
              onClick={handleToggleNotifications}
              aria-label="Workspace notifications"
              title="Workspace Status & Notifications"
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              {unreadCount > 0 && <span className="notif-badge" aria-label={`${unreadCount} unread notifications`} />}
            </button>

            {showNotifications && (
              <div className="notif-popover" role="region" aria-label="Session Status Notifications">
                <div className="notif-popover-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Notifications ({unreadCount})</span>
                  {notifications.length > 0 && unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllRead}
                      style={{ background: 'none', border: 'none', color: '#7c3aed', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                    >
                      Mark all read
                    </button>
                  )}
                </div>
                <div className="notif-item">
                  <strong>Active Role:</strong> {primaryRole} &bull; <strong>Tenant #{tenantId}</strong> ({environment})
                </div>
                {notifications.length === 0 ? (
                  <div className="notif-item" style={{ color: '#64748b' }}>
                    No recent workflow or compliance alerts.
                  </div>
                ) : (
                  notifications.slice(0, 6).map((n) => (
                    <div
                      key={n.id}
                      className="notif-item"
                      onClick={() => !n.is_read && handleMarkRead(n.id)}
                      style={{
                        cursor: n.is_read ? 'default' : 'pointer',
                        backgroundColor: n.is_read ? 'transparent' : '#f5f3ff',
                        borderRadius: '6px',
                        padding: '0.5rem',
                        marginTop: '0.35rem'
                      }}
                    >
                      <div style={{ fontWeight: n.is_read ? 500 : 700, fontSize: '0.8rem', color: '#0f172a' }}>{n.title}</div>
                      <div style={{ fontSize: '0.75rem', color: '#475569', marginTop: '0.15rem' }}>{n.message}</div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="user-profile">
            <div className="avatar">{getInitials()}</div>
            <div className="user-meta">
              <span className="user-name">{getUserDisplayName()}</span>
              <span className="user-role-tag">{primaryRole}</span>
            </div>
            <button type="button" className="logout-btn" onClick={logout} title="Sign Out">
              Logout
            </button>
          </div>
        </div>
      </header>
    </>
  );
}
