// db/fetch-weekly.mjs
// Home-side weekly import (operator CLI, designed for a home timer/cron).
// The home replacement for db/ingest-weekly.mjs + the GitHub Actions
// workflow: same two weeks, same order, but the fetch runs here — where
// ESPN answers — and each week's bundle is posted to the app's ingest
// endpoint for loading.
//
//   1. The current week (per the site's own weeks API): pulls finals; the
//      endpoint's load grades them and refreshes standings.
//   2. The next week (current + 1): pulls the upcoming schedule so the
//      ballot is ready before picks open.
//
// Usage:  INGEST_SECRET=... node db/fetch-weekly.mjs
// Env:    INGEST_SECRET (required), PICKEM_INGEST_URL (optional)
//
// Idempotent end to end: re-running is safe. A missing next week
// (offseason) logs a warning and continues, mirroring ingest-weekly.

import { collectWeekBundle } from './ingest/collect-week.mjs';
import {
  fetchCurrentWeek,
  ingestBaseUrl,
  ingestSecret,
  postBundle,
} from './ingest/post-bundle.mjs';

async function main() {
  const baseUrl = ingestBaseUrl();
  const secret = ingestSecret();
  const { season, week: currentWeek } = await fetchCurrentWeek(baseUrl);
  console.log(`fetch-weekly: season ${season}, current week ${currentWeek} (per ${baseUrl})`);

  for (const week of [currentWeek, currentWeek + 1]) {
    console.log(`fetch-weekly: collecting season ${season} week ${week}…`);
    try {
      const bundle = await collectWeekBundle({ season, week });
      const result = await postBundle(bundle, { baseUrl, secret });
      console.log(
        `fetch-weekly: week ${week} OK — ${result.gamesImported} games, ` +
          `${result.recordsProcessed} records, ${result.quarantined} quarantined, ` +
          `digest ${String(result.digest).slice(0, 12)}…`,
      );
    } catch (err) {
      console.warn(`fetch-weekly: week ${week} failed: ${err.message}`);
    }
  }
  console.log('fetch-weekly: done');
}

main().catch((err) => {
  console.error(`fetch-weekly: FAILED: ${err.message}`);
  process.exit(1);
});
