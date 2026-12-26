export interface WhitelistStatus {
  mode: 'production' | 'development';
  enabled: boolean;
  configured: boolean;
  enforced: boolean;
}

/**
 * Parses AUTH_WHITELIST_ENABLED (defaults to true so existing deployments stay
 * fail-closed unless a self-hoster explicitly disables the whitelist).
 */
export function isWhitelistEnabled(rawFlag?: string | null): boolean {
  const cleaned = (rawFlag || '').trim().toLowerCase();
  if (cleaned === 'false' || cleaned === '0' || cleaned === 'no' || cleaned === 'off') {
    return false;
  }
  return true;
}

/**
 * Parses a comma-separated AUTH_WHITELIST_EMAILS string into normalized
 * lowercase email entries.
 */
export function parseEmailWhitelist(rawWhitelist?: string | null): string[] {
  return (rawWhitelist || '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Canonical email whitelist check matching Lunaria's security gate:
 * - When AUTH_WHITELIST_ENABLED=false (self-hosted open mode): permits any authenticated email.
 * - Otherwise: case-insensitive trimmed exact match when AUTH_WHITELIST_EMAILS is non-empty;
 *   when empty, fails closed (false) in production and fails open (true) in development.
 */
export function isEmailWhitelisted(
  email: string,
  rawWhitelist?: string | null,
  isProduction: boolean = process.env.NODE_ENV === 'production',
  whitelistEnabled: boolean = true,
): boolean {
  if (!whitelistEnabled) {
    return true;
  }
  const whitelist = parseEmailWhitelist(rawWhitelist);
  if (whitelist.length === 0) {
    return !isProduction;
  }
  return whitelist.includes(email.trim().toLowerCase());
}

/**
 * Non-sensitive summary of whitelist posture for /api/health reporting.
 * Never exposes actual email addresses.
 */
export function getWhitelistStatus(
  rawWhitelist?: string | null,
  isProduction: boolean = process.env.NODE_ENV === 'production',
  whitelistEnabled: boolean = true,
): WhitelistStatus {
  const configured = parseEmailWhitelist(rawWhitelist).length > 0;
  return {
    mode: isProduction ? 'production' : 'development',
    enabled: whitelistEnabled,
    configured,
    enforced: whitelistEnabled && (configured || isProduction),
  };
}
