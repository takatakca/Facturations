# Interac — préparation adaptateur, remboursements et RLS

Date : 2026-12-14  
Statut : **préparation documentaire/test uniquement — aucun adaptateur Interac, aucune migration RLS, aucun paiement/remboursement réel, aucune écriture de production.**

## 1. État de référence vérifié

- `main` : `f5d6f0302686dcbcd67dbb57a150359bf9735703`.
- `db/migration-integrity-lock.json` verrouille les migrations **001–060**. Cela prouve l'état du dépôt, pas le ledger appliqué dans Coolify.
- `src/bank-import-store.js` importe des relevés CSV et ne rapproche que des débits : `amount_cents >= 0` échoue avec `BANK_LINE_NOT_EXPENSE`; le rapprochement retourne `ledgerPosted:false`.
- `db/054_bank_imports_reconciliation.sql` impose des clés uniques et étrangères composites par `business_id`, et rend les lots/lignes/rapprochements immuables. `db/055_bank_reconciliation_approved_guard.sql` refuse en base les crédits et exige un débit égal à une dépense déjà approuvée OWNER.
- Aucun adaptateur/webhook Interac n'a été trouvé sur `main`. Le chemin vérifié existant est Stripe : `src/payment-evidence-store.js` et `src/stripe-payment-webhook.js`.
- Le ledger de preuves permet `PAYMENT_RECEIVED` et `REFUND_ISSUED`. Les migrations 031/033 imposent un parent de remboursement existant, dans la même entreprise, facture et fournisseur, de type `PAYMENT_RECEIVED`. Les événements sont append-only et idempotents par entreprise/fournisseur/événement et transaction/type.
- Les tests PostgreSQL existants de remboursements sont **synthétiques** et restreints à `localhost/127.0.0.1`, `/facturations_test`, sans `FACTURATIONS_DATABASE_URL`. Ils couvrent notamment le parent manquant, le lien inter-factures/inter-entreprises, l'immutabilité, le remboursement partiel et l'anomalie `REFUND_EXCEEDS_PAYMENTS`. Les tests Stripe couvrent l'ordre et les événements Stripe; ils ne prouvent pas un contrat Interac.

## 2. Contrat et frontière d'un adaptateur Interac

Ne pas choisir un rail par inférence. Deux produits distincts doivent rester séparés :

1. **Interac e-Transfer Business Request Money** : API de collecte intégrable au Web/mobile/QR, mais l'activation et le contrat passent par une institution financière participante.
2. **BMO Instant Payments API** : rail bancaire BMO distinct. Le portail BMO documente Sandbox, accès Pre-Production et demande Production séparée. Pour Interac Instant Payments, ACTC = validation initiale, ACSP = règlement en cours, ACCC = crédit complété côté bénéficiaire. Seul ACCC est le statut terminal documenté pour ce rail. BMO indique que les e-Transfers sont finaux/irrévocables, sous exceptions documentées (fonds mal dirigés, fraude, AML).

Avant toute implémentation, le propriétaire doit confirmer par écrit : institution, produit/rail, entité bancaire et compte autorisés, contrat/mandat, version API, environnements, accès Sandbox, méthode d'authentification (OAuth/mTLS/signature), schéma d'événements, règles de finalité, délais/rejeu, limites, devise et mécanisme de remboursement ou d'envoi sortant. Aucun code ne doit généraliser les statuts BMO à Business Request Money ou à une autre banque.

### Interface fournisseur proposée (pas encore implémentée)

- `verifyEnvelope(rawBody, headers, providerConfig)` : authentifier l'origine, l'audience, le certificat/signature, l'horodatage et la fenêtre anti-rejeu avant de parser l'événement métier.
- `normalizeEvent(verifiedPayload)` : retourner un modèle immuable avec `providerKey`, `providerAccountRef`, `providerEventId`, `providerTransactionId`, `businessId` résolu côté serveur, référence facture, montant en cents, CAD, statut fournisseur, date fournisseur, hash SHA-256 du corps brut et identifiant de corrélation.
- `classifyStatus(event)` : distinguer explicitement pending/non-terminal, terminal bénéficiaire, rejet, annulation et exception. Un statut non-terminal ne crée jamais `PAYMENT_RECEIVED`.
- `resolveTenantAccount(providerAccountRef)` : table de correspondance contrôlée et unique entre compte bancaire fournisseur et entreprise Facturations; aucun numéro de compte complet dans les journaux.
- `persistEvidence(event)` : transaction PostgreSQL append-only, idempotence en base, conflit/quarantaine si le même identifiant revient avec un montant, devise, bénéficiaire, référence ou hash différent.
- `matchInvoice(event)` : entreprise, facture émise, référence exacte, CAD, montant exact et bénéficiaire/compte exacts. Les rapprochements flous sont des suggestions de revue seulement.
- La clé de déduplication doit inclure le tenant, le fournisseur, le compte fournisseur et l'identifiant de transaction; l'identifiant d'événement doit également être unique dans le tenant/fournisseur. Le SELECT préalable n'est jamais la garantie d'idempotence : les contraintes uniques en base le sont.
- CSV/OFX, captures d'écran, courriels, texte libre et références saisies restent des éléments de rapprochement manuel, jamais une preuve de règlement fournisseur.

## 3. Matrice de tests Interac — remboursements et contre-écritures

Les remboursements Interac ne doivent pas être assimilés à des remboursements Stripe. Les sources BMO décrivent les Instant Payments Interac comme finaux et irrévocables; elles ne suffisent pas à établir une API de remboursement. Si le contrat ne prévoit pas de remboursement natif, tout remboursement éventuel devra être un paiement sortant distinct, vérifié et approuvé, lié à la transaction initiale, sans réécrire ni annuler la preuve initiale.

Tests requis sur données fictives et PostgreSQL jetable uniquement :

| Cas | Résultat attendu |
| --- | --- |
| ACTC / ACSP ou tout statut non terminal | Aucun événement de paiement; facture inchangée |
| Statut terminal non documenté pour le rail sélectionné | Refus/quarantaine |
| Statut terminal exact + compte/tenant/facture/référence/CAD/montant exacts | Une seule preuve append-only |
| Même événement livré séquentiellement ou concurremment | Une seule preuve; résultat initial retourné |
| Même ID avec montant/devise/bénéficiaire/référence/hash différent | Conflit/quarantaine; aucune écriture financière supplémentaire |
| Paiement absent, puis événement de remboursement reçu en premier | Mise en attente idempotente; aucune preuve de remboursement orpheline |
| Parent reçu plus tard | Application une seule fois après vérification de la lignée |
| Remboursement partiel puis plusieurs remboursements | Sommes cumulées exactes; aucun double comptage |
| Remboursement total | Projection `FULLY_REFUNDED`; événements initiaux conservés |
| Total remboursé supérieur aux paiements | `REFUND_EXCEEDS_PAYMENTS`, alerte/revue; aucun plafonnement silencieux ni solde réputé correct |
| Parent absent, autre facture, autre tenant ou autre fournisseur | Refus par le store et contrainte PostgreSQL |
| Rejeu, signature/certificat invalide, issuer/audience erroné, timestamp expiré | Refus avant persistance |
| Échec/annulation d'un remboursement après confirmation | Contre-écriture distincte seulement si le contrat du rail l'atteste; pas de mutation d'événement antérieur |
| Transaction SQL interrompue après insertion partielle | Rollback complet; aucun état facture/ledger partiel |
| Crédit CSV/OFX présenté comme paiement ou remboursement | Refus; aucun événement financier |

Gates supplémentaires avant d'ouvrir les tests d'acceptation fournisseur : contrat bancaire approuvé, sandbox autorisé, payloads synthétiques/documentés, statut terminal et règle de remboursement confirmés. Aucun dépôt, paiement, remboursement ou webhook réel n'est autorisé ici.

## 4. Conception RLS — défense en profondeur, non activée

### Constat actuel

- Les recherches dans les migrations de `main` n'ont trouvé ni `ENABLE ROW LEVEL SECURITY` ni politique `CREATE POLICY`.
- Les stores filtrent explicitement par `business_id` et les migrations utilisent des clés étrangères/uniques composites. C'est utile mais dépend de chaque requête applicative.
- `ops/runtime-db-grants.sql` accorde au rôle runtime des privilèges de table communs à plusieurs entreprises; sans politique RLS, un oubli de prédicat tenant dans une requête peut exposer des lignes d'une autre entreprise.
- Le préflight `npm run check:runtime-db` rejette déjà superuser, `BYPASSRLS`, propriétaires de relations/fonctions, création de rôles/bases et privilèges excessifs. Le rôle de migration doit rester séparé du rôle runtime.

### Proposition avant migration

1. Inventorier toutes les relations réellement tenant-scoped (colonnes `business_id`), les tables globales, vues, fonctions, triggers et tâches de fond. Ne pas appliquer une politique générique aux tables globales.
2. Pour chaque transaction applicative tenant-scoped, commencer par `BEGIN`, établir le contexte transactionnel avec `set_config('app.business_id', tenantId, true)`, puis exécuter les requêtes sur **le même client** et terminer par `COMMIT/ROLLBACK`. Le tenant est dérivé de la session authentifiée côté serveur, jamais du corps de requête.
3. La politique candidate doit échouer fermée si le contexte est absent/vide et imposer `business_id = current_setting('app.business_id', true)` dans `USING` et `WITH CHECK`.
4. Activer puis forcer RLS sur chaque table tenant-scoped; vérifier que le rôle runtime n'est propriétaire d'aucune relation et ne possède pas `BYPASSRLS`. Le rôle migration/admin reste séparé.
5. Les vues (notamment `facturations_payment_evidence_summary`) doivent être vérifiées pour éviter un contournement par le propriétaire de la vue; privilégier une vue `security_invoker` compatible avec la version PostgreSQL, ou un chemin de lecture explicitement sécurisé. Auditer chaque fonction `SECURITY DEFINER`.
6. **Limite de sécurité importante :** un GUC personnalisé tel que `app.business_id` peut être modifié par un rôle SQL applicatif qui a accès à la session. Ce pattern protège contre l'oubli accidentel de filtres; il ne constitue pas à lui seul une barrière contre une compromission complète du rôle runtime ou une injection SQL arbitraire. Pour une frontière plus forte, évaluer un contexte de tenant validé en base à partir d'une session authentifiée/signée ou des identités DB distinctes, avec revue de sécurité dédiée.
7. Ne pas modifier les migrations verrouillées 001–060; toute migration RLS éventuelle serait additive, numérotée après 060, testée sur une base PostgreSQL jetable et soumise à revue humaine avant application.

### Tests PostgreSQL RLS exigés

- Tenant A lit/écrit ses lignes; tenant B ne lit pas les lignes de A et ne peut pas insérer/modifier des lignes avec `business_id` de A.
- Contexte absent, vide, invalide ou expiré : SELECT retourne zéro ligne et INSERT/UPDATE échoue.
- Réutilisation du même client de pool A → B → A : aucune fuite de contexte entre transactions; `ROLLBACK` réinitialise le contexte transactionnel.
- UPDATE/DELETE inter-tenant, sous-requête, jointure, FK composite et accès direct SQL sont bloqués.
- Vue, fonction `SECURITY DEFINER`, trigger et tâche de fond n'élargissent pas le périmètre.
- Rôle runtime : non-superuser, non-owner, `rolbypassrls=false`, aucun `SET ROLE` privilégié; rôle migration distinct.
- Vérifier que l'absence d'une politique sur une seule table tenant-scoped échoue au contrôle d'inventaire.

Aucune politique RLS ni migration n'est créée par cette note.

## 5. Checklist opérateur — preuve 503 / SHA / TLS / PostgreSQL / restauration

À exécuter par l'opérateur avec accès autorisé, en lecture seule jusqu'à approbation explicite d'un exercice de restauration.

### A. Domaine et routage
- Confirmer par écrit si `billing.takatak.ca` est un alias officiel de Facturations. Le dépôt actuel référence `https://facturations.bolon.ca` (`scripts/verify-public-production.js`, `docs/FINALISATION.md)); aucune référence `billing.takatak.ca` n'a été trouvée dans le dépôt.
- Fournir les DNS A/AAAA/CNAME, TTL, hôte/SNI, règle proxy/Host, ressource et service Coolify exacts, identifiant de déploiement, conteneur et digest d'image. Redacter les secrets et valeurs d'environnement.

### B. TLS et réponses publiques
- Depuis un poste opérateur et un point externe indépendant, conserver heure UTC, URL/Host/SNI, statut HTTP, issuer, SAN, dates de validité et résultat de validation de chaîne/hostname. Ne jamais désactiver la validation TLS.
- Effectuer seulement des GET sur la racine, `/health` et `/ready`; conserver headers non sensibles, request/correlation ID et petit corps JSON expurgé.
- Exiger HTTPS 200 sur `/health` et `/ready`. `/ready` exécute la vérification PostgreSQL et renvoie 503 si la base n'est pas prête; le 503 actuel n'identifie pas la route dans le log, donc ne pas attribuer sa cause au proxy ou à PostgreSQL sans preuve.

### C. SHA servi et Coolify
- Comparer le SHA Git complet attendu avec `build` de `/health` et `/ready`; les deux réponses doivent présenter le même SHA complet (40 caractères) et correspondre au commit/image réellement déployé.
- Joindre l'identifiant de déploiement Coolify, branche/ref, SHA complet source, digest d'image, date de build/déploiement, état de santé et logs expurgés. Un tag mutable, un SHA court ou une PR verte ne suffit pas.

### D. PostgreSQL dédié
- Confirmer que l'application utilise une base Facturations dédiée, pas une base partagée ni une base d'un autre service.
- Avec l'identité runtime, exécuter `npm run check:runtime-db`; conserver PASS/FAIL et classification TLS sans URL, mot de passe, hostname ni nom de rôle public.
- Avec l'identité migration/admin en lecture seule, comparer le ledger de migrations réellement appliquées aux 60 fichiers et SHA du `db/migration-integrity-lock.json` (001–060); conserver les versions manquantes/en trop et les écarts de checksum. Ne pas lancer `ops:prepare-db` ou une migration pendant cette collecte.
- Vérifier que la connexion PostgreSQL distante utilise TLS (`pg_stat_ssl` pour la session), que le runtime n'est ni superuser, ni propriétaire, ni `BYPASSRLS`, et que les privilèges correspondent au script `scripts/verify-runtime-db-privileges.js`.

### E. Sauvegarde et restauration
- Consigner l'horodatage du backup, identifiant/version d'objet, taille, SHA-256, chiffrement au repos/en transit, emplacement hors hôte/compte, rétention, séparation des identifiants, RPO/RTO et responsable.
- Après autorisation distincte, restaurer une copie approuvée dans une base de récupération isolée (jamais dans la production) avec `pg_restore --exit-on-error`; consigner code de sortie, durée, version PostgreSQL, objets de schéma, contraintes/index/triggers/vues/fonctions/séquences, ledger 001–060, compteurs de lignes et vérification d'un marqueur synthétique.
- Ne pas déposer dump, lignes clients, identifiants ou secrets dans GitHub/Drive. La CI actuelle prouve uniquement le dump/restore synthétique `facturations_test`, pas la couverture ni la restaurabilité du backup de production.

### F. Critère de sortie
GO uniquement après preuve horodatée et cohérente des domaines autorisés, TLS, HTTP 200, SHA complet servi, PostgreSQL dédié + 60/60 migrations + rôle runtime, backup/restore isolé, puis tests OWNER/MFA et parcours de facturation. Toute preuve absente = NO-GO. Aucun redémarrage, changement Coolify, migration, restauration réelle, paiement ou remboursement sans autorisation explicite.

## 6. Sources publiques utilisées pour cadrer le rail et la concurrence

- Interac Business Request Money : https://www.interac.ca/en/payments/business/interac-e-transfer-business-request-money/
- Interac Innovation Hub — Business Request Money API : https://innovation.interac.ca/solution/business-request-money/
- BMO Developer Portal FAQ : https://developer.bmo.com/api/commercial/faq
- BMO Instant Payments : https://developer.bmo.com/api/commercial/doc/payments
- QuickBooks Canada bank payments FAQ : https://quickbooks.intuit.com/learn-support/en-ca/help-article/payment-processing/bank-payments-frequently-asked-questions-merchants/L55srrqIv_CA_en_CA
- FreshBooks bank reconciliation : https://support.freshbooks.com/hc/en-us/articles/360020333092-What-is-bank-reconciliation
- FreshBooks refund guidance : https://support.freshbooks.com/hc/en-us/articles/115011722588-How-do-I-refund-a-payment
- Zoho Books Canada reconciliation : https://www.zoho.com/ca/books/help/banking/reconciliation.html
- Zoho Books Canada integrations : https://www.zoho.com/ca/books/help/settings/integrations.html


## 7. Complément technique — compatibilité code, tests manquants et concurrence (2026-12-14, 03:10 EST)

### 7.1 Frontière réelle de l'adaptateur

Relecture au SHA main `f5d6f0302686dcbcd67dbb57a150359bf9735703` :

- `src/payment-evidence-store.js` n'expose que `ingestSynthetic` et `ingestVerifiedStripe`; la fonction générique `ingest` reste privée. `ingestVerifiedStripe` exige `providerKey=STRIPE`, `STRIPE_SIGNATURE_V1` et le SHA-256 du corps brut.
- `db/046_verified_stripe_payment_evidence.sql` n'autorise `VERIFIED_PROVIDER_WEBHOOK` que pour `provider_key=STRIPE`, avec hash et schéma Stripe. Un adaptateur Interac ne peut donc ni réutiliser le chemin Stripe ni simplement changer `providerKey`.
- Le store exige actuellement une facture `ISSUED_CONFIRMED` dont `facturations_issued_invoices.provider='WAVE'`. Ici `provider` désigne l'émetteur de facture, pas le rail d'encaissement. Ces deux dimensions doivent rester distinctes.
- Le normaliseur accepte uniquement `PAYMENT_RECEIVED` et `REFUND_ISSUED`, en CAD et centimes positifs. Il ne porte pas de référence de compte bancaire, statut de règlement/finalité, bénéficiaire ou identifiant de compte marchand. Un adaptateur dédié doit authentifier et classifier ces éléments avant normalisation.
- Idempotence existante : migration 023, unicité (tenant, fournisseur, ID événement); migration 030, unicité (tenant, fournisseur, ID transaction, type); migration 031, FK composite de la preuve de remboursement; migration 033, garde DB même facture/type paiement/fournisseur. Le contrat bancaire doit définir la portée des IDs. S'ils sont uniques seulement par compte, le schéma devra intégrer une référence de compte opaque/hashée dans les clés.
- La migration 044 calcule un hash canonique v1 sur les champs actuels. Toute extension de provenance (compte, statut, bénéficiaire, rail) exige une version additive du hash, sans réécrire les preuves v1 ni modifier les migrations verrouillées 001–060.

Avant code : confirmer institution/produit exact, entité et compte bénéficiaire, contrat/version API, sandbox, authentification, schéma d'événement, portée des IDs, statut terminal, rejet/annulation, limites, devise, rejeu et méthode de remboursement. Ne jamais confondre Business Request Money et BMO Instant Payments.

### 7.2 Remboursements — couverture actuelle et trous de tests

Le test PostgreSQL synthétique `tests/payment-evidence-store.integration.test.js` couvre déjà : rejeu séquentiel idempotent, conflit d'ID événement, réutilisation d'ID transaction, parent absent, remboursement partiel, anomalie `REFUND_EXCEEDS_PAYMENTS`, filiation inter-facture refusée, parent de type remboursement refusé par trigger DB, isolation tenant et immutabilité append-only.

Tests d'acceptation encore à préparer (aucun n'est déclaré exécuté ici) :

1. Deux livraisons concurrentes du même événement : une seule ligne et même résultat idempotent.
2. Même ID d'événement avec payload différent : conflit/quarantaine; même ID transaction avec événement différent : conflit atomique sous concurrence.
3. Mapping de compte absent, ambigu ou lié à un autre tenant; mauvais bénéficiaire, référence facture, devise ou montant : aucun rapprochement.
4. Statuts pending/non terminaux et statuts inconnus : aucune preuve de paiement. Pour BMO Instant Payments seulement, ACTC/ACSP restent non terminaux et ACCC signifie crédit bénéficiaire complété; ne pas transposer ces codes à Business Request Money.
5. Remboursement reçu avant paiement : le store retourne actuellement `REFUND_PAYMENT_EVIDENCE_REQUIRED` (409). `facturations_stripe_pending_reversals` est Stripe-only; ne pas le réutiliser sans contrat.
6. Plusieurs remboursements partiels concurrents, remboursement total, dépassement, échec/annulation et reversal. Préserver `REFUND_EXCEEDS_PAYMENTS` comme anomalie explicite; aucun plafonnement silencieux.
7. Si le rail n'offre pas de remboursement natif, traiter le remboursement comme paiement sortant distinct, avec approbation OWNER et preuve séparée liée au paiement initial; ne pas muter l'encaissement.
8. Rollback SQL après insertion partielle, retry après timeout et vérification qu'une notification/import ne change ni le statut facture ni le grand livre.

### 7.3 RLS — prérequis d'architecture

- `src/config.js` couple `FACTURATIONS_DATABASE_URL` et `FACTURATIONS_BUSINESS_ID`; les stores reçoivent un `businessId` fixe à la construction. L'architecture observée est une instance dédiée par entreprise, pas un sélecteur de tenant libre par requête. Le contexte RLS doit venir de configuration/session validée, jamais du corps HTTP.
- Des lectures paiement utilisent encore `pool.query` : `listByIssuedInvoice`, `findIssuedInvoiceByPaymentTransaction`, `hasEvidenceForTransaction`, `listPendingStripeReversals` et `payment-summary-store.getByIssuedInvoice`; le store bancaire a aussi des lectures directes. `set_config(..., true)` ne s'applique qu'au même client et à la même transaction. Inventorier/refactorer ces chemins avant RLS.
- Modèle candidat : transaction sur un seul client, contexte `app.business_id` transaction-local issu de l'identité serveur, toutes les requêtes sur ce client, puis COMMIT/ROLLBACK. Tester pool A → B → A et le rollback.
- Limite : le rôle runtime peut modifier un GUC personnalisé. Ce mécanisme évite des oublis de prédicat, mais ne bloque pas seul une injection SQL arbitraire. Pour une frontière plus forte, évaluer une fonction `SECURITY DEFINER` à `search_path` fixe validant une session signée, ou des rôles DB séparés; revue dédiée obligatoire.
- Activer et forcer RLS uniquement sur les tables tenant-scoped, avec `USING` et `WITH CHECK`; contexte absent/vide = refus; runtime non-owner/non-superuser/`BYPASSRLS=false`; rôle migration séparé. Auditer vues, fonctions `SECURITY DEFINER`, triggers et tâches de fond.
- Toute migration éventuelle serait additive après 060 (061+), après inventaire automatisé de toutes les tables `business_id` et tests PostgreSQL sous le vrai rôle runtime. Aucune migration RLS n'est créée ici.

### 7.4 Revalidation concurrentielle — sources officielles Canada

- Interac Business Request Money peut être intégré à un site, une app, un QR code ou une facture, mais l'activation passe par une institution participante. La liste publique consultée comprend BMO, CIBC, DC Bank, Peoples Trust et Scotiabank.
- BMO Instant Payments est un produit distinct; pour les paiements Interac BMO, ACTC/ACSP ne sont pas terminaux et ACCC indique le crédit côté bénéficiaire.
- QuickBooks Canada propose Bank Payments depuis une facture, rapproche automatiquement, annonce 1 % et jusqu'à 100 000 $ par paiement; les documents d'aide indiquent généralement 3–4 jours ouvrables, tandis que la page marketing annonce 3–5 jours.
- FreshBooks permet connexion bancaire/import CSV et ajout manuel Money In/Money Out; les entrées Money In hors paiements en ligne doivent être rapprochées manuellement. Les remboursements en ligne FreshBooks Payments/Stripe prennent 3–7 jours ouvrables; les remboursements externes se reflètent manuellement sur le paiement/facture.
- Zoho Books documente les bank feeds quotidiens lorsque MFA ne l'exige pas et les imports CSV/TSV/XLS/OFX/QIF/CAMT.053/CAMT.054. Ce sont des outils de rapprochement, pas une preuve de finalité Interac.

Sources officielles :
- https://www.interac.ca/en/payments/business/interac-e-transfer-business-request-money/
- https://innovation.interac.ca/solution/business-request-money/
- https://developer.bmo.com/api/commercial/faq
- https://quickbooks.intuit.com/ca/payments/
- https://quickbooks.intuit.com/learn-support/en-ca/help-article/payment-processing/bank-payments-fees/L1kv6AzTg_CA_en_CA
- https://quickbooks.intuit.com/learn-support/en-ca/help-article/payment-processing/using-bank-payments/L3bTMIk0B_CA_en_CA
- https://quickbooks.intuit.com/learn-support/en-ca/help-article/payment-processing/frequently-asked-questions-bank-payments-deposits/L2wqXnztc_CA_en_CA
- https://support.freshbooks.com/hc/en-us/articles/360020333092-What-is-bank-reconciliation
- https://support.freshbooks.com/hc/en-us/articles/6787282269325-How-do-I-add-edit-or-delete-manual-transactions-in-bank-reconciliation
- https://support.freshbooks.com/hc/en-us/articles/115011722588-How-do-I-refund-a-payment
- https://www.zoho.com/ca/books/help/banking/feeds.html
- https://www.zoho.com/ca/books/kb/banking/how-to-import-a-bank-statement.html

Statut : préparation documentaire uniquement. Aucun code runtime, aucune migration, aucune activation RLS, aucune transaction ou donnée de production modifiée.


### 7.5 Inventaire RLS — baseline statique des privilèges runtime

Lecture seule de \`ops/runtime-db-grants.sql\` au main \`f5d6f0302686dcbcd67dbb57a150359bf9735703\` :

- Le script accorde SELECT sur 58 relations : 56 tables et deux vues de synthèse (\`facturations_email_provider_evidence_summary\`, \`facturations_payment_evidence_summary\)); INSERT sur 55 tables et UPDATE sur 12 tables. C'est le périmètre runtime minimal à auditer, pas encore un inventaire exhaustif de toutes les tables du schéma.
- Les tables candidates comprennent les imports/transactions/rapprochements bancaires, journal/ledger, devis/récurrence, reçus/dépenses, incidents, catalogue, \`invoice_customers\`/\`invoice_drafts\`/\`invoice_audit_events\`, personnel/sessions/MFA, espaces de travail, autorisations/émission de factures, documents qualifiés, livraison, preuves email/paiement et portail client.
- \`facturations_mfa_recovery_authorizations\` et \`facturations_mfa_recovery_events\` sont explicitement REVOKE du rôle runtime dans ce script; elles restent à inventorier séparément pour le rôle opérateur, ainsi que leur séquence.
- \`db/024_payment_evidence_summary.sql\` crée \`facturations_payment_evidence_summary\` avec un \`CREATE OR REPLACE VIEW\` standard, sans option \`security_invoker\`. Le comportement RLS de cette vue doit être testé explicitement; ne pas supposer que les politiques des tables sous-jacentes s'appliqueront au contexte runtime comme souhaité. Même revue pour la vue de synthèse email.
- Avant une migration : extraire automatiquement toutes les tables avec colonne \`business_id\` de l'intégralité du schéma 001–060; classifier tables tenant-scoped vs globales; rapprocher la liste du script de grants, des FK composites, vues, triggers, fonctions et séquences; échouer si une relation tenant-scoped n'a pas de politique testée. Les 58 relations runtime sont un point de départ, pas une certification de couverture.

Aucun rôle, privilège, vue, table ou politique n'a été modifié.


### 7.6 Étendue du refactor RLS — recherche statique des accès SQL

Recherche GitHub au main \`f5d6f0302686dcbcd67dbb57a150359bf9735703\` :

- Le motif \`pool.query(\` apparaît dans 99 fichiers retournés : 40 modules \`src/\`, 7 scripts et 52 tests. Le motif \`pool.connect()\` apparaît dans 36 fichiers : 31 modules \`src/\`, un script et quatre tests.
- Les modules source repérés pour \`pool.query\` comprennent : \`approval-ledger\`, \`dashboard-store\`, \`readiness-probe\`, \`receipt-file-store\`, \`login-attempt-limit\`, \`staff-auth-store\`, \`integration-replay-guard\`, \`customer-directory\`, \`integration-issuance-read-store\`, \`bank-import-store\`, \`client-portal-read-store\`, \`smtp-delivery\`, \`payment-evidence-store\`, \`client-portal-auth-store\`, \`payment-summary-store\`, \`email-evidence-summary-store\`, \`recent-workspace-store\`, \`draft-store\`, \`issuer-profile-store\`, \`staff-totp-store\`, \`customer-contact-store\`, \`staff-invitation-store\`, \`expense-review-store\`, \`draft-approval-store\`, \`mfa-recovery-store\`, \`postgres-runtime-security\`, \`delivery-receipt-store\`, \`browser-submitted-workspace-guard\`, \`issued-invoice-registry\`, \`delivery-attempt-store\`, \`invoice-issuer-binding-store\`, \`issuance-authorization-store\`, \`recurring-invoice-store\`, \`issued-invoice-document-store\`, \`delivery-authorization-store\`, \`native-invoice-issuance\`, \`email-provider-evidence-store\`, \`client-portal-publication-store\`, \`provider-issuance-attempt-store\` et \`qualified-invoice-document-store\`.
- Ces résultats sont une recherche de motifs, pas une preuve que chaque module touche une table tenant-scoped. Il faut classifier chaque requête par table, identité, transaction et rôle SQL. Les modules qui ont déjà \`pool.connect()\` ne sont pas automatiquement compatibles RLS : ils doivent poser le contexte sur le même client avant la première lecture tenant.
- Étape préalable à toute migration : bâtir une matrice \`module → relation → opération SELECT/INSERT/UPDATE/DELETE → tenant source → rôle → transaction\`; couvrir aussi les scripts, les jobs, les vues, les fonctions et les chemins de readiness. Refuser l'activation si une requête tenant reste sur un client hors contexte.

Cette recherche n'a modifié aucun code ni exécuté de requête sur la base.


## 7.7 Inventaire tenant exact et contexte transaction-local — 14 décembre 2026, 04:20 HNE

La relecture des migrations SQL 001–060 de `main` (`f5d6f0302686dcbcd67dbb57a150359bf9735703`) a extrait **58 tables dont le bloc CREATE TABLE contient `business_id`**. L'inventaire complet par migration est dans [RLS_TENANT_RELATION_INVENTORY_2026-12-14.md](RLS_TENANT_RELATION_INVENTORY_2026-12-14.md). Le script `ops/runtime-db-grants.sql` accorde SELECT sur 58 relations : 56 tables + les deux vues de synthèse; les tables `facturations_mfa_recovery_authorizations` et `facturations_mfa_recovery_events` restent hors des grants runtime.

Aucune instruction `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY` ou `CREATE POLICY` n'existe dans les migrations 001–060. Il s'agit d'un constat statique GitHub, pas d'une lecture de la base Coolify.

Les vues `facturations_email_provider_evidence_summary` (021) et `facturations_payment_evidence_summary` (024) conservent les clés tenant dans leurs groupements/jointures, mais leur définition initiale n'a pas `security_invoker=true`. Elles doivent être rendues invoker-safe avec une option compatible avec la version PostgreSQL réellement déployée, ou remplacées par un chemin sécurisé, avant toute politique RLS sur les tables sous-jacentes.

La PR [#318](https://github.com/takatakca/Facturations/pull/318), OPEN/DRAFT, HEAD `f9525178a57a0ee1002848a27198b47cf2bb82dd`, ajoute `withTenantTransaction` et déplace uniquement les deux lectures de synthèse sur un même client transactionnel : `BEGIN` → `set_config('app.business_id', tenant, true)` → SELECT avec prédicat explicite `business_id` → COMMIT/ROLLBACK. Elle ajoute tests unitaires, test PostgreSQL jetable A→B→A/rollback, tests négatifs interentreprises des deux vues et inventaire statique. À ce relevé, les quatre workflows PR sont QUEUED/IN_PROGRESS et les quatre workflows push IN_PROGRESS; **aucun résultat CI terminal n'est revendiqué**.

Ce travail ne crée aucune migration 061 et n'active pas RLS. Il ne convertit pas les autres stores, scripts, jobs, fonctions, triggers ou chemins de téléchargement. Le GUC est une défense en profondeur contre les oublis de filtre, pas une défense contre une injection SQL arbitraire ou un rôle runtime compromis. Ne pas fusionner avant revue indépendante et CI exacte du HEAD; ne pas appliquer de SQL à la base de production.

## 7.8 CI exacte de la préparation RLS — PR #318 — 14 décembre 2026, 04:42 HNE

Le HEAD exact de [PR #318](https://github.com/takatakca/Facturations/pull/318), `f9525178a57a0ee1002848a27198b47cf2bb82dd`, a maintenant **4/4 workflows pull_request SUCCESS et 4/4 workflows push SUCCESS** :

- Pull request : Wave/tests `49256380300`; Chromium editor `49256380262`; MFA/PostgreSQL `49256380374`; runtime DB least privilege `49256380305`.
- Push : runtime DB `49256348769`; Chromium editor `49256348891`; MFA/PostgreSQL `49256348921`; Wave/tests `49256348925`.
- Node 20 job `151538997511` et Node 22 job `151538998136` : npm ci, npm audit, integrity lock, DB jetable, `npm run check`, validation des docs et `npm test` tous SUCCESS.
- Sur chacun des deux runtimes : **737 tests, 736 pass, 0 fail, 1 skip**. Les tests inventaire 58 tables, grants 56+2, clés tenant des vues, garde RLS-off, helper transaction-local, même client, rollback et séquence A→B→A sont PASS; le test PostgreSQL A→B→A a été exécuté, pas ignoré.
- Backup/restore PostgreSQL jetable : **59 tables / 900 lignes**, SHA-256 `d2858e034d8258265e3eb9ebad7116e231b417e8112bd9ca80fffa9c7df4ad61`. Preuve synthétique CI seulement, pas la sauvegarde de production.
- Runtime least-privilege, MFA/PostgreSQL et les deux tests Chromium sont également SUCCESS.

Cette CI valide le code et les tests isolés, **pas** l'activation RLS ni l'état Coolify/production. #318 reste OPEN/DRAFT, non fusionnée. Le dernier HEAD #316 `2f7cc04c91b8bbde2a13cea68ef08535976d8c1c` a ses propres workflows en cours; le commit de cette actualisation documentaire créera un nouveau HEAD qui devra être revalidé.
