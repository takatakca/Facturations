# Facturations / Interac — audit indépendant de finalisation

Date : 14 décembre 2026 (HNE)  
Dépôt : [takatakca/Facturations](https://github.com/takatakca/Facturations)  
Production cible : https://facturations.bolon.ca

## 1. Résumé de décision

**NOT FINALIZED / NOT LIVE-CERTIFIED — NO-GO.** La CI du code et des tests synthétiques est distincte de la disponibilité réelle, du SHA servi, de la base PostgreSQL dédiée, du compte OWNER/MFA et des paiements. Aucune déclaration 100 % LIVE n'est justifiée.

Cette passe est restée en lecture seule pour la production. Aucun déploiement, redémarrage, migration, écriture DB réelle, changement DNS/secret, paiement, remboursement, émission de facture, courriel, achat, reset ou déconnexion n'a été effectué.

## 2. GitHub — preuves exactes

- `main` : `f5d6f0302686dcbcd67dbb57a150359bf9735703` (merge #301).
- Quatre workflows push sur ce SHA/main : SUCCESS — runtime DB least privilege (49017202664), Chromium MFA/PostgreSQL (49017202705), Chromium editor smoke (49017202665), Wave connector/draft tests (49017202697). CI ne prouve pas le déploiement.
- PR #315 : OPEN/DRAFT, HEAD `bf3d755b2239e4e3e5cb83af3c76c187b362c480`. 4/4 workflows pull_request et 4/4 push SUCCESS sur ce HEAD. Node 20/22, `npm run check`, `npm test`, verrou des migrations et sauvegarde/restauration PostgreSQL jetable SUCCESS. PR de tests seulement; aucune fusion.
- PR #313 : guide TLS/Coolify, OPEN/DRAFT. PR #314 : diagnostic de route de sonde, OPEN/DRAFT. Les workflows de régression de #314 sont verts, mais son job de sonde publique est SKIPPED en pull_request; ne pas présenter ce job comme une preuve LIVE.
- PR #316 : présente note documentaire, OPEN/DRAFT. Elle met à jour WORKLOG, PROJECT_STATUS, la revue concurrentielle et ce rapport; aucun changement d'exécution.

## 3. Production — preuve et limite

Dernière sonde planifiée connue sur le SHA de main : [run 49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800), [job 151379199132](https://github.com/takatakca/Facturations/actions/runs/49207464800/job/151379199132), lancé le 14 décembre à 03:45:20Z. Le job a échoué avec :

`PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=HTTP_503`

Le journal ne nomme pas la route en échec et ne fournit pas de cause applicative. Le code vérifie `tlsAuthorized` et l'expiration du certificat avant d'examiner le statut HTTP; ainsi, le résultat `HTTP_503` prouve que le runner GitHub a résolu l'hôte et établi une session HTTPS avec un certificat accepté pour la requête fautive. Ce résultat ne permet toutefois pas de distinguer une réponse 503 du proxy d'une réponse de l'application, ni `/health` de `/ready`. Ne pas redéployer ou modifier les variables à partir du seul 503.

Les GET du lecteur Web vers la racine, `/health` et `/ready` sont « not accessible via this tool » : aucun code HTTP, TLS ou SHA servi n'a été reçu. Ce constat n'est ni un nouveau 503 ni une preuve de panne DNS. Pas d'accès opérateur Coolify/DB dans cette passe.

Non certifié : identité de ressource, domaine/Host/SNI, proxy, image/digest/SHA actif, dernier déploiement, logs, TLS courant, PostgreSQL dédié, migrations réelles 001–060, privilèges runtime, backup chiffré + restauration, coffre privé de reçus, OWNER/MFA, isolation E2E, PDF/client, SMTP, Stripe et monitoring.

## 4. Interac — constat dans le code

Le chemin de preuve fournisseur vérifié relu dans main est le webhook Stripe signé (migration 046). Aucun adaptateur/webhook Interac vérifié ni contrat/API bancaire autorisé n'a été trouvé dans le dépôt.

Le store d'import bancaire accepte CSV/OFX et persiste des lignes CAD. Le rapprochement est OWNER-only et ne traite que les débits négatifs associés à des dépenses approuvées. Les crédits entrants ne sont pas rapprochés à des factures par ce flux. Par conséquent, ni import CSV/OFX, ni courriel de notification, ni capture d'écran, ni référence saisie manuellement ne constitue seul une preuve d'encaissement et ne doit faire passer une facture à `PAID`.

### Rails officiels possibles — à ne pas confondre

**Interac e-Transfer Business Request Money** : Interac décrit l'intégration dans un site Web, une application, un QR code ou une facture. L'activation se fait par l'intermédiaire d'une institution financière participante; la page officielle consultée nomme BMO, CIBC, DC Bank, Peoples Trust et Scotiabank. L'entreprise doit contacter sa banque pour obtenir l'accès et les modalités.

**BMO Instant Payments API** : si BMO est l'institution bancaire retenue, le portail développeur BMO décrit une API Instant Payments réglée via Interac, avec OAuth 2.0, Sandbox, demande de préproduction et demande distincte d'accès Production. Pour ce flux BMO, `ACTC` signifie validation initiale réussie, `ACSP` signifie règlement en cours et `ACCC` signifie crédit complété côté bénéficiaire. Seul `ACCC` est le statut terminal Interac documenté. Ce flux API BMO ne doit pas être assimilé sans vérification contractuelle à Business Request Money.

Aucun mandat bancaire, contrat de participation, accès Sandbox/Production, consentement, identifiant d'application ou secret autorisé pour Facturations n'est attesté. Aucun appel bancaire ni transaction n'a été fait.

### Critères d'acceptation avant un adaptateur

1. Source serveur authentifiée et contrat bancaire autorisé; schéma d'événements officiel.
2. Identifiant de transaction stable et identifiant d'événement; idempotence et rejeu, y compris doublon importé par un autre lot.
3. Montant CAD en centimes; correspondance exacte entreprise + facture + montant + devise.
4. Reconnaissance seulement sur le statut final documenté par le fournisseur (BMO Interac : ACCC); ACTC/ACSP ne sont pas PAID.
5. Paiements partiels, trop-perçus/crédits client, paiements sans facture, remboursements/contre-écritures et événements en concurrence.
6. Journal append-only, contrôle OWNER, isolation tenant, reprise après interruption et audit comptable/fiscal.
7. Tests synthétiques sur PostgreSQL isolé avant homologation; aucun essai réel sans approbation spécifique.

## 5. Concurrence — constat du 14 décembre

- **QuickBooks Canada** : factures payables en ligne par carte, Apple Pay ou bank payment, avec enregistrement et rapprochement automatiques; Interac e-Transfer peut aussi être indiqué séparément sur la facture comme méthode de paiement manuelle. Ce n'est pas une preuve d'intégration Business Request Money.
- **FreshBooks Canada** : rapprochement via connexion bancaire ou import CSV; associe les paiements de factures et autres écritures, mais les entrées d'argent non traitées par paiements en ligne doivent être ajoutées manuellement.
- **Zoho Books Canada** : la page officielle des intégrations consultée liste des passerelles comme Stripe, Authorize.Net, PayPal et Payflow Pro selon pays; aucune passerelle Interac dédiée n'y est nommée.
- La revue détaillée et les liens sources sont ajoutés à [COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md](COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md).

## 6. Prochaines actions — sans contournement

1. **Opérateur** — inspection READ-ONLY de la seule ressource Facturations dans Coolify : identité, domaine/Host/SNI, proxy, conteneur/healthcheck, image/digest/SHA, événements et logs expurgés.
2. **Opérateur** — prouver la base dédiée, TLS `verify-full`, registre réel 001–060, `check:runtime-db`, backup chiffré et restauration isolée. Aucune migration réelle sans autorisation distincte.
3. **Propriétaire** — confirmer l'institution financière et le rail choisi (Business Request Money ou API Instant Payments), obtenir mandat, onboarding, documentation des statuts, Sandbox et accès Production.
4. **Ingénierie** — construire l'adaptateur seulement après réception des documents bancaires; tests PostgreSQL synthétiques, statut final strict, idempotence, partials et reversals.
5. **Propriétaire / comptable / juriste** — approuver les règles de comptabilisation, frais, taxes, remboursements, confidentialité/Loi 25 et parcours client.
6. **Certification LIVE** — OWNER/MFA réel, isolation, PDF/client, sauvegarde/restauration, SMTP de contrôle autorisé, paiements uniquement après approbation séparée et monitoring.

## 7. Sources officielles consultées

- Interac Business Request Money : https://www.interac.ca/en/payments/business/interac-e-transfer-business-request-money/
- BMO Developer Portal FAQ : https://developer.bmo.com/api/commercial/faq
- QuickBooks Canada Payments : https://quickbooks.intuit.com/ca/payments/
- QuickBooks Canada — methods accepted on invoices : https://quickbooks.intuit.com/ca/resources/invoicing/what-is-included-on-an-invoice/
- FreshBooks — bank reconciliation : https://support.freshbooks.com/hc/en-us/articles/360020333092-What-is-bank-reconciliation
- Zoho Books Canada — integrations : https://www.zoho.com/ca/books/help/settings/integrations.html


## Addendum — 14 décembre 2026, revalidation indépendante de la sonde

- `main` reste au SHA `f5d6f0302686dcbcd67dbb57a150359bf9735703`. Les quatre derniers workflows push contrôlés sur ce SHA sont SUCCESS : Wave connector/draft tests `49231817591`, Chromium editor `49231817595`, Chromium MFA/PostgreSQL `49231817598` et runtime DB least privilege `49231817652`. Ils attestent seulement les contrôles CI.
- Relance ciblée, sans écriture, du job public de [run 49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800) : nouveau job `151459814289` échoué de nouveau à `2026-12-14T07:07:59Z` avec `PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=HTTP_503`. Le job d’origine `151379199132` avait déjà retourné le même code à `2026-12-14T03:45:21Z`. Le script sur main ne publie pas la route fautive; les deux résultats prouvent un DNS et un TLS acceptés par le runner pour chaque requête qui a renvoyé 503, mais ne permettent pas de dire si `/health` ou `/ready` a échoué, ni de distinguer proxy et application ou d'attribuer la cause à Coolify/PostgreSQL/variables.
- Le candidat de diagnostic [PR #314](https://github.com/takatakca/Facturations/pull/314), HEAD `de45978dfd1b6919c9f3036bbc6dad6dd9390ce6`, a 5/5 conclusions de workflow SUCCESS sur `pull_request`; dans le workflow « Public production HTTPS evidence », seuls les tests de régression hors ligne ont tourné et le job public a été SKIPPED conformément à sa condition PR. Le patch ajoute un chemin autorisé (`/health` ou `/ready`) au diagnostic sans relâcher TLS/SHA ni journaliser corps, en-têtes ou erreurs brutes; il ne répare pas le serveur et ne donne pas rétroactivement la route du 503.
- Tentative indépendante depuis cet exécuteur : `curl` sur HTTPS racine, `/health`, `/ready` et HTTP racine a échoué `curl: (6) Could not resolve host`. C'est une limite de résolution DNS de cet environnement, pas une preuve de panne DNS publique. Le lecteur web n'a pas obtenu de réponse HTTP. Les requêtes curl de cet exécuteur n'ont pas atteint le serveur à cause de sa propre résolution DNS; indépendamment, le runner GitHub a validé TLS avant de recevoir les 503. Aucun SHA servi n'est certifié par ces lectures.
- Le contexte Browser local est indisponible (« originating browser context »). Aucune session Coolify, ressource hôte, console/DB PostgreSQL ou connecteur opérateur n'est accessible. L'intégration Google Drive est déclarée `DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false`; ce rapport met donc à jour GitHub uniquement et ne prétend pas avoir modifié la note Drive.
- **Décision sûre et réversible :** ne pas redéployer, redémarrer, changer de variables/DNS, exécuter `ops:prepare-db` ou toucher au service à partir du seul 503. L'étape qui peut attribuer la cause est une inspection opérateur READ-ONLY de l'unique ressource Facturations : Host/SNI et route proxy, image/digest/SHA, état/healthcheck du conteneur, événements et logs expurgés au même instant; ensuite lecture seule du endpoint DB dédié et de son registre/permissions. Ne modifier qu'après preuve de la cause et autorisation applicable.
- Toujours **NOT LIVE-CERTIFIED / NO-GO** : pas de SHA actif attesté, TLS public validé, `/health` et `/ready` 200 ensemble, migrations 001–060 vérifiées sur la base dédiée, sauvegarde/restauration réelle, OWNER/MFA et parcours E2E confirmés. Aucun déploiement, redémarrage, migration, écriture DB, paiement, remboursement, émission, courriel ou achat n'a eu lieu.

## Addendum — 14 décembre 2026, test PostgreSQL, RLS et nouvelle sonde LIVE

### GitHub — état exact après le travail indépendant

- main reste exactement f5d6f0302686dcbcd67dbb57a150359bf9735703. Les quatre derniers workflows push main contrôlés sont SUCCESS : Wave connector/draft 49231817591, Chromium editor 49231817595, Chromium MFA/PostgreSQL 49231817598 et runtime least privilege 49231817652.
- PR #317 reste OPEN/DRAFT, branche tests/interac-bank-credit-isolation-20261214, HEAD 5bd5460f65b52fddd57f439dac03b46493846ea4, base main f5d6f0302686dcbcd67dbb57a150359bf9735703. CI exacte : 4/4 workflows pull_request SUCCESS et 4/4 workflows push SUCCESS (runs 49236182292/82272/82317/82328 et 49236178777/78725/78823/78824).
- Sur les deux jobs Node 20 et Node 22 de la matrice PR, le nouveau sous-test PostgreSQL « bank imports are idempotent and tenant-scoped; incoming credit cannot reconcile as an expense » est PASS. Chaque suite rapporte 734 tests, 733 pass, 0 fail, 1 skipped. Les étapes npm ci, npm audit, verrou d'intégrité des migrations, setup-test-db, npm run check, npm test et backup/restore PostgreSQL jetable sont SUCCESS. Les deux jobs Node du push exact-head passent aussi.
- Le nouveau test crée deux tenants fictifs uniques sur localhost /facturations_test, vérifie la course de doublon, l'indépendance tenant, le refus de session OWNER étrangère, le refus d'un crédit bancaire positif face à une dépense approuvée, le garde-fou DB migration 055 (23514), et l'absence d'écriture de paiement/grand livre. Aucun fournisseur ou compte bancaire n'est appelé.
- PR #315 reste OPEN/DRAFT, HEAD bf3d755b2239e4e3e5cb83af3c76c187b362c480, 4/4 PR + 4/4 push SUCCESS. PR #314 HEAD de45978dfd1b6919c9f3036bbc6dad6dd9390ce6, 5/5 PR SUCCESS; le job de preuve publique est SKIPPED en pull_request. PR #316 était à HEAD fd98c6a7ea9f42b0447b73a3733da1ffee69041a avec 4/4 PR + 4/4 push SUCCESS avant cette nouvelle mise à jour documentaire; le nouveau HEAD doit repasser CI.
- Recontrôle historique des branches demandées : #13, #16, #17 et #19 fermées/fusionnées, leur CI PR et push historique 2/2 SUCCESS; #18 fermée/non fusionnée, sa CI PR et push historique 2/2 FAILURE. Aucune branche historique rouverte ni modifiée.

### RLS — écart explicite

La revue des migrations et du code ne trouve pas de ENABLE ROW LEVEL SECURITY ni de CREATE POLICY sur les tables tenant. Les tests actuels valident le périmètre applicatif business_id, les sessions OWNER, les clés étrangères composées et le rôle runtime sans BYPASSRLS. Ce n'est pas une RLS PostgreSQL active. Le test #317 prouve une isolation au niveau store/application sur PostgreSQL jetable, pas une politique RLS. Ne pas déclarer la RLS activée ou certifiée. Une migration RLS, un contexte tenant transaction-local et des tests sous rôle runtime exigeraient une conception et une revue séparées; aucun changement SQL/RLS n'est inclus.

### Remboursements — couverture existante, portée synthétique

Le test main tests/payment-evidence-store.integration.test.js couvre les événements synthétiques idempotents, les conflits de réutilisation d'identifiant, l'absence de parent de remboursement, la filiation du remboursement au paiement d'origine sur la même facture, les remboursements partiels, le trop-perçu et l'état REFUND_EXCEEDS_PAYMENTS, les refus DB de filiation inter-facture et remboursement-vers-remboursement, la lecture tenant et l'immutabilité append-only. Cela n'exécute aucun remboursement réel et ne constitue pas une intégration Interac. L'adaptateur Interac et ses règles de reversal/refund restent à définir après contrat bancaire.

### Production — nouvelle tentative publique en lecture seule

- Run planifié main 49207464800, job latest-attempt 151471954048, exécuté le 14 décembre à 07:34:15–07:34:26Z : échec de l'étape « Actual external HTTPS certificate + HTTP + PostgreSQL readiness proof » avec PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=HTTP_503.
- Le script main autorise uniquement /health puis /ready, séquentiellement; il vérifie TLS/certificat avant le statut HTTP, mais n'inscrit pas la route qui a échoué. Le journal du job ne permet donc pas de distinguer /health de /ready ni proxy de l'application. Le runner a reçu un HTTP 503 après validation TLS; aucune cause ne peut être attribuée.
- Les GET web directs sur racine, /health et /ready sont restés « not accessible via this tool ». Le curl indépendant antérieur a échoué à résoudre l'hôte depuis cet environnement (curl 6), ce qui n'établit pas une panne DNS publique. Aucun SHA servi n'a été vérifié.
- Toujours aucun accès opérateur Coolify/DB; aucun diagnostic de ressource, aucune lecture de base réelle, aucun déploiement/redémarrage/migration/écriture. État : NOT LIVE-CERTIFIED / NO-GO.

### Revue concurrentielle

La revalidation officielle Canada du 14 décembre est ajoutée dans COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md : Interac Business Request Money exige une institution financière participante; BMO Instant Payments sépare Sandbox, Pre-Production et Production et documente ACTC/ACSP/ACCC; QuickBooks Canada documente bank payments (1 %, plafond 100 000 $, 3–4 jours ouvrables, onboarding QuickBooks Payments); FreshBooks documente connexion bancaire ou CSV et ajout manuel des entrées d'argent hors paiement en ligne; Zoho documente les passerelles et l'import/règles/rapprochement bancaires sans passerelle Interac nommée dans la page Canada consultée. Aucun accès fournisseur ni formulaire n'a été demandé.

### Prochaines actions sans décision cachée

1. Opérateur : inspection READ-ONLY de la ressource Facturations et des logs expurgés pour identifier l'origine/route du 503; aucune relance aveugle ni changement.
2. Opérateur : prouver SHA/image, TLS public, /health + /ready 200, base dédiée 001–060, rôle runtime et sauvegarde/restauration.
3. Propriétaire : confirmer banque/rail, contrat/mandat, Sandbox, schéma et statut terminal.
4. Ingénierie : seulement après contrat, définir adaptateur, idempotence fournisseur, paiements partiels, trop-perçus, remboursements/contre-écritures et vraie RLS si exigée.
5. Garder #314/#315/#316/#317 ouverts en brouillon jusqu'à revue humaine. Aucun merge, email, transaction, remboursement, achat ou changement production.



## Revalidation indépendante — 14 décembre 2026, 02:57 EST

### Exact-head CI
- `main` reste `f5d6f0302686dcbcd67dbb57a150359bf9735703`; les quatre workflows Push observés sur ce SHA sont SUCCESS (runs 49231817591, 49231817595, 49231817598, 49231817652).
- PR #314 HEAD `de45978dfd1b6919c9f3036bbc6dad6dd9390ce6`: 5/5 workflows PR, 4/4 Push. Le job public est SKIPPED en événement pull_request.
- PR #315 HEAD `30c0636624b2a662d352d6bf4514830271b1bc1a`: 4/4 PR + 4/4 Push. Node 20/22 passent `npm audit`, migration lock, `npm run check`, tests et restauration PostgreSQL jetable.
- PR #316 HEAD `b88b7be56040844d6fbb6ac218c8f215fcb3aa81`: 4/4 PR + 4/4 Push. Les jobs Node 20/22 passent `npm audit`, migration lock, vérification docs, tests et restauration PostgreSQL jetable.
- PR #317 HEAD `5bd5460f65b52fddd57f439dac03b46493846ea4`: 4/4 PR + 4/4 Push. Node 20/22 : 734 tests, 733 pass, 0 fail, 1 skip; migration lock, `npm run check`, npm audit et backup/restore PostgreSQL jetable passent. Le test d'intégration est volontairement skip si `FACTURATIONS_TEST_DATABASE_URL` est absent; quand activé, il refuse tout hôte non local et toute base autre que `/facturations_test`.

### Production / domaine
- Dernier workflow planifié sur main : run 49207464800, job public 151471954048, échec exact `PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=HTTP_503` à 2026-12-14T07:34:24Z. Le log n'enregistre pas la route fautive.
- `scripts/verify-public-production.js` utilise `https://facturations.bolon.ca`, `rejectUnauthorized:true`, valide la confiance et l'expiration du certificat avant le statut HTTP, puis vérifie `/health` et `/ready` séquentiellement. TLS a donc été accepté pour la requête qui a retourné 503; route et origine restent inconnues.
- `src/server.js` confirme que `/ready` retourne 503 lorsque la vérification PostgreSQL échoue. Cela rend PostgreSQL plausible mais ne prouve pas que le 503 observé vient de PostgreSQL plutôt que du proxy ou de `/health`.
- Les ouvertures Web de `billing.takatak.ca` et `facturations.bolon.ca` n'ont pas fourni de réponse HTTP/TLS exploitable. Aucune référence `billing.takatak.ca` n'a été trouvée dans le dépôt; le domaine canonique documenté reste `facturations.bolon.ca`. Alias à confirmer par l'opérateur.
- Le lock du dépôt est à 60/60 migrations (001–060); le ledger réel Coolify reste inconnu. La CI de restauration est synthétique et ne prouve pas le backup/restore de production.

### Interac, remboursements et RLS
- PR #317 est une protection de crédits CSV/OFX et d'idempotence de lots, pas un adaptateur Interac. Aucun appel banque, événement de paiement, écriture GL ou changement de facture n'est introduit.
- Le code paiement existant est Stripe-specific. Les tests PostgreSQL de remboursements existants utilisent `SYNTHETIC_TEST`; ils couvrent la lignée, les doublons, le remboursement partiel, l'anomalie de dépassement et l'isolation. Ils ne valident aucun remboursement Interac.
- Aucune politique RLS ni activation RLS n'a été trouvée dans les migrations main. L'isolation repose aujourd'hui sur les prédicats `business_id`, les contraintes composites et les contrôles applicatifs; le rôle runtime possède des droits communs sur les tables. Le préflight refuse déjà superuser, owner et BYPASSRLS.
- Préparation détaillée des contrats Interac, tests de remboursements et design RLS : [INTERAC_RLS_REFUND_TEST_PLAN.md](INTERAC_RLS_REFUND_TEST_PLAN.md).

### Prochaine collecte opérateur
Suivre exactement la checklist §5 de [INTERAC_RLS_REFUND_TEST_PLAN.md](INTERAC_RLS_REFUND_TEST_PLAN.md) : confirmer alias DNS/Host/SNI, capturer la route du 503, vérifier TLS, SHA complet des deux endpoints, deployment/image Coolify, PostgreSQL dédié + 60/60 migrations + rôle runtime, puis backup/restore isolé après autorisation. Aucun redémarrage ou changement de production n'est autorisé par cette collecte.


## Correction de HEAD PR #316 après la mise à jour des notes

Le dernier commit documentaire a avancé la branche PR #316 au SHA `e1e086db7b6e9452329fa4de6d35783fca766110`. Les checks précédents sur `b88b7be5` ne certifient pas ce nouveau SHA. Les quatre workflows Pull Request (runs 49240970334, 49240970427, 49240970428, 49240970597) et les quatre Push (49240961872, 49240961812, 49240961816, 49240961850) étaient QUEUED au moment de cette note. PR #316 reste OPEN/DRAFT; les cinq fichiers changés sont uniquement WORKLOG et documents Markdown.

## Règle de certification du HEAD documentaire

Cette reprise a produit plusieurs commits documentaires successifs sur la branche PR #316. Les SHA mentionnés dans les entrées antérieures (notamment `b88b7be5`, `e1e086db`, `562ae728`) sont historiques. Pour éviter toute fausse certification, le SHA exact courant doit toujours être lu depuis le champ `head_sha` de PR #316; les workflows PR et Push doivent tous être terminés sur ce même SHA. Les résultats d'un HEAD précédent ne se transfèrent jamais. Aucun code runtime ni migration n'est modifié par cette PR.

## Addendum — inventaire RLS et préparation transactionnelle (14 décembre 2026, 04:20 HNE)

L'audit statique complet des migrations 001–060 sur main `f5d6f0302686dcbcd67dbb57a150359bf9735703` trouve 58 tables tenant avec `business_id`; les grants runtime SELECT couvrent 56 tables + 2 vues, et excluent les deux tables de récupération MFA. Aucun RLS/policy n'est activé dans le code SQL versionné. Inventaire : [RLS_TENANT_RELATION_INVENTORY_2026-12-14.md](RLS_TENANT_RELATION_INVENTORY_2026-12-14.md).

Les deux vues de synthèse conservent le tenant dans les clés, mais n'ont pas `security_invoker=true`. La PR [#318](https://github.com/takatakca/Facturations/pull/318) prépare le contexte `app.business_id` transaction-local pour les deux stores de lecture et ajoute tests A→B→A, rollback et refus de lecture interentreprises. HEAD `f9525178a57a0ee1002848a27198b47cf2bb82dd`, OPEN/DRAFT; CI exacte encore QUEUED/IN_PROGRESS au relevé. Aucun RLS réel n'est prouvé.

Aucune base Supabase ou PostgreSQL de production n'a été interrogée. Le périmètre Facturations reste la PostgreSQL dédiée Coolify; l'opérateur doit prouver la version, le registre appliqué 001–060, les rôles, les vues et le backup/restore. Le dernier probe public connu reste HTTP 503 après validation TLS, route et origine inconnues. Aucun adaptateur Interac, contrat bancaire, sandbox ou événement final fournisseur n'est attesté. NO-GO / NOT LIVE-CERTIFIED.

## Addendum CI exact-head #318 — 14 décembre 2026, 04:42 HNE

PR #318 HEAD `f9525178a57a0ee1002848a27198b47cf2bb82dd` : 4/4 workflows PR + 4/4 push SUCCESS. Node 20 et Node 22 exécutent `npm run check` et `npm test` : 737 tests, 736 pass, 0 fail, 1 skip chacun. Les nouveaux tests tenant-inventory, vues, helper transaction-local et A→B→A/rollback sont PASS; le test PostgreSQL jetable A→B→A a réellement tourné. Backup/restore CI synthétique : 59 tables, 900 lignes, SHA-256 `d2858e034d8258265e3eb9ebad7116e231b417e8112bd9ca80fffa9c7df4ad61`. PR #318 demeure OPEN/DRAFT; aucune migration ni opération production.

La nouvelle tête documentaire #316 doit encore passer ses huit workflows exact-head. Les GET Web directs /health et /ready restent inaccessibles depuis cette session; la dernière sonde GitHub connue est HTTP_503 après validation TLS, sans route/origine/SHA servi déterminés.

## Revalidation publique route par route — 14 décembre 2026, 07:53 HNE

### Preuve réseau exacte

Le job public GET-only [151656446079](https://github.com/takatakca/Facturations/actions/runs/49290516354/job/151656446079) du run [49290516354](https://github.com/takatakca/Facturations/actions/runs/49290516354) a terminé SUCCESS sur le commit de diagnostic `a9bf548368d3d88f0580f38eae9edd614ae1af11`. Résultat `checkedAt=2026-12-14T12:53:31.317Z`, origine `https://facturations.bolon.ca`, SHA main attendu `f5d6f0302686dcbcd67dbb57a150359bf9735703` :

| Route | HTTP | TLS | Content / signature autorisée | Service / SHA |
|---|---:|---|---|---|
| `/health` | 503 | autorisé; certificat valide jusqu'au `2027-03-06T20:06:13Z` | HTML, `HOSTING_SITE_NOT_AVAILABLE` | service inconnu; build inconnu |
| `/ready` | 503 | autorisé; certificat valide jusqu'au `2027-03-06T20:06:13Z` | HTML, `HOSTING_SITE_NOT_AVAILABLE` | service inconnu; build inconnu |

Les deux routes ont la même signature de page « Site not available ». Le diagnostic n'a journalisé ni corps HTML brut, ni en-têtes bruts, ni adresse IP, ni secret. `serverFamily=unknown`; `Via`, `Location` et `Retry-After` absents. `liveCertified=false` reste imposé dans le résultat.

### Interprétation limitée mais plus discriminante

- `src/server.js` sur main renvoie HTTP 200 JSON pour `/health` si le handler Facturations reçoit la requête. Recevoir HTTP 503 HTML placeholder sur `/health` **et** `/ready` signifie que les requêtes publiques n'atteignent pas les handlers JSON de l'application.
- Le scénario n'est donc pas simplement une `/ready` qui refuse PostgreSQL alors que `/health` fonctionne. La piste P0 est l'edge/route hôte : domaine non attaché à la bonne ressource Facturations, aucun déploiement actif, conteneur arrêté/non sain, ou liaison proxy/port/réseau erronée.
- Le Dockerfile Facturations expose le port 3000 et définit un HEALTHCHECK `scripts/container-healthcheck.js`. Ce healthcheck fait localement un GET `/ready` et exige HTTP 200 + `{ok:true,service:'takatak-wave'}`. `/ready` exige une connexion PostgreSQL et les tables `invoice_customers`, `facturations_catalog_products`, `facturations_catalog_product_events` avec lecture effective du rôle runtime. Un défaut DB/schéma/grant pourrait donc rendre le conteneur unhealthy et conduire le proxy à servir le placeholder, mais **ce mécanisme n'est pas prouvé sans l'état de healthcheck et les logs Coolify**.
- Cause interne exacte non attribuée : le job ne reconnaît pas le serveur (aucun header famille), et ne peut distinguer mapping domaine, absence d'image/déploiement actif, conteneur down/unhealthy, port/proxy, ou readiness bloquée ayant retiré le conteneur du routage.

### Action opérateur ciblée — READ-ONLY seulement

1. Sur la seule ressource Coolify Facturations : vérifier le domaine `facturations.bolon.ca`, Host/SNI et l'application cible; noter l'identifiant de ressource sans secret.
2. Relever le dernier déploiement : image/digest, SHA complet, timestamp et statut; état du conteneur, raison/exit code s'il est arrêté, résultat exact du Docker healthcheck et port interne 3000/réseau vers proxy.
3. Lire les logs expurgés de démarrage/app/healthcheck autour de la mesure `12:53:31Z`; ne publier ni variable, ni URL de base, ni stack trace brute, ni donnée client.
4. Si le conteneur existe mais est unhealthy, examiner ensuite **en lecture seule** la connexion TLS `verify-full` à la base PostgreSQL dédiée, le registre réellement appliqué 001–060, et le rôle runtime sur les trois relations requises par `/ready`. Aucun `ops:prepare-db`/DDL/migration dans cette phase.
5. Après attribution de la cause et autorisation applicable, corriger le mapping/healthcheck/deployment de façon ciblée puis relancer une preuve stricte avec le SHA complet attendu sur `/health` et `/ready`. Pas de redémarrage ou redéploiement à l'aveugle.

### GitHub / accès

- `main` est toujours protégé et inchangé à `f5d6f0302686dcbcd67dbb57a150359bf9735703`.
- PR #314 est OPEN/DRAFT, HEAD `a9bf548368d3d88f0580f38eae9edd614ae1af11`. Le diagnostic GET push est SUCCESS; les autres jobs exact-head sont encore QUEUED/IN_PROGRESS au moment du relevé. Les résultats des anciens HEAD ne s'appliquent pas.
- Google Drive est toujours `DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false`; aucune lecture ni écriture Drive ne peut être revendiquée dans cette session. Ce rapport est synchronisé GitHub seulement.
- Aucun accès Coolify ou PostgreSQL production, aucun redémarrage, déploiement, migration, écriture SQL, changement DNS/secrets, achat, paiement, facture réelle, courriel ou déconnexion n'a eu lieu.

**Statut : NOT LIVE-CERTIFIED / NO-GO.** La nouvelle preuve localise désormais le symptôme public comme une page de placeholder d'hébergement sur les deux routes. La correction demande une inspection opérateur en lecture seule; le SHA actif, l'image, l'état du conteneur, le registre réel, les privilèges, backup/restore, OWNER/MFA et E2E restent non certifiés.
### Complément de routage / healthcheck (lecture des handlers main)

- `src/server.js` renvoie JSON HTTP 200 sur `/health` si le handler applicatif est atteint. `src/production-edge-guard.js` refuse un Host différent de l'origine configurée ou `X-Forwarded-Proto` différent de `https` avec HTTP 421 et JSON `SECURE_PROXY_REQUIRED`. La page actuellement observée (HTTP 503 HTML `HOSTING_SITE_NOT_AVAILABLE`) indique donc que le proxy/route ne transmet pas cette requête au handler HTTP Facturations.
- Le Dockerfile déclare le healthcheck `scripts/container-healthcheck.js`. Celui-ci fait un GET sur loopback `/ready`, avec `Host` dérivé de `FACTURATIONS_PUBLIC_ORIGIN` et `X-Forwarded-Proto: https`; il exige HTTP 200 et `{ok:true,service:'takatak-wave'}`. Il peut donc retirer le conteneur du routage si l'application ne démarre pas ou si `/ready` échoue.
- Le garde de config production exige `FACTURATIONS_DATABASE_URL` + `FACTURATIONS_BUSINESS_ID`, `FACTURATIONS_PUBLIC_ORIGIN`, la clé TOTP et `FACTURATIONS_TRUST_PROXY=1`. `src/readiness-probe.js` exige la base PostgreSQL et trois relations de readiness (`invoice_customers`, `facturations_catalog_products`, `facturations_catalog_product_events`) accessibles au rôle runtime.
- Conclusion prudente : la couche publique est en placeholder; l'origine interne peut être une route/domaine ou un conteneur non sain. Si le healthcheck échoue, les causes candidates incluent configuration de démarrage, Host/proxy interne, connectivité PostgreSQL, état des migrations ou grants de rôle. Elles nécessitent logs et état Coolify; aucune n'est prouvée ici. L'absence de HTTP 421 JSON ne doit pas être interprétée comme une preuve que la config Host/XFP est correcte, car le handler peut ne pas être atteint.
### Complément Coolify officiel — distinguer maintenance, fallback proxy et conteneur unhealthy

Il ne faut pas inférer « conteneur arrêté » du seul HTML `HOSTING_SITE_NOT_AVAILABLE` : les documents officiels Coolify montrent trois cas distincts :
- [Maintenance and Error Pages](https://coolify.io/docs/core/networking/proxy/maintenance-and-error-pages) : Maintenance Mode renvoie 503 alors que les conteneurs peuvent rester en exécution; le fallback du proxy peut aussi produire une page 503 personnalisée.
- [No Available Server (503)](https://coolify.io/docs/troubleshoot/applications/no-available-server) : avec Traefik, 503 signifie qu'aucun backend sain n'est disponible; causes possibles documentées : healthcheck échoué, mauvais domaine, mauvais port, période de déploiement ou incident proxy.
- [Health Checks](https://coolify.io/docs/applications/configuration/health-checks) : si Coolify Proxy utilise Traefik, les conteneurs unhealthy sont retirés du routage.

**Ordre de collecte opérateur READ-ONLY (sans changement de service)** : 1) vérifier le drapeau Maintenance Mode de la ressource Facturations; 2) relever la configuration Routing Behavior / page fallback de l'unique proxy serveur; 3) vérifier le domaine Host/SNI et la ressource liée; 4) relever déploiement, image/digest/SHA, état du conteneur, healthcheck, port interne 3000 et réseau proxy; 5) si unhealthy, examiner les logs et le check `/ready`, puis uniquement la chaîne DB dédiée (TLS verify-full, migrations réellement appliquées, accès runtime aux trois relations requises). Ne pas désactiver la maintenance, modifier le fallback, redémarrer, redéployer ou migrer avant de prouver la cause et d'obtenir l'autorisation applicable.

Le code Facturations aide à prioriser sans conclure : `src/production-edge-guard.js` renvoie 421 JSON si Host/X-Forwarded-Proto sont incorrects; la réponse actuelle est au contraire un 503 HTML générique. Le Dockerfile healthcheck sonde `/ready` en loopback, avec Host tiré de `FACTURATIONS_PUBLIC_ORIGIN` et `X-Forwarded-Proto: https`, et exige `ok:true`. Une mauvaise `FACTURATIONS_PUBLIC_ORIGIN`, un démarrage refusé par la config, une `/ready` PostgreSQL non prête ou un routeur sans backend sain sont donc à vérifier dans cet ordre; aucun n'est établi par la sonde seule.

Cette investigation a été comparée aux pages officielles ci-dessus le 14 décembre 2026. Aucune session Coolify n'était disponible pour lire les paramètres de la ressource; la cause interne demeure non attribuée.
### CI exacte de la sonde et clôture du correctif (14 décembre, 13:03Z)

- HEAD code diagnostic #314 `a9bf548368d3d88f0580f38eae9edd614ae1af11` : **6/6 workflows pull_request SUCCESS + 5/5 push SUCCESS**. Runs PR : Node 20/22 `49290528811`; MFA/PostgreSQL `49290528701`; Chromium `49290528685`; runtime DB `49290528823`; tests offline probe `49290528668`; tests offline public proof `49290528785`. Runs push : Node 20/22 `49290516311`; MFA/PostgreSQL `49290516316`; Chromium `49290516289`; runtime DB `49290516234`; GET-only route diagnostic `49290516354`.
- Les runs de régression PR des deux workflows de diagnostic sont SUCCESS, mais leurs jobs de réseau public sont SKIPPED sur pull_request par conception; la vraie requête GET publique est le job push `151656446079`.
- Après clôture du Worklog, la branche #314 est au HEAD `c2ffa719ba15796b3f3b3f7953babab8ad736fd4`; ce commit ne change que `WORKLOG.md`, pas la sonde ni le runtime. Ses quatre workflows push (`49292648790`, `49292648973`, `49292648817`, `49292648838`) sont QUEUED au dernier relevé, et aucun résultat pull_request exact-head n'est encore retourné. Ne pas transférer le 11/11 du parent à ce commit documentaire.

## Reprise Facturations Live Status — 14 décembre 2026, 12:31 HNE

### Preuve publique la plus récente (succède au 503 antérieur)

Workflow planifié main [49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800), job 151863799857, contrôlé à 2026-12-14T17:31:33.151Z :
- /health : HTTP 200, ok:true.
- /ready : HTTP 200, ok:true.
- TLS approuvé; expiration du certificat 2027-03-06T20:06:13.000Z.
- SHA déclaré par les deux routes : f5d6f0302686dcbcd67dbb57a150359bf9735703.
- releaseShaVerified=true, live=true; ce SHA correspond au main protégé.

La sonde GET-only précédente [49290516354](https://github.com/takatakca/Facturations/actions/runs/49290516354), job 151656446079, avait vu /health et /ready en HTTP 503 HTML HOSTING_SITE_NOT_AVAILABLE sur le candidat a9bf5483... à 12:53:31Z. Le contrôle main plus récent à 17:31:33Z montre que cette condition publique n'est plus présente à l'heure de la dernière mesure. Aucune cause certaine du 503 transitoire n'a été établie; l'interprétation maintenance/fallback proxy vs backend reste une hypothèse non attribuée.

### Portée exacte et éléments qui empêchent encore la certification complète

La preuve ci-dessus établit une disponibilité HTTPS/readiness ponctuelle et l'identité du build servi; elle ne certifie pas l'ensemble de l'application. Le résultat de la sonde dit explicitement que login, migrations et Stripe ne sont pas vérifiés. Le runbook PRODUCTION_STARTUP_NO_WAVE.md exige les étapes 1–7 et précise que les seuls /health + /ready 200 ne suffisent pas.

Non vérifié sur la base dédiée réelle :
1. registre des migrations 001–060 — attendu 60/60 — par ops:verify-migrations en lecture seule et TLS verify-full;
2. matrice effective des permissions du rôle runtime par check:runtime-db;
3. sauvegarde chiffrée et restauration isolée de la base de production;
4. bootstrap propriétaire, session OWNER FR/EN avec MFA et refus interentreprises;
5. émission native sous le rôle runtime et PDF archivé, après confirmation des migrations requises.

Ne pas exécuter ops:prepare-db en réponse à une donnée manquante; c'est une migration mutante et une action opérateur distincte. Aucun accès Coolify ni console PostgreSQL production n'est disponible dans cette session. Aucun changement de config/serveur/DB, redémarrage ou déploiement n'a été fait. Les actions SMTP, paiements, remboursements ou Stripe live restent hors périmètre sans approbation distincte explicite; aucune n'a été tentée.

### Revalidation GitHub

- PR #314 pré-note : c2ffa719ba15796b3f3b3f7953babab8ad736fd4, 6/6 workflows pull_request et 4/4 push SUCCESS; les jobs de preuve réseau sur pull_request sont SKIPPED par conception.
- PR #316 pré-note : 81b3d59edf00e85484c9a0f592e0552cf8712149, 4/4 workflows pull_request et 4/4 push SUCCESS. Le commit qui ajoute cette mise à jour documentaire créera un nouveau HEAD; son CI doit être évaluée séparément.
- Google Drive est DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false; aucun accès de lecture ni d'écriture Drive et aucune synchronisation Drive ne sont revendiqués.

**Verdict à l'instant de la mesure :** LIVE HTTP/readiness confirmé, mais NOT FULLY LIVE-CERTIFIED tant que les preuves de base réelle, de sécurité OWNER/MFA et d'émission/PDF n'ont pas été obtenues.


## Fleet supervisor pass — 14 décembre 2026, 17:45 HNE; nouvelle sonde 17:47:29 HNE

### Preuve publique actuelle

Run [49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800), tentative 24, job [152091062771](https://github.com/takatakca/Facturations/actions/runs/49207464800/job/152091062771), checkedAt=2026-12-14T22:47:29.832Z : /health HTTP 200, ok:true, TLS approuvé; /ready HTTP 200, ok:true, TLS approuvé; certificat expire 2027-03-06T20:06:13.000Z. Les deux endpoints déclarent le SHA complet f5d6f0302686dcbcd67dbb57a150359bf9735703; servedBuild identique, releaseShaVerified=true, live=true. Job compagnon 152091065285 SUCCESS.

Les mesures historiques et le 503 intermittent sont conservés; les résultats plus anciens ne prouvent pas la stabilité 24/7. Le contrôle direct de 15:57 HNE rapporte 8/8 routes publiques attendues, /→302 /internal/login, connexions FR/EN/ES 200, préférences confidentialité FR 200, portail anonyme 401.

### Coolify — connectivité publique vs accès privé

Le commentaire #184 [7713745790](https://github.com/takatakca/Facturations/issues/184#issuecomment-7713745790) rapporte, le 14 décembre à 15:57:43 HNE : GET /api/health de la console → HTTP 200 avec corps OK; GET / → 302 /login; UI affiche précisément « Sign in to manage your applications and infrastructure. ». Donc la console répond, mais l'administration est derrière une connexion non authentifiée. Aucun identifiant n'a été demandé/saisi. Cette session n'a pas pu re-tester l'interface : le navigateur donne « Browser access requires the originating browser context. Open ChatGPT in the browser with the connected extension and try again. »; aucun outil Coolify/SSH/psql/PostgreSQL dédié n'est disponible, et le hostname console n'est pas contenu dans les notes accessibles. Ne pas deviner l'URL ni chercher à contourner l'authentification.

### Drive — blocage d'accès exact

Le nouveau contrôle Plugin Management confirme encore **DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false** pour Google Drive. Aucune lecture ni écriture de Drive possible dans cette session. L'issue #184 7713745790 documente que le commentaire intermédiaire 7713673816 a été écrit et relu dans Drive par un passage précédent; ce présent passage ne peut pas relire la note maître. Pas de synchronisation Drive revendiquée.

### Gates toujours manquants

- Base PostgreSQL dédiée : version/identité et registre appliqué 001–060 (60/60) non lus; TLS verify-full non attesté.
- Privilèges et ownership runtime réels, vues/fonctions; pas de preuve RLS active (les notes actuelles indiquent RLS OFF).
- Sauvegarde production chiffrée + restauration isolée; OWNER bootstrap/login FR/EN/MFA et isolation tenant.
- Émission native sous rôle runtime et PDF archive; Stripe Checkout/payment flow et SMTP métier restent distincts et non certifiés.
- Attribution causale du flap 503 : aucun événement/route/healthcheck/log Coolify/Traefik disponible. La console GET-only répond, mais le panneau privé requiert login.

Ne pas exécuter ops:prepare-db, appliquer une migration, modifier proxy/maintenance/DNS/secrets, redémarrer ou redéployer. Aucun email, paiement, refund, émission client, achat, reset, logout ou changement de compte.

### HEADs GitHub avant cette mise à jour

- main f5d6f0302686dcbcd67dbb57a150359bf9735703.
- #314 HEAD c2ffa719ba15796b3f3b3f7953babab8ad736fd4, 6/6 PR + 4/4 push SUCCESS.
- #316 HEAD 82148042ef3b6085cd59b990ef903a02444abcc7, 4/4 PR + 4/4 push SUCCESS; nouveau HEAD à revalider après ce commit.
