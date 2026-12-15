# Projection financière lecture seule

La vue `facturations_payment_evidence_summary` synthétise le ledger financier append-only sans modifier les événements bruts.

Pour chaque facture `ISSUED_CONFIRMED`, elle expose :

- total de facture;
- paiements observés;
- remboursements observés;
- net payé;
- solde;
- nombre de preuves;
- présence de paiement/remboursement;
- présence éventuelle d’une preuve provider vérifiée;
- premier/dernier timestamp de preuve.

## États dérivés

- `NO_EVIDENCE`
- `UNPAID`
- `PARTIALLY_PAID`
- `PAID`
- `OVERPAID`
- `FULLY_REFUNDED`
- `REFUND_EXCEEDS_PAYMENTS`

La projection ne supprime aucun fait. Un remboursement après paiement reste visible dans les totaux et l’état est recalculé à partir du ledger complet.

## Portée de preuve

- `NONE`
- `SYNTHETIC_ONLY`
- `VERIFIED_PROVIDER_PRESENT`

La migration 029 limitait le registre à `SYNTHETIC_TEST`. La migration 046 a ouvert le chemin Stripe signé : le store `ingestVerifiedStripe()` exige `STRIPE_SIGNATURE_V1` et l'empreinte SHA-256 du corps vérifié. Le registre n'offre pas de chemin Interac vérifié; un import CSV/OFX ou une notification de transfert ne constitue pas un encaissement vérifié de facture.

`VERIFIED_PROVIDER_PRESENT` signifie qu'au moins une ligne porte le mode vérifié. La vue ordinaire agrège toutes les lignes, y compris les lignes synthétiques éventuelles; ce marqueur ne garantit donc pas la provenance de chaque montant. Sur le candidat Checkout, `getForLiveCheckout` refuse toute facture comportant une ligne synthétique ou une provenance Stripe stockée incomplète/invalide, dans le même instantané SQL que le solde. Une empreinte n'est pas à elle seule une signature. La contrainte de stockage et les projections utilisées pour les rapports/portail restent à revoir avant homologation; ne pas modifier une migration verrouillée ni corriger des lignes de registre sans décision de réconciliation.

La vue ne débite, ne rembourse et ne contacte aucun provider.
