// db/ingest/collect-week.mjs
// Fetch half of the weekly import: pull every provider payload for one
// week and return them as a self-contained bundle —
//   { version, provider, season, week,
//     scoreboard: <espn envelope>,
//     summaries: { <eventId>: <espn envelope>, ... },
//     nflverse: { ok: true, provenance, rows } | { ok: false, error } }
//
// Deliberately dependency-free (node built-ins only, via espn.mjs and
// nflverse.mjs): the home fetcher runs this on a machine with no repo
// node_modules installed. The load half (run-week.mjs) is the one that
// needs the database driver.
//
// A scoreboard or summary fetch failure throws (the caller must not load
// a partial week); an nflverse failure is captured in the bundle instead,
// because the load treats the fallback as additive — its absence becomes
// a quarantine row, never a failed import.

import { fetchScoreboard, fetchSummary } from './espn.mjs';
import { fetchTeamWeek as fetchNflverseTeamWeek } from './nflverse.mjs';

const PROVIDER = 'espn';

export async function collectWeekBundle({ season, week, provider = PROVIDER }) {
  const sb = await fetchScoreboard(week);
  const summaries = {};
  for (const ev of sb.data.events || []) {
    const eventId = String(ev.id);
    summaries[eventId] = await fetchSummary(eventId);
  }
  let nflverse;
  try {
    const nv = await fetchNflverseTeamWeek(season, week);
    nflverse = { ok: true, provenance: nv.provenance, rows: nv.rows };
  } catch (err) {
    nflverse = { ok: false, error: err.message };
  }
  return { version: 1, provider, season, week, scoreboard: sb, summaries, nflverse };
}
