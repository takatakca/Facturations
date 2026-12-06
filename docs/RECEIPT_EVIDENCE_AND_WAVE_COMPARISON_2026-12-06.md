# Facturations — contrôle local des justificatifs et comparaison Wave (2026-12-06)

## Directive et sources
- Décision propriétaire : Facturations est **autonome** ; Wave est un **concurrent de référence**, jamais une dépendance. Voir `docs/SPEC-PARITE-WAVE.md` et `AGENTS.md`.
- Source officielle concurrent (consultée le 6 décembre 2026) : https://support.waveapps.com/hc/en-us/articles/360059848112-Scan-and-upload-your-receipts
- Source officielle abonnements : https://support.waveapps.com/hc/en-us/articles/55235009462164-What-is-the-receipts-scan-feature
- Source officielle rapprochement : https://support.waveapps.com/hc/en-us/articles/208621646-Overview-of-the-Transactions-page

## Un concurrent direct : Wave
Wave permet de numériser/téléverser les reçus (application mobile, navigateur ou transfert électronique), de créer automatiquement une dépense liée, de modifier la catégorie/date/montant, de marquer la transaction revue et de fusionner certaines transactions reçus/banque. La numérisation automatique des reçus fait partie de ses offres Receipts ou Pro et n'est pas une fonctionnalité gratuite universelle.

### Écart réellement vérifié dans Facturations
Au SHA `bdaa5f83eaf0dc306ce421b6ec13890ffcdfa416`, Facturations dispose de clients, brouillons et catalogue propriétaire mais **pas d'ingestion de reçus reliée au portail**, de génération automatique d'écritures de dépenses, de rapprochement bancaire ou d'OCR avéré. Un document Google Drive ou une pièce jointe Gmail ne vaut pas une écriture dans la base Facturations.

## Fonction apportée par cette branche, sans achat ni réseau
`src/receipt-evidence-preflight.js` introduit un **pré-contrôle local de preuves de reçus** :
- types autorisés PDF, JPEG/JPG et PNG ; limite stricte de 15 Mio ; correspondance extension ↔ MIME ↔ signature binaire ;
- SHA-256 de tous les octets, empreinte de doublon de version 1 liée à `businessId` ; une image identique entre deux entreprises n'entraîne **aucune fusion interentreprises** ;
- résultat figé `REVIEW_REQUIRED` ; **aucune écriture comptable, aucun paiement, aucun message client** ;
- nom de fichier et entreprise exclus du résultat (ne pas logger le contenu ni les métadonnées personnelles) ;
- tests positifs et négatifs sous `tests/receipt-evidence-preflight.test.js`.

**Limites franches :** la signature binaire seule ne rend pas un PDF sûr à afficher ; aucun antivirus, OCR, détection des photos floues, stockage objet privé, chiffrement, autorisation de session, registre bancaire, déduplication persistante ou API HTTP n'est livré par cette branche. Ce module est une brique réellement exécutable et testable, **non branchée à une route LIVE**.

## Pour dépasser Wave sans confondre statut et promesse
1. Dans une évolution autorisée : réception privée après authentification OWNER et autorisation `business_id`, storage chiffré hors dépôt, quotas, analyse antivirus/encodage et journal append-only.
2. Revue humaine obligatoire : date, fournisseur, taxes TPS/TVQ et devise **en unités mineures explicites**, sans comptabiliser deux fois facture et reçu. Aucun automatisme fiscal supposé.
3. Confronter la transaction bancaire sur la même entreprise, devise et période ; placer les cas ambigus dans une file de rapprochement, jamais fusionner sur le montant seul.
4. Une fois homologué : OCR optionnel avec contrôle de confiance et vie privée, et rapports de pièces manquantes/doublons, plutôt qu'un abonnement payant immédiat.
5. Vérifier une base PostgreSQL **dédiée Facturations** et les gates GitHub/SSL/MFA avant toute route production. Réconcilier la migration 047 (issue #182) et les preuves LIVE (issue #184).

## Vérifications attendues
- `node --check src/receipt-evidence-preflight.js`
- `node --test tests/receipt-evidence-preflight.test.js`
- `npm run check`, `npm test`, CI du commit exact.
- Aucun achat, aucune communication externe, aucune migration ni déploiement induit par cette PR.

Signé **Taktak** — vérification documentaire et développement du 6 décembre 2026.
