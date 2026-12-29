/**
 * Startup authentication policy tests (F1: auth must not fail open in production).
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { evaluateAuthStartup, MIN_API_SECRET_LENGTH } from "../src/auth-config";

const VALID_SECRET = "a".repeat(MIN_API_SECRET_LENGTH);
const SHORT_SECRET = "a".repeat(MIN_API_SECRET_LENGTH - 1);

describe("evaluateAuthStartup", () => {
  it("production + missing secret => exit with a clear error", () => {
    for (const secret of [undefined, ""]) {
      const d = evaluateAuthStartup(secret, "production");
      expect(d.action).toBe("exit");
      if (d.action === "exit") {
        expect(d.message).toContain("MCP_API_SECRET is not set");
        expect(d.message).toContain("production");
      }
    }
  });

  it("production + short secret => exit with a clear error", () => {
    const d = evaluateAuthStartup(SHORT_SECRET, "production");
    expect(d.action).toBe("exit");
    if (d.action === "exit") {
      expect(d.message).toContain("too short");
      expect(d.message).toContain(String(MIN_API_SECRET_LENGTH));
    }
  });

  it("production + valid secret (>= 32 chars) => ok", () => {
    expect(evaluateAuthStartup(VALID_SECRET, "production")).toEqual({ action: "ok" });
    expect(evaluateAuthStartup(VALID_SECRET + "xyz", "production")).toEqual({ action: "ok" });
  });

  it("non-production + missing secret => warn, dev stays usable", () => {
    for (const env of [undefined, "development", "test"]) {
      const d = evaluateAuthStartup(undefined, env);
      expect(d.action).toBe("warn");
      if (d.action === "warn") expect(d.message).toContain("DISABLED");
    }
  });

  it("non-production + short secret => warn", () => {
    expect(evaluateAuthStartup(SHORT_SECRET, "development").action).toBe("warn");
  });

  it("non-production + valid secret => ok", () => {
    expect(evaluateAuthStartup(VALID_SECRET, "development")).toEqual({ action: "ok" });
  });
});

// ─── Process-level checks against the real HTTP entry point ───────────────────

const HTTP_ENTRY = join(import.meta.dirname, "../src/http.ts");
const TSX = join(import.meta.dirname, "../node_modules/.bin/tsx");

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

function startHttp(env: Record<string, string | undefined>, port: number): ChildProcess {
  const base: Record<string, string | undefined> = { ...process.env };
  delete base.MCP_API_SECRET;
  delete base.NODE_ENV;
  return spawn(TSX, [HTTP_ENTRY], {
    env: { ...base, PORT: String(port), MSS_HOME: mkdtempSync(join(tmpdir(), "mss-auth-")), ...env } as NodeJS.ProcessEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function collect(child: ChildProcess): { output: () => string } {
  let out = "";
  child.stdout?.on("data", (c) => (out += c));
  child.stderr?.on("data", (c) => (out += c));
  return { output: () => out };
}

async function waitForExit(child: ChildProcess, ms: number): Promise<number | null | "timeout"> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve("timeout"), ms);
    child.on("exit", (code) => {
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

describe("http.ts startup auth policy (process)", () => {
  const children: ChildProcess[] = [];
  afterAll(() => {
    for (const c of children) if (c.exitCode === null) c.kill("SIGKILL");
  });
  beforeAll(() => {
    // tsx must be installed for the server package
  });

  it("production + missing secret: exits non-zero before listening", async () => {
    const port = await freePort();
    const child = startHttp({ NODE_ENV: "production" }, port);
    children.push(child);
    const log = collect(child);
    const code = await waitForExit(child, 15000);
    expect(code).not.toBe("timeout");
    expect(code).not.toBe(0);
    expect(log.output()).toContain("MCP_API_SECRET is not set");
  }, 20000);

  it("production + short secret: exits non-zero before listening", async () => {
    const port = await freePort();
    const child = startHttp({ NODE_ENV: "production", MCP_API_SECRET: SHORT_SECRET }, port);
    children.push(child);
    const log = collect(child);
    const code = await waitForExit(child, 15000);
    expect(code).not.toBe("timeout");
    expect(code).not.toBe(0);
    expect(log.output()).toContain("too short");
  }, 20000);

  it("production + valid secret: starts and rejects unauthenticated requests", async () => {
    const port = await freePort();
    const child = startHttp({ NODE_ENV: "production", MCP_API_SECRET: VALID_SECRET }, port);
    children.push(child);
    expect(await waitForHealth(port, child, 15000)).toBe(true);
    const noAuth = await fetch(`http://127.0.0.1:${port}/status`);
    expect(noAuth.status).toBe(401);
    const wrong = await fetch(`http://127.0.0.1:${port}/status`, { headers: { authorization: "Bearer " + "b".repeat(32) } });
    expect(wrong.status).toBe(401);
    const ok = await fetch(`http://127.0.0.1:${port}/status`, { headers: { authorization: "Bearer " + VALID_SECRET } });
    expect(ok.status).toBe(200);
    child.kill("SIGTERM");
  }, 25000);

  it("non-production + missing secret: starts with a loud warning", async () => {
    const port = await freePort();
    const child = startHttp({ NODE_ENV: "development" }, port);
    children.push(child);
    const log = collect(child);
    expect(await waitForHealth(port, child, 15000)).toBe(true);
    expect(log.output()).toContain("[SECURITY WARNING] MCP_API_SECRET is not set");
    child.kill("SIGTERM");
  }, 25000);
});
