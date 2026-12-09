# Import bancaire et rapprochement — incrément technique

- Import CSV seulement, via le parseur strict déjà fusionné sur main.
- Le store OWNER src/bank-import-store.js persiste les lots et lignes normalisées dans les tables 054, scoped par business.
- Le CSV brut n'est pas conservé; seule son empreinte SHA-256 est conservée pour idempotence.
- Une nouvelle tentative du même fichier dans la même entreprise retourne le lot existant.
- Rapprochement manuel uniquement : dépense déjà approuvée OWNER, transaction de débit, montant exact, date dans les cinq jours et preuve textuelle fournisseur. Aucune suggestion ne déclenche une écriture.
- Les imports, lignes et rapprochements sont append-only. Aucun ledger posting ni aucune écriture de journal.
- Interface web, rapports et format OFX non livrés dans cet incrément.
- Migration 054 est proposée et verrouillée par SHA; elle n'est pas appliquée à la base de production.


## Garde SQL de rapprochement (migration 055)

Une garde PostgreSQL indépendante de l'application exige que la transaction bancaire soit un débit, que son montant absolu corresponde au total de la dépense et que la dépense possède déjà une décision OWNER APPROVED_FOR_ENTRY_REVIEW. Le code applicatif ajoute la fenêtre de date et la preuve fournisseur. Aucun rapprochement non approuvé ni écriture comptable ne peut être ajouté via le rôle runtime sans passer le trigger.
