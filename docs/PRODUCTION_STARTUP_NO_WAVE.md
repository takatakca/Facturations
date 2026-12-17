# Facturations — mise en service autonome sans Wave (actualisé au 11 décembre 2026)

Source de vérité : [PR #178 fusionnée](https://github.com/takatakca/Facturations/pull/178), `main` au SHA `608b9c0ddf8ae48405c7021601d0555aed6bc077` lors du contrôle. La décision propriétaire du 4 décembre abandonne Wave. Les anciennes instructions demandant `WAVE_BUSINESS_ID` ou un compte Wave ne s'appliquent plus au démarrage de la nouvelle application. Elles restent historiques dans `docs/FINALISATION.md`.

## Ce que le dépôt sait actuellement faire

- Serveur Node en `NODE_ENV=production` sans variable Wave, grâce à `FACTURATIONS_BUSINESS_ID` (le repli hérité Wave est conservé seulement pour les bases déjà existantes).
- Répertoire privé des clients, brouillons de factures en CAD, articles et taux de taxes saisis par facture, revue / autorisations internes, PDF et portail client derrière les gates d'identité. Les fonctions réelles exigent la base dédiée migrée et les sessions autorisées.
- Un webhook Stripe **de réception et de preuve** signé, avec refus des événements en mode test en production. **Cela n'est pas un moteur de création de paiement / Checkout.**
- Le catalogue autonome de produits/services et taxes réutilisables existe dans le code depuis PR #181 (migration 047); il doit être appliqué à la base dédiée avant usage. La comptabilité double entrée complète n'est pas encore livrée. La parité Wave est une exigence, pas un fait accompli.
- `/health` renvoie la vie du processus, `/ready` requiert que PostgreSQL dédié réponde. Environnements absents et preuves réelles non obtenues ne doivent pas être présentés comme actifs.

## Interventions sur le bon resource Coolify (personne ayant réellement accès)

1. Confirmer que l'application Coolify est le projet **Facturations** et utilise le bon dépôt + SHA, avec son PostgreSQL **exclusivement dédié**. Ne pas toucher aux ressources TAKATAK-V1 ou aux autres applications.
2. Placer les variables **dans l'environnement privé** de l'application :
   - `NODE_ENV=production`
   - `FACTURATIONS_BUSINESS_ID` : identifiant métier **stable de l'entreprise Facturations**, conforme au périmètre des données existantes. Ce n'est **pas** un identifiant Wave. Ne pas en changer après écritures sans migration contrôlée.
   - `FACTURATIONS_DATABASE_URL` : URL du **rôle runtime à privilèges limités** de la base dédiée.
   - `FACTURATIONS_BUILD_ID` (optionnel et public) contient le SHA Git de la révision déployée. Le serveur accepte aussi `SOURCE_COMMIT` seul. Si les deux valeurs sont renseignées, elles doivent être identiques après normalisation. Une valeur mal formée ou deux valeurs contradictoires donnent `unknown`. Les identifiants abrégés ne servent qu’à l’affichage.
   - `FACTURATIONS_PUBLIC_ORIGIN=https://facturations.bolon.ca`
   - `FACTURATIONS_TOTP_ENCRYPTION_KEY` : clé privée hexadécimale de 32 octets, persistante.
   - `FACTURATIONS_TRUST_PROXY=1`
   - `PORT` si l'hébergement le requiert (par défaut 3000).
   Optionnel, **laisser absent tant que le oui de Matt n'est pas donné** (la route d'envoi SMTP répond alors 404) : `FACTURATIONS_SMTP_HOST`, `FACTURATIONS_SMTP_USER`, `FACTURATIONS_SMTP_PASSWORD`, `FACTURATIONS_SMTP_FROM`, `FACTURATIONS_SMTP_PORT` (décision Matt : `smtp.gmail.com:587` avec STARTTLS; le port 465 utilise le TLS implicite). Les cinq se posent ensemble ou pas du tout.
   Aucun de ces secrets ou valeurs de locataire ne doit être committé ou transmis dans les journaux publics.
3. Déployer le conteneur à partir du SHA autorisé. Si le terminal reste inaccessible lorsque le conteneur est `unhealthy` faute de schéma, utiliser **l'exécution de commande administrative sur le conteneur prévu à cet effet**, plutôt que désactiver les gardes de sécurité. L'application sans base migrée n'est pas `ready`.
4. **Contrôler le registre sans modifier la base.** Identifier la base dédiée et la révision de référence dans Coolify. Sur une console privée de cette même version, définir `FACTURATIONS_MIGRATION_DATABASE_URL` pour le seul processus de contrôle (compte opérateur distinct du rôle applicatif, avec lecture du registre). Sur une connexion distante, le contrôle impose TLS avec vérification du certificat. Le seul paramètre d’URL admis est `sslmode=verify-full`, avec `disable` également accepté en boucle locale. Ne jamais donner au rôle applicatif accès au registre.
5. Pour préparer **uniquement la base Facturations**, donner au processus opérateur `FACTURATIONS_MIGRATION_DATABASE_URL` (compte migrateur distinct), `FACTURATIONS_RUNTIME_DB_ROLE`, `FACTURATIONS_RUNTIME_DB_PASSWORD`. Sauvegarde et contrôle du nom de base avant tout changement.
   Pour `npm run check:runtime-db` (précontrôle privé en lecture seule sur la base Facturations dédiée), l'opérateur utilise `FACTURATIONS_DATABASE_URL` avec **l'identité du rôle runtime** (jamais celle du migrateur); les secrets restent privés et le précontrôle ne les affiche pas. **Ne pas confondre** avec `FACTURATIONS_RUNTIME_DATABASE_URL`, qui sert uniquement au script isolé `node scripts/verify-runtime-db-privileges.js` : ce dernier exige `127.0.0.1` ou `localhost` et la base jetable `facturations_test`, et refuse toute cible de production.
   - Variables **CI/test uniquement**, à ne jamais utiliser comme autorisation de rollout production : `FACTURATIONS_TEST_ENABLE_RLS` et `FACTURATIONS_TEST_RUNTIME_ROLE` sont réservées à `scripts/setup-test-db.js` sur la base jetable locale `facturations_test`; elles ne remplacent ni l'autorisation opérateur de 063 ni le rôle runtime production.
6. Commandes opérateur, uniquement dans la ressource dédiée, après contrôle de l'accès et autorisation :
   ```bash
   npm run check:migrations
   npm run ops:verify-migrations
   ```
   La première commande vérifie les fichiers locaux. La seconde ouvre une transaction en lecture seule, vérifie les tables et vues publiques attendues, puis compare chaque entrée du registre au fichier verrouillé (ordre, nom, empreinte, état APPLIED et date renseignée). Elle termine par ROLLBACK. Conserver uniquement le total, l’empreinte du verrou, la date et le SHA de la révision contrôlée. Le verrou local couvre **63/63** fichiers. Avant l’autorisation séparée de 063, 061/062 peuvent être appliquées avec RLS encore OFF et 063 reste pending; après autorisation explicite de 063, la vérification complète peut atteindre **63/63**. Cette preuve porte sur le registre et l’inventaire. Vérifier séparément l’identité de la ressource, les droits, les sauvegardes et le comportement applicatif.
7. Si le registre est complet, passer directement au contrôle du rôle applicatif. En cas d’écart, inspecter en privé la cible et la cause. Ne jamais lancer une migration automatiquement en réponse à un échec du contrôle. Une base neuve ou incomplète requiert une intervention distincte et autorisée, après sauvegarde chiffrée et essai de restauration. Ne jamais réécrire les migrations verrouillées ni supprimer un marqueur STARTED sans réconciliation.
   - Pour la préparation autorisée uniquement, utiliser le compte migrateur dédié et les variables privées `FACTURATIONS_RUNTIME_DB_ROLE` et `FACTURATIONS_RUNTIME_DB_PASSWORD`. Exécuter `npm run ops:prepare-db -- --confirm=APPLY_FACTURATIONS_MIGRATIONS`, puis répéter `npm run ops:verify-migrations`.
   - Retirer les identifiants opérateur de la session. Exécuter `npm run check:runtime-db` avec le compte applicatif dans `FACTURATIONS_DATABASE_URL`. Le contrôle vérifie aussi les droits effectifs par colonne, dont les trois mises à jour autorisées sur la table TOTP.
8. Vérifier le routage du proxy, le certificat public de **facturations.bolon.ca** et l'absence d'exposition directe du port Node. Dans l’environnement de la sonde, définir `FACTURATIONS_EXPECTED_SHA` avec la révision approuvée obtenue indépendamment du site. Pour vérifier le déploiement, exécuter les deux lignes ensemble.
   ```bash
   FACTURATIONS_EXPECTED_SHA="${FACTURATIONS_EXPECTED_SHA:?SHA complet du déploiement requis}" \
     npm run ops:verify-production
   ```
   Exiger TLS valide, **HTTP 200** et **`ok:true`** sur **/health et /ready**, puis **`releaseShaVerified:true`** avec le SHA attendu. Le workflow GitHub `Public production HTTPS evidence` permet une confirmation externe.
9. Initialiser le premier propriétaire avec MFA par la cérémonie privée `npm run ops:bootstrap-owner` (code personnel nécessaire), puis vérifier en vrai le login FR/EN, la gestion du répertoire client, la saisie des brouillons et l'isolation des droits. Les secrets de compte et TOTP ne doivent pas figurer dans GitHub.
10. Stripe **live seulement si réellement configuré et autorisé** : attacher le webhook signé au même compte marchand avec son `FACTURATIONS_STRIPE_WEBHOOK_SECRET` réel; laisser `FACTURATIONS_STRIPE_ALLOW_TEST_MODE` absent. Le code existant valide des **preuves de paiement**, mais ne permet pas à lui seul de lancer un Checkout ni de facturer. Ne pas afficher de faux paiement ou de reçu.
11. Ne déclarer les fonctions « clients, factures, produits, taxes, paiements » finalisées qu'après leur propre test fonctionnel réel et les vérifications d'identité, taxe, données, conformité et rapprochement, et non en se fondant sur `/ready` uniquement.

## Contrôle de la cible opérateur avant toute écriture

La vérification en lecture seule et la préparation utilisent le même contrôle de cible. Si les deux URL sont fournies, les noms de base, hôtes et ports doivent correspondre et les comptes doivent être distincts. Un éventuel rôle à provisionner doit correspondre au compte applicatif. En présence d’un pooler ou d’un alias qui diffère, faire valider la topologie par l’opérateur avant de poursuivre. Ne jamais masquer un écart en retirant une variable.

Pour une base distante, employer un nom d’hôte couvert par le certificat et `sslmode=verify-full`. Le seul paramètre accepté dans l’URL opérateur est `sslmode`. Monter le certificat CA approuvé en lecture seule dans la console privée. Définir `NODE_EXTRA_CA_CERTS` pour Node dès son lancement et `PGSSLROOTCERT` pour psql avec les chemins des certificats de confiance. Ne pas mettre ces chemins, les URL, les mots de passe ou les clés dans les notes. Seule une connexion locale de test peut désactiver TLS. Le contrôle opérateur ne modifie pas la configuration TLS du serveur applicatif.

1. Confirmer en privé la cible dédiée et les copies chiffrées restaurables. Exécuter `npm run ops:verify-migrations` en lecture seule. Un refus `UNSAFE_MIGRATION_TARGET` précède toute connexion.
2. En cas de `PUBLIC_INVENTORY_MISMATCH`, consulter `INVENTORY_SAMPLE` si présent. Le contrôle retient d’abord les 61 noms attendus (58 tables, 2 vues et le registre), puis des objets supplémentaires jusqu’à la limite de 62. Il compte séparément les noms absents et les objets présents de type ou de persistance incorrects. Si `truncated` vaut vrai, `extra` est un minimum. Confirmer le total en privé. Un écart parmi les 10 séquences peut entraîner le même refus sans compteurs. Dans les deux cas, aucune entrée du registre n’est lue.
3. Pour une préparation distinctement autorisée avec attribution de droits, psql vérifie sa propre connexion avant la première écriture. Si `PSQL_TARGET_UNVERIFIED` apparaît, vérifier le binaire, la confiance CA et la cible. Une fois les changements terminés, vérifier de nouveau le registre et lancer `npm run check:runtime-db` avec le rôle applicatif. Ne publier que des codes fixes, des totaux et la révision.

### Interpréter un refus du registre

Après validation de la cible, des relations et des séquences, un refus de validation des entrées produit `LEDGER_SAMPLE` avec le code d’erreur habituel. La commande reste en lecture seule et échoue. Elle n’affiche aucun nom de fichier ni aucune empreinte d’entrée.

- `observed` compte les entrées examinées. Si `capped` vaut vrai, la limite de lecture est atteinte (61 pour le verrou actuel de 60) et les compteurs peuvent être partiels.
- `verifiedPrefix` mesure la suite initiale 001 à N dont l’ordre, le nom, l’empreinte, l’état APPLIED et la date finie sont conformes. `gaps` compte les numéros absents avant le dernier numéro reconnu. Une fin de registre manquante ne crée pas de trou intérieur.
- `duplicates` et `outOfRange` comptent les doublons de numéros reconnus et les numéros étrangers au verrou. `wrongName` et `wrongHash` comparent chaque numéro reconnu à sa propre entrée. `notApplied` et `invalidDate` concernent toutes les lignes observées. Les écarts peuvent se cumuler sur une ligne.

Par exemple, `MIGRATIONS_PENDING` avec 59 lignes observées, un préfixe vérifié de 58 et une date invalide impose aussi une vérification de la ligne 059. Ne pas déduire de ces compteurs une migration à rejouer. Préserver le registre et les fichiers verrouillés, dont 047, jusqu’à réconciliation.

## Preuves à relever, dans l'ordre (rien de ceci n'est encore prouvé au 7 décembre)

| # | Étape | Preuve attendue | Statut au 2026-12-07 |
|---|---|---|---|
| 1 | Révision déployée | l'image Coolify porte le SHA de `main` voulu (≥ 9e63d5a), relevé dans l'interface Coolify ; `/health` n'expose pas le SHA, donc `releaseShaVerified` reste `false` | non relevé |
| 2 | `check:migrations` | « verified 001-063 » | vérifié en CI seulement |
| 3 | `ops:prepare-db` | 061/062 appliquées avec RLS OFF et 063 pending par défaut; 63/63 uniquement après autorisation séparée de 063 | non fait |
| 4 | `check:runtime-db` | matrice de privilèges du rôle runtime conforme | non fait |
| 5 | `ops:verify-production` / workflow `production-readonly-proof` | `/health` et `/ready` 200, TLS de confiance | **200 / 200 observés** (runs 47718444415 et 47720071826), SHA non prouvé |
| 6 | `ops:bootstrap-owner` + login OWNER FR/EN avec MFA | session valide, refus inter-locataires | non fait |
| 7 | Émission native sous le rôle runtime | succès (facture émise et PDF archivé) | **code livré (migration 051, option C, PR #197) mais non prouvé en production** : exige 051 appliquée puis test réel sous le rôle runtime — voir `RUNTIME_ISSUANCE_PRIVILEGE_DECISION_2026-12-06.md` |
| 8 | Envoi SMTP / paiement Stripe | réception réelle / événement signé réel | interdit sans le oui de Matt par item (G4) |

Ne déclarer « LIVE » qu'après les lignes 1 à 7 prouvées ; la ligne 5 seule ne suffit pas.

## État des preuves au 5 décembre 2026

- **GitHub** : #178, #181, #183 et #186 fusionnées; `main` `6c60095a493a0ae5ef7bd2cf5cc7a625a84ce148`; CI de ce commit 5/5 réussie.
- **Coolify** : aucun accès opérateur connecté dans la session GPT-6; environnement, variables, migrations et statut du conteneur **non lus et non modifiés**.
- **HTTPS externe** : ni certificat public valide ni réponses applicatives 200 confirmés pendant cette session; la résolution DNS depuis l'environnement d'exécution a échoué. Le contrôleur ajouté doit fournir un résultat indépendant depuis GitHub Actions.
- **Base dédiée** : ledger réel et nombre de migrations appliquées **inconnus**; le ledger 001–063 réel n'est pas démontré.
- **Stripe Checkout LIVE, émission native et SMTP métier** : non homologués; aucun paiement, aucune facture ni aucun courriel réel envoyé. PR #186 ne fournit qu'un précontrôle local des justificatifs.

Cette procédure n'active ni émission, ni livraison, ni paiement, ni migration par un simple `git push`. Les interventions réelles doivent utiliser le compte d'hébergement et la base exclusivement dédiés à Facturations.


## Reprise de preuve — 8 décembre 2026, 03:35 EST

Dernier workflow public planifié trouvé : run 47966537385, lancé 2026-12-08T01:55:02Z sur le commit source fe6233cf699c7291c5d990bc274a8851d7a4f540. Le log de `public-https-and-readiness` confirme 2026-12-08T01:55:16Z : certificat TLS autorisé (expiration 2027-03-06T20:06:13Z), `/health` HTTP 200, `/ready` HTTP 200. La preuve indique `releaseShaVerified:false`. Elle est antérieure à la reprise 03:35 EST et ne démontre pas le SHA servi, le ledger 001–063, les privilèges runtime, le backup/restore réel, OWNER/MFA ou SMTP.

À 03:35 EST, l'Opera Browser Connector répond `Browser not connected`; les ouvertures externes actuelles de /health et /ready sont inaccessibles depuis l'environnement courant. Coolify, volume, clés et base dédiée ne sont pas accessibles. Statut : preuve HTTP/TLS historique seulement, aucun GO LIVE.

## Vérification de la révision annoncée par le serveur

Relever dans Coolify le commit complet du déploiement réussi et vérifier son association à l’image courante. L’identité déclarée par le serveur dépend des paramètres du déploiement. Elle ne prouve pas à elle seule la provenance du conteneur.

Exécuter `npm run ops:verify-production` avec `FACTURATIONS_EXPECTED_SHA` défini dans l’environnement de la sonde. Utiliser le SHA attendu, obtenu indépendamment de la réponse HTTP, en 40 caractères hexadécimaux minuscules. N’utiliser aucun secret dans ces deux paramètres publics.

- Une valeur attendue vide, abrégée ou invalide interrompt le contrôle avec `EXPECTED_SHA_INVALID` avant toute requête.
- Sur `/health` comme sur `/ready`, une valeur servie absente, abrégée ou différente du SHA attendu provoque `RELEASE_SHA_MISMATCH`. La commande échoue sans publier de preuve positive.
- Les deux réponses HTTPS doivent réussir et annoncer exactement le même SHA complet que celui fourni à la sonde pour obtenir `releaseShaVerified=true`.
- Sans variable attendue, la commande mesure la disponibilité et conserve `releaseShaVerified=false`, même si le serveur annonce une révision. Si les réponses divergent, `servedBuild` vaut `unknown`. Les deux observations restent séparées dans `evidence`.

Dans cette version du workflow GitHub, le lancement manuel, la tâche planifiée et les push ciblés sur `main` imposent tous le SHA complet de l’exécution. Un SHA omis, mal formé ou différent de `GITHUB_SHA` fait échouer la sonde avec `WORKFLOW_SHA_INVALID` avant toute requête. Les pull requests et les autres branches ne lancent aucune sonde externe. Une relance d’un ancien job garde sa révision d’origine. Vérifier que le SHA du job correspond bien au déploiement approuvé.

Les résultats historiques ci-dessous proviennent d’une version antérieure du workflow. Pour contrôler une version déployée différente du `main` actuel, utiliser la commande de l’étape 8 hors de GitHub Actions avec le SHA approuvé. Deux réponses cohérentes ne prouvent pas que toutes les instances ont été remplacées.

Vérifier séparément les migrations, les droits PostgreSQL, la restauration et les parcours authentifiés. Le contrôle public ne déclenche aucune opération de facturation.


## Reprise de preuve LIVE — 11 décembre 2026, 09 h 14 HNE

Le workflow planifié `Public production HTTPS evidence` run [48723600140](https://github.com/takatakca/Facturations/actions/runs/48723600140), sur le HEAD `50b63fa011b26bb1eb5341653ce8b1aaafecad03`, a d'abord échoué sur `HTTP_502`. Le job public en échec a été relancé en lecture seule (job `150035854233`) et a ensuite terminé avec succès.

Sortie observée à `2026-12-11T14:14:29Z` :
- `/health` : HTTP 200, `ok:true`, build `50b63fa011b26bb1eb5341653ce8b1aaafecad03`.
- `/ready` : HTTP 200, `ok:true`, même build complet.
- TLS autorisé sur les deux réponses; certificat annoncé jusqu'au `2027-03-06T20:06:13Z`.
- Le SHA exposé correspond exactement au SHA `main` checkout par le runner.

Réserve : le workflow planifié fournit déjà `FACTURATIONS_PROBE_SHA`, mais son ancien script shell ne le passait à `FACTURATIONS_EXPECTED_SHA` que pour l'événement `push`. Le log affiche donc `releaseShaVerified:false`, malgré la correspondance explicite des deux valeurs. Une PR de durcissement du workflow est préparée pour transmettre systématiquement le SHA attendu et n'exécuter la preuve publique que sur `main`. Après son intégration, un nouveau run devra afficher `releaseShaVerified:true`.

La première tentative `HTTP_502` et le succès du rerun sont conservés; le succès ponctuel ne prouve pas la stabilité 24/7. La lecture du domaine depuis le bac à sable reste bloquée par DNS (`ENOTFOUND`). Aucun accès à l'interface Coolify, aux conteneurs, aux logs de déploiement ou au compte opérateur n'est disponible ici : image/révision Coolify non relevées.

Les éléments suivants demeurent non prouvés sur l'infrastructure réelle : migrations PostgreSQL 001–063, droits runtime, backup chiffré/restauration, bootstrap OWNER/MFA, E2E métier et validation fiscale/légale. Aucun changement de production, aucune migration, aucun paiement, aucune émission ni aucun envoi n'a été exécuté.


## Revalidation publique — 11 décembre 2026, 11 h 51 HNE

Dernier job public disponible sur le SHA main `50b63fa011b26bb1eb5341653ce8b1aaafecad03` : run [48723600140](https://github.com/takatakca/Facturations/actions/runs/48723600140), job `150140108521`, succès. Sortie `checkedAt=2026-12-11T16:51:10.008Z` :
- `GET /health` : HTTP 200, `ok:true`, build égal au SHA main complet.
- `GET /ready` : HTTP 200, `ok:true`, même build complet.
- TLS approuvé; certificat annoncé jusqu'au `2027-03-06T20:06:13.000Z`.
- `releaseShaVerified=false` : le workflow actuel de main transmet le SHA attendu seulement pour `push`, pas pour `schedule`. La première tentative du run avait renvoyé HTTP 502; le job GET-only relancé a réussi.

Le correctif de workflow est présent dans les branches ouvertes #302/#303/#304, pas dans main. Leurs jobs pull request montrent le test de régression réussi et le job public LIVE sauté, ce qui est le comportement attendu. Il faut une fusion autorisée sur main puis un run push/schedule strict affichant `releaseShaVerified:true`; les runs PR ne constituent pas une preuve LIVE.

Coolify reste non inspectable depuis cette session : aucun connecteur ni onglet ouvert; SHA/digest déployé, ID de déploiement, journaux et auto-déploiement restent à relever par l'opérateur. Aucun accès à la base réelle ni aucune migration n'a eu lieu. Google Drive reste `DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false` : aucun miroir Drive mis à jour.


## CI documentaire mise à jour — 11 décembre 2026

Après mise à jour des notes sur la branche #303, les cinq workflows pull_request sur le head `4e27f4859e3ca1ea8b05d3eb8b1acbe532aea31e` ont tous terminé en succès : runs `48832432872`, `48832432808`, `48832432948`, `48832432828` et `48832432699`. Le job `public-https-and-readiness` du run PR a été `skipped` comme attendu; aucune preuve LIVE n'est produite par ces exécutions. La tête #303 reste en attente de revue/autorisation OWNER. Le contrôle direct depuis le bac à sable ne résout pas le DNS de `facturations.bolon.ca` (`Could not resolve host`); la dernière preuve extérieure exploitable reste le runner GitHub du run `48723600140` à `16:51:10Z`. Le workflow strict n'est toujours pas dans main. Aucun déploiement, migration, privilège ou effet financier n'a été exécuté.


## Nouvelle preuve GET-only — 11 décembre 2026, 12 h 35 HNE

Rerun du job public `150169888918` dans le run [48723600140](https://github.com/takatakca/Facturations/actions/runs/48723600140), terminé `success`. Sortie `checkedAt=2026-12-11T17:35:51.794Z` : `/health` et `/ready` ont retourné HTTP 200, `ok:true`, TLS approuvé et même build complet `50b63fa011b26bb1eb5341653ce8b1aaafecad03`, identique à main. Certificat annoncé jusqu'au `2027-03-06T20:06:13Z`. Le champ `releaseShaVerified` reste `false`, car le workflow planifié sur main omet toujours le SHA attendu. Il s'agit d'un nouveau contrôle ponctuel, pas d'une preuve 24/7 ni d'une inspection Coolify/DB.

Sur la tête courante #303 `2c4bc4198a647ab77e13015576bb770c84ba2da0`, les cinq workflows PR sont tous success (runs `48834639633`, `48834639828`, `48834639626`, `48834639851`, `48834639695`). La partie de preuve LIVE est sautée sur une PR; la correction stricte n'est pas encore sur main. Aucun avis OWNER ne permet une fusion. Contrôle direct local : DNS de `facturations.bolon.ca` non résolu. Drive demeure `DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false`, Coolify non accessible. Prochain geste : revue/autorisation OWNER #303 et vérifications opérateur Coolify + DB dédiées avant certification.
