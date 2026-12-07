# Décision propriétaire requise — émission sous le rôle runtime (2026-12-06)

**Statut : décision NON prise ; rien n'est implémenté ; privilèges du rôle runtime inchangés.**

## Constat (reproduit)
Sous le rôle runtime à moindre privilège, l'insertion dans `facturations_issued_invoices` échoue (`42501 permission denied for table facturations_issuance_authorizations`). Le déclencheur de la migration 041 exécute `SELECT … FOR KEY SHARE OF t,a,d` sur les tentatives, les autorisations et `invoice_drafts`; PostgreSQL exige le privilège UPDATE (sur au moins une colonne) pour tout verrou de ligne. Le rôle runtime n'a pas UPDATE sur `facturations_issuance_authorizations` ni `invoice_drafts`. Limite préexistante (aucun test n'insérait de facture émise sous ce rôle), non introduite par 048.

## Options
- **A. Grant UPDATE de colonne au rôle runtime — REJETÉE.** Sonde locale : `GRANT UPDATE (id) ON invoice_drafts` rend `FOR KEY SHARE` possible, mais autorise aussi un vrai `UPDATE … SET id=id` (54 lignes touchées). Cela élargit le droit d'écriture du runtime et contredit la matrice `verify-runtime-db-privileges`.
- **B. Rôle d'émission dédié, pool de connexions séparé.** Isole le droit, mais il porte quand même UPDATE sur les tables append-only (protégées seulement par leurs déclencheurs) et ajoute un second secret/pool à exploiter.
- **C. Fonction de déclencheur `SECURITY DEFINER` revue (RECOMMANDÉE).** Nouvelle migration (après 049, jamais en réécrivant 041) qui remplace uniquement les fonctions de garde qui verrouillent (041 d'abord) par `CREATE OR REPLACE … SECURITY DEFINER SET search_path = pg_catalog, public`, propriétaire = rôle migrateur non super-utilisateur. Le runtime n'obtient aucun droit direct supplémentaire : le verrou n'existe qu'à l'intérieur de la garde. Contraintes de revue : corps de fonction inchangé hors le contexte de sécurité, schémas qualifiés, `REVOKE ALL … FROM PUBLIC`, nouveau test d'intégration exécutant `native-invoice-issuance` sous le rôle runtime (étape CI `runtime-db-least-privilege`), et mise à jour du verrou d'intégrité.

## Ce qui n'a pas été fait
Aucune de ces options n'est implémentée. L'émission native reste testée en rôle propriétaire (PR #190). Aucun câblage de route/UI avant décision.

---
## Addendum du 2026-12-07 — dossier de décision G1 (option C), état : DÉCISION TOUJOURS NON PRISE

Les PR #190 à #192 sont fusionnées dans `main` (9e63d5a) : le formulaire « Émettre la facture native » est donc présent dès qu'une révision est déployée, mais l'émission échoue (503, `42501`) sous le rôle runtime tant que G1 n'est pas tranchée. Aucun privilège n'a été élargi.

### Périmètre minimal proposé pour la migration 050 (à écrire seulement après le oui du propriétaire)
1. Ne **jamais** modifier 041 ni une migration verrouillée : fichier neuf `db/050_…sql`, puis nouvelle entrée dans `db/migration-integrity-lock.json` et attente `tests/migration-integrity.test.js` portée à 50.
2. Remplacer par `CREATE OR REPLACE FUNCTION … SECURITY DEFINER SET search_path = pg_catalog, public` **uniquement** la ou les fonctions de garde qui exécutent `FOR KEY SHARE` (041). Corps inchangé hors contexte de sécurité ; objets qualifiés par schéma.
3. Propriétaire de la fonction = rôle migrateur **non super-utilisateur** disposant seulement de SELECT + UPDATE sur les trois tables verrouillées ; `REVOKE ALL ON FUNCTION … FROM PUBLIC`. Les déclencheurs restent exécutés par le runtime sans droit direct supplémentaire.
4. Ne pas toucher à `ops/runtime-db-grants.sql` : la matrice du rôle runtime reste identique (c'est le but).

### Critères d'acceptation (à rendre vrais avant fusion)
- Nouveau test d'intégration qui exécute `issueAndArchive` **sous le rôle runtime** et réussit ; étape CI `runtime-db-least-privilege` rétablie pour ce test.
- Tests négatifs sous le rôle runtime : `UPDATE`/`DELETE` direct sur `invoice_drafts`, `facturations_issuance_authorizations`, `facturations_issued_invoices` toujours refusés ; insertion d'une facture sans tentative `IN_PROGRESS` NATIVE toujours refusée ; appel de la fonction de garde hors déclencheur refusé.
- `npm run check:runtime-db` inchangé et vert ; `npm run check:migrations` 50/50.
- Revue indépendante du SQL (le `SECURITY DEFINER` est le point sensible : injection via `search_path`, propriétaire trop puissant).

### Retour arrière
Migration 051 qui recrée les fonctions sans `SECURITY DEFINER` (jamais de suppression de 050). Tant que 050 n'est pas appliquée en base, aucun changement de comportement.

### Décision demandée
- [ ] G1 = option C (recommandée) : autoriser l'écriture de 050 + test runtime.
- [ ] G1 = option B (rôle d'émission dédié) : second secret et second pool à exploiter.
- [ ] G1 = différer : laisser l'émission native inopérante en production (formulaire exposé mais 503) ; envisager de masquer le formulaire.

Rien de tout cela n'autorise une émission, un envoi ou un paiement réel (G4).
