/**
 * Production entry-point auth tests.
 *
 * The Dockerfiles, k8s (via the image CMD), docker-compose and the
 * "@mss/server" start script all end up running `node dist/index.js`.
 * These tests spawn that built file, so they need `turbo build` first (CI runs
 * the build before the tests).
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";

const SERVER_DIR = join(import.meta.dirname, "..");
const PROD_ENTRY = join(SERVER_DIR, "dist/index.js");
const VALID_SECRET = "c".repeat(32);
const SHORT_SECRET = "c".repeat(31);

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const addr = s.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });
}

function startProd(env: Record<string, string | undefined>, port: number): ChildProcess {
  const base: Record<string, string | undefined> = { ...process.env };
  delete base.MCP_API_SECRET;
  delete base.NODE_ENV;
  return spawn(process.execPath, [PROD_ENTRY], {
    cwd: SERVER_DIR,
    env: {
      ...base,
      NODE_ENV: "production",
      PORT: String(port),
      MSS_HOME: mkdtempSync(join(tmpdir(), "mss-prod-entry-")),
      ...env,
    } as NodeJS.ProcessEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function collect(child: ChildProcess): () => string {
  let out = "";
  child.stdout?.on("data", (c) => (out += c));
  child.stderr?.on("data", (c) => (out += c));
  return () => out;
}

/** Resolves on "close", which fires after stdout/stderr are drained. */
function waitForClose(child: ChildProcess, ms: number): Promise<number | null | "timeout"> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve("timeout"), ms);
    child.on("close", (code) => {
      clearTimeout(t);
      resolve(code);
    });
  });
}

async function waitForHealth(port: number, child: ChildProcess, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) return false;
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`);
      if (r.ok) return true;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

async function canConnect(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = createServer();
    // Try to connect as a client instead.
    s.close();
    import("node:net").then(({ connect }) => {
      const c = connect({ port, host: "127.0.0.1" });
      c.on("connect", () => {
        c.destroy();
        resolve(true);
      });
      c.on("error", () => resolve(false));
    });
  });
}

describe("production entry dist/index.js auth policy", () => {
  const children: ChildProcess[] = [];

  beforeAll(() => {
    if (!existsSync(PROD_ENTRY)) {
      execFileSync("pnpm", ["exec", "turbo", "build"], { cwd: join(SERVER_DIR, "../.."), stdio: "inherit" });
    }
    expect(existsSync(PROD_ENTRY)).toBe(true);
  }, 180000);

  afterAll(() => {
    for (const c of children) if (c.exitCode === null) c.kill("SIGKILL");
  });

  it("production + missing secret: exits 1 with [FATAL] and never listens", async () => {
    const port = await freePort();
    const child = startProd({}, port);
    children.push(child);
    const log = collect(child);
    const code = await waitForClose(child, 15000);
    expect(code).toBe(1);
    expect(log()).toContain("[FATAL] MCP_API_SECRET is not set");
    expect(await canConnect(port)).toBe(false);
  }, 20000);

  it("production + short secret: exits 1 with [FATAL] and never listens", async () => {
    const port = await freePort();
    const child = startProd({ MCP_API_SECRET: SHORT_SECRET }, port);
    children.push(child);
    const log = collect(child);
    const code = await waitForClose(child, 15000);
    expect(code).toBe(1);
    expect(log()).toContain("[FATAL] MCP_API_SECRET is too short");
    expect(await canConnect(port)).toBe(false);
  }, 20000);

  it("production + valid secret: serves HTTP; unauthenticated requests get 401, correct token works", async () => {
    const port = await freePort();
    const child = startProd({ MCP_API_SECRET: VALID_SECRET }, port);
    children.push(child);
    expect(await waitForHealth(port, child, 15000)).toBe(true);
    const noAuth = await fetch(`http://127.0.0.1:${port}/status`);
    expect(noAuth.status).toBe(401);
    const wrong = await fetch(`http://127.0.0.1:${port}/status`, {
      headers: { authorization: "Bearer " + "d".repeat(32) },
    });
    expect(wrong.status).toBe(401);
    const ok = await fetch(`http://127.0.0.1:${port}/status`, {
      headers: { authorization: "Bearer " + VALID_SECRET },
    });
    expect(ok.status).toBe(200);
    child.kill("SIGTERM");
  }, 25000);

  it("importing dist/index.js as a library does not start a server", async () => {
    const out = execFileSync(
      process.execPath,
      ["--input-type=module", "-e", `await import(${JSON.stringify(PROD_ENTRY)}); console.log("imported");`],
      { cwd: SERVER_DIR, env: { ...process.env, NODE_ENV: "production", MCP_API_SECRET: VALID_SECRET }, timeout: 15000 },
    ).toString();
    expect(out).toContain("imported");
  }, 20000);
});
