# Facturations — mise en service autonome sans Wave (état du 6 décembre 2026, actualisé après PR #186)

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
   - `FACTURATIONS_PUBLIC_ORIGIN=https://facturations.bolon.ca`
   - `FACTURATIONS_TOTP_ENCRYPTION_KEY` : clé privée hexadécimale de 32 octets, persistante.
   - `FACTURATIONS_TRUST_PROXY=1`
   - `PORT` si l'hébergement le requiert (par défaut 3000).
   Aucun de ces secrets ou valeurs de locataire ne doit être committé ou transmis dans les journaux publics.
3. Déployer le conteneur à partir du SHA autorisé. Si le terminal reste inaccessible lorsque le conteneur est `unhealthy` faute de schéma, utiliser **l'exécution de commande administrative sur le conteneur prévu à cet effet**, plutôt que désactiver les gardes de sécurité. L'application sans base migrée n'est pas `ready`.
4. Pour préparer **uniquement la base Facturations**, donner au processus opérateur `FACTURATIONS_MIGRATION_DATABASE_URL` (compte migrateur distinct), `FACTURATIONS_RUNTIME_DB_ROLE`, `FACTURATIONS_RUNTIME_DB_PASSWORD`. Sauvegarde et contrôle du nom de base avant tout changement.
5. Commandes opérateur, uniquement dans la ressource dédiée, après contrôle de l'accès et autorisation :
   ```bash
   npm run check:migrations
   npm run ops:prepare-db -- --confirm=APPLY_FACTURATIONS_MIGRATIONS
   npm run check:runtime-db
   ```
   Le script refuse les tables étrangères, une migration déjà altérée, une base non reconnue et l'utilisation de la même URL de migration/runtime. Le total attendu sur `main` (2027c92 et suivants) est **51 migrations** (001–051, verrou `db/migration-integrity-lock.json`); `npm run check:migrations` doit afficher « verified 001-051 » avant d'appliquer. Une base restée à 48 ou 49 n'a pas 049 (SMTP) ni 050/051 (renommage FACTURATIONS, gardes `SECURITY DEFINER` de l'émission sous le rôle runtime) : relancer `ops:prepare-db`, jamais renuméroter ni réécrire une migration verrouillée.
6. Redémarrer le conteneur, installer/renouveler un certificat public valide pour **facturations.bolon.ca**, vérifier le routage du proxy, bloquer l'exposition directe du port Node, puis exécuter :
   ```bash
   npm run ops:verify-production
   ```
   Ce contrôle public utilise TLS vérifié et exige **HTTP 200 + JSON `ok:true`** sur **/health et /ready**. Le workflow GitHub `Public production HTTPS evidence` permet une confirmation externe. **Si l'un échoue, ne pas déclarer LIVE.**
7. Initialiser le premier propriétaire avec MFA par la cérémonie privée `npm run ops:bootstrap-owner` (code personnel nécessaire), puis vérifier en vrai le login FR/EN, la gestion du répertoire client, la saisie des brouillons et l'isolation des droits. Les secrets de compte et TOTP ne doivent pas figurer dans GitHub.
8. Stripe **live seulement si réellement configuré et autorisé** : attacher le webhook signé au même compte marchand avec son `FACTURATIONS_STRIPE_WEBHOOK_SECRET` réel; laisser `FACTURATIONS_STRIPE_ALLOW_TEST_MODE` absent. Le code existant valide des **preuves de paiement**, mais ne permet pas à lui seul de lancer un Checkout ni de facturer. Ne pas afficher de faux paiement ou de reçu.
9. Ne déclarer les fonctions « clients, factures, produits, taxes, paiements » finalisées qu'après leur propre test fonctionnel réel et les vérifications d'identité, taxe, données, conformité et rapprochement, et non en se fondant sur `/ready` uniquement.

## État des preuves au 5 décembre 2026

- **GitHub** : #178, #181, #183 et #186 fusionnées; `main` `6c60095a493a0ae5ef7bd2cf5cc7a625a84ce148`; CI de ce commit 5/5 réussie.
- **Coolify** : aucun accès opérateur connecté dans la session GPT-6; environnement, variables, migrations et statut du conteneur **non lus et non modifiés**.
- **HTTPS externe** : ni certificat public valide ni réponses applicatives 200 confirmés pendant cette session; la résolution DNS depuis l'environnement d'exécution a échoué. Le contrôleur ajouté doit fournir un résultat indépendant depuis GitHub Actions.
- **Base dédiée** : ledger réel et nombre de migrations appliquées **inconnus**; 47/47 n'est pas démontré.
- **Stripe Checkout LIVE, émission native et SMTP métier** : non homologués; aucun paiement, aucune facture ni aucun courriel réel envoyé. PR #186 ne fournit qu'un précontrôle local des justificatifs.

Cette procédure n'active ni émission, ni livraison, ni paiement, ni migration par un simple `git push`. Les interventions réelles doivent utiliser le compte d'hébergement et la base exclusivement dédiés à Facturations.
