/**
 * Shared frontend API client.
 *
 * Uses HttpOnly cookie authentication (`credentials: 'include'`) exclusively.
 * Defaults to the same-origin Next.js rewrite proxy (`/api`) so LAN, NAS, and
 * PWA clients work without hardcoding `localhost:3001`.
 */

export const API_BASE = process.env.NEXT_PUBLIC_API_URL || '/api';

export const UNAUTHORIZED_EVENT = 'lunaria:unauthorized';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiFetchOptions extends Omit<RequestInit, 'body'> {
  /** Plain objects/arrays are automatically JSON-serialized with Content-Type: application/json. */
  body?: unknown;
  /** Optional timeout in milliseconds using AbortController. */
  timeoutMs?: number;
  /** Suppress dispatching the global unauthorized event on HTTP 401 (e.g., initial /auth/me probe). */
  suppressUnauthorizedEvent?: boolean;
}

export function onUnauthorized(listener: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  window.addEventListener(UNAUTHORIZED_EVENT, listener);
  return () => window.removeEventListener(UNAUTHORIZED_EVENT, listener);
}

function buildUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const base = API_BASE.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

function isPlainJsonBody(body: unknown): boolean {
  if (body === undefined || body === null) return false;
  if (
    typeof body === 'string' ||
    body instanceof FormData ||
    body instanceof Blob ||
    body instanceof ArrayBuffer ||
    body instanceof URLSearchParams ||
    ArrayBuffer.isView(body)
  ) {
    return false;
  }
  return typeof body === 'object';
}

function combineSignals(
  callerSignal?: AbortSignal | null,
  timeoutMs?: number,
): { signal: AbortSignal | undefined; cleanup: () => void } {
  if (!callerSignal && !timeoutMs) {
    return { signal: undefined, cleanup: () => {} };
  }

  const controller = new AbortController();
  let timerId: ReturnType<typeof setTimeout> | undefined;

  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason);
  };

  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  if (timeoutMs && timeoutMs > 0) {
    timerId = setTimeout(() => {
      controller.abort(new DOMException('Request timed out', 'TimeoutError'));
    }, timeoutMs);
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      if (timerId !== undefined) clearTimeout(timerId);
      if (callerSignal) {
        callerSignal.removeEventListener('abort', onCallerAbort);
      }
    },
  };
}

async function parseErrorResponse(res: Response): Promise<ApiError> {
  let message = `Request failed (${res.status})`;
  let code: string | undefined;
  let details: unknown;

  try {
    const rawText = await res.text();
    if (rawText) {
      try {
        const parsed = JSON.parse(rawText);
        details = parsed;
        if (typeof parsed?.message === 'string') {
          message = parsed.message;
        } else if (Array.isArray(parsed?.message) && parsed.message.length > 0) {
          message = String(parsed.message[0]);
        } else if (typeof parsed?.error === 'string') {
          message = parsed.error;
        }
        if (typeof parsed?.code === 'string') {
          code = parsed.code;
        }
      } catch {
        // Proxy HTML or plain text error (e.g., 502 Bad Gateway)
        const trimmed = rawText.trim();
        if (trimmed && !trimmed.startsWith('<')) {
          message = trimmed.slice(0, 200);
        } else if (res.status >= 502) {
          message = 'Lunaria server is temporarily unavailable. Please try again.';
        }
      }
    }
  } catch {
    // Ignore body read failures
  }

  return new ApiError(message, res.status, code, details);
}

export async function apiFetchRaw(
  path: string,
  options: ApiFetchOptions = {},
): Promise<Response> {
  const {
    body,
    timeoutMs,
    suppressUnauthorizedEvent = false,
    headers: rawHeaders,
    signal: callerSignal,
    ...rest
  } = options;

  const headers = new Headers(rawHeaders);
  let finalBody: BodyInit | undefined;

  if (isPlainJsonBody(body)) {
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    finalBody = JSON.stringify(body);
  } else if (body !== undefined) {
    finalBody = body as BodyInit;
  }

  const { signal, cleanup } = combineSignals(callerSignal, timeoutMs);

  try {
    const res = await fetch(buildUrl(path), {
      ...rest,
      headers,
      body: finalBody,
      credentials: 'include',
      signal,
    });

    if (res.status === 401 && !suppressUnauthorizedEvent && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
    }

    if (!res.ok) {
      throw await parseErrorResponse(res);
    }

    return res;
  } finally {
    cleanup();
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const res = await apiFetchRaw(path, options);
  if (res.status === 204) {
    return undefined as T;
  }
  const text = await res.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}
