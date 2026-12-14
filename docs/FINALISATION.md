# Facturations — Liste de finalisation

## DERNIÈRE PREUVE — 14 décembre 2026, 17:47 HNE

- **PASS HTTP/TLS/readiness et SHA exact** — run [49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800), tentative 24, job 152091062771, checkedAt=2026-12-14T22:47:29.832Z: /health et /ready HTTP 200, ok:true, TLS trusted; certificat jusqu'au 2027-03-06; SHA exact servi sur les deux routes f5d6f0302686dcbcd67dbb57a150359bf9735703; releaseShaVerified=true, live=true.
- **Coolify** — la console répond publiquement selon l'issue #184 commentaire 7713745790 : GET /api/health=200 « OK », / → 302 /login; message exact « Sign in to manage your applications and infrastructure. ». L'accès privé reste bloqué sans session authentifiée; navigateur de la présente session indisponible.
- **Google Drive** — DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false; lecture et écriture Drive non disponibles dans cette session. L'issue #184 indique un précédent point intermédiaire rédigé et relu sur Drive, mais aucune relecture du master Drive ne peut être confirmée ici.
- **Gates incomplets** — ledger PostgreSQL dédié 001–060 / 60/60, runtime grants, backup/restore production, OWNER/MFA + isolation, émission native + PDF sous rôle runtime restent non prouvés.
- **Verdict** — endpoint public + build exact vérifiés; projet NON certifié à 100 % LIVE. Aucun merge, deploy, migration, SQL prod, DNS/secrets, restart, email, invoice, paiement/refund, achat, reset ou logout dans cette passe.

## DERNIÈRE PREUVE LIVE — 14 décembre 2026, 12:31 HNE

- **HTTP/TLS/readiness : PASS ponctuel** — run planifié main [49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800), job 151863799857, à 17:31:33Z; /health et /ready HTTP 200, ok:true, TLS approuvé jusqu'au 2027-03-06T20:06:13Z, SHA servi f5d6f0302686dcbcd67dbb57a150359bf9735703, correspondance exacte (releaseShaVerified:true).
- **Limite** — cela ne prouve pas les migrations réelles, les privilèges de la base, le backup/restore, le login OWNER/MFA ni l'émission native/PDF. Le runbook exige les preuves 1–7; l'étape HTTP seule ne suffit pas.
- **Verdict** — endpoints publics et build servi confirmés à l'heure de cette sonde; projet non certifié à 100 % LIVE. Coolify/DB de production non accessibles dans cette session. Drive non synchronisable (DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false).
- **Sécurité** — aucune opération de migration, redémarrage, déploiement, écriture DB, paiement, remboursement, émission client, courriel, achat ou reset n'a été exécutée.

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
