#!/bin/bash
# Grimm OS move day, step 1 (runs on the old system): back up this home folder to a drive.
#
#   bash backup-home.sh /path/to/drive              everything: files, projects, Claude/Cowork sessions, browsers, keys
#   bash backup-home.sh /path/to/drive --claude     only the Claude desktop and Claude Code data (a quick top-up
#                                                   right before installing, so the newest chats are in it too)
#
# Writes into <drive>/grimm-restore/: home-backup.tar.gz (or claude-latest.tar.gz) with a .sha256 next to it,
# CONTENTS.txt, the apt sources and signing keys the restore needs, and the restore script itself.
# Left out: caches, games and toolchains that reinstall themselves, and build output (listed in CONTENTS.txt).
set -euo pipefail

drive=${1:?Give the drive to back up to, for example /run/media/$USER/Ventoy}
mode=${2:-all}
[ -d "$drive" ] && [ -w "$drive" ] || { echo "Can't write to $drive. Is the drive plugged in?"; exit 1; }
out="$drive/grimm-restore"
mkdir -p "$out"
here=$(cd "$(dirname "$0")" && pwd)
cd "$HOME"

# Anything below that matches is skipped. Paths are relative to the home folder.
EXCLUDES=(
  ./.cache ./.local/share/Trash ./.local/share/Steam ./.var/app/org.vinegarhq.Vinegar
  ./.npm ./.nvm ./.dotnet ./.dotnet8 ./.nuget/packages ./.faceless-shorts/venv
  ./grimm-backup ./projects/grimm-os/live ./projects/grimm-os/dist
  './.config/Claude/Cache' './.config/Claude/Code Cache' './.config/Claude/GPUCache'
  './.config/Claude/DawnGraphiteCache' './.config/Claude/DawnWebGPUCache'
  './.config/discord/Cache' './.config/discord/Code Cache' './.config/discord/GPUCache'
  './.config/BraveSoftware/Brave-Browser/*/Cache' './.config/BraveSoftware/Brave-Browser/*/Code Cache'
  './.config/BraveSoftware/Brave-Browser/*/GPUCache' './.config/BraveSoftware/Brave-Browser/*/Service Worker/CacheStorage'
  './snap/*/common/.cache' './snap/firefox/common/.mozilla/firefox/*/cache2'
  'node_modules' '__pycache__'
)
args=(); for e in "${EXCLUDES[@]}"; do args+=(--exclude="$e"); done

if [ "$mode" = --claude ]; then
  name=claude-latest
  items=(./.claude ./.claude.json ./.config/Claude)
  echo "Quit the Claude app first, so its files are not changing while they are copied."
else
  name=home-backup
  items=(.)
  # the apt sources and signing keys for apps that come from their makers' own repositories
  for f in /etc/apt/sources.list.d/claude-desktop.list /usr/share/keyrings/claude-desktop-archive-keyring.asc \
           /etc/apt/sources.list.d/brave-browser-release.sources /usr/share/keyrings/brave-browser-archive-keyring.gpg; do
    [ -f "$f" ] && cp "$f" "$out/"
  done
  cp "$here/restore-home.sh" "$here/backup-home.sh" "$out/"
  { echo "Backup of $HOME made $(date '+%Y-%m-%d %H:%M') on $(hostname)"; echo
    echo "Included (size on disk, before compression):"
    for p in .[!.]* *; do [ -e "$p" ] || continue; printf '%10s  %s\n' "$(du -sh -- "$p" 2>/dev/null | cut -f1)" "$p"; done
    echo; echo "Left out (caches, games and toolchains that reinstall, build output):"; printf '  %s\n' "${EXCLUDES[@]}"
    echo; echo "Apps installed with apt on the old system (for reference):"; apt-mark showmanual 2>/dev/null | tr '\n' ' '; echo
    command -v snap >/dev/null && { echo; echo "Snaps:"; snap list 2>/dev/null | awk 'NR>1{print "  "$1}'; }
    command -v flatpak >/dev/null && { echo; echo "Flatpaks:"; flatpak list --app --columns=application 2>/dev/null | sed 's/^/  /'; }
  } > "$out/CONTENTS.txt"
fi

echo "Writing $out/$name.tar.gz ..."
z=gzip; command -v pigz >/dev/null && z=pigz
set +e
tar -C "$HOME" "${args[@]}" --warning=no-file-changed -cf - "${items[@]}" | $z > "$out/$name.tar.gz.part"
rc=("${PIPESTATUS[@]}")
set -e
# tar exit 1 only means a file changed while it was read (a running app); 2 is a real failure
if [ "${rc[0]}" -gt 1 ] || [ "${rc[1]}" -ne 0 ]; then echo "The backup failed (tar ${rc[0]}, $z ${rc[1]})."; exit 1; fi
mv "$out/$name.tar.gz.part" "$out/$name.tar.gz"
sync
echo "Checking the copy on the drive ..."
(cd "$out" && sha256sum "$name.tar.gz" > "$name.tar.gz.sha256")
dd if="$out/$name.tar.gz" iflag=nocache count=0 status=none 2>/dev/null || true   # read it back from the drive, not memory
(cd "$out" && sha256sum -c "$name.tar.gz.sha256" >/dev/null) || { echo "The checksum does not match: the drive may be failing."; exit 1; }
"$z" -t "$out/$name.tar.gz" || { echo "The archive is damaged."; exit 1; }
echo "Done: $out/$name.tar.gz ($(du -h "$out/$name.tar.gz" | cut -f1)), checksum verified."
