export interface WhitelistStatus {
  mode: 'production' | 'development';
  configured: boolean;
  enforced: boolean;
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
 * - Case-insensitive trimmed exact match when AUTH_WHITELIST_EMAILS is non-empty.
 * - When empty: fails closed (false) in production, fails open (true) in development.
 */
export function isEmailWhitelisted(
  email: string,
  rawWhitelist?: string | null,
  isProduction: boolean = process.env.NODE_ENV === 'production',
): boolean {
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
): WhitelistStatus {
  const configured = parseEmailWhitelist(rawWhitelist).length > 0;
  return {
    mode: isProduction ? 'production' : 'development',
    configured,
    enforced: configured || isProduction,
  };
}
