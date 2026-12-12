# Staff sign-in and sign-out

`app.js` registers browser routes when `config.browserOrigin` is set. [Staff accounts](staff-auth-foundation.md) use the [MFA session transaction](staff-mfa-login.md). Browser sign-in does not provision an account, deliver an invitation or authorize sending an invoice.

## Configuration

Use the dedicated Facturations PostgreSQL connection and the existing business scope through `FACTURATIONS_DATABASE_URL` and `FACTURATIONS_BUSINESS_ID`. Keep the established tenant identifier unchanged. New deployments do not need Wave credentials.

`FACTURATIONS_PUBLIC_ORIGIN` and `FACTURATIONS_TOTP_ENCRYPTION_KEY` must be configured together. The origin must match the canonical HTTPS scheme and host exactly. The private TOTP key is 32 bytes encoded as 64 hexadecimal characters. Never copy its value into a ticket, command transcript or browser. Production additionally requires a non-loopback origin, a trusted proxy and the [production startup checks](PRODUCTION_STARTUP_NO_WAVE.md).

## Request flow

1. `GET /internal/login` serves a form in French, English or Spanish. The visitor can choose a language with `lang=fr`, `lang=en` or `lang=es`. Without an explicit choice the handler considers the saved language and browser preferences.
2. `POST /internal/login` requires the configured Origin and Host. If supplied, Fetch Metadata must indicate a same-origin request. The handler validates a bounded URL-encoded form and reserves an attempt with the PostgreSQL login limiter before checking the email, password and six-digit TOTP.
3. A successful login returns HTTP 303 to the internal dashboard and sets the host-only `__Host-facturations-session` cookie with `Secure`, `HttpOnly`, `SameSite=Strict`, path `/` and a 12-hour lifetime. Rejected credentials return 401. A throttled attempt returns 429. A failed limiter cleanup returns 503 without the new session cookie.
4. `POST /internal/logout` checks the origin, revokes the presented staff session and clears the cookie on success. An error revoking the session returns 503. A redirect to the login form does not by itself establish that a particular earlier session was revoked.

## Verification on the authorized host

Confirm that the HTTPS proxy preserves the canonical Host, filters untrusted forwarding headers, restricts direct access to the application port and enforces per-IP limits. Check the dedicated database, the encrypted TOTP store, invitation and enrollment controls, the session cookie, logout and cross-business denials. A public HTTP 200 on the login form does not certify these checks.
