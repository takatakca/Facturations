# Cadrage de trois chantiers (12 décembre 2026) — document seulement

Aucun code applicatif n'accompagne ce document. Il décrit des options et des recommandations; **les décisions de produit, de fiscalité et d'infrastructure restent à Matt** (et à un comptable pour les taxes). Les faits ci-dessous viennent de la lecture de `src/`, `db/` et `.github/workflows/` sur `main`; rien n'est vérifié en production.

## 1. Sélecteur d'entreprise (multi-entreprises, ligne 9 de l'audit de parité)

**État réel.** Une instance = une entreprise : `FACTURATIONS_BUSINESS_ID` (config) fixe le locataire; chaque store reçoit `businessId` à la création et chaque requête SQL filtre dessus (≈ 435 mentions de `business_id` dans `db/`, 35 fichiers de migration). Les sessions OWNER sont liées à `business_id`; les routes refusent une session d'une autre entreprise (`owner.businessId !== businessId`). Il n'existe ni table d'entreprises, ni lien utilisateur ↔ plusieurs entreprises, ni sélecteur.

**Pourquoi c'est risqué.** Le modèle actuel est une garantie d'isolation forte (une valeur fixée au démarrage, impossible à changer par une requête). Un sélecteur transforme cette valeur en donnée dépendante de la session : toute faute d'oubli de filtre devient une fuite inter-entreprises. Les migrations déjà verrouillées (≤ 060) ne peuvent pas être réécrites.

**Options.**
- A. *Statu quo + une instance par entreprise* (recommandé tant qu'une seule entreprise est exploitée). Coût : un déploiement et une base par entreprise; aucun risque nouveau. Wave-parité « multi-entreprises » reste partielle, assumée.
- B. *Sélecteur dans une même instance.* Prérequis : table `facturations_businesses`, table d'appartenance (utilisateur, entreprise, rôle), session portant l'entreprise active, `businessId` résolu **par requête** (plus par processus), nouvelle matrice de tests de refus inter-entreprises sur chaque route, revue de sécurité, migration 061+ avec droits runtime. Gros chantier, à découper en PR minuscules.
- C. *Portail agrégé en lecture seule* au-dessus de plusieurs instances. Hors périmètre actuel.

**Décision demandée à Matt.** Combien d'entreprises seront réellement exploitées, et dans quel délai ? Si une seule : A. Si plusieurs sous le même propriétaire : B, après validation du modèle de rôles.

**Critères de réussite si B est choisi** : tests de refus croisés pour chaque store et chaque route; aucune route ne lit un identifiant d'entreprise fourni par le client; preuve que la session OWNER d'une entreprise reçoit 403/404 sur les données d'une autre; `check:runtime-db` à jour.

## 2. Taxes par défaut par fiche client

**État réel.** `invoice_customers` (migration 001) ne porte que nom, courriel, adresse. Les taxes sont décidées **par ligne** (`taxable` booléen) et par brouillon (`taxes`: au plus 3 entrées). `src/quebec-sales-taxes.js` impose le taux légal si une taxe se nomme TPS/TVQ (5 % / 9,975 %); les pages devis/récurrent appliquent TPS+TVQ via une case « taxable » cochée par défaut. Seul le droit québécois TPS/TVQ est supporté (règle du projet).

**Besoin possible.** Clients exonérés ou hors Québec (ex. exportation, fournisseurs de services désignés) où TPS/TVQ ne s'appliquent pas ou diffèrent.

**Options.**
- A. *Ne rien stocker; l'OWNER décoche « taxable » par ligne* (état actuel). Aucun risque, mais erreur humaine possible et pas d'historique du motif.
- B. *Drapeau de fiche client* « exonéré / à vérifier » qui **pré-décoche** la case taxable dans l'éditeur, devis et récurrence, sans jamais décider seul. Nouvelle migration (colonne ou table append-only `facturations_customer_tax_profiles` avec motif libre et date de revue), grants runtime, tests.
- C. *Règles par province / statut d'inscription.* Hors périmètre : exige une validation fiscale par un comptable et dépasse le droit supporté.

**Recommandation.** B limité à un **pré-remplissage avec confirmation humaine visible**, jamais une exemption automatique, et seulement après que Matt/un comptable ait confirmé quels statuts existent réellement dans sa clientèle. Les factures émises restent des instantanés immuables : un changement de fiche n'affecte jamais l'existant.

**Décision demandée.** Existe-t-il aujourd'hui des clients exonérés ou hors Québec ? Qui valide le motif d'exonération ? (décision fiscale, pas technique.)

**Critères de réussite si B.** Migration append-only; la case taxable reste modifiable et le résultat visible avant approbation; test qu'aucun brouillon n'est émis ni modifié par un changement de fiche; arrondi TPS/TVQ inchangé (10000 ¢ → 500 + 998).

## 3. Navigateur réel dans la CI

**Constat corrigé.** La CI exécute **déjà** des parcours Chromium réels, sans Playwright : `browser-smoke.yml` (4 scripts) et `browser-mfa-postgres.yml` (3 scripts, avec PostgreSQL) localisent `google-chrome`/`chromium` sur le runner (échec franc s'il manque, jamais de saut silencieux) et pilotent le navigateur via un pilote intégré aux scripts (`scripts/browser-smoke*.js`). Les scripts ajoutés récemment (`browser-smoke-quotes.js`, `browser-smoke-reports.js`) utilisent au contraire `require('playwright')`, installé à part dans mon environnement, **non déclaré** dans `package.json` (seule devDependency : `smtp-server`). Ils sont donc lancés à la main et ne sont pas dans la CI.

**Options.**
- A. *Réécrire ces deux scripts avec le pilote existant* (même style que `browser-smoke-mfa-postgres.js`) et les ajouter aux workflows existants : **aucune nouvelle dépendance**, cohérent avec la politique « pas de dépendance spéculative ». Coût : travail de réécriture (pilote plus bas niveau que Playwright).
- B. *Ajouter `playwright` (ou `playwright-core`) en devDependency* et lancer les scripts avec `executablePath: CHROME_BIN`. Plus simple à écrire, mais nouvelle dépendance de développement à auditer (`npm audit` est exécuté en CI avec `--omit=dev`), mise à jour du lockfile, taille d'installation; à autoriser explicitement.
- C. *Statu quo* : preuves manuelles documentées comme « non CI ».

**Recommandation.** A. Conserver Playwright hors dépôt tant que l'équipe ne l'autorise pas. B seulement sur décision explicite de Matt/opérateur.

**Critères de réussite.** Le workflow échoue si Chrome manque; les scripts n'utilisent que des données synthétiques `example.test`; la base est jetable (`facturations_test`, port local); aucun secret ni accès réseau externe.

## Ordre proposé (si Matt valide)
1. Navigateur en CI (option A) : sans effet sur le produit, utile à tout le reste.
2. Taxes par défaut (option B) **après** réponse fiscale.
3. Sélecteur d'entreprise : seulement si plusieurs entreprises sont confirmées.

## Ce que ce document ne fait pas
Il ne décide rien, ne crée aucune migration, ne modifie aucun workflow, n'ajoute aucune dépendance, et ne dit rien sur l'état de production.

## Suivi — première tranche exécutée (12 décembre 2026)
Option A du point 3, partiellement : `scripts/browser-smoke-readonly-pages.js` (sans Playwright, sans base, sans nouvelle dépendance) pilote le Chrome du runner en `--dump-dom`; une route de test pose le cookie de session puis redirige vers la page réelle. Il prouve dans la CI le rendu de `/internal/reports` et `/internal/overview` pour un OWNER connecté (échappement du DOM réel, lecture seule, FR/EN, refus anonyme) et est branché dans `browser-smoke.yml`. **Limites** : ce mode ne clique pas et ne télécharge pas; le parcours devis (formulaires, PostgreSQL) et le téléchargement CSV restent hors CI (CSV couvert par `tests/report-csv.test.js`; devis par `scripts/browser-smoke-quotes.js` manuel). Un pilote interactif demanderait un script embarqué comme `scripts/owner-review-chrome-drivers.js` : à décider avec Matt.

## Suivi — garde statique de portée entreprise (12 décembre 2026)
Préparation indépendante des décisions de Matt : `tests/tenant-scope-static.test.js` vérifie, sans base, que tout littéral SQL de `src/` qui nomme une table à `business_id` mentionne aussi `business_id` (58 tables détectées dans `db/`; une exception revue, la sonde de readiness). Utile si l’option B (sélecteur dans l’instance) est retenue : le filet empêche d’ajouter une requête non filtrée. Limite : heuristique sur littéraux, sans portée sur le SQL concaténé; ne remplace pas les tests d’isolation par store. Aucun changement d’exécution.

## Suivi — garde « rien ne sort » des modules lecture seule (12 décembre 2026)
`tests/readonly-modules-static.test.js` (sans base) vérifie que les modules de rapports, d’aperçu et d’import OFX (`sales-reports`, `reports-store`, `report-csv`, `browser-reports`, `overview`, `browser-overview`, `bank-ofx-import`) ne contiennent aucune écriture SQL, envoi de courriel, fournisseur de paiement ni accès réseau, et n’importent, même indirectement, aucun module d’envoi, de rappel, de paiement ou de grand livre. Heuristique sur le texte; complète les tests de comportement. Aucun changement d’exécution.

## Suivi — garde « pas de clé admin dans le navigateur » (12 décembre 2026)
`tests/browser-session-auth-static.test.js` (sans base) vérifie que chaque module `src/browser-*.js` qui lit le cookie de session du personnel refuse aussi les en-têtes `Authorization` et `X-Admin-Key`, et qu’aucun module navigateur n’utilise la clé admin comme identifiant. Heuristique textuelle; les tests de comportement de chaque route restent la preuve. Aucun changement d’exécution.

## Suivi — garde CSRF/Origin des routes POST navigateur (12 décembre 2026)
`tests/browser-post-protection-static.test.js` (sans base) vérifie que chaque module `src/browser-*.js` qui accepte un POST porte une défense CSRF : jeton CSRF ou contrôle d’en-tête `Origin` (avec `Sec-Fetch-Site`). Heuristique textuelle au niveau du module, pas de la route; les tests de comportement par route restent la preuve. Aucun changement d’exécution.

## Suivi — preuve par route CSRF/Origin et SHA servi (12 décembre 2026)
**Preuve par route.** Les tests de comportement existants refusent déjà une origine étrangère ou un CSRF invalide pour banque, grand livre, contacts, répertoire clients, vie privée, réception de reçus, soumission d’espace, portail client, connexion, devis, récurrences, incidents, catalogue, revue/impression OWNER et autorisation d’émission. Seul le POST `/internal/receipts/review` n’avait que le chemin heureux : `tests/expense-review-post-protection.test.js` ajoute 11 requêtes forgées (origine étrangère ou absente, Host étranger, `Sec-Fetch-Site: cross-site`, CSRF absent / faux / d’une autre session, sans cookie, `X-Admin-Key`, `Authorization`, JSON) toutes refusées avant que le store soit appelé, avec un témoin positif.

**SHA servi, lecture seule.** `scripts/verify-public-production.js` (GET `/health` et `/ready` seulement) a été lancé depuis ce bac à sable : `PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=ENOTFOUND` (le nom de domaine n’est pas résolu ici). **Aucune preuve de production n’a donc été obtenue.** Même avec accès réseau, `/health` et `/ready` ne renvoient aucun identifiant de version (`releaseShaVerified: false` par construction) : le SHA servi ne peut pas être prouvé sans geste opérateur ou changement d’application. Options, à décider avec Matt/l’opérateur : (a) exposer dans `/health` un identifiant de build non secret injecté au déploiement (changement d’exécution + variable côté Coolify); (b) l’opérateur fournit la preuve du SHA servi depuis Coolify. Rien n’a été modifié côté exécution.

## Suivi — garde des attributs de témoins (12 décembre 2026)
`tests/cookie-attributes-static.test.js` (sans base, sans réseau) vérifie que tout témoin que l’application peut poser (session du personnel, session client, consentement vie privée, langue; six littéraux) porte `Path=/`, `Secure`, `HttpOnly` et `SameSite=Lax` ou `Strict`, sans `Domain` ni `SameSite=None`; que les noms de témoins de session/consentement ont le préfixe `__Host-` (le navigateur impose alors Secure, `Path=/` et l’absence de `Domain`) et sont distincts; et qu’aucun en-tête `Set-Cookie` n’est un littéral en ligne (toujours un assistant revu). Heuristique textuelle; les tests de comportement des routes restent la preuve. Aucun changement d’exécution.

## Suivi — « WAVE_BUSINESS_ID manquant » : preuve que le démarrage n’en dépend plus (12 décembre 2026)
`tests/no-wave-startup.test.js` (sans base, valeurs synthétiques `example.test`) prouve au niveau de `src/config.js` : (1) la production démarre avec les seules variables `FACTURATIONS_*`, sans `WAVE_ACCESS_TOKEN` ni `WAVE_BUSINESS_ID` (`missingConfigVariables` vide; `waveToken` vide); (2) retirer n’importe quelle variable de production n’en fait jamais signaler une Wave comme manquante, ni dans la liste ni dans le message d’erreur; (3) un périmètre d’entreprise absent est nommé `FACTURATIONS_BUSINESS_ID` et placé en tête; (4) le profil d’intégration n’exige aucune variable Wave; (5) `WAVE_BUSINESS_ID` n’est qu’un repli historique (la valeur Facturations l’emporte); (6) `.env.example` ne préremplit aucune valeur Wave. Un message « WAVE_BUSINESS_ID manquant » vu en exploitation vient donc d’un déploiement antérieur à PR #178 ou d’une ancienne liste de contrôle, pas du code actuel : à confirmer par l’opérateur dans les journaux du déploiement réellement servi (non vérifiable d’ici).

**Migrations (rappel factuel, aucune action ici).** 001–060 sont verrouillées (`npm run check:migrations` PASS, preuve SHA-256 b75b2cfa…); 057–060 (récurrences, devis, conversion, brouillons d’envoi) ne sont appliquées à la base dédiée que par `ops:prepare-db`, geste opérateur sur la base isolée; l’état appliqué en production n’est pas vérifié. L’avertissement de collision 047 reste à lire avant d’intégrer les patchs d’émission natifs/SMTP de Drive. Aucune migration modifiée ni renumérotée.

## Suivi — garde des plafonds de corps de requête (12 décembre 2026)
`tests/request-body-limits-static.test.js` (sans base, sans réseau) vérifie que chacun des lecteurs de corps HTTP de `app.js`/`src/` (19 gestionnaires `on('data')`, dont le webhook Stripe, le JSON, les formulaires et le dépôt de reçus) compte les octets, refuse (413) au-delà d’un plafond, et que ce plafond est une constante numérique résolue de 16 MiB au plus (reçus 15 MiB, import bancaire 3×2 MiB + marge, formulaires de 0,5 à 32 KiB); aucun `for await` ni assistant de flux complet sur la requête. Seule exception : `receipt-ocr.js` lit la sortie d’un processus OCR local, pas un corps HTTP. Heuristique textuelle; ne remplace pas les tests de comportement 413 par route. Aucun changement d’exécution.

## Suivi — garde des en-têtes de réponse HTTP (12 décembre 2026)
`tests/response-headers-static.test.js` (sans base, sans réseau) vérifie, pour tous les appels `writeHead` de `src/` (plus de 30), que chaque réponse emploie un jeu d’en-têtes revu : `X-Content-Type-Options: nosniff` et `Cache-Control: no-store` (constantes `HEADERS` locales ou en ligne), avec défense anti-cadre (`X-Frame-Options: DENY` ou `frame-ancestors 'none'`) pour les modules HTML; les modules rapports, aperçu et devis réutilisent le jeu partagé des récurrences (aucun jeu local plus faible). Aucun défaut trouvé. Heuristique textuelle; complète les gardes CSP et cookies et les tests de comportement. Aucun changement d’exécution.

## Suivi — garde d’isolation du portail client (12 décembre 2026)
`tests/client-portal-isolation-static.test.js` (sans base, sans réseau) vérifie sur le texte : chaque requête de `client-portal-read-store.js` (liste, facture, PDF) est liée à l’entreprise (`p.business_id=$1`) et au client de la session sur la publication et sur le brouillon (`p.customer_id=$2`, `d.customer_id=$2`), exclut les publications révoquées, n’expose que des factures `ISSUED_CONFIRMED`, et reçoit `[tenant, session.customerId, …]`; l’identité client/entreprise n’est jamais lue de l’entrée de la requête; la session doit correspondre au tenant du store et porter un identifiant client UUID; la page `browser-client-portal.js` n’importe que les modules client, ne lit ni l’identité depuis les données de requête, ni le témoin du personnel, et ne teste `X-Admin-Key` que pour le refuser; aucun module client n’importe de module du personnel. Aucun défaut trouvé. Heuristique textuelle; complète les tests de refus inter-clients/inter-entreprises de comportement. Aucun changement d’exécution.

## Suivi — état de la liste de finalisation (12 décembre 2026)
`docs/FINALISATION_ETAT_2026-12-12.md` remet à jour les 28 items de `docs/FINALISATION.md` (verrou 001–060, « WAVE_BUSINESS_ID manquant » périmé, preuves par brouillon #255–#269) et sépare IMPLÉMENTÉ / TESTÉ / NON TESTÉ / BLOQUÉ. Documentation seulement : aucun code d’exécution modifié, rien vérifié en production.

## Suivi — garde statique d’accessibilité / mobile (12 décembre 2026)
`tests/accessibility-static.test.js` (sans base, sans réseau) vérifie, pour chacune des pages HTML produites par `app.js`/`src/` (23 modules) : `lang` sur chaque `<html>`, `viewport` et `<title>`, un repère `<main>`, zoom non bloqué (`user-scalable`/`maximum-scale`), aucun `tabindex` positif, `alt` sur toute image, et un libellé (`<label>` englobant, `for=`/`id` ou `aria-label`) pour chaque contrôle visible. Exception écrite : les 3 pages-refus d’une phrase (banque, grand livre, revue des reçus) n’exigent pas de viewport. Détecteur testé non vacueux. **Ne remplace pas** la revue accessibilité/mobile en staging (item 20, toujours BLOQUÉ) ni un audit WCAG : contrastes, ordre de focus réel, lecteurs d’écran et rendu mobile ne sont pas prouvés.

## Suivi — liste de revue #265–#271 et essai combiné (12 décembre 2026)
`docs/REVUE_BROUILLONS_265_271_2026-12-12.md` décrit la pile #265 → #271 (nature, effet nul à l’exécution, ce qui est prouvé ou non, conflits attendus). Essai de fusion combinée de #255–#271 sur `main` d3a4647 : 669 tests, 668 réussis, 0 échec, 1 ignoré, migrations 001–060 PASS. Documentation seulement ; rien fusionné, rien vérifié en production.

## Suivi — garde des points d’entrée d’identifiants (12 décembre 2026)
`tests/credential-endpoints-static.test.js` (sans base, sans réseau) vérifie : (1) mot de passe + TOTP du personnel — un seul appelant HTTP (`browser-staff-login.js`), limiteur réservé avant l’authentification, réponse 429, remise à zéro après succès, refus de se brancher sans limiteur, limiteur transmis par `app.js` ; (2) lien d’accès client — un seul appelant HTTP, secret de 256 bits (`randomBytes(32)`), haché SHA-256 (seule l’empreinte en base), usage unique, expiration et révocation ; (3) récupération MFA et invitations du personnel : aucun module HTTP ne les charge. **Écart résiduel noté, non corrigé ici (changement de code, à décider par Matt)** : le rachat du lien client n’a pas de limiteur par adresse ; la sécurité repose sur l’entropie du secret. Ne prouve pas le comportement derrière le proxy réel.

## Suivi — chaîne migrations → rôle d’exécution → /ready et couverture des droits (12 décembre 2026)
`tests/prepare-db-ready-chain.integration.test.js` (PostgreSQL jetable, `psql` requis) prouve l’enchaînement opérateur : base vide → la sonde `/ready` refuse ; `prepareDedicatedDatabase` (60 migrations verrouillées + rôle d’exécution) → le rôle **sans** droits ne passe toujours pas la sonde ; après `ops/runtime-db-grants.sql` (appliqué par `psql`, comme `scripts/prepare-dedicated-database.js`) la sonde accepte ; le rôle ne peut ni créer ni supprimer de table ; après drainage la sonde refuse. `tests/runtime-grants-coverage-static.test.js` (sans base) exige que chacune des 58 tables des migrations figure dans les droits (liste explicite : une nouvelle table oubliée ferait échouer le rôle d’exécution après `ops:prepare-db`). Seul changement hors tests : le commentaire d’en-tête de `ops/runtime-db-grants.sql` (« currently 001-059 », périmé) ; aucune migration ni instruction SQL modifiée. **Ne prouve pas** la base de production, `check:runtime-db` réel ni `ops:prepare-db` côté opérateur.

## Suivi — garde de dérive des références documentaires (12 décembre 2026)
`tests/docs-references-static.test.js` (sans base, sans réseau) exige que chaque `npm run <script>` cité dans README, AGENTS et `docs/*.md` existe dans `package.json` (12 scripts) et que chaque chemin de fichier cité (`scripts/`, `ops/`, `src/`, `db/`, `tests/`, workflows) existe dans le dépôt (plus de 150 références contrôlées). État constaté : aucune dérive. Une commande fantôme dans un guide d’exploitation ferait échouer un opérateur en direct. Ne vérifie pas que la commande fait ce que la doc affirme.

## Suivi — liste de revue #272–#275 et essai combiné (12 décembre 2026)
`docs/REVUE_BROUILLONS_272_275_2026-12-12.md` décrit #272–#275 et consigne l’essai de fusion combinée local de #255–#275 sur `main` d3a4647 : 680 tests, 679 réussis, 0 échec, 1 ignoré, migrations 001–060 PASS. Documentation seulement ; rien fusionné, rien vérifié en production.

## Suivi — piste d’audit à ajout seul vue du rôle d’exécution (12 décembre 2026)
`tests/audit-append-only-privileges.integration.test.js` (PostgreSQL jetable, `psql`) : après migrations 001–060 et `ops/runtime-db-grants.sql`, le rôle d’exécution ne peut ni `UPDATE`, ni `DELETE`, ni `TRUNCATE` aucune des 9 tables d’événements/d’audit (`*_events`, `invoice_audit_events`) ; il peut les lire (garde non vacueuse). Exception écrite : `facturations_mfa_recovery_events` est réservé à l’opérateur — le rôle d’exécution n’a aucun droit dessus. Complète les déclencheurs d’immuabilité des migrations. **Ne prouve pas** la production, ni les droits du rôle propriétaire, ni le contenu réel de l’audit.

## Suivi — enregistrements financiers immuables vus du rôle d’exécution (12 décembre 2026)
`tests/runtime-immutable-records-privileges.integration.test.js` (PostgreSQL jetable, `psql`) : après migrations 001–060 et `ops/runtime-db-grants.sql`, le rôle d’exécution (1) ne peut **modifier** (UPDATE, même par colonne) que 13 tables d’une liste écrite (sessions, brouillon, fiche client, machines à états, invitations, TOTP…) ; (2) ne peut **supprimer** que `facturations_login_attempt_limits` ; (3) ne peut **vider** (TRUNCATE) aucune table ; (4) ne peut ni modifier ni supprimer les factures émises et leurs documents, approbations, numéros natifs, preuves de paiement, écritures comptables, devis, reçus de livraison, autorisations d’émission, révisions de brouillon et `invoice_drafts` (l’insertion reste possible : garde non vacueuse). Toute nouvelle table modifiable devra être ajoutée à la liste sciemment. **Ne prouve pas** la production ni les droits du rôle propriétaire.

## Suivi — liste de revue #276–#278 et essai combiné (12 décembre 2026)
`docs/REVUE_BROUILLONS_276_278_2026-12-12.md` décrit #276–#278 et consigne l’essai de fusion combinée local de #255–#278 sur `main` d3a4647 : 682 tests, 681 réussis, 0 échec, 1 ignoré, migrations 001–060 PASS. Documentation seulement ; rien fusionné, rien vérifié en production.

## Suivi — périmètre du rôle d’exécution (12 décembre 2026)
`tests/runtime-role-scope.integration.test.js` (PostgreSQL jetable, `psql`) : après migrations 001–060 et `ops/runtime-db-grants.sql`, le rôle d’exécution n’est ni superutilisateur, ni créateur de base/rôle, ni réplication, ni contournement RLS ; il n’appartient à aucun rôle (donc ni `pg_execute_server_program` ni lecture de fichiers serveur) ; il a CONNECT et USAGE sur `public` mais ni CREATE (base ou schéma) ni TEMPORARY ; il ne peut pas `SET ROLE`, créer de table temporaire, de schéma ou de rôle, lancer `COPY … TO PROGRAM`, ni lire `pg_authid` ; aucune séquence n’est modifiable par `setval`, et seule la séquence des événements de récupération MFA (cérémonie d’opérateur) lui est inutilisable (exception écrite). **Ne prouve pas** la production ni le rôle propriétaire.

## Suivi — hygiène du dépôt public (12 décembre 2026)
`tests/repo-hygiene-static.test.js` analyse tous les fichiers suivis par git (hors `package-lock.json`) : clés privées, jetons GitHub/Slack/AWS/Stripe live/webhook, Bearer longs, URL PostgreSQL à mot de passe vers un hôte non local/synthétique, courriels hors domaines synthétiques, fichiers `.env`/clés/sauvegardes suivis. Résultat : aucun secret ni jeton. **Constat résiduel, non corrigé** : `docs/CARTE-WAVE-2026-12-04.md` contient une adresse courriel réelle (exception écrite dans le test, unique et vérifiée comme encore nécessaire). Décision de Matt : expurger ou conserver ; la purge de l’historique git est une décision distincte. Heuristique seulement : ne remplace pas une analyse de secrets dédiée.

## Suivi — liste de revue #280–#281 (12 décembre 2026)
`docs/REVUE_BROUILLONS_280_281_2026-12-12.md` décrit #280 (périmètre du rôle d’exécution) et #281 (hygiène du dépôt public), rappelle le constat de courriel réel à trancher par Matt et précise qu’aucun essai de fusion combinée n’a été refait au-delà de #278.

## Suivi — hygiène du conteneur et des exclusions (12 décembre 2026)
`tests/container-hygiene-static.test.js` : le `Dockerfile` n’embarque que `package.json`, `package-lock.json`, `app.js`, `src`, `db`, `ops`, `scripts` (liste explicite, pas de `COPY . .`), s’exécute sous `USER node`, installe `npm ci --omit=dev`, ne définit aucun `ENV`/`ARG` de type secret ; `.gitignore` et `.dockerignore` excluent `.env*`, clés et certificats. Analyse statique : l’image n’est pas construite ni scannée (hors preuve : build réel, scan de vulnérabilités).

## Suivi — liste de revue #283 et essai combiné (12 décembre 2026)
`docs/REVUE_BROUILLONS_283_2026-12-12.md` décrit #283 et consigne l’essai de fusion combinée local de #255–#283 sur `main` d3a4647 : 691 tests, 690 réussis, 0 échec, 1 ignoré, migrations 001–060 PASS ; conflits de texte seulement. Aucune PR fusionnée.

## Suivi — état de finalisation mis à jour (12 décembre 2026)
`docs/FINALISATION_ETAT_2026-12-12.md` couvre désormais la pile #270–#284 : preuves PostgreSQL jetables (chaîne `/ready`, audit à ajout seul, immutabilité, périmètre du rôle), gardes statiques, essai combiné 691 tests. Audit : aucun des 28 items n’est « terminé » ; les items 9–13, 16–18, 21–26 et 28 restent bloqués par l’opérateur, Matt, un professionnel externe ou une autorisation séparée.

## Suivi — course sur les tâches de brouillons récurrents (12 décembre 2026)
Un échec CI intermittent (`tests/recurring-invoice-store.test.js`, erreur 23505 sur `facturations_recurring_draft__business_id_template_id_sched_key`) était une vraie course : `src/recurring-invoice-store.js` n’absorbait que le conflit sur `(business_id, idempotency_key)`, pas celui sur `(business_id, template_id, scheduled_for)`. Correctif minimal : `ON CONFLICT DO NOTHING` ; aucune migration. Un test déterministe (ligne de tâche préexistante sous une autre clé) échoue avant le correctif avec l’erreur exacte de la CI et passe après. **Change `src/`** : revue de Matt requise comme les autres PR.

## Suivi — état de finalisation à jour jusqu’à #286 (12 décembre 2026)
`docs/FINALISATION_ETAT_2026-12-12.md` ajoute #286, signale la branche `claude/stripe-checkout-link-20261210` (Stripe Checkout simulé, sans PR, non examinée ici) et rappelle que `WAVE_BUSINESS_ID` reste manquant : aucune valeur n’est inventée, c’est un geste de Matt.

## Suivi — accès à l’environnement (12 décembre 2026)
`tests/env-access-static.test.js` : `app.js` et `src/` ne lisent `process.env` qu’aux 7 endroits connus (`config.js` ×3, `postgres-runtime-security.js`, `receipt-ocr.js`, `app.js` ×2) ; aucun `JSON.stringify`/`console.*`/spread/`Object.keys` de `process.env`, et le processus enfant de l’OCR ne reçoit que `PATH`. Un nouvel accès exige de mettre à jour la liste écrite (revue). Statique seulement ; `WAVE_BUSINESS_ID` n’est lu nulle part comme exigence de démarrage et aucune valeur n’est inventée.

## Suivi — liste de revue #285–#289 et essai combiné (12 décembre 2026)
`docs/REVUE_BROUILLONS_285_289_2026-12-12.md` : essai de fusion combinée #255–#289 sur `main` d3a4647 : 696 tests, 695 réussis, 0 échec, 1 ignoré, migrations 001–060 PASS. L’essai a révélé que la garde `process.env` (#288) échouait avec #255 (le module d’identifiant de build de #255) ; corrigé dans cette PR (accès optionnel explicite).

## Suivi — `main` a bougé : #290 fusionnée (12 décembre 2026)
Le propriétaire a fusionné #290 (portail client) : `main` d800d3b6. Essai combiné de la pile refait sur ce `main` : 701 tests, 700 réussis, 0 échec, 1 ignoré ; aucun conflit de code. `FINALISATION_ETAT` et la liste de revue #285–#289 sont à jour. Rien rebasé ni réécrit.
