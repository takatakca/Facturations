# GROUPE TAKATAK — Staff identities and sessions

Staff sign-in is wired in `app.js`. When the dedicated database and browser configuration are present, `attachBrowserStaffLogin` serves the [staff login and logout routes](browser-staff-login.md). The private client portal uses separate credentials and sessions. Production configuration rejects the legacy shared administrator key.

## Identity and access

- Migration 003 scopes staff accounts and revocable sessions to a business. Migration 007 stores the encrypted TOTP record and its replay counter. These migrations belong to the locked Facturations sequence. See the [production checks](PRODUCTION_STARTUP_NO_WAVE.md) for the complete sequence and role requirements.
- `src/staff-auth-store.js` derives passwords using asynchronous scrypt and a per-user random salt. Only the SHA-256 digest of a session token is persisted. Access requires the intended business, a verified email, an enabled account and an unexpired, unrevoked session.
- Pending accounts cannot sign in. The [invitation workflow](staff-invitations.md) and first-owner provisioning require trusted identity checks. Never mark an address verified to bypass enrollment.
- Browser sign-in requires the [password and TOTP transaction](staff-mfa-login.md). Server handlers must independently check the business, role and authorized resource for each request. A staff session alone does not authorize financial operations or external delivery.

## Evidence still required

Confirm the intended business and isolated production database, role permissions, proxy configuration, account enrollment and recovery arrangements with the operator. Verify an authorized OWNER login, tenant isolation, logout and subsequent session denial on the approved host. Public login HTML alone provides no evidence of authenticated access. Keep credentials, TOTP seeds and session tokens out of tickets and logs.
