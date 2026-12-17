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

## Actualisation concurrentielle — 8 décembre 2026 (FreshBooks Canada)

### Tarifs catalogue et promotions
La page officielle canadienne affiche les prix catalogue réguliers suivants : Lite 26 CAD/mois (5 clients), Plus 42 CAD/mois (50 clients), Premium 72 CAD/mois (clients illimités) et Select sur devis. Les offres promotionnelles visibles au moment de la consultation ne sont pas les prix catalogue et peuvent changer. Les forfaits annuels indiquent une remise supplémentaire de 10 %.
Sources : https://www.freshbooks.com/en-ca/pricing ; https://www.freshbooks.com/2026-faq-price-change

### Différenciation par plan
- Lite : factures, estimations, dépenses, paiements en ligne, import bancaire automatisé, rapports fiscaux.
- Plus : propositions, retainers, scan des reçus de dépenses, accès comptable, rapports comptables, comptabilité double entrée et rapprochement bancaire.
- Premium : reçus de factures avec extraction multi-lignes, rentabilité de projets, modèles d'emails personnalisés et comptes fournisseurs.
- Select : migration, support dédié, multi-lignes automatisées et options de paiements avancées.

### Facturations — situation réelle après main c80cf7b2
Les migrations 052 (registre d'incidents) et 053 (reçus/dépenses), le coffre local AES-256-GCM et l'OCR local en suggestion ont été fusionnés. Toutefois, aucun endpoint privé d'upload/téléchargement, aucune intégration du coffre à un volume persistant de production, aucune clé privée de coffre déployée ni aucun test E2E sur Coolify n'est attesté. L'import CSV strict est proposé par PR #227, CI 4/4 mais non fusionné et toujours sans route ni persistance bancaire. Le rapprochement bancaire, grand livre complet, Checkout autonome, devis/récurrence persistés, projets/temps et livraison opérationnelle demeurent des écarts. Le code de frais de retard est une règle pure, pas une exécution client; revue juridique requise.

### Conclusion concurrentielle
FreshBooks conserve un avantage d'intégration fonctionnelle de bout en bout : facturation, paiement, reçus, dépenses, import bancaire, rapprochement et rapports. Facturations a un avantage potentiel de contrôle souverain et d'intégration TAKATAK, mais doit achever les routes privées, le stockage durable, les contrôles humains, la réconciliation bancaire et l'homologation LIVE avant de revendiquer une parité. Aucun achat, essai payant ou fournisseur externe engagé.


## Actualisation de la comparaison — 8 décembre 2026, 03:19 EST

### FreshBooks : fonctions et prix constatés sur la page officielle canadienne
La page de prix consultée affiche les promotions temporaires Lite 1 CAD/mois (prix régulier barré 26), Plus 8,40 (régulier 42), Premium 14,40 (régulier 72) et Select sur devis. Ces offres sont variables; la comparaison durable doit utiliser les prix réguliers et signaler séparément toute promotion.

Le découpage des fonctions est important : Lite comprend facturation, estimations, dépenses, paiements et rapports fiscaux; Plus ajoute propositions/retainers, capture automatique de reçus de dépenses, accès comptable, rapports comptables, comptabilité double entrée et rapprochement bancaire; Premium ajoute la capture des lignes des factures fournisseurs, la rentabilité de projets, la personnalisation de modèles d'emails et les comptes fournisseurs. Le catalogue inclut aussi import bancaire automatisé, suivi du temps, factures récurrentes et rappels. Les fonctions exactes sont conditionnées au forfait et au pays.

Sources officielles consultées le 8 décembre 2026 :
- https://www.freshbooks.com/en-ca/pricing
- https://www.freshbooks.com/en-ca/
- https://support.freshbooks.com/hc/en-us/articles/115011801007-How-do-I-get-started-in-FreshBooks
- https://www.freshbooks.com/en-ca/double-entry-accounting

### Facturations : correction de l'état produit au HEAD actuel
La section précédente indiquant qu'aucun endpoint privé n'existait est désormais historique et supersédée : PR #229 ajoute des routes OWNER-only GET/POST /internal/receipts et téléchargement du contenu, avec CSRF HMAC, même origine, validation PDF/JPEG/PNG, limite 15 Mio, isolation tenant, anti-doublon, AES-256-GCM et métadonnées migration 053. La PR est ouverte/non fusionnée, HEAD f4938f2c, CI 4/4 verte. La réception reste non homologuée LIVE : le volume persistant, la clé privée, les sauvegardes et la restauration doivent être prouvés par l'opérateur. Pas encore d'UI de revue, OCR certifié, dépense persistée/approbation, antivirus, rétention ou journal d'accès.

PR #227 corrige la grammaire CSV mais ne connecte pas encore le parseur à une route ou à un stockage. L'import bancaire complet et le rapprochement demeurent non livrés.

### Conclusion stratégique
FreshBooks garde l'avantage sur l'intégration prête à l'emploi et la profondeur comptable. Facturations doit se différencier par l'intégration TAKATAK, les flux OWNER/MFA, l'isolation multi-entreprise, les approbations explicites et l'hébergement maîtrisé — uniquement après certification LIVE. Priorité produit recommandée : homologuer le coffre et la route de reçus, compléter le workflow de dépense contrôlée, connecter l'import/rapprochement bancaire, puis livrer le grand livre et les rapports. Ne pas annoncer de parité avant tests fonctionnels réels.


## Relevé concurrentiel complémentaire — 8 décembre 2026, 03:35 EST

La page officielle FreshBooks consultée aujourd'hui expose un sélecteur de devise/pays et la capture web courante affiche USD par défaut : Lite 23 USD/mois catalogue, Plus 43 USD/mois, Premium 70 USD/mois, avec une promotion affichée de 80 % pour trois mois. Ne pas convertir ces montants en CAD ni les comparer à l'ancienne capture CAD sans sélectionner explicitement la devise CAD; l'aide FreshBooks confirme que les prix varient par devise/pays et que des promotions peuvent être affichées.

Répartition des fonctions affichée : Lite inclut factures, estimations, dépenses, paiements, rapports fiscaux, import bancaire automatisé et suivi du temps; Plus ajoute propositions, retainers, capture OCR des reçus de dépenses, rapports comptables, accès comptable, grand livre/double entrée et rapprochement; Premium ajoute capture des lignes de factures fournisseurs, comptes fournisseurs et rentabilité projet; Select ajoute notamment capture multi-lignes et accompagnement/migration. La capture de reçus pour dépenses est disponible au Canada, États-Unis et Royaume-Uni sur Plus/Premium/Select selon l'aide officielle. La réconciliation bancaire est réservée à Plus/Premium/Select.

Sources officielles consultées : https://www.freshbooks.com/pricing ; https://support.freshbooks.com/hc/en-us/articles/360006873232-What-is-the-pricing ; https://support.freshbooks.com/hc/en-us/articles/4411170164109-How-do-I-scan-my-expense-receipts ; https://support.freshbooks.com/hc/en-us/articles/360040117691-How-do-I-set-up-bank-reconciliation .

Conclusion inchangée : FreshBooks est plus complet sur les workflows comptables prêts à l'emploi. Facturations doit d'abord fermer ses gates d'infrastructure, puis compléter reçus/dépenses, rapprochement et double entrée; ne pas annoncer de parité. Prix CAD non revalidés dans la capture USD actuelle.


## Vérification de prix CAD — page officielle Canada, 8 décembre 2026

La page explicitement canadienne https://www.freshbooks.com/en-ca/pricing confirme les prix catalogue mensuels suivants et les promotions affichées à la date de consultation :
- Lite : 26,00 CAD catalogue; 5,20 CAD/mois promotionnel pendant 3 mois (80 % de rabais).
- Plus : 42,00 CAD catalogue; 8,40 CAD/mois promotionnel pendant 3 mois.
- Premium : 72,00 CAD catalogue; 14,40 CAD/mois promotionnel pendant 3 mois.
- Select : sur devis.
- Modules complémentaires affichés : équipe 13 CAD/mois par utilisateur; Advanced Payments 25 CAD/mois. Promotions temporaires à ne pas confondre avec les prix réguliers.

Répartition confirmée sur cette même page : Lite 5 clients; Plus 50; Premium et Select illimités. Plus ajoute propositions, retainers, scan des reçus de dépenses, rapports comptables, accès comptable, comptabilité double entrée et rapprochement bancaire. Premium ajoute scan des factures fournisseurs avec lignes, comptes fournisseurs et rentabilité projet. Select ajoute capture automatique multi-lignes, migration Easy Switch et support téléphonique dédié. La page inclut aussi import bancaire, suivi du temps, factures récurrentes, frais de retard programmés et rappels automatiques.

Sources officielles : https://www.freshbooks.com/en-ca/pricing ; https://support.freshbooks.com/hc/en-us/articles/360006873232-What-is-the-pricing ; https://support.freshbooks.com/hc/en-us/articles/4411170164109-How-do-I-scan-my-expense-receipts ; https://support.freshbooks.com/hc/en-us/articles/360040117691-How-do-I-set-up-bank-reconciliation .

Cette vérification CAD corrige la réserve de devise du relevé précédent : l'URL /en-ca/pricing renvoie bien des prix en CAD. Les promotions peuvent évoluer et doivent toujours être datées.


## Relevé concurrentiel ciblé Interac — 14 décembre 2026

### Interac et parcours bancaires disponibles
Interac e-Transfer Business Request Money permet de demander/collecter un paiement depuis un site Web, une application, un QR code ou directement une facture. Interac précise que la fonctionnalité est offerte par l'intermédiaire d'une institution financière participante et demande aux organisations de contacter leur banque pour intégrer le flux. La liste officielle consultée comprend BMO, CIBC, DC Bank, Peoples Trust et Scotiabank. Il s'agit d'un vrai rail d'intégration possible, mais pas d'un simple champ « Interac » ni d'une preuve de disponibilité pour Facturations.

Si la banque retenue est BMO, son portail développeur décrit aussi une API Instant Payments réglée via Interac e-Transfer : compte Online Banking for Business, portail développeur, OAuth 2.0, Sandbox, demande de préproduction et demande distincte d'accès Production. Pour cette API BMO, les statuts documentés doivent être interprétés strictement : ACTC = validations techniques/d'affaires initiales passées; ACSP = traitement/règlement en cours; ACCC = crédit traité côté bénéficiaire. Seul ACCC est le statut terminal Interac documenté. Ce produit BMO ne doit pas être assimilé sans vérification contractuelle au parcours Business Request Money d'Interac.

### Comparaison des concurrents
- **QuickBooks Canada** : les factures payables en ligne peuvent proposer carte, Apple Pay et bank payments; les paiements pris via QuickBooks Payments mettent à jour les livres et sont rapprochés aux factures. Le guide canadien d'invoicing indique aussi Interac e-Transfer comme méthode que le vendeur peut mentionner séparément sur sa facture, avec l'adresse de réception. Cette méthode manuelle ne prouve pas une intégration Interac Request Money.
- **FreshBooks Canada** : Bank Reconciliation peut utiliser une connexion bancaire ou un import CSV; l'utilisateur rapproche les paiements de facture, les dépenses et d'autres transactions. Les mouvements d'argent entrant non traités par les paiements en ligne doivent être ajoutés manuellement.
- **Zoho Books Canada** : la page officielle des intégrations décrit une liste de passerelles de paiement en ligne (dont Stripe, Authorize.Net, PayPal et Payflow Pro selon pays); aucune passerelle Interac dédiée n'est nommée dans la page Canada consultée.

### Écart de Facturations et critères de différenciation
À main `f5d6f0302686dcbcd67dbb57a150359bf9735703`, le webhook de preuve fournisseur vérifié est Stripe signé. Le registre ne possède pas de chemin Interac vérifié. Le store d'import bancaire accepte CSV/OFX, mais son rapprochement OWNER ne cible que les débits négatifs et les dépenses approuvées. Le crédit bancaire entrant n'est donc pas un paiement de facture reconnu par ce flux.

La différenciation possible est un véritable parcours Interac lié à la facture, mais il doit rester bloqué tant que la banque/participant n'a pas fourni le contrat, les schémas, les événements, les conditions de finalité et l'accès Sandbox/Production. Avant de coder, spécifier : identifiant de transaction stable, événement final, montant CAD en centimes, tenant/facture, idempotence et rejeu, doublons entre lots, concurrence, paiement partiel, trop-perçu, remboursement/contre-écriture, audit append-only et approbation OWNER. Un courriel, une capture d'écran, une notification ou un import CSV/OFX seul ne doit jamais passer une facture à PAID.

### Sources officielles consultées le 14 décembre 2026
- Interac Business Request Money : https://www.interac.ca/en/payments/business/interac-e-transfer-business-request-money/
- BMO Developer Portal FAQ (Instant Payments, onboarding, OAuth, Sandbox/Production et statuts) : https://developer.bmo.com/api/commercial/faq
- QuickBooks Canada Payments : https://quickbooks.intuit.com/ca/payments/
- QuickBooks Canada — payment methods on an invoice, including Interac e-Transfer instructions : https://quickbooks.intuit.com/ca/resources/invoicing/what-is-included-on-an-invoice/
- FreshBooks — bank reconciliation : https://support.freshbooks.com/hc/en-us/articles/360020333092-What-is-bank-reconciliation
- Zoho Books Canada — integrations/payment gateways : https://www.zoho.com/ca/books/help/settings/integrations.html

Les pages ont été relues comme documentation publique, sans compte fournisseur, consentement bancaire, accès Sandbox/Production ni transaction.


## Revalidation concurrentielle Canada — 14 décembre 2026

Cette revalidation utilise les pages d'aide officielles accessibles aujourd'hui. Elle corrige toute lecture trop large des méthodes de paiement : une fonction de paiement bancaire ou une instruction manuelle Interac n'est pas une intégration Interac Business Request Money.

### Interac — disponibilité dépendante de la banque

Interac Business Request Money est présenté comme une API de collecte intégrable à un site Web, une application, un QR code ou une facture. Interac indique que l'activation se fait par l'intermédiaire d'une institution financière participante et demande à l'entreprise de contacter sa banque. La liste officielle consultée nomme BMO, CIBC, DC Bank, Peoples Trust et Scotiabank. Cela confirme un rail potentiel, pas l'accès de Facturations ni une autorisation bancaire.

### BMO — API Instant Payments

Le portail BMO indique que les clients Online Banking for Business peuvent connecter leurs comptes et créer des paiements via ses API. Le portail donne accès au Sandbox, à une demande d'accès Pre-Production, puis à une demande distincte Production; les API utilisent OAuth 2.0. Pour Instant Payments Interac, les statuts documentés sont ACTC (validation technique/d'affaires initiale), ACSP (règlement en cours) et ACCC (crédit complété côté bénéficiaire). ACTC et ACSP ne sont pas des preuves de règlement bénéficiaire. BMO précise que les Interac e-Transfers sont finaux et irrévocables, avec des exceptions décrites notamment pour fonds mal dirigés, fraude et enquêtes AML. Ce rail BMO reste distinct de Business Request Money.

### QuickBooks Online Canada

La page officielle QuickBooks Canada indique que les bank payments peuvent être acceptés directement depuis une facture; l'article consulté mentionne des frais de 1 % par transaction, un plafond de 100 000 $ par transaction, une inscription QuickBooks Payments/merchant services et une approbation préalable pour accepter les paiements par carte. Les fonds arrivent généralement au compte bancaire en 3 à 4 jours ouvrables; les paiements traités sont catégorisés dans les livres. Cette page confirme une fonctionnalité de bank payments, mais ne démontre pas une intégration à l'API Interac Business Request Money. Ne pas confondre une instruction manuelle d'e-Transfer sur une facture avec une preuve de webhook ou de statut bancaire vérifié.

### FreshBooks Canada

La documentation FreshBooks confirme le rapprochement bancaire par connexion bancaire ou import CSV manuel. Elle permet de rapprocher les paiements de facture et les dépenses, et de classer certains mouvements comme transferts, capitaux propres ou remboursements de dépenses. Les entrées d'argent qui ne passent pas par les paiements en ligne doivent être ajoutées manuellement. Le rapprochement bancaire est limité aux essais et aux forfaits Plus, Premium et Select. Cela confirme la profondeur du workflow comptable, mais pas une API Interac de règlement bénéficiaire.

### Zoho Books Canada

La page d'intégrations canadienne énumère plusieurs passerelles en ligne, dont Stripe, Authorize.Net, PayPal, Braintree, CSG Forte et GoCardless; Payflow Pro et Payments Pro y sont indiqués comme dépréciés / réservés aux utilisateurs existants. La documentation bancaire Zoho décrit l'import de relevés, les règles de catégorisation et le rapprochement. Aucune passerelle Interac dédiée n'apparaît dans les pages d'aide canadiennes consultées; cela ne prouve pas qu'aucun partenaire bancaire tiers ne puisse être configuré.

### Écart actuel et différenciation réaliste

Sur main SHA f5d6f0302686dcbcd67dbb57a150359bf9735703, Facturations possède l'import bancaire CSV/OFX et un rapprochement OWNER limité aux débits négatifs associés à des dépenses approuvées. Le crédit entrant reste une preuve bancaire/candidate, pas un paiement de facture. Le registre de preuves fournisseur est lié au webhook Stripe signé; aucun adaptateur Interac vérifié n'est attesté.

Les concurrents ont l'avantage de parcours prêts à l'emploi (facture → paiement → rapprochement/rapports). Facturations peut se différencier par les approbations explicites OWNER, l'isolation multi-tenant, l'idempotence et la preuve bancaire vérifiée — mais uniquement après onboarding bancaire, contrat/API, Sandbox, statut terminal documenté et tests PostgreSQL isolés. La suite de tests actuelle ne doit pas être présentée comme une intégration fournisseur.

### Sources officielles consultées le 14 décembre 2026

- Interac — Business Request Money : https://www.interac.ca/en/payments/business/interac-e-transfer-business-request-money/
- Interac Innovation Hub — Business Request Money API : https://innovation.interac.ca/solution/business-request-money/
- BMO Developer Portal — FAQ, OAuth, Sandbox, Pre-Production, Production et Instant Payments : https://developer.bmo.com/api/commercial/faq
- BMO Developer Portal — Instant Payments : https://developer.bmo.com/api/commercial/doc/payments
- QuickBooks Canada — Accept bank payments in QuickBooks Online : https://quickbooks.intuit.com/learn-support/en-ca/help-article/payment-processing/using-bank-payments/L3bTMIk0B_CA_en_CA
- FreshBooks — What is bank reconciliation? : https://support.freshbooks.com/hc/en-us/articles/360020333092-What-is-bank-reconciliation
- Zoho Books Canada — Integrations : https://www.zoho.com/ca/books/help/settings/integrations.html

Aucun compte fournisseur n'a été créé, aucun formulaire d'accès soumis, aucun courriel envoyé, aucun paiement ou essai payant réalisé.



## Revalidation officielle — 14 décembre 2026 (complément)

Cette vérification distingue l'acceptation manuelle d'un e-Transfer d'une intégration de paiement bancaire/API :

- **Interac Business Request Money** : Interac décrit une API de collecte intégrable Web/mobile/QR, mais l'activation passe par une institution participante. La page officielle consultée liste BMO, CIBC, DC Bank, Peoples Trust et Scotiabank. Cela ne prouve pas que Facturations a un contrat ou accès.
- **BMO Instant Payments** : le portail documente l'accès Sandbox, une demande Pre-Production et une demande Production distinctes, ainsi que les statuts ACTC, ACSP et ACCC. Pour Interac, ACCC est le crédit bénéficiaire complété; ACTC/ACSP ne sont pas terminaux. BMO qualifie les e-Transfers d'irrévocables, sous exceptions documentées. Ne pas supposer une API de remboursement.
- **QuickBooks Online Canada** : les Bank Payments permettent au client de payer depuis une facture avec rapprochement automatique après inscription/approbation QuickBooks Payments. La FAQ indique qu'une annulation nécessite de contacter le support; après dépôt, le client peut être remboursé, et un remboursement de paiement bancaire est une transaction séparée. Un article QuickBooks distinct décrit l'e-Transfer Interac comme méthode que le marchand peut communiquer sur une facture; ce n'est pas la preuve d'un webhook Interac Business Request Money.
- **FreshBooks** : rapprochement par connexion bancaire ou import CSV; les entrées d'argent hors paiements en ligne doivent être ajoutées manuellement. Les remboursements complets/partiels ont un workflow distinct et l'état de facture ne change qu'après traitement.
- **Zoho Books Canada** : propose bank feeds, import CSV/TSV/XLS/OFX/QIF/CAMT.053, règles et rapprochement; sa documentation canadienne liste les passerelles de paiement sans présenter Interac Business Request Money comme rail intégré. Cette absence documentaire n'exclut pas un partenaire bancaire tiers.
- **Lecture produit** : QuickBooks a un parcours de bank payments directement depuis facture; FreshBooks et Zoho ont des workflows de rapprochement mûrs. Facturations ne peut prétendre à un rail Interac intégré tant que contrat, sandbox, provenance, statut terminal, refund semantics et test PostgreSQL isolé ne sont pas certifiés.

Sources officielles consultées :
- Interac Business Request Money : https://www.interac.ca/en/payments/business/interac-e-transfer-business-request-money/
- Interac Innovation Hub : https://innovation.interac.ca/solution/business-request-money/
- BMO FAQ : https://developer.bmo.com/api/commercial/faq
- BMO Instant Payments : https://developer.bmo.com/api/commercial/doc/payments
- QuickBooks Canada Bank Payments FAQ : https://quickbooks.intuit.com/learn-support/en-ca/help-article/payment-processing/bank-payments-frequently-asked-questions-merchants/L55srrqIv_CA_en_CA
- FreshBooks bank reconciliation : https://support.freshbooks.com/hc/en-us/articles/360020333092-What-is-bank-reconciliation
- FreshBooks refund guidance : https://support.freshbooks.com/hc/en-us/articles/115011722588-How-do-I-refund-a-payment
- Zoho Books Canada reconciliation : https://www.zoho.com/ca/books/help/banking/reconciliation.html
- Zoho Books Canada integrations : https://www.zoho.com/ca/books/help/settings/integrations.html

Aucun compte fournisseur n'a été créé, aucun formulaire soumis, aucun courriel envoyé, aucun paiement/remboursement ou essai payant réalisé.
