# Interface de consentement et de droits — spécification, revue de l'incrément #201 et préparation de publication

**Statut : spécification et revue, docs seulement.** Aucune publication, aucun portail, aucun courriel. Coordination : l'agent « GPT-6 » développe le code de consentement sur la branche de la PR #201 (WORKLOG) ; ce document n'y touche pas et ne duplique pas son travail.

## A. Revue de l'incrément de consentement (branche de #201, tête d152847, lecture du code, non exécuté par moi)
Constats positifs : route publique `/privacy/preferences` sans donnée personnelle ; POST exigeant l'origine exacte et `Sec-Fetch-Site: same-origin` quand présent ; choix unique et valeurs bornées (`allow`/`deny`/`withdraw`) ; paramètres inconnus ou dupliqués refusés (422) ; cookie `__Host-facturations-privacy` (Secure, HttpOnly, SameSite=Strict, ~180 jours) ; refus par défaut (`optionalConsent` ne vaut `true` que pour la valeur exacte `v1.allow`) ; CSP restrictive ; page FR/EN/ES.
Points à traiter (non bloquants, à l'appréciation de l'auteur) :
1. **Documentation** : les politiques FR/EN/ES listent les témoins de session et de langue ; il manque la ligne du témoin de choix de confidentialité (180 jours). L'ES l'inclut déjà ; FR et EN à aligner après stabilisation du code.
2. **`withdraw` et `deny` produisent le même cookie** (`v1.deny`) : acceptable, mais le retrait n'est pas distinguable d'un refus (pas de preuve de date du consentement ni de son retrait). Si une preuve est exigée pour un consentement réel (portail, courriels), il faudra un enregistrement serveur horodaté (voir §B).
3. **Ce cookie ne prouve aucun consentement aux courriels ni au portail** : il ne couvre que les « témoins facultatifs », et aucun outil facultatif n'existe aujourd'hui. À ne pas présenter comme consentement Loi 25 complet.
4. **Texte de la page** : « La politique complète et les coordonnées publiques restent à valider » : correct tant que rien n'est publié ; la page ne doit pas être exposée comme politique avant validation.
5. Tests : la page est testée avec des objets simulés ; pas de test navigateur de bout en bout ni de test d'accessibilité (clavier, lecteur d'écran) encore.

## B. Interface « droits des personnes » — exigences proposées (non implémentées)
But : enregistrer une demande d'accès, de rectification, de retrait du consentement, de portabilité ou de cessation de diffusion, répondre sous 30 jours, sans exposer de données à un tiers.
- **Canal** : décision du propriétaire (formulaire authentifié du portail client, ou courriel au responsable). Un formulaire public anonyme est **déconseillé** (risque d'énumération et d'usurpation) ; préférer l'accès via le portail authentifié (invitation à lien expirant déjà prévu) et un courriel au responsable pour les non-clients.
- **Données** : type de demande, date, identifiant du demandeur vérifié, état (reçue, identité vérifiée, en traitement, répondue, refusée motivée), échéance à 30 jours. Aucune donnée client dans GitHub ou les journaux.
- **Stockage** : table append-only par entreprise (comme les autres registres), migration **à numéroter après la dernière verrouillée** et verrouillée ensuite ; jamais renuméroter ni réécrire.
- **Sécurité** : authentification serveur, isolation par entreprise et par client, CSRF (origine exacte), limite de débit, jeton à usage unique, journal d'audit expurgé.
- **Registre d'incidents** : table distincte, accès OWNER seulement.
- **Critères d'acceptation et cas négatifs** : demande d'un autre client refusée ; session expirée refusée ; origine étrangère refusée ; doublon idempotent ; retard signalé à J+25 ; demande sans identité vérifiée jamais exécutée ; aucun envoi de courriel sans « oui » de Matt.
- **Non fait** : aucune de ces exigences n'est codée ; elles dépendent du canal choisi par Matt et de la validation juridique.

## C. Préparation de publication (rien n'est publié)
| # | Étape | Qui | État |
|---|---|---|---|
| 1 | Valider le texte FR (référence), puis EN et ES, avec un conseiller juridique québécois ; relecture de l'ES par un hablante nativo | Matt | à faire |
| 2 | Confirmer les points [À CONFIRMER] : contact public, titre du responsable, hébergement, durées, sous-traitants, consentement du portail | Matt | à faire |
| 3 | Choisir l'URL publique et son lien depuis le pied de page et la page de connexion (code existant dans #201) | Matt | à décider |
| 4 | Évaluation des facteurs relatifs à la vie privée si hébergement ou fournisseur hors Québec | Matt / conseiller | à évaluer |
| 5 | Relais de courriel choisi (voir `DECISION_RELAIS_SMTP_G2_2026-12-07.md`, PR #201) | Matt | à décider |
| 6 | Test d'accessibilité et mobile de la page de préférences | agent, après stabilisation du code | à faire |
| 7 | Déploiement du SHA contenant la page ; sonde publique ; relever le SHA servi | opérateur (G3) | à faire |
Aucun agent ne publie, ne fusionne #201/#199/#188, ni n'active le portail ou les courriels.
