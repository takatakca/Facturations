# Lot 3 (049, SMTP) — préparation du rebase après 048 (2026-12-06)

**Statut : INTÉGRÉ dans une PR séparée (empilée sur le câblage navigateur du lot 2), non fusionné. Sections ci-dessous = préparation d'origine ; décisions : fournisseur `NATIVE`, câblage navigateur reconstruit (PR empilée), option runtime C toujours à trancher par le propriétaire. Aucun courriel réel envoyé.**

## Patch source (Drive, texte brut)
`FACTURATIONS-lot-3-smtp.patch` : export texte normalisé, SHA-256 **0ed9889e75622c1076655e9d035599f8ed1dce75079aafc2f179a5f0b5c23788** (identique à la recette), 21 fichiers. Il suppose le lot 2 **d'origine**.

## Vérifié
- `db/049_authorized_smtp.sql` : 1516 octets, git blob `489cdf66494564aa7aec45f0ee1b46e4b14315ed` (valeurs identiques à celles du patch). Appliquée après 001–048 (048 reconstruite) sur base jetable : succès. 049 ne dépend pas du SQL de 048 ; seule l'entrée du verrou (049 après 048, `lockedThrough` 49) est à recalculer.
- Dépendances demandées par le patch : `nodemailer` 10.6.3 et `smtp-server` 3.21.9 (dev) existent sur le registre npm. Leur ajout reste une décision à revoir (AGENTS.md : pas de dépendance spéculative).

## Pourquoi il ne s'applique pas tel quel
`git apply` sur la branche 048 (#190) : 9 fichiers rejetés. Au-delà du texte (README, WORKLOG, verrou), les écarts de fond sont :
1. Le lot 3 suppose le fournisseur de facture émise **`'FACTURATIONS'`** (`src/smtp-delivery.js`, requêtes `i.provider='FACTURATIONS'`) ; ma 048 reconstruite utilise **`'NATIVE'`**. Adaptation simple mais à trancher (nom définitif).
2. Il suppose, dans `src/issuance-authorization-store.js`, `getQualifiedPdf` et un `getAuthorization` renvoyant `issued`/`provider`, absents de la reconstruction.
3. Il suppose le parcours navigateur du lot 2 d'origine (`/authorize-issuance/pdf`, CSRF `facturations-native-issue-v1:`, émission depuis le formulaire) que la reconstruction n'a pas câblé.
4. `tests/smtp-delivery.integration.test.js` passe par ce parcours navigateur.

## Voie recommandée
(1) Décider le nom du fournisseur et la décision runtime (voir `RUNTIME_ISSUANCE_PRIVILEGE_DECISION_2026-12-06.md`); (2) reconstruire le câblage navigateur du lot 2 (route d'émission + téléchargement PDF) comme PR séparée; (3) appliquer alors le lot 3 en adaptant les points 1–2, recalculer le verrou (taille + blob SHA-1 de 049), exécuter `check:migrations`, `check`, `npm test`, la recette SMTP locale (relais TLS de test, `scripts/verify-smtp-receipt.py`) et l'étape CI runtime. Aucun envoi réel sans le oui explicite de Matt pour chaque item.
