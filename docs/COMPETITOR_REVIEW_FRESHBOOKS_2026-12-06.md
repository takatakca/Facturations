# Revue concurrentielle directe — FreshBooks Canada
Date de consultation : 6 décembre 2026
Projet comparé : Facturations, application indépendante de facturation et de comptabilité pour le Québec.

## Mise à jour du dépôt — 6 décembre 2026

État corrigé après la fusion de PR #186 : `main` = `6c60095a493a0ae5ef7bd2cf5cc7a625a84ce148`. Les contrôles du commit principal sont 5/5 réussis. PR #181 (catalogue/047), #183 (readiness) et #186 (précontrôle de justificatifs) sont fusionnées.

L'ajout #186 est limité à un précontrôle local (signature/MIME, taille, SHA-256 et détection de doublon par entreprise). Il n'ajoute pas la réception HTTP, le stockage privé, l'OCR, la création de dépenses ni le rapprochement. Le suivi de ces fonctions est désormais [issue #187](https://github.com/takatakca/Facturations/issues/187); le blocage d'activation LIVE reste [issue #184](https://github.com/takatakca/Facturations/issues/184).

## Sources directes consultées
- https://www.freshbooks.com/en-ca/
- https://www.freshbooks.com/pricing
- https://support.freshbooks.com/hc/en-us/articles/216631328-How-do-I-create-an-invoice
- https://support.freshbooks.com/hc/en-us/articles/42491377615373-Changes-and-updates-in-2026
- https://support.freshbooks.com/hc/en-us/articles/115011801007-How-do-I-get-started-in-FreshBooks

## Fonctionnalités FreshBooks vérifiées
1. Factures et devis, propositions, acomptes, factures récurrentes, rappels automatiques et frais de retard.
2. Paiements par carte et portefeuilles numériques; les méthodes dépendent du pays et du fournisseur. Le prélèvement préautorisé est disponible pour les entreprises canadiennes utilisant Stripe Standard.
3. Dépenses, numérisation des reçus, import bancaire, catégorisation et suivi du kilométrage.
4. Comptabilité en partie double, rapports financiers et fiscaux, grand livre et rapprochement bancaire.
5. Projets, suivi du temps, rentabilité des projets, portail client, collaboration et accès comptable.
6. Modules complémentaires ou fonctions de certains forfaits : paiements avancés, personnalisation des courriels, comptes fournisseurs et traitement avancé des reçus.

## Facturations — état vérifié sur main bdaa5f83eaf0dc306ce421b6ec13890ffcdfa416
**Déjà présent dans le code :**
- Connexion du personnel avec MFA, session révocable et permissions OWNER/STAFF.
- Brouillons, édition mobile FR/EN, historique immuable, approbation interne et autorisation d'émission distincte.
- Répertoire client privé, portail client restreint, documents PDF qualifiés et provenance.
- Catalogue produits/services réutilisable, prix CAD en centimes, TPS/TVQ choisies explicitement et audit append-only (PR #181).
- Preuves de paiement provenant de webhooks Stripe signés; ce n'est pas un parcours Checkout ou un débit autonome.
- Contrôle de préparation PostgreSQL exigeant le schéma catalogue et les droits SELECT du rôle runtime (PR #183).

**Écarts constatés, non livrés dans main à cette date :**
- L'émission/numérotation native complète et le transport SMTP autorisé sont encore en attente des lots 2/3 Drive; aucun patch lot 2 exact n'a été retrouvé dans le dossier Drive accessible.
- Aucun workflow complet de reçus : PR #186 ne livre qu'un précontrôle local, sans upload HTTP, stockage, OCR, dépense ni rapprochement.
- Pas de connexion/import bancaire ni rapprochement bancaire complet.
- Pas de journal général / grand livre et rapports complets en partie double.
- Pas de factures récurrentes ou d'ordonnanceur de rappels.
- Pas de propositions commerciales / acceptation par signature.
- Pas de suivi de temps, kilométrage ou rentabilité de projets.

## Ajout utile retenu
La branche PR #186 livre une première brique locale : vérification extension/MIME/signature, limite 15 Mio, SHA-256 et empreinte de doublon scindée par entreprise, résultat toujours \`REVIEW_REQUIRED\`. Elle ne stocke ni n'interprète le contenu et n'écrit pas en comptabilité. C'est une fondation de sécurité, pas une fonction de reçus prête à l'emploi.

Étape suivante utile : réception privée après authentification OWNER et contrôle business_id, stockage chiffré durable sur l'infrastructure dédiée, analyse de sécurité des fichiers, revue manuelle des champs (date, fournisseur, montant, devise, TPS/TVQ), puis création d'une dépense en brouillon. Le rapprochement bancaire doit exiger entreprise, devise, date et preuve, jamais seulement un montant. L'OCR ne doit jamais créer automatiquement une écriture comptable.

## Plan de dépassement réaliste
- P0 : finaliser l'émission native (migration 048), PDF immuable et SMTP strictement autorisé (migration 049), après réconciliation technique et revue de la recette Drive. Ne jamais réécrire 047.
- P1 : reçus privés et dépenses brouillons, puis import CSV/OFX et rapprochement manuel (migration append-only suivant 049).
- P1 : factures récurrentes et rappels préparés dans une file d'approbation; l'envoi réel reste soumis à l'autorisation de Matt par item.
- P2 : propositions/devis avec acceptation, accès comptable en lecture seule, rapports double entrée, temps/projets et kilométrage.
- P2 : OCR local ou fournisseur seulement après revue de confidentialité, sécurité, coût et accord propriétaire si achat.

## Règles absolues
- FreshBooks est une référence concurrentielle uniquement. Wave reste abandonné comme dépendance d'exploitation.
- Pas de nouvel abonnement, achat, fournisseur payant ou plugin externe sans autorisation de Matt.
- Aucun achat, paiement, remboursement, émission réelle ou envoi client sans l'accord distinct de Matt pour chaque item.
- LIVE seulement pour la mise en service; les vérifications automatisées du dépôt sont des garde-fous d'ingénierie, pas un mode pilote ni une preuve LIVE.
- Aucun secret, relevé bancaire ou justificatif client ne doit être publié dans GitHub ou la note Drive de relève.

Signé GPT-6 / ChatGPT — 6 décembre 2026.

## Mise à jour concurrentielle — Canada, 8 décembre 2026

### Prix affichés sur la page canadienne (CAD)
Les prix réguliers affichés sont Lite 26 $/mois, Plus 42 $/mois et Premium 72 $/mois; Select est sur devis. La page affichait aussi une promotion temporaire (Lite 1 $/mois pendant un an; Plus 8,40 $/mois et Premium 14,40 $/mois pour 3 mois) au moment de la consultation. Les plans annuels annoncent une remise supplémentaire de 10 %. Ces promotions sont variables et ne doivent pas être utilisées comme prix catalogue.
Source officielle : https://www.freshbooks.com/en-ca/pricing

### Fonctionnalités visibles par palier (page officielle canadienne)
- Lite : limite de 5 clients; factures, estimations, dépenses, paiements en ligne, import bancaire automatisé, rappels et frais de retard planifiés.
- Plus : 50 clients; propositions, retainers, reçus de dépenses numérisés, rapports comptables, double entrée, rapprochement bancaire, accès comptable et capture automatique de reçus de dépenses.
- Premium : clients illimités; capture de reçus de factures avec lignes, rentabilité projet, modèles d'email personnalisés et comptes fournisseurs.
- Select : sur devis; capture automatique multi-lignes, services de migration, support dédié et paiements avancés inclus.
Source officielle : https://www.freshbooks.com/en-ca/pricing

### Conséquence pour la parité Facturations (état main 772037c0)
Facturations dispose maintenant de règles pures pour devis, récurrence, droits Loi 25, rappels, brouillons de dépenses et import CSV. Ce ne sont pas des workflows persistés ni des fonctions LIVE. L'écart concurrentiel reste substantiel : réception privée et stockage chiffré des reçus, OCR validé par humain, import bancaire raccordé, rapprochement persistant, journal général/rapports double entrée, Checkout, gestion du temps/projets, devis et récurrence persistés, envoi/rappels réellement livrés et gestion juridique/consentement complète.

### Lecture stratégique
FreshBooks est un concurrent établi et la référence fonctionnelle directe. Son avantage principal est l'intégration de bout en bout (facture → paiement → dépense/reçu → banque → rapports) et la maturité des fonctions, plutôt qu'une fonction isolée. Facturations peut se différencier par son autonomie, son intégration TAKATAK et un contrôle humain strict, mais ne doit pas revendiquer une parité avant la persistance et l'homologation de ces parcours. Aucun achat, essai payant ou fournisseur OCR externe n'est recommandé ni engagé.
