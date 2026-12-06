# Émission native (migration 048)

**Statut : implémenté et testé sur base jetable (rôle propriétaire). Non câblé à une route/UI. Aucune facture réelle émise, aucun courriel, aucun paiement.**

## Provenance — reconstruction
Le patch d'origine « lot 2 » (`db/048_native_issuance.sql`, 3059 octets, git blob `1463dc77…`) est introuvable (ni Drive, ni historique). Cette migration est une **reconstruction** d'après la spécification : 4073 octets, git blob `4b790df427826bd53a8d0b3ebcba72777223ba63`. Elle n'est **pas identique** à l'original ; le verrou et le patch du lot 3 (049, SMTP) devront être rebasés et re-verrouillés après 048.

## Contenu
- Les trois contraintes `provider` (autorisations, tentatives, factures émises) acceptent `'WAVE'` et `'NATIVE'`.
- `facturations_native_invoice_numbers` : registre append-only, numérotation **sans trou par entreprise** (`FAC-<n>`), verrou consultatif transactionnel, lié à une tentative NATIVE `IN_PROGRESS`.
- Garde sur `facturations_issued_invoices` : le numéro d'une facture NATIVE doit correspondre au registre et `provider_invoice_id = 'native-'||attempt_id`.

## Module `src/native-invoice-issuance.js`
`issue({authorizationId})` en trois transactions courtes, reprenables et idempotentes (A : tentative PREPARED ; B : IN_PROGRESS ; C : numéro, CONFIRMED, registre, PDF officiel). `issueAndArchive` lie ensuite le profil émetteur et matérialise le PDF qualifié. Résultat : `issued:true`, `deliveryAuthorized:false`, `emailed:false`, `paymentTaken:false`.

## Limites connues (non masquées)
- **Rôle runtime** : le déclencheur 041 pose `FOR KEY SHARE` sur `facturations_issuance_authorizations` et `invoice_drafts`, ce qui exige UPDATE ; le rôle runtime n'en a pas (par conception). L'insertion d'une facture émise sous ce rôle échoue donc (42501) — limite préexistante, non introduite par 048. Les tests natifs tournent en rôle propriétaire. Décision propriétaire requise (rôle d'émission dédié ou fonction SECURITY DEFINER revue) avant tout câblage.
- Les paiements pour factures NATIVE ne sont pas pris en charge (`src/payment-evidence-store.js` exige `WAVE`).
- La route navigateur d'autorisation reste WAVE seulement.
- Toute émission réelle exige le « oui » explicite de Matt par facture.
