# Paiements Stripe vérifiés (`VERIFIED_PROVIDER_WEBHOOK`)

Cette étape permet au ledger de paiement d’enregistrer une **vraie** preuve de paiement, mais uniquement à partir d’un webhook Stripe dont Facturations a lui-même vérifié la signature.

## Route

`POST /webhooks/stripe/payments`

- active seulement si `FACTURATIONS_STRIPE_WEBHOOK_SECRET` (format `whsec_…`), `FACTURATIONS_DATABASE_URL` et l'identifiant stable de l'entreprise Facturations sont configurés. Utiliser `FACTURATIONS_BUSINESS_ID`; `WAVE_BUSINESS_ID` n'est qu'un fallback historique de compatibilité, pas une dépendance ni un prérequis Wave. Ne pas changer arbitrairement la portée d'une base existante;
- montée avant les gardes cookie/navigateur : Stripe n’a ni cookie ni origine, la signature est la seule autorisation;
- corps brut limité à 1 Mio : dépassement déclaré ou reçu → HTTP 413 avec `Connection: close`, sans lecture illimitée; un upload interrompu est refusé avant toute vérification/écriture; aucune query acceptée (422), uniquement `POST` (405);
- réponses minimales : `{ received, recorded }` ou `{ error: CODE }`; aucune donnée Stripe n’est renvoyée.

## Portée des événements

- Les événements d’un **compte connecté** (`event.account` présent) sont ignorés. Les clients TAKATAK ont leurs propres comptes Stripe Connect sur la même plateforme : ils ne peuvent jamais payer une facture Facturations à eux-mêmes.
- Les événements du **mode test** (`livemode=false`) sont ignorés, sauf si `FACTURATIONS_STRIPE_ALLOW_TEST_MODE=1` (staging uniquement, jamais sur l’endpoint live).
- En `NODE_ENV=production`, l'application **refuse de démarrer** si `FACTURATIONS_STRIPE_ALLOW_TEST_MODE=1`, y compris si un secret Stripe d'endpoint a été configuré par erreur. L'option demeure strictement réservée au développement et au staging isolé.
- Même quand l'option de test est autorisée, seuls les événements ayant `livemode: false` (booléen explicite) passent en mode test; une valeur absente, chaîne ou malformée est ignorée. Le champ `account` d'un compte Stripe Connect reste systématiquement refusé.

## Vérification

Implémentée sans SDK dans `src/stripe-payment-webhook.js` :

1. en-tête `Stripe-Signature` parsé strictement (`t=` + un ou plusieurs `v1=` hex de 64 caractères);
2. tolérance d’horloge de 300 s dans les deux sens;
3. HMAC-SHA256 de `"<t>.<body brut>"` avec le secret d’endpoint, comparé en temps constant;
4. le JSON n’est parsé **qu’après** une signature valide. Les octets signés sont décodés en UTF-8 strict (`TextDecoder` en mode fatal); un corps signé malformé est rejeté sans remplacement silencieux de caractères.

## Événements retenus

Seuls `checkout.session.completed` et `checkout.session.async_payment_succeeded` d’une Checkout Session :

- `metadata.facturations_business_id` = identifiant résolu `config.businessId` de cette instance (`FACTURATIONS_BUSINESS_ID` en priorité; sinon ignoré, 200);
- `metadata.facturations_issued_invoice_id` = UUID d’une facture émise de ce business;
- `mode=payment`, `payment_status=paid` (sinon ignoré, 200);
- `currency=cad`, `amount_total` entier > 0, `payment_intent` `pi_…` (sinon 422).

L’événement devient `PAYMENT_RECEIVED` avec `provider_key=STRIPE`, `provider_event_id=evt_…` et `provider_transaction_id=pi_…`.

## Remboursements, échecs de remboursement et litiges

| Événement Stripe | Preuve |
| --- | --- |
| `refund.created` / `refund.updated` avec `status=succeeded` | `REFUND_ISSUED` (id `re_…`) |
| `refund.failed`, ou `refund.updated` avec `status=failed`/`canceled` après un succès | écriture compensatoire `PAYMENT_RECEIVED` (`re_…:reversed`) |
| `charge.dispute.funds_withdrawn` | `REFUND_ISSUED` (`dp_…:withdrawn`) |
| `charge.dispute.funds_reinstated` (litige gagné) | écriture compensatoire `PAYMENT_RECEIVED` (`dp_…:reinstated`) |

- Les identifiants et `occurredAt` viennent de l’objet remboursement/litige lui-même : tous les événements d’un même remboursement donnent **la même preuve** (idempotent). Le ledger reste append-only, et le solde reste juste.
- La facture est retrouvée à partir du paiement déjà enregistré pour ce `payment_intent`.
- **Ordre d’arrivée.** Si le paiement (ou le remboursement qu’un échec annule) n’est pas encore enregistré, la réversion vérifiée est conservée dans `facturations_stripe_pending_reversals` (append-only, migration 046). Elle est appliquée dès que le paiement arrive. Les réversions d’autres produits du même compte Stripe y restent simplement sans correspondance.
- Une facture remboursée ou contestée n’est jamais affichée comme payée.

## Provenance persistée

La migration 046 ajoute `webhook_body_sha256` et `verification_scheme` à `facturations_payment_evidence` et remplace la contrainte de mode par :

- `SYNTHETIC_TEST` ⇒ provenance NULL;
- `VERIFIED_PROVIDER_WEBHOOK` ⇒ `provider_key=STRIPE`, SHA-256 du body brut et `verification_scheme=STRIPE_SIGNATURE_V1` obligatoires.

Le store expose `ingestVerifiedStripe()` (provider `STRIPE` uniquement). Il n’existe toujours aucune méthode pour déclarer une preuve réelle sans passer par la vérification.

## Idempotence et erreurs

- même `evt_…` rejoué par Stripe ⇒ 200, aucune double écriture;
- autre événement réutilisant le même `pi_…` ⇒ 409;
- facture inconnue ⇒ 404 (Stripe réessaie et l’opérateur voit l’échec dans le dashboard Stripe);
- erreur de stockage ⇒ 503 sans détail (Stripe réessaie).

La projection financière peut alors indiquer `proofScope=VERIFIED_PROVIDER_PRESENT`. Ce marqueur signifie qu'au moins une preuve porte le mode vérifié, pas que chaque ligne ou la totalité du solde est vérifiée. Ne jamais l'utiliser seul pour conclure à un paiement effectif. La lecture dédiée Checkout refuse les lignes synthétiques ou dont la provenance Stripe stockée est incomplète; elle ne revérifie pas une signature à partir d'une empreinte seule.

## Mise en service

1. Dans Stripe : Developers → Webhooks → endpoint `https://<facturations>/webhooks/stripe/payments`, événements `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.funds_withdrawn` et `charge.dispute.funds_reinstated`.
2. Copier le signing secret (`whsec_…`) dans la variable privée `FACTURATIONS_STRIPE_WEBHOOK_SECRET` de l’application Facturations dans Coolify. Ne jamais le coller dans un chat, un dépôt ou un navigateur.
3. Utiliser d’abord le mode test Stripe sur le staging, avec `FACTURATIONS_STRIPE_ALLOW_TEST_MODE=1` sur ce staging uniquement.

## Tests

`tests/stripe-payment-webhook.test.js` couvre la signature (secret erroné, body altéré, horodatage hors tolérance, en-têtes malformés, plusieurs `v1`), le mapping, la route HTTP et, avec PostgreSQL jetable, le parcours complet jusqu’à `PAID`/`VERIFIED_PROVIDER_PRESENT`, les remboursements partiel puis total jusqu’à `FULLY_REFUNDED` (dont `refund.updated` idempotent et le remboursement d’un paiement étranger ignoré), le rejeu, la réutilisation de PaymentIntent et les contraintes de provenance. Toutes les données sont synthétiques.


## Création d'un lien de paiement (Checkout) — `src/stripe-checkout.js`

Module implémenté et testé avec un client HTTP simulé (aucun appel réseau réel, aucun débit). Il crée une Checkout Session pour le **solde exact** d'une facture émise (état NO_EVIDENCE/UNPAID/PARTIALLY_PAID seulement), CAD, cents entiers, avec les métadonnées attendues par le webhook ci-dessus et une clé d'idempotence dérivée de l’entreprise et de la facture. La réponse de Stripe n'est pas crue : montant, devise, mode, hôte `checkout.stripe.com`, `livemode` et état non payé sont revérifiés. Un paiement ne compte qu'après le webhook signé.

- Variable privée optionnelle `FACTURATIONS_STRIPE_SECRET_KEY` (clé **restreinte** `rk_…`, écriture Checkout Sessions seulement; jamais de nouvelle clé créée par un agent). Exige le secret de webhook; une clé `*_test_` exige `FACTURATIONS_STRIPE_ALLOW_TEST_MODE=1` et est refusée en production.
- **Non fait** : route HTTP OWNER qui appelle ce module, page de retour `/pay/return`, bouton dans le portail client, envoi du lien par courriel. Aucun essai contre Stripe (test ou live) : preuve live en attente de la clé et de l'hébergement.

## Page OWNER du lien de paiement et page de retour (2026-12-15)

- `GET /internal/pay-link?id=<uuid>` (OWNER seulement, session + même entreprise) affiche la facture émise et son solde; `POST` (CSRF dérivé de la session + contrôle Origin + champs stricts) crée la session Checkout et **affiche** l'URL à copier. Rien n'est envoyé, rien n'est débité à la création du lien.
- `/pay/return` (public) est servi par `src/browser-client-portal.js` (texte neutre); le paiement n'est confirmé que par le webhook Stripe signé.
- Montée dans `app.js` uniquement si `FACTURATIONS_STRIPE_SECRET_KEY`, la base et `FACTURATIONS_PUBLIC_ORIGIN` sont configurés.
- **Testé** : tests simulés (`tests/browser-pay-link.test.js`, `tests/stripe-checkout.test.js`). **Non testé** : appel réel Stripe (mode test ou réel), parcours navigateur, lien remis à un client. **Bloqué** : clé Stripe restreinte (geste de Matt, jamais dans le dépôt) et « oui » de Matt par envoi.
- Variable privée optionnelle `FACTURATIONS_STRIPE_SECRET_KEY` (clé **restreinte** `rk_…`, lecture/écriture des Checkout Sessions uniquement; jamais de nouvelle clé créée par un agent). Exige le secret de webhook; une clé `*_test_` exige `FACTURATIONS_STRIPE_ALLOW_TEST_MODE=1` et est refusée en production.
- **Non fait** : route HTTP OWNER qui appelle ce module, bouton dans le portail client, envoi du lien par courriel. Aucun essai contre Stripe (test ou live) : preuve live en attente de la clé et de l'hébergement.

## Retour au portail et validation de la session · 10 décembre 2026

Le portail client sert `GET /pay/return` en français, en anglais et en espagnol. Le retour et l’annulation affichent la même consigne de consultation du solde. La page ignore la valeur financière supposée de l’URL, ne cherche aucune facture et ne modifie ni paiement ni session. Le lien vers la liste repasse par le contrôle de session du portail. Une URL de retour ne constitue jamais une preuve de paiement.

Le module vérifie l’identité de la facture dans le résumé avant de préparer la requête. Avec une clé de production, il exige la lecture dédiée `getForLiveCheckout`. Une seule ligne synthétique ou à provenance Stripe stockée absente/invalide, même mélangée à une preuve vérifiée, exclut la facture. PostgreSQL contrôle les champs de provenance et lit le solde dans la même requête, en refusant aussi les prédicats inconnus (NULL). Cela ne remplace ni la vérification de signature à l'ingestion ni le renforcement séparé de la contrainte de stockage. La lecture ordinaire des rapports demeure inchangée. La session retournée doit être ouverte, impayée et liée à la même entreprise et à la même facture. Seule l’origine HTTPS exacte de Checkout est acceptée, sans identifiants dans l’URL.

Les tests utilisent uniquement des réponses simulées. Le module de création reste déconnecté du portail et aucune clé réelle n’est requise pour ces tests.

### Reprise et retrait d’un lien en environnement isolé

Une demande conserve la même clé d’idempotence pour une entreprise et une facture, même si deux processus voient des soldes différents. Pendant la conservation de la clé par Stripe, des paramètres différents sont refusés. Le module ne change jamais de clé pour contourner ce refus. Il relit la session par son identifiant pour détecter une expiration ou une finalisation masquée par le cache du premier POST. Il relit ensuite la même projection financière et exige un solde et un nombre de preuves identiques avant de rendre le lien. Toute erreur empêche sa remise. [Idempotence Stripe](https://docs.stripe.com/api/idempotent_requests) · [Lecture de session](https://docs.stripe.com/api/checkout/sessions/retrieve).

Le retrait explicite exige la facture et l’identifiant de session. Une lecture vérifie l’entreprise, la facture, le mode et l’état avant la demande d’expiration. Une réponse confirmant l’état expiré de la même session est exigée. Une reprise commence par une nouvelle lecture, y compris si la réponse d’une expiration a été perdue. Aucun retrait ne rembourse un paiement. Les deux méthodes du module restent sans appelant HTTP. [Expiration de session](https://docs.stripe.com/api/checkout/sessions/expire).

Le lien déjà remis reste utilisable tant que Stripe le laisse ouvert. Une écriture peut encore arriver après la dernière lecture. La clé d’idempotence a une durée de conservation limitée. Avant tout raccordement, définir l’autorisation nominative de création et de retrait, la conservation durable des identifiants de session, la règle de remplacement et le rapprochement des statuts incertains (expiration simultanée avec un paiement, paiement asynchrone et webhook en retard). L’échec de la seconde lecture masque le lien et ne prouve aucune révocation. Le module ne crée jamais automatiquement une nouvelle génération de lien après révocation.
