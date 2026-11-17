#!/usr/bin/env bash
# Turns dist/*.deb into a signed apt repository in repo/public, ready to host
# (GitHub Pages, any static host). Needs: dpkg-dev apt-utils gnupg.
#
# One-time key:   gpg --quick-gen-key "Grimm OS Archive" ed25519 sign never
# Then:           GRIMM_KEY="Grimm OS Archive" repo/make-repo.sh
set -euo pipefail
cd "$(dirname "$0")/.."
key=${GRIMM_KEY:?set GRIMM_KEY to your signing key name or ID}
out=repo/public
mkdir -p "$out"
cp dist/*.deb "$out/"
cd "$out"
dpkg-scanpackages --multiversion . /dev/null > Packages 2>/dev/null
gzip -9kf Packages
apt-ftparchive -o APT::FTPArchive::Release::Origin="Grimm OS" -o APT::FTPArchive::Release::Label="Grimm OS" \
  -o APT::FTPArchive::Release::Suite=stable release . > Release
gpg --yes --local-user "$key" --clearsign -o InRelease Release
gpg --yes --local-user "$key" -abs -o Release.gpg Release
gpg --export "$key" > grimm-archive-keyring.gpg
echo "Repository ready in $out. Upload the whole folder, then on Grimm OS:"
echo "  sudo wget -O /etc/apt/keyrings/grimm.gpg https://YOUR-HOST/grimm-archive-keyring.gpg"
echo "  echo 'deb [signed-by=/etc/apt/keyrings/grimm.gpg] https://YOUR-HOST/ ./' | sudo tee /etc/apt/sources.list.d/grimm.list"
echo "  sudo apt update && sudo apt upgrade"
