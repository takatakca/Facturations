# Facturations

## Références Git

- Dépôt : [takatakca/Facturations](https://github.com/takatakca/Facturations).
- `main` : `f5d6f0302686dcbcd67dbb57a150359bf9735703`.
- PR #315 : [tests de calcul](https://github.com/takatakca/Facturations/pull/315), OPEN/DRAFT, HEAD `bf3d755b2239e4e3e5cb83af3c76c187b362c480`, 4/4 workflows PR + 4/4 push SUCCESS.
- PR #313 : [guide TLS/Coolify](https://github.com/takatakca/Facturations/pull/313), OPEN/DRAFT.
- PR #314 : [diagnostic sonde publique](https://github.com/takatakca/Facturations/pull/314), OPEN/DRAFT; le job LIVE est SKIPPED sur pull_request.
- PR #316 : [audit documentaire Facturations / Interac](https://github.com/takatakca/Facturations/pull/316), OPEN/DRAFT.
- [Audit détaillé Interac / LIVE](INTERAC_LIVE_AUDIT_2026-12-14.md), [revue concurrentielle](COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md), [checklist](FINALISATION.md), [runbook production](PRODUCTION_STARTUP_NO_WAVE.md).

## État opérationnel

**NOT FINALIZED / NOT LIVE-CERTIFIED — NO-GO.** Les quatre workflows push de main (49017202664, 49017202705, 49017202665, 49017202697) sont SUCCESS, mais la CI n'est pas une preuve de production.

La dernière sonde planifiée, [run 49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800), job 151379199132, a échoué avec `PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=HTTP_503`. La route et la cause ne sont pas identifiées. Les lectures publiques de la racine, `/health` et `/ready` sont inaccessibles via le lecteur Web; aucun HTTP/TLS/SHA servi n'est attesté. Coolify, PostgreSQL réel, migrations 001–060, privilèges runtime, sauvegarde/restauration, OWNER/MFA et parcours E2E restent non certifiés. Ne pas redéployer sur le seul 503.

Le chemin de preuve fournisseur vérifié dans main est Stripe signé. Aucun adaptateur Interac vérifié ni contrat bancaire autorisé n'est attesté. L'import CSV/OFX ne rapproche que les débits contre des dépenses approuvées; les crédits entrants ne sont pas des paiements de facture dans le flux actuel. Business Request Money et l'API Instant Payments BMO nécessitent un onboarding bancaire; pour l'API BMO Interac, `ACCC` est le statut terminal documenté, pas `ACTC` ou `ACSP`.

Prochaines actions : inspection READ-ONLY de la ressource Coolify et de la base dédiée par l'opérateur; confirmation du rail et onboarding par le propriétaire; puis adaptateur et tests PostgreSQL synthétiques sur documentation bancaire officielle. Aucun merge, déploiement, paiement ou courriel n'est autorisé par cette passe.
