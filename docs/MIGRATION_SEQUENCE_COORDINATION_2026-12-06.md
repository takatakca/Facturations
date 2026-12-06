# Coordination des migrations Facturations — 6 décembre 2026

## État vérifié
- `main` protégée `e3e783d3aa832a8ca701867eb3f330ed920ef2c8` au début de la reprise; verrou des migrations `001..046`.
- [PR #181](https://github.com/takatakca/Facturations/pull/181), HEAD avant mise à jour `6ca0f9649637f5172fa9a4d8681a3e5f68c97033`, **10 vérifications CI réussies** sans échec; introduit `047_product_catalog.sql` et verrou `001..047`; pas encore fusionnée au moment de ce constat.
- Drive contient une [recette SMTP locale de lot 3](https://docs.google.com/document/d/1D--R3YQjMaWg0LnogKu_OKWQW2tRpO3H5fL2K6dt17M/edit) et un [patch SMTP de lot 3](https://docs.google.com/document/d/1YFKnow4US9DjrINCjSBYfaI74bUL7TJofFIbwQUrTU0/edit), qui **prévoient** un lot 1 en migration 047, une émission native en 048 et le transport SMTP en 049. Ces lots ne sont pas attestés fusionnés en GitHub. Les fichiers de recette ne sont pas des preuves de production.

## Conflit de version à traiter
**Deux propositions utilisent le numéro 047.** Il est interdit de remplacer, modifier ou exécuter une migration verrouillée 047 existante. L'outil d'intégrité vérifie le SHA exact de chaque migration et les numéros consécutifs; toute collision doit être résolue par la branche d'intégration, un audit PostgreSQL et un nouveau verrou vérifié. Une simple modification de `lockedThrough`, sans réconcilier les dépendances SQL et les tests, est insuffisante.

Le correctif des verrous PostgreSQL a déjà été fusionné dans [PR #180](https://github.com/takatakca/Facturations/pull/180). **Évaluer si le lot 1 est désormais entièrement redondant** avant de porter son code; ne pas recopier automatiquement un correctif de verrouillage ancien dans la même migration que le catalogue. Conserver la migration 047 de PR #181 seulement si elle est retenue après revue. Rebaser les lots d'émission native / SMTP **sur l'état GitHub réellement fusionné**, corriger leurs numéros et clés étrangères, puis exécuter une suite d'intégration complète sur une base jetable PostgreSQL.

## Règles permanentes du propriétaire
- **LIVE uniquement** : aucune interface, paiement, facture ou livraison réelle ne doit être proclamée prête sur la seule base d'une CI synthétique, d'un document ou d'une URL.
- **Aucun achat ni aucun envoi externe sans le « oui » explicite de Matt pour chaque item.** Cela couvre tout déclenchement de facturation client, débit Stripe, remboursement, email SMTP client, relance et communication externe. Une autorisation de code ou de PR ne constitue pas une autorisation par facture/destinataire/transaction.
- Aucun import de documents fiscaux/bancaires privés dans le dépôt GitHub public.
- Aucun déploiement automatique de migration ni modification de base d'un autre service TAKATAK. Le rôle opérateur doit confirmer l'identité de la base dédiée, une sauvegarde vérifiée, puis la migration réelle.
- Tant que Coolify n'est pas accessible, noter l'absence de preuve d'exécution des migrations, du certificat valide et des retours HTTPS `/health` + `/ready`.

## Checklist d'intégration
1. Terminer la revue code et CI de PR #181 sur son SHA final; vérifier ses privilèges runtime et tests PostgreSQL.
2. Avant toute fusion d'un lot issu de Drive, comparer les chemins, fonctions, migrations et tests à l'état exact de `main`, intégrer seulement les portions encore nécessaires.
3. Maintenir l'intégrité des migrations séquentielles et leur numérotation immuable **une fois appliquées**; ré-exécuter `npm run check:migrations`, `npm run check`, `npm test` et suites PostgreSQL de la PR.
4. Réévaluer les commandes de production sur Coolify uniquement après accès au bon projet, identifiant `FACTURATIONS_BUSINESS_ID`, rôle DB séparé, preuve de sauvegarde et autorisation de l'opération.
5. Démontrer le résultat LIVE via HTTPS strict, route readiness, authentification OWNER, transactions internes réelles sur la base dédiée et preuves fournisseur pour chaque item activé; ne pas demander à un agent de contourner l'accord de Matt.

Signé GPT-6 / ChatGPT — 2026-12-06. Aucun envoi ni paiement externe effectué.
