#!/bin/bash
# Runs inside the debian:trixie container started by build.sh.
set -euo pipefail
cd /live
# hand everything back to the person who started the build, even if it fails
trap '[ -n "${HOST_UID:-}" ] && chown -R "$HOST_UID:${HOST_GID:-$HOST_UID}" /live' EXIT
chmod 755 auto/* config/hooks/live/* 2>/dev/null || true  # file modes can get lost when copying
sed -i 's/^Components: main$/Components: main contrib non-free non-free-firmware/' /etc/apt/sources.list.d/debian.sources
apt-get update -qq
apt-get install -y -qq live-build ca-certificates >/dev/null

# Fail fast if a package name is wrong, instead of 30 minutes into the build
missing=""
for p in $(grep -vhE '^\s*(#|$)' config/package-lists/*.list.chroot); do
  [ "$p" = grimm-desktop ] && continue
  apt-cache show "$p" >/dev/null 2>&1 || missing="$missing $p"
done
if [ -n "$missing" ]; then
  echo "These packages are not in Debian 13:$missing"
  echo "Remove or rename them in live/config/package-lists/grimm.list.chroot, then run build.sh again."
  exit 1
fi
echo "Package list checked: all names exist in Debian 13."

lb clean
lb config
# Name the boot menu entries "Grimm OS" (best effort: menu templates vary by live-build version)
cp -r /usr/share/live/build/bootloaders config/ 2>/dev/null || true
grep -rlI "Live system" config/bootloaders 2>/dev/null | xargs -r sed -i "s/Live system/Grimm OS/g" || true
lb build
