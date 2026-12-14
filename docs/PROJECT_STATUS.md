## REPRISE INDÉPENDANTE — 14 décembre 2026 (Facturations / Interac)

### GitHub et CI
- Dépôt : `takatakca/Facturations`. `main` reste au SHA complet `f5d6f0302686dcbcd67dbb57a150359bf9735703` (merge #301).
- Les quatre workflows push de `main` sur ce SHA sont SUCCESS : Runtime DB least privilege (49017202664), Chromium MFA/PostgreSQL (49017202705), Chromium editor smoke (49017202665), Wave connector/draft tests (49017202697). Ces tests ne prouvent pas le déploiement.
- PR #315, tests de calcul de facture : OPEN/DRAFT, HEAD `bf3d755b2239e4e3e5cb83af3c76c187b362c480`. Les quatre workflows pull_request ET les quatre workflows push du HEAD exact sont SUCCESS. Node 20 et Node 22, `npm run check`, `npm test`, intégrité du verrou et sauvegarde/restauration PostgreSQL jetable sont réussis. Aucun changement au code de production; aucune fusion.
- PR #314 (diagnostic de route de sonde) et #313 (guide TLS/Coolify) sont toujours OPEN/DRAFT. Sur #314, les tests de régression réussissent, mais le job `public-https-and-readiness` est SKIPPED sur pull_request : ce n'est pas une preuve LIVE.
- Les branches existantes #313–#315 sont conservées; aucun travail parallèle ni fusion n'a été effectué.

### Production — NO-GO
- Dernière sonde planifiée sur le SHA exact de main : run [49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800), job [151379199132](https://github.com/takatakca/Facturations/actions/runs/49207464800/job/151379199132), 2026-12-14 03:45:20Z : échec `PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=HTTP_503`.
- Le journal n'identifie ni route en échec ni cause. Ne pas déduire que le problème vient d'une variable, de PostgreSQL, du proxy ou du certificat; ne pas redéployer sur la seule base du 503.
- Les GET directs du lecteur Web vers la racine, `/health` et `/ready` ne sont pas accessibles via cet outil; aucun code HTTP, certificat TLS ni SHA servi n'a été reçu. Ce constat n'est pas un nouveau 503 et ne prouve pas une panne DNS.
- Pas d'accès opérateur Coolify/DB disponible dans cette passe. Image/digest/SHA du conteneur actif, événements/logs, cible du domaine, TLS courant, migrations réelles 001–060, privilèges runtime, sauvegarde/restauration, OWNER/MFA et parcours E2E restent NON CERTIFIÉS.
- Statut : **NOT FINALIZED / NOT LIVE-CERTIFIED**. CI verte ≠ application LIVE.

### Interac — constat code et intégration
- Le chemin de preuve fournisseur présent dans le code relu est le webhook Stripe signé (migration 046); aucun adaptateur/webhook Interac vérifié ni contrat/API bancaire autorisé n'a été trouvé dans le dépôt.
- Le store d'import bancaire accepte CSV/OFX et persiste les lignes CAD. Le rapprochement actuel est OWNER-only et n'accepte que les débits négatifs pour les dépenses approuvées; les crédits entrants ne sont pas rapprochés à des factures par ce flux. Un CSV/OFX, une notification, un courriel ou une capture d'écran ne doit jamais marquer une facture PAID.
- Interac Business Request Money permet l'intégration dans un site, une application, un QR code ou une facture, mais son activation passe par une institution financière participante et doit être demandée à la banque. Interac nomme actuellement BMO, CIBC, DC Bank, Peoples Trust et Scotiabank parmi les institutions participantes.
- Si BMO est l'institution bancaire retenue, son portail documente une API Instant Payments utilisant Interac, OAuth 2.0, un Sandbox, une demande de préproduction et une demande distincte d'accès Production. Pour cette API BMO, `ACCC` signifie crédit complété côté bénéficiaire; `ACTC` est une validation initiale et `ACSP` signifie règlement en cours — ces deux derniers ne prouvent pas l'encaissement final.
- Aucun lien bancaire, mandat, approbation de participant, accès Sandbox/Production ou secret autorisé pour Facturations n'est attesté. Aucun appel bancaire, demande de paiement, transfert ou transaction n'a été fait.
- Critères obligatoires avant un adaptateur : source serveur authentifiée/contractuelle, identifiant de transaction stable, événement final propre au fournisseur, montant CAD en centimes, correspondance entreprise + facture + montant exact, idempotence et rejeu, concurrence, paiements partiels, trop-perçus/crédits, remboursements/contre-écritures, journal append-only, revue OWNER et contrôles comptables/fiscaux. Pour BMO Interac, seul `ACCC` est l'état terminal de crédit documenté.

### Concurrence — delta du 14 décembre
- **QuickBooks Canada** : facture payable en ligne par carte, Apple Pay ou bank payment avec enregistrement/matching automatiques; ses guides décrivent aussi Interac e-Transfer comme méthode distincte à indiquer sur la facture, avec les coordonnées de réception. Ne pas confondre instructions manuelles Interac et intégration Business Request Money.
- **FreshBooks Canada** : rapprochement bancaire via connexion bancaire ou import CSV; rapproche les paiements de factures et autres écritures, mais les entrées d'argent non traitées par paiements en ligne doivent être ajoutées manuellement.
- **Zoho Books Canada** : la page officielle des passerelles de paiement consultée liste des fournisseurs comme Stripe, Authorize.Net et PayPal; aucune passerelle Interac dédiée n'y est nommée.
- **Positionnement** : le flux Interac intégré est une opportunité de différenciation, mais seulement après onboarding bancaire et preuve du statut de règlement. FreshBooks/QuickBooks conservent un avantage de maturité sur le rapprochement et l'automatisation.

### Prochaines étapes exactes
1. Opérateur : inspection READ-ONLY de la ressource Facturations dédiée dans Coolify — identité de ressource, domaine/Host/SNI, proxy, conteneur/healthcheck, image/digest/SHA, événements et logs expurgés. Aucun redémarrage ni redéploiement.
2. Opérateur : prouver la base PostgreSQL dédiée, TLS `verify-full`, registre réel 001–060, `check:runtime-db`, sauvegarde chiffrée et restauration isolée; ne pas exécuter de migration réelle sans autorisation distincte.
3. Propriétaire : confirmer l'institution financière et le rail choisi (Business Request Money ou API Instant Payments de la banque); obtenir le mandat, l'onboarding, les documents de statut, le Sandbox et les conditions d'accès Production.
4. Ingénierie : seulement après les documents bancaires, bâtir l'adaptateur et ses tests PostgreSQL synthétiques; ne jamais assimiler une demande envoyée ou un statut en traitement à un encaissement final.
5. Certifier OWNER/MFA, isolation tenant, PDF/client, sauvegarde/restauration, revue comptable/fiscale/Loi 25 et monitoring avant toute déclaration LIVE.

Aucun email, message client, achat, paiement, remboursement, facture émise, appel bancaire, migration, écriture DB réelle, changement de secret, reset, déconnexion, redémarrage, déploiement ou modification DNS n'a été effectué.


## MISE À JOUR — 10 décembre 2026, après PR #235–#238 (main b916b80)

- Fonctions OWNER ajoutées et fusionnées, **brouillons/usage interne seulement** : `/internal/recurring` (modèles récurrents, migration 057), `/internal/quotes` (devis, migration 058; conversion d'un devis approuvé en brouillon de facture, migration 059; livraison au client PRÉPARÉE en brouillon, jamais envoyée, migration 060), `/internal/incidents` (registre Loi 25, 052). Aucune ne livre, n'émet, n'envoie ni ne facture.
- 11 décembre : rapports OWNER **en lecture seule** `/internal/reports` (TPS/TVQ, comptes à recevoir/vieillissement, flux de trésorerie, ventes par client), sans migration ni droit nouveau (requêtes vérifiées sous le rôle runtime); indicatifs, preuves de test exclues, aucune validation fiscale. Voir `docs/AUDIT_PARITE_WAVE_2026-12-10.md`.
- 12 décembre : `/internal/reports` ajoute les ventes par produit/service et des propositions d'écritures de revenus (aperçu équilibré, jamais comptabilisé, aucune écriture au grand livre, aucune migration).
- Verrou des migrations : **060** (001–060). Aucune de ces migrations n'est appliquée en production : `ops:prepare-db` (60/60) reste une action opérateur sur la base dédiée.
- Preuve navigateur locale du parcours devis (`scripts/browser-smoke-quotes.js`, Chromium via Playwright, PostgreSQL jetable, données synthétiques) : création, approbation interne, conversion en brouillon, refus si expiré, refus si le contenu enregistré est altéré, requête scriptée bloquée par la CSP. Ce n'est pas une preuve de production ni de CI (Playwright n'est pas une dépendance du dépôt; le script est lancé à la main).
- Textes de rappel FR/EN/ES : proposés dans `docs/RAPPELS_TEXTES_POUR_VALIDATION_2026-12-10.md`, non branchés. Rappels de paiement NON construits : décisions de Matt requises (facture jamais payée = `NO_EVIDENCE`, langue du client, validation des textes).
- Toujours NO-GO production : Coolify, SHA servi, base dédiée 60/60, OWNER/MFA réel, sauvegarde/restauration réelle, clé du coffre, SMTP, Loi 25 et validation fiscale.

## MISE À JOUR — 9 décembre 2026, après fusion PR #229

- Main au merge : `963b8946165e0e5921bc20332bc18cdf7360e7c5`. PR #229 fusionnée. HEAD corrigé `f3f302f371bda5f0d7eeb25e2a527a7b1775f75a` a passé les cinq checks obligatoires du ruleset avec l'application GitHub Actions 15368 : test (20), test (22), runtime-db-privileges, chrome-mfa-postgres, chromium-smoke. Les cinq checks post-merge sur le SHA main `963b894` sont aussi SUCCESS.
- Cause CI corrigée : les quatre tables du grand livre de migration 056 n'étaient pas dans les matrices de `ops/runtime-db-grants.sql`. Ajout de SELECT et INSERT sur `facturations_ledger_accounts`, `facturations_journal_entries`, `facturations_journal_lines`, `facturations_journal_postings`; aucun UPDATE/DELETE accordé. Vérificateur runtime passe.
- Migrations 052 registre d'incidents, 053 reçus/dépenses, 054 import bancaire, 055 garde du rapprochement, 056 grand livre sont présentes dans main, dans cet ordre. Ne pas renuméroter ni modifier les migrations verrouillées.
- Import CSV persistant tenant-scoped, SHA-256/idempotence, CAD cents; rapprochement OWNER seulement sur dépense approuvée, montant exact et contrôle date/fournisseur; grand livre partie double append-only, validation DB de l'équilibre et de l'approbation OWNER, rapports. Le rapprochement ne poste pas le ledger automatiquement.
- Récurrence et règles de devis ont une base métier déjà fusionnée, mais stockage/exécution end-to-end et certification LIVE restent à établir. Stripe Checkout autonome NON IMPLÉMENTÉ : le dépôt reçoit des preuves webhook signées de sessions Checkout, mais ne crée pas de session (aucun `checkout.sessions.create`).
- Production toujours NO-GO : accès Coolify manquant; volume et clé du coffre non vérifiés; base dédiée et migrations 001–056 appliquées non prouvées; backup/restore réel absent; OWNER/MFA réel absent; SMTP Gmail 587 non configuré/testé; SHA servi et parcours LIVE non certifiés. Pas de déploiement, émission de facture, paiement, remboursement ou envoi client.
- L'API GitHub branch-protection directe a répondu 403 Resource not accessible by integration. Le ruleset public `Protect main — Facturations` a été lu et confirmait les cinq contexts requis et integration_id 15368. Aucun contournement du ruleset.
- Reprise détaillée Google Drive : https://docs.google.com/document/d/1J3gGIY6zmBNOOWcil76-ceNxqP1c4Hlkfl8WD3MyC0Q
- Concurrent : FreshBooks Canada, analyse existante conservée. Les capacités récemment ajoutées couvrent import bancaire, rapprochement et grand livre, mais ne prouvent pas parité complète (Checkout, OCR certifié, antivirus, récurrence persistée, devis, projets/temps, rapports complets et automatisations restant à homologuer).

## ÉTAT DE REPRISE — 8 décembre 2026, 03:19 EST (source GitHub + Drive relue)

### Références GitHub corroborées
- `main` : `c80cf7b2d9925c61ad47b89ff8c72379811e1749`, inchangé.
- PR #229 : ouverte, non fusionnée, HEAD `f4938f2cb371e8aa597314e150c31be69b515232`, base main c80cf7b2. CI exacte sur ce SHA : 4/4 SUCCESS (Wave Node20/22, Chromium editor, Chromium MFA/PostgreSQL, runtime DB least privilege). 481 tests, 0 échec; backup/restore CI synthétique 45 tables/815 lignes. Pas une preuve de backup production.
- PR #227 : ouverte, non fusionnée, HEAD `1b071a1aebbc48bde6e7d3b80d1f63eb1ee3792a`, base main c80cf7b2. CI exacte : 4/4 SUCCESS. Le changement reste un parseur CSV pur, sans route ni persistance bancaire.
- PR #221 : fermée, `merged_at=null`; PR #222 : fermée, `merged_at=null`; PR #228 : fermée, `merged_at=null`. Toutes corroborées sans fusion.
- PR #200 : fermée et fusionnée le 7 décembre 2026; son vrai HEAD était `5f04da25746a6654f3eb35d42ea33aa84169a2f0`, dont les 4 workflows PR sont SUCCESS. Le commit `0275d82ae02ee5039516616494550ea778717c8c` est un commit distinct, non le HEAD de #200 : son endpoint check-runs retourne 10 contrôles terminés (6 success, 4 failure), et non 11 success/neutre. Ne pas associer les résultats 0275 à la PR #200.
- Liste des PR ouvertes du dépôt au relevé : #227 et #229 uniquement.

### Portée actuelle de PR #229
- Routes OWNER-only GET/POST `/internal/receipts` et téléchargement `/internal/receipts/:id/content`; session DB + tenant, CSRF HMAC, same-origin HTTPS, PDF/JPEG/PNG, 15 Mio, validation signature/MIME/extension, anti-doublon tenant, chiffrement AES-256-GCM, métadonnées migration 053.
- Configuration fail-closed : quatre variables requises ensemble : DIRECTORY, KEYS_JSON, ACTIVE_KEY_ID et PERSISTENCE_ACK=1. Le code ne prouve pas la persistance physique du répertoire.
- Réponses `REVIEW_REQUIRED`, `accountingPosted:false`, `customerMessageSent:false`, `paymentTriggered:false`. Pas d'OCR automatique, dépense créée, écriture comptable ou communication client.
- Correction documentaire de cohérence faite dans ce commit : .env.example et docs/receipt-intake.md disaient « trois variables » tout en listant quatre; texte corrigé à « quatre ».

### Concurrent direct — FreshBooks Canada
- La page officielle Canada montre Lite, Plus, Premium et Select. Au relevé, promotions visibles : Lite 1 CAD/mois (prix barré 26), Plus 8,40 (prix barré 42), Premium 14,40 (prix barré 72), Select sur devis; promotions variables, ne pas les présenter comme prix pérennes.
- Plus ajoute notamment propositions/retainers, capture automatique des données de reçus, rapports comptables, double entrée et rapprochement; Premium ajoute capture multi-lignes de factures et rentabilité projet; les capacités dépendent du plan. FreshBooks inclut également import bancaire automatisé, paiements en ligne, factures récurrentes, rappels et suivi du temps.
- Facturations différencie par l'intégration TAKATAK, l'isolation par entreprise et la maîtrise des flux de validation; il ne faut pas revendiquer la parité fonctionnelle. Restent : UI/revue des reçus, OCR certifié sur hébergement, dépense persistée + approbation, antivirus, rétention et journal d'accès, import bancaire connecté, rapprochement, grand livre/double entrée, Checkout autonome, factures récurrentes persistées, propositions, projets/temps et rapports complets.
- Sources officielles consultées le 8 décembre : https://www.freshbooks.com/en-ca/pricing ; https://www.freshbooks.com/en-ca/ ; https://support.freshbooks.com/hc/en-us/articles/115011801007-How-do-I-get-started-in-FreshBooks ; https://www.freshbooks.com/en-ca/double-entry-accounting . Détail comparatif dans COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md.

### Blocages réservés au propriétaire — ne pas contourner
1. Reconnecter Opera et autoriser explicitement « Allow AI connection » dans le Browser Connector.
2. Accéder à la ressource Coolify Facturations dédiée et vérifier le montage du volume persistant (pas la couche conteneur ni /tmp), ses permissions et sa sauvegarde.
3. Fournir/configurer en privé la clé du coffre et les quatre paramètres; aucune clé ni secret dans GitHub/Drive.
4. Vérifier sur la base PostgreSQL Facturations dédiée le ledger réel 53/53, puis `npm run check:runtime-db` avec le rôle runtime. Le lock Git 001–053 ne prouve pas l'application en base.
5. Réaliser une sauvegarde chiffrée réelle et démontrer une restauration réelle avant toute migration ou activation.
6. Initialiser et tester le vrai OWNER avec MFA sur l'environnement dédié.
7. Configurer le SMTP privé Gmail `smtp.gmail.com:587` STARTTLS. Le secret/app password n'est pas présent. Tout test de livraison nécessite une destination de test contrôlée et l'autorisation distincte de Matt; aucun envoi client sans son oui par item.
8. Relever le SHA réellement servi par Coolify, puis certifier HTTPS/TLS, HTTP 200 `/health` et `/ready`, et les parcours LIVE.

### Règles de cette reprise
- Aucun merge de #227/#229 sans Matt; aucun déploiement ni migration; aucun paiement, remboursement, facture client ou courriel externe.
- Courriel « TERMINÉ — Facturations » non envoyé : les gates LIVE et des fonctions produit restent ouverts.
- Les notes GitHub et Google Drive sont synchronisées; toute CI après ce commit documentaire doit être revalidée sur le HEAD exact.

---

## REPRISE — SMTP et CI, 8 décembre 2026

- CI 4/4 réussie sur le HEAD précédent `ffa3f8fd1152fdbc17182b624e8b09317631fced` : Wave Node20/22, Chromium editor, Chromium MFA/PostgreSQL, runtime DB least privilege.
- Réconciliation documentaire du choix propriétaire G2 : Gmail `smtp.gmail.com:587` avec STARTTLS (`secure:false`, `requireTLS:true`); port 465 = TLS implicite. `.env.example`, runbook de mise en service et recette SMTP alignés. Aucun secret d'application ni test d'envoi réel effectué.
- Le port et le protocole sont codés/testés; le secret Gmail, la configuration privée Coolify et la preuve de livraison réelle restent absents. Aucun envoi externe sans autorisation explicite par item.
- Le commit de documentation suivant relance la CI; vérifier son HEAD exact avant toute certification.
- LIVE bloqué : Opera Browser Connector non connecté, Coolify inaccessible, /health et /ready non accessibles depuis cette session; base dédiée, 53/53, runtime grants, backup/restore production, OWNER/MFA, SHA servi non vérifiés.

## REPRISE — 8 décembre 2026, 02:48 EST (résultat CI)

- PR #229 HEAD `d3c37eb9ad53796b6395af09fdbae96ed1b32a7f` : **4/4 workflows GitHub Actions réussis** : Wave connector/draft tests, Chromium editor smoke, Chromium MFA/PostgreSQL, runtime DB least privilege. Node 20 et Node 22 ont passé `npm run check`, contrôle docs, `npm test` (481 tests, 0 échec) et backup/restore PostgreSQL synthétique (45 tables / 815 lignes). La preuve synthétique ne vaut pas preuve production.
- README corrigé pour les quatre variables du coffre, dont `FACTURATIONS_RECEIPT_VAULT_PERSISTENCE_ACK=1`.
- Mise à jour du Worklog et du présent statut seulement dans le commit suivant; elle relancera la CI. Aucun changement applicatif supplémentaire.
- LIVE toujours bloqué : Opera Browser Connector non connecté; Coolify inaccessible; /health et /ready non accessibles depuis cette session. Aucune DB dédiée ni secrets disponibles. Ledger 53/53, `check:runtime-db`, backup/restore réel, OWNER/MFA, SMTP réel et SHA servi non vérifiés.
- SMTP décidé par Matt : Gmail `smtp.gmail.com:587` STARTTLS, Resend annulé. Aucun app password configuré ici; pas d'envoi sans autorisation spécifique.
- Aucun merge, déploiement, migration, facture, paiement, remboursement ou email client. Courriel `TERMINÉ — Facturations` retenu tant que les gates LIVE et fonctions produit restantes ne sont pas terminées.

## REPRISE — 8 décembre 2026, 02:48 EST

- Référence propriétaire confirmée : main `c80cf7b2d9925c61ad47b89ff8c72379811e1749`; PR #227 `1b071a1a` ouverte/non fusionnée, CI 4/4; PR #228 fermée sans fusion; PR #229 ouverte/non fusionnée.
- PR #229 code HEAD `a0b35fba71ab4314a3527acb280d7f998a93e591` : CI 4/4 réussie. Workflow Wave tests Node 20/22, Chromium editor, Chromium MFA/PostgreSQL et runtime DB least privilege tous réussis. Les 481 tests Node ont zéro échec; backup/restore PostgreSQL CI synthétique a restauré 45 tables / 815 lignes. Cette preuve CI n'est pas une sauvegarde production.
- Correctif documentaire README : la configuration du coffre exige quatre variables, dont `FACTURATIONS_RECEIPT_VAULT_PERSISTENCE_ACK=1`. Commit `968889935711d2125f161cb0deedc68ac4ec46fc`; CI du HEAD doc-only en cours.
- LIVE : Opera Browser Connector renvoie `Browser not connected`; Coolify inaccessible. Les URL publiques `/health` et `/ready` n'ont pas pu être ouvertes depuis cet environnement. Aucun accès à la DB dédiée, aucun secret, aucun SHA servi, aucune migration ou sauvegarde/restauration Coolify n'est disponible dans cette session.
- `db/migration-integrity-lock.json` confirme 001–053 dans Git uniquement. Ledger réel 53/53 et `npm run check:runtime-db` doivent être exécutés sur la base dédiée par l'opérateur autorisé. Aucun `ops:prepare-db` exécuté ici.
- SMTP : décision propriétaire existante Gmail `smtp.gmail.com:587` STARTTLS, Resend annulé. Aucun app password privé configuré/vérifié, aucun test de livraison réel. Pas d'envoi externe sans approbation distincte.
- Pas de fusion de #227/#229, pas de déploiement, aucune facture, aucun paiement/remboursement, aucun email client. Courriel `TERMINÉ — Facturations` retenu car non fini.



## ÉTAT FACTUEL VÉRIFIÉ — 8 décembre 2026, après PR #226

- Main actuel : `c80cf7b2d9925c61ad47b89ff8c72379811e1749`, commit signé et fusion de PR #226. CI main 4/4 réussie sur ce SHA : Chromium editor 48003413224, runtime DB least privilege 48003413252, Wave connector/draft tests 48003413195, MFA/PostgreSQL 48003413277. Une nouvelle série main 48007872667/48007872673/48007872749/48007872757 a aussi été relevée 4/4 réussie.
- PR #223 (frais de retard), #224 (coffre AES-256-GCM + OCR local + préparation reçus), #225 (registre incidents Loi 25 migration 052) et #226 (reçus/dépenses migration 053) sont fusionnées. Le lock `db/migration-integrity-lock.json` impose 001–053; 53 fichiers SQL consécutifs présents. CI confirme l'intégrité du lock, mais **ne prouve pas** l'application sur la base Coolify.
- Frais de retard : module pur fusionné, taux légal de base 5 % et taux convenu écrit plafonné selon la limite codée; aucune route ni exécution de frais. L'avis juridique final et les conditions contractuelles doivent être validés avant toute utilisation client.
- Reçus/dépenses : `db/053_receipts_expenses.sql` et droits runtime SELECT+INSERT existent. `src/receipt-vault.js` chiffre AES-256-GCM sur système de fichiers local; `src/receipt-ocr.js` propose une extraction locale (Tesseract/PDF text) et ne comptabilise jamais. `src/expense-draft.js` reste pur. **Aucun endpoint HTTP privé d'upload/téléchargement, aucune intégration route/store avec la session OWNER, aucun volume durable de production, aucune clé de coffre configurée ni preuve de restauration d'objet** n'ont été trouvés. Ne pas activer la réception de justificatifs.
- Import CSV : les trois défauts de #220 ont été reportés; PR #227 corrige les guillemets mal formés et les en-têtes dupliqués/vides. HEAD `1b071a1aebbc48bde6e7d3b80d1f63eb1ee3792a`, base main c80cf7b2; CI 4/4 réussie : run tests Node20/22 48007911688, MFA/PostgreSQL 48007911712, Chromium 48007911757, runtime DB least privilege 48007911832. Parser toujours pur, non câblé à un import ou à une route. Aucune fusion.
- PR #222 précédente (head fcc9a943) est obsolète : son workflow tests Node 20/22 échoue à `npm test`; #227 reprend la correction depuis le main actuel et est verte. PR #221 documentation est basée sur l'ancien SHA 7644ccc et est obsolète. Aucune de ces PR n'est fusionnée.
- Concurrent FreshBooks Canada : revue actualisée dans le document lié. Prix catalogue réguliers vérifiés sur page officielle : Lite 26 CAD/mois, Plus 42, Premium 72, Select sur devis; promotions temporaires à séparer des prix catalogue. Plus comprend propositions, reçus, rapports comptables, import bancaire, double entrée et rapprochement; Premium ajoute capture de reçus de factures multi-lignes et rentabilité projet. Sources officielles : https://www.freshbooks.com/en-ca/pricing et https://www.freshbooks.com/2026-faq-price-change.
- **LIVE non certifié** : aucun accès Coolify; Opera Browser Connector précédemment non connecté. Variables privées, `FACTURATIONS_BUSINESS_ID`, PostgreSQL dédié, sauvegarde/restore, `ops:prepare-db` 53/53, `check:runtime-db`, OWNER/MFA, SMTP réel et SHA servi non vérifiés. La dernière preuve publique historique ne prouvait pas le SHA release. Aucun déploiement, aucune migration de production, aucune facture émise, aucun email client, paiement ou remboursement.
- Courriel « TERMINÉ — Facturations » non envoyé : projet incomplet. Règle propriétaire inchangée : aucun achat, paiement, émission, envoi ou relance sans accord explicite par item; aucune fusion sans décision Matt.

# Facturations — État vérifié du projet

## ACTUALISATION — 8 décembre 2026, incrément #229

- Main reste c80cf7b2d9925c61ad47b89ff8c72379811e1749; PR #223–#226 fusionnées, migrations verrouillées 001–053, main CI 4/4.
- PR #227 CSV strict est verte 4/4 sur 1b071a1aebbc48bde6e7d3b80d1f63eb1ee3792a, non fusionnée. Import bancaire réel toujours non câblé.
- PR #229 ajoute le premier endpoint privé de réception/téléchargement des reçus, en OWNER uniquement, CSRF same-origin, signature/MIME/extension, 15 Mio, anti-doublon business, AES-256-GCM, métadonnées 053. Head documentaire actuel 735d2dc47751a174bcc4b999e4f6cdfe1aeab445; CI encore queued au dernier relevé. Pas de merge.
- Variables de coffre optionnelles; le code ne prouve pas la persistance du chemin. Le volume Coolify, la clé, la sauvegarde et la restauration doivent être homologués par l'opérateur avant activation.
- Aucun OCR automatique, aucune dépense persistée/approbation, aucune écriture comptable, aucun email ou paiement. UI de revue, antivirus, journal d'accès, rétention/purge, OCR homologué, import bancaire/rapprochement restent à faire.
- LIVE, ops:prepare-db 53/53, check:runtime-db, backup/restore, OWNER/MFA, SMTP et SHA servi restent non vérifiés. Aucun déploiement ni migration réelle.
- Le courriel TERMINÉ reste retenu. Aucune fusion sans Matt.


## ÉTAT FACTUEL VÉRIFIÉ — 6 décembre 2026 (GPT-6 / Facturations uniquement)

- `main` protégée : **`b571a1a08a94c809778d73355556daff81fbb364`**. [PR #181](https://github.com/takatakca/Facturations/pull/181) catalogue de produits/services, migration 047, **fusionnée** au SHA `950baeb458308c4addd02f190439ba181e59a3b3`; 10/10 contrôles du commit de fusion réussis. [PR #183](https://github.com/takatakca/Facturations/pull/183) durcit `/ready` contre l'absence des tables/permissions, **fusionnée** au SHA `b571a1a08a94c809778d73355556daff81fbb364`; 10/10 contrôles sur le HEAD de la PR réussis, contrôles du commit de fusion à relever séparément.
- Le dépôt contient **47 migrations verrouillées** (001–047). L'état **réel** du ledger PostgreSQL Coolify est inconnu, `ops:prepare-db` n'a PAS été exécuté dans cette reprise, aucune sauvegarde/restore Coolify attestée. `/ready` exige maintenant `invoice_customers`, `facturations_catalog_products`, `facturations_catalog_product_events` sous le rôle runtime; un 503 avant 047 et attribution des privilèges est volontaire.
- **Blocage LIVE :** accès opérateur Coolify non disponible; HTTPS `facturations.bolon.ca/health` et `/ready` non vérifiable (échec DNS depuis l'environnement de l'agent), aucun SHA déployé, MFA OWNER ou Stripe LIVE prouvé. Un code compilé et une CI verte ne valent pas un déploiement.
- [Issue #182 — collision de migrations](https://github.com/takatakca/Facturations/issues/182) : le lot 1 Codex dans Drive demandait également 047; ne pas remplacer la migration 047 fusionnée. Lots d'émission native/SMTP non fusionnés, nécessitent rebase/revue des dépendances.
- [Issue #184 — preuves opérateur de production](https://github.com/takatakca/Facturations/issues/184) : variables privées, PostgreSQL dédié 53/53 (001–053, verrou `db/migration-integrity-lock.json`), contrôle runtime, TLS, login/MFA, Stripe et parcours, avec preuves sans secrets.
- **Directive de Matt : LIVE uniquement, aucun achat ni envoi externe sans son oui explicite PAR ITEM.** Aucune facture réelle émise, courriel SMTP envoyé, débit/refund Stripe, achat, relance, ou migration de production effectué dans cette session. Ne pas toucher TAKATAK-V1.
- La [note Google Drive de relève](https://docs.google.com/document/d/1zp7-QT51to9iJx4zK0TeJh-lO3rVI7uWspXQZdvyUX8/edit) est mise à jour et vérifiée. Les sections précédentes conservées ci-dessous décrivent leur état à la date indiquée, et non l'état du 6 décembre.

## ÉTAT FACTUEL VÉRIFIÉ — 6 décembre 2026, mise à jour après PR #186

- `main` protégée : `6c60095a493a0ae5ef7bd2cf5cc7a625a84ce148`. PR #181 catalogue + migration 047 fusionnée; PR #183 readiness schéma fusionnée; PR #186 précontrôle de justificatifs fusionnée dans ce SHA.
- CI du commit `6c60095a493a0ae5ef7bd2cf5cc7a625a84ce148` : **5/5 contrôles réussis** (Node 20, Node 22, PostgreSQL/runtime privileges, Chromium et MFA/PostgreSQL). Cette CI ne prouve pas un déploiement.
- Le dépôt contient **47 migrations verrouillées** (001–047). Aucun accès opérateur Coolify, aucune sauvegarde/restauration de la base de production et aucun ledger PostgreSQL réel vérifiés dans cette session. `ops:prepare-db` n'a pas été exécuté.
- Le contrôle `/ready` exige maintenant les tables client et catalogue et les permissions runtime. Un 503 tant que le schéma requis manque est volontaire.
- **LIVE non prouvé** : aucun SHA déployé, certificat TLS public, HTTP 200 `/health` + `/ready`, MFA OWNER réel ou parcours de production vérifié. Le moteur Stripe actuel reçoit des preuves webhook signées; il ne crée pas encore de Checkout autonome.
- [Issue #182](https://github.com/takatakca/Facturations/issues/182) demeure le suivi de réconciliation des lots Codex natifs/SMTP avec la migration 047 existante. Ne jamais réécrire 047.
- [Issue #184](https://github.com/takatakca/Facturations/issues/184) contient la checklist des preuves opérateur LIVE. [Issue #187](https://github.com/takatakca/Facturations/issues/187) suit le vrai parcours privé de reçus/dépenses/rapprochement; PR #186 n'en est que le précontrôle de fichier.
- **Concurrent : FreshBooks Canada**. Revue officielle consignée dans [COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md](COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md). Écarts majeurs : émission native + SMTP, reçus stockés/OCR, dépenses, rapprochement, comptabilité double entrée, factures récurrentes/rappels, propositions et suivi de projets.
- Directive Matt : LIVE seulement; aucun achat, paiement, remboursement, émission ou envoi externe sans son « oui » explicite pour chaque item. Aucune opération de ce type ni migration de production n'a été effectuée. Ne pas toucher TAKATAK-V1.
- Le dossier Drive de relève reste : [note de suivi](https://docs.google.com/document/d/1zp7-QT51to9iJx4zK0TeJh-lO3rVI7uWspXQZdvyUX8/edit). Les patchs Drive natifs/SMTP ne sont pas fusionnés ni exécutables tels quels avant résolution #182.


## Catalogue privé des produits et services — branche de développement du 5 décembre 2026

La base historique de Facturations n'avait pas de fiches de produits/services persistées; les articles et les taxes étaient saisis indépendamment dans chaque brouillon. Cette branche ajoute une **fonction interne et autonome** (sans Wave et sans Stripe) :

- `db/047_product_catalog.sql` + verrou d'intégrité `migration-integrity-lock.json` : table `facturations_catalog_products` avec `business_id`, `sku` unique par entreprise, prix CAD en centimes, codes TPS/TVQ explicitement choisis, révision optimiste, état actif/inactif; journal `facturations_catalog_product_events` immuable. Les 46 premières migrations restent inchangées.
- `src/product-catalog-store.js` : lecture et écriture réservées à une **session OWNER vivante et confirmée par PostgreSQL**, recherche toujours conditionnée par `business_id`, changements et audit transactionnels, refus de SKU déjà utilisé et de révision dépassée.
- `src/browser-product-catalog.js` : pages FR/EN `/internal/products` (liste de 100 + création/édition), cache interdit, contrôle d'origine, cookie de session, CSRF HMAC, formulaire UTF-8 limité; **aucune facturation déclenchée**.
- `app.js` et `src/dashboard-view.js` : navigation réservée au propriétaire; `ops/runtime-db-grants.sql` et `scripts/verify-runtime-db-privileges.js` : droits stricts d'un rôle runtime sans DELETE ni modification des historiques.
- `tests/product-catalog.test.js` et `tests/product-catalog.integration.test.js` : validation de prix, taxes, échappement HTML, isolation locataire, session révoquée, audit, concurrence et unicité.

**Important :** les codes de taxe sont des choix explicites TPS (5 %) et TVQ (9,975 %) et ne décident pas automatiquement du caractère taxable d'une vente. Le catalogue ne modifie pas les brouillons immuables existants, et l'application ne dispose pas encore d'un mécanisme de conversion automatique produit → ligne de facture. Aucune migration réelle ou facture de client n'a été exécutée depuis cette session. Une fois la PR examinée et les tests verts, l'opérateur appliquera la migration **047** exclusivement à la base Facturations dédiée, après sauvegarde et contrôle des privilèges.


## Reprise du 5 décembre 2026 — nouvelle décision propriétaire

- **GitHub :** `main` protégée au SHA `608b9c0ddf8ae48405c7021601d0555aed6bc077`; [PR #178](https://github.com/takatakca/Facturations/pull/178) **fusionnée**, aucune PR ouverte au moment du contrôle; 4 workflows CI du SHA au statut `success`.
- **Wave abandonné :** `FACTURATIONS_BUSINESS_ID` prend le relais indépendant. Toutes les consignes antérieures exigeant un ID Wave pour lancer l'application sont périmées.
- **Preuve LIVE :** pas d'accès Coolify depuis cette session, pas d'attestation des variables, ni de `ops:prepare-db` sur la base réelle, ni d'HTTPS 200 `/health` + `/ready`. Depuis ce contexte, la résolution du domaine `facturations.bolon.ca` a échoué; ne pas en conclure que le serveur Contabo est éteint. Un workflow de preuve externe est en préparation sur branche `ops/production-https-proof-20261205`.
- **Fonctionnalités :** répertoire clients + brouillons/articles/taxes saisis et révus existent au niveau code, mais **catalogue autonome produits/taxes, parité comptable et Checkout Stripe live non finalisés**. Les événements Stripe signés alimentent la preuve de paiement seulement; aucun débit réel effectué.
- **Blocages restants :** accès à la ressource Coolify Facturations exclusivement, identité métier/DB runtime, migration PostgreSQL dédiée, certificat public et test réel de l'authentification/MFA et du flux de facturation. Voir [la procédure actuelle](PRODUCTION_STARTUP_NO_WAVE.md).


## État au 2026-12-02

`main` `d74fb98` : code et CI verts. Production **non démarrée** : application et base existent dans Coolify, mais le conteneur s'arrêtait faute d'identifiant métier (`FACTURATIONS_BUSINESS_ID` désormais, plus `WAVE_BUSINESS_ID`) ; état historique du 2 décembre (migrations 0/46), **non confirmé** depuis ; `main` verrouille aujourd'hui 51 migrations. Détail item par item : [`FINALISATION.md`](FINALISATION.md).

Dernière vérification de GitHub : **2026-10-28**. Source de vérité : [`AGENTS.md`](../AGENTS.md), [`README.md`](../README.md), [audit #27](https://github.com/takatakca/Facturations/issues/27) et [GO / NO-GO](staging-go-no-go.md). Ce document est un instantané, **pas** une preuve de déploiement.

## Vérification du 28 octobre 2026

`main` reste protégée au SHA `995d5cbb6296fca5ea852985c2cb9c4e4d89f2d3`; les PR #164, #166 et #171 sont ouvertes. Le HEAD de #166 avant actualisation était `9d5ebe1284b1770cdce7156130d993b1471e61c6`, 10/10 jobs réussis. Nouveau HEAD code #171 `efbe5236ca9289f7e49e497e99a0f61cea2fe7fc` : si `markDraining()` échoue, HTTP et PostgreSQL sont tout de même arrêtés avec code de sortie d'échec; test ajouté. La CI du nouveau HEAD doit être vérifiée séparément. Note de relève privée de secrets dans Google Drive : [28 octobre](https://docs.google.com/document/d/1zp7-QT51to9iJx4zK0TeJh-lO3rVI7uWspXQZdvyUX8/edit). La note Drive du 27 octobre confirme qu'il n'existe pas de connexion Facturations → Food Hub/QCMEV/ON2GO; ne pas mélanger facturation B2B et tickets de caisse.

## Références Git

- Dépôt : `takatakca/Facturations`, branche principale protégée `main`.
- SHA `main` vérifié au début de cette reprise : `995d5cbb6296fca5ea852985c2cb9c4e4d89f2d3`.
- **PR #171 — Délai dur d'arrêt :** dernier HEAD `9d1e1615239efdbd3ac62e80d095c7de9095478b` : la fermeture HTTP et PostgreSQL respecte désormais une échéance commune, même si les callbacks ne reviennent pas; nouveaux tests avec timers simulés, erreur de forçage HTTP protégée; **10/10 checks GitHub Actions `success` sur le HEAD**, zéro échec; revue requise, non fusionné.
- **PR #171 — Fermeture sûre du pool PostgreSQL :** [correction en revue](https://github.com/takatakca/Facturations/pull/171), SHA initial `897137b19bf95f82e81247127a79c9014cbee95c` (10/10 CI); HEAD `1cbf7735fbc3b43a28a77a23a9776ffbda3c99fd` (**10/10 checks GitHub Actions réussis**) : ferme PostgreSQL même si la fermeture HTTP échoue, et traite correctement les erreurs de callback HTTP; tests négatifs de fermeture et synchronisation des appels concurrents; runbook GO-LIVE actualisé; **CI du HEAD vérifiée**, revue indépendante attendue, non fusionnée.
- **PR #170 — Disponibilité pendant l'arrêt :** [correctif autonome](https://github.com/takatakca/Facturations/pull/170), SHA `2fd6251a19deb66bc44ba36c32052f601093d82f` : `/ready` se verrouille après `markDraining()` même si une requête DB antérieure réussit tardivement, tests de race condition, guide GO-LIVE actualisé. Revue indépendante demandée, **10/10 contrôles GitHub Actions `success`** au SHA indiqué, **non fusionné**.
- **PR #169 — Garde Stripe en production** : [correction P0](https://github.com/takatakca/Facturations/pull/169), SHA initial `c54decd8857e7e2e97526139707e328c4baa7758` (10/10 checks verts); nouveau HEAD `731faefc5a2ae833d9ab51a3145e282d5a1d6086` (**10/10 checks verts**) : refuse `FACTURATIONS_STRIPE_ALLOW_TEST_MODE=1` en production et requiert `livemode` booléen explicite, tests ajoutés (dont UTF-8 strict pour payload signé), verdict complet à vérifier sur nouveau HEAD; revue indépendante en attente, non fusionnée.
- **PR #168 — Validation des preuves de staging** : [correctif autonome](https://github.com/takatakca/Facturations/pull/168), SHA `395d133795741ce202a3dd9eab23e10c7b7dc4e5` : horodatage UTC canonique, JSON privé limité à 64 Kio, UTF-8 strict et liens symboliques refusés; CI/revue en cours au dernier relevé, non fusionné.
- Dernier HEAD documenté de [PR #166](https://github.com/takatakca/Facturations/pull/166) avant cette actualisation : `21111e9192dbc9eaa5ca213ad880064bce6603d0`, 10/10 checks GitHub Actions réussis; toujours empilée sur #164 et non fusionnée.
- Nouveau correctif HTTP portail client [PR #167](https://github.com/takatakca/Facturations/pull/167), commit `16be6d2f7b716dc6ab44975ee8818665ba695ab3` : borne du champ Cookie à 4096 caractères et tests sur la non-divulgation; 10/10 contrôles GitHub Actions réussis sur le SHA indiqué, revue demandée, non fusionné.
- Correction documentaire UTF-8 : [PR #166](https://github.com/takatakca/Facturations/pull/166), empilée sur #164; le SHA initial `f39cfaf5a2a4f8a1fc7832b3943c2d0572397a78` a réussi 5/5 jobs, les vérifications finales doivent porter sur le HEAD révisé.
- PR documentaire [#164](https://github.com/takatakca/Facturations/pull/164) : CI du SHA `2ee146883e5bb301d3a30c6cf24dd6cdce9e2c6e` réussie; encore ouverte/non fusionnée.
- Correctif JSON indépendant : [PR #165](https://github.com/takatakca/Facturations/pull/165), SHA `653c90cda1b8c102f5e0a57f37d17b767d900b10` (lectures de corps JSON avortées et taille bornée; 10/10 contrôles réussis au SHA indiqué, non fusionné).
- Correctif indépendant déjà poussé : [PR #163](https://github.com/takatakca/Facturations/pull/163), SHA `347564627b5e4755d9d3de95de6c730056e7ec4c` (10 contrôles GitHub Actions réussis, fusion bloquée en attente de revue).
- Les PR #158, #159, #160 et #162 sont **ouvertes mais non fusionnées** au dernier contrôle; ne pas attribuer leurs fonctions à `main`.
- La chaîne de PR IA #122–#147 est également en attente; certaines branches sont empilées, inspecter les bases avant toute fusion.

## Livré dans le code de main (non homologué en production)

Le dépôt contient l'authentification staff avec MFA, la gestion privée de brouillons et de clients, l'approbation interne, l'autorisation séparée d'émission, les registres immuables, les PDF qualifiés, la preuve de paiement Stripe signée, le portail client en lecture et des suites de tests sur PostgreSQL jetable. Le code de `main` ne constitue **pas** la preuve d'un parcours réel de facturation ou de mise en ligne.

Les états `SYNTHETIC_TEST` / `SIMULATED_EMAIL` ne sont pas des confirmations de versement ou de remise. Aucune preuve disponible dans ce dossier ne permet de déclarer une émission Wave réelle, une livraison email réelle, une homologation fiscale ou un site de production en santé.

## Validation observée

La PR #163 a exécuté avec succès les workflows de tests Node 20/22, Chromium MFA/PostgreSQL, navigateur et contrôle des privilèges DB. Ces résultats portent uniquement sur le SHA de la PR, **pas** sur un staging public ou un `main` fusionné.

## État opérationnel

- **Production : NON HOMOLOGUÉE / NON DÉPLOYÉE selon la documentation vérifiée.**
- **Staging isolé : aucune installation vérifiée**. [PR #159](https://github.com/takatakca/Facturations/pull/159) propose un kit Coolify/Contabo mais n'est pas fusionnée.
- `facturations.bolon.ca` : HTTPS public, proxy, base dédiée et santé non prouvés.
- Fournisseurs Wave/email/paiements réels : gates séparés non levés.
- Protection de `main` constatée; les paramètres exacts de la règle de protection ne sont pas lisibles par ce connecteur (403), et aucune revue humaine indépendante n'a été observée sur #158, #159, #160 et #163.

## Où continuer

Consulter [`TASK_QUEUE.md`](TASK_QUEUE.md), puis [`AGENT_HANDOFF.md`](AGENT_HANDOFF.md). Toute affirmation de réussite doit citer le SHA, les checks et une preuve réelle correspondant à son périmètre.


## REPRISE FACTUELLE — 8 décembre 2026, 03:35 EST

### État des contrôles externes
- Le workflow GitHub `Public production HTTPS evidence` est actif. Dernière exécution planifiée trouvée : run **47966537385**, lancée le 8 décembre à **01:55:02Z** (20:55 EST le 7 décembre), sur SHA source `fe6233cf699c7291c5d990bc274a8851d7a4f540`.
- Son job `public-https-and-readiness` a réellement observé à 01:55:16Z : HTTPS/TLS autorisé, certificat valide jusqu'au 6 mars 2027, `/health` HTTP 200 et `/ready` HTTP 200. La sortie déclare explicitement `releaseShaVerified:false` : elle ne prouve pas le SHA servi, les migrations 53/53, le rôle runtime, OWNER/MFA ni les parcours métier.
- Cette preuve est horodatée et historique; elle ne vaut pas une nouvelle vérification à 03:35 EST. Les tentatives actuelles d'ouverture externe de `/health` et `/ready` depuis cet environnement sont inaccessibles. Ne pas extrapoler la réussite passée en statut LIVE courant.
- Opera Browser Connector `list_tabs` retombe sur `Browser not connected`; l'autorisation propriétaire « Allow AI connection » et la connexion Opera sont toujours nécessaires. Aucun outil Coolify/terminal dédié n'est connecté ici.

### Huit gates LIVE — état de preuve
1. Opera connecté / « Allow AI connection » : BLOQUÉ, connecteur non connecté.
2. Coolify + volume persistant dédié et permissions : NON VÉRIFIÉ; accès propriétaire requis.
3. Clé privée du coffre et paramètres privés : NON VÉRIFIÉ; aucun secret demandé ni affiché.
4. PostgreSQL Facturations dédié, ledger 53/53, rôle runtime + `check:runtime-db` : NON VÉRIFIÉ; le lock Git 001–053 et les tests CI ne sont pas la base réelle.
5. Sauvegarde chiffrée et restauration réelle hors production : NON VÉRIFIÉ; drill CI 45 tables/815 lignes est synthétique seulement.
6. OWNER réel + MFA et isolation inter-entreprises : NON VÉRIFIÉ en production.
7. SMTP réel Gmail `smtp.gmail.com:587` STARTTLS : secret/app password absent; test de livraison exige accord explicite distinct de Matt et destination contrôlée. Aucun email envoyé.
8. SHA servi par Coolify : NON VÉRIFIÉ. Le probe public indique explicitement `releaseShaVerified:false`.

### État produit — pas encore 100 %
PR #229 fournit les routes privées OWNER-only pour le coffre, mais pas l'interface de revue, le workflow dépense persistée/approbation, antivirus, rétention ni journal d'accès. OCR local reste non certifié sur l'hébergement. PR #227 est un parseur CSV pur; import bancaire connecté et rapprochement ne sont pas livrés. Grand livre/double entrée complet, Checkout autonome, récurrence persistée, propositions et suivi projets/temps restent des écarts.

### Décision
Aucun contournement, aucune migration, aucun déploiement, aucun merge, aucune facture/paiement/remboursement ni aucun email externe. Courriel `TERMINÉ — Facturations` non envoyé. Reprendre par accès Opera/Coolify du propriétaire et preuves réelles dans l'ordre du runbook.


## CI et preuve LIVE — 8 décembre 2026, 03:35 EST

- Commit documentaire précédent `f7e7cb28d30aba99a572296cbbc1283ee5cf944b` : CI PR 4/4 SUCCESS (runs 48021721747, 48021721786, 48021721892, 48021721926). Node 20 et 22 : 481 tests, 480 pass, 0 fail; drill PostgreSQL synthétique 45 tables/815 lignes. Ne prouve pas la base/backup de production.
- Probe public historique : run 47966537385, 01:55:16Z, TLS autorisé, certificat jusqu'au 2027-03-06, /health 200, /ready 200; `releaseShaVerified:false`. Preuve antérieure, pas fraîche à 03:35 EST ni preuve SHA.
- Opera Browser Connector reste `Browser not connected`; Coolify et secrets non accessibles. Les 8 gates LIVE sont non prouvés : Opera; volume Coolify; clé coffre; PostgreSQL dédié 53/53 + runtime check; backup/restore réel; OWNER/MFA; SMTP réel autorisé; SHA servi.
- Aucune action production, aucun merge, aucune migration, aucun paiement ou email. Produit reste incomplet selon la liste des écarts dans la section 03:35 EST ci-dessus.


## Certification CI + concurrent — 8 décembre 2026, 03:35 EST

- HEAD précédent `2556ec3c79992eb0b6365703ef29e94ff0bca150` : PR CI 4/4 SUCCESS (runs 48022061899, 48022061831, 48022061761, 48022061741). Node 20/22 : 481 tests, 480 pass, 0 fail; drill backup/restore PostgreSQL CI synthétique 45 tables/815 lignes. Non-production.
- FreshBooks Canada : page officielle /en-ca/pricing vérifiée en CAD le 8 décembre. Lite 26 CAD catalogue / 5,20 CAD promo 3 mois; Plus 42 / 8,40; Premium 72 / 14,40; Select sur devis. Plus : propositions/retainers, scan reçus dépenses, rapports comptables, double entrée, rapprochement; Premium : scan factures fournisseurs avec lignes, comptes fournisseurs, rentabilité projet. Le rapport concurrentiel détaille les fonctionnalités et sources.
- Aucun changement de statut des 8 gates LIVE; preuve publique précédente horodatée 01:55:16Z avec /health 200 + /ready 200 et releaseShaVerified=false. Opera/Coolify non connectés; pas de merge/migration/déploiement/email/transaction.


## Reprise 04:10 EST — 8 décembre 2026

- GitHub et Google Drive relus. Main `c80cf7b2` inchangé; PR #229 `7d677a30` ouverte/non fusionnée, CI 4/4 PASS; PR #227 `1b071a1a` ouverte/non fusionnée, commentaire de certification CI 4/4 PASS. Aucun merge.
- Migration verrouillée 053 contient déjà `facturations_receipt_files`, `facturations_expense_drafts`, `facturations_expense_reviews`; `ops/runtime-db-grants.sql` donne SELECT + INSERT au runtime et `verify-runtime-db-privileges.js` inclut ces tables. Aucune migration parallèle requise.
- Travail actif sur #229 : interface OWNER de revue, création append-only de brouillons de dépenses et décision OWNER append-only. Pas d'écriture comptable, émission, email ou paiement. Tests ajoutés; CI du nouveau HEAD à attendre.
- Rapprochement bancaire : parseur CSV #227 reste pur, sans import/persistance; grand livre double entrée pas encore livré; parcours facture natif présent dans code/migrations 048–051 mais non homologué LIVE; Stripe reste webhook d'évidence, pas Checkout autonome.
- Gates LIVE non vérifiés : Opera, Coolify/volume, clé coffre, ledger réel 53/53, backup/restore réel, OWNER/MFA production, SMTP réel autorisé, SHA servi. NO-GO maintenu.


## Correctif CI — 8 décembre 2026, 04:10 EST

Le premier commit du parcours de revue `017f0f49` a échoué au contrôle syntaxique Node 20/22 : les apostrophes SQL `OWNER`/`MANUAL_ENTRY`/`CAD` avaient été sur-échappées dans les chaînes JavaScript. Correctif appliqué sur le même PR : séquences d'échappement ramenées à une seule barre oblique, garde Content-Type ajoutée à la route POST et assertion de rendu alignée sur le libellé français. Ne certifier que le nouveau HEAD après CI complète.


Second CI correction 04:10 EST : la garde Content-Type utilisait une expression régulière avec les barres obliques inverses sur-échappées (invalid regular expression flags). Corrigée en regex JS littérale valide; certification à refaire sur le HEAD suivant.


Troisième correction CI 04:10 EST : le test `runtime-row-lock-privileges` a révélé que le rôle runtime ne peut pas prendre `FOR SHARE` sur les tables de session/utilisateur (par conception, sans privilège UPDATE). La validation OWNER/session reste une requête PostgreSQL dans la transaction; seul le brouillon de dépense est verrouillé `FOR UPDATE` (table autorisée au runtime). Aucune permission runtime élargie.


Ajustement de sécurité runtime : les tables append-only `facturations_expense_drafts` et `facturations_expense_reviews` ont SELECT+INSERT seulement; suppression du `FOR UPDATE` sur la table de brouillons pour ne pas exiger de privilège absent. L'unicité `(business_id, expense_draft_id)` empêche les décisions de revue concurrentes dupliquées. Aucun privilège DB ajouté.


Quatrième correction CI : suppression du dernier `FOR SHARE` sur `facturations_receipt_files` (table immutable, runtime SELECT seulement). Le parcours de revue n'utilise désormais aucun verrou de ligne sur les tables append-only; les contraintes uniques SQL protègent l'idempotence des revues.


## Reçus — interface d'upload navigateur ajoutée

L'écran OWNER inclut maintenant un formulaire fichier PDF/JPEG/PNG si et seulement si le coffre privé est configuré. Le navigateur récupère le CSRF depuis l'API OWNER existante puis envoie le binaire brut sur la même origine avec MIME, nom de fichier et CSRF; limites MIME/15 Mio revalidées côté serveur. Le script est servi localement, protégé par session OWNER, sans CDN ni service tiers. Tests CI requis sur le nouveau HEAD. Ce formulaire ne permet aucun usage LIVE tant que volume/clé/backup/restore et DB ne sont pas homologués.


Correctif de construction du formulaire d'upload : script navigateur local construit en lignes concaténées, chargé par `<script src>` same-origin (CSP script-src 'self'); route JS OWNER-only. Le formulaire n'apparaît que si le coffre privé est configuré. CI à certifier sur le nouveau HEAD.


Correctif upload navigateur : le fichier de route revue a été restauré depuis le dernier HEAD CI vert après une erreur de patch textuel qui avait tronqué le fichier. Le formulaire et script local sont réappliqués proprement, script-src 'self', route OWNER-only, affichage conditionnel à la présence du coffre. La nouvelle CI est obligatoire; le HEAD précédent reste le dernier état CI vert.


Correction CI formulaire upload : `renderPage` reçoit maintenant explicitement `uploadEnabled=false` par défaut; la page standard n'expose pas le formulaire ni le script, tandis que le mode coffre configuré les rend. Le test HTTP de la route JS OWNER-only passait déjà; nouveaux tests de rendu à reconfirmer.


## Reprise 04:10 EST — résultat du parcours reçus/dépenses

- PR #229 current certified code HEAD `546b094a8df2b986f89be0cef5c79ca5eeeffb84` (avant le présent commit de notes) : 4/4 workflows PR SUCCESS : Wave connector/draft tests, Chromium editor, Chromium MFA/PostgreSQL, runtime DB least privilege.
- Node 20 + Node 22 : `npm run check`, contrôle docs et 489 tests, 488 pass, 0 fail. Backup/restore CI synthétique : 45 tables, 815 lignes; ce n'est pas un backup/restore de production.
- Parcours OWNER reçu/dépense livré dans le code de la branche : liste des reçus, upload navigateur conditionnel au coffre configuré, stockage AES-256-GCM existant, saisie manuelle de dépense, historique append-only, approbation/refus OWNER avec confirmation des champs. Aucune écriture comptable, aucun paiement, aucune émission, aucun email.
- L'upload browser JS est servi same-origin, uniquement OWNER, CSP `script-src 'self'`, CSRF de l'API, MIME/signature et 15 Mio revalidés côté serveur.
- Pas de migration additionnelle : migration 053 existante réutilisée; pas de changement de grants runtime.
- Toujours non livré : OCR branché et certifié sur hôte, antivirus, politique de rétention et logs d'accès; import bancaire persistant et rapprochement (PR #227 n'est qu'un parseur pur); grand livre double entrée; Stripe Checkout autonome. Émission native 048–051 est présente dans le dépôt mais n'est pas homologuée LIVE; SMTP réel non testé.
- PR #227 reste ouverte/non fusionnée, tête 1b071a1a, CI 4/4 rapportée dans son commentaire; parser CSV pur, pas de persistance. Main c80cf7b2 inchangé. Aucun merge.
- NO-GO production inchangé : Opera « Allow AI connection » / Browser not connected, Coolify/volume, clé privée, ledger réel 53/53 + runtime, backup/restore réel, OWNER/MFA réel, SMTP réel, SHA servi tous non vérifiés. Aucun accès/secret de production utilisé.


## CI finale — HEAD 2cbbe17f, 8 décembre 2026, 04:10 EST

- HEAD exact `2cbbe17f637082cec2a18b58ecc802263c61b4c3` (commit documentaire) : CI PR 4/4 SUCCESS : Wave connector/draft tests, Chromium editor, Chromium MFA/PostgreSQL, runtime DB least privilege.
- Node20/22 : `npm run check`, docs, 489 tests, 488 pass, 0 fail. Backup/restore CI synthétique 45 tables/815 lignes; aucune preuve de backup/restauration production.
- Parcours OWNER reçu/dépense : UI de revue et téléchargement, upload browser conditionnel au coffre, brouillons CAD persistés append-only, revue/approbation/refus OWNER append-only. Pas de ledger posting, paiement, émission ni email.
- Main `c80cf7b2` inchangé; PR #229 ouverte/non fusionnée; PR #227 ouverte/non fusionnée (`1b071a1a`, parseur pur sans persistance). Aucun merge.
- Production toujours NO-GO : Opera Browser Connector « Browser not connected »; Coolify/volume, clé coffre, PostgreSQL réel 53/53, backup/restore réel, OWNER/MFA, SMTP réel et SHA servi non vérifiés.
- Restant produit : OCR certifié hôte, antivirus, rétention/logs accès, import bancaire persistant/rapprochement, grand livre double entrée, Stripe Checkout autonome. Émission native 048–051 existe dans le code mais pas homologuée LIVE; SMTP réel non testé.


## Synchronisation finale 04:10 EST — HEAD 7a278752

Le commit `7a2787522ea70114dd94138a72da32467cad922a` (notes de projet) est certifié CI PR 4/4 SUCCESS : Wave connector/draft tests, Chromium editor, MFA/PostgreSQL, runtime DB least privilege. Node20/22 : 489 tests, 488 pass, 0 fail; backup/restore CI synthétique 45 tables/815 lignes. PR #229 ouverte/non fusionnée; #227 ouverte/non fusionnée, HEAD `1b071a1a`, CI 4/4 confirmée par commentaire; main `c80cf7b2` inchangé.

Parcours OWNER reçu/dépense disponible dans le code de PR #229. Restent produit : OCR hôte, antivirus, rétention/logs, import bancaire persistant/rapprochement, grand livre double entrée, Stripe Checkout. Les huit gates LIVE restent non vérifiés; Opera Browser not connected, Coolify non accessible. NO-GO maintenu.


## Reprise 9 décembre 2026 — vérification et incrément bancaire

- Main actuel : 4af97157a72af3c0d8ddf3c5304e967218456123. PR #227 est fusionnée dans main (merge 4af97157); les quatre workflows du commit de merge sont SUCCESS. Son parser CSV strict est désormais disponible sur main, mais il reste un parseur pur.
- PR #229 : ouverte/non fusionnée, branche feat/private-receipt-intake-20261208, HEAD 4e3728bde2d3c68713f4cd3297bc6bb053f8d958, base c80cf7b2. Les quatre workflows PR du HEAD exact sont SUCCESS (48032032974, 48032032954, 48032033152, 48032032955); 5 check-runs Actions PASS. Une fusion autorisée a échoué HTTP 405 parce que 5 checks requis sont attendus; ne pas contourner. Le branchement doit être réconcilié avec le main après la PR.
- Parcours reçu/dépense existant sur #229 : page OWNER /internal/receipts/review, upload conditionnel au coffre, stockage AES-256-GCM, brouillons de dépenses manuels append-only sur migration 053, approbation/refus OWNER append-only. Pas d'écriture comptable, paiement, email ou émission.
- Migration 054 proposée dans ce nouvel incrément pour tables distinctes d'import bancaire, transactions normalisées et rapprochements OWNER; migration 053 reste inchangée/verrouillée. Import CSV persistant idempotent, données brutes non conservées; rapprochement manuel seulement si dépense déjà approuvée, sortie bancaire négative, montant exact, date <= 5 jours et preuve de mot fournisseur. Aucun rapprochement automatique, aucun ledger posting.
- Cette migration 054 et le store sont du code proposé sur la branche PR #229; CI non encore exécutée sur ce nouvel HEAD; pas de preuve que les migrations soient appliquées sur une base.
- Reste produit : UI bancaire, grand livre double entrée, rapports, Checkout Stripe autonome, récurrence persistée, propositions, OCR/antivirus/rétention/audit des accès. Le schéma 054 n'est pas encore livré à main.
- G1-G8 LIVE toujours non prouvés : Opera, Coolify/volume, clé coffre, PostgreSQL 53/53 (ou 54/54 après validation de la nouvelle PR), backup/restore réel, OWNER/MFA réel, SMTP réel, SHA servi. Le 429 Drive empêche la lecture et la synchronisation Drive lors de cette reprise.
- Aucun merge, déploiement, migration production, paiement, email client ou transaction externe.


## CI et garde de rapprochement — 9 décembre 2026

- HEAD f70ccf3e36db6af54c4c14e54d0319982e1863bb : CI PR 4/4 SUCCESS. Node20/22 npm test : 502 tests, 501 pass, 0 fail, 1 skip; Chromium editor PASS; Chromium MFA/PostgreSQL PASS; runtime DB least privilege PASS. Backup/restore CI synthétique : 48 tables / 815 lignes. Aucune preuve production.
- Import bancaire OWNER UI + store persistant 054 : import CSV idempotent, données brutes non conservées, lignes normalisées; rapprochement manuel avec dépense OWNER approuvée, débit, montant exact, date <=5 jours et preuve fournisseur; aucun journal comptable.
- Migration 055 ajoutée ensuite pour garde DB : la table de rapprochement ne peut pas référencer une dépense non approuvée, un crédit, ou un montant qui ne correspond pas exactement au débit et au total dépense. CI du nouveau HEAD à attendre.
- Migrations 054/055 sont du code sur PR #229 seulement; aucune migration exécutée sur production. Migration 053 reçus/dépenses reste inchangée.


## ÉTAT ACTUEL — 9 décembre 2026, 10:16 EST (HEAD synchronisé)

### GitHub et CI
- main : 4af97157a72af3c0d8ddf3c5304e967218456123. PR #227 fusionnée dans main; les quatre workflows du commit de merge ont réussi.
- PR #229 : OPEN / NON MERGED; branche feat/private-receipt-intake-20261208; HEAD synchronisé 5f1cfe56896d8d0093c4ab114a3101a70636341d, base main 4af97157. Le commit 5f1cfe est un merge interne de main dans la branche PR, pas un merge vers main.
- CI 4/4 SUCCESS sur le HEAD exact 5f1cfe : Wave Node20/22, Chromium Editor, Chromium MFA/PostgreSQL, Runtime DB least privilege. Node20/22 : 502 tests, 501 pass, 0 fail, 1 skip. Backup/restore CI synthétique : 48 tables / 815 lignes. Aucune de ces preuves ne certifie la production.

### Parcours produit livré dans la branche PR #229 (pas encore sur main)
- Reçus : page OWNER /internal/receipts/review, upload navigateur conditionnel au coffre privé, chiffrement AES-256-GCM, téléchargement contrôlé, validation PDF/JPEG/PNG et 15 Mio.
- Dépenses : saisie manuelle CAD, persistance append-only avec migration 053 inchangée, approbation/refus OWNER append-only. L'approbation ne poste pas automatiquement au grand livre.
- Banque : migration 054 pour lots CSV, transactions et rapprochements; migration 055 pour garde SQL. Page OWNER /internal/banking, import CSV collé, parser strict main, idempotence par empreinte, CSV brut non conservé, zéro montant exclu. Rapprochement manuel seulement avec dépense déjà approuvée OWNER, débit, montant exact, date <=5 jours et preuve fournisseur. Trigger DB 055 impose approbation et montant exact même si le store est contourné. Aucun journal comptable créé.
- Les migrations 054/055 sont verrouillées dans la branche PR mais non appliquées sur une base; elles ne doivent être exécutées qu'après merge, sauvegarde réelle et procédure opérateur autorisée.

### Reste produit
- Grand livre double entrée, plan comptable, journaux, balance de vérification, bilan et état des résultats.
- Factures récurrentes persistées, propositions/devis et workflow d'acceptation, rapports comptables complets.
- Stripe Checkout autonome et paiements réels restent distincts du webhook d'évidence existant.
- OCR certifié hôte, antivirus, rétention/purge, journal d'accès des reçus, import bancaire OFX/connecté et intégration de relevés externes.
- FreshBooks Canada a déjà été analysé; ne pas refaire l'étude. La parité n'est pas atteinte.

### Gates LIVE — toujours NO-GO
1. Opera Browser Connector : Matt doit activer « Allow AI connection » (état précédent : Browser not connected).
2. Accès Coolify Facturations dédié et validation du volume persistant monté + permissions.
3. Clé privée du coffre et configuration privée des variables requises; aucune valeur de secret dans les notes.
4. PostgreSQL dédié : main est au schéma 053; la branche propose 055. Vérifier 55/55 seulement après intégration et migration opérateur, puis check:runtime-db avec rôle runtime.
5. Sauvegarde chiffrée réelle et restauration réelle de la base dédiée.
6. OWNER réel + MFA vérifié.
7. SMTP Gmail 587 STARTTLS configuré; test réel uniquement avec destination de contrôle et autorisation distincte.
8. SHA réellement servi, TLS, /health, /ready et parcours E2E.

- La branche PR #229 a été synchronisée avec main; la PR reste ouverte. Aucun merge vers main, déploiement, migration production, paiement, émission client, remboursement ou email externe. Le courriel TERMINÉ — Facturations n'est pas envoyé, projet non finalisé.
- Notes GitHub et Google Drive actualisées le 9 décembre 2026; Drive accessible après un 429 temporaire.


## Incrément grand livre — 9 décembre 2026 (branche PR #229)

- Migration 056 proposée : plan comptable tenant-scoped, en-têtes d'écritures, lignes débit/crédit, événement de publication immuable. Le trigger PostgreSQL n'accepte un posting que si les lignes sont équilibrées, débitent un compte EXPENSE, créditent un compte ASSET/LIABILITY, et source = dépense existante approuvée OWNER; la date et le total doivent correspondre et l'auteur doit être un OWNER actif/vérifié. Après publication, aucune ligne additionnelle n'est acceptée.
- Store OWNER : création de comptes, comptabilisation explicite d'une dépense déjà approuvée avec confirmation distincte, rapports balance de vérification, état des résultats et bilan. Pas de posting automatique. Aucun envoi, facture, paiement ou transaction bancaire déclenché.
- UI privée /internal/ledger : plan comptable, formulaire de comptabilisation OWNER, journaux publiés, rapports. Cette fonctionnalité est en cours d'intégration dans la branche PR #229; migration 056 non exécutée et CI à certifier.
- Les écritures initiales ne couvrent que les dépenses. La comptabilisation du chiffre d'affaires, factures émises, paiements, clôture d'exercice et export fiscal restent à construire/revoir.


## Incrément récurrence persistée — 9 décembre 2026

- État GitHub revérifié : main `963b8946165e0e5921bc20332bc18cdf7360e7c5`; PR #229 fusionnée dans ce SHA; PR #227 fusionnée dans `4af97157`; CI du main exact 10/10 SUCCESS. PR #230 est ouverte, documentaire, non fusionnée.
- Reçus/dépenses (053), import bancaire/rapprochement (054/055) et grand livre double entrée/rapports (056) sont désormais présents dans main. Les migrations 053–056 sont du code intégré, pas une preuve d'application en production.
- Nouvelle branche `feat/recurring-invoice-persistence-20261209`: migration 057 proposée, après le lock 056 (052 est déjà utilisé par le registre d'incidents); store PostgreSQL OWNER pour gabarits récurrents immuables, événements CREATED/APPROVED/PAUSED/STOPPED, snapshot hashé, idempotence des brouillons planifiés. La planification crée uniquement des brouillons via le draft store existant; jamais d'émission, envoi ou paiement automatique.
- Tables 057 ajoutées au lock Git et à la matrice de privilèges runtime (SELECT/INSERT seulement, pas UPDATE/DELETE). Tests unitaires ajoutés; CI exacte de la branche à attendre. La migration 057 n'est pas appliquée à une base.
- Reste produit : interface navigateur OWNER pour gabarits/récurrences et file des brouillons planifiés; persistance et workflow complet des propositions/devis (le module pur quote-lifecycle existe, mais pas de store/UI); rappels préparés (sans envoi); projets/temps; OCR hôte, antivirus, rétention et journal d'accès; Stripe Checkout autonome.
- FreshBooks Canada a déjà été analysé dans `docs/COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md`; aucune nouvelle analyse effectuée. Parité non atteinte.
- Gates LIVE NO-GO inchangés : Opera « Allow AI connection », Coolify/volume persistant, clé du coffre, PostgreSQL migrations 57/57 et privilèges runtime réels, backup/restauration réelle, OWNER+MFA réel, SMTP de contrôle autorisé, SHA servi. Aucun déploiement, migration production, émission client, paiement ou email externe.
- Courriel `TERMINÉ — Facturations` non envoyé : projet non finalisé.


## Correctif CI PR #231 — 9 décembre 2026

- HEAD initial `02859e916409c8a44c0974585995f91c9e407377` : `npm run check`, migration integrity check, docs check, Chromium smoke, MFA/PostgreSQL and runtime privilege checks passed. Node20/22 `npm test` failed 2 tests: migration-integrity.test.js still expected 56 migrations after lock 057; recurring-invoice-store test fake DB returned a customer for any ID, so the foreign-customer rejection assertion was invalid.
- Correctifs dans le commit suivant : expected migration count updated to 57; fixture returns a customer only for the expected tenant customer UUID. Rerun CI exact HEAD required; do not reuse earlier failures or any other SHA's results.

## Rapports : export CSV et preuve navigateur (2026-12-12)
- `GET /internal/reports.csv?report=tax|receivables|cashflow|clients|products|proposals&from&to&asOf` : mêmes garde-fous que la page (OWNER, GET seulement, requête stricte, pas de clé admin, no-store, pièce jointe). Montants en décimales issues de cents entiers; noms/descriptions neutralisés contre l'injection de formules tableur (`=`, `+`, `-`, `@`). Lecture seule : rien n'est émis, envoyé ni comptabilisé. Tests : `tests/report-csv.test.js`.
- Preuve navigateur `scripts/browser-smoke-reports.js` (Chromium local, route réelle, données synthétiques, sans base): 401 anonyme, rendu à 420 px sans défilement horizontal, échappement HTML, filtre de période, téléchargement CSV, vue EN. Lancée à la main (Playwright n'est pas dans le dépôt); pas une preuve de production.

## Relevés de compte client (2026-12-12)
- `customerStatements` (pur, `src/sales-reports.js`) : par client, solde d'ouverture avant la période, puis factures (débit), paiements vérifiés (crédit) et remboursements (débit) avec solde courant; preuves SYNTHETIC_TEST exclues et comptées. Affiché dans `/internal/reports` (FR/EN/ES) et exportable (`report=statements`). Lecture seule : aucun relevé n'est envoyé au client (l'envoi exigerait un « oui » de Matt par item). Aucune migration ni nouveau droit SQL.

## Import bancaire OFX (2026-12-12)
- `src/bank-ofx-import.js` (pur, borné 2 Mio / 5000 lignes) : relevé OFX 1.x SGML ou 2.x XML, CAD seulement, converti en CSV strict puis validé par le parseur existant (centimes entiers, formules neutralisées, empreintes, idempotence, portée entreprise). Ligne invalide comptée comme rejetée. Aucune connexion bancaire, aucun fichier conservé, aucun appariement ni écriture. Tests : `tests/bank-ofx-import.test.js`. Non vérifié sur un vrai fichier de banque.

## Vue d'ensemble OWNER (2026-12-12)
- `/internal/overview` (GET seulement, OWNER, FR/EN/ES, lien depuis le tableau de bord OWNER) : ventes et taxes facturées du mois en cours, paiements/remboursements vérifiés, total à recevoir et en retard, et « À réviser » (brouillons en attente, modèles récurrents approuvés, brouillons créés par récurrence). La « notification » des brouillons récurrents n'existe que dans cette page : aucun courriel, aucune poussée, aucun rappel créé. Les totaux de brouillons ne sont jamais présentés comme des revenus. Le tableau de bord partagé et son API JSON (indicateurs revenus à `false`) sont inchangés. Données dérivées des mêmes lectures que `/internal/reports`; aucune migration, aucun droit SQL.

## Preuve navigateur de la vue d'ensemble (2026-12-12)
- `scripts/browser-smoke-reports.js` couvre aussi `/internal/overview` sur la route réelle (Chromium, 420 px, données synthétiques, sans base) : 401 anonyme, titre, période du mois en cours, avis « rien n'a été émis ni envoyé », aucun formulaire, aucun défilement horizontal. Lancé à la main (Playwright hors CI); pas une preuve de production.

## Cadrage de trois chantiers (2026-12-12)
- `docs/CADRAGE_TROIS_CHANTIERS_2026-12-12.md` : options et recommandations pour le sélecteur d'entreprise, les taxes par défaut par fiche client et le navigateur réel en CI (constat : la CI exécute déjà des parcours Chromium sans Playwright; les smokes devis/rapports/vue d'ensemble utilisent Playwright non déclaré et restent manuels). Document seulement; décisions à Matt.

## Smoke Chrome en CI des pages lecture seule (2026-12-12)
- `scripts/browser-smoke-readonly-pages.js` + étape dans `.github/workflows/browser-smoke.yml` : le Chrome du runner (`--dump-dom`, échec franc s'il manque) rend `/internal/reports` et `/internal/overview` pour un OWNER synthétique connecté (cookie posé par une route de test), vérifie l'échappement, l'absence de formulaire, FR/EN et le refus anonyme. Aucune dépendance ajoutée, aucune base. Ne couvre ni clics ni téléchargements; devis et CSV restent couverts autrement (voir cadrage).
