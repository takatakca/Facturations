# Staff MFA and session issuance

The [browser login handler](browser-staff-login.md) calls `authenticateWithTotp({ email, password, code })` on the tenant’s staff store. In `app.js`, `createStaffTotpStore` receives the dedicated PostgreSQL pool, business ID and server-side encryption key. When a TOTP store is configured, the password-only `authenticate` method rejects access with `MFA_REQUIRED`.

## What a successful login proves

The staff store verifies the enabled, email-verified account and its scrypt password in the intended business. It consumes an active, single-use TOTP and inserts a 12-hour session in one PostgreSQL transaction. The two operations share a connection. A missing, incorrect, previously consumed or other-account code cannot issue a session. Concurrent requests using the same code can create at most one session.

The login route issues the session cookie only after the authentication transaction and login limiter cleanup succeed. If cleanup fails, it attempts to revoke the new session, withholds the cookie and returns HTTP 503.

## Limits of the evidence

Migration 003 records creation, expiry and revocation of a session. Migration 007 keeps the last consumed TOTP step on the account to prevent replay. These records do not establish a fresh MFA challenge for a particular subsequent operation. The [OWNER recovery procedure](mfa-recovery-ceremony.md) is separate, restricted to operators and outside the HTTP login flow.

Local coverage includes `tests/staff-mfa-login.integration.test.js`, `tests/staff-mfa-single-connection.integration.test.js` and `tests/browser-staff-login.test.js`. These use synthetic inputs. Production enrollment, recovery and the authenticated journey still require separately authorized evidence.
