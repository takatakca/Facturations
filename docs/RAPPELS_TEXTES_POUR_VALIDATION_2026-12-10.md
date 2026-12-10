# Textes de rappel de paiement — FR / EN / ES — pour validation de Matt

**Statut : PROPOSITION, rien n'est branché, rien n'est envoyé.** Ces textes ne sont lus par aucun code. Ils deviennent des modèles versionnés seulement après la validation écrite de Matt (décision 3 de l'avis du 10 décembre 2026). Aucun envoi sans l'autorisation SMTP et le « oui » de Matt pour chaque rappel.

Les décisions 1 (facture jamais payée = `NO_EVIDENCE`) et 2 (langue de correspondance du client) restent à Matt; ces textes ne les tranchent pas.

## Principes
- Trois niveaux, alignés sur les délais par défaut du module (`3`, `5`, `7` jours après l'échéance) : courtoisie, suivi, dernier rappel. Un seul rappel préparé à la fois.
- Ton poli et factuel. Aucune menace, aucun délai de procédure, aucune mention de frais de retard **par défaut** (`lateFeeCents` = 0 dans le module).
- Variables autorisées (valeurs reprises de la facture émise, jamais saisies à la main) : `{{nom_client}}`, `{{numero_facture}}`, `{{solde}}` (ex. « 1 234,56 $ CA »), `{{date_echeance}}`, `{{entreprise}}` (GROUPE TAKATAK), `{{contact}}`.
- Phrase obligatoire : si le paiement a été fait entre-temps, ignorer le message. Aucune pièce jointe sans autorisation d'envoi. Aucun lien de paiement tant que Checkout n'est pas validé.
- Frais de retard : si Matt décide de les mentionner, utiliser **uniquement** la mention légale fournie par `src/late-fees.js` (`lateFeeNotice`), après revue juridique; jamais un texte libre.

## Niveau 1 — courtoisie (échéance + 3 jours)

### Français
**Objet :** Rappel amical — facture {{numero_facture}}

Bonjour {{nom_client}},

Selon nos dossiers, la facture {{numero_facture}} au montant de {{solde}}, échue le {{date_echeance}}, est toujours en attente de paiement.

S'il s'agit d'un oubli, nous vous remercions de procéder au règlement dès que possible. Si vous avez déjà payé, veuillez ignorer ce message.

Une question sur cette facture? Écrivez-nous à {{contact}}.

Cordialement,
{{entreprise}}

### English
**Subject:** Friendly reminder — invoice {{numero_facture}}

Hello {{nom_client}},

Our records show that invoice {{numero_facture}} for {{solde}}, due on {{date_echeance}}, is still awaiting payment.

If this was an oversight, we would appreciate your payment at your earliest convenience. If you have already paid, please disregard this message.

Questions about this invoice? Write to us at {{contact}}.

Kind regards,
{{entreprise}}

### Español
**Asunto:** Recordatorio amistoso — factura {{numero_facture}}

Hola {{nom_client}},

Según nuestros registros, la factura {{numero_facture}} por {{solde}}, con vencimiento el {{date_echeance}}, sigue pendiente de pago.

Si fue un descuido, le agradeceríamos efectuar el pago lo antes posible. Si ya pagó, ignore este mensaje.

¿Alguna pregunta sobre esta factura? Escríbanos a {{contact}}.

Saludos cordiales,
{{entreprise}}

## Niveau 2 — suivi (échéance + 5 jours)

### Français
**Objet :** Suivi — facture {{numero_facture}} en attente

Bonjour {{nom_client}},

Nous revenons vers vous au sujet de la facture {{numero_facture}} ({{solde}}), échue le {{date_echeance}}, qui demeure impayée à ce jour.

Pourriez-vous nous confirmer la date prévue du paiement, ou nous indiquer si un élément bloque le règlement? Si vous avez déjà payé, veuillez ignorer ce message.

Merci de votre collaboration.
{{entreprise}} — {{contact}}

### English
**Subject:** Follow-up — invoice {{numero_facture}} outstanding

Hello {{nom_client}},

We are following up on invoice {{numero_facture}} ({{solde}}), due on {{date_echeance}}, which remains unpaid.

Could you confirm when payment is expected, or let us know if something is preventing it? If you have already paid, please disregard this message.

Thank you for your cooperation.
{{entreprise}} — {{contact}}

### Español
**Asunto:** Seguimiento — factura {{numero_facture}} pendiente

Hola {{nom_client}},

Le escribimos de nuevo sobre la factura {{numero_facture}} ({{solde}}), con vencimiento el {{date_echeance}}, que sigue sin pagarse.

¿Podría confirmarnos la fecha prevista de pago o indicarnos si algo lo impide? Si ya pagó, ignore este mensaje.

Gracias por su colaboración.
{{entreprise}} — {{contact}}

## Niveau 3 — dernier rappel (échéance + 7 jours)

### Français
**Objet :** Dernier rappel — facture {{numero_facture}}

Bonjour {{nom_client}},

Malgré nos rappels précédents, la facture {{numero_facture}} ({{solde}}), échue le {{date_echeance}}, n'est toujours pas réglée.

Nous vous invitons à la régler dans les meilleurs délais ou à communiquer avec nous à {{contact}} pour convenir d'une solution. Si vous avez déjà payé, veuillez ignorer ce message et nous excuser du dérangement.

Cordialement,
{{entreprise}}

### English
**Subject:** Final reminder — invoice {{numero_facture}}

Hello {{nom_client}},

Despite our earlier reminders, invoice {{numero_facture}} ({{solde}}), due on {{date_echeance}}, has still not been paid.

Please settle it as soon as possible or contact us at {{contact}} so we can agree on a solution. If you have already paid, please disregard this message and our apologies for the inconvenience.

Kind regards,
{{entreprise}}

### Español
**Asunto:** Último recordatorio — factura {{numero_facture}}

Hola {{nom_client}},

A pesar de nuestros recordatorios anteriores, la factura {{numero_facture}} ({{solde}}), con vencimiento el {{date_echeance}}, sigue sin pagarse.

Le invitamos a pagarla lo antes posible o a contactarnos en {{contact}} para acordar una solución. Si ya pagó, ignore este mensaje y disculpe las molestias.

Saludos cordiales,
{{entreprise}}

## À valider par Matt
1. Ton et formule de chaque niveau (FR en priorité; EN et ES par traduction à relire par une personne à l'aise dans la langue).
2. Adresse `{{contact}}` à afficher.
3. Mention éventuelle des frais de retard (texte légal de `lateFeeNotice` seulement, après revue juridique) : oui / non.
4. Autorisation d'ajouter plus tard un lien de paiement (non avant validation de Stripe Checkout).
5. Ces textes ne contiennent volontairement aucune donnée client réelle.
