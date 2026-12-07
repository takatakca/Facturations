# Politique de confidentialité — Facturations (Loi 25) — BROUILLON

**Statut : brouillon technique, NON publié, NON validé juridiquement.** Il décrit ce que le logiciel fait réellement d'après le dépôt ; chaque point marqué **[À CONFIRMER]** exige une décision du propriétaire ou d'un conseiller juridique. Aucune publication, aucun portail client exposé, aucun courriel n'est autorisé par ce document. Ne contient aucun renseignement personnel réel.

Cadre : Loi 25 du Québec (Loi sur la protection des renseignements personnels dans le secteur privé, telle que modifiée). Applicable à GROUPE TAKATAK, exploitant de `facturations.bolon.ca`.

## 1. Responsable de la protection des renseignements personnels
- Personne désignée : **Pierre Lévesque** (désignation indiquée par le propriétaire le 2026-12-07). **[À CONFIRMER]** : titre, désignation écrite et adresse de contact publique (courriel dédié du type `confidentialite@…`, à créer ; non inventé ici).
- Les coordonnées doivent figurer sur le site de l'entreprise et dans la politique publiée.

## 2. Renseignements recueillis (état du code)
| Catégorie | Données | Finalité | Source dans le dépôt |
|---|---|---|---|
| Comptes du personnel | courriel, mot de passe (haché), secret TOTP (chiffré) , journal de connexions | authentification et sécurité | stockage du personnel, `FACTURATIONS_TOTP_ENCRYPTION_KEY` |
| Répertoire clients | nom, courriel et coordonnées saisis par le personnel | préparer et émettre des factures | répertoire clients |
| Factures et brouillons | lignes, montants, taxes (TPS 5 % / TVQ 9,975 %), destinataire, instantanés immuables, PDF archivés | facturation, preuves comptables | brouillons, émission, PDF archivés |
| Paiements | preuves signées du fournisseur de paiement (pas de numéro de carte stocké par l'application) | rapprochement | webhook Stripe de preuve |
| Journaux d'audit et de sécurité | actions, horodatage, identifiant de session | traçabilité, détection d'abus | journaux d'audit |
| Témoins (cookies) | session du personnel (`Secure; HttpOnly; SameSite=Strict`, 12 h) ; préférence de langue (`__Host-facturations-lang`, 1 an, posée seulement après un choix explicite de langue) ; choix de confidentialité (`__Host-facturations-privacy`, jusqu'à 180 jours, refus par défaut ; ne vaut pas consentement aux courriels ni au portail) | fonctionnement du service ; ni publicité ni pistage | `src/staff-session-cookie.js` ; `src/browser-language.js` ; `src/privacy-consent.js` |

Aucun outil de pistage publicitaire n'est présent dans le code. **[À CONFIRMER]** : vérifier avant publication qu'aucun service tiers (analyse, polices externes) n'est ajouté.

## 3. Consentement et fondement
- Personnel : accès sur invitation, renseignements nécessaires à l'accès (consentement implicite lié à l'emploi/mandat). **[À CONFIRMER]** par un conseiller.
- Clients : renseignements nécessaires à la facturation d'une transaction existante ; **aucun** usage marketing, aucune relance ni communication externe sans consentement distinct et le « oui » explicite du propriétaire (directive du 6 décembre 2026).
- Consentement manifeste, libre et éclairé, formulé en termes clairs, requis pour tout nouvel usage (portail client, courriels) avant activation. **[À CONFIRMER]** : texte du consentement du portail.

## 4. Communication et hébergement
- Hébergement : serveur Coolify/PostgreSQL dédié à Facturations. **[À CONFIRMER]** : lieu physique de l'hébergement (hors Québec = évaluation des facteurs relatifs à la vie privée exigée).
- Sous-traitants : fournisseur d'hébergement, fournisseur de paiement (Stripe, si activé), fournisseur de courriel/SMTP (si activé). **[À CONFIRMER]** : liste finale et ententes écrites.
- Aucune vente ni cession de renseignements.

## 5. Conservation et destruction
- Factures, PDF archivés et journaux : conservés comme pièces comptables et fiscales. **[À CONFIRMER]** : durée exacte (obligations fiscales/comptables à valider par un comptable) ; les enregistrements append-only du produit ne se suppriment pas par l'application.
- Sauvegardes chiffrées avec restauration démontrée : exigence du projet, **non encore prouvée en production**.
- Destruction ou anonymisation à l'échéance : **[À CONFIRMER]** procédure (le produit n'offre pas encore de suppression, par conception d'immuabilité).

## 6. Droits des personnes
Accès, rectification, retrait du consentement, cessation de diffusion ou désindexation, portabilité (depuis septembre 2024) et information sur une décision fondée exclusivement sur un traitement automatisé. Procédure : demande écrite au responsable (§1), réponse sous **30 jours**, motivée en cas de refus. **[À CONFIRMER]** : canal de dépôt et vérification d'identité du demandeur.
- Décisions automatisées : aucune décision de facturation n'est prise sans revue humaine (principe du produit). Les brouillons issus d'un assistant sont revus et approuvés par le propriétaire.

## 7. Incidents de confidentialité
- Registre des incidents tenu par le responsable ; en cas de risque de préjudice sérieux : avis à la Commission d'accès à l'information et aux personnes concernées « avec diligence ». **[À CONFIRMER]** : procédure écrite, modèle d'avis, délais internes.

## 8. Sécurité (mesures réelles du code)
Authentification du personnel avec MFA (TOTP), sessions révocables, rôle de base de données à moindres privilèges, enregistrements financiers immuables, isolation par entreprise, HTTPS vérifié, secrets hors du dépôt. Ces mesures ne sont **pas** une preuve que la production est opérationnelle : voir `docs/AUDIT-FINALISATION-2026-12-06.md` §6.

## 9. Avant publication — liste pour le propriétaire
1. Valider ce texte avec un conseiller juridique québécois.
2. Confirmer les points **[À CONFIRMER]** ci-dessus (responsable et contact, hébergement, durées, sous-traitants).
3. Décider de la page publique (FR d'abord, EN/ES après) ; aucune publication n'est faite par un agent.
4. Réaliser une évaluation des facteurs relatifs à la vie privée si l'hébergement ou un fournisseur est hors Québec.
