# Despliegue continuo a producción (servidor GD)

Aplica a **apiCooperative** y **clientCooperative** (mismo mecanismo en ambos repos; la copia del API está en `apiCooperative/docs/DESPLIEGUE-CONTINUO.md`).

Nota del cliente: el workflow de despliegue no espera al lint (`.github/workflows/ci.yml`); ambos corren en paralelo en cada push a `main`.

## Cómo funciona

1. Un push a `main` (o «Run workflow» a mano en Actions) lanza `.github/workflows/deploy-prod.yml`.
2. El job se conecta por SSH al servidor y ejecuta `scripts/ci-deploy.sh` **enviado por stdin desde el commit que se despliega** (no usa una copia del servidor):
   `ssh … "DEPLOY_ACTOR=… bash -s -- <repo> <sha>" < scripts/ci-deploy.sh`
3. En el servidor, el script:
   1. Toma el **lock** `/home/ubuntu/www/.deploy.lock` (compartido por los dos repos; espera hasta 30 min).
   2. **Pre-chequeos** (si fallan, aborta sin tocar nada): existe `/home/ubuntu/www/<repo>`, rama `main`, **sin cambios locales** en archivos versionados (si los hay los lista y NO los sobrescribe), existe el contenedor, salud base (informativa).
   3. Guarda la imagen actual del contenedor como `cooperative-rollback/<api|client>:<sha_corto_previo>` (conserva las 3 últimas por servicio).
   4. `git fetch origin main` y exige que el commit esté en `origin/main` y que sea **fast-forward** desde el HEAD del servidor; luego `git merge --ff-only`. Nunca hace reset ni checkout forzado en el camino normal.
   5. `cd /home/ubuntu/www/<repo> && ./deploy.sh` (sin `--fresh`).
   6. Salud (30 intentos × 5 s, HTTP 200) del servicio desplegado **y del otro**:
      - API: `http://127.0.0.1:8585/up` y `https://api-gd.tecnologicaslf.com/up`
      - Cliente: `http://127.0.0.1:3535/` y `https://gd.tecnologicaslf.com/`
      Si el otro servicio ya estaba caído antes, solo se avisa (no provoca rollback).
   7. Si `deploy.sh` o la salud fallan → **rollback automático** (ver abajo).
   8. Si todo va bien imprime commit nuevo/previo, imagen, `docker ps` y añade una línea a `/home/ubuntu/www/.deploy-history.log`.

Nunca usa `docker compose down -v` ni toca postgres, minio o volúmenes (más allá de lo que ya hace `deploy.sh`).

### Rollback automático

- Restaura git con `git reset --hard <sha_previo>` (seguro: el árbol estaba limpio y solo se avanzó por fast-forward).
- Vuelve a apuntar el nombre de imagen de compose a la imagen previa (`docker tag`).
- Solo si el contenedor ya corre otra imagen o no está sano: `docker compose up -d --no-build --no-deps --force-recreate <servicio>` (solo ese servicio).
- Si el fallo fue antes de cambiar el contenedor (p. ej. falló el build y sigue sano), **no** lo recrea; solo restaura git.
- Re-chequea la salud e indica claramente si el rollback quedó sano.

> ⚠️ **Migraciones**: el entrypoint del API ejecuta `php artisan migrate --force` al arrancar. Las migraciones se aplican solas en cada despliegue del API y **NO se revierten** en un rollback. Por eso las migraciones deben ser solo aditivas y compatibles con la versión anterior del código.

### Códigos de salida (se ven en el log y en el resumen del job)

| Código | Significado |
|---|---|
| 0 | Desplegado y sano |
| 10 | Abortado en pre-chequeos; **no se cambió nada** |
| 20 | Falló; rollback automático aplicado y sano (sigue la versión anterior) |
| 30 | Falló y el rollback **no** quedó sano → intervención manual |
| 255 | Error de SSH (conexión, llave o host key) |

## Secretos (Settings → Secrets and variables → Actions, en ambos repos)

| Secreto | Contenido |
|---|---|
| `PROD_SSH_HOST` | IP/host del servidor |
| `PROD_SSH_USER` | `ubuntu` |
| `PROD_SSH_KEY` | Llave privada ed25519 dedicada (sin passphrase) |
| `PROD_SSH_KNOWN_HOSTS` | Host key fijada del servidor (formato known_hosts) |

La llave se escribe en el runner solo durante el job y se borra al final (`if: always()`).

## El lock

`/home/ubuntu/www/.deploy.lock` (con `flock`) evita que el API y el cliente se desplieguen a la vez en el mismo servidor (el `concurrency` de GitHub solo actúa dentro de cada repo). Si hay otro despliegue en curso, el log muestra quién lo tiene y espera hasta 30 min; si no se libera, aborta con código 10 sin cambiar nada. El lock se libera solo al terminar el proceso.

Para hacer algo a mano en el servidor sin que un despliegue automático se cruce:

```bash
flock -w 1800 /home/ubuntu/www/.deploy.lock bash   # abre una shell con el lock tomado; `exit` lo libera
```

## Cómo ver un fallo

1. GitHub → Actions → «Deploy producción (main)» → el run en rojo. El resumen dice el resultado; el log tiene secciones plegables (Pre-chequeos, deploy.sh, Salud, ROLLBACK) y las líneas `::error::` explican el motivo.
2. En el servidor:
   ```bash
   tail -n 20 /home/ubuntu/www/.deploy-history.log     # una línea por despliegue (fecha UTC | repo | prev→nuevo | resultado | actor)
   ls -t /home/ubuntu/www/.deploy-logs/ | head          # log completo de cada ejecución
   sudo docker compose -f /home/ubuntu/www/clientCooperative/docker-compose.yml logs --tail=200 api   # o client
   ```
3. Cancelar un run en GitHub **no detiene** el despliegue en el servidor: termina por su cuenta (o hace rollback) y deja el resultado en los archivos anteriores.

Probar sin cambiar nada: Actions → «Run workflow» → marcar «dry_run». Hace solo comprobaciones de lectura (rama, árbol limpio, imagen actual, salud, `git ls-remote`) e imprime lo que haría.

## Rollback manual

Ejemplo para el API (para el cliente cambie `api` → `client`, `cooperative_api` → `cooperative_client`, `apiCooperative` → `clientCooperative` y la URL de salud):

```bash
flock -w 1800 /home/ubuntu/www/.deploy.lock bash      # evita cruzarse con un despliegue automático
cd /home/ubuntu/www/apiCooperative
sudo docker images cooperative-rollback/api            # versiones disponibles (máx. 3): TAG = sha corto
git status --porcelain --untracked-files=no            # debe salir vacío; si no, revisar antes
git reset --hard <SHA_CORTO>                           # el mismo sha del tag elegido
IMG=$(sudo docker inspect -f '{{.Config.Image}}' cooperative_api)   # normalmente clientcooperative-api
sudo docker tag cooperative-rollback/api:<SHA_CORTO> "$IMG"
sudo docker compose -f /home/ubuntu/www/clientCooperative/docker-compose.yml up -d --no-build --no-deps --force-recreate api
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8585/up    # cliente: http://127.0.0.1:3535/
exit                                                   # libera el lock
```

El siguiente push a `main` vuelve a desplegar normalmente (el servidor quedó atrás de `origin/main`, así que es fast-forward). Para no redeplegar el commit malo, corrija o revierta en `main` antes de hacer push, o desactive el CD.

## Desactivar el CD

- GitHub → Actions → «Deploy producción (main)» → «…» → **Disable workflow** (en cada repo), o `gh workflow disable deploy-prod.yml`. Reactivar: `gh workflow enable deploy-prod.yml`.
- El despliegue manual de siempre sigue funcionando: `cd /home/ubuntu/www/<repo> && git pull && ./deploy.sh`.

## Revocar la llave de despliegue

1. En el servidor, quitar la línea de la llave:
   ```bash
   sed -i.bak '/github-actions-prod-cooperative-deploy/d' /home/ubuntu/.ssh/authorized_keys
   ```
2. Borrar los secretos `PROD_SSH_KEY`, `PROD_SSH_HOST`, `PROD_SSH_USER` y `PROD_SSH_KNOWN_HOSTS` en **ambos** repos (Settings → Secrets, o `gh secret delete PROD_SSH_KEY` etc. dentro de cada repo).
3. Desactivar el workflow (sección anterior) para que no haya runs en rojo.

## Nota: workaround de memoria del contenedor api

El archivo temporal `/usr/local/etc/php/conf.d/99-memory.ini` creado a mano dentro del contenedor `cooperative_api` **se pierde** cada vez que se recrea el contenedor (cualquier despliegue del API). Ya no hace falta porque el código nuevo eleva `memory_limit` por sí mismo solo durante la exportación del reporte avanzado (`AdvancedReportController`, configurable con `reports.advanced_export.memory_limit`).

> Importante: ese cambio está en la rama `fix/advanced-report-export-memory` (commit `328ee93`). Hasta que esté en `main`, un despliegue del API quitará el workaround y la exportación puede volver a fallar por memoria.
