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
