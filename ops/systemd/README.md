# Home timer for the weekly pick'em import

The Tuesday import no longer runs on GitHub Actions (the runners' datacenter
IPs get ESPN 403s, same as Fly's egress IPs) and no longer runs on Fly.
`db/fetch-weekly.mjs` fetches at home and posts each week's bundle to the
app's ingest endpoint. These units make that run automatic on pltdevone, so
nobody has to remember it — the original reason the import was automated
in the first place.

## Install (once, on pltdevone)

```sh
mkdir -p ~/.config/systemd/user ~/.config/pickem
cp ops/systemd/pickem-fetch-weekly.{service,timer} ~/.config/systemd/user/
# the same secret the app has as a Fly secret, one line, nothing else:
printf 'INGEST_SECRET=<value>\n' > ~/.config/pickem/ingest.env
chmod 600 ~/.config/pickem/ingest.env
systemctl --user daemon-reload
systemctl --user enable --now pickem-fetch-weekly.timer
```

## Check it

```sh
systemctl --user list-timers pickem-fetch-weekly.timer   # next run: Tuesday 06:07
systemctl --user status pickem-fetch-weekly.service      # last run's result
journalctl --user -u pickem-fetch-weekly.service -n 30   # the fetcher's own output
```

## Failure mode

If the machine is off at 06:07, `Persistent=true` runs the import at the
next boot. If a run fails, the week's import simply doesn't happen — a
visible absence, not a silent corruption — and re-running
`node db/fetch-weekly.mjs` by hand closes the gap, because the load is
idempotent.

## The GitHub workflow is gone

`.github/workflows/weekly-import.yml` was deleted with this change. It can
no longer do the job (its SSH-into-Fly step fetches from a datacenter IP),
and its manual dispatch button ran the same dead path — keeping it would
only be a trap for a tired Tuesday morning.
