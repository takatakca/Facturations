# Reçus et dépenses (issue #187) — préparation (2026-12-08)

**Statut : préparation, aucune migration, aucune route, aucun stockage.** Base : main `fe6233c`. Ce document ne prétend pas que le parcours existe ; l'audit le classe « non livré ». Le précontrôle local existant (`src/receipt-evidence-preflight.js`, #186) ne reçoit, ne stocke ni n'interprète rien.

## 1. Ce qui est fait dans ce lot (règles pures, testées)
`src/expense-draft.js` — sans base, sans OCR, sans écriture comptable :
- brouillon de dépense : date valide, fournisseur borné, CAD seulement, montants en cents entiers, TPS/TVQ seulement (au plus une de chaque), `sous-total + taxes = total` obligatoire ;
- écart entre une taxe saisie et le taux légal (TPS 5 %, TVQ 9,975 %) = **avertissement** pour le relecteur (le fournisseur peut arrondir), jamais une règle comptable ;
- approbation : OWNER de la même entreprise, tous les champs confirmés explicitement (même si la source est une suggestion OCR), avertissements reconnus ; le résultat est « approuvé pour revue d'écriture », **jamais** une écriture (`booked:false`, `ledgerEntry:null`) ;
- doublons : même fichier (empreinte déjà par entreprise) = dur ; même fournisseur + date + total = souple ; jamais entre entreprises ;
- proposition de rapprochement bancaire : jamais sur le montant seul (montant égal + date à 5 jours + un mot du fournisseur) ; ce n'est qu'une suggestion à confirmer, jamais une fusion.

## 2. Schéma proposé (À REVOIR — ce n'est pas un fichier de migration)
Tables append-only par entreprise, clé `business_id` partout, aucun contenu de reçu dans les journaux :
- `receipt_files` : id, business_id, sha256, fingerprint (unique par business_id), mime, taille, clé d'objet privé chiffré, reçu_par, reçu_le ;
- `expense_drafts` (révisions) : id, business_id, receipt_file_id, révision, source (`MANUAL_ENTRY`|`OCR_SUGGESTION`), champs du brouillon, avertissements, statut, créé_par ;
- `expense_reviews` : id, draft révision, relecteur (OWNER), champs confirmés, avertissements reconnus, horodatage ;
- `bank_import_batches` / `bank_lines` : lot importé (CSV/OFX), lignes en cents, empreinte de ligne unique par business_id ;
- `bank_match_suggestions` : ligne, dépense, état (suggéré, confirmé, rejeté), confirmé_par.
Numéro de migration : **à coordonner** (dernière verrouillée : 051 ; 052 est réservé au registre d'incidents, revue propriétaire). Ne jamais renuméroter ni réécrire une migration verrouillée.

## 3. Non fait (dépend de décisions ou de preuves)
- Réception HTTP privée (auth OWNER, `business_id`, quotas), stockage chiffré, inspection antivirus/contenu, OCR avec revue humaine : exigent une revue de sécurité et de confidentialité, et l'accord du propriétaire pour tout service externe ou payant.
- Import CSV/OFX réel et rapprochement : données bancaires privées, jamais dans GitHub ou Drive.
- Écriture comptable en partie double : hors lot ; validation fiscale/comptable requise.
- Aucun test avec de vraies pièces ; valeurs de test en `example.test` / synthétiques.

## 4. Décisions du propriétaire
Numéro de migration et revue du schéma ; choix du stockage chiffré ; OCR (local ou fournisseur, avec revue de confidentialité et accord de coût) ; format d'import bancaire à supporter en premier.

## 5. Avancement 2026-12-08 (deuxième lot — PR isolée)
- **Schéma proposé, testé sur PostgreSQL local jetable** : `db-proposed/053_receipts_expenses.sql` (reçus, brouillons de dépense, revues ; historique immuable, unicité par entreprise, clé étrangère par entreprise, somme sous-total + taxes = total). **Volontairement hors de `db/`** : le verrou (`npm run check:migrations`) exige une numérotation continue et **aucune 052 n'existe** (réservée au registre d'incidents, revue propriétaire). Pour verrouiller 053 il faut décider : combler 052 d'abord, ou prendre 052 pour ce schéma. Les tables bancaires restent hors de ce lot.
- **Stockage chiffré** : `src/receipt-vault.js` (AES-256-GCM, nonce aléatoire, entreprise et empreinte authentifiées, nom d'objet opaque, jamais d'écrasement, rotation de clés). La clé vient de l'environnement privé de l'opérateur ; rien n'est branché, aucune route.
- **OCR local** : `src/receipt-ocr.js` (binaire local `tesseract` / `pdftotext`, sans réseau, sans shell, délai et sortie bornés). Résultat = suggestion à relire, jamais approuvée ni comptabilisée ; dates ambiguës non devinées ; texte du reçu traité comme donnée. `tesseract` n'est **pas** installé dans cet environnement : testé avec un exécuteur simulé seulement ; aucune dépendance npm ajoutée.
- **Toujours non fait** : réception HTTP privée (OWNER, quotas, antivirus), branchement du coffre et de la base, installation de tesseract sur l'hôte, import bancaire HTTP, rapprochement, partie double.

## 6. Mise à jour (décision Taktak) : migration 053 verrouillée
052 (registre d'incidents) est créée en premier ; **053 (reçus/dépenses) est verrouillée par-dessus, sans renumérotation** : `db/053_receipts_expenses.sql`, verrou 001–053, droits runtime SELECT + INSERT (jamais UPDATE/DELETE ; historique immuable). Le fichier provisoire `db-proposed/` n'existe plus. Les tables bancaires restent hors de cette migration. `ops:prepare-db` (53/53) reste une action de l'opérateur.
