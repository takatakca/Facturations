# G2 — Revue des dépendances `nodemailer` 10.6.3 et `smtp-server` 3.21.9 (2026-12-07)

**Statut : revue technique préparée par un agent. La décision G2 reste au propriétaire.** Rien n'a été installé en production, rien n'a été envoyé.

## Ce qui est vérifié (commandes rejouables)
| Élément | Constat | Preuve |
|---|---|---|
| Portée | `nodemailer` 10.6.3 = **runtime** (dépend de rien) ; `smtp-server` 3.21.9 = **devDependency** (tests/recette seulement, jamais chargé par `src/`). | `package.json`; `grep -rn "require('smtp-server')" src` → aucun résultat |
| Épinglage | Versions exactes (sans `^`), intégrité SHA-512 dans `package-lock.json`, source `registry.npmjs.org`. | `package-lock.json` |
| Arbre transitif ajouté | `punycode.js` 2.3.1 (MIT), via `smtp-server`, dev seulement. Aucun autre paquet. | `npm ls --all` |
| Licences | nodemailer MIT-0, smtp-server MIT-0, punycode.js MIT. | métadonnées des paquets installés |
| Scripts d'installation | Aucun `preinstall` / `install` / `postinstall` sur les trois paquets. | `package.json` de chaque paquet |
| Moteur | Node ≥ 20 (CI: 20 et 22). | champ `engines` |
| Vulnérabilités connues | `npm audit` et `npm audit --omit=dev` : **0 vulnérabilité**. | exécuté le 2026-12-07 |
| Usage dans le code | Un seul point d'entrée : `src/smtp-delivery.js` → `createTransport` avec `secure:true`, TLS ≥ 1.2, `rejectUnauthorized:true`, délais bornés, `disableFileAccess` et `disableUrlAccess` à `true`. Inactif sans les variables `FACTURATIONS_SMTP_*` (route SMTP en 404). | `src/smtp-delivery.js` |

## Mise à jour disponible (non appliquée)
`nodemailer` **10.6.4** a été publié le 2026-12-06. Comparaison des deux archives (`npm pack` + `diff`) : changement limité à `smtp-connection` (rapport correct d'un refus pipeliné quand le serveur ferme la connexion avant la réponse à DATA), un service prédéfini (BOL Mail) et un lien du README. Aucune dépendance ajoutée, aucun script, `engines` identique. **Aucune correction de sécurité annoncée.** Recommandation : rester sur 10.6.3 jusqu'à la décision G2, puis évaluer 10.6.4 dans une PR séparée (la correction de refus pipeliné améliore l'exactitude des erreurs d'envoi). `smtp-server` 3.21.9 est déjà la dernière version.

## Risques résiduels (non éliminés par cette revue)
- Revue **non** faite : lecture ligne à ligne du code de nodemailer ; la confiance repose sur l'intégrité du lockfile, l'absence de scripts et le niveau d'audit npm.
- Le premier envoi SMTP réel n'a **pas** eu lieu ; seul un relais local TLS en boucle a servi à la recette. Réception réelle non prouvée.
- La disponibilité d'une nouvelle version 10.6.4 la veille montre un paquet très actif : prévoir un suivi des avis (Dependabot ou `npm audit` en CI).

## Décision demandée au propriétaire
- [ ] G2 accepté : garder `nodemailer` 10.6.3 et `smtp-server` 3.21.9 tels quels.
- [ ] G2 accepté avec montée à `nodemailer` 10.6.4 (PR séparée, mêmes tests).
- [ ] G2 refusé : retirer le lot SMTP (la route `…/smtp` est déjà inerte sans configuration).

Aucun envoi réel n'est autorisé par G2 ; chaque envoi exige le oui explicite de Matt (G4).
