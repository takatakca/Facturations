# Parité comptable — devis, factures récurrentes, rappels : spécification (2026-12-07)

**Statut : spécification, docs seulement.** Rien n'est codé, aucune migration, aucun envoi. Base : main `5219f03`. Sources : `SPEC-PARITE-WAVE.md` (point 1, phase 2), `COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md` (P1/P2), `FINALISATION_AUDIT_2026-12-07.md`. Ce document ne prétend pas que ces fonctions existent ; l'audit les classe « non prouvé ou non livré ».

## 0. Règles qui s'appliquent à tout le lot
- Argent en cents CAD (entiers), taxes TPS 5 % / TVQ 9,975 % seulement, applicabilité choisie explicitement par ligne ; aucun autre taux ni règle fiscale n'est ajouté sans revue fiscale.
- Un devis, une récurrence ou un rappel **ne crée jamais** de facture émise, de courriel, de paiement ni de relance par eux-mêmes. Chaque émission réelle et chaque envoi exigent l'autorisation distincte déjà en place (émission : page d'autorisation du propriétaire ; envoi : autorisation SMTP) et le « oui » de Matt par item.
- Isolation par entreprise sur chaque opération ; instantané immuable à l'approbation ; tables append-only ; migration à numéroter **après la dernière verrouillée** (051 ; le 052 est réservé au registre d'incidents, revue propriétaire) — numéro à coordonner, jamais de renumérotation.
- Aucune donnée client réelle dans le dépôt ; valeurs de test en `example.test`.

## 1. Devis / propositions
- **États (append-only)** : brouillon → approuvé en interne → (émis comme devis, décision séparée) → accepté | refusé | expiré → converti. Aucune transition inverse ; une correction crée une nouvelle révision.
- **Conversion** : crée un **brouillon de facture** à partir de l'instantané du devis ; jamais une facture émise. Une conversion est idempotente (une clé unique par devis et par révision) ; deux conversions du même devis sont refusées.
- **Acceptation par le client** : seulement via le portail authentifié (lien à usage unique, expirant) ; l'acceptation enregistre l'identité vérifiée, l'horodatage serveur et l'empreinte de l'instantané accepté. Pas d'acceptation par simple lien public.
- **Cas négatifs à tester** : accepter le devis d'un autre client ; accepter après expiration ; accepter une révision remplacée ; convertir deux fois ; modifier un devis approuvé ; transition illégale ; session expirée ; origine étrangère.

## 2. Factures récurrentes
- **Modèle** : un « gabarit » approuvé (instantané immuable) + une périodicité bornée (mensuelle, trimestrielle, annuelle) + date de début/fin. Le gabarit ne produit que des **brouillons planifiés** dans une file d'approbation ; il n'émet ni n'envoie jamais seul.
- **Idempotence** : une clé unique (gabarit, période) empêche tout doublon, y compris après reprise sur panne ; le calcul de la période est en UTC avec règle explicite pour la fin de mois (29–31).
- **Taxes** : l'applicabilité est figée dans le gabarit ; un changement de taux ou d'applicabilité exige une nouvelle révision approuvée, pas une mise à jour silencieuse.
- **Pause/arrêt** : par OWNER, journalisé ; un arrêt n'efface rien d'émis.
- **Cas négatifs** : exécution deux fois pour la même période ; gabarit d'une autre entreprise ; gabarit modifié après approbation ; période hors bornes ; brouillon planifié émis sans autorisation (doit être impossible).

## 3. Rappels de paiement
- **Préparés, pas envoyés** : le système prépare un rappel (brouillon de courriel, FR/EN/ES selon la langue du client) dans une file ; l'envoi passe par l'autorisation SMTP existante et le « oui » de Matt **pour chaque item**.
- **Déclencheurs** (proposition) : échéance dépassée de N jours, N configuré par le propriétaire, plafond du nombre de rappels par facture ; pas de rappel pour une facture payée, annulée ou en litige (état financier tiré des preuves de paiement vérifiées, pas d'un clic manuel).
- **Frais de retard** : **décidés par le propriétaire le 2026-12-08** (« on a des frais de retard, et on charge les frais qu'on a droit selon la loi — le maximum qu'on peut avec la loi du Québec ») et implémentés comme module pur `src/late-fees.js` (calcul seulement, jamais facturé ni envoyé sans le « oui » de Matt par item) : taux légal **5 % par an** (Loi sur l'intérêt, art. 3 ; Code civil du Québec, art. 1617) à défaut de taux convenu ; taux convenu **seulement s'il a été convenu par écrit** avec le taux annuel exprimé (Loi sur l'intérêt, art. 4) ; plafond dur **35 % TAP** (Code criminel, art. 347, en vigueur 2025-01-01) — tout taux supérieur est refusé ; l'exemption commerciale de 48 % (Règlement sur le taux d'intérêt criminel, DORS/2024-114 : emprunteur non une personne physique, but commercial, 10 001 $–500 000 $) n'est **pas** appliquée automatiquement et exige une détermination vérifiée par emprunteur (revue humaine/juridique) ; **aucun frais fixe** de retard (clause pénale, CCQ art. 1622-1623) ; indemnité additionnelle (CCQ art. 1619) jamais calculée — judiciaire seulement. Mention légale FR/EN/ES fournie par le module. Information générale, non un avis juridique ; revue juridique recommandée avant la première facturation réelle.
- **Contenu** : modèles de texte versionnés et validés par le propriétaire ; aucune donnée sensible dans les journaux ; pas de pièce jointe sans autorisation d'envoi.
- **Cas négatifs** : rappel pour une facture déjà payée par une preuve arrivée entre-temps ; deuxième rappel dans la fenêtre interdite ; destinataire modifié après approbation ; envoi sans autorisation (impossible) ; rappel d'une autre entreprise.

## 4. Ordre de réalisation proposé (petits incréments, chacun avec tests et PR)
1. Revue du schéma (propriétaire/agent) : tables append-only et numéro de migration.
2. Devis : états + conversion en brouillon (sans portail, sans courriel).
3. Gabarits récurrents → brouillons planifiés (sans exécution automatique en production tant que non autorisé).
4. File de rappels préparés (sans envoi).
5. Portail : acceptation de devis, après validation des textes ES/FR/EN.
Chaque étape reste en brouillon/lecture seule jusqu'à l'autorisation de Matt pour tout usage réel.

## 5. Décisions du propriétaire requises
- Priorité par rapport à #187 (reçus/dépenses) et à l'interface des droits Loi 25 (canal à choisir, voir `DROITS_CONSENTEMENT_SPEC_ET_PUBLICATION_2026-12-07.md`).
- Périodicités permises, délai et plafond des rappels, ~~existence ou non de frais de retard~~ **frais de retard : décidés le 2026-12-08 (voir §3)**.
- Numéro de migration après revue du schéma.

## 6. Mise en œuvre partielle — 9 décembre 2026
- La logique pure `src/recurring-schedule.js` demeure le calcul de dates; le nouveau `src/recurring-invoice-store.js` et migration 057 ajoutent les gabarits persistés, événements OWNER append-only et planification idempotente de brouillons de facture dans la branche dédiée.
- La planification ne crée que des brouillons `invoice_drafts` via le store existant; aucune émission, livraison, relance, email ou opération de paiement. La migration 057 n'est pas appliquée en production et la CI de la nouvelle branche doit encore être vérifiée.
- Non fait : interface OWNER pour la récurrence, file visuelle des brouillons planifiés, persistance des propositions/devis (seul `quote-lifecycle.js` pur existe), acceptation authentifiée client, rappels préparés et rapports de suivi.

## Page OWNER branchée (10 décembre 2026)

`/internal/recurring` (OWNER seulement, FR/EN/ES) crée des modèles, les approuve/met en pause/arrête et déclenche la création des brouillons dus. Le résultat est toujours un brouillon : l’émission et l’envoi restent des approbations OWNER distinctes. Limites : une seule ligne par modèle; pas d’exécution planifiée automatique (action manuelle de l’OWNER); aucune certification LIVE.

## Devis persistés (10 décembre 2026)

Migration 058 (`facturations_quotes`, `facturations_quote_events`, immuables) et page OWNER `/internal/quotes`. Seuls DRAFT et INTERNALLY_APPROVED sont atteignables. Envoi au client, acceptation authentifiée et conversion en brouillon de facture ne sont PAS construits et exigeront une autorisation distincte par devis.

## Rappels de paiement : points bloquants avant persistance (10 décembre 2026)

Analyse faite avant d'écrire une migration; rien n'a été construit pour les rappels afin de ne pas livrer une fonction qui ne préparerait jamais rien ou qui relancerait un client qui a déjà payé.

1. **Facture jamais payée = `NO_EVIDENCE`, pas `UNPAID`.** La vue `facturations_payment_evidence_summary` (migration 024) renvoie `NO_EVIDENCE` quand aucune preuve de paiement n'existe; `src/payment-reminders.js` n'accepte que `UNPAID` et `PARTIALLY_PAID` (états qui n'apparaissent qu'après une preuve de paiement partiel ou un remboursement). Telle quelle, une facture réellement impayée n'est donc jamais rappelable. **Décision de Matt** : traiter `NO_EVIDENCE` comme rappelable (risque : relancer un client qui a payé hors système, d'où l'approbation OWNER obligatoire avant tout envoi) ou exiger un geste OWNER « confirmer impayée » consigné.
2. **Aucune langue du client en base.** Aucun champ de langue dans `invoice_customers` ni dans `issued_snapshot`; le module refuse `UNKNOWN_LANGUAGE`. **Décision** : ajouter une langue de correspondance par client (FR/EN/ES), explicitement choisie par l'OWNER.
3. **Échéance** : lue dans `issued_snapshot.dueDate` (aucune colonne dédiée) : à valider avec la forme réelle des snapshots émis.
4. **Textes de rappel** : modèles FR/EN/ES à valider par Matt; mention légale des frais de retard déjà fournie par `src/late-fees.js` (revue juridique).
5. **Envoi** : toujours derrière l'autorisation SMTP et le « oui » de Matt par item; la file de rappels préparés ne doit jamais appeler le transport.

Dès que 1 et 2 sont tranchés : migration 059 (rappels préparés + événements append-only, clé d'idempotence `reminder:<facture>:d<N>`), store OWNER lisant la vue de preuves, page OWNER « préparer / écarter », sans envoi.

## Conversion devis → brouillon de facture (10 décembre 2026)

Migration 059 : un devis INTERNALLY_APPROVED, non expiré et à snapshot intact peut être converti par l’OWNER en brouillon `invoice_drafts` (une seule fois, idempotent). La conversion ne change pas l’état du devis et ne simule aucune acceptation client : la transition ACCEPTED→CONVERTED du module pur reste réservée à une future acceptation authentifiée. Le brouillon obtenu doit encore passer par l’approbation d’émission puis l’autorisation d’envoi distinctes.
