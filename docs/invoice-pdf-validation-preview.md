# Aperçu de validation des factures

Ce prototype permet de contrôler la présentation sur des données fictives. Chaque page porte deux fois la mention « Aperçu de validation — Sans valeur de facture » ou sa traduction. L’outil reste dans `tests/support/invoice-pdf-validation-preview.js`. Le répertoire `tests` est exclu de l’image Docker.

## Ce que vérifie l’aperçu

- La langue des libellés doit être fournie explicitement avec `fr`, `en` ou `es`. Le texte du client et les libellés de taxes restent dans leur langue d’origine.
- Le fournisseur est celui de la pièce fictive, `FACTURATIONS` ou `WAVE`. Le rendu historique affiche encore `WAVE` dans les deux cas.
- Les lignes sont mesurées en points selon les métriques WinAnsi des polices PDF Helvetica, Helvetica Bold et Courier. Une page de 595 points réserve deux marges de 50 points. Les mots trop longs passent sur plusieurs lignes sans suppression de caractères.
- Chaque description et son calcul restent ensemble. Le dernier article accompagne les totaux. Un bloc qui ne tient pas sur une page est refusé.
- Le calcul demeure celui de `previewDraft`. Les montants s’affichent en CAD à deux décimales et les taux conservent trois décimales. La fonction n’ajoute aucun taux.

## Reproduire les contrôles

Depuis la racine du dépôt avec Node 20 ou 22, exécuter les commandes suivantes.

```sh
node --check tests/support/invoice-pdf-validation-preview.js
node --test tests/invoice-pdf-validation-preview.test.js tests/official-invoice-pdf.test.js tests/money-tax-static.test.js tests/draft-preview.test.js
```

Le test crée exclusivement des factures fictives en mémoire. Il appelle `renderInvoiceValidationPreview({ invoice, language, issuerProfile })`. Le profil est facultatif. Le résultat contient `kind: 'VALIDATION_PREVIEW_ONLY'` et `bytes`. La fonction utilise d’abord le rendu historique en mémoire pour conserver ses contrôles sur les lignes, les totaux, les taxes et le profil. Elle écarte ces octets et produit l’aperçu séparément.

Les tests couvrent les deux fournisseurs, les trois langues, les caractères hors WinAnsi, les incohérences de montant, les longues chaînes et 50 articles. Deux empreintes SHA-256 calculées sur les exemples fictifs de la révision `50b63fa0` protègent les versions historiques v1 et v2.

Un contrôle local complémentaire avec Poppler et PyMuPDF a porté sur 12 aperçus fictifs et 17 pages. Les trois suffixes auparavant coupés ont été retrouvés. La dernière limite de caractère observée était à 542,56 points. Les 50 articles et leurs calculs sont restés associés dans les deux variantes, avec et sans profil. Aucun de ces outils externes n’est requis par les tests Node.

## Périmètre de la revue

Le prototype ne change ni le rendu archivé, ni les versions, ni les autorisations. Il ne lit aucune base de données et ne vérifie aucune liaison légale entre une facture et un émetteur. Il ne crée aucun accès client. Aucune facture n’est émise, transmise ou remplacée. Les limites WinAnsi persistent.

Avant tout usage officiel, prévoir une revue des mentions et des langues, une stratégie de versionnement compatible avec les archives et une vérification indépendante des contrôles d’intégrité. Les [archives immuables](immutable-issued-invoice-pdf.md) et les [documents qualifiés](issuer-bound-qualified-pdf.md) restent soumis à leurs règles actuelles.
