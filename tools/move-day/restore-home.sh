#!/bin/bash
# Grimm OS move day, step 2 (runs on the new Grimm OS, as you, once): bring the backup back.
#
#   bash /media/$USER/Ventoy/grimm-restore/restore-home.sh
#
# 1. checks the backup against its checksum
# 2. unpacks it into your home folder (a file Grimm already made is kept next to it as name.~1~), then the
#    newer Claude top-up if there is one, and makes everything yours
# 3. reinstalls the Claude desktop app (with what Cowork needs) and Brave from their makers' repositories,
#    plus git and the GitHub CLI
# Asks for your password once for step 3.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
say() { printf '%s\n' "$*"; }
ask() { local a; read -rp "$1 [y/N] " a; [[ "$a" =~ ^[Yy] ]]; }

[ -f "$here/home-backup.tar.gz" ] || { say "No home-backup.tar.gz next to this script."; exit 1; }
if [ "$USER" != nullbyte ]; then
  say "This backup was made by the user 'nullbyte'. Claude's saved sessions remember folders like /home/nullbyte/...,"
  say "so they only come back as they were for a user with that name. You are '$USER'."
  ask "Restore anyway?" || exit 1
fi

say "Checking the backup (a few minutes) ..."
(cd "$here" && sha256sum -c home-backup.tar.gz.sha256)
[ ! -f "$here/claude-latest.tar.gz" ] || (cd "$here" && sha256sum -c claude-latest.tar.gz.sha256)

# Ubuntu's look and default-app settings would override Grimm's own, and Ubuntu's snaps can't run here
SKIP=(./.config/gtk-3.0 ./.config/gtk-4.0 ./.config/mimeapps.list ./.config/grimm ./.local/share/themes/Grimm
      ./.config/xfce4/terminal ./.config/pulse ./.local/share/gnome-shell ./.config/dconf)
args=(); for s in "${SKIP[@]}"; do args+=(--exclude="$s"); done
z=gzip; command -v pigz >/dev/null && z=pigz

say "Unpacking into $HOME ..."
$z -dc "$here/home-backup.tar.gz" | tar -C "$HOME" --backup=numbered "${args[@]}" -xf -
if [ -f "$here/claude-latest.tar.gz" ]; then
  say "Adding the newest Claude sessions ..."
  rm -rf "$HOME/.config/Claude.before-top-up"; [ -d "$HOME/.config/Claude" ] && mv "$HOME/.config/Claude" "$HOME/.config/Claude.before-top-up"
  $z -dc "$here/claude-latest.tar.gz" | tar -C "$HOME" --overwrite -xf -
  rm -rf "$HOME/.config/Claude.before-top-up"
fi
chown -R "$(id -u):$(id -g)" "$HOME" 2>/dev/null || sudo chown -R "$(id -u):$(id -g)" "$HOME"
[ -d "$HOME/.ssh" ] && { chmod 700 "$HOME/.ssh"; find "$HOME/.ssh" -type f ! -name '*.pub' -exec chmod 600 {} +; }

say "Installing the Claude desktop app, Brave, git and the GitHub CLI (asks for your password) ..."
sudo install -d -m 755 /usr/share/keyrings /etc/apt/sources.list.d
for f in claude-desktop-archive-keyring.asc brave-browser-archive-keyring.gpg; do
  [ -f "$here/$f" ] && sudo install -m 644 "$here/$f" /usr/share/keyrings/
done
[ -f "$here/claude-desktop.list" ] && sudo install -m 644 "$here/claude-desktop.list" /etc/apt/sources.list.d/
[ -f "$here/brave-browser-release.sources" ] && sudo install -m 644 "$here/brave-browser-release.sources" /etc/apt/sources.list.d/
sudo apt-get update
# Cowork runs its tasks in a small virtual machine: the app only *recommends* those parts, so ask for them
sudo apt-get install -y --install-recommends claude-desktop
sudo apt-get install -y gnome-keyring git gh $( [ -f "$here/brave-browser-release.sources" ] && echo brave-browser )

say ""
say "Done. Log out and back in, then open Claude: your Cowork sessions are listed there."
say "If Claude asks you to sign in, do so; the sessions are on this computer and appear after."
