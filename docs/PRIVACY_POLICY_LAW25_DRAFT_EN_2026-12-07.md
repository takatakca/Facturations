# Privacy policy — Facturations (Quebec Law 25) — ENGLISH DRAFT

**Status: technical draft, NOT published, NOT legally reviewed.** English counterpart of `POLITIQUE_CONFIDENTIALITE_LOI25_BROUILLON_2026-12-07.md` (the French text is the reference; align both before any publication). Items marked **[TO CONFIRM]** need a decision from the owner or legal counsel. This document authorises no publication, customer portal exposure or email. It contains no real personal information.

## 1. Person in charge of personal information protection
- Designated person: **Pierre Lévesque** (as stated by the owner on 2026-12-07). **[TO CONFIRM]** title, written designation and public contact address (a dedicated mailbox to be created; not invented here).
- Contact details must appear on the company website and in the published policy.

## 2. Information collected (as implemented)
| Category | Data | Purpose |
|---|---|---|
| Staff accounts | email, password (hashed), TOTP secret (encrypted), sign-in records | authentication and security |
| Customer directory | name, email and contact details entered by staff | preparing and issuing invoices |
| Invoices and drafts | lines, amounts, taxes (GST 5% / QST 9.975%), recipient, immutable snapshots, archived PDFs | billing and accounting records |
| Payments | signed proofs from the payment provider (no card number is stored by the application) | reconciliation |
| Audit and security logs | actions, timestamps, session identifier | traceability and abuse detection |
| Cookies | staff session (`Secure; HttpOnly; SameSite=Strict`, 12 h); language preference (`__Host-facturations-lang`, 1 year, set only after an explicit language choice); privacy choice (`__Host-facturations-privacy`, up to 180 days, deny by default; it is not consent to emails or to the portal) | operating the service; no advertising or tracking |

No advertising tracker exists in the code. **[TO CONFIRM]** that no third-party analytics or external fonts are added before publication.

## 3. Consent
- Staff: access by invitation; information needed for access. **[TO CONFIRM]** legal basis with counsel.
- Customers: information needed to bill an existing transaction. No marketing use, reminder or external communication without separate consent and the owner's explicit approval.
- Any new use (customer portal, emails) requires clear, free, informed and specific consent, requested separately for each purpose, before activation. **[TO CONFIRM]** the portal consent wording.

### Draft consent wording (customer portal / email delivery) — not in force
> I agree that GROUPE TAKATAK may send me my invoices and payment status by email to the address I provided, and give me access to my own invoices in a secure portal. I can withdraw this consent at any time by writing to the person in charge of personal information (contact: **[TO CONFIRM]**). Withdrawing does not affect invoices already issued, which the company must keep for accounting and tax purposes.

## 4. Disclosure and hosting
- Hosting: dedicated Facturations server and PostgreSQL database. **[TO CONFIRM]** physical location (outside Quebec requires a privacy impact assessment).
- Service providers: hosting provider, payment provider (if enabled), email/SMTP relay (if enabled; the relay choice is pending the owner's decision). **[TO CONFIRM]** final list and written agreements.
- No sale or transfer of personal information.

## 5. Retention and destruction
- Invoices, archived PDFs and logs are kept as accounting and tax records. **[TO CONFIRM]** exact periods with an accountant. The product's append-only records are not deletable through the application.
- Encrypted backups with a demonstrated restore are a project requirement, **not yet proven in production**.
- Destruction or anonymisation at expiry: **[TO CONFIRM]** procedure.

## 6. Individual rights
Access, rectification, withdrawal of consent, cessation of dissemination or de-indexing, portability, and information about decisions based exclusively on automated processing. Requests go in writing to the person in charge (§1); reply within **30 days**, with reasons for any refusal. **[TO CONFIRM]** the submission channel and requester identity verification.
- No billing decision is made without human review; drafts produced by an assistant are reviewed and approved by the owner.

## 7. Confidentiality incidents
An incident register is kept by the person in charge. Where there is a risk of serious injury, the Commission d'accès à l'information and the individuals concerned are notified promptly. **[TO CONFIRM]** written procedure, notice template, internal deadlines.

## 8. Security (actual code measures)
MFA for staff (TOTP), revocable sessions, least-privilege database role, immutable financial records, per-business isolation, verified HTTPS, secrets kept out of the repository. These are not evidence that production is operational: see `docs/AUDIT-FINALISATION-2026-12-06.md` §6.

## 9. Before publication — owner checklist
1. Legal review of FR and EN texts by Quebec counsel.
2. Resolve all **[TO CONFIRM]** items (contact, hosting, retention, providers, consent).
3. Decide the public page (FR reference first); no agent publishes anything.
4. Privacy impact assessment if hosting or a provider is outside Quebec.
