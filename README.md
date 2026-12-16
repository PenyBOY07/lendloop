# LendLoop

**Borrow what you need. Lend what you don't.**

A neighbourhood tool-lending board. Neighbours list tools, request to borrow them
for a date range, and approve, decline and return loans. n8n handles email
notifications and daily overdue reminders, and reports back to the app so each
loan shows its own automation history.

**Stack:** Next.js 16 (App Router) · Clerk · Convex · n8n (self-hosted, Docker) · TypeScript · Tailwind v4

| Public landing page (name and category only) | Board, with category filter |
| --- | --- |
| ![Landing page](docs/screenshots/landing.jpg) | ![Board](docs/screenshots/board.jpg) |
| **Incoming request, with n8n's write-back** | **Admin: people and the audit log** |
| ![Incoming requests](docs/screenshots/incoming.jpg) | ![Admin](docs/screenshots/admin.jpg) |

The email n8n sent for that request, caught by Mailpit:

![Request email in Mailpit](docs/screenshots/email.jpg)

---

## Contents

- [Quick start](#quick-start)
- [Environment variables](#environment-variables)
- [Architecture](#architecture)
- [Roles and access control](#roles-and-access-control)
- [Integration security](#integration-security)
- [Reliability and failure handling](#reliability-and-failure-handling)
- [Data minimisation](#data-minimisation)
- [OWASP Top 10 mapping](#owasp-top-10-mapping)
- [Verifying it works](#verifying-it-works)
- [Known limitations](#known-limitations)
- [Production notes](#production-notes)
- [Project layout](#project-layout)

---

## Quick start

Runs entirely on your machine. Convex runs as a local backend, so there's no
Convex account and no tunnel. Emails go to Mailpit, a local inbox.

**You need:** Node 20+, Docker (Docker Desktop or OrbStack), and a free Clerk account.

### 1. Install and start Convex

```bash
npm install
npx convex dev   # choose "start without an account" to run a local backend; leave it running
```

This writes `CONVEX_DEPLOYMENT` and `NEXT_PUBLIC_CONVEX_URL` to `.env.local`.
The first push fails until step 3 sets `CLERK_JWT_ISSUER_DOMAIN`. That's expected.

### 2. Set up Clerk

1. Create an application in the [Clerk dashboard](https://dashboard.clerk.com) with email (and optionally Google) sign-in.
2. Open **Integrations → Convex** ([direct link](https://dashboard.clerk.com/apps/setup/convex)) and click **Activate**. This adds `aud: "convex"` to Clerk's session token. Copy the **Frontend API URL** it shows.
3. Open **Sessions → Customize session token** and add the claims Convex uses for the user's name and email:
   ```json
   {
     "aud": "convex",
     "email": "{{user.primary_email_address}}",
     "given_name": "{{user.first_name}}",
     "name": "{{user.full_name}}"
   }
   ```
4. Open **API keys** and copy both keys into `.env.local` (see `.env.example`):
   ```
   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...
   ```

### 3. Generate the integration secrets

```bash
./scripts/setup-local.sh https://<your-app>.clerk.accounts.dev
```

This generates one HMAC secret per direction plus n8n's encryption key. It writes
them to `n8n/.env` (gitignored, mode 600) and sets the matching Convex
environment variables. It's safe to re-run, because existing secrets are reused.
If the first `npx convex dev` push failed, restart `npx convex dev` now.

### 4. Start n8n and Mailpit

```bash
docker compose up -d
```

A one-shot `n8n-import` container loads the three workflows from
`n8n/workflows/` and the Mailpit SMTP credential, publishes the workflows, and
then n8n starts.

| Service      | URL                    |
| ------------ | ---------------------- |
| n8n editor   | http://localhost:5678 (create the local owner account on first visit) |
| Mailpit inbox | http://localhost:8025 |

### 5. Run the app

```bash
npm run dev   # http://localhost:3000
```

Sign in, then optionally load demo data and make yourself admin:

```bash
npx convex run seed:demo '{"email":"you@example.com"}'   # you become the borrower of an overdue loan
npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
```

Admin can only be granted from the CLI or the Convex dashboard. Nothing in the
app can grant it.

---

## Environment variables

Secrets live only in env files that git ignores, in the Convex deployment's
environment, or in n8n credentials. They never appear in code or in the
exported workflow JSON.

**Next.js: `.env.local`**

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_CONVEX_URL` | Convex client URL (written by `npx convex dev`) |
| `CONVEX_DEPLOYMENT` | Which deployment the Convex CLI targets |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable key (public by design) |
| `CLERK_SECRET_KEY` | Clerk secret key, used server-side by `proxy.ts` |

**Convex deployment: `npx convex env set …`** (typed in `convex/convex.config.ts`)

| Variable | Purpose |
| --- | --- |
| `CLERK_JWT_ISSUER_DOMAIN` | Clerk Frontend API URL. Convex only accepts JWTs from this issuer with `aud: "convex"` |
| `N8N_LOAN_EVENTS_WEBHOOK_URL` | n8n webhook that receives loan events |
| `CONVEX_TO_N8N_HMAC_SECRET` | Signs Convex → n8n requests |
| `N8N_TO_CONVEX_HMAC_SECRET` | Verifies n8n → Convex requests (a different secret) |
| `LENDLOOP_ALLOW_SEED` | `true` only on dev deployments; guards `seed:demo` |

**n8n: `n8n/.env`** (generated; template in `n8n/.env.example`)

| Variable | Purpose |
| --- | --- |
| `CONVEX_TO_N8N_HMAC_SECRET` / `N8N_TO_CONVEX_HMAC_SECRET` | Must match the Convex values above |
| `N8N_ENCRYPTION_KEY` | Encrypts n8n credentials at rest |
| `LENDLOOP_CONVEX_SITE_URL` | Convex HTTP actions URL as seen from Docker (`http://host.docker.internal:3211`) |
| `LENDLOOP_APP_URL` | Used for links in emails |

`docker-compose.yml` also sets non-secret n8n config: telemetry off, execution
logs pruned after 7 days, `crypto` allowed in Code nodes, and ports bound to
`127.0.0.1` only.

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js app<br/>Clerk components]
  end
  subgraph Convex
    Q[Queries / mutations<br/>RBAC on every call]
    DB[(tables: users, tools,<br/>loans, outbox,<br/>automationEvents, auditLog)]
    D[deliver action<br/>retries + backoff]
    H[HTTP actions<br/>/n8n/*  HMAC-verified]
  end
  subgraph n8n
    W1[Loan event<br/>notifications]
    W2[Daily overdue<br/>reminders]
    W3[Error handler]
  end
  M[(SMTP / Mailpit)]

  UI -- Clerk JWT --> Q
  Q -- loan change + outbox row,<br/>one transaction --> DB
  DB -. scheduled .-> D
  D -- signed POST --> W1
  W1 --> M
  W1 -- signed write-back --> H
  W2 -- signed fetch --> H
  W2 --> M
  W2 -- signed write-back --> H
  W1 & W2 -. on failure .-> W3
  W3 -- signed record --> H
  W3 --> M
  H --> DB
```

**Request flow.** The browser talks to Convex directly over a websocket, using
the Clerk session token. Convex verifies the token's issuer and audience, and
every query and mutation looks the caller up from that verified identity. The
UI is reactive: when n8n writes back "email sent", the loan card updates live.

**Loan lifecycle.** `pending → approved → returned`, or `pending →
declined/cancelled`. "Overdue" is derived (approved, and the end date is before
today in UTC) rather than stored. Approving a request automatically declines
overlapping pending requests. Removing a tool soft-deletes it and cancels its
pending and future requests.

### Workflow 1: loan event notifications (Convex → n8n)

1. A mutation such as `loans:approve` changes the loan **and** inserts an `outbox`
   row in the same transaction, then schedules the `deliver` action. If the
   mutation rolls back, no event is sent. If it commits, the event is guaranteed
   to be attempted.
2. `deliver` builds the payload at send time (only what the email needs), signs
   it, and POSTs it to n8n with a 10s timeout.
3. n8n verifies the signature (401 if invalid), replies `202` straight away,
   drops duplicate `eventId`s, composes one email to one person, and sends it.
4. n8n signs a write-back to `POST /n8n/automation-events` with key
   `notify:<eventId>` and status `sent` or `failed`. The loan card shows, for
   example, "Approval email sent 2 minutes ago".

Recipients: a request or a borrower's cancellation goes to the owner. An
approval, decline, return, or a cancellation caused by tool removal goes to the
borrower.

### Workflow 2: daily overdue reminders (n8n → Convex)

1. A schedule trigger runs at 09:00 (there's also a manual trigger for testing).
2. n8n signs `POST /n8n/overdue-loans`. Convex computes "today" itself and
   returns only the overdue loans not yet reminded today: borrower first name
   and email, tool name, due date, and days overdue.
3. For each loan, n8n emails the borrower, then writes back
   `overdue:<loanId>:<YYYY-MM-DD>` with `sent` or `failed`.

### Workflow 3: error handler

Both workflows name it as their error workflow. It strips email addresses from
the error message, records a `workflow_error` event in Convex first (keyed by
execution id), and then emails ops. If the ops email fails, the record is still
kept. Errors show on the admin page.

---

## Roles and access control

Every rule is enforced inside Convex functions (`convex/lib/auth.ts`:
`requireUser`, `requireAdmin`). The UI only hides buttons a user can't use.

| Action | Who |
| --- | --- |
| See the public list (name + category only) | Anyone |
| See the full board, request to borrow | Signed-in users |
| Edit or remove a listing | Its owner (admin can also remove) |
| Approve, decline, mark returned | The tool's owner |
| Cancel a request | Its borrower (while pending, or approved but not started) |
| See all loans and the audit log, mark a lender Trusted, retry failed deliveries | Admin |

- Identity comes from the verified JWT (`ctx.auth.getUserIdentity()`). Clients
  never pass a user id, name, email or role.
- New users are always `user`. `users:setRole` is an `internalMutation`, so
  clients can't call it at all.
- **Audit log.** Every use of admin powers writes an `auditLog` row in the same
  transaction as the change: Trusted Lender changes, removing someone else's
  listing, retrying a failed delivery, and role changes made from the CLI
  (recorded with actor "CLI / dashboard"). Each row has the actor, action,
  target id, a short summary and the time. No function edits or deletes
  rows, and they hold first names, never emails. The admin page shows the
  latest 50.
- `proxy.ts` (Next.js 16's renamed middleware) also redirects signed-out
  visitors away from app routes. That's for UX; the security boundary is Convex.
- Errors use `ConvexError` codes (`UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`,
  `INVALID`, `CONFLICT`), so the UI shows a clear message and never a stack trace.

`npm run check:rbac` calls the public functions directly as the seeded demo
users, bypassing the UI, and checks that each forbidden action is rejected.

---

## Integration security

**HMAC signatures, in both directions.**

```
X-LendLoop-Timestamp: <unix seconds>
X-LendLoop-Signature: v1=<hex HMAC-SHA256(secret, "<timestamp>.<path>.<raw body>")>
```

- The signature covers the raw bytes as received. n8n's webhook has `rawBody`
  enabled, and its verifier rejects a request with no raw body rather than
  re-encoding the parsed JSON. Convex reads `request.text()` before parsing.
- The path (`/n8n/overdue-loans`, `/n8n/automation-events`,
  `/webhook/lendloop-loan-events`) is signed too, so a signature made for one
  endpoint is rejected by every other.
- Headers must be well formed before any crypto runs: an integer timestamp, and
  `v1=` followed by exactly 64 lowercase hex characters.
- Requests more than 5 minutes old are rejected. Inside that window a replay
  still verifies, so the receivers are idempotent: n8n drops a repeated
  `eventId`, and a repeated write-back changes nothing.
- Comparison is constant-time: `crypto.subtle.verify` in Convex,
  `crypto.timingSafeEqual` in n8n.
- Each direction has its own secret. Both sides hold both secrets (each signs
  with one and verifies with the other), so this doesn't contain a full
  compromise of either side. What it does give: a request signed for one
  direction is never valid in the other, and each secret can be rotated on its
  own.
- The `v1=` prefix lets the scheme change later without breaking old callers.
- Callers only ever see a generic `401`. The reason (missing, stale, mismatch)
  is logged on the server. Bodies over 16 KB are rejected, a missing secret is
  a `500` (fail closed), and write-back bodies are validated field by field,
  including an allow-listed idempotency-key format.

**Secrets.** They live only in env vars and n8n credentials. Workflows read
them with `$env.…`, and the committed SMTP credential has no password.
`npm run n8n:export` refuses to write a workflow that contains any secret value
from `n8n/.env`.

**Idempotency.**

- Each outbox row id is the event id. n8n's *Remove Duplicates* node remembers
  the ids it has seen (across executions) and drops repeats, so a retried or
  replayed event sends no second email.
- Write-backs upsert on `idempotencyKey`. `sent` is terminal, so a late retry
  reporting `failed` can't overwrite a success, and a failure can later be
  upgraded to `sent`.
- Overdue reminders are keyed per loan per day, and Convex only returns loans
  not yet marked reminded today, so a normal re-run sends nothing new.
  Delivery is at-least-once: if the email goes out but the write-back to Convex
  fails, the loan isn't marked reminded and the next run emails it again.

---

## Reliability and failure handling

| Failure | What happens |
| --- | --- |
| n8n down or returning 5xx/404/408/429 | `deliver` retries after 10s, 1m, 5m and 30m (with 20% jitter), 5 attempts in total. n8n returns 404 while a workflow is restarting or unpublished |
| n8n returns another 4xx (such as a bad signature) | Not retried, because it won't fix itself. Marked failed straight away |
| All retries used up | Outbox row marked `failed`. The admin page lists it with a **Retry** button |
| SMTP fails for a loan event | The email node retries 3 times (5s apart). Then the failure branch writes `failed` back to Convex (shown on the loan) and fails the execution, which triggers the error workflow |
| SMTP fails for a reminder | The same retries, then `failed` is written back. That loan is not marked reminded, so the next run (or a manual run) tries again. Failed reminders appear on the admin page |
| Convex unreachable from n8n | HTTP nodes retry (3 times, 5s apart). Then the execution fails and the error workflow alerts ops |
| Any workflow error | The error workflow records it in Convex (admin page) and emails ops |

Delivered outbox rows are pruned after 30 days by a daily Convex cron.

---

## Data minimisation

- **Public page:** the query returns only `{ name, category }` for available
  tools. No owner, no description, no ids.
- **Board:** shows the owner's first name and Trusted badge, never their email.
- **Contact details:** you see the other person's email only while a loan
  between you is approved, and it's hidden again once the loan is returned.
- **Admin:** emails are masked (`a***@example.com`). Admin needs to manage
  people, not contact them.
- **Webhook payloads:** one recipient's first name and email, plus the other
  person's first name, tool name and dates. Nothing else. The outbox stores
  only ids. The payload is built at send time, so personal data isn't copied
  into a queue table.
- **n8n:** execution logs (which contain recipient emails) are pruned after 7
  days, telemetry is off, and error summaries have email addresses removed
  before they're stored or sent.
- **Clerk claims:** the session token carries only email and name, which Convex
  needs to address notifications.

---

## OWASP Top 10 mapping

How the [OWASP Top 10 (2021)](https://owasp.org/Top10/) applies here, including
the gaps.

| Risk | What LendLoop does |
| --- | --- |
| **A01 Broken Access Control** | Every Convex query and mutation checks the caller (`requireUser`, `requireAdmin`, owner and borrower checks). Identity comes only from the verified JWT. `setRole` can't be called from a browser. The public query returns only name and category. `npm run check:rbac` tests 12 forbidden actions |
| **A02 Cryptographic Failures** | HMAC-SHA256 with random 256-bit secrets and constant-time comparison. Secrets live only in env vars, never in code or workflow JSON. n8n encrypts stored credentials. Locally everything is plain HTTP on `127.0.0.1`; production needs HTTPS everywhere |
| **A03 Injection** | Convex has no query string to inject into: queries are typed index lookups, and every argument is checked by a validator. Free text is trimmed and length-limited. React escapes output, and emails are plain text, not HTML |
| **A04 Insecure Design** | Loan status changes only through server-side transitions. Events go through a transactional outbox, and every automation write is idempotent. Personal data is left out by design (see Data minimisation) |
| **A05 Security Misconfiguration** | n8n and Mailpit ports bind to `127.0.0.1` only, n8n telemetry is off, and Code nodes may load only `crypto`. A missing secret fails closed (`500`), and callers get a bare `401` with no reason. Gap: workflows can read env vars (see Known limitations) |
| **A06 Vulnerable and Outdated Components** | Docker images are pinned to exact versions and npm uses a lockfile. Gap: no automated dependency scanning (Dependabot, `npm audit` in CI) yet |
| **A07 Identification and Authentication Failures** | Clerk handles sign-in, sessions and bot protection. Convex accepts only tokens from the configured Clerk issuer with `aud: "convex"` |
| **A08 Software and Data Integrity Failures** | Every request between Convex and n8n is signed over its timestamp, path and raw body. Workflows live in git, and the export script refuses to write any secret |
| **A09 Security Logging and Monitoring Failures** | The audit log records every use of admin powers. The admin page lists failed deliveries, n8n workflow errors and failed reminders, and the error workflow emails ops. Rejected signatures are logged with the reason. Gap: no paging or external alerting yet |
| **A10 Server-Side Request Forgery** | No user-supplied URL is ever fetched. Convex only calls the webhook URL in its env, and n8n only calls the Convex URL in its env |

---

## Verifying it works

Checks run locally:

- **Notifications:** request, approve, decline, cancel and return each produce
  one email in Mailpit, and the loan card shows "… email sent just now".
- **Overdue reminders:** the first run emails the overdue borrower and records
  `sent`. A second run the same day finds 0 loans and sends nothing.
- **Signatures:** unsigned, tampered, stale, malformed and wrong-endpoint
  requests get `401` from both Convex and the n8n webhook. For Convex:
  `node scripts/signed-request.mjs /n8n/overdue-loans '{}' --tamper` (also
  `--stale`, `--wrong-path`, `--bad-timestamp`). A repeated write-back returns
  `duplicate`, and replaying a delivered loan event to n8n returns `202` and
  sends no email.
- **Failure path:** with Mailpit stopped (`docker compose stop mailpit`), the
  loan shows "email failed" and the error workflow records the failure on the
  admin page.
- **RBAC:** `npm run check:rbac` passes 12 out of 12 checks.

Run the overdue workflow on demand:

```bash
docker compose exec -e N8N_RUNNERS_BROKER_PORT=5699 n8n n8n execute --id=lendloopOverdue1
```

Or open it in the n8n editor and click **Execute workflow**.

**Editing workflows.** Edit in the n8n editor, then run `npm run n8n:export`
to write them back to `n8n/workflows/`. The export strips instance-specific
fields such as project ids, timestamps and version ids. `docker compose up`
re-imports from the repo, so the repo is the source of truth.

---

## Known limitations

- **n8n workflows can read the encryption key.** `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`
  lets workflows read the HMAC secrets through `$env`, and `N8N_ENCRYPTION_KEY`
  sits in the same `n8n/.env`. So anyone who can edit a workflow could also
  read the key that encrypts n8n's stored credentials. That's acceptable on a
  local machine where you're the only editor. In production, pass the key
  with `N8N_ENCRYPTION_KEY_FILE` (a Docker or Kubernetes secret file) or a
  secrets manager, keep the HMAC secrets in n8n credentials, set
  `N8N_BLOCK_ENV_ACCESS_IN_NODE=true`, and limit who can edit workflows.
- **Reminders are at-least-once.** If a reminder email goes out but the
  write-back to Convex fails, the next run sends it again. Loan-event emails
  are protected by n8n's dedupe step. Reminders rely on Convex's "reminded
  today" record, which is only written by that write-back.
- **Dates are UTC.** Loan dates are plain calendar dates. Request, approve,
  return and cancel rules accept any date that is "today" somewhere in the
  world, so local time works. But "overdue" and the reminder schedule use
  UTC, so for users far from UTC a loan can show overdue, or get its
  reminder, up to a day off from their local date.
- **No rate limiting yet.** Nothing limits how often a signed-in user can
  call mutations, or how often anyone can hit `/n8n/*` or the n8n webhook.
  Forged requests are rejected before any work happens, but a flood still
  costs compute. Production would use `@convex-dev/rate-limiter` for
  per-user limits and rate limits at the proxy.
- **Replays inside the 5-minute window.** Someone who can capture a signed
  request can re-send it to the same endpoint for up to 5 minutes. Writes are
  idempotent, so that changes nothing, but a replayed `/n8n/overdue-loans`
  call returns the same list. HTTPS stops the capture. A nonce store would
  stop the replay too.

---

## Production notes

What changes for production:

- **Convex:** `npx convex deploy` to a cloud deployment. Set env vars there.
  Leave `LENDLOOP_ALLOW_SEED` unset.
- **Clerk:** use a production instance with its own keys and issuer, and the
  same session-token claims.
- **n8n:**
  - Host it behind HTTPS with a real domain, and point
    `N8N_LOAN_EVENTS_WEBHOOK_URL` at it.
  - Use Postgres instead of SQLite. Use queue mode (Redis plus workers) if
    volume grows.
  - Set `EXECUTIONS_DATA_SAVE_ON_SUCCESS=none` so successful runs don't keep
    personal data at all.
  - Load secrets from a secrets manager rather than an env file.
  - Restrict the editor to a VPN or SSO.
- **Email:** use a real provider (Postmark, SES) with SPF and DKIM, and handle
  bounces. Swap the Mailpit credential for that provider's.
- **Edge protection:** rate-limit `/webhook/*` and `/n8n/*` at the proxy. The
  HMAC check rejects forgeries, but rate limiting also caps how much compute
  junk traffic can cost.
- **Secret rotation:** accept two secrets for a short overlap window (the
  versioned `v1=` header makes this simple).
- **Timezones:** reminders run at 09:00 server time and "overdue" uses UTC
  dates. Store each user's timezone and schedule per region.
- **Scale:**
  - Tool availability is computed per tool (an N+1 read pattern, fine for a
    neighbourhood). At larger scale, store a `currentLoanId` on each tool or
    paginate.
  - The hand-written outbox and retry could become the Convex Workpool or
    Action Retrier components.
- **Privacy operations:** add account deletion (cascade or anonymise loans and
  automation events), a retention policy for the audit log, and alerting on
  `failedDeliveries` and `workflowErrors`. Convex Enterprise can also stream
  audit logs to your own S3 bucket (`log.audit`).

---

## Project layout

```
convex/
  schema.ts              tables, validators, indexes
  auth.config.ts         Clerk as the JWT issuer
  convex.config.ts       typed deployment env vars
  users.ts               store-on-sign-in, me, setRole (internal)
  tools.ts               public list, board, my listings, create/update/remove
  loans.ts               request/approve/decline/return/cancel, my requests, incoming
  admin.ts               all loans, people, trusted lender, automation health, retry, audit log
  notifications.ts       outbox → signed delivery with retries
  automation.ts          overdue query + idempotent event recording (internal)
  http.ts                HMAC-verified endpoints for n8n
  crons.ts, seed.ts
  lib/                   auth, audit, hmac, dates, validation, loan helpers
src/
  proxy.ts               Clerk route protection
  app/page.tsx           public landing page
  app/(app)/             tools, my/listings, my/requests, my/incoming, admin
  components/            UI, forms, providers
n8n/
  workflows/             exported workflow JSON (no secrets)
  credentials/           Mailpit SMTP credential (no secrets)
  import.sh              import + publish on `docker compose up`
scripts/
  setup-local.sh         generate secrets, configure Convex
  signed-request.mjs     send signed or tampered requests to Convex
  check-rbac.mjs         server-side permission checks
  n8n-export.mjs         export workflows from n8n, stripped and secret-checked
docker-compose.yml       n8n + Mailpit
```
