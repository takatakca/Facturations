# Revue des dépendances — Facturations (2026-12-07)

**Portée :** étape 6 de `FINALISATION_AUDIT_2026-12-07.md` (vérification de sécurité des versions). Lecture seule ; **aucune dépendance mise à jour**, aucune revue de mise à jour n'a été faite.

**Base :** main `5219f03`.

## Constats (commandes exécutées dans une session de développement)
- `npm audit` : 0 vulnérabilité connue (0 info/low/moderate/high/critical) sur 17 paquets (15 prod, 2 dev, 1 optionnel). Ce résultat dépend de la base d'avis npm au moment de l'exécution et ne remplace pas une revue humaine.
- Dépendances directes : `nodemailer` (épinglé 10.6.3), `pg` (^8.13.0, résolu 8.23.0), `smtp-server` (dev, épinglé 3.21.9). Aucun pilote MongoDB, aucune dépendance Resend.
- `npm outdated` : `nodemailer` 10.6.3 → 10.6.4 disponible ; `pg` 8.23.0 → 8.23.1 disponible. Le contenu de ces versions n'a pas été examiné ici.
- `pg-native` : dépendance optionnelle non installée (normal).
- `check:migrations` : PASS, verrou 001–051. `check:project-docs` : PASS.

## Non fait / à décider
- Mettre à jour `nodemailer` (chemin d'envoi SMTP, sensible) et `pg` : à faire dans une PR dédiée, après lecture des notes de version et passage de la CI ; le choix revient au propriétaire/à l'opérateur.
- Aucune automatisation (par ex. alertes de dépendances) n'est configurée dans le dépôt ; à décider.
- Cette revue ne couvre ni l'image de conteneur, ni Node.js, ni le système de l'hôte.
