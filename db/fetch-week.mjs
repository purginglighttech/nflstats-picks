// db/fetch-week.mjs
// Home-side one-week fetch (operator CLI): pull one week's provider data
// from here — where ESPN answers — and post it to the app's ingest
// endpoint, which loads it into the database.
//
// Usage:  INGEST_SECRET=... node db/fetch-week.mjs --season 2026 --week 13
// Env:    INGEST_SECRET (required), PICKEM_INGEST_URL (optional)
//
// Replaces the fetch role of db/ingest-week.mjs for production: that script
// fetches AND loads in one process, which only works where the providers
// answer AND the database is reachable. The load is idempotent, so running
// this twice for a week is safe.

import { collectWeekBundle } from './ingest/collect-week.mjs';
import { ingestBaseUrl, ingestSecret, postBundle } from './ingest/post-bundle.mjs';

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const season = Number(arg('season'));
const week = Number(arg('week'));
if (!Number.isInteger(season) || !Number.isInteger(week) || week < 1) {
  console.error('usage: node db/fetch-week.mjs --season <YYYY> --week <N>');
  process.exit(2);
}

try {
  const baseUrl = ingestBaseUrl(arg('base'));
  console.log(`fetch-week: collecting season ${season} week ${week} from providers…`);
  const bundle = await collectWeekBundle({ season, week });
  const result = await postBundle(bundle, { baseUrl, secret: ingestSecret() });
  console.log(
    `fetch-week: season ${season} week ${week} OK — ` +
      `${result.gamesImported} games, ${result.recordsProcessed} records, ` +
      `${result.quarantined} quarantined, digest ${String(result.digest).slice(0, 12)}…`,
  );
} catch (err) {
  console.error(`fetch-week: season ${season} week ${week} FAILED:`, err?.message ?? err);
  process.exit(1);
}
