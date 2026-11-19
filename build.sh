#!/usr/bin/env bash
# Builds the Grimm OS ISO inside a Debian 13 container, so it works from Ubuntu or any Linux.
# Needs Docker (or Podman), ~15 GB free disk and downloads ~2 GB the first time.
set -euo pipefail
cd "$(dirname "$0")"
if command -v docker >/dev/null 2>&1; then ENGINE=docker
elif command -v podman >/dev/null 2>&1; then ENGINE=podman
else echo "Install Docker first:  sudo apt install docker.io docker-cli"; exit 1; fi

bash make-deb.sh
rm -f live/config/packages.chroot/grimm-desktop_*.deb
mkdir -p live/config/packages.chroot
ver=$(awk '/^Version:/{print $2}' src/grimm-desktop/DEBIAN/control)
cp "dist/grimm-desktop_${ver}_all.deb" live/config/packages.chroot/  # only this version, not older builds

echo "Building the ISO. This takes 20-60 minutes."
# The container hands the files back to you when it finishes, so there is no second password prompt to time out.
# A normal open-file limit: Debian 13's Docker gives containers about a billion, and apt closes every possible
# file handle before each helper it starts, so each apt step took 15 minutes.
sudo "$ENGINE" run --rm --privileged --ulimit nofile=1024:524288 -e HOST_UID="$(id -u)" -e HOST_GID="$(id -g)" -v "$PWD/live":/live debian:trixie bash /live/container-build.sh
iso=$(ls live/*.iso 2>/dev/null | head -1 || true)
if [ -z "$iso" ]; then echo "No ISO was produced. See live/build.log"; exit 1; fi
mv "$iso" dist/
ls live/*.sha256* >/dev/null 2>&1 && mv live/*.sha256* dist/ || true
echo "Done: dist/$(basename "$iso")"
