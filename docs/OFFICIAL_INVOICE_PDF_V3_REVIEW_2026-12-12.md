# Facturations — candidat de rendu PDF officiel v3 (révision séparée)

Statut : **PR BROUILLON — NON ACTIVÉE, NON FUSIONNÉE, SANS ÉMISSION**. Proposition technique à partir du `main` de référence `50b63fa011b26bb1eb5341653ce8b1aaafecad03`. Les choix juridiques, fiscaux et d'activation restent réservés à Matt.

## Défaillance reproduite sur le rendu officiel hérité

Le générateur `src/official-invoice-pdf.js` écrit « Fournisseur / Provider: WAVE » même lorsque l'enregistrement signé a `provider='FACTURATIONS'`. Sa pagination historique découpe les lignes séparément, ce qui peut isoler la description d'un article de son calcul ou dépasser la marge. Le prototype [#308](https://github.com/takatakca/Facturations/pull/308) a documenté ces limites sur données fictives; ce dossier utilise une **implémentation v3 distincte**, sans dépendre de la fusion de #308.

## Proposition isolée et versionnée

Le module pur `src/official-invoice-pdf-v3.js` expose **uniquement** :
- `renderIssuedInvoicePdfV3({ invoice, language, issuerProfile })`, avec `language` explicitement `fr`, `en` ou `es`, un snapshot `ISSUED_CONFIRMED` avec `deliveryState='NOT_AUTHORIZED'`, et un profil émetteur `VERIFIED` obligatoire ;
- une réponse `{ renderVersion: 'invoice-pdf-v3-issuer-winansi', bytes }`, différente du `Buffer` retourné par les moteurs historiques. Un appelant doit donc faire un branchement **explicite** et persister le bon `renderVersion`; aucune intégration n'est fournie dans cette PR.

Le contenu propose le fournisseur réellement inscrit (`FACTURATIONS` ou `WAVE`), les libellés FR/EN/ES, les montants CAD à centimes entiers et taux validés par le snapshot, et un emballage de lignes mesuré selon les polices PDF déclarées. Chaque article forme un bloc indivisible avec son calcul; le dernier article accompagne les totaux. **Chaque page après la première répète le numéro officiel de la facture**, avec un libellé localisé mesuré en Helvetica Bold et placé entre l'en-tête et les articles. L'espace est limité à deux lignes, sans chevauchement : les lignes de référence utilisent les coordonnées verticales 744 et 732 points, et le premier article des pages suivantes débute au plus haut à 700 points (724 points sur la première page), sans réduire la marge inférieure de 80 points. Les tests lisent les flux PDF et vérifient ces coordonnées. Tout numéro trop long est refusé avec `PDF_V3_CONTINUATION_REF_TOO_LONG`, jamais tronqué. Un bloc plus grand qu'une page échoue de façon fermée. Les textes variables sont encodés en hexadécimal WinAnsi dans le contenu PDF. Les notes restent soumises au validateur immuable existant : celui-ci refuse les retours à la ligne (`INVALID_NOTES`), et v3 ne le contourne pas. Les caractères non pris en charge provoquent un refus, jamais une substitution silencieuse.

Le moteur **réutilise les validations existantes** de snapshot et de profil, exposées en deux exports additionnels dans `official-invoice-pdf.js`. Il recalcule en plus `computeIssuerProfileHash(profile)` à partir des champs légaux, des coordonnées et des numéros de taxes fournis et refuse un profil marqué `VERIFIED` dont l'empreinte ne correspond plus (`PDF_V3_ISSUER_PROFILE_HASH_MISMATCH`). **Ceci contrôle l'intégrité des champs, pas l'existence, la validité juridique ni l'appartenance à l'entreprise : le futur store reste responsable de la provenance de la vérification et du tenant.** **Aucune instruction de rendu v1/v2 n'est changée.** Le moteur v3 n'accède ni à PostgreSQL, au réseau, au serveur HTTP, aux archives, à Stripe, à SMTP ni à un client réel.

## Empreintes historiques et tests

La régression compare les octets exacts du moteur historique v1 et v2 sur les mêmes fixtures synthétiques, calculés à partir du commit de référence :

- sans profil (v1) : `1aa01fb619ac6d2b9f971166035d0ad11366b8d6172d9b8900f7712a045aa842`
- avec profil vérifié (v2) : `4bc09f5f0fbf3ff6ea319a8eebb1ca18e2bb59fdfe4cdc0dda99b4dbe13cd0fb`

Le nouveau test `tests/official-invoice-pdf-v3.test.js` vérifie les trois langues, les deux fournisseurs, l'émetteur vérifié, le numéro de facture, les taxes, les calculs et la déterminisme ; les montants/snapshots/identités altérés, les profils `VERIFIED` avec nom, adresse, taxes ou empreinte modifiés, les caractères hors WinAnsi, le bloc trop long, les notes multilignes et les 50 articles avec pagination groupée. Il contrôle les tables historiques et les versions immuables existantes.

Commandes de validation dans la CI de PR :
```sh
npm run check
node --test tests/official-invoice-pdf-v3.test.js tests/official-invoice-pdf.test.js
```

L'ensemble de la CI ordinaire (Node 20/22, Chromium, PostgreSQL jetable et privilèges) demeure requis sur le SHA exact de la PR. Une CI verte **ne vaut pas** homologation légale, de rendu sur toutes les polices ou du LIVE.

## Barrières avant toute activation

1. **Matt et juriste/comptable :** approuver les mentions légales et fiscales, l'intitulé du fournisseur, les versions linguistiques et l'identité de l'émetteur. L'identité de responsable Loi 25 reste à confirmer séparément.
2. **Revue indépendante PDF :** tester les dimensions physiques, la coupure des mots, l'accessibilité, les caractères non-WinAnsi et les supports d'impression. Aucun moteur Unicode n'est intégré ici.
3. **Stratégie de versionnement des archives :** garder `invoice-pdf-v1-winansi` et `invoice-pdf-v2-issuer-winansi` et leurs hashes immuables **inchangés**. Concevoir une migration additive ou un point de sélection explicite uniquement après autorisation; ne jamais régénérer, réécrire ni remplacer un PDF déjà archivé.
4. **Tests E2E sous autorisation :** base PostgreSQL dédiée, profil émetteur réel vérifié, provenance/empreinte d'archives, chemin de téléchargement authentifié et contrôles de non-envoi avant d'activer un nouveau rendu officiel. Toute émission/destinataire/livraison reste une approbation distincte.

**Aucun merge ni déploiement demandé.** Aucun secret, facture client, paiement, transport, contact externe, migration SQL, compte ou archive n'est touché par cette PR.


## Recette complémentaire — frontière d'intégration PostgreSQL (13 décembre 2026)

Revue différentielle sur a1e93652664df32b95bb966f950ddca6d697760b : `src/qualified-invoice-document-store.js` appelle `renderer(invoice, profile)`, exige un Buffer et impose `invoice-pdf-v2-issuer-winansi` à l'INSERT. Le résultat v3 est un objet versionné. La migration verrouillée 043 impose elle aussi v2 dans `facturations_qualified_document_byte_integrity_check`, même si les octets PDF et leur SHA-256 sont valides. Les uniques (business_id, binding_id) et (business_id, issued_invoice_id), les FK par locataire et l'immutabilité de 016 interdisent d'écraser ou d'ajouter une seconde archive au hasard.

Nouveau scénario dans `tests/qualified-invoice-document.integration.test.js`, sur les fixtures existantes de PostgreSQL jetable uniquement : le moteur v3 produit un vrai PDF synthétique ; le store historique refuse son objet (INVALID_QUALIFIED_PDF_BYTES) ; l'INSERT avec chaîne tenant/profil/source valide, version v3 et SHA-256 correct doit échouer sur la contrainte 043 (23514). Zéro archive après les deux refus ; ensuite le parcours historique v2 produit son propre document, garde sa version et son empreinte et reste idempotent. Résultat CI à vérifier sur le nouveau HEAD, aucune affirmation de réussite avant logs.

La compatibilité n'est donc **pas** obtenue en passant simplement `v3.bytes` au store v2 : cela risquerait d'étiqueter ces octets v2. La prochaine intégration après revue/accord distinct de Matt exige une migration additive (061 ou prochain numéro libre, jamais modification 016/043 ni du verrou existant), une sélection explicite et persistée de version lors de la première matérialisation, et un choix stable de langue. Les archives v1/v2 déjà présentes sont relues et vérifiées, jamais rerendues en v3 ; publication et téléchargement doivent conserver les mêmes liens tenant, client, hash, révocation et autorisations. Tester versions inconnues, conflit de langue/version à la reprise, accès croisés, hash erroné, rollback, restauration et droits runtime. Le choix exact du modèle de persistance, les mentions légales, le rendu visuel et la revue indépendante restent à homologuer.

Ce lot ajoute seulement une recette et la documentation ; aucun changement des sources de production, des migrations, des workflows ou des routes.
