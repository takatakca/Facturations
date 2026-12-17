# Facturations — contrat d’archivage PDF v3 (proposition additive)

Date : 13 décembre 2026 (HNE)  
Statut : **PROPOSITION TECHNIQUE — NON EXÉCUTABLE, NON FUSIONNÉE, NON ACTIVÉE**  
Branche de travail : fix/official-invoice-pdf-v3-20261212, PR #309  
Référence main au début de cette passe : f5d6f0302686dcbcd67dbb57a150359bf9735703

## Décision de sécurité

Ce document prépare le prochain incrément sans changer le contrat de stockage existant. Il ne constitue ni une migration SQL prête à appliquer, ni une approbation de Matt, ni une autorisation de publier ou d’émettre une facture.

Ne pas modifier ou réécrire les migrations 016 ou 043, leurs empreintes, ni les archives PDF v1/v2. Ne pas changer le verrou actuel de 60 migrations avant que le schéma, les tests PostgreSQL isolés, les droits runtime et la revue propriétaire soient terminés. Aucune migration de production, fusion, publication, émission, envoi ou opération financière n’est autorisée par cette proposition.

## État technique vérifié

1. Migration 016 crée facturations_invoice_issuer_bindings et facturations_qualified_invoice_documents. La table d’archives est tenant-scoped, référence l’entreprise, la liaison, la facture émise, le document source et le profil émetteur. Elle impose une archive unique par business_id + binding_id et par business_id + issued_invoice_id. Les lignes sont append-only.
2. Migration 043 ajoute facturations_qualified_document_byte_integrity_check. Cette contrainte exige exactement invoice-pdf-v2-issuer-winansi, la longueur exacte, le SHA-256 des octets, l’en-tête PDF et le marqueur EOF. Elle ne doit pas être contournée en étiquetant des octets v3 comme v2.
3. Les migrations 026 et 032 relient la publication au portail client à la table v2, à la facture, au client et à la révocation append-only. Le store et le lecteur du portail font actuellement des jointures directes vers cette table et comparent le SHA-256 publié.
4. src/qualified-invoice-document-store.js attend un Buffer et écrit la version v2 en dur. Le renderer v3 retourne explicitement { renderVersion, bytes } et exige une langue fr/en/es. Il n’est pas branché au store, aux routes, aux archives ni au portail.
5. Sur la tête de PR #309 d48ee2548d7d401c282f4b069502b06a53e7ad7b, le test PostgreSQL jetable confirme que le store v2 refuse l’objet v3, que l’INSERT v3 contre la contrainte 043 est refusé avec 23514 et qu’aucune archive résiduelle n’est créée. Le parcours v2 existant reste idempotent. Ces tests ne prouvent rien sur une base de production.

## Contrat cible — futures factures uniquement

### 1. Sélection immuable à la première matérialisation

- Pour une nouvelle archive v3, le premier archivage choisit exactement un render_version et une render_language. Les archives v1/v2 historiques conservent leurs métadonnées actuelles, y compris l’absence éventuelle de langue persistée; aucune langue n’est inférée ni ajoutée rétroactivement.
- Pour v3, render_version doit être exactement invoice-pdf-v3-issuer-winansi et render_language exactement fr, en ou es.
- Une reprise idempotente avec la même facture, liaison, profil, version, langue et contenu retourne la même archive et le même identifiant.
- Une reprise qui demande une autre version, une autre langue, un autre profil, un autre document source ou des octets différents retourne un conflit fermé. Elle ne remplace pas le document déjà archivé.
- La version et la langue ne sont jamais déduites du navigateur, d’un paramètre non authentifié ou d’une traduction disponible au moment du téléchargement.
- Les archives historiques v1/v2 sont relues telles quelles. Aucun rerendu, aucune mise à jour d’octets, aucune recalculation de hash et aucun remplacement rétroactif.

### 2. Migration additive proposée — numéro 061 à confirmer

La voie recommandée est une table d’archives v3 séparée, tenant-scoped, plutôt que l’élargissement de la contrainte 043 ou le stockage de bytes v3 dans la table v2.

La table candidate facturations_qualified_invoice_documents_v3 devrait au minimum conserver :

- id, business_id, binding_id et issued_invoice_id ;
- source_document_id et source_document_sha256 ;
- issuer_profile_id, issuer_profile_hash et issuer_profile_version ;
- document_kind fixé à QUALIFIED_INVOICE_PDF ;
- render_version fixé à invoice-pdf-v3-issuer-winansi ;
- render_language limité à fr, en ou es ;
- content_type fixé à application/pdf ;
- content_sha256, byte_length, pdf_bytes et created_at ;
- delivery_state fixé à NOT_AUTHORIZED.

Elle doit reprendre les clés étrangères composites business_id des tables 016, les références à la facture, à la liaison, au document source et au profil émetteur, ainsi que les contraintes uniques par entreprise + liaison, entreprise + facture, entreprise + identifiant et entreprise + hash de contenu.

La garde d’intégrité PostgreSQL doit vérifier au moment de l’INSERT que la liaison, la facture, le profil et le document source appartiennent à la même entreprise et à la même facture; que la facture est ISSUED_CONFIRMED et NOT_AUTHORIZED; que le profil est VERIFIED et que son hash/version correspondent à la liaison; que le document source est intègre; et que les éléments fiscaux exigés existent. La contrainte d’octets doit vérifier le render_version v3 exact, la langue permise, la taille, le SHA-256, l’en-tête PDF et EOF. Les lignes restent append-only.

Un garde de concurrence par facture doit empêcher qu’une matérialisation v2 et une matérialisation v3 concurrentes créent deux archives canoniques. Les deux chemins d’INSERT doivent prendre le même verrou transactionnel tenant + facture avant de vérifier l’existence de l’autre version. Un conflit de version doit être explicite, jamais résolu par écrasement ou par choix silencieux.

Le rôle runtime ne reçoit que les droits strictement nécessaires à la lecture et à l’insertion contrôlée; aucun UPDATE ou DELETE sur les archives. Les nouvelles tables et séquences doivent être ajoutées explicitement à ops/runtime-db-grants.sql et aux tests de privilèges. Toute fonction SECURITY DEFINER éventuelle exige un search_path fixe et une revue dédiée.

### 3. Publication et téléchargement client — incrément distinct

Les migrations 026/032 et les stores du portail sont liés directement à la table v2. La migration 061 d’archive ne doit donc pas prétendre rendre le PDF v3 téléchargeable.

Un incrément ultérieur (062 ou numéro libre) doit ajouter une voie de publication/révocation v3, ou un contrat versionné équivalent, sans casser les publications v2 existantes. Il doit lier la même entreprise, la facture, le client, l’identifiant de l’archive v3 et son SHA-256. La révocation doit rester append-only. Le lecteur doit vérifier à chaque requête la session client, business_id, customer_id, facture, identifiant/version du document, SHA-256 et absence de révocation. Le téléchargement ne doit jamais utiliser un lien public non authentifié.

L’API doit distinguer explicitement une archive v2 d’une archive v3; un UUID seul ne doit pas être interprété sans version si deux magasins peuvent être interrogés. Les anciennes routes v2 restent compatibles et les anciennes publications ne sont pas migrées ni réémises automatiquement.

## Recette obligatoire sur PostgreSQL jetable

Avant de créer 061/062 et avant de toucher au verrou :

1. Construire une base synthétique à partir des migrations verrouillées 001–060, puis appliquer uniquement la migration candidate dans cette base jetable.
2. Prouver que toutes les lignes v1/v2, octets, identifiants et SHA-256 avant/après sont strictement identiques.
3. Accepter un document v3 valide et refuser les versions inconnues, langues inconnues, hash faux, taille fausse, en-tête/EOF faux, profil non vérifié, profil ou source d’une autre facture, facture non émise, état de livraison différent et preuve fiscale manquante.
4. Prouver l’idempotence de la reprise identique et le refus d’une reprise avec langue/version/profil/source/octets différents.
5. Exécuter deux matérialisations concurrentes v2/v3 sur la même facture et prouver qu’une seule version canonique gagne; aucune double archive ni ligne orpheline ne doit subsister.
6. Prouver rollback intégral lorsqu’une insertion ou une liaison échoue, puis UPDATE/DELETE refusés sur les archives.
7. Pour le portail v3, prouver l’autorisation OWNER explicite, le refus inter-entreprise et inter-client, le hash exact, la révocation et l’impossibilité de télécharger après révocation. Réexécuter les scénarios v2 sans régression.
8. Exécuter Node 20/22, PostgreSQL 16, Chromium, le contrôle du verrou, le contrôle du rôle runtime et la restauration synthétique sur le SHA exact.

Le verrou 001–060 reste inchangé tant que cette proposition n’est pas approuvée et implémentée. Une migration 061 future devra être ajoutée avec son blob SHA-1 exact et son ordre séquentiel; le compteur, les tests et les droits doivent évoluer ensemble. Aucun marqueur de production ne doit être modifié dans cette passe.

## Décisions réservées à Matt

- Valider le choix de l’architecture d’archive séparée et de publication versionnée.
- Approuver l’identité de l’émetteur, les mentions fiscales/légales et les versions FR/EN/ES du PDF officiel.
- Approuver le rendu visuel final, l’accessibilité et les caractères non couverts par WinAnsi.
- Autoriser séparément toute fusion, migration de production, activation, publication client ou émission. La présente demande de finalisation n’autorise aucune transaction ni aucun envoi.

## Production — blocage indépendant de la proposition PDF

La dernière preuve stricte disponible est le job 151358435258 du run 49131593528 : le workflow a échoué avec PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=HTTP_503 à 2026-12-14T02:49:35Z (13 décembre 21 h 49 min 35 s HNE), pour le SHA attendu f5d6f0302686dcbcd67dbb57a150359bf9735703. Aucun SHA servi, état TLS actuel ou résultat complet /health et /ready n’est démontré par cette tentative. La cause du 503 est inconnue. L’accès opérateur Coolify n’est pas établi; il faut d’abord une inspection en lecture seule par l’opérateur de la ressource facturations.bolon.ca, puis une autorisation distincte de Matt avant redémarrage, changement de configuration ou redéploiement.

Même après rétablissement HTTP, restent les preuves privées PostgreSQL 60/60, rôle runtime/TLS, sauvegarde chiffrée et restauration hors hôte, coffre et clé, OWNER/MFA, parcours métier, PDF officiel, Stripe, SMTP, fiscalité et Loi 25. Une CI verte ou une fusion ne remplace aucune de ces preuves LIVE.

## Concurrent direct — FreshBooks Canada

Vérification documentaire officielle le 13 décembre 2026 :

- Tarifs catalogue mensuels affichés hors promotion : Lite 26 CAD (limite de 5 clients), Plus 42 CAD (50 clients), Premium 72 CAD (clients illimités), Select sur devis. La promotion 80 % pour trois mois affichée sur le site est temporaire et ne doit pas être présentée comme le prix normal.
- FreshBooks annonce les factures récurrentes automatisées, le portail client, les estimations et les rappels de paiement automatisés; la réconciliation bancaire et la capture automatique des reçus sont disponibles selon le niveau de plan.
- Sources : https://www.freshbooks.com/en-ca/pricing ; https://support.freshbooks.com/hc/en-us/articles/216631328-How-do-I-create-an-invoice ; https://support.freshbooks.com/hc/en-us/articles/227559727-What-are-payment-reminders-and-late-fees ; https://support.freshbooks.com/hc/en-us/articles/360020333092-What-is-bank-reconciliation .

Écart Facturations : le moteur de récurrence actuel prépare des brouillons, il ne doit pas être présenté comme émission/rappel automatique; les imports bancaires CSV/OFX et rapprochements manuels ne sont pas une connexion bancaire; le PDF v3 est encore un candidat isolé; le portail et les parcours métier ne sont pas certifiés en production. Priorité : fiabilité et sécurité LIVE, archivage/PDF et portail authentifiés, puis récurrence/rappels contrôlés et rapprochement comptable. Ne pas copier des liens publics non authentifiés. Aucun compte FreshBooks n’a été créé et aucun achat n’a été effectué.


## Preuve ciblée proposée — concurrence inter-version (prototype de test, pas migration)

Le verrou consultatif commun seul ne garantit pas l'unicité entre deux tables si une transaction REPEATABLE READ a déjà établi un instantané. La recette `tests/pdf-v3-archive-concurrency.integration.test.js` reproduit ce cas sur deux tables fictives, puis évalue une alternative : registre canonique à clé primaire (business_id, invoice_id), contrat immuable version/langue/hash et clés étrangères composites sur deux tables d'archives fictives. Le test exige une seule version gagnante sous READ COMMITTED et REPEATABLE READ (conflit métier ou 40001), reprise identique, conflit de langue, refus direct de version discordante, rollback sans orphelin, et séparation des tenants. Le marqueur `legacy-unspecified` appartient exclusivement à la maquette ; il ne prétend pas connaître la langue historique et n'est pas écrit dans les archives v1/v2 existantes. Le schéma de test aléatoire est créé puis nettoyé uniquement dans localhost/facturations_test.

Statut de cette preuve : CI à certifier sur le HEAD exact. Même verte, la maquette ne démontre pas la migration 061, le remplissage initial du registre à partir des archives réelles, les privilèges runtime, la protection des mutations du registre, la chaîne de provenance complète ni le portail. Si l'architecture est retenue par Matt, la migration devra traiter ces points, conserver tous les octets/hashes historiques et garantir la contrainte unique sur les deux vrais chemins d'INSERT, sans modifier 016/043. Aucun SQL dans db/, aucune activation et aucune opération de production.
