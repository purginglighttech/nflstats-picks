// db/ingest-bundle.mjs
// Load one week's ingest bundle into the database (operator CLI; also the
// child process the web app's ingest endpoint spawns).
//
// Usage:
//   DATABASE_URL=... node db/ingest-bundle.mjs --file bundle.json
//   cat bundle.json | DATABASE_URL=... node db/ingest-bundle.mjs
//
// A bundle is what db/fetch-week.mjs collects from the providers at home
// (see collectWeekBundle in db/ingest/run-week.mjs): the fetch half of the
// import runs where the providers answer, this load half runs where the
// database is. Loading is the same code path as db/ingest-week.mjs —
// idempotent, so re-loading a week is always safe.
//
// Output: exactly one JSON line on stdout —
//   { ok: true, season, week, gamesImported, recordsProcessed, quarantined, digest }
//   { ok: false, error }
// Progress and warnings go to stderr so stdout stays machine-readable.
// Exit code 0 on success, 1 on failure.

import { readFile } from 'node:fs/promises';
import { loadWeekBundle } from './ingest/run-week.mjs';

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

function report(obj, code) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
  process.exit(code);
}

let bundle;
try {
  const file = arg('file');
  const text = file ? await readFile(file, 'utf8') : await readStdin();
  bundle = JSON.parse(text);
} catch (err) {
  report({ ok: false, error: `could not read bundle: ${err.message}` }, 1);
}

const season = Number(bundle?.season);
const week = Number(bundle?.week);
if (!Number.isInteger(season) || !Number.isInteger(week) || week < 1) {
  report({ ok: false, error: 'bundle has no valid season/week' }, 1);
}

try {
  const result = await loadWeekBundle({ season, week, bundle });
  const digestHex =
    typeof result.digest === 'string' ? result.digest : result.digest?.digest;
  report(
    {
      ok: true,
      season,
      week,
      gamesImported: result.gamesImported,
      recordsProcessed: result.recordsProcessed,
      quarantined: result.quarantined,
      digest: digestHex ?? null,
    },
    0,
  );
} catch (err) {
  report({ ok: false, error: err?.message ?? String(err) }, 1);
}
