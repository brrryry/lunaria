/**
 * Shared frontend API base URL.
 *
 * Defaults to the same-origin Next.js rewrite proxy (`/api`), which forwards
 * requests to `INTERNAL_API_URL` on the server so LAN, NAS, and PWA clients
 * work without hardcoding `localhost:3001`.
 */
export const API_BASE = process.env.NEXT_PUBLIC_API_URL || '/api';

export function getAuthHeaders(includeJsonContentType = true): Record<string, string> {
  const token =
    typeof window !== 'undefined'
      ? localStorage.getItem('lunaria_token')
      : null;

  return {
    ...(includeJsonContentType ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}
