# Interface navigateur du portail client

Cette couche branche le navigateur uniquement sur l’authentification passwordless et le read-model cloisonné déjà existants.

## Parcours

1. Le client ouvre un lien à usage unique vers `/portal/access?token=…`.
2. Le GET **ne consomme pas** le token. Il affiche une confirmation en français, en anglais ou en espagnol.
3. Le POST same-origin consomme le token une seule fois et crée un cookie client séparé :
   - préfixe `__Host-`;
   - `Secure`;
   - `HttpOnly`;
   - `SameSite=Lax`;
   - durée 12 heures.
4. `/portal` liste seulement les factures explicitement publiées pour le client de la session.
5. `/portal/invoices/:id` affiche le détail financier. Le sélecteur de langue conserve la facture et déclenche une nouvelle vérification des droits. Le lien de retour ouvre la liste dans la langue choisie.
6. `/portal/documents/:id.pdf` retourne uniquement le PDF qualifié publié et revalidé par le read-model.
7. `POST /portal/logout` révoque la session.

## Cloisonnement

Le navigateur ne fournit jamais de `customer_id`.

Le client ne peut pas obtenir une facture par numéro seul. Les UUID présents dans les URLs ne sont jamais considérés comme une autorisation : chaque lecture repasse par la session client, la publication OWNER active et le contrôle tenant/customer du read-model.

Les publications révoquées deviennent invisibles.

Avant tout téléchargement PDF, le read-model recalcule le SHA-256 des octets réellement lus de PostgreSQL et le compare au hash de provenance autorisé. Une divergence, un type invalide ou une longueur incohérente retourne 503 et aucun PDF n’est servi.

## Preuves financières

Les états de paiement sont affichés avec leur `proofScope`.

- `SYNTHETIC_ONLY` est présenté explicitement comme test synthétique;
- `NONE` comme absence de preuve externe;
- `VERIFIED_PROVIDER_PRESENT` seulement lorsque le ledger contient une preuve fournisseur vérifiée.

L’interface ne transforme jamais une preuve synthétique en paiement réel.

## Sécurité du magic link

Un scanner de courriel qui fait seulement un GET ne consomme pas le lien. La consommation exige une confirmation POST same-origin.

Le token n’est jamais stocké dans localStorage ou JavaScript client. Les réponses sont `no-store` et `Referrer-Policy: same-origin`.

Un lien réellement invalide/expiré/utilisé retourne 401. Une panne inattendue du store/DB pendant la consommation retourne 503 générique et n’est jamais présentée comme une erreur d’authentification ni accompagnée d’un détail SQL.

## Frontière

Cette brique rend le portail navigable, mais ne crée pas elle-même un email réel contenant le magic link.

Elle ne :

- choisit aucun fournisseur courriel réel;
- ne débite ni ne rembourse;
- n’écrit chez Wave;
- ne déploie rien;
- ne supprime aucune barrière OWNER.

L’activation réelle dépend toujours du staging HTTPS, du fournisseur email homologué et de la configuration production.

## Tests de non-régression

Lancer `node --test tests/browser-client-portal.test.js` pour parcourir les six changements de langue, vérifier les liens vers la liste et le PDF et simuler la révocation de la publication entre deux consultations.

Avec le chemin de Chrome ou Chromium dans `CHROME_BIN`, lancer `node scripts/browser-smoke-portal-layout.js`. Les 48 affichages locaux couvrent la confirmation d’accès, la session expirée, la liste et le détail dans les trois langues, aux largeurs de 320, 375, 768 et 1 024 pixels. Les numéros longs sont fictifs. Le test ne se connecte à aucun compte.
