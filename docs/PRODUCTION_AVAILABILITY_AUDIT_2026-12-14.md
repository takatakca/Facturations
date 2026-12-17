# Facturations — audit indépendant de disponibilité publique

**Date :** 14 décembre 2026  
**Périmètre :** disponibilité publique de `https://facturations.bolon.ca` seulement; dépôt `takatakca/Facturations`.  
**Mode :** lecture seule; aucune écriture production, aucun redémarrage, DNS, merge, déploiement, migration, facture réelle, paiement, courriel ou appel fournisseur.  
**Main attendu :** `f5d6f0302686dcbcd67dbb57a150359bf9735703`.

## Verdict daté

**Le service public servait bien le SHA exact de `main` au dernier contrôle vérifié**, à `2026-12-14T19:45:50.880Z` (14:45:50 HNE). Le job public GitHub `151962312247`, run `49207464800`, a observé :

- `GET /health` → HTTP **200**, `ok:true`, TLS approuvé, build `f5d6f0302686dcbcd67dbb57a150359bf9735703`.
- `GET /ready` → HTTP **200**, `ok:true`, TLS approuvé, build `f5d6f0302686dcbcd67dbb57a150359bf9735703`.
- Certificat TLS observé valide jusqu’au `2027-03-06T20:06:13.000Z`.
- `servedBuild=f5d6f0302686dcbcd67dbb57a150359bf9735703` et `releaseShaVerified=true`.

Cette observation prouve le service des deux routes et l’identité du build **à cet instant depuis le runner GitHub**. Elle ne démontre pas une disponibilité continue, ni la certification globale du produit. Les erreurs publiques `ECONNREFUSED` et `HTTP_503` documentées plus tôt le même jour maintiennent le **P0 disponibilité ouvert**. Statut : **NON FINALISÉ / NON CERTIFIÉ EN CONTINU**.

Preuve directe : [run 49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800), [job public 151962312247](https://github.com/takatakca/Facturations/actions/runs/49207464800/job/151962312247).

## Cycles de vérification indépendants (lecture seule)

Les cycles ci-dessous sont des lectures distinctes d’API GitHub, de logs/actions, d’états PR/issues ou des tentatives GET. Ils ne modifient ni Git ni la production.

1. **Métadonnées du dépôt :** `get_repo` confirme `takatakca/Facturations`, dépôt public, branche par défaut `main`, non archivé.
2. **Commit principal :** `fetch_commit` confirme le SHA complet `f5d6f0302686dcbcd67dbb57a150359bf9735703`; message de fusion PR #301 (conversion devis/brouillon).
3. **Statut combiné du commit :** l’API combined-status pour `f5d6f0302686dcbcd67dbb57a150359bf9735703` retourne `statuses=[]`. Ce n’est ni un échec CI ni une preuve LIVE; les workflows Actions sont lus séparément.
4. **CI main — tests Node / Wave connector :** run push `49374474694`, `Wave connector and draft tests`, terminé `success`, filtré par le SHA exact de main.
5. **CI main — parcours MFA/PostgreSQL Chromium :** run push `49374474620`, `Isolated Chromium MFA and PostgreSQL journey`, terminé `success`, filtré par le SHA exact de main.
6. **CI main — smoke Chromium editor :** run push `49374474903`, `Isolated Chromium editor smoke`, terminé `success`, filtré par le SHA exact de main.
7. **CI main — moindre privilège DB :** run push `49374474584`, `Runtime DB least privilege`, terminé `success`, filtré par le SHA exact de main.
8. **Workflow public planifié :** run `49207464800`, `Public production HTTPS evidence`, événement `schedule`, run terminé `success`; le statut général est ensuite contrôlé au niveau de chaque job.
9. **Job externe réel :** job `151962312247`, `public-https-and-readiness`, étape `Actual external HTTPS certificate + HTTP + PostgreSQL readiness proof` terminée `success`. C’est le job réseau, contrairement aux tests de régression hors ligne.
10. **Route publique /health :** log du job `151962312247`, `checkedAt=2026-12-14T19:45:50.880Z`, résultat HTTP 200 et `ok:true`.
11. **Route publique /ready :** même mesure indépendante de route dans ce job, HTTP 200 et `ok:true`.
12. **TLS public :** les deux réponses annoncent `tlsTrusted=true`; expiration rapportée `2027-03-06T20:06:13.000Z`.
13. **Identité du build servi :** les deux routes renvoient `f5d6f0302686dcbcd67dbb57a150359bf9735703`; le vérificateur rapporte `servedBuild=f5d6f0302686dcbcd67dbb57a150359bf9735703` et `releaseShaVerified=true`.
14. **Job compagnon de régression :** job `151962315191`, `probe-regression-tests`, terminé `success`. Tests hors ligne seulement; ils ne remplacent pas les GET externes du job 151962312247.
15. **GET racine depuis l’environnement de cette session :** `curl` échoue avant HTTP : `curl: (6) Could not resolve host: facturations.bolon.ca`, code HTTP `000`. Cela décrit uniquement le résolveur de cet environnement.
16. **GET /health depuis l’environnement de cette session :** même erreur DNS `curl: (6)`, HTTP `000`; aucun verdict sur le serveur public n’en découle.
17. **GET /ready depuis l’environnement de cette session :** même erreur DNS `curl: (6)`, HTTP `000`; aucun verdict sur le serveur public n’en découle.
18. **GET /healthz depuis l’environnement de cette session :** même erreur DNS `curl: (6)`, HTTP `000`; aucun verdict sur le serveur public n’en découle.
19. **Lecteur Web indépendant :** l’ouverture de la racine et des routes de santé n’est pas accessible depuis ce canal (`Internal Error / URL not accessible via this tool`). Ce n’est pas une mesure HTTP de la production.
20. **État PR après relecture :** 18 PR ouvertes au total; notamment #314 diagnostic de route, #316 note de statut, #318 préparation RLS, ainsi que les PR de produit/test #317, #320 et #321 sont OPEN/DRAFT/non fusionnées. Aucune CI de branche documentaire n’est comptée comme preuve de service public.
21. **P0 #184 :** issue `OPEN`, actualisée le `2026-12-14T19:28:10Z`; elle conserve les gates production. Son dernier commentaire consulté (`7711244311`) ne connaissait pas encore la mesure 19:45:50Z, ajoutée ici sans clôturer le P0.
22. **Issues liées :** #319 audit DB read-only, #182 collision/réconciliation migrations 047–060 et #187 reçus/dépenses sont encore ouvertes. Les gates DB réels ne sont pas réputés satisfaits par CI synthétique.

### Historique public contradictoire — raison du P0

Les relevés de la journée, consignés dans les commentaires/PR de suivi, incluent :

- `2026-12-14T15:28:50Z` : sonde stricte `ECONNREFUSED`.
- `2026-12-14T15:29:41.285Z` : diagnostic route par route, `/health=ECONNREFUSED`, `/ready=ECONNREFUSED`.
- `2026-12-14T15:31:47.710Z` : retour ponctuel `200/200`, TLS trusted et SHA exact main.
- `2026-12-14T15:32:20Z` : nouvelle sonde stricte `HTTP_503`.
- `2026-12-14T12:53:31.317Z` : diagnostic antérieur distinct, deux routes HTTP 503 avec TLS accepté, HTML `HOSTING_SITE_NOT_AVAILABLE`, service/build inconnus.
- Plus tard, les jobs publics de main ont également observé deux retours `200/200` avec SHA exact : `2026-12-14T17:31:33.151Z` puis `2026-12-14T17:51:44.384Z`.
- Dernière mesure actuelle dans cette relève : `2026-12-14T19:45:50.880Z`, `200/200`, SHA exact.

La séquence documente une disponibilité fluctuante au cours de la journée; le PASS le plus récent ne rend pas les refus/503 antérieurs inexistants et ne constitue pas un SLO ou monitoring continu. Le 503 HTML indique un placeholder hébergement/routage en amont; il ne prouve pas seul que le conteneur est arrêté. Le mode maintenance/fallback proxy Coolify peut aussi renvoyer 503. **Aucun diagnostic interne exact n’est possible sans lecture opérateur Coolify/Traefik.**

## Distinction CI / production

- Les quatre runs push de CI listés ci-dessus portent sur le SHA exact `f5d6f0302686dcbcd67dbb57a150359bf9735703` et sont `success`. Ils démontrent les suites automatisées correspondantes sur runners/fixtures.
- Les checks sur PRs documentaires ou diagnostiques valident leur code/tests seulement. Sur `pull_request`, le job de sonde réseau publique est ignoré par conception; ne pas présenter sa CI verte comme un GET en production.
- Seul le job `public-https-and-readiness` exécuté par le workflow planifié/manuellement et ses logs détaillés démontrent le résultat réseau /health, /ready, TLS et SHA au temps observé.
- La lecture `combined-status` vide n’invalide pas les runs GitHub Actions; elle signifie simplement qu’aucun statut combiné n’est listé par cette API.

## État GitHub et gates

- `main` demeure `f5d6f0302686dcbcd67dbb57a150359bf9735703`.
- **18 PR ouvertes** observées avant la présente documentation; la création de cette relève #322 porte le total relevé ensuite à **19 PR OPEN**. Aucune n’a été fusionnée dans cette relève. PR #314 et #316 sont des notes/diagnostic, et #318 est une préparation RLS, non un correctif de disponibilité déployé.
- **4 issues ouvertes** : #184 (P0 production), #319 (audit PostgreSQL/RLS), #182 (réconciliation migrations 047–060), #187 (reçus/dépenses). #184 reste ouverte.
- Migrations du dépôt verrouillées 001–060 ne prouvent pas que la base de production les a toutes appliquées.
- Les faits documentés dans le fil #319 restent non résolus : aucune lecture réelle du catalogue PostgreSQL dédié n’est fournie ici pour version, ledger appliqué, owners/ACLs et sauvegarde/restauration. RLS reste non certifié.
- L’accès Coolify/Traefik et PostgreSQL dédié n’est pas disponible dans cette session. Aucune inspection interne opérateur n’a été effectuée.

## Blocages P0 et prochaine décision Matt

1. **Disponibilité/stabilité :** les refus de connexion et 503 publics de la journée ne sont pas attribués. Le dernier contrôle est vert mais ponctuel. P0 #184 reste ouvert jusqu’à attribution read-only et à une fenêtre de vérification stable décidée par l’opérateur.
2. **Diagnostic opérateur requis, lecture seule d’abord :** vérifier Maintenance Mode et proxy fallback/error page, puis Host/SNI/domain mapping, ressource active, conteneur/healthcheck, image + SHA/digest, port/réseau et logs expurgés. Ne pas redémarrer, modifier fallback, redéployer ni changer DNS sur la seule base de ce rapport.
3. **Base dédiée :** collecter par accès catalogue réellement read-only la version PostgreSQL, le ledger 001–060, rôles/owners/privileges, objets de sécurité et preuve de backup/restore. Ne lancer ni `ops:prepare-db` ni migration dans ce parcours.
4. **Décision Matt :** désigner/autoriser l’opérateur qui dispose d’un accès strictement READ-ONLY à Coolify/Traefik et à la PostgreSQL dédiée Facturations, et définir la fenêtre de contrôle de stabilité. Aucune valeur de secret ou donnée client ne doit être communiquée dans les notes.

## Drive et limites de cette relève

La recherche des notes dans la bibliothèque de fichiers a été tentée (recherche « Facturations LIVE production availability… », puis « Facturations project notes ») et a retourné zéro résultat. Aucun outil/connecteur Google Drive natif n’est exposé dans cette session; le connecteur est aussi déclaré administrateur-désactivé dans le suivi précédent. **Aucune lecture ou écriture Drive n’est prétendue; synchronisation Drive non effectuée.**

## Règles respectées

Aucun courriel ni brouillon; aucun achat/paiement/remboursement; aucune facture réelle ni action client; aucun secret ou PII; aucune écriture production, SQL, migration, redémarrage, DNS, merge ou déploiement. Cette branche ne modifie que les notes GitHub et reste proposée en PR brouillon.
