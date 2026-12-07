# Preuve externe /health et /ready — 2026-12-06 23:49 UTC

**Portée : HTTPS public + disponibilité PostgreSQL seulement.** Ce n'est PAS une preuve de production prête.

## Observé (sonde en lecture seule, GitHub Actions)
- Exécution [47718444415](https://github.com/takatakca/Facturations/actions/runs/47718444415) (`workflow_dispatch`, `production-readonly-proof.yml`), commit sondé `9e63d5a28bb3d7ea579cd270d2c51a46924451da` (= `main` après #190, #191, #192) : **succès**.
- `https://facturations.bolon.ca/health` → **200**, TLS de confiance (échéance 2027-03-06T20:06:13Z).
- `https://facturations.bolon.ca/ready` → **200**, TLS de confiance (même échéance).
- Exécutions précédentes (6c60095a) : échec `DEPTH_ZERO_SELF_SIGNED_CERT` (20:26 et 20:47 UTC). Le certificat est donc passé d'auto-signé à de confiance entre 20:47 et 23:49 UTC (cause non observée ; geste propriétaire Coolify supposé, non attribué).

## Ce que 200 sur /ready prouve — et ne prouve pas
- Prouve : le service répond, le rôle runtime lit `invoice_customers` et `facturations_catalog_products` (donc la base contient au moins les tables jusqu'à 047 et les droits SELECT correspondants).
- Ne prouve PAS : le SHA réellement déployé (`releaseShaVerified:false` dans la sortie de la sonde), le nombre de migrations appliquées (48/49 inconnu : `ops:prepare-db` n'est pas visible d'ici), la connexion/MFA du propriétaire, Stripe, ni l'émission ou l'envoi réels.

## Reste à prouver (propriétaire, voir RUNBOOK_FUSION_190_192_2026-12-06.md)
1. Révision servie = `9e63d5a` (journal de déploiement Coolify).
2. `ops:prepare-db` : 49/49 sur la base dédiée, puis `check:runtime-db` PASS.
3. Connexion OWNER + MFA ; décisions G1 (option runtime C) et G2 (dépendances) ; secrets.
4. Aucun envoi, facture ou paiement réel sans le oui explicite de Matt pour chaque item.
