# Staff TOTP storage and verification

This component is **not** a public login, MFA enrollment webpage, or production-ready account system. It does not issue sessions, emails or invoices. It belongs exclusively to the separate GROUPE TAKATAK Facturations database.

## Setup and trusted enrollment

1. Migration `db/007_staff_totp.sql` is part of the locked migration sequence. Verify the full registry on the dedicated Facturations database using the [production guide](PRODUCTION_STARTUP_NO_WAVE.md). Never replay a historical migration on its own.
2. The TOTP store requires a dedicated 32-byte key held in private server configuration. Use the existing key for an established environment. Only initial setup of a new environment requires a new key. Keep it separate from keys used for other services. Pass its hexadecimal value into `createStaffTotpStore({pool,businessId,encryptionKeyHex})` on the server only.
3. After separately verifying a staff member's identity and intended mailbox, a trusted administrator may call `provisionTrusted(staffId)`; the function returns a Base32 secret **once**. Convey it in a securely authenticated enrollment ceremony directly to the intended employee. Do not mail or log the secret in plaintext. The provisioned record is **inactive**.
4. Have the employee enter a current six-digit authenticator code in that trusted ceremony, then call `confirmTrusted(staffId,code)`. The code activates the credential and is consumed; enrollment is never equivalent to merely showing a QR code.
5. The browser login uses `authenticateWithTotp` to consume a single TOTP step and issue the session in one transaction. A separate verification call would consume that step before the login transaction.

Only SHA-1 HMAC over a 30-second time step is used for RFC-compatible six-digit TOTP, with a one-step tolerance either way. The 20-byte TOTP seed is encrypted using AES-256-GCM with a random nonce and associated data binding it to the business and employee; the encryption key stays outside the database. No seed or live OTP belongs in repository fixtures.

## Application integration and operating requirements

The [browser sign-in flow](browser-staff-login.md) uses this component through the [MFA session transaction](staff-mfa-login.md). Account attempt limiting, sign-in and sign-out are wired in the application. Enrollment, the trusted proxy, per-IP limits and backup restoration still require verification on the authorized host.

The [OWNER recovery procedure](mfa-recovery-ceremony.md) requires independent identity checks and operator authorization. Losing the encryption key makes existing TOTP secrets unrecoverable. Do not replace or rotate a deployed key as part of a login check.
