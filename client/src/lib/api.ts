let accessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  meta?: { page: number; limit: number; total: number; totalPages: number };
  error?: { code?: string; message?: string };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

// Cờ gợi ý phiên (không phải token/secret) để tránh gọi /refresh khi chưa từng đăng nhập.
const SESSION_HINT_KEY = 'meridian_session_hint';

export function hasSessionHint(): boolean {
  try {
    return localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSessionHint(active: boolean): void {
  try {
    if (active) localStorage.setItem(SESSION_HINT_KEY, '1');
    else localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    // localStorage có thể bị chặn; khi đó chỉ giữ phiên trong bộ nhớ.
  }
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipAuth?: boolean;
  retryOnUnauthorized?: boolean;
  responseType?: 'json' | 'blob';
}

export async function requestRefresh(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  if (!hasSessionHint()) {
    accessToken = null;
    return null;
  }
  refreshPromise = (async () => {
    try {
      const response = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
      });
      if (!response.ok) {
        accessToken = null;
        setSessionHint(false);
        return null;
      }
      const payload = (await response.json()) as ApiEnvelope<{ accessToken?: string }>;
      accessToken = payload.data?.accessToken ?? null;
      if (!accessToken) setSessionHint(false);
      return accessToken;
    } catch {
      accessToken = null;
      setSessionHint(false);
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<ApiEnvelope<T>> {
  const { body, skipAuth = false, retryOnUnauthorized = true, headers, responseType = 'json', ...rest } = options;
  const send = async (): Promise<Response> => {
    const finalHeaders = new Headers(headers);
    const isFormData = body instanceof FormData;
    if (body !== undefined && !isFormData) finalHeaders.set('Content-Type', 'application/json');
    if (!skipAuth && accessToken) finalHeaders.set('Authorization', `Bearer ${accessToken}`);
    return fetch(path, {
      ...rest,
      body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
      headers: finalHeaders,
      credentials: 'include',
    });
  };

  let response = await send();
  if (response.status === 401 && !skipAuth && retryOnUnauthorized) {
    const refreshed = await requestRefresh();
    if (refreshed) response = await send();
    else setSessionHint(false);
  }

  if (responseType === 'blob') {
    if (!response.ok) {
      let message = 'Không thể tải tệp.';
      try {
        const errorPayload = (await response.json()) as ApiEnvelope<T>;
        message = errorPayload.error?.message ?? message;
      } catch {
        // Giữ thông báo mặc định khi máy chủ không trả JSON.
      }
      throw new ApiError(response.status, 'REQUEST_ERROR', message);
    }
    return { success: true, data: (await response.blob()) as unknown as T };
  }

  let payload: ApiEnvelope<T>;
  try {
    payload = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiError(response.status, 'INVALID_RESPONSE', 'Máy chủ trả về dữ liệu không hợp lệ');
  }
  if (!response.ok || !payload.success) {
    throw new ApiError(
      response.status,
      payload.error?.code ?? 'REQUEST_ERROR',
      payload.error?.message ?? 'Yêu cầu không thành công. Vui lòng thử lại.',
    );
  }
  return payload;
}
