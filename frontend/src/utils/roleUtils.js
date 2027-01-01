/**
 * Normalize user roles into an array of role code strings.
 * Supports role objects ({ id, code, name }) returned by /api/auth/login and /api/auth/me,
 * string role codes, and legacy single user.role values.
 */
export function extractRoleCodes(userOrRoles) {
  if (!userOrRoles) return [];

  let rawRoles = [];
  if (Array.isArray(userOrRoles)) {
    rawRoles = userOrRoles;
  } else if (Array.isArray(userOrRoles.roles)) {
    rawRoles = userOrRoles.roles;
  } else if (userOrRoles.role) {
    rawRoles = [userOrRoles.role];
  }

  return rawRoles
    .map((role) => {
      if (typeof role === 'string') return role.trim();
      if (role && typeof role === 'object' && typeof role.code === 'string') {
        return role.code.trim();
      }
      return null;
    })
    .filter(Boolean);
}

/**
 * Check whether the user (or role collection) holds at least one allowed role code.
 * Mirrors backend roleMiddleware alias parity between RISK_MGR and RISK_MANAGER.
 */
export function hasAnyRole(userOrRoles, allowedRoles = []) {
  const roleCodes = extractRoleCodes(userOrRoles);
  return roleCodes.some((code) => {
    if (allowedRoles.includes(code)) return true;
    if (code === 'RISK_MGR' && allowedRoles.includes('RISK_MANAGER')) return true;
    if (code === 'RISK_MANAGER' && allowedRoles.includes('RISK_MGR')) return true;
    return false;
  });
}

export const GOVERNANCE_NAV_ROLES = [
  'SYSTEM_ADMIN',
  'TENANT_ADMIN',
  'RISK_MANAGER',
  'AUDITOR',
  'POLICY_MGR',
  'SEC_OFFICER',
];

const VIEW_ROLE_POLICY = {
  preferences: null, // Accessible to all authenticated users (Data Principals & staff)
  tprm: null, // Internal GRC roles see management portal; Vendor Respondents see assigned questionnaires
  dashboard: GOVERNANCE_NAV_ROLES,
  register: GOVERNANCE_NAV_ROLES,
  matrix: GOVERNANCE_NAV_ROLES,
  audits: GOVERNANCE_NAV_ROLES,
  'audit-details': GOVERNANCE_NAV_ROLES,
  policies: GOVERNANCE_NAV_ROLES,
  'policy-details': GOVERNANCE_NAV_ROLES,
  compliance: GOVERNANCE_NAV_ROLES,
  consent: GOVERNANCE_NAV_ROLES,
  'consent-details': GOVERNANCE_NAV_ROLES,
  dsr: GOVERNANCE_NAV_ROLES,
  dprm: GOVERNANCE_NAV_ROLES,
  dpia: GOVERNANCE_NAV_ROLES,
  cookie: GOVERNANCE_NAV_ROLES,
  ropa: GOVERNANCE_NAV_ROLES,
  datainventory: GOVERNANCE_NAV_ROLES,
  incident: GOVERNANCE_NAV_ROLES,
};

/**
 * Determine whether the current user is permitted to navigate to a frontend view.
 * Backend RBAC middleware remains the authoritative enforcement boundary.
 */
export function canAccessView(user, viewId) {
  if (!user) return false;
  const requiredRoles = Object.prototype.hasOwnProperty.call(VIEW_ROLE_POLICY, viewId)
    ? VIEW_ROLE_POLICY[viewId]
    : GOVERNANCE_NAV_ROLES;
  if (!requiredRoles || requiredRoles.length === 0) return true;
  return hasAnyRole(user, requiredRoles);
}

/**
 * Determine the safe initial landing view for an authenticated user based on role.
 */
export function getDefaultViewForUser(user) {
  if (hasAnyRole(user, GOVERNANCE_NAV_ROLES)) {
    return 'dashboard';
  }
  return 'preferences';
}
