# Recette du lot 3 — envoi du PDF archivé par SMTP

## Préparer la recette locale

Le lot 3 est intégré depuis la PR #192. Utiliser les migrations verrouillées du dépôt. La 047 ajoute le catalogue, la 048 reconstruit l’émission native (#190), la 049 autorise la livraison et la 050 renomme le fournisseur NATIVE en FACTURATIONS. Le SQL de la 049 est identique au lot 3 conservé dans Drive. Ce dernier référence une ancienne version de la 048. Ne pas réappliquer ce correctif historique. Voir le [rapprochement du ticket #182](https://github.com/takatakca/Facturations/issues/182#issuecomment-7604320689).

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check:migrations
npm run check:project-docs
npm run check
```

## Refaire la réception sur sa machine

Prérequis locaux : Node 20 ou 22, PostgreSQL 16, Python 3 et OpenSSL. Utiliser une base jetable nommée `facturations_test` sur `127.0.0.1`. Définir `FACTURATIONS_TEST_DATABASE_URL` dans le terminal local avec le compte propriétaire de cette base. Le test refuse de fonctionner si `FACTURATIONS_DATABASE_URL` est définie.

```sh
node scripts/setup-test-db.js
receipt_parent=$(mktemp -d)
FACTURATIONS_SMTP_TEST_RECEIPT_DIR="$receipt_parent/preuve" \
  node --test tests/smtp-delivery.integration.test.js
```

Le répertoire `preuve` doit être nouveau. Le test crée ses propres sociétés, clients et identifiants fictifs. Il ouvre un relais authentifié en TLS sur la boucle locale et capture le message après transmission SMTP. Les paramètres du relais métier ne sont pas requis.

### Contrôle du rôle applicatif avant transport

La migration 051 couvre l’émission, la reprise et la lecture du PDF. La recette avec le propriétaire de la base ne garantit pas que le rôle applicatif puisse livrer le document. Sur la base jetable à deux rôles du workflow `runtime-db-least-privilege`, lancer `node --test tests/runtime-native-issuance.integration.test.js`. Vérifier que le sous-test SMTP a réellement été exécuté. Sans les deux URL de test locales, le test est ignoré.

Le sous-test reproduit deux erreurs PostgreSQL `42501` distinctes sur des verrous `FOR KEY SHARE`. Il vérifie que la base ne conserve aucune ligne de l’étape rejetée.

| Étape | Garde | Table verrouillée |
| --- | --- | --- |
| Autorisation du PDF | 044 | `facturations_qualified_invoice_documents` |
| Préparation de la tentative | 034 | `facturations_delivery_authorizations` |

Pour isoler le second refus, le propriétaire de la base jetable prépare uniquement le prérequis fictif. Le rôle applicatif tente ensuite la préparation. Aucun transport SMTP n’est créé dans ce sous-test. Un résultat vert confirme les deux refus et l’absence d’écriture partielle. **La livraison sous ce rôle demeure bloquée.**

La [décision sur la 051](RUNTIME_ISSUANCE_PRIVILEGE_DECISION_2026-12-06.md) réserve les fonctions de livraison à une décision séparée. Conserver les droits directs actuels. Après accord et revue du correctif, remplacer les deux attentes de refus par des contrôles positifs sous le rôle restreint. Conserver les tests de refus du mauvais destinataire, de non-duplication et d’intégrité du PDF. La garde 035 remplacée par la 038 concerne les reçus simulés.

## Comparer les deux fichiers indépendamment

Dans le jeu de preuve livré, `FAC-1.pdf` provient de la route privée de téléchargement de l’archive. `FAC-1.eml` est le message MIME reçu par le relais de test. `receipt.json` contient le destinataire, le Message-ID enregistré par le service et l’empreinte calculée. Depuis la racine du dépôt, indiquer le répertoire issu du test ou celui du ZIP décompressé.

```sh
preuve="$receipt_parent/preuve"
message_id=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["messageId"])' "$preuve/receipt.json")
python3 scripts/verify-smtp-receipt.py \
  --eml "$preuve/FAC-1.eml" --archive "$preuve/FAC-1.pdf" \
  --number FAC-1 --recipient client@example.test --message-id "$message_id"
```

Le vérificateur exige le bon Message-ID, un seul destinataire dans le champ To et une seule pièce jointe nommée `FAC-1.pdf` de type `application/pdf`. Il décode le MIME puis compare tous les octets au PDF téléchargé. Le code de sortie est zéro quand ils concordent. Chaque nouvelle exécution crée de nouvelles données d’émission et peut produire une empreinte différente. Pour un message obtenu dans une boîte de recette, prendre le Message-ID affiché dans le portail et exporter le message original au format EML depuis cette boîte.

## Parcours propriétaire et interprétation

1. Sur la facture FACTURATIONS déjà émise, ouvrir la révision propriétaire et télécharger le PDF officiel. Contrôler l’adresse et l’empreinte affichées. L’émission et le téléchargement ne déclenchent aucun envoi.
2. La case « J’autorise l’envoi de ce PDF à cette adresse » et le bouton « Envoyer la facture par courriel » enregistrent une autorisation SMTP distincte. Une autorisation simulée antérieure reste historique. Le serveur vérifie l’empreinte des octets archivés juste avant de joindre le PDF au message.
3. Après l’envoi, la page affiche le résultat. Une répétition de la requête consulte la même tentative. Le résultat `CONFIRMED` correspond à l’acceptation SMTP du destinataire et du message par le relais. La réception par une boîte se démontre avec son fichier EML et l’archive.
4. Un refus définitif ou temporaire du relais donne `FAILED`, avec un code distinct pour les réponses 4xx et 5xx. Une acceptation incertaine donne `AMBIGUOUS`. Une interruption de processus peut laisser `IN_PROGRESS`. Relever la référence de tentative, le destinataire et l’heure, puis rechercher la référence dans les journaux du relais : elle figure avant le @ du Message-ID envoyé. Le formulaire ne réexpédie pas automatiquement une tentative démarrée.

Quand le transport métier est activé, le serveur utilise `FACTURATIONS_SMTP_HOST`, `FACTURATIONS_SMTP_USER`, `FACTURATIONS_SMTP_PASSWORD` et `FACTURATIONS_SMTP_FROM`. Le port facultatif `FACTURATIONS_SMTP_PORT` vaut 465 par défaut dans le code; pour le relais Gmail de l'agence, la décision propriétaire du 7 décembre 2026 est `smtp.gmail.com:587` avec STARTTLS (`secure:false`, `requireTLS:true`). Le port 465 conserve le TLS implicite. Dans tous les cas, le certificat du relais est vérifié. Laisser le groupe de variables vide pour désactiver le transport.

## Critères d’acceptation

| Scénario | Résultat attendu |
| --- | --- |
| Confirmation, empreinte, identifiant du PDF ou adresse modifiés | Conflit avant tout message |
| Session absente ou révoquée, origine ou jeton CSRF invalide, case non cochée | Requête refusée |
| Autorisation historique simulée | Inutilisable pour préparer la tentative SMTP |
| Deux soumissions concurrentes, puis une répétition | Un seul message capturé pour la facture |
| PDF téléchargé et pièce jointe reçue | Octets et SHA-256 identiques |
| Pièce jointe altérée ou Message-ID différent | Vérification en échec |
| Relais qui refuse le destinataire (451 ou 550) | Aucune copie reçue, motif persistant |
| Réponse perdue après acceptation par le relais | Tentative incertaine, aucune deuxième copie lors de la relance |
