import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiFetch, requestRefresh, setAccessToken, setSessionHint, ApiError } from '../lib/api';
import { disconnectSocket, getSocket } from '../lib/socket';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  branchId: string | null;
  roles: string[];
  permissions: string[];
}

type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

export interface TwoFactorChallenge {
  challengeToken: string;
  email: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  status: AuthStatus;
  login: (email: string, password: string) => Promise<{ status: 'ok'; user: AuthUser } | { status: '2fa_required'; challengeToken: string }>;
  verifyTwoFactor: (challengeToken: string, code: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  hasPermission: (code: string) => boolean;
  hasAnyPermission: (...codes: string[]) => boolean;
  reloadUser: () => Promise<AuthUser>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function loadMe(): Promise<AuthUser> {
  const payload = await apiFetch<{ user: AuthUser }>('/api/auth/me');
  return payload.data.user;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');

  const reloadUser = useCallback(async (): Promise<AuthUser> => {
    const me = await loadMe();
    setUser(me);
    setStatus('authenticated');
    return me;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const token = await requestRefresh();
      if (!token) {
        if (!cancelled) setStatus('anonymous');
        return;
      }
      try {
        const me = await loadMe();
        if (!cancelled) {
          setUser(me);
          setStatus('authenticated');
        }
      } catch {
        if (!cancelled) {
          setAccessToken(null);
          setUser(null);
          setStatus('anonymous');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (
    email: string,
    password: string,
  ): Promise<{ status: 'ok'; user: AuthUser } | { status: '2fa_required'; challengeToken: string }> => {
    const payload = await apiFetch<{ accessToken?: string; requiresTwoFactor?: boolean; challengeToken?: string }>(
      '/api/auth/login',
      { method: 'POST', body: { email, password }, skipAuth: true, retryOnUnauthorized: false },
    );
    if (payload.data.requiresTwoFactor && payload.data.challengeToken) {
      return { status: '2fa_required', challengeToken: payload.data.challengeToken };
    }
    if (!payload.data.accessToken) {
      throw new ApiError(500, 'INVALID_RESPONSE', 'Không nhận được phiên đăng nhập');
    }
    setAccessToken(payload.data.accessToken);
    setSessionHint(true);
    const user = await reloadUser();
    return { status: 'ok', user };
  }, [reloadUser]);

  const verifyTwoFactor = useCallback(async (challengeToken: string, code: string): Promise<AuthUser> => {
    const payload = await apiFetch<{ accessToken: string }>(
      '/api/auth/2fa/verify-login',
      { method: 'POST', body: { challengeToken, code }, skipAuth: true, retryOnUnauthorized: false },
    );
    setAccessToken(payload.data.accessToken);
    setSessionHint(true);
    return reloadUser();
  }, [reloadUser]);

  const logout = useCallback(async () => {
    try {
      disconnectSocket();
      await apiFetch('/api/auth/logout', { method: 'POST', skipAuth: true, retryOnUnauthorized: false });
    } finally {
      setAccessToken(null);
      setSessionHint(false);
      setUser(null);
      setStatus('anonymous');
    }
  }, []);

  const logoutAll = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout-all', { method: 'POST' });
    } finally {
      setAccessToken(null);
      setSessionHint(false);
      setUser(null);
      setStatus('anonymous');
    }
  }, []);

  useEffect(() => {
    if (status === 'authenticated') getSocket();
    else disconnectSocket();
  }, [status]);

  const hasPermission = useCallback((code: string) => Boolean(user?.permissions.includes(code)), [user]);
  const hasAnyPermission = useCallback(
    (...codes: string[]) => codes.some((code) => Boolean(user?.permissions.includes(code))),
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ user, status, login, verifyTwoFactor, logout, logoutAll, hasPermission, hasAnyPermission, reloadUser }),
    [user, status, login, verifyTwoFactor, logout, logoutAll, hasPermission, hasAnyPermission, reloadUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth phải nằm trong AuthProvider');
  return ctx;
}

/** Chỉ tài khoản STUDENT mới có trang mặc định là Cổng học viên. */
export function defaultLandingPath(user: AuthUser): string {
  return user.roles.includes('STUDENT') ? '/portal' : '/dashboard';
}

export function isStudentUser(user: AuthUser): boolean {
  return user.roles.includes('STUDENT');
}
