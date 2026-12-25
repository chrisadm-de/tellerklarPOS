#!/usr/bin/env bash
umask 022
# Builds <pkg>_<version>_<arch>.deb for amd64 and arm64 (or one arch). The package installs a systemd service that
# runs the published, version-pinned container images with Docker Compose; it does not bundle the app itself.
# Usage: packaging/deb/build.sh <version> [amd64|arm64]     Output: dist/ (override with OUT_DIR)
# IMAGE_TAG overrides the tag the packaged compose file pins (default: the package version). Use it to build a
# snapshot package that installs the moving :edge images: `edge` is not a legal dpkg version, so the package still
# needs a numeric <version> while the images can track another tag.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(cd "$here/../.." && pwd)
. "$here/product.conf"
ver="${1:?version, e.g. 1.2.3}"; ver="${ver#v}"
# dpkg rejects a version that does not start with a digit. Say so here instead of letting dpkg-deb fail after the
# whole staging directory has been assembled.
case "$ver" in [0-9]*) ;; *) echo "version '$ver' must start with a digit (dpkg requires it)" >&2; exit 1 ;; esac
imgtag="${IMAGE_TAG:-$ver}"
[ -n "$imgtag" ] || { echo "IMAGE_TAG is empty" >&2; exit 1; }
archs="${2:-amd64 arm64}"; out="${OUT_DIR:-$root/dist}"; mkdir -p "$out"
for arch in $archs; do
  stage=$(mktemp -d); pkg="$stage/p"
  mkdir -p "$pkg/DEBIAN" "$pkg/usr/lib/$PKG" "$pkg/usr/share/$PKG" "$pkg/lib/systemd/system" "$pkg/usr/share/doc/$PKG"
  # The image tag is what the installer pulls; the package version only labels the .deb. They are the same for a
  # release (both 2.0.0) and differ for a snapshot (2.0.0~edge.<sha> installing :edge).
  sed "s/@VERSION@/$imgtag/g" "$here/docker-compose.yml" > "$pkg/usr/lib/$PKG/docker-compose.yml"
  # Shipped as an example; postinst creates /etc/$PKG/$PKG.env from it once, so the settings and generated secrets
  # (which match the data volumes) survive remove, purge and upgrades.
  sed "s/@VERSION@/$imgtag/g" "$here/$PKG.env" > "$pkg/usr/share/$PKG/$PKG.env.example"
  install -m 0644 "$here/$PKG.service" "$pkg/lib/systemd/system/$PKG.service"
  if [ -d "$here/bin" ]; then mkdir -p "$pkg/usr/bin"; install -m 0755 "$here"/bin/* "$pkg/usr/bin/"; fi
  install -m 0644 "$root/LICENSE" "$pkg/usr/share/doc/$PKG/copyright"
  printf '%s (%s) stable; urgency=medium\n\n  * %s %s. See %s\n\n -- Raktim Ranjit <ranjitraktim5@gmail.com>  %s\n' "$PKG" "$ver" "$TITLE" "$ver" "$DOCS" "$(date -R)" | gzip -9n > "$pkg/usr/share/doc/$PKG/changelog.Debian.gz"
  for s in postinst prerm postrm; do install -m 0755 "$here/$s" "$pkg/DEBIAN/$s"; done
  find "$pkg" -type d -exec chmod 0755 {} +
  size=$(du -sk "$pkg" | cut -f1)
  cat > "$pkg/DEBIAN/control" <<CTL
Package: $PKG
Version: $ver
Section: web
Priority: optional
Architecture: $arch
Installed-Size: $size
Depends: docker.io | docker-ce, docker-compose-v2 | docker-compose-plugin, systemd, curl
Maintainer: Raktim Ranjit <ranjitraktim5@gmail.com>
Homepage: $HOMEPAGE
Description: $SHORTDESC
$LONGDESC
CTL
  f="$out/${PKG}_${ver}_${arch}.deb"
  dpkg-deb --root-owner-group -Zxz --build "$pkg" "$f" >/dev/null
  ( cd "$out" && sha256sum "$(basename "$f")" > "$(basename "$f").sha256" )
  rm -rf "$stage"; echo "$f"
done
