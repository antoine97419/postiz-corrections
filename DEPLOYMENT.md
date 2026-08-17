# Déploiement et rollback

## Déploiement de production actuel

- Hôte : `vps-d2b4618d`
- Projet Compose : `postiz-dashboard`
- Fichier Compose : `/home/ubuntu/postiz-dashboard/docker-compose.yaml`
- Service : `postiz`
- Ancienne référence Compose : `ghcr.io/gitroomhq/postiz-app:latest`
- Ancienne image réellement exécutée :
  `ghcr.io/gitroomhq/postiz-app@sha256:a26a5cb511c6ab60942360ca5e320620883879dfcb95983b84f7a449bc51e03c`
- Nouvelle image :
  `ghcr.io/antoine97419/postiz-corrections:v2.23.0-patch.1`

Le déploiement ne comporte aucune migration de schéma spécifique à ce patch.
PostgreSQL, Redis, Temporal et leurs volumes ne doivent jamais être recréés.

## Déploiement contrôlé

À exécuter depuis `/home/ubuntu/postiz-dashboard`, après le backup documenté :

```bash
docker compose pull postiz
docker compose up -d --no-deps postiz
docker compose ps
docker compose logs --since 10m postiz
docker inspect postiz --format '{{.Config.Image}} {{.Image}} {{.State.Status}}'
```

`docker compose down`, et tout particulièrement `docker compose down -v`, est
interdit. Le service `postiz` est le seul à recréer lors de ce changement
d'image.

## Rollback immédiat

Remettre dans `docker-compose.yaml` la référence immuable suivante :

```yaml
image: ghcr.io/gitroomhq/postiz-app@sha256:a26a5cb511c6ab60942360ca5e320620883879dfcb95983b84f7a449bc51e03c
```

Puis redémarrer uniquement Postiz :

```bash
cd /home/ubuntu/postiz-dashboard
docker compose up -d --no-deps postiz
docker compose ps postiz postiz-postgres postiz-redis temporal
docker compose logs --since 10m postiz
docker inspect postiz --format '{{.Config.Image}} {{.Image}} {{.State.Status}}'
```

L'ancienne image est conservée localement pendant le déploiement. Aucun
restore PostgreSQL n'est nécessaire pour ce rollback, car le patch ne modifie
ni le schéma ni directement les credentials stockés. Un restore ne doit être
envisagé qu'après constat d'une mutation de données réellement incompatible.

## Vérification PostgreSQL sans secrets

```sql
SELECT
  id,
  name,
  "internalId",
  length("refreshToken") AS refresh_len,
  "refreshNeeded",
  disabled,
  "deletedAt",
  "tokenExpiration"
FROM "Integration"
WHERE "providerIdentifier" = 'youtube'
ORDER BY name, id;
```

Après une reconnexion manuelle :

```sql
SELECT
  id,
  name,
  length("refreshToken") AS refresh_len,
  "refreshNeeded",
  "tokenExpiration",
  CASE
    WHEN length("refreshToken") > 0
      AND "refreshNeeded" = false
      AND "tokenExpiration" > now()
      AND "tokenExpiration" < now() + interval '2 days'
    THEN 'OK'
    ELSE 'CHECK'
  END AS reconnect_status
FROM "Integration"
WHERE "providerIdentifier" = 'youtube'
  AND "deletedAt" IS NULL
ORDER BY name, id;
```

La longueur attendue n'est pas codée en dur : elle doit simplement être
strictement positive. Aucun token brut ne doit être sélectionné.

## Quand revenir à l'image officielle

Une PR mergée ne suffit pas. Exécuter `scripts/check-upstream-patches.sh` et ne
considérer une migration que si le script affiche `UPSTREAM FIX AVAILABLE` et
si le nombre de correctifs locaux encore nécessaires est zéro.

La séquence de retour est : release stable officielle, vérification du code de
la release, vérification de tous les patchs actifs, backup, test de l'image
officielle, remplacement de l'image, puis contrôles applicatifs et Docker. Le
dépôt, les branches, tags et l'historique de `PATCHES.md` restent conservés ;
les correctifs concernés passent à `RESOLVED_UPSTREAM` avec la release exacte.

## Porter les correctifs sur une nouvelle stable

Si une nouvelle stable sort alors qu'au moins un patch reste nécessaire :

```bash
git fetch upstream --tags --prune
git switch main
git merge --ff-only upstream/main
git switch -c patch/<bug>-vX.Y.Z vX.Y.Z
git cherry-pick -x <commit-du-correctif-local>
pnpm install --frozen-lockfile
pnpm run test:oauth-reconnect
pnpm run build
git tag vX.Y.Z-patch.1
git push origin patch/<bug>-vX.Y.Z vX.Y.Z-patch.1
```

Il faut résoudre explicitement les conflits, revérifier le code exact du tag
stable et incrémenter `.patch.N` pour chaque composition de correctifs.
