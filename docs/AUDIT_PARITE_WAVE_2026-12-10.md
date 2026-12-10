# Audit de parité Wave — 10 décembre 2026

Référence : `docs/SPEC-PARITE-WAVE.md` (10 fonctions visées). Wave est un concurrent de référence, jamais une dépendance. Cet audit compare la **cible** au **code réellement présent sur `main` + branche `claude/wave-parity-scheduler-quote-delivery-20261210`**, lu dans `src/`, `db/` et `tests/`. Il ne prouve rien sur la production : aucune migration n'est démontrée appliquée sur la base dédiée, aucun SHA servi n'est vérifié (LIVE = NO-GO).

Légende : **Fait** = code + tests CI; **Partiel** = socle présent, écart nommé; **Absent** = rien dans le code; **Bloqué** = attend Matt/opérateur/juridique.

| # | Fonction Wave | État | Preuve dans le dépôt | Écart restant |
|---|---|---|---|---|
| 1a | Factures, numérotation, TPS/TVQ par ligne | Partiel | `src/draft-preview.js` (TPS 5 % / TVQ 9,975 %, arrondi half-up, cents entiers), `src/native-invoice-issuance.js`, `src/official-invoice-pdf.js`, migrations 001–051 | Émission réelle non démontrée en staging; relecture fiscale non faite |
| 1b | Multi-devises | Absent (volontaire) | `draft-preview.js` : `UNSUPPORTED_CURRENCY` si ≠ CAD | Décision produit nécessaire avant tout |
| 1c | Devis convertibles | Partiel | 058 (devis append-only), 059 (conversion → BROUILLON), 060 (livraison PRÉPARÉE, jamais envoyée), `/internal/quotes`, preuve navigateur `scripts/browser-smoke-quotes.js` | Envoi au client, page d'acceptation client et passage ACCEPTED→CONVERTED non construits (voir §Devis) |
| 1d | Factures récurrentes | Partiel | 057, `src/recurring-invoice-store.js`, `/internal/recurring`, `src/recurring-scheduler.js` (planificateur de BROUILLONS, désactivé par défaut) | Le planificateur n'est pas activé en production; aucune notification OWNER des brouillons créés |
| 1e | Rappels automatiques de paiement | Bloqué | `src/payment-reminders.js` (règles pures), textes FR/EN/ES `docs/RAPPELS_TEXTES_POUR_VALIDATION_2026-12-10.md` | 3 décisions de Matt (NO_EVIDENCE, langue client, validation des textes); aucune table, aucun envoi |
| 2 | Paiements en ligne Stripe | Partiel | `src/stripe-payment-webhook*.js`, `payment-evidence-store.js`, `payment-summary-store.js` (preuves de paiement vérifiées par webhook) | **Aucune création de session Checkout** : un client ne peut pas payer depuis Facturations. Remboursements : lecture de preuves seulement. Rien d'exécuté en live |
| 3 | Clients et produits/services | Fait (usage interne); relevés de compte client lecture seule ajoutés le 12 déc. | `customer-directory.js`, `browser-customer-directory.js`, `product-catalog-store.js` (047) | Historique client consolidé et taxes par défaut par fiche : non vérifiés |
| 4 | Comptabilité double entrée | Partiel | 056 `general-ledger-store.js`, `/internal/ledger` : plan comptable, écritures **de dépenses approuvées**, balance, résultats, bilan | Pas d'écritures de revenus/factures/paiements, pas d'écriture manuelle libre, pas de clôture, pas d'écritures d'ouverture |
| 5 | Reçus et dépenses | Partiel | 053, `receipt-vault.js`, `receipt-ocr.js`, `browser-receipt-intake.js`, `browser-expense-review.js` | Coffre privé et clé : état opérateur non prouvé; OCR non validé sur des reçus réels |
| 6 | Rapports | Partiel | Balance de vérification, état des résultats, bilan (`general-ledger-store.js`); **ajoutés le 11 déc.** (lecture seule, `/internal/reports`, `src/sales-reports.js`, `src/reports-store.js`) : TPS/TVQ facturées vs payées sur dépenses approuvées, comptes à recevoir (vieillissement), flux de trésorerie mensuel, ventes par client | **12 déc.** : ventes par produit/service (regroupées par description de ligne, pas d'identifiant de catalogue) et **propositions d'écritures de revenus** (aperçu équilibré par facture, rôles RECEIVABLE/REVENUE/TPS_PAYABLE/TVQ_PAYABLE, jamais comptabilisées). Écritures de revenus réelles absentes : association aux comptes et règle de comptabilisation à faire approuver (propriétaire + comptable), puis migration; rapports indicatifs (aucune validation fiscale; remboursements non déduits des taxes; admissibilité aux crédits non évaluée); flux de trésorerie = deux vues séparées (paiements clients enregistrés / fichiers bancaires CSV importés), pas un flux comptable |
| 7 | Banque | Partiel | 054/055 import CSV + rapprochement approuvé (`bank-csv-import.js`, `browser-bank-import.js`) | Import OFX collé (CAD) ajouté le 12 déc. (`src/bank-ofx-import.js`); connexions bancaires automatiques = phase ultérieure décidée à part |
| 8 | Tableau de bord | Partiel; vue d’ensemble OWNER lecture seule ajoutée le 12 déc. (`/internal/overview`, preuve navigateur locale) | `dashboard-store.js`, `dashboard-view.js`, `dashboard-api.md` | `dashboard-store.js` ne lit que `invoice_drafts` et `invoice_customers` (aucune lecture du grand livre ni des paiements) : pas de revenus, dépenses, soldes à recevoir ni flux de trésorerie |
| 9 | Multi-entreprises | Partiel | `FACTURATIONS_BUSINESS_ID` = locataire; `business_id` partout, tests de refus inter-locataires | Une instance = une entreprise; pas de sélecteur d'entreprise ni de rôles par entreprise |
| 10 | Paie | Hors périmètre | — | Non promis; à cadrer par Matt |

## Écarts classés (hors décisions de Matt)
Priorité à la plus utile pour atteindre la parité de base, sans achat, envoi ni émission :
1. ~~Rapport TPS/TVQ et comptes à recevoir (vieillissement)~~ — **fait le 11 décembre** (lecture seule, indicatif; validation fiscale humaine toujours requise avant toute déclaration).
2. **Écritures de revenus** — aperçu fait le 12 décembre (non comptabilisé); le posting réel demande une décision comptable (date de comptabilisation, comptes par défaut) et une migration : à faire valider.
3. ~~Flux de trésorerie~~ — version à deux vues faite le 11 décembre; un flux comptable dépend de 2 et du rapprochement bancaire.
4. **Création de session Stripe Checkout** — action financière externe : exige le « oui » de Matt par item, jamais préparée sans lui.
5. **Livraison/acceptation de devis** — l'envoi exige un « oui » par devis; l'acceptation exige le portail client publié (`docs/client-portal-publication-gate.md`).
6. **OFX, multi-devises, sélecteur d'entreprise** — après ce qui précède.

## Ce que cet audit ne dit pas
- Pas de test d'une instance réelle, pas de comparaison avec une version courante de Wave (les articles Wave cités dans `RECEIPT_EVIDENCE_AND_WAVE_COMPARISON_2026-12-06.md` datent du 6 décembre).
- Les cases « Fait » signifient code + tests automatisés, pas « prêt pour la production ».
