# Facturations — inventaire des relations tenant et préparation RLS

Date : 14 décembre 2026  
Base de référence : dépôt `takatakca/Facturations`, `main` `f5d6f0302686dcbcd67dbb57a150359bf9735703`  
Statut : audit statique du dépôt et préparation de tests uniquement. Aucune politique RLS, migration 061, modification de privilèges ou lecture/écriture de la base de production.

## Résultat

L'analyse des blocs `CREATE TABLE` des migrations SQL 001–060 trouve **58 tables contenant `business_id`**. Les privilèges runtime accordent SELECT sur **56 tables et les deux vues de synthèse** ci-dessous. Les deux tables de récupération MFA sont explicitement exclues des privilèges runtime.

Les 58 tables, regroupées par migration :

| Migration | Tables tenant-scoped |
| --- | --- |
| 001 | `invoice_customers`, `invoice_drafts`, `invoice_audit_events` |
| 003 | `facturations_staff_users`, `facturations_staff_sessions` |
| 004 | `facturations_staff_invitations` |
| 005 | `facturations_draft_approvals` |
| 006 | `facturations_login_attempt_limits` |
| 007 | `facturations_staff_totp` |
| 008 | `facturations_draft_workspaces`, `facturations_draft_workspace_revisions` |
| 009 | `facturations_workspace_submissions` |
| 010 | `facturations_customer_contact_events` |
| 011 | `facturations_issuance_authorizations` |
| 012 | `facturations_provider_issuance_attempts`, `facturations_provider_issuance_events` |
| 013 | `facturations_issued_invoices` |
| 014 | `facturations_issued_invoice_documents` |
| 015 | `facturations_issuer_profiles` |
| 016 | `facturations_invoice_issuer_bindings`, `facturations_qualified_invoice_documents` |
| 017 | `facturations_delivery_authorizations` |
| 018 | `facturations_delivery_attempts`, `facturations_delivery_events` |
| 019 | `facturations_delivery_receipts` |
| 020 | `facturations_email_provider_evidence` |
| 023 | `facturations_payment_evidence` |
| 025 | `facturations_client_portal_users`, `facturations_client_access_links`, `facturations_client_sessions` |
| 026 | `facturations_client_portal_publications`, `facturations_client_portal_publication_revocations` |
| 027 | `facturations_mfa_recovery_authorizations`, `facturations_mfa_recovery_events` |
| 028 | `facturations_integration_token_uses` |
| 046 | `facturations_stripe_pending_reversals` |
| 047 | `facturations_catalog_products`, `facturations_catalog_product_events` |
| 048 | `facturations_native_invoice_numbers` |
| 052 | `facturations_incidents`, `facturations_incident_events` |
| 053 | `facturations_receipt_files`, `facturations_expense_drafts`, `facturations_expense_reviews` |
| 054 | `facturations_bank_imports`, `facturations_bank_transactions`, `facturations_bank_reconciliations` |
| 056 | `facturations_ledger_accounts`, `facturations_journal_entries`, `facturations_journal_lines`, `facturations_journal_postings` |
| 057 | `facturations_recurring_templates`, `facturations_recurring_template_events`, `facturations_recurring_draft_jobs` |
| 058 | `facturations_quotes`, `facturations_quote_events` |
| 059 | `facturations_quote_conversions` |
| 060 | `facturations_quote_delivery_drafts` |

Migrations 002, 022, 029–045, 049–051 et 055 ne créent pas de nouvelle table tenant dans leur bloc `CREATE TABLE`; elles ajoutent des garde-fous, fonctions, triggers ou colonnes/contraintes.

## Vues de synthèse et risque RLS

Deux vues sont accordées en SELECT au runtime :

- `facturations_email_provider_evidence_summary` (migration 021), groupée par `business_id`, document, fournisseur et message.
- `facturations_payment_evidence_summary` (migration 024), jointure sur `e.business_id=i.business_id` et regroupement par entreprise/facture/snapshot.

Les définitions initiales ne déclarent pas `security_invoker=true`. Une vue PostgreSQL standard s'exécute avec les privilèges de son propriétaire; elle doit donc être explicitement traitée avant l'activation de RLS sur les tables sous-jacentes. La future migration doit rendre les vues invoker-safe avec une option supportée par la version PostgreSQL réellement déployée, ou remplacer le chemin par une lecture sécurisée. La version de production et les options réelles des vues restent non vérifiées.

Les stores des deux vues de synthèse sont `src/payment-summary-store.js` et `src/email-evidence-summary-store.js`. Ils filtrent explicitement `business_id` et utilisent maintenant `withTenantTransaction` : client dédié, `BEGIN`, `set_config('app.business_id', tenant, true)`, requête sur le même client, puis `COMMIT` ou `ROLLBACK`. Le contexte est transaction-local et ne doit pas survivre à la remise en pool.

### Progression du contexte transactionnel — branche de préparation

Revue statique des 37 fichiers `src/*-store.js` présents sur la branche :

- **26/37 stores** utilisent maintenant `withTenantTransaction` : `bank-import-store` (import CSV/OFX, lecture de rapprochement et rapprochement), `client-portal-publication-store`, `client-portal-read-store`, `customer-contact-store`, `dashboard-store`, `delivery-attempt-store`, `delivery-authorization-store`, `delivery-receipt-store`, `draft-approval-store`, `draft-store`, `draft-workspace-store`, `email-evidence-summary-store`, `expense-review-store`, `incident-register-store`, `integration-issuance-read-store`, `invoice-issuer-binding-store`, `issued-invoice-document-store`, `issuer-profile-store`, `payment-summary-store`, `product-catalog-store`, `qualified-invoice-document-store`, `quote-store`, `receipt-file-store`, `recent-workspace-store`, `staff-invitation-store`, `workspace-submission-store`.
- Cinq autres chemins tenant hors de ces 37 stores utilisent aussi le helper : `customer-directory`, `approval-ledger`, `integration-replay-guard`, `browser-submitted-workspace-guard` et `login-attempt-limit`.
- **11 stores restent à adapter** : 10 contiennent encore des appels directs `pool.query()` (`client-portal-auth-store`, `email-provider-evidence-store`, `general-ledger-store`, `issuance-authorization-store`, `mfa-recovery-store`, `payment-evidence-store`, `provider-issuance-attempt-store`, `recurring-invoice-store`, `staff-auth-store`, `staff-totp-store`); `reports-store` conserve volontairement sa transaction `READ ONLY ISOLATION LEVEL REPEATABLE READ` et exige une adaptation dédiée du helper pour préserver cette propriété.
- Deux autres chemins non-store déjà repérés, `native-invoice-issuance.js` et `smtp-delivery.js`, restent à adapter/auditer; l'inventaire complet des routes, jobs, scripts, triggers et fonctions n'est pas terminé.

Cette liste est un inventaire statique de la branche, pas une preuve de couverture d'exécution. Les appels `authStore.getSession` du portail dépendent notamment du store d'authentification client, qui reste dans les modules à adapter. Aucun de ces changements n'active RLS : les requêtes conservent leurs prédicats explicites tenant/customer et les tests vérifient le contexte transaction-local uniquement là où il est réellement établi.

Cette préparation ne crée aucune politique RLS. Les lectures restent protégées par leur prédicat explicite `business_id`; le GUC est une défense en profondeur contre les oublis de filtre, pas une défense contre une injection SQL arbitraire ou un rôle runtime compromis.

## Fonctions SECURITY DEFINER

La migration 051 déclare trois fonctions de trigger `SECURITY DEFINER` :

- `facturations_validate_issued_invoice_provenance`
- `facturations_validate_issued_invoice_document_integrity`
- `facturations_validate_qualified_document_integrity`

Le SQL fixe `search_path = pg_catalog, public` et révoque l'exécution publique. Les corps consultent les lignes sources avec les clés `business_id` composites. La propriété effective des fonctions, les rôles et les privilèges en production doivent être contrôlés par l'opérateur; l'audit GitHub ne prouve pas l'état de la base.

## Tests ajoutés dans la branche de préparation

- Inventaire statique exact : 58 tables `business_id`; 56 tables + 2 vues dans le SELECT runtime; MFA recovery exclu.
- Contrat des deux vues : clés de groupe/jointure tenant-scoped et garde future `security_invoker` avant toute activation RLS.
- Tests unitaires du helper : ordre transactionnel, même client, validation du contexte, rollback et libération.
- Test PostgreSQL jetable `FACTURATIONS_TEST_DATABASE_URL`, pool `max=1`, séquence A → B → A et rollback pour prouver l'absence de fuite du GUC transaction-local.
- Tests d'intégration négatifs des deux vues : un store d'un tenant différent ne peut pas lire la ligne synthétique de l'autre tenant.

Les tests de vues valident les prédicats applicatifs sur PostgreSQL jetable; **ils ne certifient pas RLS**, qui demeure désactivée.

## Conditions avant une migration RLS additive (après 060)

1. Inventaire des requêtes de toutes les 58 tables, y compris jobs, triggers, fonctions, vues, downloads et tâches planifiées; chaque accès doit utiliser le même client transactionnel et un tenant authentifié côté serveur.
2. Vérifier les vues invoker-safe et les trois fonctions SECURITY DEFINER, leurs propriétaires, `search_path`, privilèges et appels.
3. Tester les 58 tables sous le rôle runtime : tenant A/B, contexte absent/vide/invalide, SELECT/INSERT/UPDATE/DELETE, jointures, sous-requêtes et contraintes FK.
4. Tester la réutilisation de connexion A → B → A, COMMIT, ROLLBACK, erreur avant/après contexte et pool concurrent.
5. Vérifier `rolsuper=false`, `rolbypassrls=false`, rôle runtime non-propriétaire, rôle migration distinct et TLS.
6. Faire réviser le SQL, la compatibilité PostgreSQL et la stratégie de rollback avant toute application sur la base dédiée.

Aucune migration 061 n'est créée dans cette branche. La sonde stricte publique a été revalidée à 14:32:14.661Z : TLS, `/health=200`, `/ready=200` et le SHA complet `f5d6f0302686dcbcd67dbb57a150359bf9735703` sont confirmés à cet instant. Une minute auparavant, le diagnostic route-par-route avait observé un flap temporaire `503/503` avec `HOSTING_SITE_NOT_AVAILABLE`, puis retour à `200/200`; la stabilité continue n'est donc pas certifiée. L'activation RLS reste néanmoins bloquée par l'absence de preuve opérateur du ledger réel 001–060, des rôles/privilèges effectifs, de la version PostgreSQL, du backup/restore de production et par la revue complète des chemins tenant.

## Références

- [Migrations SQL 001–060](https://github.com/takatakca/Facturations/tree/main/db)
- [Privilèges runtime](https://github.com/takatakca/Facturations/blob/main/ops/runtime-db-grants.sql)
- [Plan RLS / remboursements](https://github.com/takatakca/Facturations/blob/main/docs/INTERAC_RLS_REFUND_TEST_PLAN.md)
- [Issue P0 et preuves de production](https://github.com/takatakca/Facturations/issues/184)
