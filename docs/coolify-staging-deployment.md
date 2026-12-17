# Coolify staging deployment (Contabo VPS)

Status: **deployment kit**. It does not authorize real invoices, Wave writes, real email, payments or client-portal exposure. Those keep their own OWNER gates and the GO/NO-GO dossier (`docs/staging-go-no-go.md`).

Facturations runs as its **own Coolify application** with its **own PostgreSQL**. It never shares a database with TAKATAK.

```
Internet ──HTTPS──▶ Coolify proxy (Traefik, TLS) ──▶ Facturations container :3000
                                                        │  runtime role (least privilege)
                                                        ▼
                                              Coolify PostgreSQL (dedicated)
TAKATAK server ──HTTPS + signed 60 s token──▶ /integration/v1/*  (drafts only)
```

## 1. Database (Coolify → + New → Database → PostgreSQL 16)

- Name it `facturations-db`. Do **not** reuse a TAKATAK database.
- Initial database name: `facturations`.
- Enable SSL in the database settings, then start it.
- Copy the **internal** connection URL. This is the owner/migrator identity.

## 2. Application (Coolify → + New → Application → GitHub → `takatakca/Facturations`)

- Branch: `main`. Merge the deployment PRs first.
- Build pack: **Dockerfile** (repository root). Exposed port: `3000`.
- Domain: `https://<facturations-staging-host>`. Coolify issues the certificate.
- Health check: the image already declares one (`scripts/container-healthcheck.js`, which requires `/ready`).

### Environment variables (Coolify → application → Environment Variables)

| Name | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `FACTURATIONS_TRUST_PROXY` | `1` |
| `FACTURATIONS_PUBLIC_ORIGIN` | `https://<facturations-staging-host>` (exact, no trailing slash) |
| `FACTURATIONS_BUSINESS_ID` | the app's own permanent tenant key, a short stable text you choose once (for example `groupe-takatak`); the same value is used by TAKATAK as `FACTURATIONS_BUSINESS_ID`. No Wave variable is needed. |
| `FACTURATIONS_TOTP_ENCRYPTION_KEY` | `openssl rand -hex 32` (64 hex characters) |
| `FACTURATIONS_MIGRATION_DATABASE_URL` | **Dedicated operator/migrator role**, not the application role. Use the same isolated Facturations DB, a hostname present in its PostgreSQL TLS certificate, and `?sslmode=verify-full`. Trust the issuing CA through the operator's private TLS configuration. **Do not** copy an unverified internal URL or a runtime role into this field. |
| `FACTURATIONS_RUNTIME_DB_ROLE` | `facturations_app` |
| `FACTURATIONS_RUNTIME_DB_PASSWORD` | `openssl rand -base64 36` (at least 24 characters) |
| `FACTURATIONS_DATABASE_URL` | Same **dedicated** host/database as the migration URL, but with the least-privilege `facturations_app` identity and its own password. Verify the runtime TLS policy separately with `npm run check:runtime-db`; use a hostname and CA compatible with a verified certificate. This is **not** the operator migration credential. |
| `FACTURATIONS_INTEGRATION_ENABLED` | `1` |
| `FACTURATIONS_INTEGRATION_WRITES_ENABLED` | `1` only once TAKATAK draft creation should work, otherwise empty |
| `FACTURATIONS_INTEGRATION_ISSUER` | e.g. `takatak-v1-staging`, the same value on TAKATAK |
| `FACTURATIONS_INTEGRATION_AUDIENCE` | e.g. `facturations-staging`, the same value on TAKATAK |
| `FACTURATIONS_INTEGRATION_HMAC_SECRET` | `openssl rand -base64 48`, the same value on TAKATAK only |

Mark every secret as a secret in Coolify. Never commit or paste these values anywhere else.

**TLS preflight — fail closed.** The operator URL must use `sslmode=verify-full` for remote PostgreSQL. Its hostname must match the certificate's SAN and the CA must be trusted by **both** the Node client and `psql` (for example, use the operator's privately configured `PGSSLROOTCERT`). Enabling SSL on the database is not by itself proof of certificate verification. An internal Docker hostname absent from the certificate is **not** a reason to fall back to `no-verify`: provision a verified endpoint and stop until the operator confirms it.

The runtime URL is a **separate**, least-privilege identity. Check its TLS and grants independently. Do not change a deployed connection string, certificate, secret or proxy from this guide alone. If the verified target is unavailable or the inventory differs, leave deployment and migrations on hold; investigate `UNSAFE_MIGRATION_TARGET` or `RUNTIME_TABLE_INVENTORY_CHANGED` via the read-only checks in [PRODUCTION_STARTUP_NO_WAVE.md](PRODUCTION_STARTUP_NO_WAVE.md). No credentials, hostnames or CA material belong in GitHub issues/Drive.

## 3. First deployment: one-time console steps

> **Operator-only procedure, not an automated recovery:** `ops:verify-migrations` is a read-only gate. `ops:prepare-db` may change schema and grants; `ops:bootstrap-owner` creates credentials and needs the OWNER physically present. Nothing in this page authorizes those actions, a reset, a redeployment or a customer-facing financial operation.

Coolify → application → **Terminal**:

```bash
npm run ops:prepare-db -- --confirm=APPLY_FACTURATIONS_MIGRATIONS
npm run check:runtime-db
npm run ops:bootstrap-owner -- --email=<owner email> --verified-by="owner present at console <date>" --confirm=BOOTSTRAP_FIRST_OWNER
```

What each command does:

- **`ops:prepare-db`**
  - Verifies the migration lock.
  - Refuses any database that already contains a foreign schema (for example TAKATAK) or untracked tables.
  - Checks the immutable migration lock (001–060 as of 13 December 2026); **only an authorized operator on the verified dedicated target**, with a confirmed backup and explicit approval, may apply pending locked migrations. The number follows `db/migration-integrity-lock.json`, not this page.
  - Creates `facturations_app` and applies `ops/runtime-db-grants.sql`.
  - Do not re-run it blindly. First verify the dedicated target, ledger, expected public inventory and backup; halt on any mismatch. A repeated run is permitted only after the operator's own preflight and approval.
- **`check:runtime-db`** proves the app's role is least-privileged and uses an encrypted connection.
- **`ops:bootstrap-owner`**
  - Works only while the business has **no** staff account.
  - Prints a generated password and an authenticator key **once**.
  - Asks for a 6-digit code to activate two-factor authentication.
  - Lost the key before activating? Run `npm run ops:bootstrap-owner -- --email=<owner email> --rotate-pending-secret`.

Then restart the application once. Sign in at `https://<host>/internal/login?lang=fr` with email, password and authenticator code.

After the first deployment, you may remove `FACTURATIONS_MIGRATION_DATABASE_URL` and `FACTURATIONS_RUNTIME_DB_PASSWORD` from the application environment. Add them back only to run future migrations.

## If the application restarts in a loop (no Terminal, 0 migrations)

The console in step 3 opens only while the container runs. In `NODE_ENV=production` a missing required variable **can** prevent startup and lead to a proxy HTTP 503. **A 503 alone does not establish this root cause.** It can also indicate a proxy, routing, upstream or hosting incident. Never infer the state of migrations, credentials or certificates from the 503 page without service logs.

1. Coolify → application → **Logs**. The first line names the problem and lists every missing variable by name, for example `(missing: FACTURATIONS_BUSINESS_ID)`. Values are never printed.
2. Only if the application logs prove missing variables and the owner/operator has separately authorized the change, set the private variables without printing them. **Do not redeploy automatically in response to HTTP 503.** Any redeployment remains an explicitly approved operator step.
3. Once the container stays up, run step 3. `/ready` returns 200 only after `ops:prepare-db` and the restart.

`FACTURATIONS_BUSINESS_ID` is written on every row and cannot be changed later without migrating data. It is the app's own key (Wave is abandoned, `docs/DECISION-APP-MAISON-2026-12-04.md`); the legacy `WAVE_BUSINESS_ID` is read only as a fallback for a database created before the rename. Give TAKATAK the same value.

## 4. Verify

- `https://<host>/health` returns 200 and `https://<host>/ready` returns 200.
- The direct container port is not published. Only the Coolify proxy reaches it.
- `node scripts/staging-readonly-preflight.js` passes against the staging host.
- Login with a wrong code fails, and the right code opens the dashboard.

## 5. Connect TAKATAK (server environment only)

```
FACTURATIONS_INTEGRATION_ENABLED=1
FACTURATIONS_ORIGIN=https://<facturations-staging-host>
FACTURATIONS_INTEGRATION_HMAC_SECRET=<same secret>
FACTURATIONS_INTEGRATION_ISSUER=<same issuer>
FACTURATIONS_INTEGRATION_AUDIENCE=<same audience>
FACTURATIONS_BUSINESS_ID=<same value as the Facturations application>
```

TAKATAK **Admin → Billing • Facturations** then shows "Configured". Drafts it creates appear in Facturations under **Brouillons à examiner** (`/internal/review`).

## Rehearsal evidence (local, synthetic data)

The full flow was rehearsed:

1. Fresh PostgreSQL, then `ops:prepare-db` (45/45; the rerun applied 0; a TAKATAK-like database was refused).
2. `check:runtime-db` PASS.
3. Production mode behind a TLS proxy that sets `X-Forwarded-Proto`.
4. Container health check PASS; a direct un-proxied request returned 421.
5. `ops:bootstrap-owner` with TOTP activation; a second bootstrap was refused.
6. TAKATAK created a draft over HTTPS. The TAKATAK total matched the Facturations total.
7. Real Chromium form login with password and TOTP reached the dashboard, and the TAKATAK draft was listed under *Brouillons à examiner*.

The rehearsal also found the real-browser login defect fixed in the separate PR `fix/browser-form-origin-referrer-policy`.
