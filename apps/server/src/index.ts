/**
 * @mss/server — Main Entry Point
 *
 * Library entry: re-exports the server implementation for consumers.
 *
 * Process entry: the Dockerfiles, the "start" script and the deployment docs
 * launch `node dist/index.js`. When this module is the process entry point it
 * starts the hardened HTTP server (`./http.ts`), which enforces the production
 * MCP_API_SECRET policy (see auth-config.ts) before it listens and requires a
 * bearer token on every protected route. Importing this module as a library
 * does not start a server.
 */

// Re-export server implementation for consumers
export { MCPSuperServer, createServer, createMCPServer } from "./server.js";

/** True when Node was started with this file (or a symlink to it) as the entry script. */
async function isProcessEntry(): Promise<boolean> {
  const entry = process.argv[1];
  if (!entry) return false;
  const { realpathSync } = await import("node:fs");
  const { pathToFileURL } = await import("node:url");
  try {
    return pathToFileURL(realpathSync(entry)).href === import.meta.url;
  } catch {
    return false;
  }
}

if (await isProcessEntry()) {
  // Side-effect import: http.ts validates config, enforces auth startup policy, and listens.
  await import("./http.js");
}
