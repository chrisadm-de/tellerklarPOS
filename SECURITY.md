# Security policy

<!-- qms: id=QMS-01 version=1.2 stand=2026-12-26 autor=CChristinidis freigabe=CChristinidis naechste-pruefung=2027-12-15 -->

## Reporting a vulnerability
Please do **not** open a public issue. Email **security@chriscybercheck.de** with
a description, affected version, and steps to reproduce, or use GitHub's private
vulnerability reporting on this repository. Do not include real customer data.

We handle reports on the following clock, counted from the moment your message
arrives:

| Step | Deadline |
|---|---|
| Acknowledgement that we have received it | 2 business days |
| Triage — we confirm the issue and tell you the severity | 5 business days |
| Fix for a **critical** finding (remotely exploitable without authentication, or it costs money or data) | 7 days |
| Fix for a **high** finding (privilege escalation inside one restaurant, or requires a valid login) | 30 days |
| Fix for a **medium** or **low** finding | 90 days, or the next scheduled release if that comes first |

We ship the fix in a release and publish a short advisory. We ask you to hold
public disclosure for **90 days** after your report. If a fix will take longer,
we say so before that date and agree a new one with you. If the 90 days pass with
neither a fix nor an agreed extension, you are free to publish — we would rather
have an informed disclosure than a silent embargo. We credit you in the advisory
unless you prefer otherwise.

If a vulnerability is being exploited in the wild, it is also a reportable
incident under the EU Cyber Resilience Act (Art. 14): we notify the competent
CSIRT and ENISA within 24 hours of becoming aware, follow up within 72 hours and
close within 14 days. Please say in your report if you have evidence of active
exploitation — it changes the clock, not our willingness to fix.

## Supported versions
Security fixes go to the latest release. Self-hosters should stay on it
(Settings shows the version; the in-app Update button upgrades in place).

## Scope
Authentication and sessions, role-based access, tenant isolation between
restaurants, payments and bill adjustments, the Integration API and webhooks,
and the Docker/CasaOS/Windows packaging. Out of scope: denial of service by
volume, social engineering, and issues requiring an already-compromised server.

## Hardening defaults
- First-run setup needs a server-side setup token, and sign-up is closed once a restaurant exists (see
  [docs/FIRST-RUN-SETUP.md](docs/FIRST-RUN-SETUP.md)); the app sends `noindex` on every response.
- Sign-up is closed once a restaurant exists. `ALLOW_PUBLIC_SIGNUP=true` puts several restaurants on one server. Backup,
  update and sync settings act on the whole server, so with more than one restaurant only the restaurant that set the
  server up may use them; every other restaurant is refused. Even so, treat a shared server as a hosted service you
  operate: the database is shared, and one operator can read all of it.
- The API sends helmet headers (CSP, HSTS, nosniff), restricts CORS to
  `CORS_ORIGIN`, and rate-limits (300 req/min, 5/min on login and sign-up).
- The web server adds nosniff, frame, referrer, permissions and HSTS headers.
  Web pages also send a nonce-based **report-only** Content Security Policy;
  it observes violations and does not yet block them. Nonces match dynamically
  rendered HTML and the theme initializer. A bounded same-origin receiver logs
  only sanitized violation categories. See [the CSP rollout guide](docs/WEB-CSP.md)
  for the cache tradeoff, compatibility exceptions, checks and enforcement gate.
- Audit log: append-only. There is no edit or delete route, and a database trigger refuses `UPDATE` and `DELETE` on `audit_logs` (the only allowed change is clearing the actor when a staff account is removed). Exporting it needs `audit_log.view` and `data.export`, and each export is itself logged.
- Dependencies: `pnpm audit --prod` reports no known vulnerabilities and CI fails on a moderate or higher advisory.

## Operator checklist (things the software cannot decide for you)

- Set `TRUST_PROXY` to the number of reverse proxies in front of the backend. Without it every guest behind a proxy
  looks like one address, so the per-source limits (table-code guessing, login, ordering) are shared by everyone,
  **and the session cookie is issued without `Secure` even when the visitor is on `https://`** — the backend only
  sees `http` from the web container, so it cannot tell. With `TRUST_PROXY` set, Express reads
  `X-Forwarded-Proto` and the cookie is marked `Secure` per request; the plain-HTTP LAN default is unaffected.
  `COOKIE_SECURE=true` forces it on, `COOKIE_SECURE=false` forces it off.
- Passwords are braked per login identifier (10 failures / 15 min), not only per source address — an attacker
  spread over many addresses is never slowed by the per-IP throttle alone. PIN and two-factor codes have their own
  per-account counters. The counters are in memory: a restart forgives one window, and a second backend replica
  would keep its own. Keep the backend on one process (the default).
- Change `UPDATER_TOKEN` and `POSTGRES_PASSWORD` from the defaults in the compose files before exposing anything.
  The updater runs as root with the Docker socket; it refuses to install an older release unless you set
  `UPDATER_ALLOW_DOWNGRADE=true`.
- Backups are not encrypted: they hold password hashes and the storage secret. Keep the bucket private, and set
  `VERIFACTU_KEY` (otherwise stored VERI*FACTU certificates are keyed from `JWT_SECRET`, so rotating it breaks them).
- Network printer addresses are connections the server makes from inside your network: only users who can edit
  settings can set them, and the printer test result shows whether the address answered.

## Past audits
See [`SECURITY-AUDIT-REPORT.md`](./SECURITY-AUDIT-REPORT.md) (August 2026), [`docs/AUDIT-2026-11.md`](./docs/AUDIT-2026-11.md) and
[`docs/SECURITY-AUDIT-SKILL-RUN-1.md`](./docs/SECURITY-AUDIT-SKILL-RUN-1.md) (November 2026) for findings and fixes.
