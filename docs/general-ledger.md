# Grand livre double entrée — migration 056

- Plan comptable isolé par business, code unique, types ASSET / LIABILITY / EQUITY / REVENUE / EXPENSE, solde normal calculé.
- Journal d'écritures CAD avec lignes débit/crédit; un événement append-only publie l'écriture. Le trigger PostgreSQL impose au moins deux lignes, total débit = total crédit, débit d'un compte EXPENSE et crédit d'un compte ASSET/LIABILITY.
- Le trigger vérifie aussi que la source est une dépense existante approuvée OWNER, que la date et le total correspondent, et que l'auteur est un OWNER actif et vérifié. Une fois publiée, aucune ligne supplémentaire n'est acceptée.
- Store et UI OWNER : créer un compte, sélectionner une dépense approuvée, choisir le compte de dépense et la contrepartie, puis confirmer explicitement POST_APPROVED_EXPENSE. Aucun posting automatique.
- Rapports calculés seulement à partir des écritures publiées : balance de vérification, état des résultats, bilan et résultat net. Montants CAD en cents entiers.
- Limites : source EXPENSE uniquement; pas encore de posting de factures/revenus, paiements, écritures d'ouverture, clôture, export fiscal, audit CPA ni intégration externe. Aucun email ou paiement.
- Migration 056 est proposée dans PR #229, non fusionnée et non appliquée à la production.
