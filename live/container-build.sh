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
for p in $(grep -vhE '^\s*(#|$)' config/package-lists/grimm.list.*); do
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

# Check the result, not just that lb finished: these are the things a first boot or install needs.
problems=""
for p in grimm-desktop user-setup live-config dosfstools efibootmgr lightdm calamares librsvg2-common; do
  chroot chroot dpkg -s "$p" >/dev/null 2>&1 || problems="$problems\n  - $p is not installed in the live system"
done
[ -n "$(find binary/pool -name 'grub-efi-amd64_*.deb' 2>/dev/null | head -1)" ] || problems="$problems\n  - no GRUB packages in the ISO's pool (installs would not boot)"
[ -n "$(find binary/dists -name 'Packages*' 2>/dev/null | head -1)" ] || problems="$problems\n  - the ISO's package pool has no index (the installer cannot use it)"
ls ./*.iso >/dev/null 2>&1 || problems="$problems\n  - no ISO file was written"
if [ -n "$problems" ]; then
  printf "\nThe ISO was built but is NOT usable:$problems\n\nDo not write it to a USB stick. Send these lines to Claude.\n"
  exit 1
fi
echo ""
echo "Checked the ISO: live user setup, installer tools, GRUB pool and Grimm desktop are all in it."
