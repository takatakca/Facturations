# Recette du lot 3 — envoi du PDF archivé par SMTP

## Appliquer le correctif

Partir de la branche qui contient les lots 1 et 2 et leurs migrations 047 et 048. Si la branche part de `e3e783d`, appliquer d’abord `FACTURATIONS-lot-1.patch`, puis `FACTURATIONS-lot-2-emission-native.patch`. Le lot 3 ajoute la migration 049. L’émission et l’archivage restent ceux du lot 2.

```sh
git apply --check /chemin/FACTURATIONS-lot-3-smtp.patch
git apply --index /chemin/FACTURATIONS-lot-3-smtp.patch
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

Le répertoire `preuve` doit être nouveau. Le test crée ses propres sociétés, clients et identifiants fictifs. Il ouvre un relais authentifié en TLS sur la boucle locale et capture le message après transmission SMTP. Les paramètres du relais métier ne sont pas requis. Pour répéter avec le rôle applicatif restreint, utiliser les étapes de création du rôle et d’attribution des droits de `.github/workflows/runtime-db-least-privilege.yml`, puis relancer le test avec l’URL de ce rôle.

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

1. Sur la facture native déjà émise, ouvrir la révision propriétaire et télécharger le PDF officiel. Contrôler l’adresse et l’empreinte affichées. L’émission et le téléchargement ne déclenchent aucun envoi.
2. La case « J’autorise l’envoi de ce PDF à cette adresse » et le bouton « Envoyer la facture par courriel » enregistrent une autorisation SMTP distincte. Une autorisation simulée antérieure reste historique. Le serveur vérifie l’empreinte des octets archivés juste avant de joindre le PDF au message.
3. Après l’envoi, la page affiche le résultat. Une répétition de la requête consulte la même tentative. Le résultat `CONFIRMED` correspond à l’acceptation SMTP du destinataire et du message par le relais. La réception par une boîte se démontre avec son fichier EML et l’archive.
4. Un refus définitif ou temporaire du relais donne `FAILED`, avec un code distinct pour les réponses 4xx et 5xx. Une acceptation incertaine donne `AMBIGUOUS`. Une interruption de processus peut laisser `IN_PROGRESS`. Relever la référence de tentative, le destinataire et l’heure, puis rechercher la référence dans les journaux du relais : elle figure avant le @ du Message-ID envoyé. Le formulaire ne réexpédie pas automatiquement une tentative démarrée.

Quand le transport métier est activé, le serveur utilise `FACTURATIONS_SMTP_HOST`, `FACTURATIONS_SMTP_USER`, `FACTURATIONS_SMTP_PASSWORD` et `FACTURATIONS_SMTP_FROM`. Le port facultatif `FACTURATIONS_SMTP_PORT` vaut 465 par défaut. Le transport utilise TLS implicite et vérifie le certificat du relais. Laisser le groupe de variables vide pour désactiver le transport.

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
