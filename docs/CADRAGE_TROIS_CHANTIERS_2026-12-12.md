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

## Suivi — option (a) implémentée : identifiant de build dans /health (12 décembre 2026)
`src/build-info.js` lit `FACTURATIONS_BUILD_ID` puis `SOURCE_COMMIT` et n’accepte qu’un SHA Git hexadécimal minuscule de 7 à 40 caractères; sinon `/health` répond `build: "unknown"`. Aucune autre donnée n’est ajoutée. `scripts/verify-public-production.js` rapporte `servedBuild` et ne met `releaseShaVerified` à vrai que si l’opérateur fournit `FACTURATIONS_EXPECTED_SHA` et qu’il correspond. **Rien n’est déployé** : tant que l’opérateur n’a pas déployé cette version et posé l’identifiant (ou que la plateforme injecte `SOURCE_COMMIT`), la production continue de répondre sans `build` (« inconnu ») et le SHA servi reste non prouvé.
## Suivi — garde de dérive des variables d’environnement (12 décembre 2026)
`tests/env-documentation-drift.test.js` (sans base) vérifie que chaque variable `FACTURATIONS_*` référencée par `app.js`, `src/` ou `scripts/` est documentée (`.env.example`, README ou `docs/`), que chaque variable de `.env.example` est encore utilisée, et qu’aucune valeur de `.env.example` ne ressemble à un secret. Il a révélé une variable opérateur non documentée, `FACTURATIONS_RUNTIME_DATABASE_URL` (contrôle `check:runtime-db`), maintenant décrite dans `docs/PRODUCTION_STARTUP_NO_WAVE.md`. Aucun changement d’exécution. Note : `FACTURATIONS_RELEASE_SHA` (évaluateur staging) et `FACTURATIONS_EXPECTED_SHA` (sonde publique, PR #255 en brouillon) sont deux entrées distinctes.
## Suivi — garde statique des journaux (12 décembre 2026)
`tests/logging-allowlist-static.test.js` (sans base) : `app.js` et `src/` n’écrivent sur la console qu’à deux endroits revus (ligne de démarrage avec le port; journal par défaut de la télémétrie opérationnelle, ligne structurée sans donnée client). Toute nouvelle écriture `console.*` ou `process.stdout/stderr.write` fait échouer le test et doit être revue; les écritures revues ne peuvent mentionner aucun nom porteur de secret. Heuristique : ne voit pas un journal injecté ni une bibliothèque tierce. Complète la rédaction déjà testée de la télémétrie. Aucun changement d’exécution. Audit de dépendances : `npm audit --omit=dev` = 0 vulnérabilité à cette date (déjà exécuté en CI).
## Suivi — garde statique des politiques CSP (12 décembre 2026)
`tests/browser-csp-static.test.js` (sans base) vérifie que chaque `Content-Security-Policy` déclarée dans `src/browser-*.js` (plus de vingt) est « refus par défaut » : `default-src`, `base-uri` et `frame-ancestors` à `'none'`, aucun `unsafe-eval`, `unsafe-inline` limité à `style-src`, `script-src` limité à `'self'`, aucune source distante ou `data:`, `form-action` à `'self'` ou `'none'`; et que tout module qui sert du HTML envoie une CSP et `no-store` (propres ou partagés). Heuristique textuelle; les smoke Chrome de la CI restent la preuve de comportement. Aucun changement d’exécution.
## Suivi — garde statique argent et taxes (12 décembre 2026)
`tests/money-tax-static.test.js` (sans base) : aucun `parseFloat` dans `app.js`/`src/`; `toFixed` limité à trois fichiers d’affichage revus (valeurs déjà en cents entiers); tout littéral `rateMilliPercent` vaut 5000 (TPS) ou 9975 (TVQ); chaque code de taxe est lié à son taux légal; aucun code TVH/PST. Il a servi à recenser, sans modifier le code, un `toFixed` d’affichage dans `browser-quotes.js` désormais déclaré. Heuristique textuelle; l’arithmétique est prouvée par les tests unitaires. Aucun changement d’exécution, aucune décision fiscale (validation par un comptable toujours requise).
## Suivi — garde statique des workflows GitHub (12 décembre 2026)
`tests/workflows-static.test.js` (sans base, sans réseau) vérifie pour chaque `.github/workflows/*.yml` : aucun `pull_request_target`; bloc `permissions` de premier niveau limité à `contents: read`; chaque `uses:` épinglé par SHA de 40 caractères; `timeout-minutes` sur chaque job; aucune référence à `secrets.*`; `persist-credentials: false` sur chaque checkout; et la sonde réelle `ops:verify-production` jamais déclenchée par `push` ni exécutée dans un job de `pull_request`. Heuristique textuelle sans analyseur YAML, avec tests de non-vacuité; elle ne remplace pas la relecture des changements de workflow. Aucun changement d’exécution, rien de déployé.
## Suivi — garde de la surface des dépendances (12 décembre 2026)
`tests/dependency-surface-static.test.js` (sans base, sans réseau) vérifie : seules les dépendances examinées (`nodemailer`, `pg`; dev `smtp-server`), aucun spécificateur git/fichier/URL, aucun script de cycle de vie (`install`, `postinstall`, `prepare`…); `package-lock.json` identique à `package.json`, chaque entrée résolue en https depuis `registry.npmjs.org` avec empreinte d’intégrité et sans script d’installation; `app.js` et `src/` ne chargent que `node:*`, des fichiers relatifs ou les dépendances déclarées; `scripts/` en plus `playwright` chargé paresseusement par deux scripts de fumée; `child_process` seulement dans `src/receipt-ocr.js`. Ajouter une dépendance devient un changement délibéré de la liste blanche. Heuristique textuelle; ne remplace pas `npm audit`. Aucun changement d’exécution.
## Suivi — garde statique des migrations SQL (12 décembre 2026)
`tests/migrations-sql-static.test.js` (lecture seule de `db/*.sql`, sans base) vérifie que chaque table créée porte `business_id` (analyse à parenthèses équilibrées : les définitions sur une ligne, comme la migration 057, sont lues en entier), qu’aucune migration ne contient `DROP TABLE/COLUMN`, `TRUNCATE`, `DELETE FROM`, clé étrangère `ON DELETE CASCADE/SET NULL`, désactivation de trigger ou de RLS, type flottant ou `money`, ni `GRANT` (réservés à `ops/runtime-db-grants.sql`), et que toute fonction `SECURITY DEFINER` fixe son `search_path`. État actuel : aucune exception nécessaire. Heuristique textuelle; ne remplace pas les tests d’intégration sur PostgreSQL. Aucune migration modifiée ni renumérotée.
## Suivi — garde « SQL paramétré » (12 décembre 2026)
`tests/sql-parameterization-static.test.js` (sans base) vérifie que le SQL de `app.js` et `src/` n’est jamais construit à partir de données : aucune interpolation `${}` dans un gabarit SQL, aucune concaténation d’un littéral SQL avec une variable (les valeurs passent par `$n`). Trois exceptions revues et vérifiées comme constantes : `dedicated-db-migrator.js` (nom de table du registre et verbe, constantes du module; mots de passe par `format(%L)`), `reports-store.js` (constante numérique `LIMIT`, avec arithmétique sur littéraux seulement) et `client-portal-read-store.js` (préfixe `baseSelect` construit uniquement de littéraux). Heuristique textuelle; ne détecte pas toute construction indirecte. Aucun changement d’exécution.
