# Audit de `main` et liste de finalisation — 6 décembre 2026

Signé : claude (session 01Hdrs2X), tête auditée `6c60095` (PR #186). Facturations uniquement. Ne touche pas TAKATAK-V1.
Ni secret, ni donnée client : toutes les valeurs ci-dessous sont synthétiques (`example.test`). Ce fichier ne prouve **aucun déploiement**.

Skill `github_taktak` : seul l'index est dans le dépôt (`docs/taktak-skills/README.md`). Règles appliquées : push brut (jamais base64), relecture après push.

## 1. Constat vérifié (reproductible)

| Contrôle | Résultat | Commande |
| --- | --- | --- |
| Syntaxe | PASS | `npm run check` |
| Verrou de migrations | **PASS — 001–047 (47 migrations)**, preuve SHA-256 `4558c4c2…7829` | `npm run check:migrations` |
| Docs projet | PASS | `npm run check:project-docs` |
| Suite complète avec PostgreSQL 16 isolé | **382/382** | `npm test` (`FACTURATIONS_TEST_DATABASE_URL`, base `facturations_test`) |
| Préparation BD dédiée (base jetable) | **PASS — migrations 47/47 appliquées**, rôle runtime créé, privilèges minimaux | `npm run ops:prepare-db -- --confirm=APPLY_FACTURATIONS_MIGRATIONS` |
| Contrôle du rôle runtime | PASS | `npm run check:runtime-db` |
| Démarrage production sans variable Wave | `listening`; `/health` 200; `/ready` 200; 421 hors proxy; healthcheck conteneur exit 0 | répétition locale |

**Nombre de migrations.** Le dépôt en verrouille **47** depuis la PR #181 (047 = catalogue). Le chiffre « 46/46 » vaut pour la préparation avant #181 ; toute nouvelle préparation de la base Coolify affichera **47/47**. L'état réel du ledger Coolify reste **inconnu** (non vérifiable d'ici).

**Variable manquante côté Coolify : `FACTURATIONS_BUSINESS_ID`** (jamais `WAVE_BUSINESS_ID`). Geste de Matt, puis *Redeploy*.

### Parcours rejoués sous le rôle runtime (données synthétiques, 47 migrations)
Bootstrap propriétaire + TOTP, refus d'un second bootstrap, connexion (mauvais code 401), brouillon avec révisions (409 sur révision périmée), aperçu, soumission, revue (**TPS 5,000 % = 50,00 $ ; TVQ 9,975 % = 99,75 $** sur 1 000,00 $), approbation, impression, demande d'autorisation d'émission, fiche contact, déconnexion (dashboard 401), et **catalogue** : création produit TPS+TVQ (303), page d'édition (200), révision périmée (409), SKU en double (409).

### Limites constatées (non défauts)
- `/api/customers` et `/api/dashboard/summary` répondent 503 avec un cookie de session : ces API exigent le jeton porteur d'intégration (non configuré dans la répétition).
- Portail client : 401 sans publication explicite (comportement voulu).
- Exercice sauvegarde/restauration : exige Docker (vert en CI, non rejouable ici).
- Taux légaux uniquement : garde `TAX_RATE_MISMATCH` refuse un impôt nommé TPS/GST/TVQ/QST dont le taux n'est pas 5 % / 9,975 %.

## 2. Liste de finalisation

### A. Réservé au propriétaire (Matt) — rien n'est fait à sa place
| # | Geste | Pourquoi |
| --- | --- | --- |
| P1 | `FACTURATIONS_BUSINESS_ID` dans Coolify (valeur stable, ex. `groupe-takatak`), puis *Redeploy* | **Posée et vérifiée selon Matt (rapporté, 2026-12-06)** ; non confirmée par une preuve externe — voir section 5 |
| P2 | Autres variables privées : `FACTURATIONS_DATABASE_URL` (rôle runtime), `FACTURATIONS_PUBLIC_ORIGIN`, `FACTURATIONS_TOTP_ENCRYPTION_KEY`, `FACTURATIONS_TRUST_PROXY=1`, `NODE_ENV=production`, variables de préparation BD | Secrets |
| P3 | Approuver `ops:prepare-db` sur la base Coolify (attendu **47/47**), puis `check:runtime-db`, *Restart* ; le certificat valide suit | Migration de production |
| P4 | `ops:bootstrap-owner` en sa présence (TOTP) | MFA propriétaire |
| P5 | Sauvegarde chiffrée + restauration démontrée ; revue fiscale/légale ; fournisseur courriel ; Stripe LIVE ; GO/NO-GO | Argent, signature, décision |
| P6 | Un « oui » explicite **par item** avant tout achat, paiement, remboursement, émission client, courriel ou relance | Directive du 6 décembre |

### B. Indépendant du propriétaire
| # | Item | Statut |
| --- | --- | --- |
| N1 | Audit de `main`, tests, migrations, répétition production sous rôle runtime (catalogue inclus) | **FAIT** (ce document) |
| N2 | Verrous de lignes refusés au rôle runtime (503 approbation/impression) — PR #180 + test statique | FAIT, fusionnée |
| N3 | Garde taux légaux Québec | FAIT, fusionnée |
| N4 | Sonde HTTPS publique : tests de régression sur PR, sonde réelle planifiée/manuelle | FAIT, fusionnée (#179) |
| N5 | Collision de migrations 047 avec lots Drive d'émission native/SMTP ([issue #182](https://github.com/takatakca/Facturations/issues/182)) | OUVERT : rebase et réconciliation avant tout `ops:prepare-db` ; ne pas renuméroter 047 |
| N6 | Émission interne autonome et numérotation | NON FAIT (développement) |
| N7 | Fournisseur courriel, rebonds, paiement Stripe LIVE, PDF autorisé par locataire | NON FAIT / bloqué par P5 |
| N8 | Revue accessibilité/mobile en staging, journaux sans PII, port Node non exposé | BLOQUÉ après P3 |
| N9 | Flux IA/voix (ambiguïté, injection, envoi accidentel) | BLOQUÉ après staging |

## 3. Implémenté / testé / non testé / bloqué
- **Implémenté et testé** : draft → revue → approbation → autorisation d'émission, catalogue produits, contacts clients, MFA, rôle runtime minimal, `/ready` fermé, taxes légales.
- **Non testé** : production réelle (HTTPS, ledger Coolify, SHA déployé), courriel, Stripe LIVE, portail client publié, restauration en Docker local.
- **Bloqué** : tout ce qui dépend de P1–P6.

## 4. Réconciliation #179 / #180 vs tête `6c60095` (vérifiée sur l'API GitHub le 2026-12-06)

Les deux numéros viennent du même dépôt, `takatakca/Facturations`, base `main`. Rien n'est contradictoire : une tête inchangée à `6c60095` n'infirme pas des fusions antérieures.

| PR | Branche source | SHA de tête de la branche | Fusionnée (UTC) | Commit de fusion |
| --- | --- | --- | --- | --- |
| [#180](https://github.com/takatakca/Facturations/pull/180) | `claude/adoring-sagan-ki1p4h` | `693289e3` | 2026-12-05 13:35:59 | `e30a8481cc6bcaafa800553c5805e570cb0ac9f1` |
| [#179](https://github.com/takatakca/Facturations/pull/179) | `ops/production-https-proof-20261205` | `ff2d2a66` | 2026-12-05 16:24:33 | `e3e783d3aa832a8ca701867eb3f330ed920ef2c8` |

Preuve : `git merge-base --is-ancestor e30a848 origin/main` réussit ; l'historique premier-parent de `main` est `6c60095` (#186) ← `bdaa5f8` (#185) ← `b571a1a` (#183) ← `950baeb` (#181) ← `e3e783d` (#179) ← `e30a848` (#180) ← `608b9c0` (#178). `e30a8481` était la tête de `main` au moment de la fusion de #180 ; elle a ensuite été dépassée par #179, #181, #183, #185, #186. Une PR fusionnée n'apparaît plus parmi les PR ouvertes ; seules #188 et #189 le sont.

## 5. Vérification en direct (skill `verification_deploiement`: pas de « vérifié » sur lecture partielle)

- Depuis le conteneur de l'agent, `facturations.bolon.ca` n'est pas joignable (proxy 403 / `ENOTFOUND`) : aucune lecture directe possible.
- Preuve externe indépendante : workflow `Public production HTTPS evidence` (TLS strict, sans contournement).
  - Exécution planifiée `47697610173` du 2026-12-06 20:26 UTC sur `6c60095a` : échec `DEPTH_ZERO_SELF_SIGNED_CERT`.
  - Exécution manuelle `47699783027` du 2026-12-06 20:47 UTC sur `main` : même échec `DEPTH_ZERO_SELF_SIGNED_CERT`.
  - Les tests de régression de la sonde (`probe-regression-tests`) réussissent ; seule la sonde réelle échoue.
- **Lecture** : à 20:47 UTC le public présente encore le certificat auto-signé du proxy, donc aucun `200` sur `/health` et `/ready` n'est prouvé. La variable posée est **nécessaire mais pas suffisante** : le certificat n'est émis qu'après un conteneur sain (`/ready` 200), qui exige les migrations (47/47 attendues) puis un redémarrage. La cause exacte n'est pas observable de l'extérieur ; ne pas l'affirmer.
- **Révision servie vs `main`** : non vérifiable (aucune réponse applicative reçue). `main` = `6c60095a`.
- **Prochaine preuve** : relancer la sonde (`workflow_dispatch`) après P3 ; elle doit passer au vert (TLS valide + `/health` + `/ready` 200) avant d'écrire « LIVE ».

## 6. Mise à jour du 2026-12-07 (tête `main` 2027c92, vérifiée sur l'API GitHub)

- `main` verrouille **001–051** (`npm run check:migrations` : PASS). N5 est résolu côté code : 048/049 reconstruites, 050 (renommage `NATIVE`→`FACTURATIONS`) et 051 (gardes `SECURITY DEFINER`, option C) fusionnées via #190–#192 et #197. L'attente de `ops:prepare-db` est donc **51/51** (et non 47/47).
- N2/G1 : le code de l'émission sous le rôle runtime est livré ; **non prouvé en production** (051 doit être appliquée, puis un essai réel autorisé).
- Sonde publique en lecture seule, run 47727374970 (2026-12-07 01:11 UTC, commit 2027c92) : `/health` 200 et `/ready` 200, TLS de confiance jusqu'au 2027-03-06. **Prouvé** : HTTPS public valide, service répondant, PostgreSQL joignable par le rôle runtime avec les tables lues par `/ready`.
- **Toujours non prouvé** : révision réellement déployée (`releaseShaVerified=false`), nombre de migrations appliquées dans la base (48, 49 ou 51 ?), login OWNER avec MFA, Stripe, émission réelle, envoi SMTP.
- `WAVE_BUSINESS_ID` n'est plus une exigence (`src/config.js` : repli hérité seulement) ; les trois documents qui la demandaient encore (README, DEPLOYMENT, PROJECT_STATUS) sont corrigés dans la même PR.
