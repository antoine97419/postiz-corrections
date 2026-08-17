# Registre des correctifs locaux

Ce fichier est la source de vérité humaine des correctifs maintenus dans
`antoine97419/postiz-corrections`. La configuration lisible par les scripts se
trouve dans [`patches/upstream-patches.json`](patches/upstream-patches.json).

## youtube-refresh-token — ACTIVE

- **Nom** : conservation des credentials OAuth lors d'une reconnexion YouTube
- **Description** : conserve le nouveau refresh token et sa durée de validité,
  empêche un token vide d'écraser une valeur existante et rend les erreurs de
  refresh Google diagnostiquables sans exposer de credentials.
- **Cause racine** : le callback de reconnexion sauvegardait `body.refresh`
  (identifiant de chaîne, parfois vide) à la place de `auth.refreshToken`
  retourné par `authenticate()`. L'expiration réelle était également perdue.
- **Issue upstream** : [gitroomhq/postiz-app#1595](https://github.com/gitroomhq/postiz-app/issues/1595)
- **PR upstream** : [gitroomhq/postiz-app#1884](https://github.com/gitroomhq/postiz-app/pull/1884)
- **Version upstream de base** : `v2.23.0`, commit
  `1e4c8dd5c4f70c4d0abd01e23cc42d5b533d1ab9`
- **Branche locale** : `patch/youtube-refresh-token-v2.23.0`
- **Image** : `ghcr.io/antoine97419/postiz-corrections:v2.23.0-patch.1`
- **Date d'ajout** : 2026-08-18
- **Statut upstream à l'ajout** : issue ouverte ; PR ouverte et en conflit ;
  correctif absent de `v2.23.0`, de `main` et de `staging`.

### Fichiers métier modifiés

- `apps/backend/src/api/routes/no.auth.integrations.controller.ts`
- `apps/orchestrator/src/activities/post.activity.ts`
- `libraries/nestjs-libraries/src/database/prisma/integrations/integration.repository.ts`
- `libraries/nestjs-libraries/src/database/prisma/integrations/integration.service.ts`
- `libraries/nestjs-libraries/src/integrations/refresh.integration.service.ts`
- `libraries/nestjs-libraries/src/integrations/oauth-credentials.ts`
- `libraries/nestjs-libraries/src/integrations/social/social.integrations.interface.ts`
- `libraries/nestjs-libraries/src/integrations/social/youtube.provider.ts`

### Port de la PR #1884

Le diff complet de la PR a été comparé à `v2.23.0`. Son merge-base est
exactement le commit du tag `v2.23.0`; le commit correctif isolé s'appliquait
proprement sans importer les commits intermédiaires de `staging`. Les sept
changements métier ont donc été portés : credentials de reconnexion,
expiration, garde repository, remontée des causes de refresh, suppression de
la notification en double, diagnostic `invalid_rapt` et appel YouTube direct
dans `reConnect()`.

Le logging brut de `response.data` proposé par la PR n'a pas été conservé tel
quel : il a été remplacé par une projection en liste blanche et une sanitation
des champs `code`, `type`, `message`, `status` et `cause`. Les payloads,
headers et credentials complets ne sont jamais journalisés. Aucun JS compilé
n'est versionné ou patché manuellement.

### Reproduction et diagnostic

1. Reconnecter une intégration YouTube marquée `refreshNeeded`.
2. Laisser expirer l'access token (environ une heure).
3. Avant correctif, le refresh échoue parce que le refresh token sauvegardé est
   vide et l'intégration redemande une connexion.
4. Diagnostiquer sans afficher de secret avec `length("refreshToken")`,
   `"refreshNeeded"` et `"tokenExpiration"` dans PostgreSQL.

### Tests

`tests/oauth-reconnect/oauth-credentials.spec.ts` couvre :

- le vrai refresh token et `expiresIn=3600` quand `body.refresh` est absent ;
- la conservation d'un token existant lors d'un update vide ;
- le remplacement par un nouveau token non vide ;
- une expiration d'une heure, et non une valeur de plusieurs décennies ;
- la conservation des détails utiles d'une erreur provider avec redaction des
  access tokens, refresh tokens, client secrets et headers d'autorisation.

Commande : `pnpm run test:oauth-reconnect`.

### Condition exacte de suppression

Passer ce patch à `RESOLVED_UPSTREAM` seulement lorsqu'une release stable
officielle, postérieure à `v2.23.0`, contient simultanément :

1. l'utilisation du refresh token issu de `authenticate()` lors du reconnect ;
2. la conservation de `expiresIn` ;
3. une garde empêchant un refresh token vide d'écraser une valeur existante ;
4. un diagnostic de refresh/reconnect sans fuite de credentials ;
5. le reconnect YouTube qui préserve les erreurs Google réelles.

Le retour à l'image officielle exige en plus que **tous** les autres correctifs
marqués `ACTIVE` soient présents dans la même release stable candidate.
