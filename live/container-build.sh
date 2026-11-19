#!/bin/bash
# Runs inside the debian:trixie container started by build.sh.
set -euo pipefail
cd /live
# Hand the results back to the person who started the build, even if it fails. Never the build system itself
# (chroot, binary, cache, .build): the 0.7 ISO was made from a bootstrap cache that an earlier `chown -R /live`
# had given to user 1000, so its whole base system was owned by that user and su, passwd and mount lost setuid.
give_back() {
  [ -n "${HOST_UID:-}" ] || return 0
  find /live -mindepth 1 -maxdepth 1 ! -name chroot ! -name binary ! -name cache ! -name .build \
    -exec chown -R "$HOST_UID:${HOST_GID:-$HOST_UID}" {} + 2>/dev/null || true
}
trap give_back EXIT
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

# A cache that is not all root's would poison the new system (see give_back): start it again
for d in cache/bootstrap cache/packages.bootstrap cache/packages.chroot cache/packages.binary; do
  if [ -d "$d" ] && [ -n "$(find "$d" ! -user root -print -quit)" ]; then
    echo "Removing $d: some of its files are not owned by root."
    rm -rf "$d"
  fi
done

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
# the system the installer copies to disk: owned by root, setuid tools intact
owned=$(find chroot -xdev ! -path 'chroot/home/*' \( -uid 1000 -o -gid 1000 -o -uid "${HOST_UID:-1000}" -o -gid "${HOST_GID:-1000}" \) -printf '    %u:%g %p\n' 2>/dev/null | head -5)
[ -z "$owned" ] || problems="$problems\n  - system files are owned by your user instead of root (first ones):\n$owned"
for f in usr/bin/su usr/bin/passwd usr/bin/mount usr/bin/sudo; do
  [ -u "chroot/$f" ] || problems="$problems\n  - /$f lost its setuid bit"
done
[ -e chroot/var/cache/cracklib/cracklib_dict.pwd ] || problems="$problems\n  - no password dictionary (the installer's password page would say \"error loading dictionary\")"
[ -e chroot/usr/lib/x86_64-linux-gnu/security/pam_gnome_keyring.so ] || problems="$problems\n  - no pam_gnome_keyring (the login keyring would not unlock at login)"
grep -q '^allowWeakPasswords: true' chroot/etc/calamares/modules/users.conf 2>/dev/null || problems="$problems\n  - the installer's users.conf was not patched"
grep -q -- '- preservefiles' chroot/etc/calamares/settings.conf 2>/dev/null || problems="$problems\n  - the installer would not keep its log"
if [ -n "$problems" ]; then
  printf "\nThe ISO was built but is NOT usable:$problems\n\nDo not write it to a USB stick. Send these lines to Claude.\n"
  exit 1
fi
echo ""
echo "Checked the ISO: live user setup, installer tools, GRUB pool, Grimm desktop, file owners, setuid tools, password dictionary and login keyring are all in it."
