# DÉCISION — Application maison, Wave abandonné (Matt, 2026-12-04 15:32 EST)

## Décision du propriétaire
« Oublie wave on fait notre propre application avec tous les meme features » — Matt, 2026-12-04.

- **WaveApps est abandonné définitivement.** Aucune intégration Wave, aucune clé Wave.
- Le blocage « la production ne démarre pas sans `WAVE_BUSINESS_ID` » est **MORT** : les items 10–12 de `docs/FINALISATION.md` (variables Wave/propriétaire) sont **remplacés par cette décision**. La configuration doit démarrer sans aucune variable Wave.
- On bâtit **notre propre application** de facturation/comptabilité, à **parité fonctionnelle avec Wave**, dans ce dépôt. Le dashboard doit reproduire celui de Wave (étude du compte du propriétaire en cours par Taktak).

## Parité visée (features Wave)
Factures + devis convertibles, factures récurrentes, rappels de paiement automatiques, paiements en ligne (Stripe, compte LIVE takatak.ca — jamais créer/supprimer/renouveler une clé), clients, produits/services, comptabilité double entrée (plan comptable, journal, grand livre), reçus et dépenses, rapports (bilan, résultats, flux de trésorerie, taxes TPS/TVQ avec les comptes Quadro par marque, vieillissement des recevables), import bancaire + rapprochement, tableau de bord (flux de trésorerie, factures en retard, soldes), multi-entreprises, rôles/permissions. **Paie : phase séparée, non promise tant que non spécifiée.**

## Phase 1 (à exécuter par la session TAKATAK BILLING)
1. Retirer l'exigence `WAVE_BUSINESS_ID` du démarrage (config + code).
2. Rouler les migrations BD (0/46 en attente) via `npm run ops:prepare-db`.
3. Factures + clients + produits + taxes TPS/TVQ fonctionnels de bout en bout.
4. Paiements Stripe prouvés en mode test (création → paiement → statut payé).
5. Certificat HTTPS (ancien item 13) une fois l'app démarrée.
6. Mettre à jour `docs/FINALISATION.md` : items 9–13 réécrits selon cette décision.

## Règles
Identité = TAK Auth (inscription via TAKATAK). Courriel = SMTP seulement (Resend refusé). LIVE seulement. Notes avant–pendant–après signées, commit + push à chaque étape, preuve en direct avant de déclarer fait.

— Taktak, coordination (2026-12-04)
