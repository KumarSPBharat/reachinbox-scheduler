# ReachInbox Email Job Scheduler

A full-stack email scheduler: an Express + TypeScript API, a BullMQ worker backed by Redis,
PostgreSQL (via Prisma), Ethereal SMTP, Elasticsearch search, Google login, Slack
alerts and a React + Tailwind dashboard built from the Figma design.

There are **no cron jobs**. Every email is a **BullMQ delayed job**, and PostgreSQL is
the source of truth.

---

## Contents
1. [Features implemented](#1-features-implemented)
2. [Architecture](#2-architecture)
3. [How scheduling works](#3-how-scheduling-works)
4. [Persistence, restarts and idempotency](#4-persistence-restarts-and-idempotency)
5. [Rate limiting, delay and concurrency](#5-rate-limiting-delay-and-concurrency)
6. [Behaviour under load (1000+ emails)](#6-behaviour-under-load-1000-emails)
7. [Setup and running locally](#7-setup-and-running-locally)
8. [Google, Slack and Ethereal setup](#8-google-slack-and-ethereal-setup)
9. [Demo and test checklist](#9-demo-and-test-checklist)
10. [API reference](#10-api-reference)
11. [Assumptions, shortcuts and trade-offs](#11-assumptions-shortcuts-and-trade-offs)
12. [Project structure](#12-project-structure)

---

## 1. Features implemented

### Backend
| Requirement | Where |
|---|---|
| Accept scheduling requests via API | `POST /api/campaigns` (`backend/src/routes/api.routes.ts`) |
| Store in a relational DB | PostgreSQL + Prisma (`backend/prisma/schema.prisma`) |
| Schedule with BullMQ delayed jobs, no cron | `backend/src/queues/email.queue.ts` |
| Send from multiple senders through Ethereal SMTP | `Sender` table + `backend/src/services/mailer.service.ts` |
| Search sent/scheduled emails with Elasticsearch | `backend/src/services/search.service.ts` |
| Live BullMQ dashboard | Bull Board at `http://localhost:4000/admin/queues` (login required) |
| Survives restarts without duplicates | Redis AOF + deterministic job ids + DB claim + startup reconciliation |
| Configurable worker concurrency | `WORKER_CONCURRENCY` |
| Minimum delay between sends | BullMQ limiter `MIN_DELAY_BETWEEN_SENDS_MS` (**2 seconds**) + per-campaign delay |
| Emails per hour, per sender | Redis Lua "ticket" counters keyed by `sender + hour window` (`MAX_EMAILS_PER_HOUR_PER_SENDER`) |
| Over the limit: reschedule, never drop | Job moved to the next hour window with free capacity, order kept |
| Slack OAuth plus a real Slack message on rate-limit hit | `backend/src/services/slack.service.ts` |
| Retries with backoff, failed status | `EMAIL_MAX_ATTEMPTS`, exponential backoff |

### Frontend
| Requirement | Where |
|---|---|
| Real Google OAuth login, logout, name/email/avatar | `LoginPage`, `UserMenu`, `/api/auth/*` |
| Dashboard with Scheduled / Sent sections, Compose button | `AppLayout`, `Sidebar`, `EmailListPage` |
| Compose: subject, body, CSV/TXT upload with email count, start time, delay, hourly limit | `ComposePage`, `RecipientsField`, `SendLaterPopover` |
| Scheduled table: email, subject, scheduled time, status | `EmailListPage tab="scheduled"` |
| Sent table: email, subject, sent time, status (sent/failed) | `EmailListPage tab="sent"` |
| Loading, empty and error states, toasts | `components/ui/States.tsx`, `hooks/useToast.tsx` |
| Search bar backed by Elasticsearch | `EmailListPage` → `GET /api/emails?q=` |
| Connect Slack from the dashboard | User menu → *Connect Slack* |
| Email detail page with an "Open in Ethereal" link | `EmailDetailPage` |

---

## 2. Architecture

```
                 ┌──────────────────────────────┐
  Browser ──────▶│  React + Vite (port 5173)    │   /api/* is proxied to the API
                 └──────────────┬───────────────┘
                                │ HTTP + httpOnly session cookie
                 ┌──────────────▼───────────────┐
                 │  API process (Express, 4000) │── Google OAuth / Slack OAuth
                 │  - validates input (zod)     │
                 │  - writes rows in ONE tx     │──────────┐
                 │  - adds delayed jobs         │          │
                 │  - Bull Board /admin/queues  │          ▼
                 └──────┬───────────────┬───────┘   ┌─────────────┐
                        │               │           │ PostgreSQL  │  source of truth
                        ▼               │           └─────────────┘
                 ┌─────────────┐        │                  ▲
                 │ Redis (AOF) │        │                  │
                 │ BullMQ jobs │        ▼                  │
                 │ rate limits │  ┌────────────┐           │
                 └──────┬──────┘  │Elasticsearch│◀─────────┤ search copy
                        │         └────────────┘           │
                        ▼                                  │
                 ┌──────────────────────────────┐          │
                 │ Worker process(es)           │──────────┘
                 │  claim → rate limit → SMTP   │──▶ Ethereal SMTP
                 │  → mark SENT / FAILED        │──▶ Slack webhook (on limit hit)
                 └──────────────────────────────┘
```

* **API and worker are separate processes.** You can run as many workers as you want;
  they coordinate only through Redis and Postgres.
* **PostgreSQL is the truth.** A BullMQ job only says "wake up email X at time T".
  The job's data is just `{ emailId }`.
* **Elasticsearch is a search copy.** It is rebuilt from Postgres at any time with
  `npm run search:reindex`.

---

## 3. How scheduling works

1. Compose → *Send Later* → `POST /api/campaigns` with sender, subject, body,
   recipients, `startAt`, `delaySeconds` and `hourlyLimit`.
2. The API validates the input, removes duplicate addresses, and computes each email's time:
   `scheduledAt = startAt + index × delaySeconds`.
3. **One database transaction** inserts the `Campaign` and every `Email` row
   (status `SCHEDULED`). Either all rows exist or none do.
4. After the commit, one **BullMQ delayed job** per email is added with `addBulk`
   (chunks of 500). The **job id is the email id**, and the delay is `scheduledAt - now`.
5. When a job becomes due, a worker:
   1. loads the email and skips it if it is already `SENT`/`FAILED`;
   2. asks the hourly rate limiter for a ticket (section 5);
   3. **claims** it: `UPDATE ... SET status='SENDING' WHERE id=? AND status='SCHEDULED'`.
      Only one worker can win this update;
   4. sends through SMTP with `Message-ID: <emailId@reachinbox.local>`;
   5. marks it `SENT` (with `sentAt`, `messageId` and the Ethereal preview URL).
      On an SMTP error it either goes back to `SCHEDULED` for a retry, or becomes
      `FAILED` after the last attempt;
   6. updates the Elasticsearch document.

---

## 4. Persistence, restarts and idempotency

| Scenario | What happens |
|---|---|
| **API or worker restarts** | Jobs live in Redis, not in process memory. Future emails still fire at the right time; overdue ones fire as soon as a worker is back. |
| **Redis restarts** | Redis runs with `appendonly yes` (AOF, fsync every second) and `maxmemory-policy noeviction`, so delayed jobs are kept and never evicted. |
| **Crash after the DB commit, before the jobs were added** | When a worker starts, it runs a **reconciliation**: every `SCHEDULED` email without a live job gets its job added again. This is a simple *transactional outbox*: the `Email` table is the outbox. |
| **The same job added twice** | Impossible while the job exists: BullMQ ignores an `add` with an existing `jobId` (= email id). |
| **A job runs twice** (retried, re-added after removal, "Retry" clicked in Bull Board) | The DB check plus the atomic `SCHEDULED → SENDING` claim mean an email that is `SENDING`/`SENT`/`FAILED` is never sent again. |
| **Two workers pick up the same email** | BullMQ locks a job to one worker, and the atomic DB claim is a second guard. |
| **SMTP fails temporarily** | Status goes back to `SCHEDULED` and BullMQ retries with exponential backoff (5 s, 10 s, …), up to `EMAIL_MAX_ATTEMPTS`. Then the status is `FAILED` and the error is stored. |
| **Worker killed during the SMTP call** | BullMQ marks the job *stalled* and hands it to another worker, which sees status `SENDING`. |

### The exactly-once limitation (honest version)

SMTP and Postgres cannot be updated in one transaction. If a worker dies **after** the
SMTP server accepted the message but **before** we wrote `SENT`, nobody can know whether
the email went out. We chose **at-most-once** for that window: the email is marked
`FAILED` with *"Delivery state unknown … Not retried to avoid sending a duplicate"*, and
it is **not** resent. The window is a few milliseconds per email. The deterministic
`Message-ID` also lets providers and receivers spot a duplicate if one were ever sent.
**We do not claim exactly-once delivery.**

---

## 5. Rate limiting, delay and concurrency

### Concurrency
* `WORKER_CONCURRENCY` (default **5**) sets how many jobs one worker process handles in
  parallel. Running *N* worker processes gives up to *N × concurrency* parallel jobs.
* Parallel jobs are safe because nothing important lives in process memory. Decisions use
  atomic operations: a Postgres compare-and-set for the claim, and a Redis Lua script for
  counters.

### Delay between emails (chosen: **2 seconds**)
* **System-wide minimum:** the BullMQ worker `limiter: { max: 1, duration: 2000 }`.
  BullMQ keeps this limiter **in Redis**, so it applies across *all* worker processes:
  at most one job starts every 2 s in the whole system. Configure it with
  `MIN_DELAY_BETWEEN_SENDS_MS`.
* **Per campaign:** the "Delay between 2 emails" field spaces the emails of a campaign
  (`scheduledAt = start + i × delay`).

### Emails per hour (per sender)
* The limit is `min(campaign "Hourly Limit", MAX_EMAILS_PER_HOUR_PER_SENDER)`, default **200**.
  Every sender has its own budget.
* Time is cut into clock-hour **windows** (`window = floor(now / 1h)`). Redis keeps a counter
  per sender per window: `rl:<senderId>:<window>`. Counters expire automatically.
* The worker runs **one Lua script** (`rate-limiter.service.ts`). Redis executes scripts one
  at a time, so this is atomic across all workers:
  * the current window has room → `INCR` it and send now;
  * the current window is full → find the **first future window with room**, `INCR` that
    one (this is a reserved *ticket*), and return a run time spread across that hour:
    `windowStart + (ticket − 1) × (1h / limit)`.
* The job is then moved with `job.moveToDelayed(runAt)` + `DelayedError`. It is **not
  failed and not dropped**: its status stays `SCHEDULED` and `scheduledAt` is updated, so
  the UI shows the new time. The job remembers its reserved window, so it does not count
  twice when it wakes up.
* **Order:** tickets are handed out in processing order, and ticket N runs before ticket
  N+1. So the original order is preserved, apart from small swaps between jobs that were
  running in parallel (measured below: at most 11 positions with 20 parallel jobs).
* **Slack:** the first time a sender's window is full, the user who owns the campaign gets
  a Slack message. A Redis `SET NX` key per *(user, sender, window)* guarantees **one**
  alert per hour, even with many workers.

Why not only BullMQ's built-in limiter for the hourly limit? It is per *queue*, not per
sender, and it holds jobs back instead of giving them a concrete new time. The ticket
approach gives a per-sender limit, keeps order, and shows the real new time in the UI.

---

## 6. Behaviour under load (1000+ emails)

Measured locally: 1000 recipients, one sender, hourly limit 50, 2 worker processes ×
concurrency 10.

| Measurement | Result |
|---|---|
| `POST /api/campaigns` with 1000 recipients | **0.84 s** (one transaction + `addBulk` in chunks of 500) |
| Emails sent in the current hour | **exactly 50** (Redis counter = 50, 50 unique SMTP deliveries) |
| The other 950 | `SCHEDULED`, spread **50 per hour** over the next 19 hours, none failed or dropped |
| Ordering | average displacement 1.4 positions, at most 11 (bounded by parallelism) |
| Slack alerts | 1 attempt for the whole burst (de-duplicated) |

What happens with 1000+ emails at the same moment:
* They all wait in Redis as delayed jobs, which uses very little memory and no polling.
* When they become due, workers pull them as fast as the **2 s global gap** allows
  (≈1800 sends/hour system-wide). Each sender is capped by its hourly limit.
* Overflow is pushed into later hour windows. Nothing is lost and nothing is retried in a
  tight loop.

---

## 7. Setup and running locally

**Prerequisites:** Node.js **22.12+**, Docker Desktop (give it ≥ 4 GB RAM), Git.

```bash
git clone <this repo> && cd reachinbox-scheduler
docker compose up -d          # Postgres :5433, Redis :6379, Elasticsearch :9200
docker compose ps             # wait until all three are "healthy"
```

### Backend
```bash
cd backend
npm install                   # also generates the Prisma client
cp .env.example .env          # then fill it in (see below)
npx prisma migrate deploy     # create the tables
npm run check:connections     # Postgres, Redis, Elasticsearch must all be OK
npm run senders:create -- --ethereal 2   # create 2 Ethereal sender accounts
```

Generate the two required secrets and paste them into `.env`:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Use one output for `SESSION_SECRET` and another for `ENCRYPTION_KEY`.

Run the API and at least one worker, each in its own terminal:
```bash
npm run dev:api               # http://localhost:4000  (Bull Board: /admin/queues)
npm run dev:worker            # start more terminals with this for more workers
```

### Frontend
```bash
cd frontend
npm install
npm run dev                   # http://localhost:5173
```

### Environment variables (`backend/.env`)
| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL`, `REDIS_URL`, `ELASTICSEARCH_URL` | Docker values | Infrastructure |
| `SESSION_SECRET` | *(required)* | Signs the login cookie (≥ 32 chars) |
| `ENCRYPTION_KEY` | *(required)* | 64 hex chars; encrypts SMTP passwords and Slack webhooks (AES-256-GCM) |
| `GOOGLE_CLIENT_ID/SECRET/REDIRECT_URI` | | Google login |
| `SLACK_CLIENT_ID/SECRET/REDIRECT_URI` | | Slack OAuth |
| `WORKER_CONCURRENCY` | 5 | Parallel jobs per worker process |
| `MIN_DELAY_BETWEEN_SENDS_MS` | 2000 | Global minimum gap between sends |
| `MAX_EMAILS_PER_HOUR_PER_SENDER` | 200 | Hourly cap per sender (UI value can only lower it) |
| `EMAIL_MAX_ATTEMPTS` | 3 | SMTP attempts before `FAILED` |

---

## 8. Google, Slack and Ethereal setup

### Ethereal (fake SMTP)
`npm run senders:create -- --ethereal 2` creates two Ethereal accounts through Nodemailer
and stores them as senders, with passwords encrypted. It prints each login once: sign in at
https://ethereal.email/login to see the messages. Every sent email also has an **"Open in
Ethereal inbox"** link on its detail page.
To add an existing account instead:
`npm run senders:create -- --name "Oliver" --email you@ethereal.email --user you@ethereal.email --pass <pw>`

### Google OAuth
1. Google Cloud Console → new project → **OAuth consent screen** (External; add your Gmail as a *test user*).
2. **Credentials → Create OAuth client ID → Web application**.
3. Authorized JavaScript origin: `http://localhost:5173`.
   Authorized redirect URI: `http://localhost:4000/api/auth/google/callback`.
4. Put the client id and secret in `backend/.env`, then restart the API.

### Slack OAuth
1. https://api.slack.com/apps → **Create New App → From scratch** → choose your workspace.
2. **OAuth & Permissions → Scopes**: add `incoming-webhook`.
3. Slack requires an **HTTPS** redirect URL. Run `ngrok http 4000` and add
   `https://<your-ngrok-domain>/api/integrations/slack/callback` as a Redirect URL.
   Put the same value in `SLACK_REDIRECT_URI`.
4. Put `SLACK_CLIENT_ID`/`SLACK_CLIENT_SECRET` (from *Basic Information*) in `.env`, then
   restart the API.
5. In the dashboard: user menu → **Connect Slack** → pick a channel → you get a
   "ReachInbox connected" message. Use **Send test message** to check it again.

How it is wired: OAuth `state` is a short-lived signed token that holds the user id, so the
callback can arrive on the ngrok domain without the session cookie. The webhook URL is
stored encrypted. The integration is read from the DB on every alert, so **connecting
later works without a restart**. If Slack is not connected, the alert is skipped with a log
line and scheduling carries on. If Slack reports the webhook revoked (403/404/410), the
integration is removed so the user can reconnect.

---

## 9. Demo and test checklist

Rows 2–9 were verified during development against a local SMTP test server (the numbers in
section 6 come from that run). Ethereal delivery, Google login and Slack alerts need real
accounts, so check them with the setup in section 8.

| # | Test | How | Expected |
|---|---|---|---|
| 1 | Schedule from UI | Compose → Upload `samples/leads-25.csv` → Send Later → *In 1 minute* | 25 rows in Scheduled, then they move to Sent ~2 s apart |
| 2 | Restart | Schedule for +2 min → stop API and worker (Ctrl+C) → wait past the time → start them again | Emails are sent once, right after the restart |
| 3 | Redis restart | `docker compose restart redis` while jobs are delayed | Delayed job count unchanged in Bull Board |
| 4 | Lost job | Delete a delayed job in Bull Board → restart a worker | Log: `re-queued 1 scheduled email(s)`; email still sent once |
| 5 | Two workers | Run `npm run dev:worker` in 2 terminals | Every email delivered exactly once |
| 6 | Rate limit | Set `MAX_EMAILS_PER_HOUR_PER_SENDER=3`, restart API + worker, schedule 5 | 3 sent; 2 rescheduled to the next hour (new time shown); one Slack alert |
| 7 | Retries | Point a sender at a dead SMTP port | 3 attempts with backoff, then `FAILED` with the error |
| 8 | Search | Type in the search bar | "N result(s) via Elasticsearch"; stop ES → "via database" fallback |
| 9 | Load | `npm run leads:generate -- 1000`, upload `samples/leads-1000.csv` | Instant response; Bull Board shows ~1000 delayed jobs |

---

## 10. API reference

All `/api/*` routes except auth require the session cookie.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/auth/google` → `/api/auth/google/callback` | Google OAuth login |
| GET | `/api/auth/me` | Current user |
| POST | `/api/auth/logout` | Clear session |
| GET | `/api/senders` | Sender list (no credentials) |
| POST | `/api/campaigns` | Schedule `{ senderId, subject, body, recipients[], startAt, delaySeconds, hourlyLimit }` |
| GET | `/api/emails?tab=scheduled\|sent&q=` | List or search emails |
| GET | `/api/emails/counts` | Sidebar counts |
| GET | `/api/emails/:id` | Email detail |
| POST | `/api/search/reindex` | Rebuild your ES documents from Postgres |
| GET/DELETE | `/api/integrations/slack` | Slack status / disconnect |
| GET | `/api/integrations/slack/connect` → `/callback` | Slack OAuth |
| POST | `/api/integrations/slack/test` | Send a test Slack message |
| GET | `/admin/queues` | Bull Board (login required) |

---

## 11. Assumptions, shortcuts and trade-offs

* **At-most-once on a crash during SMTP** (section 4). We prefer losing an email in that rare window over sending it twice.
* **Global 2 s gap.** The BullMQ limiter is system-wide, not per sender. Simple and safe across workers. Total throughput is capped at ≈1800 sends/hour.
* **Fixed clock-hour windows** for the hourly limit (14:00–15:00, …), not a sliding 60-minute window. Easier to reason about and to show in the UI.
* **Order** is preserved within the limits of parallel processing (section 6).
* **Senders are shared by all users.** Each sender has its own hourly budget. Slack alerts go to the user whose campaign hit the limit.
* **Email/password login** fields from the Figma are shown but disabled: Google OAuth is the required login.
* **Body is plain text.** The rich-text toolbar from the Figma is not implemented. The HTML part is the escaped text.
* **Elasticsearch** runs without auth in local Docker. In production, enable security and use HTTPS.
* **Recovery runs at worker start-up**, not on a timer (no cron). Starting any worker repairs DB/Redis drift.
* **`npm audit`** reports a ReDoS advisory in `effect`, a library used inside Prisma's own config loader. Untrusted input never reaches it.
* **Not done:** automated test suite (scenarios were tested manually as in section 9), deployment, attachments.

---

## 12. Project structure

```
reachinbox-scheduler/
├── docker-compose.yml          Postgres, Redis (AOF + noeviction), Elasticsearch
├── samples/                    Example lead lists (CSV)
├── backend/
│   ├── prisma/schema.prisma    Data model + migrations/
│   └── src/
│       ├── server.ts           API entry          worker.ts   Worker entry
│       ├── app.ts              Express app, routes, Bull Board
│       ├── config/env.ts       Validated configuration (zod)
│       ├── lib/                prisma, redis, elasticsearch, crypto clients
│       ├── middleware/         auth (JWT cookie), error handler
│       ├── routes/             auth, slack, api routes
│       ├── services/           campaign, email, rate-limiter, mailer, search, slack, reconcile
│       ├── queues/             BullMQ queue + enqueue helper
│       ├── workers/            email job processor
│       └── scripts/            create-senders, reindex, generate-leads, check-connections
└── frontend/
    └── src/
        ├── pages/              Login, EmailList (scheduled/sent), EmailDetail, Compose
        ├── components/         ui/ (Button, Input, Avatar, StatusBadge, States), layout/, emails/, compose/
        ├── hooks/              useAuth, useAsync, useToast
        ├── services/api.ts     Typed API client
        ├── types/              Shared TypeScript types
        └── utils/              CSV/TXT lead parsing, date formatting
```
