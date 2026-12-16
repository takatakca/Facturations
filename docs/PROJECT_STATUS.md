# Facturations

## État opérationnel — 14 décembre 2026, 14:45 HNE

**Verdict : NON FINALISÉ / disponibilité non certifiée en continu.** Le dernier contrôle public GitHub-hosted vérifié à `2026-12-14T19:45:50.880Z` (14:45:50 HNE), run `49207464800`, job `151962312247`, rapporte `GET /health=200` et `GET /ready=200`, `ok:true`, TLS approuvé, certificat jusqu’au `2027-03-06T20:06:13Z`, et le SHA `f5d6f0302686dcbcd67dbb57a150359bf9735703` sur les deux routes (`releaseShaVerified=true`). Cela prouve que le public servait bien le `main` attendu à cet instant.

Des sondes précédentes le 14 décembre ont également retourné `ECONNREFUSED` et `HTTP_503`, dont une page d’hébergement `HOSTING_SITE_NOT_AVAILABLE`. Le PASS le plus récent ne prouve pas une disponibilité stable/continue. **P0 issue #184 reste OPEN.**

CI push du SHA exact main : `49374474694` Wave connector/draft SUCCESS; `49374474620` Chromium MFA/PostgreSQL SUCCESS; `49374474903` Chromium editor smoke SUCCESS; `49374474584` runtime DB least privilege SUCCESS. Ces workflows testent le code/fixtures; seule la sonde publique séparée atteste les routes HTTPS à son horodatage. Les probes des PR documentaires/diagnostiques ne sont pas une preuve LIVE.

État dépôt : main `f5d6f0302686dcbcd67dbb57a150359bf9735703`; 19 PR ouvertes au dernier relevé après création de #322 (draft documentaire incluse); 4 issues ouvertes : #184 disponibilité/production P0, #319 audit PostgreSQL/RLS, #182 réconciliation migrations Drive/Git 047–060, #187 reçus/dépenses. #314 est diagnostique, #316 documentaire et #318 préparation RLS; aucune n’est un déploiement effectué dans cette relève.

Les migrations 001–060 verrouillées dans le dépôt ne prouvent pas le ledger appliqué en production. Version/ledger PostgreSQL réel, rôles/ACL, backup/restore réel, état Coolify/Traefik, OWNER/MFA et parcours réels restent non vérifiés ici. Aucune inspection opérateur Coolify/Traefik/PostgreSQL n’a été possible. Les échecs DNS de curl/lecteur Web dans cet environnement ne sont pas des preuves d’une panne du serveur.

## Références Git

- Dépôt : https://github.com/takatakca/Facturations
- Main : https://github.com/takatakca/Facturations/commit/f5d6f0302686dcbcd67dbb57a150359bf9735703
- Preuve publique : https://github.com/takatakca/Facturations/actions/runs/49207464800/job/151962312247
- P0 production : https://github.com/takatakca/Facturations/issues/184
- Diagnostic routes : https://github.com/takatakca/Facturations/pull/314
- Audit/documentation précédente : https://github.com/takatakca/Facturations/pull/316
- Présente relève disponibilité : https://github.com/takatakca/Facturations/pull/322
- Rapport détaillé : [PRODUCTION_AVAILABILITY_AUDIT_2026-12-14.md](PRODUCTION_AVAILABILITY_AUDIT_2026-12-14.md)
- Relève : [AGENT_HANDOFF.md](AGENT_HANDOFF.md); journal : [WORKLOG.md](../WORKLOG.md); tâches : [TASK_QUEUE.md](TASK_QUEUE.md).

## Prochaine action

Matt doit désigner/autoriser un opérateur avec accès strictement **READ-ONLY** à la ressource Facturations dans Coolify/Traefik et au catalogue de la PostgreSQL dédiée, puis définir la fenêtre de vérification de stabilité. Commencer par lire Maintenance Mode/proxy fallback, Host/SNI/domain mapping, image/SHA, état du conteneur/healthcheck, port/réseau et logs expurgés; relever ensuite version, ledger 001–060, rôles/owners/ACL et backup/restore. Ne pas redémarrer, changer DNS/fallback, migrer, écrire, fusionner ou déployer sur la seule base de ce rapport.

Google Drive : recherche bibliothèque sans résultat et connecteur Drive indisponible/désactivé dans cette session; aucune synchronisation Drive n’est revendiquée.
