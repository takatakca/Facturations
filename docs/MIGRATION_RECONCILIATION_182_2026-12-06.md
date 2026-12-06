# Réconciliation de la migration 047 et des lots Drive (issue #182)

Signé : claude (session 01Hdrs2X), 2026-12-06. Aucune migration appliquée nulle part, aucun envoi, aucun paiement.

## Ce qui est réellement disponible
| Source | Contenu | Accessible |
| --- | --- | --- |
| `main` `6c60095` | migrations 001–047, `047_product_catalog.sql` (catalogue) verrouillée, correctif des verrous de lignes (#180) | oui |
| Drive `FACTURATIONS-lot-3-smtp.patch` | 21 fichiers : `db/049_authorized_smtp.sql`, magasins/formulaires SMTP, tests, **ajout de dépendance dans `package.json`/`package-lock.json`** | oui |
| Drive lot 1 (`FACTURATIONS-lot-1.patch`, « verrous de facturation », migration 047) | — | **introuvable dans Drive** (recherche par titre et plein texte) |
| Drive lot 2 (`FACTURATIONS-lot-2-emission-native.patch`, migration 048, `tests/native-invoice.integration.test.js`) | — | **introuvable dans Drive** |

`git apply --check` du lot 3 sur `main` échoue (README, WORKLOG, workflow, verrou d'intégrité) : il suppose les lots 1 et 2 déjà appliqués et un verrou 001–048 produit par eux.

## Décisions de numérotation
1. **047 reste le catalogue** (fusionné, immuable). Aucun second `047_*.sql`. Ne pas renuméroter.
2. **Lot 1 : retiré comme redondant.** Son défaut était `42501` (verrou de ligne refusé au rôle runtime) « corrigé par 047 ». Le même défaut est déjà corrigé à la source dans `main` par #180 : les `FOR SHARE` inertes sur tables append-only sont supprimés, et `tests/runtime-row-lock-privileges.test.js` interdit leur retour. Ne **pas** réintroduire de migration qui accorde `UPDATE` au rôle runtime sur des tables append-only pour contourner ce verrou : cela affaiblirait le moindre privilège (`scripts/verify-runtime-db-privileges.js`).
3. **Lot 2 (émission native) → 048, lot 3 (SMTP) → 049.** Ces numéros restent valides, car 047 est occupé et 048 est le suivant libre ; aucune renumérotation n'est nécessaire. En revanche leur **verrou d'intégrité doit être recalculé** : le verrou du patch décrit un 047 différent (lot 1), donc ses SHA ne conviennent pas.

## Bloqué
- Le texte des lots 1 et 2 n'est pas dans Drive. Sans le lot 2, le lot 3 (049) ne s'applique pas et ses clés étrangères vers les tables d'émission native ne peuvent pas être vérifiées. **Je ne réécris pas l'émission native de mémoire** : c'est une fonction financière, qui doit rester petite et revue.
- Action demandée à Codex/Taktak : déposer en Drive (texte brut, jamais base64) les patchs des lots 1 et 2, ou pousser leurs branches dans ce dépôt.

## Conditions avant intégration (inchangées)
- Rebaser le lot 2 puis le lot 3 sur `main` ; retirer toute portion du lot 1 déjà couverte par #180.
- Revoir l'ajout de dépendance du lot 3 (le dépôt n'a que `pg` ; AGENTS.md interdit les dépendances spéculatives).
- Recalculer le verrou (`npm run check:migrations`), Node 20/22, privilèges du rôle runtime, PostgreSQL 16 jetable, répétition production.
- Aucun envoi SMTP externe sans le « oui » de Matt par item ; la recette locale synthétique n'est pas LIVE ; pas de Wave.
- Aucun `ops:prepare-db` sur Coolify avant cette réconciliation (la base Coolify attend **47/47** avec `main` actuel).

## Recherche exhaustive des lots 1 et 2 (2026-12-06, seconde passe)
- **Drive** : recherche plein texte `048_native_issuance`, `lot-1-verrous`, `lot-2-emission` → seuls résultats : le patch du lot 3 et sa recette. Aucun fichier de lot 1 ou 2.
- **GitHub** : les 100 branches distantes listées, aucune ne contient de migration `048_*`/`049_*` (`git ls-tree` sur chacune) ; `git log --all -S native_issuance` et la recherche de code ne trouvent rien ; l'issue #182 n'a pas de patch en pièce jointe.
- **Source probable** : les lignes de WORKLOG incluses dans le patch du lot 3 disent « lot-1-verrous-facturation → correctif remis en chat » et « lot-2-emission-native → correctif chat ». Les deux lots n'ont donc existé que dans la conversation Codex/ChatGPT, pas dans un dépôt ni dans Drive.

## Demande précise à Codex / Taktak
Remettre, en **texte brut** (jamais base64) dans le dossier Drive « 00 — Opérations TAKATAK » ou sur une branche de ce dépôt : `FACTURATIONS-lot-1.patch` (pour comparaison seulement : il est retiré comme redondant) et surtout `FACTURATIONS-lot-2-emission-native.patch` (048). Dès que le lot 2 est lisible, je l'intègre : rebase sur `main`, retrait de ce que #180 couvre, recalcul du verrou 001–049, tests Node 20/22, PostgreSQL 16, rôle runtime, répétition production, PR séparée, aucun envoi.
