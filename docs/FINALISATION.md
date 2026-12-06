# Facturations — Liste de finalisation

## ÉTAT FACTUEL VÉRIFIÉ — 6 décembre 2026 (GPT-6 / Facturations uniquement)

- `main` protégée : **`b571a1a08a94c809778d73355556daff81fbb364`**. [PR #181](https://github.com/takatakca/Facturations/pull/181) catalogue de produits/services, migration 047, **fusionnée** au SHA `950baeb458308c4addd02f190439ba181e59a3b3`; 10/10 contrôles du commit de fusion réussis. [PR #183](https://github.com/takatakca/Facturations/pull/183) durcit `/ready` contre l'absence des tables/permissions, **fusionnée** au SHA `b571a1a08a94c809778d73355556daff81fbb364`; 10/10 contrôles sur le HEAD de la PR réussis, contrôles du commit de fusion à relever séparément.
- Le dépôt contient **47 migrations verrouillées** (001–047). L'état **réel** du ledger PostgreSQL Coolify est inconnu, `ops:prepare-db` n'a PAS été exécuté dans cette reprise, aucune sauvegarde/restore Coolify attestée. `/ready` exige maintenant `invoice_customers`, `facturations_catalog_products`, `facturations_catalog_product_events` sous le rôle runtime; un 503 avant 047 et attribution des privilèges est volontaire.
- **Blocage LIVE :** accès opérateur Coolify non disponible; HTTPS `facturations.bolon.ca/health` et `/ready` non vérifiable (échec DNS depuis l'environnement de l'agent), aucun SHA déployé, MFA OWNER ou Stripe LIVE prouvé. Un code compilé et une CI verte ne valent pas un déploiement.
- [Issue #182 — collision de migrations](https://github.com/takatakca/Facturations/issues/182) : le lot 1 Codex dans Drive demandait également 047; ne pas remplacer la migration 047 fusionnée. Lots d'émission native/SMTP non fusionnés, nécessitent rebase/revue des dépendances.
- [Issue #184 — preuves opérateur de production](https://github.com/takatakca/Facturations/issues/184) : variables privées, PostgreSQL dédié 47/47, contrôle runtime, TLS, login/MFA, Stripe et parcours, avec preuves sans secrets.
- **Directive de Matt : LIVE uniquement, aucun achat ni envoi externe sans son oui explicite PAR ITEM.** Aucune facture réelle émise, courriel SMTP envoyé, débit/refund Stripe, achat, relance, ou migration de production effectué dans cette session. Ne pas toucher TAKATAK-V1.
- La [note Google Drive de relève](https://docs.google.com/document/d/1zp7-QT51to9iJx4zK0TeJh-lO3rVI7uWspXQZdvyUX8/edit) est mise à jour et vérifiée. Les sections précédentes conservées ci-dessous décrivent leur état à la date indiquée, et non l'état du 6 décembre.


## Correction autorisée au 2026-12-05 — démarrage sans Wave (priorité P0)

- [#178](https://github.com/takatakca/Facturations/pull/178) est **fusionnée** sur `main` `608b9c0ddf8ae48405c7021601d0555aed6bc077`; `FACTURATIONS_BUSINESS_ID` est le nouvel identifiant indépendant. **WAVE_BUSINESS_ID n'est plus requis** au démarrage. La section de diagnostic du 2 décembre et ses items 10/22 sont historiques; ne plus demander de compte Wave.
- Un `git push` ne configure pas le conteneur Coolify. Variables de production, base dédiée, état actuel des 46 migrations et HTTPS restent **NON VÉRIFIÉS** depuis cette session. État `0/46` mentionné le 2 décembre, **ne pas le présenter comme constat du 5 décembre**.
- Les clients et les brouillons avec taux saisis manuellement existent dans le code; le catalogue de produits/services et de taux fiscaux réutilisables, l'émission/numérotation autonome et le paiement Stripe Checkout live **ne sont pas encore complets**. Les webhooks Stripe enregistrent des preuves validées, sans créer eux-mêmes une transaction.
- Nouveau contrôle externe sécurisé : `npm run ops:verify-production` et workflow `Public production HTTPS evidence` (TLS fiable + réponses JSON 200 de `/health` et `/ready`). **Aucune preuve 200 obtenue** avant ce contrôle.
- La marche à suivre opérateur détaillée est [PRODUCTION_STARTUP_NO_WAVE.md](PRODUCTION_STARTUP_NO_WAVE.md). Le propriétaire souhaitant un lancement direct n'autorise pas la suppression des vérifications de sécurité de la facturation et des paiements.


État constaté le **2026-12-02** (`main` = `d74fb98`, aucune PR ouverte avant cette branche). Une ligne par item.
Statuts : **FAIT** (vérifié dans le dépôt ou la CI), **BLOQUÉ** (attend un autre item), **PROPRIÉTAIRE** (geste réservé au propriétaire : code, secret, argent, signature, décision).
Ce fichier ne contient ni secret, ni valeur de variable, ni donnée client. Il ne vaut pas preuve de déploiement.

## ARCHIVE — diagnostic 2026-12-02 (remplacé par la PR #178)

1. `facturations.bolon.ca` résout vers le serveur Coolify (Contabo) : DNS correct.
2. Le proxy Coolify répond `503 Site not available` en HTTP et présente un certificat auto-signé en HTTPS : **aucun conteneur sain ne tourne**.
3. Avec `NODE_ENV=production`, `src/config.js` refuse de démarrer sans `WAVE_BUSINESS_ID` (et sans les autres variables obligatoires). Le conteneur s'arrête, Coolify le relance en boucle.
4. Sans conteneur en marche, le Terminal Coolify ne s'ouvre pas, donc `npm run ops:prepare-db` n'a jamais tourné : **migrations 0/46**.
5. Depuis cette branche, le journal de démarrage nomme toutes les variables manquantes d'un coup (`(missing: …)`, noms seulement, jamais de valeurs).

## Liste

| # | Item | Statut | Détail / prochaine action |
| --- | --- | --- | --- |
| 1 | Code applicatif (brouillons, revue, autorisation d'émission, portail client, MFA, preuves paiement/courriel) sur `main` | FAIT | `main` `d74fb98`; `npm run check` et `npm test` verts localement |
| 2 | CI GitHub Actions (Node 20/22, PostgreSQL 16, Chromium FR/EN, privilèges DB, restauration CI) | FAIT | Vérifier à nouveau sur le SHA de fusion de cette branche |
| 3 | Migrations `db/001`–`db/046` verrouillées (`migration-integrity-lock.json`, `lockedThrough: 46`) | FAIT | `npm run check:migrations` |
| 4 | Arrêt propre borné (HTTP + PostgreSQL, échec `markDraining()` non bloquant) — correctif de la PR #171 fermée sans fusion | FAIT | Ré-intégré sur cette branche avec ses 9 tests |
| 5 | Diagnostic de démarrage : nom de chaque variable manquante | FAIT | `loadConfigWithDiagnosis()` dans `src/config.js`, testé |
| 6 | Guide Coolify : boucle de redémarrage, 001–046 | FAIT | `docs/coolify-staging-deployment.md` |
| 7 | DNS `facturations.bolon.ca` → serveur Coolify | FAIT | Constaté en direct le 2026-12-02 |
| 8 | Application et base PostgreSQL créées dans Coolify | FAIT | Selon la coordination; l'application ne tourne pas (item 9) |
| 9 | Conteneur démarré dans Coolify (Terminal accessible) | PROPRIÉTAIRE | Ne dépend plus de Wave (PR #178). Reste `FACTURATIONS_BUSINESS_ID` (item 10), puis *Redeploy* |
| 10 | `FACTURATIONS_BUSINESS_ID` dans Coolify | PROPRIÉTAIRE | **Seul geste propriétaire restant côté code** : clé de locataire **permanente** propre à l'app (texte court stable, ex. `groupe-takatak`), écrite dans chaque ligne. Aucune variable Wave. Même valeur chez TAKATAK. Voir `docs/PRODUCTION-CHECKLIST.md` |
| 11 | Autres variables obligatoires : `FACTURATIONS_DATABASE_URL` (rôle runtime), `FACTURATIONS_PUBLIC_ORIGIN=https://facturations.bolon.ca`, `FACTURATIONS_TOTP_ENCRYPTION_KEY` (64 hex), `FACTURATIONS_TRUST_PROXY=1`, `NODE_ENV=production` | PROPRIÉTAIRE | À vérifier dans Coolify; le journal du prochain démarrage les nomme si elles manquent |
| 12 | Variables de préparation BD : `FACTURATIONS_MIGRATION_DATABASE_URL`, `FACTURATIONS_RUNTIME_DB_ROLE`, `FACTURATIONS_RUNTIME_DB_PASSWORD` | PROPRIÉTAIRE | Secrets; jamais dans le dépôt |
| 13 | Certificat HTTPS Let's Encrypt | BLOQUÉ | Le contrôle de santé exige `/ready`, qui ne passe qu'après les migrations (item 14) et un redémarrage; Coolify émet alors le certificat |
| 14 | Migrations 0/46 → 46/46 : `npm run ops:prepare-db -- --confirm=APPLY_FACTURATIONS_MIGRATIONS` dans le Terminal Coolify | PROPRIÉTAIRE | Migration de production : approbation du propriétaire exigée (`AGENTS.md`). Après item 9 |
| 15 | Contrôle du rôle runtime : `npm run check:runtime-db` | BLOQUÉ | Après item 14 |
| 16 | Premier propriétaire + MFA : `npm run ops:bootstrap-owner` | PROPRIÉTAIRE | Le propriétaire présent, code TOTP sur son téléphone |
| 17 | Sauvegarde chiffrée + restauration démontrée en staging | PROPRIÉTAIRE | Choisir la destination de sauvegarde; restauration CI déjà verte |
| 18 | Exercice de récupération MFA | BLOQUÉ | Après item 16; `docs/mfa-recovery-ceremony.md` |
| 19 | Journaux sans données personnelles en staging, port Node non exposé | BLOQUÉ | Vérifier après item 9 |
| 20 | Revue accessibilité / mobile en staging | BLOQUÉ | Après item 9 |
| 21 | Validation légale de l'émetteur, revue fiscale TPS/TVQ et comptable, politique de confidentialité/rétention | PROPRIÉTAIRE | Professionnel externe; aucune facture réelle avant |
| 22 | Émission interne sans Wave | BLOQUÉ / DÉVELOPPEMENT | Construire et homologuer l'émission autonome et sa numérotation; **aucun compte ni API Wave requis** |
| 23 | Fournisseur courriel (envoi, rebonds, signature webhook) | PROPRIÉTAIRE | Aucun courriel client avant autorisation |
| 24 | Processeur de paiement (Stripe optionnel : `FACTURATIONS_STRIPE_WEBHOOK_SECRET`) | PROPRIÉTAIRE | Optionnel; mode test interdit en production |
| 25 | Intégration TAKATAK (`FACTURATIONS_INTEGRATION_*`) | PROPRIÉTAIRE | Rester désactivée tant que 10–16 ne sont pas faits; le secret HMAC est partagé avec TAKATAK |
| 26 | Revue humaine indépendante + approbation d'hébergement (GO/NO-GO) | PROPRIÉTAIRE | `npm run go-no-go:staging` avec preuves réelles; `docs/staging-go-no-go.md` |
| 27 | Lecteur JSON borné : une coupure client en plein envoi ne bloque plus la requête; `Content-Length` invalide refusé; 413 ferme la connexion (correctif de la PR #165, fermée sans fusion) | FAIT | Ré-intégré le 2026-12-03 (`src/http-json-body.js`, 6 tests); blocage reproduit sur l'ancien code |
| 28 | Flux IA / voix (ambiguïté, injection, envoi accidentel) | BLOQUÉ | Après staging; intégration ChatGPT à autoriser séparément |

## Ordre d'exécution une fois les secrets posés

1. Coolify → variables modernes (items 10–12, **sans WAVE_BUSINESS_ID**) → *Redeploy*. Voir `PRODUCTION_STARTUP_NO_WAVE.md`.
2. Journal : `GROUPE TAKATAK Facturations service listening on port …`; sinon lire `(missing: …)`.
3. Terminal : `npm run ops:prepare-db -- --confirm=APPLY_FACTURATIONS_MIGRATIONS`, puis `npm run check:runtime-db`.
4. *Restart* dans Coolify, puis `https://facturations.bolon.ca/health` et `/ready` → 200, certificat valide.
5. `npm run ops:bootstrap-owner` avec le propriétaire.
