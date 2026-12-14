# Facturations — état courant

Dernière réconciliation : 14 décembre 2026 (HNE). Dépôt : [takatakca/Facturations](https://github.com/takatakca/Facturations).

## Statut de livraison

**NOT FINALIZED / NOT LIVE-CERTIFIED — NO-GO.** `main` = `f5d6f0302686dcbcd67dbb57a150359bf9735703`. Les quatre workflows push de main sont SUCCESS (runs 49017202664, 49017202705, 49017202665, 49017202697); cela ne prouve pas le déploiement.

PR #315 (HEAD `bf3d755b2239e4e3e5cb83af3c76c187b362c480`) : 4/4 workflows PR + 4/4 push SUCCESS, tests de calcul seulement, OPEN/DRAFT. PR #313 et #314 restent OPEN/DRAFT; le job de sonde publique de #314 est SKIPPED sur PR. PR #316 est une mise à jour documentaire OPEN/DRAFT.

## Production

La dernière sonde planifiée, run [49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800), job 151379199132, a échoué HTTP_503 sans identifier la route ni la cause. Les lectures publiques de la racine, /health et /ready ne sont pas accessibles via le lecteur Web. SHA servi, TLS, Coolify, PostgreSQL 001–060 réel, privilèges, backup/restore et OWNER/MFA restent non certifiés. Ne pas redéployer sur le seul 503.

## Interac

Aucun adaptateur Interac vérifié, contrat bancaire ou accès API autorisé n'est attesté. Le chemin provider vérifié dans main est Stripe signé. L'import bancaire CSV/OFX rapproche uniquement les débits contre des dépenses approuvées; il ne reconnaît pas les crédits entrants comme paiements de facture. Business Request Money et l'API Instant Payments BMO nécessitent un onboarding bancaire; pour BMO Interac, ACCC est le statut final documenté, pas ACTC/ACSP.

## Références et suite

- [Audit détaillé Facturations / Interac du 14 décembre](INTERAC_LIVE_AUDIT_2026-12-14.md)
- [Revue concurrentielle FreshBooks / Interac / BMO / QuickBooks / Zoho](COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md)
- [Checklist de finalisation](FINALISATION.md)
- [Démarrage production sans dépendance Wave](PRODUCTION_STARTUP_NO_WAVE.md)
- Prochaines actions : inspection READ-ONLY Coolify et DB dédiée par l'opérateur; confirmation du rail et onboarding bancaire par le propriétaire; puis tests synthétiques de l'adaptateur. Aucun merge/déploiement/paiement/email n'est autorisé par cette passe.

