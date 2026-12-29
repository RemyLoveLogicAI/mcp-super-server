/**
 * @mss/server — Startup authentication policy
 *
 * Decides, before the HTTP server binds a port, whether the configured
 * MCP_API_SECRET is acceptable for the current NODE_ENV.
 *
 * - production: MCP_API_SECRET must be set and at least 32 characters,
 *   otherwise the process must exit (fail closed).
 * - non-production: a missing secret keeps dev usable (auth disabled) but
 *   produces a loud warning; a short secret also warns.
 *
 * Pure function so it can be unit tested without starting the server.
 */

export const MIN_API_SECRET_LENGTH = 32;

export type AuthStartupDecision =
  | { action: "ok" }
  | { action: "warn"; message: string }
  | { action: "exit"; message: string };

export function evaluateAuthStartup(
  secret: string | undefined,
  nodeEnv: string | undefined,
): AuthStartupDecision {
  const isProduction = nodeEnv === "production";
  const missing = secret === undefined || secret.length === 0;
  const tooShort = !missing && secret.length < MIN_API_SECRET_LENGTH;

  if (isProduction && (missing || tooShort)) {
    const problem = missing
      ? "MCP_API_SECRET is not set"
      : `MCP_API_SECRET is too short (${secret!.length} characters)`;
    return {
      action: "exit",
      message:
        `[FATAL] ${problem}. NODE_ENV=production requires MCP_API_SECRET with at least ` +
        `${MIN_API_SECRET_LENGTH} characters. Refusing to start with authentication disabled. ` +
        `Generate one with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`,
    };
  }

  if (missing) {
    return {
      action: "warn",
      message:
        "[SECURITY WARNING] MCP_API_SECRET is not set: authentication is DISABLED. " +
        "This is only tolerated outside production; NODE_ENV=production will refuse to start.",
    };
  }

  if (tooShort) {
    return {
      action: "warn",
      message:
        `[SECURITY WARNING] MCP_API_SECRET is shorter than ${MIN_API_SECRET_LENGTH} characters. ` +
        "NODE_ENV=production will refuse to start with a secret this short.",
    };
  }

  return { action: "ok" };
}
