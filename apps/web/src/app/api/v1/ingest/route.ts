/**
 * POST /api/v1/ingest — load one week's provider bundle into the database.
 *
 * Machine-to-machine operator door, deliberately NOT part of the session
 * API: ESPN 403s this app's datacenter egress IPs, so the weekly fetch
 * runs at home (db/fetch-week.mjs) and posts the collected bundle here.
 * The load itself is the same code the operator CLI runs — this route
 * hands the bundle to db/ingest-bundle.mjs as a child process and relays
 * its result. Loading is idempotent: re-posting a week overwrites cleanly.
 *
 * Auth: the `x-ingest-secret` header must match the INGEST_SECRET env var
 * (a Fly secret in production). Fail-closed: no secret configured, no door.
 *
 * Body: one bundle JSON (see collectWeekBundle in db/ingest/collect-week.mjs),
 * optionally gzip-compressed (content-encoding: gzip).
 * Responses are `{ ok: true, ...result }` or `{ ok: false, error }`.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 64 * 1024 * 1024;
const LOADER_TIMEOUT_MS = 300_000;

function fail(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status });
}

function secretMatches(provided: string | null): boolean {
  const expected = process.env.INGEST_SECRET;
  if (!expected || !provided) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The loader CLI ships in the image's /app/db (and sits at the repo root
 * in dev); find it wherever this server was started from. */
function loaderPath(): string | null {
  const candidates = [
    path.join(process.cwd(), "db", "ingest-bundle.mjs"),
    path.join(process.cwd(), "..", "..", "db", "ingest-bundle.mjs"),
  ];
  return candidates.find((p) => existsSync(p)) ?? null;
}

interface LoaderResult {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

function runLoader(script: string, bundleJson: string): Promise<LoaderResult> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script], {
      env: process.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve({ ok: false, error: `ingest loader timed out after ${LOADER_TIMEOUT_MS}ms` });
    }, LOADER_TIMEOUT_MS);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ ok: false, error: `could not start ingest loader: ${err.message}` });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const lines = stdout.trim().split("\n").filter(Boolean);
      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          resolve(JSON.parse(lines[i]) as LoaderResult);
          return;
        } catch {
          /* keep looking for the result line */
        }
      }
      const tail = stderr.trim().split("\n").slice(-3).join(" ");
      resolve({
        ok: false,
        error: `ingest loader exited ${code} without a result${tail ? `: ${tail}` : ""}`,
      });
    });
    child.stdin.end(bundleJson);
  });
}

export async function POST(req: NextRequest) {
  if (!process.env.INGEST_SECRET) {
    return fail(500, "INGEST_SECRET is not configured on the server");
  }
  if (!secretMatches(req.headers.get("x-ingest-secret"))) {
    return fail(401, "unauthorized");
  }

  const raw = Buffer.from(await req.arrayBuffer());
  if (raw.length === 0) return fail(400, "empty body");
  if (raw.length > MAX_BODY_BYTES) return fail(413, "bundle too large");

  let bundle: unknown;
  try {
    const bytes =
      req.headers.get("content-encoding") === "gzip" ? gunzipSync(raw) : raw;
    bundle = JSON.parse(bytes.toString("utf8"));
  } catch {
    return fail(400, "body is not valid bundle JSON");
  }

  const b = bundle as { season?: unknown; week?: unknown; scoreboard?: unknown };
  if (
    !Number.isInteger(b?.season) ||
    !Number.isInteger(b?.week) ||
    typeof b?.scoreboard !== "object" ||
    b?.scoreboard === null
  ) {
    return fail(400, "bundle must carry season, week and a scoreboard payload");
  }

  const script = loaderPath();
  if (!script) return fail(500, "ingest loader not found on the server");

  const result = await runLoader(script, JSON.stringify(bundle));
  if (!result.ok) {
    return fail(500, result.error ?? "ingest load failed");
  }
  return NextResponse.json(result);
}
