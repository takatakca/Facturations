# Facturations — audit de finalisation et relève
Date : 7 décembre 2026
Dépôt : https://github.com/takatakca/Facturations
Branche audit : `docs/facturations-finalisation-audit-20261207`
HEAD de référence vérifié : `247fbf598047c8c894350875b646b9d84f4611f1` (main protégée).

## Résultat exécutif
**Le projet n'est pas complété à 100 % et n'est pas certifié LIVE.** Le code et la CI ont progressé; les preuves opérateur, les parcours réels, la conformité demandée et plusieurs fonctions de parité restent à terminer. Ne pas transformer une sonde HTTP ou une CI en déclaration de disponibilité commerciale.

## État GitHub vérifié
- PR #197 fusionnée dans `2027c92d95c310ed6b8d54008dc0cb6b3c2b1fb3` : migration 050 (`NATIVE` → `FACTURATIONS`) et migration 051 (gardes SECURITY DEFINER pour l'émission sous rôle runtime, option C).
- PR #198 fusionnée : HEAD actuel `247fbf598047c8c894350875b646b9d84f4611f1`.
- Les 4 workflows de CI du HEAD 247fbf5 sont terminés avec succès : Chromium editor smoke, Chromium MFA/PostgreSQL journey, runtime DB least privilege, Wave connector and draft tests (4/4).
- `db/migration-integrity-lock.json` confirme `lockedThrough: 51`, migrations 001–051. Les fichiers 047 catalogue, 048 émission native, 049 SMTP, 050 renommage fournisseur, 051 gardes runtime sont présents et verrouillés.
- PR #188 est encore ouverte et son titre/sa base documentaire réfèrent à l'ancien main 6c60095; ne pas fusionner sans rebase et vérification de fraîcheur.
- Issues ouvertes à suivre : #182 (coordination migrations; le séquencement 047–051 est maintenant présent dans main mais la fermeture documentaire du ticket reste à faire), #184 (preuves opérateur LIVE), #187 (ingestion complète de reçus/dépenses/rapprochement).
- Le workflow de preuve externe #47727374970 a terminé avec succès, y compris le job public HTTPS/readiness. /health et /ready ont répondu avec succès. Cette sonde ne confirme pas la révision servie; `releaseShaVerified=false` demeure signalé dans la relève. La base dédiée, les migrations appliquées, les rôles runtime et le login OWNER avec MFA ne sont pas prouvés par cette sonde.

## Architecture et contraintes confirmées
- Facturations est un produit indépendant first-party; Wave est abandonné comme fournisseur opérationnel. Ne pas exiger `WAVE_ACCESS_TOKEN` ou `WAVE_BUSINESS_ID`; `FACTURATIONS_BUSINESS_ID` est l'identifiant métier attendu.
- PostgreSQL exclusivement. `package.json` dépend de `pg` et `nodemailer`; aucun pilote MongoDB n'est présent dans les dépendances consultées.
- Courriel par SMTP/Nodemailer seulement. Aucune dépendance Resend n'est présente dans `package.json`; les paramètres SMTP restent facultatifs et doivent être configurés en privé uniquement lorsque l'opérateur et le propriétaire l'autorisent.
- Aucune valeur de secret, donnée client, facture, relevé bancaire ou preuve privée dans GitHub ou dans cette note.
- Ne pas toucher TAKATAK-V1 ni les autres bases/projets. Toutes les opérations de production doivent viser la ressource Facturations et sa PostgreSQL dédiée seulement.

## État des fonctionnalités
### Présent dans le code / fusionné
- Authentification du personnel, MFA TOTP, sessions révocables et rôles OWNER/STAFF.
- Clients, brouillons, historique/audit, approbations internes, portail client protégé et accès aux PDF privés.
- Catalogue produits/services avec prix en cents CAD et choix explicite TPS/TVQ.
- Émission native et PDF archivé, SMTP avec autorisation distincte, migrations 048/049.
- Stripe : ingestion de preuves de paiement via webhook signé. Cela ne constitue pas un moteur Checkout autonome ni une preuve de paiement LIVE.
- Précontrôle local de justificatifs : validation MIME/signature, SHA-256, anti-doublon par entreprise; ce n'est pas un parcours d'upload/OCR/dépense complet.

### Non prouvé ou non livré
- Déploiement Coolify avec le SHA exact 247fbf5, variables privées et conteneur sain.
- Sauvegarde/restauration démontrée de la base Facturations.
- Exécution opérateur `ops:prepare-db` donnant 51/51 sur la base dédiée et `check:runtime-db` réel.
- Cérémonie `ops:bootstrap-owner`, connexion OWNER réelle et MFA.
- Émission native réelle sous le rôle runtime, réception SMTP réelle et test client end-to-end.
- Checkout / création de paiements Stripe, remboursements, rapprochement bancaire, grand livre complet en partie double.
- Reçus : réception HTTP privée, stockage chiffré, inspection antivirus/contenu, OCR avec revue humaine, création de dépenses brouillons, import CSV/OFX et rapprochement contrôlé.
- Factures récurrentes, rappels préparés, devis/propositions avec acceptation, suivi du temps/projets/kilométrage et rapports de rentabilité.
- Fiscalité et conformité comptable validées pour les juridictions et types de vente applicables.

## Directives transversales du propriétaire — audit
- **Loi 25 : NON DÉMONTRÉE / À FAIRE.** Dans les fichiers et parcours consultés, aucune politique de confidentialité bilingue complète, aucune désignation vérifiée de Pierre Lévesque comme responsable, aucun mécanisme documenté de consentement préalable aux témoins/traceurs et aucun parcours complet démontré pour accès, rectification, suppression et retrait du consentement. Ne pas prétendre conforme. Inventorier les données et finalités, publier les politiques FR/EN, implémenter les droits et les prouver avant exposition.
- **Langues : PARTIEL.** Les parcours internes examinés sont FR/EN. Le sélecteur FR/EN/ES toujours visible, le défaut navigateur et la mémorisation du choix ne sont pas démontrés; espagnol absent des parcours examinés. Traduire seulement navigation, parcours essentiels, éventuelle inscription et politique.
- **Pop-up rabais nouveau client : NON APPLICABLE AU PARCOURS PRIVÉ ACTUEL / NON IMPLÉMENTÉ.** L'application est actuellement un espace interne avec connexion/invitations, pas un parcours public de libre inscription identifié. Aucun montant de rabais fiable n'a été trouvé dans les notes du projet : ne pas inventer de montant. Si une inscription publique est ajoutée, préparer la mécanique sans montant et empêcher toute réapparition après inscription.
- **Bulle d'aide : NON DÉMONTRÉE.** Aucun widget d'aide discret et vérifié sur mobile n'a été trouvé dans les parcours examinés; à ajouter/valider sans masquer les actions.
- **SMTP seulement / pas Resend : conforme au manifeste de dépendances consulté.**
- **PostgreSQL seulement / pas MongoDB : conforme au manifeste de dépendances consulté.**

## Concurrent direct — FreshBooks Canada
Revue existante dans `docs/COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md`; aucune seconde analyse concurrentielle n'a été lancée.
FreshBooks offre notamment devis/propositions, factures récurrentes, rappels et frais de retard, paiements en ligne, reçus/OCR, dépenses, import bancaire, rapprochement, comptabilité double entrée, rapports, projets et suivi du temps.
Les écarts prioritaires de Facturations restent : Checkout réel et contrôlé, reçus et dépenses complets, import/rapprochement bancaire, grand livre/rapports double entrée, récurrence/rappels, devis/propositions et suivi projets/temps. Les ajouts doivent rester sans fournisseur payant ni opération externe sans autorisation distincte. Les fondations d'émission native et SMTP sont maintenant fusionnées; leur exploitation réelle n'est pas homologuée.

## Prochaines étapes exactes
1. **Opérateur Coolify / Matt** : confirmer la ressource Facturations et le SHA servi; vérifier les variables privées sans les copier dans les notes; confirmer PostgreSQL dédiée.
2. Vérifier une sauvegarde chiffrée et un test de restauration; contrôler l'identité de la base avant toute opération.
3. Exécuter `npm run check:migrations`, puis `npm run ops:prepare-db -- --confirm=APPLY_FACTURATIONS_MIGRATIONS` uniquement sur la base dédiée autorisée; relever 51/51 et exécuter `npm run check:runtime-db`.
4. Effectuer `npm run ops:verify-production`; confirmer TLS public, /health 200, /ready 200 et SHA exact séparément.
5. Avec Matt présent, exécuter bootstrap OWNER + MFA; vérifier le parcours authentifié, les refus interentreprises et l'édition d'un brouillon/catalogue sur la base réelle.
6. Décider/revoir les dépendances SMTP (G2) et achever les vérifications de sécurité des versions; ne pas mettre à jour une dépendance sans revue.
7. Compléter Loi 25, langue ES et sélecteur persistant, aide mobile et parcours de confidentialité; ne pas inventer d'adresse de contact ou de rabais.
8. Continuer #187 dans une migration append-only après revue du schéma; reçus/dépenses/banque en brouillon avec revue humaine.
9. Définir les fonctions de parité comptable restantes et les tester isolément.
10. Tout email client, facture réelle, paiement, remboursement ou relance demeure soumis au oui explicite de Matt pour chaque item. Aucun achat ni fournisseur payant sans autorisation.

## Journal de cette reprise — 7 décembre 2026
- Relu AGENTS.md, WORKLOG.md, README.md, PROJECT_STATUS.md, TASK_QUEUE.md, FINALISATION.md, coordination des migrations, runbook sans Wave, audit FreshBooks, PR #188, issues #182/#184/#187, note de relève Drive et recette SMTP Drive.
- Vérifié main 247fbf5, quatre workflows verts, lock migrations 001–051, et le workflow externe 47727374970.
- Aucun accès Coolify/DB dans cette session; aucune migration, sauvegarde, connexion OWNER, émission client, envoi SMTP client, paiement ou remboursement exécuté.
- La présente livraison est documentaire et ne doit pas être présentée comme « 100 % terminé » ni comme certification LIVE.
