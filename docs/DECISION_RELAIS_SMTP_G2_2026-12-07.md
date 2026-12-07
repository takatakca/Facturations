# Décision G2 (suite) — choix du relais SMTP : Gmail SMTP de l'agence (décision du propriétaire, 2026-12-07)

**Aucun relais n'est choisi par un agent.** Ce document prépare la décision ; il n'active rien, ne crée aucun compte, ne contient aucun secret. Complète `REVUE_DEPENDANCES_G2_2026-12-07.md` (dépendances `nodemailer` 10.6.3 et `smtp-server` 3.21.9 : revue technique faite, décision G2 au propriétaire).

## Ce que le code exige du relais (vérifié dans `src/smtp-delivery.js`)
- SMTP **TLS implicite** (`secure: true`, port 465 par défaut) ou **STARTTLS sur le port 587** (`secure: false`, `requireTLS: true`, support ajouté dans `src/smtp-delivery.js` par la PR qui porte cette décision) ; TLS ≥ 1.2, certificat vérifié (`rejectUnauthorized: true`) dans les deux cas. Les autres ports gardent le TLS implicite.
- Authentification par utilisateur et mot de passe (`FACTURATIONS_SMTP_USER`, `FACTURATIONS_SMTP_PASSWORD`) ; expéditeur `FACTURATIONS_SMTP_FROM` (une seule boîte, adresse stricte) ; hôte `FACTURATIONS_SMTP_HOST`.
- Un seul destinataire par message, pièce jointe PDF archivée, résultat `CONFIRMED` = acceptation SMTP du relais (pas une preuve de lecture ni de boîte de réception), `AMBIGUOUS` si la réponse est perdue.
- Rebonds : le code **ne traite pas** les rebonds asynchrones (exigence de la liste de finalisation, non faite).

## Critères pour choisir (à remplir par Matt)
| Critère | Question |
|---|---|
| Domaine d'envoi | L'expéditeur sera-t-il sur `bolon.ca` ou un autre domaine ? SPF, DKIM et DMARC doivent être publiés pour ce domaine (opération DNS du propriétaire). |
| Hébergement des données | Le relais est-il au Québec/Canada ? (lié à l'évaluation Loi 25, voir le brouillon de politique) |
| Port 465 TLS implicite | Pris en charge ? |
| Rebonds et plaintes | Le fournisseur expose-t-il un journal ou webhook de rebonds ? |
| Coût et limites d'envoi | Plafond quotidien suffisant pour le volume de factures ? |
| Sous-traitant | Entente écrite possible (Loi 25) ? |

## Options à considérer (sans recommandation d'un fournisseur nommé)
1. **Boîte courriel de l'hébergeur actuel** du domaine (MochaHost, si le plan expose SMTP sur 465) : le plus simple ; réputation partagée, peu de visibilité sur les rebonds.
2. **Service de courriel transactionnel dédié** : meilleure délivrabilité et journaux de rebonds ; nouveau sous-traitant à documenter.
3. **Relais auto-hébergé** : contrôle total, charge d'exploitation et de réputation élevée ; déconseillé pour le volume prévu.
Les offres, ports et prix changent : à vérifier par le propriétaire auprès du fournisseur, non vérifié ici.

## Après la décision (aucune de ces étapes n'est faite)
1. Créer le compte/la boîte et publier SPF/DKIM/DMARC (propriétaire).
2. Poser les cinq variables `FACTURATIONS_SMTP_*` dans Coolify (secrets, propriétaire) — jamais dans GitHub.
3. Un seul courriel d'essai vers une adresse que Matt désigne, avec son « oui » explicite pour cet envoi ; relever la réception réelle.
4. Rebonds : PR de développement séparée (non commencée).

## Décision du propriétaire (2026-12-07)
- [x] Relais retenu : **Gmail SMTP de l'agence — `smtp.gmail.com`, port 587 (STARTTLS)**, le même que takatak-v1. Expéditeur : boîte Gmail de l'agence (à confirmer par Matt ; SPF/DKIM/DMARC du domaine d'envoi à vérifier par le propriétaire).
- [ ] Mot de passe d'application Gmail à créer par Matt (compte Google avec validation en deux étapes) — **jamais dans GitHub** ; posé comme `FACTURATIONS_SMTP_PASSWORD` dans Coolify avec `FACTURATIONS_SMTP_HOST=smtp.gmail.com`, `FACTURATIONS_SMTP_PORT=587`, `FACTURATIONS_SMTP_USER` et `FACTURATIONS_SMTP_FROM` (secrets, propriétaire).
- [ ] G2 : dépendances acceptées (10.6.3 / 3.21.9) ou montée 10.6.4 en PR séparée.
- [ ] Un seul courriel d'essai vers une adresse que Matt désigne, avec son « oui » explicite pour cet envoi ; relever la réception réelle. La route SMTP reste inerte sans configuration.
