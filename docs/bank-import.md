# Import bancaire et rapprochement — état de l'incrément

## Interface OWNER

Page privée : /internal/banking. Accessible uniquement à OWNER authentifié de l'entreprise configurée, avec session DB active, protection CSRF HMAC, POST same-origin HTTPS, cache privé no-store et validation des champs. L'import CSV se fait en collant le contenu du relevé dans le formulaire. Aucun fichier brut ni donnée bancaire brute n'est archivé.

## Import persistant

Le parseur CSV strict de main accepte les colonnes date, description et amount ou debit+credit. Le store impose la portée business, limite l'entrée à 2 Mio, normalise les montants en centimes CAD, neutralise les formules de tableur, ignore les montants nuls et persiste un lot et les transactions normalisées. SHA-256 du contenu pour idempotence; réimport identique dans la même entreprise retourne le lot existant. L'import n'appelle aucun fournisseur bancaire et ne se connecte pas à un compte bancaire.

## Rapprochement

Page OWNER liste les transactions non rapprochées et les dépenses ayant reçu une décision OWNER APPROVED_FOR_ENTRY_REVIEW. La sélection manuelle n'est proposée que si la transaction est un débit, le montant exact correspond, la date est dans une fenêtre de cinq jours et un mot fournisseur commun est présent. Le store refait les contrôles avant écriture. Migration 055 ajoute un trigger PostgreSQL qui impose au minimum débit + montant exact + dépense approuvée, même si le store applicatif est contourné. Les lots, lignes et rapprochements sont append-only, uniques par entreprise et sans effacement.

## Limites

- CSV ou OFX collé (1.x SGML et 2.x XML, CAD seulement; autre devise ou devise absente refusée; converti en CSV strict par `src/bank-ofx-import.js` puis validé par le même parseur; le lot reste enregistré avec `source_format` = CSV car la migration 054 est verrouillée). Pas de connexion bancaire automatisée.
- Aucun rapprochement automatique et aucun appariement fondé sur le montant seul.
- Aucun posting dans le grand livre : le rapprochement est une preuve de concordance, pas une écriture comptable.
- Aucun paiement, facture, remboursement, courriel ou export externe.
- Les migrations 054/055 sont fusionnées (verrou d'intégrité 001-060); leur application en production n'est pas prouvée.
