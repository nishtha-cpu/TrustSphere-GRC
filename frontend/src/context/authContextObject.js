import { createContext, useContext } from 'react';

const AUTH_CONTEXT_KEY = '__TRUSTSPHERE_AUTH_CONTEXT__';

/**
 * Shared singleton React context preserved across Vite HMR / module reloads so
 * `<AuthProvider>` and `useAuth()` never diverge onto separate Context objects.
 */
export function getAuthContext() {
  if (!globalThis[AUTH_CONTEXT_KEY]) {
    globalThis[AUTH_CONTEXT_KEY] = createContext(null);
  }
  return globalThis[AUTH_CONTEXT_KEY];
}

export const AuthContext = getAuthContext();

export function useAuth() {
  const context = useContext(getAuthContext());
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
