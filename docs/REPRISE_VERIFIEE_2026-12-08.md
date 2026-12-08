# Facturations — relevé de reprise vérifié — 8 décembre 2026

## Références et vérifications GitHub
- Branche main vérifiée : `7644ccc075077ac4b51bd2b6e62fa6e4246a927b`.
- CI main : 4/4 succès (runs 47989736851, 47989736888, 47989736890, 47989736920).
- PR #218 fusionnée le 2026-12-08T04:28:51Z, head `650715e57fa21bcdb6c164d8b766efb060845586`.
- PR #219 fusionnée le 2026-12-08T04:51:27Z, head `fed82d4f607ffd45932e9aa06667948e17b61c41`.
- PR #220 ouverte, head `38675d9be325c7cffd0f6f7dbd87997d953d3661`, base `7644ccc`. Quatre workflows terminés avec succès : Chromium editor, Chromium MFA/PostgreSQL, runtime DB least privilege, tests Node 20/22. Aucune fusion faite.
- PR #220 ajoute une préparation CSV pure `src/bank-csv-import.js` et un cadrage des dépenses. Aucun endpoint, stockage, OCR ou écriture comptable n'est ajouté.
- Revue de PR #220 : parser à durcir (texte après guillemet fermant, guillemets en champ non cité, en-têtes dupliqués); commentaire posté dans la PR. Ne pas raccorder à une route ou base avant correction et tests négatifs.
- PR #203 fusionnée le 2026-12-07T09:58:25Z, merge SHA `375c8f88f366415d2f054d3d16f73e955499e07d`. Code vérifié : `src/smtp-delivery.js` règle port 587 en `secure:false` et `requireTLS:true`; le test d'intégration vérifie STARTTLS. Aucun secret configuré, aucun email réel envoyé. Aucune autre décision/configuration SMTP prise.
- PR #188 fusionnée le 2026-12-07T09:54:10Z, merge SHA `f01eb2a101ac485f891b94694fcfdd7a124f4d1a`.

## Production / LIVE
- Dernière preuve workflow public disponible : run 47980678714, 2026-12-08T03:41:08Z.
- `https://facturations.bolon.ca` : TLS trusted, `/health` HTTP 200, `/ready` HTTP 200, `live:true`.
- `releaseShaVerified:false`; la preuve est attachée à `fe6233cf699c7291c5d990bc274a8851d7a4f540`, antérieur au main `7644ccc`. Le SHA réellement déployé n'est donc pas prouvé.
- Aucun ledger réel 51/51, rôle runtime réel, sauvegarde/restauration, OWNER/MFA ou Stripe LIVE vérifié dans cette passe. Aucun accès Coolify ou base dédié utilisé.

## Loi 25 / langues
- `src/privacy-rights-request.js` et `src/privacy-request-form.js` sont des modules purs. Le canal de réception, le stockage append-only, les routes HTTP et l'identité vérifiée ne sont pas raccordés. Le choix de canal et la migration/schéma doivent être décidés par Matt.
- Politiques FR/EN/ES : validation juridique encore requise. Coordonnées professionnelles de Pierre Lévesque non vérifiées; ne pas inventer.
- Le sélecteur et plusieurs pages ES ont été ajoutés dans les PR précédentes; la couverture complète et la relecture hispanophone de tous les textes ne sont pas certifiées.
- G3, autorisation opérateur et gestes Coolify/DB restent en attente.

## Sécurité et actions interdites
- G2 SMTP 587 STARTTLS est une décision de code fusionnée; les secrets et tout envoi de test réel restent réservés au propriétaire. Aucun email client envoyé.
- Aucun déploiement, migration, transaction, facture client, paiement ou remboursement effectué.
- Aucun secret ou donnée client n'est inclus dans ces notes.

## Actions suivantes
1. Traiter les remarques de grammaire CSV sur PR #220 et revalider les tests/CI; aucune fusion avant revue complète.
2. Matt choisit le canal Loi 25 et autorise (ou non) la migration append-only et les étapes G3.
3. Valider juridiquement les politiques FR/EN/ES et fournir/valider les coordonnées professionnelles réelles de Pierre Lévesque.
4. L'opérateur vérifie variables privées, base dédiée, sauvegarde/restauration, migrations verrouillées, runtime DB, OWNER/MFA.
5. Obtenir une nouvelle preuve HTTPS/ready qui vérifie le SHA exact actuellement déployé (le workflow courant ne confirme pas le SHA).
6. Exécuter des parcours non financiers authentifiés et les tests d'isolation; aucun envoi réel ni action financière sans autorisation explicite distincte.


## Correctif de reprise — état vérifié après fusion #220 (00:42 EST)
- `main` est maintenant `772037c0209dbd6d3ab84930219e3e03aabfdbab`; PR #220 fusionnée à 2026-12-08T05:36:00Z par merge commit identique. PR #218/#219 également fusionnées.
- CI du nouveau main : 4/4 réussies, runs 47995533925 (Chromium editor), 47995533814 (draft tests), 47995533767 (MFA/PostgreSQL), 47995533843 (runtime DB privileges).
- PR #221 est ouverte, head `bf78e18cc45b6f40f8a9508c00382e639580c55d`, base enregistrée `7644ccc075077ac4b51bd2b6e62fa6e4246a927b` (à réconcilier avec le main actuel; aucune fusion). CI du head #221 : 8 exécutions correspondant à 4 workflows, toutes réussies (deux exécutions doublées): 47994779172, 47994778904, 47994779171, 47994778950, 47994772126, 47994772144, 47994772155, 47994772044.
- Trois observations du commentaire de revue #220 n'ont PAS été corrigées avant fusion : (1) caractères après guillemet fermant acceptés, (2) guillemets acceptés dans champ non cité, (3) en-têtes normalisés dupliqués non rejetés. Le code fusionné `src/bank-csv-import.js` confirme encore ces trois défauts. Ils sont portés dans PR #221 comme blocage de sécurité avant tout import réel.
- Migration lock vérifié dans `db/migration-integrity-lock.json`: `lockedThrough: 51`; l'audit #220 confirme `check:migrations` PASS 001–051. Migration 052 réservée au registre d'incidents et requiert revue/accord propriétaire. Cela ne prouve PAS que la base Coolify a appliqué 51/51.
- Dernière preuve LIVE encore celle du run 47980678714 sur SHA `fe6233cf`, avec TLS trusted et /health + /ready 200 mais `releaseShaVerified:false`. Aucun nouveau run public-production trouvé dans les dernières exécutions consultées; SHA servi reste non prouvé.
- Aucune lecture ou action Coolify disponible : le navigateur Opera n'est pas connecté. FACTURATIONS_BUSINESS_ID dans l'environnement privé, ops:prepare-db 51/51, check:runtime-db, OWNER/MFA, sauvegarde/restauration, relay secret et SHA servi restent des gestes opérateur. Aucun secret demandé ou exposé.
- Décisions Matt non reçues dans les sources consultées : schéma et stockage chiffré privé/OCR (local vs fournisseur), canal Loi 25 + migration de persistance, frais de retard, G3/SMTP et validation légale FR/EN/ES. Aucun fournisseur OCR ni frais choisi.
- Concurrent direct déjà étudié : FreshBooks Canada (voir `docs/COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md`); poursuivre la comparaison avec dépenses/reçus/rapprochement et comptabilité double entrée lorsque la nouvelle portée sera autorisée.
- Courriel « TERMINÉ — Facturations » ne doit pas être renvoyé : le projet reste incomplet. Connecteur Gmail a échoué auparavant avec `link_id must identify an eligible linked account`; aucune nouvelle tentative.


## État actualisé après correction CSV préparée — 00:48 EST
- PR #220 fusionnée dans main `772037c0209dbd6d3ab84930219e3e03aabfdbab` à 05:36 UTC. Main CI 4/4 : 47995533925, 47995533814, 47995533767, 47995533843.
- Les 3 défauts CSV de #220 ont été confirmés dans le code fusionné. Ils ont été transférés dans cette PR #221 (commentaire 7507346696) et une PR de correction dédiée #222 a été créée depuis main : `fix/bank-csv-strict-grammar-20261208`, head `d19539d946747509d2df69fc24f476b5b11b3853`. Elle ajoute le rejet des caractères après quote, des quotes en champs non cités, des en-têtes dupliqués normalisés et des tests négatifs. CI #222 en attente au dernier relevé; aucune fusion.
- PR #221 reste ouverte, sa base déclarée est 7644ccc (stale), head mis à jour à `5bbeab9abd14342222eba5c7d8c42bb74555f231`; ses 4 workflows (8 runs doublés) réussissent sur l'ancien head bf78e18c. Nouveau CI déclenché après la mise à jour, à vérifier. Aucune fusion.
- Le verrou `db/migration-integrity-lock.json` est `lockedThrough:51`; audit #220 confirme le check de fichiers 001–051. Ledger Coolify 51/51 non prouvé. 052 reste réservé au registre d'incidents, aucune migration créée/appliquée.
- Aucun accès opérateur : navigateur Opera non connecté; impossible de lire ou modifier Coolify. FACTURATIONS_BUSINESS_ID, base dédiée, sauvegarde/restauration, ops:prepare-db 51/51, check:runtime-db, OWNER/MFA, SMTP app password et SHA déployé restent à l'opérateur.
- La seule décision SMTP explicite retrouvée : Gmail port 587 STARTTLS; Resend annulé, aucun fournisseur payant; mot de passe d'application non configuré. Aucun envoi réel autorisé ni effectué.
- Aucun choix explicite Matt trouvé pour schéma/migration et stockage chiffré privé, OCR local vs fournisseur, canal Loi 25/persistance, taux de frais de retard ou validation juridique. Frais de retard restent à zéro/non activés; rappels 3/5/7 jours restent préparés uniquement, non envoyés. Politiques FR/EN/ES et identité du responsable/contact Pierre Lévesque doivent être validées juridiquement.
- Analyse concurrente FreshBooks Canada mise à jour dans le document associé; sources officielles et tarifs listés avec date de consultation 8 décembre 2026.
- Courriel « TERMINÉ — Facturations » non envoyé : projet non terminé, et le connecteur Gmail avait échoué avec link_id invalide. Ne pas réessayer avant finalisation et reconnexion autorisée.
