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
