#!/usr/bin/env bash
# Installs the .deb on this machine (needs root, systemd and Docker), waits for the app to answer over HTTP,
# then reinstalls, removes and purges it. Usage: sudo DEB=/path/to/pkg.deb packaging/deb/test.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); . "$here/product.conf"
: "${DEB:?set DEB to the .deb path}"
step() { printf '\n== %s\n' "$*"; }

# The package pins ghcr.io/.../<image>:<tag> for backend, web and updater — the tag is the release version for a
# release package and :edge for a snapshot built from a master push. If a release was built before its images were
# published (deb.yml dispatched with a version before docker-publish.yml pushed that tag), every container fails to
# pull with "manifest unknown". Starting the service then burns the full 120x5s wait loop below and reports only
# "app did not answer (last code 000)", which says nothing about the cause. Resolve each image first: the same
# mistake then fails in seconds and names the missing image.
if [ "${SKIP_IMAGE_CHECK:-0}" = 1 ]; then
  step "check the pinned container images exist"; echo "skipped (SKIP_IMAGE_CHECK=1)"
else
  step "check the pinned container images exist"
  refs=$(dpkg-deb --fsys-tarfile "$DEB" | tar -xO "./usr/lib/$PKG/docker-compose.yml" \
         | sed -n 's/^[[:space:]]*image:[[:space:]]*//p' | tr -d "\"'")
  [ -n "$refs" ] || { echo "no image: lines found in the packaged docker-compose.yml" >&2; exit 1; }
  missing=""
  if ! command -v docker >/dev/null 2>&1; then
    echo "docker is not installed yet; skipping the registry check (the install step brings it)"
  else
    for ref in $refs; do
      if err=$(docker manifest inspect "$ref" 2>&1 >/dev/null); then
        echo "ok       $ref"
      elif printf '%s' "$err" | grep -qiE 'manifest unknown|not found|unknown manifest|name unknown'; then
        # "manifest unknown" is definitive: the tag was never pushed. Any other failure
        # (network, registry hiccup) is inconclusive and must not fail the run.
        echo "MISSING  $ref" >&2; missing="$missing $ref"
      else
        echo "unknown  $ref (registry error, not counted): ${err%%$'\n'*}" >&2
      fi
    done
  fi
  if [ -n "$missing" ]; then
    echo "not published:$missing" >&2
    echo "The package pins the images by tag (see the image: lines above) and cannot install until they exist." >&2
    echo "For a release: push the v<version> tag so docker-publish.yml builds it, wait for that run, then dispatch deb.yml" >&2
    echo "with the same version. For a master snapshot deb.yml pins :edge, which a master push normally publishes." >&2
    exit 1
  fi
fi

step "install with the one-command installer"; DEB_FILE="$DEB" bash "$here/install-linux.sh"
systemctl is-enabled "$PKG.service"
[ "$(stat -c %a "/etc/$PKG/$PKG.env")" = 600 ] || { echo "env file is not mode 600" >&2; exit 1; }
! grep -q '@SECRET@' "/etc/$PKG/$PKG.env" || { echo "unreplaced secret placeholder" >&2; exit 1; }
step "wait for http://127.0.0.1:$PORT$PATHCHECK"
ok=0; code=000
for _ in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT$PATHCHECK" || true)
  case "$code" in 2*|3*) ok=1; break;; esac; sleep 5
done
if [ "$ok" != 1 ]; then
  systemctl status "$PKG.service" --no-pager || true; docker ps -a || true
  docker compose --project-name "$PROJECT" logs --tail 60 || true
  echo "app did not answer (last code $code)" >&2; exit 1
fi
echo "answered HTTP $code"
step "reinstall keeps settings"
sum=$(sha256sum "/etc/$PKG/$PKG.env"); apt-get install -y --reinstall "$DEB"
[ "$sum" = "$(sha256sum "/etc/$PKG/$PKG.env")" ] || { echo "settings changed on reinstall" >&2; exit 1; }
step "remove"; apt-get remove -y "$PKG"
! systemctl is-active --quiet "$PKG.service" || { echo "service still active after remove" >&2; exit 1; }
[ -z "$(docker ps -q --filter "label=com.docker.compose.project=$PROJECT")" ] || { echo "containers still running after remove" >&2; exit 1; }
[ -f "/etc/$PKG/$PKG.env" ] || { echo "settings were removed by apt remove" >&2; exit 1; }
step "purge keeps settings and data"; sum=$(sha256sum "/etc/$PKG/$PKG.env"); apt-get purge -y "$PKG"
[ -f "/etc/$PKG/$PKG.env" ] && [ "$sum" = "$(sha256sum "/etc/$PKG/$PKG.env")" ] || { echo "settings changed or vanished on purge" >&2; exit 1; }
step "reinstall after purge reuses settings and data"
DEB_FILE="$DEB" bash "$here/install-linux.sh"
[ "$sum" = "$(sha256sum "/etc/$PKG/$PKG.env")" ] || { echo "settings regenerated after purge (would not match the data volumes)" >&2; exit 1; }
ok=0; for _ in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT$PATHCHECK" || true)
  case "$code" in 2*|3*) ok=1; break;; esac; sleep 5
done
[ "$ok" = 1 ] || { docker compose --project-name "$PROJECT" logs --tail 60 || true; echo "app did not answer after reinstall (last code $code)" >&2; exit 1; }
echo "answered HTTP $code after purge and reinstall"
step "clean up everything"; apt-get purge -y "$PKG"; docker compose --project-name "$PROJECT" down -v >/dev/null 2>&1 || true; rm -rf "/etc/$PKG"
echo OK
