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
