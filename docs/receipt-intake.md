# API privée de réception des reçus — issue #187

## Routes

- `GET /internal/receipts` : OWNER authentifié uniquement; renvoie le jeton CSRF de session, la taille maximale (15 Mio) et les types PDF/JPEG/PNG autorisés.
- `POST /internal/receipts` : même origine HTTPS, cookie de session HttpOnly, header `X-CSRF-Token`, `X-Receipt-Filename`, type MIME exact; corps binaire brut. Contrôle de signature, extension, taille, anti-doublon scoped business. Stockage AES-256-GCM, puis métadonnées append-only dans PostgreSQL 053.
- `GET /internal/receipts/:id/content` : OWNER et même entreprise uniquement; téléchargement en pièce jointe, `no-store`, nosniff. L'identifiant de fichier est un UUID, jamais le chemin objet.

Les réponses de téléversement indiquent toujours `REVIEW_REQUIRED`, `accountingPosted:false`, `customerMessageSent:false`, `paymentTriggered:false`. Aucun OCR automatique, aucune dépense créée, aucune écriture comptable et aucune communication externe.

## Revue et correction par le propriétaire

Dans `/internal/receipts/review`, le dépôt signale un nouveau reçu (201) ou retrouve la même pièce (200). Un lien actualise la liste sur demande. Le formulaire de téléversement ne peut joindre que l’origine de l’application lorsque le coffre est activé.

Pour une même entreprise et un même reçu, la création et la décision prennent le même verrou transactionnel PostgreSQL. Le service revérifie la session OWNER après l’attente, puis relit les révisions. Une décision concerne uniquement la dernière révision en attente. Après un refus, le formulaire reprend les valeurs et transmet l’identifiant du brouillon refusé dans `previousDraftId`. La correction crée une révision distincte. Une soumission périmée ou répétée renvoie 409 et propose d’actualiser la page.

Une approbation antérieure empêche une nouvelle approbation ou la création d’un autre brouillon. L’approbation prépare une revue comptable sans inscrire de dépense au grand livre. Ces garanties concernent les écritures passant par le service. Elles ne modifient ni les données historiques ni les droits SQL. Les essais sur dossier temporaire avec clé éphémère ne certifient pas la restauration du volume de production et de son trousseau.

## Synthèse et contrôles avant rapprochement

La synthèse OWNER couvre l’entreprise entière, même lorsque la liste n’affiche que ses 100 reçus les plus récents. Elle compte les débits non rapprochés, les reçus sans approbation, les groupes de doublons possibles et les reçus approuvés plusieurs fois. Un débit non rapproché invite à chercher une pièce, sans prouver son absence. Les groupes comparent les derniers brouillons non refusés de pièces distinctes par fournisseur (casse et espaces extérieurs ignorés), date, devise et total. Une révision plus ancienne ne remplace jamais une dernière révision refusée dans ce calcul. Aucun rapprochement automatique.

Un reçu déjà approuvé plusieurs fois est exclu des choix de rapprochement et de comptabilisation. Les deux opérations vérifient aussi l’historique côté serveur sous le verrou du reçu et refusent chaque approbation ambiguë avec le statut 409. Une décision humaine sur les données historiques reste nécessaire. Un rapprochement valide ne comptabilise rien. Une écriture exige une confirmation distincte et deux comptes compatibles. Le test d’intégration vérifie le solde à zéro avant comptabilisation, puis une seule écriture équilibrée après deux requêtes concurrentes sur une base jetable.

## Extraction locale facultative

Le module d’extraction séparé refuse une suggestion si les montants sont ambigus, signés, contradictoires, si une devise étrangère est détectée ou si Tesseract produit un diagnostic. Même un avertissement bénin peut donc nécessiter la saisie manuelle. Une couche texte manquante dans un PDF, un total illisible ou une langue absente ne justifient jamais une approbation automatique. Vérifier Poppler, Tesseract et les modèles `fra` et `eng` sur l’hôte avant toute qualification. Aucun diagnostic brut ni contenu du reçu dans les journaux.

## Configuration privée

Les quatre variables suivantes doivent être définies ensemble, sinon l'API reste désactivée :
- `FACTURATIONS_RECEIPT_VAULT_DIRECTORY` : chemin absolu vers un volume privé durable monté.
- `FACTURATIONS_RECEIPT_VAULT_KEYS_JSON` : trousseau JSON (1 à 8 identifiants → clés hexadécimales de 32 octets).
- `FACTURATIONS_RECEIPT_VAULT_ACTIVE_KEY_ID` : clé active présente dans le trousseau.
- `FACTURATIONS_RECEIPT_VAULT_PERSISTENCE_ACK=1` : attestation explicite de l'opérateur que le chemin est un volume persistant dédié.

La clé est distincte de la clé TOTP. Aucun secret n'est committé. Le code ne peut pas prouver qu'un chemin est un volume persistant : l'opérateur doit confirmer le montage Coolify, les permissions, les sauvegardes chiffrées, la restauration et la rotation des clés avant d'activer les variables.

## Montage et reprise du coffre

Avant le démarrage, monter le volume durable et préparer le dossier privé en mode `0700`, accessible au compte du service. Le coffre refuse un dossier absent, un lien symbolique ou des droits inadéquats. Il ne crée aucun répertoire. Sous Linux, les accès passent par `/proc/self/fd`. Le service vérifie le périphérique et l’inode du dossier à chaque opération. Une substitution interrompt l’accès. Cette vérification ne certifie ni le support physique ni le volume choisi lors d’un nouveau démarrage.

Le dépôt synchronise le fichier et son répertoire avant de confirmer sa référence. Si la confirmation échoue, vérifier le montage avant de reprendre avec le même reçu. Le coffre authentifie et resynchronise un objet déjà publié en conservant sa clé initiale. Après une panne, préserver les fichiers temporaires et les objets sans métadonnées. Avant tout nettoyage ou retrait de clé, suspendre les écritures, inventorier les objets et rapprocher leur contenu authentifié des métadonnées sur une restauration isolée. Le système de fichiers doit prendre en charge les liens physiques et la synchronisation des répertoires.

Avant téléchargement ou confirmation d’un doublon, le service vérifie la correspondance entre la référence PostgreSQL et l’objet dérivé pour cette entreprise, la clé authentifiée, la taille, la signature du format et l’empreinte recalculée. Une pièce déjà présente sans ligne en base ne peut être reprise que si les octets concordent. Un écart bloque la demande avec HTTP 503, sans remplacement ni divulgation de la pièce. Vérifier ensemble la base restaurée, le volume et le trousseau avant de reprendre. Ces contrôles d’intégrité ne détectent pas les logiciels malveillants.

## Rapprochement hors ligne après restauration

Sur une copie isolée et stable du coffre dédié à **une seule entreprise**, arrêter les écritures. Le module `scripts/reconcile-receipt-restore.js` ne se connecte à aucun service et n’expose aucune route. Il réutilise les contrôles du coffre sur un dossier privé en mode `0700`, accessible en lecture et en écriture au compte de service. Le module effectue uniquement des lectures. Aucune pièce n’est supprimée, renommée ou recréée.

Appeler `await reconcileReceiptRestore({ directory, businessId, rows, expectedRows, keys, activeKeyId, maxEntries, maxBytes })` depuis l’exercice de récupération local. Fournir en mémoire le trousseau de récupération et l’ensemble des lignes de l’entreprise du même instantané. Chaque ligne doit contenir `business_id`, `fingerprint`, `object_key`, `encryption_key_id`, `size_bytes` et `mime_type`. Fournir séparément le nombre attendu de lignes. Un coffre partagé ou une extraction partielle fausseraient le décompte des objets sans référence.

Définir pour cet exercice un plafond de lignes et d’entrées du dossier (`maxEntries`, au plus 100 000) et un budget cumulé d’octets chiffrés à lire pour les objets référencés (`maxBytes`). Une limite dépassée, un décompte incohérent ou une lecture interrompue donne `complete: false` sans compteurs partiels. Un inventaire vide ne valide pas la reprise.

Le rapport indique les reçus vérifiés, dont ceux utilisant une clé antérieure, et le nombre de clés distinctes effectivement vérifiées. Il distingue références sans objet, objets sans référence, objets corrompus ou incohérents, clés inconnues, fichiers temporaires et entrées inattendues. Une clé inconnue peut aussi signaler une anomalie d’en-tête. Si `ok` vaut `false`, conserver les objets et examiner les écarts sur la copie isolée. Ce résultat ne confirme ni la provenance de l’instantané ni l’état du volume en production.

Les scénarios fictifs sont reproductibles avec `node --test tests/reconcile-receipt-restore.test.js`.

## Limites du premier incrément (historique)

- Pas d'interface utilisateur de revue ni de liste des reçus dans ce commit.
- Pas de workflow OCR → dépense persistée / révision / approbation.
- Pas de scan antivirus, de politique de rétention/purge, ni de journal d'accès de téléchargement.
- Les binaires Tesseract et Poppler ne sont pas installés ou vérifiés par ce changement.
- Pas d'import bancaire CSV/OFX ni rapprochement persistant.
- Aucun test sur Coolify/production; pas de reçu réel avant homologation.

## Tests

Tests HTTP avec OWNER synthétique : CSRF, upload, chiffrement au repos, téléchargement; refus STAFF; tests store tenant-scoped. PostgreSQL CI vérifie la migration 053 et les droits runtime existants.


## Interface de revue et brouillons de dépenses — incrément 8 décembre 2026

Le parcours OWNER `/internal/receipts/review` liste les reçus existants, permet le téléchargement via l'API existante, la saisie manuelle de date/fournisseur/sous-total/TPS/TVQ/total CAD et la persistance append-only d'un brouillon dans les tables déjà verrouillées de migration 053. L'OWNER peut approuver pour revue comptable ou refuser; chaque décision est append-only, tenant-scoped, contrôlée par une session OWNER DB vivante et CSRF same-origin. L'approbation n'est PAS une écriture comptable (`booked=false`, aucun journal), ne déclenche aucun paiement, email ou émission.

OCR non branché : Tesseract/Poppler restent non certifiés sur l'hôte; aucune lecture OCR automatique. Pas de scan antivirus ni de politique de rétention/log d'accès. Les lignes bancaires ne sont pas importées/persistées; le parseur CSV #227 reste pur. Aucun grand livre double entrée ni Checkout autonome n'est ajouté.


Correctif CI du 8 décembre : erreur de syntaxe due à l'échappement SQL dans le nouveau module de revue détectée et corrigée; Content-Type POST strict; nouvelle CI requise sur le commit correctif.


## Upload navigateur OWNER

Lorsque les quatre variables privées du coffre sont présentes, la page de revue affiche un formulaire local PDF/JPEG/PNG. Un script servi par l'application, accessible uniquement à OWNER, demande le jeton CSRF à `GET /internal/receipts`, vérifie localement taille/MIME puis transmet le binaire brut par POST same-origin. Le serveur refait toutes les validations et chiffre le fichier. Aucun CDN, script tiers ou envoi externe. Si le coffre n'est pas configuré, le formulaire n'est pas affiché.


Le script d'upload est un fichier logique servi par la route OWNER-only `/internal/receipts/upload.js` avec `script-src 'self'`; la page ne charge aucun script tiers. Le formulaire et son script sont absents si le coffre n'est pas configuré.


Formulaire de téléversement navigateur : affiché uniquement si le coffre privé est configuré; script local servi à OWNER par `/internal/receipts/upload.js`, même origine, CSP `script-src 'self'`, pas de CDN. L'API existante applique le CSRF, le MIME, la signature et la limite de 15 Mio.


## Certification du parcours de revue — 8 décembre 2026, 04:10 EST

HEAD certifié avant mise à jour documentaire : `546b094a8df2b986f89be0cef5c79ca5eeeffb84`, CI PR 4/4 SUCCESS. Node20/22 : 489 tests, 488 pass, 0 fail; backup/restore CI synthétique 45 tables / 815 lignes. Parcours livré : interface OWNER, upload browser conditionnel au coffre configuré, saisie manuelle, dépense persistée append-only et revue OWNER append-only. Aucun ledger posting ni paiement/email. Cette CI ne prouve pas le volume, la clé, le backup/restore, la DB ou le déploiement de production.


## CI finale du parcours reçu/dépense — 8 décembre 2026

HEAD documentaire exact `2cbbe17f637082cec2a18b58ecc802263c61b4c3` : 4/4 workflows PR SUCCESS. Node20/22 : 489 tests, 488 pass, 0 fail; `npm run check`, vérification docs, Chromium Editor, MFA/PostgreSQL et runtime least privilege PASS. Backup/restore CI synthétique 45 tables/815 lignes. Le parcours OWNER de revue des reçus, upload conditionnel au coffre et brouillons/approbations append-only est couvert par la CI; aucun test LIVE ni vraie sauvegarde production.


HEAD documentaire `7a2787522ea70114dd94138a72da32467cad922a` certifié 4/4 workflows PR SUCCESS le 8 décembre 2026. Node20/22 489 tests, 488 pass, 0 fail; drill CI synthétique 45 tables/815 lignes. Aucune homologation production.


## Import bancaire persistant — incrément proposé du 9 décembre 2026

La migration 054 ajoute trois tables séparées et append-only : lots d'import CSV, lignes bancaires normalisées et liens de rapprochement. Elle ne modifie pas la migration 053 ni les tables de reçus/dépenses. Le store src/bank-import-store.js réutilise le parseur CSV strict de main, exige une session OWNER vivante tenant-scoped, persiste les lignes sans conserver le CSV source et rend l'import idempotent par empreinte SHA-256 du fichier.

Le rapprochement est manuel et OWNER-only. Il ne propose que des lignes de débit et des dépenses ayant reçu la décision OWNER APPROVED_FOR_ENTRY_REVIEW; l'égalité de montant, une date dans une fenêtre de cinq jours et une preuve textuelle fournisseur sont requises. Les liens sont append-only et uniques par transaction/dépense. Aucun rapprochement automatique, aucune écriture dans un grand livre, aucun paiement ou courriel. L'interface bancaire et les rapports ne sont pas encore raccordés; la CI de ce nouvel incrément doit passer avant d'annoncer sa disponibilité.


Migration 055 (distincte de 053) ajoute une garde PostgreSQL pour les rapprochements bancaires : dépense approuvée OWNER, ligne bancaire de débit et montant exact; l'application impose en plus la date et la preuve fournisseur. Elle ne modifie pas le parcours reçu/dépense ni le schéma 053.


## État 9 décembre 2026

PR #229 ajoute le parcours OWNER /internal/receipts/review : liste et téléchargement des reçus, upload navigateur conditionnel au coffre privé, saisie manuelle CAD, persistance des brouillons de dépenses et approbation/refus OWNER append-only sur les tables de migration 053. Aucune écriture comptable n'est créée. Les migrations 054/055 ajoutent les tables et gardes d'import bancaire, mais ne modifient pas 053. La revue FreshBooks est déjà faite.
