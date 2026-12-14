# Facturations / Interac — audit indépendant de finalisation

Date : 14 décembre 2026 (HNE)  
Dépôt : [takatakca/Facturations](https://github.com/takatakca/Facturations)  
Production cible : https://facturations.bolon.ca

## 1. Résumé de décision

**NOT FINALIZED / NOT LIVE-CERTIFIED — NO-GO.** La CI du code et des tests synthétiques est distincte de la disponibilité réelle, du SHA servi, de la base PostgreSQL dédiée, du compte OWNER/MFA et des paiements. Aucune déclaration 100 % LIVE n'est justifiée.

Cette passe est restée en lecture seule pour la production. Aucun déploiement, redémarrage, migration, écriture DB réelle, changement DNS/secret, paiement, remboursement, émission de facture, courriel, achat, reset ou déconnexion n'a été effectué.

## 2. GitHub — preuves exactes

- `main` : `f5d6f0302686dcbcd67dbb57a150359bf9735703` (merge #301).
- Quatre workflows push sur ce SHA/main : SUCCESS — runtime DB least privilege (49017202664), Chromium MFA/PostgreSQL (49017202705), Chromium editor smoke (49017202665), Wave connector/draft tests (49017202697). CI ne prouve pas le déploiement.
- PR #315 : OPEN/DRAFT, HEAD `bf3d755b2239e4e3e5cb83af3c76c187b362c480`. 4/4 workflows pull_request et 4/4 push SUCCESS sur ce HEAD. Node 20/22, `npm run check`, `npm test`, verrou des migrations et sauvegarde/restauration PostgreSQL jetable SUCCESS. PR de tests seulement; aucune fusion.
- PR #313 : guide TLS/Coolify, OPEN/DRAFT. PR #314 : diagnostic de route de sonde, OPEN/DRAFT. Les workflows de régression de #314 sont verts, mais son job de sonde publique est SKIPPED en pull_request; ne pas présenter ce job comme une preuve LIVE.
- PR #316 : présente note documentaire, OPEN/DRAFT. Elle met à jour WORKLOG, PROJECT_STATUS, la revue concurrentielle et ce rapport; aucun changement d'exécution.

## 3. Production — preuve et limite

Dernière sonde planifiée connue sur le SHA de main : [run 49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800), [job 151379199132](https://github.com/takatakca/Facturations/actions/runs/49207464800/job/151379199132), lancé le 14 décembre à 03:45:20Z. Le job a échoué avec :

`PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=HTTP_503`

Le journal ne nomme pas la route en échec et ne fournit pas de cause. Il ne permet pas d'accuser Coolify, le proxy, DNS, PostgreSQL, une variable ou le certificat. Ne pas redéployer ou modifier les variables à partir du seul 503.

Les GET du lecteur Web vers la racine, `/health` et `/ready` sont « not accessible via this tool » : aucun code HTTP, TLS ou SHA servi n'a été reçu. Ce constat n'est ni un nouveau 503 ni une preuve de panne DNS. Pas d'accès opérateur Coolify/DB dans cette passe.

Non certifié : identité de ressource, domaine/Host/SNI, proxy, image/digest/SHA actif, dernier déploiement, logs, TLS courant, PostgreSQL dédié, migrations réelles 001–060, privilèges runtime, backup chiffré + restauration, coffre privé de reçus, OWNER/MFA, isolation E2E, PDF/client, SMTP, Stripe et monitoring.

## 4. Interac — constat dans le code

Le chemin de preuve fournisseur vérifié relu dans main est le webhook Stripe signé (migration 046). Aucun adaptateur/webhook Interac vérifié ni contrat/API bancaire autorisé n'a été trouvé dans le dépôt.

Le store d'import bancaire accepte CSV/OFX et persiste des lignes CAD. Le rapprochement est OWNER-only et ne traite que les débits négatifs associés à des dépenses approuvées. Les crédits entrants ne sont pas rapprochés à des factures par ce flux. Par conséquent, ni import CSV/OFX, ni courriel de notification, ni capture d'écran, ni référence saisie manuellement ne constitue seul une preuve d'encaissement et ne doit faire passer une facture à `PAID`.

### Rails officiels possibles — à ne pas confondre

**Interac e-Transfer Business Request Money** : Interac décrit l'intégration dans un site Web, une application, un QR code ou une facture. L'activation se fait par l'intermédiaire d'une institution financière participante; la page officielle consultée nomme BMO, CIBC, DC Bank, Peoples Trust et Scotiabank. L'entreprise doit contacter sa banque pour obtenir l'accès et les modalités.

**BMO Instant Payments API** : si BMO est l'institution bancaire retenue, le portail développeur BMO décrit une API Instant Payments réglée via Interac, avec OAuth 2.0, Sandbox, demande de préproduction et demande distincte d'accès Production. Pour ce flux BMO, `ACTC` signifie validation initiale réussie, `ACSP` signifie règlement en cours et `ACCC` signifie crédit complété côté bénéficiaire. Seul `ACCC` est le statut terminal Interac documenté. Ce flux API BMO ne doit pas être assimilé sans vérification contractuelle à Business Request Money.

Aucun mandat bancaire, contrat de participation, accès Sandbox/Production, consentement, identifiant d'application ou secret autorisé pour Facturations n'est attesté. Aucun appel bancaire ni transaction n'a été fait.

### Critères d'acceptation avant un adaptateur

1. Source serveur authentifiée et contrat bancaire autorisé; schéma d'événements officiel.
2. Identifiant de transaction stable et identifiant d'événement; idempotence et rejeu, y compris doublon importé par un autre lot.
3. Montant CAD en centimes; correspondance exacte entreprise + facture + montant + devise.
4. Reconnaissance seulement sur le statut final documenté par le fournisseur (BMO Interac : ACCC); ACTC/ACSP ne sont pas PAID.
5. Paiements partiels, trop-perçus/crédits client, paiements sans facture, remboursements/contre-écritures et événements en concurrence.
6. Journal append-only, contrôle OWNER, isolation tenant, reprise après interruption et audit comptable/fiscal.
7. Tests synthétiques sur PostgreSQL isolé avant homologation; aucun essai réel sans approbation spécifique.

## 5. Concurrence — constat du 14 décembre

- **QuickBooks Canada** : factures payables en ligne par carte, Apple Pay ou bank payment, avec enregistrement et rapprochement automatiques; Interac e-Transfer peut aussi être indiqué séparément sur la facture comme méthode de paiement manuelle. Ce n'est pas une preuve d'intégration Business Request Money.
- **FreshBooks Canada** : rapprochement via connexion bancaire ou import CSV; associe les paiements de factures et autres écritures, mais les entrées d'argent non traitées par paiements en ligne doivent être ajoutées manuellement.
- **Zoho Books Canada** : la page officielle des intégrations consultée liste des passerelles comme Stripe, Authorize.Net, PayPal et Payflow Pro selon pays; aucune passerelle Interac dédiée n'y est nommée.
- La revue détaillée et les liens sources sont ajoutés à [COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md](COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md).

## 6. Prochaines actions — sans contournement

1. **Opérateur** — inspection READ-ONLY de la seule ressource Facturations dans Coolify : identité, domaine/Host/SNI, proxy, conteneur/healthcheck, image/digest/SHA, événements et logs expurgés.
2. **Opérateur** — prouver la base dédiée, TLS `verify-full`, registre réel 001–060, `check:runtime-db`, backup chiffré et restauration isolée. Aucune migration réelle sans autorisation distincte.
3. **Propriétaire** — confirmer l'institution financière et le rail choisi (Business Request Money ou API Instant Payments), obtenir mandat, onboarding, documentation des statuts, Sandbox et accès Production.
4. **Ingénierie** — construire l'adaptateur seulement après réception des documents bancaires; tests PostgreSQL synthétiques, statut final strict, idempotence, partials et reversals.
5. **Propriétaire / comptable / juriste** — approuver les règles de comptabilisation, frais, taxes, remboursements, confidentialité/Loi 25 et parcours client.
6. **Certification LIVE** — OWNER/MFA réel, isolation, PDF/client, sauvegarde/restauration, SMTP de contrôle autorisé, paiements uniquement après approbation séparée et monitoring.

## 7. Sources officielles consultées

- Interac Business Request Money : https://www.interac.ca/en/payments/business/interac-e-transfer-business-request-money/
- BMO Developer Portal FAQ : https://developer.bmo.com/api/commercial/faq
- QuickBooks Canada Payments : https://quickbooks.intuit.com/ca/payments/
- QuickBooks Canada — methods accepted on invoices : https://quickbooks.intuit.com/ca/resources/invoicing/what-is-included-on-an-invoice/
- FreshBooks — bank reconciliation : https://support.freshbooks.com/hc/en-us/articles/360020333092-What-is-bank-reconciliation
- Zoho Books Canada — integrations : https://www.zoho.com/ca/books/help/settings/integrations.html

