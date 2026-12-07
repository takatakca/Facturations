# Émission native (migration 048)

**Statut : implémenté et testé sur base jetable (rôle propriétaire), câblé à la révision propriétaire (voir « Parcours navigateur »). Fournisseur renommé `FACTURATIONS` (migration 050) ; émission sous le rôle runtime débloquée par l'option C (migration 051). Aucune facture réelle émise, aucun courriel, aucun paiement.**

## Provenance — reconstruction
Le patch d'origine « lot 2 » (`db/048_native_issuance.sql`, 3059 octets, git blob `1463dc77…`) est introuvable (ni Drive, ni historique). Cette migration est une **reconstruction** d'après la spécification : 4073 octets, git blob `4b790df427826bd53a8d0b3ebcba72777223ba63`. Elle n'est **pas identique** à l'original ; le verrou et le patch du lot 3 (049, SMTP) devront être rebasés et re-verrouillés après 048.

## Contenu
- Les trois contraintes `provider` (autorisations, tentatives, factures émises) acceptent `'WAVE'` et `'FACTURATIONS'` (migration 050 ; `'NATIVE'` avant).
- `facturations_native_invoice_numbers` : registre append-only, numérotation **sans trou par entreprise** (`FAC-<n>`), verrou consultatif transactionnel, lié à une tentative FACTURATIONS `IN_PROGRESS`.
- Garde sur `facturations_issued_invoices` : le numéro d'une facture FACTURATIONS doit correspondre au registre et `provider_invoice_id = 'facturations-'||attempt_id` (migration 050).

## Module `src/native-invoice-issuance.js`
`issue({authorizationId})` en trois transactions courtes, reprenables et idempotentes (A : tentative PREPARED ; B : IN_PROGRESS ; C : numéro, CONFIRMED, registre, PDF officiel). `issueAndArchive` lie ensuite le profil émetteur et matérialise le PDF qualifié. Résultat : `issued:true`, `deliveryAuthorized:false`, `emailed:false`, `paymentTaken:false`.

## Parcours navigateur (propriétaire seulement)
Sur `/internal/review/<brouillon>/authorize-issuance` : si un profil émetteur vérifié existe et qu'aucune autorisation n'est enregistrée, la page offre « Émettre la facture » (`POST …/native`, CSRF distinct `facturations-native-issue-v1:`, même origine, case de reconfirmation du destinataire et du total). Une fois émise, la page affiche le numéro (`FAC-n`), l'empreinte SHA-256 du PDF archivé et un lien `GET …/pdf` (téléchargement privé, propriétaire). Le formulaire d'autorisation Wave historique est inchangé. Un brouillon déjà autorisé pour WAVE refuse l'émission native (409). Fournisseur retenu : **`FACTURATIONS`** (décision propriétaire 2026-12-06, migration 050 ; `NATIVE` était le nom de la reconstruction 048).
Test : `tests/native-browser-issuance.integration.test.js` (CSRF, origine, méthodes, concurrence, aucune émission sur refus, isolement inter-entreprise, session révoquée).

## Envoi SMTP (lot 3, migration 049)
Voir `docs/livraison-smtp.md`. Le formulaire d'envoi apparaît sous la facture émise lorsque `FACTURATIONS_SMTP_*` est configuré ; autorisation SMTP distincte de la simulation, empreinte du PDF vérifiée avant la pièce jointe, résultat `CONFIRMED`/`FAILED`/`AMBIGUOUS`. Testé seulement contre un relais TLS local.

## Limites connues (non masquées)
- **Rôle runtime** : résolu par la migration 051 (option C, décision propriétaire 2026-12-06) — les gardes 041/042/043 sont `SECURITY DEFINER` et l'émission native sous le rôle runtime est couverte par `tests/runtime-native-issuance.integration.test.js` (étape CI `runtime-db-least-privilege`). Les tests d'émission historiques tournent toujours en rôle propriétaire.
- Les paiements pour factures FACTURATIONS ne sont pas pris en charge (`src/payment-evidence-store.js` exige `WAVE`).
- Toute émission réelle exige le « oui » explicite de Matt par facture.
