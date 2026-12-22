// db/ingest/post-bundle.mjs
// Home-side delivery for ingest bundles: POST a collected week bundle to
// the web app's ingest endpoint (see apps/web/src/app/api/v1/ingest).
//
// Why home: ESPN 403s datacenter egress IPs (Fly machines, GitHub runners)
// and answers residential ones. The fetch therefore happens here and only
// the data travels — gzipped JSON, authenticated by a shared secret.
//
// Env:
//   INGEST_SECRET     (required) shared secret the endpoint checks.
//   PICKEM_INGEST_URL (optional) app base URL; default production.

import { gzipSync } from 'node:zlib';

export const DEFAULT_BASE_URL = 'https://nflstats-picks.fly.dev';

export function ingestBaseUrl(explicit) {
  return (explicit || process.env.PICKEM_INGEST_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

export function ingestSecret() {
  const secret = process.env.INGEST_SECRET;
  if (!secret) throw new Error('INGEST_SECRET is not set');
  return secret;
}

/** POST one bundle to the ingest endpoint; returns the endpoint's result. */
export async function postBundle(bundle, { baseUrl, secret }) {
  const url = `${baseUrl}/api/v1/ingest`;
  const body = gzipSync(Buffer.from(JSON.stringify(bundle), 'utf8'), { level: 9 });
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-encoding': 'gzip',
        'x-ingest-secret': secret,
      },
      body,
      signal: AbortSignal.timeout(180_000),
    });
  } catch (err) {
    throw new Error(`POST ${url} failed (network): ${err.message}`);
  }
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* fall through to the status-based error */
  }
  if (!res.ok || !parsed?.ok) {
    throw new Error(
      `ingest endpoint rejected season ${bundle.season} week ${bundle.week}: ` +
        `HTTP ${res.status}${parsed?.error ? ` — ${parsed.error}` : ''}`,
    );
  }
  return parsed;
}

/** The site's current season/week, from the public weeks API. */
export async function fetchCurrentWeek(baseUrl) {
  const res = await fetch(`${baseUrl}/api/v1/weeks/current`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`GET /api/v1/weeks/current failed: HTTP ${res.status}`);
  const body = await res.json();
  const season = Number(body?.week?.season);
  const week = Number(body?.week?.week_number);
  if (!Number.isInteger(season) || !Number.isInteger(week)) {
    throw new Error('weeks/current returned no season/week');
  }
  return { season, week };
}
