# Import bancaire et rapprochement — incrément technique

- Import CSV seulement, via le parseur strict déjà fusionné sur main.
- Le store OWNER src/bank-import-store.js persiste les lots et lignes normalisées dans les tables 054, scoped par business.
- Le CSV brut n'est pas conservé; seule son empreinte SHA-256 est conservée pour idempotence.
- Une nouvelle tentative du même fichier dans la même entreprise retourne le lot existant.
- Rapprochement manuel uniquement : dépense déjà approuvée OWNER, transaction de débit, montant exact, date dans les cinq jours et preuve textuelle fournisseur. Aucune suggestion ne déclenche une écriture.
- Les imports, lignes et rapprochements sont append-only. Aucun ledger posting ni aucune écriture de journal.
- Interface web, rapports et format OFX non livrés dans cet incrément.
- Migration 054 est proposée et verrouillée par SHA; elle n'est pas appliquée à la base de production.
