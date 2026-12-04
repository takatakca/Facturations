# FACTURATIONS — NOTRE PROPRE APPLICATION (décision Matt, 2026-12-04 15:32 EST)

## Décision
**Wave est abandonné.** On ne dépend plus de WaveApps : pas de `WAVE_BUSINESS_ID`, pas de clé de locataire, pas d'intégration tierce. On bâtit **notre propre application de facturation/comptabilité** avec **les mêmes fonctionnalités que Wave**, dans le dépôt existant `takatakca/Facturations` (tête 6e26f6b2, PR #174 fusionnée). Le blocage « production ne démarre pas sans WAVE_BUSINESS_ID » est MORT : la config doit démarrer sans aucune variable Wave.

Signé : Taktak (note d'avant, 2026-12-04).

## Parité fonctionnelle visée (les features de Wave)
1. **Facturation** : factures, devis/estimations convertibles, factures récurrentes, rappels automatiques de paiement, numérotation, taxes TPS/TVQ par ligne, multi-devises.
2. **Paiements en ligne** : carte et virement via **Stripe** (compte LIVE takatak.ca acct_1NFYPaJ8YqOb28v6 — jamais de nouvelle clé, jamais supprimer/renouveler une clé existante) ; suivi payé/partiel/en retard.
3. **Clients et produits/services** : fiches complètes, historique, prix, taxes par défaut.
4. **Comptabilité double entrée** : plan comptable, journal, grand livre, écritures manuelles, catégories de revenus/dépenses.
5. **Reçus et dépenses** : téléversement de reçus, catégorisation, dépenses rattachées aux comptes.
6. **Rapports** : bilan, état des résultats, flux de trésorerie, rapport de taxes de vente (TPS/TVQ — comptes Quadro : siège RT0001/TQ0002, Somerled RT0002/TQ0003, paires par marque RT0003/TQ0004 → RT0036/TQ0037 ; TQ0001 fermé, jamais), ventes par client/produit, comptes à recevoir (vieillissement).
7. **Banque** : import de relevés (CSV/OFX), rapprochement bancaire. (Connexions bancaires automatiques type Plaid = phase ultérieure, décision séparée.)
8. **Tableau de bord** : revenus, dépenses, soldes à recevoir, flux de trésorerie.
9. **Multi-entreprises** : Groupe TAKATAK + Quadro Holdings + marques, chacune ses livres, accès par rôle.
10. **Paie** : HORS phase 1 — module séparé à cadrer plus tard (retenues QC/CA, T4/RL-1) ; ne pas le promettre tant qu'il n'est pas spécifié.

## Phases
- **Phase 1** : démarrage sans Wave (retirer l'exigence WAVE_BUSINESS_ID), migrations BD (0/46 en attente), factures + clients + produits + taxes TPS/TVQ, paiements Stripe, rapports de base (résultats, taxes, à recevoir), HTTPS.
- **Phase 2** : comptabilité double entrée complète, reçus/dépenses, import bancaire + rapprochement, récurrences et rappels automatiques.
- **Phase 3** : multi-entreprises avancé, paie (si Matt le décide), connexions bancaires automatiques.

## Règles qui s'appliquent
- Identité = **TAK Auth** (inscription via TAKATAK, réplication vers le produit) — aucun compte séparé.
- Courriel = **SMTP seulement** (Resend refusé). LIVE seulement, clés live.
- Données fiscales et bancaires : le dossier local Company Quadro Holdings est le maître ; aucun dépôt Drive/GitHub de documents fisc/bancaires sans l'ordre mot pour mot de Matt pour cet item.
- Chaque étape : notes avant–pendant–après signées, commit + push, preuve en direct (l'app démarre, une facture test se crée et se paie en mode test Stripe avant tout usage réel).

## Exécution
- Session responsable : **TAKATAK BILLING** (session_01KBGh1vsddA4NHJGgPiBSkU) — nouveau mandat : appliquer cette spec, en commençant par la Phase 1 (démarrage sans Wave + migrations).
- `docs/FINALISATION.md` du dépôt doit être mis à jour par la session : les items 10–12 (variables Wave/propriétaire) sont remplacés par cette décision.
- Suivi : Taktak vérifie la tête du dépôt et l'app en direct à chaque passe de suivi.
