#!/usr/bin/env bash
# =============================================================================
# ci-deploy.sh — Despliegue continuo a producción (servidor GD) desde GitHub Actions.
#
# Se ejecuta EN EL SERVIDOR, enviado por stdin desde el commit que se despliega:
#   ssh ... "DEPLOY_ACTOR=<usuario> bash -s -- <repo> <sha>" < scripts/ci-deploy.sh
#
#   $1  apiCooperative | clientCooperative   (debe coincidir con SCRIPT_HOME_REPO)
#   $2  SHA completo (40 hex) del commit a desplegar (debe estar en origin/main)
#
# Variables opcionales:
#   DEPLOY_DRY_RUN=1  solo verificaciones de solo lectura (sin lock, fetch, merge,
#                     build ni up; usa `git ls-remote`) e imprime qué haría.
#   DEPLOY_ACTOR      usuario de GitHub que disparó el despliegue (para el historial).
#
# Códigos de salida:
#   0   desplegado y sano (o dry-run sin problemas)
#   10  abortado en pre-chequeos: NO se cambió nada (árbol sucio, no fast-forward, lock...)
#   20  despliegue fallido; rollback automático aplicado y SANO (sigue la versión previa)
#   30  despliegue fallido y el rollback NO quedó sano → intervención manual
#
# Seguridad de datos: nunca `down -v`, nunca toca postgres/minio ni volúmenes.
# Las migraciones las corre el entrypoint del API al arrancar y NO se revierten.
#
# Este archivo es idéntico en apiCooperative y clientCooperative salvo SCRIPT_HOME_REPO.
# =============================================================================
set -Eeuo pipefail

# ---- Constantes --------------------------------------------------------------
readonly SCRIPT_HOME_REPO="clientCooperative"   # único valor distinto entre los dos repos
readonly WWW_DIR="/home/ubuntu/www"
readonly COMPOSE_FILE="$WWW_DIR/clientCooperative/docker-compose.yml"
readonly LOCK_FILE="$WWW_DIR/.deploy.lock"
readonly HISTORY_LOG="$WWW_DIR/.deploy-history.log"
readonly RUN_LOG_DIR="$WWW_DIR/.deploy-logs"
readonly DEPLOY_BRANCH="main"
readonly LOCK_TIMEOUT=1800        # s (30 min) esperando a otro despliegue
readonly HEALTH_ATTEMPTS=30       # intentos de salud tras desplegar
readonly HEALTH_INTERVAL=5        # s entre intentos
readonly CURL_MAX_TIME=10         # s por petición
readonly ROLLBACK_KEEP=3          # etiquetas cooperative-rollback/<servicio>:* a conservar
readonly ROLLBACK_REPO_PREFIX="cooperative-rollback"
readonly -a API_URLS=("http://127.0.0.1:8585/up" "https://api-gd.tecnologicaslf.com/up")
readonly -a CLIENT_URLS=("http://127.0.0.1:3535/" "https://gd.tecnologicaslf.com/")
readonly EXIT_ABORTED=10
readonly EXIT_ROLLED_BACK=20
readonly EXIT_ROLLBACK_FAILED=30

# ---- Estado global -------------------------------------------------------------
REPO="" SHA="" DRY_RUN=0 ACTOR="desconocido"
REPO_DIR="" SERVICE="" CONTAINER="" OTHER_SERVICE=""
SERVICE_URLS=() OTHER_URLS=()
PREV_SHA="" PREV_IMAGE_ID="" PREV_IMAGE_NAME="" ROLLBACK_TAG=""
OTHER_BASELINE_OK=0
STAGE="init"            # init → precheck → deploying → done
ROLLBACK_STARTED=0
FAIL_REASON=""
GROUP_OPEN=0
LOCK_HELD=0

# ---- Utilidades ----------------------------------------------------------------
ts()       { date -u '+%Y-%m-%dT%H:%M:%SZ'; }
log()      { printf '%s\n' "$*"; }
endgroup() { if [[ "$GROUP_OPEN" == 1 ]]; then printf '::endgroup::\n'; GROUP_OPEN=0; fi; }
group()    { endgroup; printf '::group::%s\n' "$*"; GROUP_OPEN=1; }
err()      { endgroup; printf '::error::%s\n' "$*"; }
warn()     { printf '::warning::%s\n' "$*"; }

# Falla. Antes de tocar nada → aborta (10). Durante el despliegue → el trap EXIT hace rollback.
die() {
  FAIL_REASON="$*"
  err "$*"
  exit 1
}

# sudo -n: nunca pedir contraseña. 9>&- : los hijos no heredan el fd del lock.
dk() { sudo -n docker "$@" 9>&-; }
dc() { sudo -n docker compose -f "$COMPOSE_FILE" "$@" 9>&-; }

container_image_id()   { dk inspect -f '{{.Image}}' "$1" 2>/dev/null || true; }
container_image_name() { dk inspect -f '{{.Config.Image}}' "$1" 2>/dev/null || true; }
image_id_of()          { dk image inspect -f '{{.Id}}' "$1" 2>/dev/null || true; }
short_id()             { local id="${1#sha256:}"; printf '%s' "${id:0:12}"; }
commit_line()          { git -C "$REPO_DIR" log -1 --format='%h %s' "$1" 2>/dev/null || printf '%s' "${1:0:7}"; }

# Código HTTP (000 si no conecta). Nunca falla.
http_code() {
  curl -sS -o /dev/null -w '%{http_code}' --connect-timeout 5 --max-time "$CURL_MAX_TIME" "$1" 2>/dev/null || true
}

# Revisa una vez todas las URLs; 0 si todas responden 200.
check_urls_once() {
  local url code rc=0
  for url in "$@"; do
    code="$(http_code "$url")"
    if [[ "$code" == "200" ]]; then
      log "   OK     $code  $url"
    else
      log "   FALLA  ${code:-000}  $url"
      rc=1
    fi
  done
  return "$rc"
}

# Reintenta hasta que todas las URLs respondan 200 en la misma ronda.
wait_healthy() {
  local attempts="$1" i
  shift
  for ((i = 1; i <= attempts; i++)); do
    log "→ Salud intento $i/$attempts ($(ts))"
    if check_urls_once "$@"; then
      return 0
    fi
    if ((i < attempts)); then
      sleep "$HEALTH_INTERVAL"
    fi
  done
  return 1
}

append_history() {
  local result="$1" prev="${PREV_SHA:0:7}" new="${SHA:0:7}"
  [[ -n "$prev" ]] || prev="?"
  [[ -n "$new" ]] || new="?"
  if [[ "$DRY_RUN" == 1 || ! -d "$WWW_DIR" ]]; then
    return 0
  fi
  printf '%s | %s | %s→%s | %s | %s\n' "$(ts)" "${REPO:-?}" "$prev" "$new" "$result" "$ACTOR" \
    >>"$HISTORY_LOG" 2>/dev/null || warn "No se pudo escribir en $HISTORY_LOG"
}

# ---- Traps ---------------------------------------------------------------------
on_err() {
  local line="$1" cmd="$2"
  if [[ -z "$FAIL_REASON" ]]; then
    FAIL_REASON="falló un comando (línea $line): $cmd"
  fi
  err "Falló un comando (línea $line): $cmd"
}

on_exit() {
  local rc=$? rb_rc
  set +e
  trap - ERR
  trap '' INT TERM
  endgroup

  if [[ "$rc" == 0 ]]; then
    exit 0
  fi

  case "$STAGE" in
    done)
      # El servicio ya quedó nuevo y sano; solo falló algo del resumen final.
      warn "El despliegue quedó sano, pero falló un paso del resumen final (código $rc)."
      exit 0
      ;;
    deploying)
      if [[ "$ROLLBACK_STARTED" == 1 ]]; then
        err "El rollback se interrumpió. Revise el servidor manualmente."
        append_history "FALLO + rollback interrumpido"
        exit "$EXIT_ROLLBACK_FAILED"
      fi
      [[ -n "$FAIL_REASON" ]] || FAIL_REASON="error inesperado (código $rc)"
      rollback
      rb_rc=$?
      endgroup
      if [[ "$rb_rc" == 0 ]]; then
        err "Despliegue fallido ($FAIL_REASON). Rollback automático OK: $SERVICE sigue en ${PREV_SHA:0:7} y responde sano."
        append_history "FALLO ($FAIL_REASON) → rollback OK"
        exit "$EXIT_ROLLED_BACK"
      fi
      err "Despliegue fallido ($FAIL_REASON) y el ROLLBACK NO QUEDÓ SANO. Intervención manual (ver docs DESPLIEGUE-CONTINUO.md)."
      append_history "FALLO ($FAIL_REASON) → rollback NO sano"
      exit "$EXIT_ROLLBACK_FAILED"
      ;;
    *)
      [[ -n "$FAIL_REASON" ]] || FAIL_REASON="error inesperado (código $rc)"
      err "Despliegue abortado antes de cambiar nada: $FAIL_REASON"
      if [[ "$LOCK_HELD" == 1 ]]; then
        append_history "ABORTADO ($FAIL_REASON)"
      fi
      exit "$EXIT_ABORTED"
      ;;
  esac
}

# ---- Pasos ---------------------------------------------------------------------
parse_args() {
  if [[ $# -ne 2 ]]; then
    die "Uso: bash -s -- <apiCooperative|clientCooperative> <sha-completo>"
  fi
  REPO="$1"
  SHA="$2"
  case "$REPO" in
    apiCooperative)
      SERVICE="api"
      CONTAINER="cooperative_api"
      OTHER_SERVICE="client"
      SERVICE_URLS=("${API_URLS[@]}")
      OTHER_URLS=("${CLIENT_URLS[@]}")
      ;;
    clientCooperative)
      SERVICE="client"
      CONTAINER="cooperative_client"
      OTHER_SERVICE="api"
      SERVICE_URLS=("${CLIENT_URLS[@]}")
      OTHER_URLS=("${API_URLS[@]}")
      ;;
    *)
      die "Repositorio no permitido: '$REPO' (solo apiCooperative o clientCooperative)."
      ;;
  esac
  if [[ "$REPO" != "$SCRIPT_HOME_REPO" ]]; then
    die "Este script pertenece a $SCRIPT_HOME_REPO; no despliega $REPO."
  fi
  if [[ ! "$SHA" =~ ^[0-9a-f]{40}$ ]]; then
    die "SHA inválido: debe ser el hash completo de 40 caracteres hexadecimales."
  fi
  REPO_DIR="$WWW_DIR/$REPO"
  if [[ "${DEPLOY_DRY_RUN:-0}" == 1 ]]; then
    DRY_RUN=1
  fi
  local actor="${DEPLOY_ACTOR:-}"
  actor="${actor//[^[:alnum:]._-]/}"
  ACTOR="${actor:0:64}"
  [[ -n "$ACTOR" ]] || ACTOR="desconocido"
}

setup_run_log() {
  local file
  if ! mkdir -p "$RUN_LOG_DIR" 2>/dev/null; then
    warn "No se pudo crear $RUN_LOG_DIR; se continúa sin log en el servidor."
    return 0
  fi
  file="$RUN_LOG_DIR/$(date -u +%Y%m%dT%H%M%SZ)-$REPO-${SHA:0:7}.log"
  # tee -p: si se corta la conexión con GitHub, sigue escribiendo el archivo.
  if tee -p </dev/null >/dev/null 2>&1; then
    exec > >(tee -p -a "$file") 2>&1
  else
    exec > >(tee -a "$file") 2>&1
  fi
  log "Log de esta ejecución en el servidor: $file"
}

acquire_lock() {
  group "Lock del servidor"
  # Modo append (>>) para no borrar la información del proceso que tiene el lock.
  exec 9>>"$LOCK_FILE"
  if ! flock -n 9; then
    log "Hay otro despliegue en curso en el servidor (lock $LOCK_FILE):"
    log "   $(cat "$LOCK_FILE" 2>/dev/null || true)"
    log "Esperando hasta $((LOCK_TIMEOUT / 60)) min a que termine…"
    if ! flock -w "$LOCK_TIMEOUT" 9; then
      die "No se obtuvo el lock en $((LOCK_TIMEOUT / 60)) min. No se cambió nada."
    fi
  fi
  LOCK_HELD=1
  printf 'pid=%s repo=%s sha=%s desde=%s actor=%s\n' "$$" "$REPO" "${SHA:0:7}" "$(ts)" "$ACTOR" >"$LOCK_FILE" 2>/dev/null || true
  log "Lock obtenido ($(ts))."
}

lock_status_readonly() {
  if [[ ! -e "$LOCK_FILE" ]]; then
    log "   Lock: libre (archivo aún no existe)"
    return 0
  fi
  if exec 8<"$LOCK_FILE" && flock -n -s 8; then
    log "   Lock: libre"
  else
    log "   Lock: OCUPADO por otro despliegue → $(cat "$LOCK_FILE" 2>/dev/null || true)"
  fi
  exec 8<&- 2>/dev/null || true
}

precheck() {
  local cmd branch dirty gitdir running
  group "Pre-chequeos ($REPO → ${SHA:0:7})"
  for cmd in git curl flock sudo date; do
    command -v "$cmd" >/dev/null 2>&1 || die "Falta el comando '$cmd' en el servidor."
  done
  sudo -n true 2>/dev/null || die "sudo sin contraseña no está disponible para $(id -un)."
  dk version --format '{{.Server.Version}}' >/dev/null 2>&1 || die "No se puede usar Docker (sudo docker)."
  [[ -d "$REPO_DIR/.git" ]] || die "No existe el checkout $REPO_DIR."
  [[ -f "$COMPOSE_FILE" ]] || die "No existe $COMPOSE_FILE."
  cd "$REPO_DIR"

  branch="$(git symbolic-ref --quiet --short HEAD 2>/dev/null || true)"
  if [[ "$branch" != "$DEPLOY_BRANCH" ]]; then
    die "$REPO_DIR está en la rama '${branch:-HEAD desacoplado}', se esperaba '$DEPLOY_BRANCH'. No se cambió nada."
  fi

  gitdir="$(git rev-parse --git-dir)"
  for cmd in MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD rebase-merge rebase-apply; do
    if [[ -e "$gitdir/$cmd" ]]; then
      die "Hay una operación git a medias en $REPO_DIR ($cmd). No se cambió nada."
    fi
  done

  dirty="$(git --no-optional-locks status --porcelain --untracked-files=no)"
  if [[ -n "$dirty" ]]; then
    err "Hay cambios locales sin commit en $REPO_DIR (no se sobrescriben):"
    while IFS= read -r cmd; do log "     $cmd"; done <<<"$dirty"
    die "Árbol de trabajo con cambios locales en el servidor. Revíselos a mano (git diff) y vuelva a lanzar."
  fi

  PREV_SHA="$(git rev-parse --verify HEAD)"
  log "   Rama: $branch | HEAD actual: $(commit_line "$PREV_SHA")"

  PREV_IMAGE_ID="$(container_image_id "$CONTAINER")"
  PREV_IMAGE_NAME="$(container_image_name "$CONTAINER")"
  if [[ -z "$PREV_IMAGE_ID" || -z "$PREV_IMAGE_NAME" ]]; then
    die "No existe el contenedor $CONTAINER (sin imagen previa no hay rollback). Haga el primer despliegue a mano."
  fi
  running="$(dk inspect -f '{{.State.Status}}' "$CONTAINER" 2>/dev/null || true)"
  log "   Contenedor $CONTAINER: estado=$running imagen=$PREV_IMAGE_NAME ($(short_id "$PREV_IMAGE_ID"))"

  log "→ Salud base de $SERVICE (informativa):"
  check_urls_once "${SERVICE_URLS[@]}" || warn "$SERVICE no estaba sano ANTES del despliegue."
  log "→ Salud base de $OTHER_SERVICE (informativa):"
  if check_urls_once "${OTHER_URLS[@]}"; then
    OTHER_BASELINE_OK=1
  else
    OTHER_BASELINE_OK=0
    warn "$OTHER_SERVICE no estaba sano ANTES del despliegue; no se usará para decidir rollback."
  fi
}

save_rollback_image() {
  local tags=() t kept=1
  group "Imagen de rollback"
  ROLLBACK_TAG="$ROLLBACK_REPO_PREFIX/$SERVICE:${PREV_SHA:0:7}"
  dk tag "$PREV_IMAGE_ID" "$ROLLBACK_TAG" || die "No se pudo etiquetar la imagen previa como $ROLLBACK_TAG."
  log "   Imagen previa $(short_id "$PREV_IMAGE_ID") etiquetada como $ROLLBACK_TAG"

  # Conservar solo las últimas ROLLBACK_KEEP (la recién creada + las más nuevas).
  mapfile -t tags < <(dk images --format '{{.Repository}}:{{.Tag}}' "$ROLLBACK_REPO_PREFIX/$SERVICE" || true)
  for t in "${tags[@]}"; do
    [[ -n "$t" && "$t" != "$ROLLBACK_TAG" ]] || continue
    if ((kept < ROLLBACK_KEEP)); then
      kept=$((kept + 1))
      log "   Se conserva $t"
    else
      log "   Quitando etiqueta antigua $t"
      dk rmi "$t" >/dev/null 2>&1 || warn "No se pudo quitar $t (¿en uso?). Se deja."
    fi
  done
}

fetch_and_verify() {
  group "Actualizar código (fast-forward a ${SHA:0:7})"
  GIT_TERMINAL_PROMPT=0 git fetch --no-tags --quiet origin "+refs/heads/$DEPLOY_BRANCH:refs/remotes/origin/$DEPLOY_BRANCH" 9>&- \
    || die "git fetch origin $DEPLOY_BRANCH falló (¿llave de GitHub del servidor?). No se cambió nada."
  git cat-file -e "${SHA}^{commit}" 2>/dev/null \
    || die "El commit $SHA no existe en origin tras el fetch. No se cambió nada."
  git merge-base --is-ancestor "$SHA" "refs/remotes/origin/$DEPLOY_BRANCH" \
    || die "El commit ${SHA:0:7} no está en origin/$DEPLOY_BRANCH. No se cambió nada."
  git merge-base --is-ancestor HEAD "$SHA" \
    || die "El servidor está en $(commit_line HEAD), que no es ancestro de ${SHA:0:7} (versión más nueva o divergente). No se retrocede ni se fuerza. No se cambió nada."
}

apply_fast_forward() {
  STAGE="deploying"   # desde aquí, cualquier fallo → rollback automático
  git merge --ff-only --quiet "$SHA" 9>&-
  log "   Código en $(commit_line HEAD)"
}

run_deploy_script() {
  local rc=0
  group "deploy.sh ($REPO)"
  [[ -f "$REPO_DIR/deploy.sh" ]] || die "No existe $REPO_DIR/deploy.sh en ${SHA:0:7}."
  cd "$REPO_DIR"
  # Sin chmod: cambiar el modo de un archivo versionado ensuciaría el árbol.
  if [[ -x ./deploy.sh ]]; then
    ./deploy.sh 9>&- || rc=$?
  else
    log "   deploy.sh no es ejecutable; se ejecuta con bash."
    bash ./deploy.sh 9>&- || rc=$?
  fi
  if [[ "$rc" != 0 ]]; then
    die "deploy.sh terminó con error (código $rc)."
  fi
}

verify_health() {
  local new_id
  group "Salud tras el despliegue"
  new_id="$(container_image_id "$CONTAINER")"
  if [[ -z "$new_id" ]]; then
    die "El contenedor $CONTAINER no existe tras deploy.sh."
  fi
  if [[ "$new_id" == "$PREV_IMAGE_ID" ]]; then
    die "El contenedor $CONTAINER sigue con la imagen anterior ($(short_id "$new_id")); la versión nueva no quedó activa."
  fi
  log "→ $SERVICE (desplegado):"
  if ! wait_healthy "$HEALTH_ATTEMPTS" "${SERVICE_URLS[@]}"; then
    die "$SERVICE no respondió 200 tras $HEALTH_ATTEMPTS intentos."
  fi
  log "→ $OTHER_SERVICE (no debe romperse):"
  if [[ "$OTHER_BASELINE_OK" == 1 ]]; then
    if ! wait_healthy "$HEALTH_ATTEMPTS" "${OTHER_URLS[@]}"; then
      die "$OTHER_SERVICE dejó de responder 200 tras desplegar $SERVICE."
    fi
  else
    check_urls_once "${OTHER_URLS[@]}" || warn "$OTHER_SERVICE sigue sin estar sano (ya fallaba antes del despliegue)."
  fi
}

rollback() {
  local rc=0 cur_head name_id cur_id need_recreate=0
  ROLLBACK_STARTED=1
  set +e
  err "Despliegue fallido: $FAIL_REASON → rollback automático a $(commit_line "$PREV_SHA")."
  warn "Las migraciones de base de datos que ya se hayan ejecutado NO se revierten."
  group "ROLLBACK de $SERVICE a ${PREV_SHA:0:7}"

  # 1) Código: solo seguro porque el árbol estaba limpio y solo se avanzó con fast-forward.
  cur_head="$(git -C "$REPO_DIR" rev-parse HEAD 2>/dev/null)"
  if [[ "$cur_head" != "$PREV_SHA" ]]; then
    if git -C "$REPO_DIR" reset --hard --quiet "$PREV_SHA" 9>&-; then
      log "   git: restaurado a $(commit_line "$PREV_SHA")"
    else
      err "git reset --hard ${PREV_SHA:0:7} falló en $REPO_DIR."
      rc=1
    fi
  else
    log "   git: ya estaba en ${PREV_SHA:0:7}"
  fi

  # 2) Nombre de imagen que usa compose → imagen previa (para que un `up` futuro no use la fallida).
  name_id="$(image_id_of "$PREV_IMAGE_NAME")"
  if [[ "$name_id" != "$PREV_IMAGE_ID" ]]; then
    if dk tag "$PREV_IMAGE_ID" "$PREV_IMAGE_NAME"; then
      log "   imagen: $PREV_IMAGE_NAME → $(short_id "$PREV_IMAGE_ID") (= $ROLLBACK_TAG)"
    else
      err "No se pudo re-etiquetar $PREV_IMAGE_NAME con la imagen previa."
      rc=1
    fi
  else
    log "   imagen: $PREV_IMAGE_NAME ya apunta a la imagen previa"
  fi

  # 3) Contenedor: recrear solo si corre otra imagen o no está sano.
  cur_id="$(container_image_id "$CONTAINER")"
  if [[ -z "$cur_id" ]]; then
    log "   contenedor: $CONTAINER no existe → se crea con la imagen previa"
    need_recreate=1
  elif [[ "$cur_id" != "$PREV_IMAGE_ID" ]]; then
    log "   contenedor: corre $(short_id "$cur_id") ≠ previa $(short_id "$PREV_IMAGE_ID") → se recrea"
    need_recreate=1
  else
    log "   contenedor: sigue con la imagen previa; comprobando salud…"
    if ! wait_healthy 3 "${SERVICE_URLS[@]}"; then
      log "   contenedor: no está sano → se recrea"
      need_recreate=1
    else
      log "   contenedor: sano → NO se recrea"
    fi
  fi
  if [[ "$need_recreate" == 1 ]]; then
    # --no-deps: no toca postgres/minio. --no-build: usa la imagen previa ya etiquetada.
    if ! dc up -d --no-build --no-deps --force-recreate "$SERVICE"; then
      err "docker compose up del servicio $SERVICE falló durante el rollback."
      rc=1
    fi
  fi

  # 4) Re-chequeo de salud.
  log "→ Salud tras rollback ($SERVICE):"
  if ! wait_healthy "$HEALTH_ATTEMPTS" "${SERVICE_URLS[@]}"; then
    err "$SERVICE NO responde sano tras el rollback."
    rc=1
  fi
  log "→ Salud tras rollback ($OTHER_SERVICE):"
  if [[ "$OTHER_BASELINE_OK" == 1 ]]; then
    if ! wait_healthy 6 "${OTHER_URLS[@]}"; then
      err "$OTHER_SERVICE NO responde sano tras el rollback."
      rc=1
    fi
  else
    check_urls_once "${OTHER_URLS[@]}" || warn "$OTHER_SERVICE sigue sin estar sano (ya fallaba antes)."
  fi

  if [[ "$rc" == 0 ]]; then
    log "=== ROLLBACK SANO: $SERVICE quedó en $(commit_line "$PREV_SHA"), imagen $(short_id "$PREV_IMAGE_ID") ==="
  else
    err "=== ROLLBACK NO SANO: revisar a mano. Imagen previa: $ROLLBACK_TAG | commit previo: $PREV_SHA ==="
  fi
  log "AVISO: las migraciones que ya se ejecutaron NO se revierten."
  return "$rc"
}

report_success() {
  local new_id dirty
  STAGE="done"
  set +e
  group "Resultado"
  new_id="$(container_image_id "$CONTAINER")"
  log "✔ Despliegue de $REPO OK ($(ts))"
  log "   Commit desplegado: $(commit_line "$SHA")"
  log "   Commit previo:     $(commit_line "$PREV_SHA")"
  log "   Imagen nueva:      $PREV_IMAGE_NAME ($(short_id "$new_id"))"
  log "   Imagen de rollback: $ROLLBACK_TAG ($(short_id "$PREV_IMAGE_ID"))"
  log "   Actor:             $ACTOR"
  dk ps --filter 'name=cooperative_' --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
  dirty="$(git -C "$REPO_DIR" --no-optional-locks status --porcelain --untracked-files=no 2>/dev/null)"
  if [[ -n "$dirty" ]]; then
    warn "deploy.sh dejó cambios en archivos versionados; el próximo despliegue abortará hasta limpiarlos: $dirty"
  fi
  endgroup
  append_history "OK"
}

dry_run() {
  local remote_main rc=0
  group "DRY-RUN ($REPO → ${SHA:0:7}): solo lectura"
  log "   Modo DEPLOY_DRY_RUN=1: no se toma lock, no hay fetch/merge/build/up."
  lock_status_readonly
  endgroup
  precheck
  group "DRY-RUN: comprobación de versión"
  remote_main="$(GIT_TERMINAL_PROMPT=0 git ls-remote origin "refs/heads/$DEPLOY_BRANCH" 2>/dev/null | cut -f1)" \
    || die "git ls-remote origin falló (¿llave de GitHub del servidor?)."
  [[ -n "$remote_main" ]] || die "origin no tiene la rama $DEPLOY_BRANCH."
  log "   origin/$DEPLOY_BRANCH (remoto): ${remote_main:0:7} | servidor: ${PREV_SHA:0:7} | a desplegar: ${SHA:0:7}"
  if [[ "$SHA" == "$remote_main" ]]; then
    log "   ✔ ${SHA:0:7} es la punta actual de origin/$DEPLOY_BRANCH"
  elif git cat-file -e "${SHA}^{commit}" 2>/dev/null && git cat-file -e "${remote_main}^{commit}" 2>/dev/null; then
    if git merge-base --is-ancestor "$SHA" "$remote_main"; then
      log "   ✔ ${SHA:0:7} está en origin/$DEPLOY_BRANCH"
    else
      err "${SHA:0:7} NO está en origin/$DEPLOY_BRANCH: el despliegue real abortaría."
      rc=1
    fi
  else
    warn "No se puede verificar localmente si ${SHA:0:7} está en origin/$DEPLOY_BRANCH (faltan objetos; el despliegue real hace fetch)."
  fi
  if git cat-file -e "${SHA}^{commit}" 2>/dev/null; then
    if git merge-base --is-ancestor "$PREV_SHA" "$SHA"; then
      log "   ✔ fast-forward posible ${PREV_SHA:0:7} → ${SHA:0:7}"
    else
      err "No es fast-forward desde ${PREV_SHA:0:7}: el despliegue real abortaría."
      rc=1
    fi
  else
    log "   (commit ${SHA:0:7} aún no está en el servidor; fast-forward se comprobará tras el fetch)"
  fi
  group "DRY-RUN: lo que haría"
  log "   1. Lock $LOCK_FILE (espera máx. $((LOCK_TIMEOUT / 60)) min)"
  log "   2. Etiquetar imagen $(short_id "$PREV_IMAGE_ID") como $ROLLBACK_REPO_PREFIX/$SERVICE:${PREV_SHA:0:7} (conservar $ROLLBACK_KEEP)"
  log "   3. git fetch origin $DEPLOY_BRANCH + git merge --ff-only ${SHA:0:7} en $REPO_DIR"
  log "   4. cd $REPO_DIR && ./deploy.sh"
  log "   5. Salud ($HEALTH_ATTEMPTS×${HEALTH_INTERVAL}s): ${SERVICE_URLS[*]} y ${OTHER_URLS[*]}"
  log "   6. Si falla: git reset --hard ${PREV_SHA:0:7}, docker tag → $PREV_IMAGE_NAME, compose up --no-deps --force-recreate $SERVICE"
  endgroup
  if [[ "$rc" != 0 ]]; then
    die "DRY-RUN: el despliegue real no podría completarse (ver arriba)."
  fi
  log "DRY-RUN OK: no se cambió nada."
}

main() {
  trap on_exit EXIT
  trap 'on_err "$LINENO" "$BASH_COMMAND"' ERR
  # Si GitHub corta la conexión o se cancela el job, el despliegue termina (o hace rollback) igual.
  trap '' HUP PIPE
  trap 'FAIL_REASON="${FAIL_REASON:-interrumpido (SIGINT)}"; exit 130' INT
  trap 'FAIL_REASON="${FAIL_REASON:-interrumpido (SIGTERM)}"; exit 143' TERM

  parse_args "$@"
  STAGE="precheck"
  if [[ "$DRY_RUN" == 1 ]]; then
    dry_run
    return 0
  fi
  setup_run_log
  log "=== Despliegue $REPO → ${SHA:0:7} | actor: $ACTOR | $(ts) ==="
  acquire_lock
  precheck
  save_rollback_image
  fetch_and_verify
  apply_fast_forward
  run_deploy_script
  verify_health
  report_success
}

# Todo el script está en funciones y main lee de /dev/null: así ningún comando
# (docker compose exec, ssh, etc.) consume el resto del script que llega por stdin.
main "$@" </dev/null
