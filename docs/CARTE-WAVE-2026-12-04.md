# CARTE WAVE — relevé complet du compte Groupe Takatak INC (2026-12-04)

Relevé en lecture seule du compte Wave du propriétaire (connexion Google
takatak.ca@gmail.com), fait le 2026-12-04 par Taktak. **Rien n'a été créé,
modifié, envoyé ni payé.** Ce document est la référence de construction pour
notre application maison (voir DECISION-APP-MAISON-2026-12-04.md et
SPEC-PARITE-WAVE.md) : le dashboard et les écrans ci-dessous sont la cible
à reproduire.

## Compte
- Entreprise active : **Groupe Takatak INC** (par défaut) ; autre : Personal.
- Plan STARTER ; devise CAD ($) ; fuseau America/Toronto.
- Deux interfaces coexistent chez Wave : nouvelle (next.waveapps.com) et
  classique (accounting.waveapps.com — Produits, formulaire Bills, Vendors).

## Navigation (barre latérale)
Dashboard ; **Sales & Payments** (Estimates, Invoices, Payments, Recurring
Invoices, Checkouts, Customer Statements, Customers, Products & Services) ;
**Purchases** (Bills, Vendors, Products & Services, Receipts) ;
**Receipts** ; **Accounting** (Transactions, Tags, Chart of Accounts,
Hire a Bookkeeper) ; **Banking** (Connected Accounts, Payouts, Business
Banking, Insurance, Lending) ; **Payroll** ; **Reports** ; Wave Advisors ;
Perks. Barre du haut : logo, aide (?), sélecteur d'entreprise, boutons
« Create new », recherche.

## Dashboard (écran d'accueil) — widgets dans l'ordre
1. Salutation + actions rapides (2×2) : Create estimate, Create invoice,
   Add transaction, Add bill. Section « Insights for you » (Customize).
2. **Overdue invoices and bills** : factures en retard (aperçu + View all) ;
   factures fournisseurs en retard.
3. **Cash flow** : graphique 12 mois, base de caisse (payé), entrées (plein)
   vs variation nette (hachuré), lien View report.
4. **Connected accounts** : comptes bancaires/cartes connectés (vide ici).
5. **Profit and loss** : graphique 12 mois, revenus (plein) vs dépenses
   (hachuré), base d'exercice, View report.
6. **Expenses breakdown** : répartition des dépenses, année fiscale courante.
7. **Net income** : tableau comparatif année précédente vs courante
   (Income / Expense / Net Income).
8. **Payable and owing** : vieillissement des recevables (À venir, 1–30,
   31–60, 61–90, >90 jours) et des payables (mêmes tranches).

État du compte au relevé : 295 factures impayées, **101 483,94 $ en retard**,
délai moyen de paiement 183 jours ; 7 factures récurrentes actives.

## Ventes
- **Invoices** : onglets Unpaid / Drafts ; statistiques d'en-tête (en retard,
  dû sous 30 jours, délai moyen) ; filtres (recherche, client, statut,
  dates) ; colonnes Status, Customer, Number, Due date, Balance.
- **Nouvelle facture** : nº prérempli (format 100-00001-XXXXXX), client,
  nº P.O./S.O., dates facture/échéance + termes (On Receipt, etc.), lignes
  (Items / Quantity / Price / Amount), rabais, sous-total, total, montant dû,
  notes/termes, section en-tête (adresse, titre, résumé, logo), pied de page,
  pièces jointes (max 20 Mo), aperçu (Preview), Save and continue.
- **Estimates** : liste + création, conversion en facture.
- **Recurring Invoices** : colonnes Status, Customer, Schedule, Previous
  invoice, Next invoice, Invoice amount.
- **Payments** : solde « Available for Instant Payout », onglets
  Payments / Refunds, colonnes Status, Method, Date, Customer, Amount.
- **Checkouts** : liens de paiement en ligne (Type, Customer, Date,
  Checkout ID, Total, Share).
- **Customer Statements** : relevés clients (factures impayées).
- **Customers** : colonnes Name, Contact, Total, Overdue amount ; formulaire
  complet (contact principal, adresse, termes de paiement, devise, mode de
  paiement par défaut, notes internes, pièces jointes) ; import/export.
- **Products & Services** : Name, Price, Taxes, Description (achat/vente).

## Achats
- **Bills** : formulaire fournisseur, nº de facture, dates, lignes
  (Item, Account [catégorie de dépense], Amount, Taxes), rabais, total,
  « You will pay », compte de paiement.
- **Vendors** : liste + import.
- **Receipts** : numérisation de reçus (abonnement requis chez Wave —
  chez nous : inclus, téléversement + catégorisation).

## Comptabilité
- **Transactions** : liste tous comptes, bascule Reconciliation, import,
  Add transaction ; chaque ligne : montant, description, compte, catégorie,
  date, icônes reçu/coché.
- **Chart of Accounts** : onglets Assets (5), Liabilities & Credit Cards (6),
  Income (4), Expenses (28), Equity (2) ; groupes incluant Sales Taxes
  (TPS, TVQ, PROCESSING FEES), Accounts Receivable/Payable, Shareholder Loan.
- **Reports (13)** : Profit & Loss, Balance Sheet, Cash Flow ; Sales Tax
  Report ; Tag Comparison ; Income by Customer, Aged Receivables, Customer
  Credits ; Purchases by Vendor, Aged Payables ; Account Balances, Trial
  Balance, Account Transactions (General Ledger).
- **Sales Tax Report** : par taxe — ventes assujetties, taxe sur ventes,
  achats, taxe nette due ; paiements et soldes dus par taxe.

## Taxes configurées dans le compte Wave — ⚠️ ÉCART À TRANCHER
Wave affiche **« TPS 9,975 % » et « TVQ 5 % »** (+ « CREDITCARD 5 % » pour
les frais de traitement). Les taux légaux sont l'inverse (TPS 5 %,
TVQ 9,975 %) : les étiquettes du compte Wave semblent **inversées**.
**Ne pas copier cet écart dans notre application** : notre app utilise les
taux légaux et les comptes Quadro officiels (siège RT0001/TQ0002, Somerled
RT0002/TQ0003, paires par marque). La migration des données Wave devra
cartographier les taxes en conséquence.

## Banque / Paie / Réglages
- **Connected Accounts** : connexion bancaire via Plaid (aucun compte
  connecté dans ce compte).
- **Payouts** : versements des paiements en ligne.
- **Payroll : NON DISPONIBLE AU QUÉBEC chez Wave** (« Payroll is not
  available in Quebec at this time ») — la parité n'exige donc pas de paie
  pour le Québec ; notre phase paie reste séparée.
- **Business Banking / Insurance / Lending** : pages partenaires (Loop,
  Zensurance, Boundless) — hors parité.
- **Réglages** : utilisateurs et rôles (Admin, Editor, Viewer, Tax Pro
  view-only), entreprises (créer/basculer), fiche entreprise (adresse,
  type, fuseau, devise), intégrations.

## Limites du relevé
Pages de détail d'une facture non ouvertes (viewport étroit) ; sections
repliables du formulaire de facture (en-tête/logo, pied de page) non
dépliées ; page Intégrations non ouverte. Le reste est complet.

— Taktak, 2026-12-04
