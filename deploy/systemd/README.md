# Cron schedulers (systemd)

Nothing schedules the cron routes on the Contabo host except these units.
`vercel.json` was removed when the app left Vercel. Every route under
`src/app/api/cron/` needs a service and timer pair here, and
`__tests__/cron-schedules.test.ts` fails if one is missing.

| Route | Timer | Schedule | Why |
|---|---|---|---|
| `POST /api/cron/release-escrow` | `myvow-cron-release-escrow.timer` | hourly, on the hour | The old Vercel schedule. `ledger.ts` assumes hourly batches of up to 200. If this never runs, funds stay held and counselors go unpaid. |
| `POST /api/cron/dispute-deadlines` | `myvow-cron-dispute-deadlines.timer` | hourly, at ten past | Escalates a dispute claim whose 48 hours has run out to a named reviewer. Moves NO money and can move none (the claim state table gives SYSTEM no edge to RESOLVED): silence escalates, it never awards. If this never runs, a claim whose deadline passed waits for ever on somebody who has stopped answering, with the buyer's money frozen. |
| `POST /api/cron/sermon-jobs` | `myvow-cron-sermon-jobs.timer` | every 2 minutes | `docs/sermon-ingestion.md`: "every minute or two". Takes up to 10 jobs per run. |
| `POST /api/cron/knowledge-jobs` | `myvow-cron-knowledge-jobs.timer` | every 2 minutes, on odd minutes | `docs/knowledge-acquisition.md`. The contributed corpus's own queue, separate from sermon-jobs so that one runner can never reach both. Takes up to 10 jobs per run, and also sweeps passages the scripture checker has not judged. If it never runs, accepted contributions stay queued and the contributor watches a timeline that has stopped. |
| `POST /api/cron/church-metrics` | `myvow-cron-church-metrics.timer` | daily, 00:30 UTC | Writes *yesterday* in UTC, so it must run after UTC midnight. |
| `POST /api/cron/coach-product-payouts` | `myvow-cron-coach-product-payouts.timer` | hourly, at :40 | Accepts coach-product deliveries the buyer never answered (`COACH_PRODUCT_ACCEPTANCE_DAYS`, default 3), then credits each coach's wallet with their share once the refund hold (`COACH_PRODUCT_PAYOUT_HOLD_DAYS`, default 7) has passed, net of the platform take and Stripe's actual fee. It also credits the wallet for every paid course sale (and for older course sales once their original hold has passed). If it never runs, coaches are not paid for product or course sales. |
| `POST /api/cron/course-ai-jobs` | `myvow-cron-course-ai-jobs.timer` | every minute | Resumes AI course builds and reviews that the queuing request did not finish (restart, deploy, a long course). Jobs are leased, so overlapping runs are harmless. If it never runs, a build interrupted by a restart stays stuck at its last step. |
| `POST /api/cron/friday-settlement` | `myvow-cron-friday-settlement.timer` | weekly, Friday 13:30 UTC | The Friday run: settles refunds, then transfers every authorised seller withdrawal in the order it was requested (08:30 Eastern in winter, 09:30 in summer, after the withdrawal window closes at 08:00). Up to `MONEY_FRIDAY_RUN_LIMIT` payouts per run, default 100. If it never runs, sellers are not paid. |
| `POST /api/cron/dormant-balances` | `myvow-cron-dormant-balances.timer` | daily, 04:20 UTC | The dormancy sweep: a seller whose wallet has had no activity for `MONEY_DORMANT_DAYS` (default 365) is sent a notice, and once the recorded notice is `MONEY_DORMANT_NOTICE_DAYS` old (default 30) the balance is queued as an ordinary REQUESTED payout, which still needs the Stripe check and a named administrator. Up to 100 sellers per run. Idempotent. If it never runs, a balance below the withdrawal minimum that nobody asks for is never queued. |
| `POST /api/cron/payout-verification` | `myvow-cron-payout-verification.timer` | hourly, at :10 | Re-runs the automatic Stripe check on every withdrawal still waiting for it (a request runs its own on the way in, but by then the balance is already debited, so an outage leaves the payout REQUESTED with nothing else to move it). Hourly because the withdrawal window is open Thursday 16:00 to Friday 08:00 Eastern and the Friday run follows at 13:30 UTC. Up to 200 payouts per run. Idempotent. If it never runs, a request whose check hit an outage is never authorisable and the seller waits a week, and a payout queued by the dormancy sweep is never checked at all. |
| `POST /api/cron/media-cleanup` | `myvow-cron-media-cleanup.timer` | daily, 03:15 UTC | Deletes course-media uploads that were started but never completed, or were rejected, more than 24 hours ago. If it never runs, abandoned objects accumulate in storage. |

Each service runs `myvow-cron-call`, which POSTs to the route with
`Authorization: Bearer $CRON_SECRET`. The secret comes from
`/etc/myvow/cron.env` and reaches curl on stdin, so it never appears in a unit
file or in any process's argument list. A response that isn't 2xx fails the
unit. The route's JSON counts go to the journal either way.

## Requirements

systemd 236 or newer (for the `UTC` suffix in `OnCalendar`) and curl 7.76 or
newer (for `--fail-with-body`). Ubuntu 22.04 and Debian 12 both qualify.

## Install

From a checkout of the repository on the host:

```sh
sudo install -d -m 0755 /usr/local/libexec/myvow
sudo install -m 0755 deploy/systemd/myvow-cron-call /usr/local/libexec/myvow/myvow-cron-call

sudo install -d -m 0755 /etc/myvow
sudo install -m 0600 -o root -g root deploy/systemd/cron.env.example /etc/myvow/cron.env
sudoedit /etc/myvow/cron.env   # set CRON_SECRET to the app's value; check MYVOW_CRON_BASE_URL

sudo install -m 0644 deploy/systemd/myvow-cron-*.service deploy/systemd/myvow-cron-*.timer /etc/systemd/system/
sudo systemctl daemon-reload
```

`CRON_SECRET` must match the app's own value exactly. If it's empty, every run
fails with a message saying so.

## Enable

Every timer in the table above, and nothing omitted: a timer left out of this
list is a feature that silently never runs. The money ones are the easiest to
miss and the most expensive -- without `friday-settlement` no seller is ever
paid, and without `payout-verification` no withdrawal is ever authorisable.

```sh
sudo systemctl enable --now \
  myvow-cron-release-escrow.timer \
  myvow-cron-dispute-deadlines.timer \
  myvow-cron-sermon-jobs.timer \
  myvow-cron-knowledge-jobs.timer \
  myvow-cron-church-metrics.timer \
  myvow-cron-media-cleanup.timer \
  myvow-cron-course-ai-jobs.timer \
  myvow-cron-coach-product-payouts.timer \
  myvow-cron-payout-verification.timer \
  myvow-cron-friday-settlement.timer \
  myvow-cron-dormant-balances.timer
```

## Verify

```sh
# Every timer is listed, with a next run time
systemctl list-timers 'myvow-cron-*'

# Run each one now, without waiting for its schedule
sudo systemctl start myvow-cron-release-escrow.service
sudo systemctl start myvow-cron-dispute-deadlines.service
sudo systemctl start myvow-cron-sermon-jobs.service
sudo systemctl start myvow-cron-knowledge-jobs.service
sudo systemctl start myvow-cron-church-metrics.service
sudo systemctl start myvow-cron-media-cleanup.service
sudo systemctl start myvow-cron-course-ai-jobs.service
sudo systemctl start myvow-cron-coach-product-payouts.service
sudo systemctl start myvow-cron-payout-verification.service
sudo systemctl start myvow-cron-friday-settlement.service
sudo systemctl start myvow-cron-dormant-balances.service
# friday-settlement actually transfers money to sellers. On a host that is
# already live, start it by hand only when you mean to pay the authorised
# queue now; before launch there is nothing authorised and it is a safe 200.

# Each run ends with the route's JSON and "HTTP 200 in ...s"
journalctl -u 'myvow-cron-*' -n 50 --no-pager

# Nothing failed
systemctl --failed 'myvow-cron-*'
```

What a failure in the journal usually means:

- **HTTP 401**: `CRON_SECRET` in `/etc/myvow/cron.env` doesn't match the app's.
- **HTTP 503 from sermon-jobs or knowledge-jobs**: Azure Blob Storage isn't configured in the
  app (`AZURE_STORAGE_*`) and audio sermons are waiting to be transcribed; the
  body gives the count as `transcriptionWaiting`. Without storage the route
  still embeds pasted transcripts and answers 200 when no audio is waiting.
- **HTTP 000 or a curl connect error**: `MYVOW_CRON_BASE_URL` is wrong, or the
  app is down.

A 200 can still hide partial trouble: `release-escrow` and `sermon-jobs` both
report a `failed` count, and `church-metrics` reports `failed` churches. Alert
on those counts in the journal, not just on the unit's state.

## Missed runs

`Persistent=true` makes a timer that missed its time while the host was down
fire once at boot. That covers release-escrow and sermon-jobs completely. It
doesn't fully cover church-metrics. The route always writes the UTC day before
the moment it runs, so if the host is down across more than one 00:30 UTC, the
single catch-up run fills in only the latest day. Earlier days stay empty,
because the route has no way to backfill a chosen date.

## Changing a schedule

Edit the `.timer` in this directory, reinstall it, then run
`sudo systemctl daemon-reload`. Check a new expression with
`systemd-analyze calendar '<expression>'`.

## Adding a cron route

Add `myvow-cron-<name>.service` and `myvow-cron-<name>.timer` here. Copy an
existing service unchanged apart from the description, route, and timeouts.
Add a row to the table above and to `docs/PRE-LAUNCH-CHECKLIST.md`.

Then add the timer to the **Enable** block and the service to the **Verify**
block. `cron-schedules.test.ts` cannot catch an omission there -- it checks
that unit files exist, not that this file tells anyone to switch them on -- so
an owner following these instructions would install the unit and never enable
it. That has happened: `friday-settlement` and `dormant-balances` were added to
the table and to the checklist and left out of both blocks, which would have
meant no seller was ever paid.
