#!/usr/bin/env bash
# Builds dist/grimm-desktop_<version>_all.deb from src/grimm-desktop.
set -euo pipefail
cd "$(dirname "$0")"
src=src/grimm-desktop
ver=$(awk '/^Version:/{print $2}' "$src/DEBIAN/control")
out="dist/grimm-desktop_${ver}_all.deb"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp -a "$src" "$tmp/pkg"
# only system folders at the top of the package: a stray file there would be installed into / on every machine
stray=$(find "$tmp/pkg" -mindepth 1 -maxdepth 1 ! -name DEBIAN ! -name usr ! -name etc -printf '%f ')
if [ -n "$stray" ]; then echo "Not building: unexpected files at the top of $src: $stray"; exit 1; fi
find "$tmp/pkg" -name __pycache__ -prune -exec rm -rf {} +
find "$tmp/pkg" -type d -exec chmod 755 {} +
find "$tmp/pkg" -type f -exec chmod 644 {} +
chmod 755 "$tmp/pkg"/usr/bin/* "$tmp/pkg"/usr/lib/grimm/grimm-shell.py "$tmp/pkg"/usr/lib/grimm/grimm-start \
  "$tmp/pkg"/usr/lib/grimm/grimm-shell-loop "$tmp/pkg"/usr/lib/grimm/grimm-get-app "$tmp/pkg"/usr/lib/grimm/grimm-update "$tmp/pkg"/usr/bin/grimm-move "$tmp/pkg"/usr/lib/grimm/grimm-installer "$tmp/pkg"/usr/lib/grimm/grimm-lock \
  "$tmp/pkg"/DEBIAN/postinst "$tmp/pkg"/DEBIAN/prerm "$tmp/pkg"/DEBIAN/postrm
size=$(du -sk --exclude=DEBIAN "$tmp/pkg" | cut -f1)
echo "Installed-Size: $size" >> "$tmp/pkg/DEBIAN/control"
(cd "$tmp/pkg" && find . -type f ! -path './DEBIAN/*' -printf '%P\0' | xargs -0 md5sum > DEBIAN/md5sums)
mkdir -p dist
dpkg-deb --root-owner-group -Zxz --build "$tmp/pkg" "$out" >/dev/null
echo "Built $out"
