#!/bin/bash
# Keeps every Grimm OS ISO: uploads one to its own GitHub Release (vX.Y.Z), with its checksum and the
# grimm-desktop .deb of the same version. ISOs never go into git itself (100 MB limit, and every clone
# would download them all). Run with:   bash tools/publish-iso.sh path/to/grimm-os-X.Y.Z-amd64.hybrid.iso ["notes"]
# Re-running is safe: the release is reused and files with the same name are replaced.
set -euo pipefail
cd "$(dirname "$0")/.."
iso=${1:?usage: bash tools/publish-iso.sh ISO [notes]}
notes=${2:-}
[ -f "$iso" ] || { echo "No such file: $iso"; exit 1; }
name=$(basename "$iso")
ver=$(sed -n 's/^grimm-os-\([0-9][0-9.]*\)-amd64.*/\1/p' <<<"$name")
[ -n "$ver" ] || { echo "Can't read the version from $name (expected grimm-os-X.Y.Z-amd64...iso)"; exit 1; }
size=$(stat -c %s "$iso")
[ "$size" -lt 2147483648 ] || { echo "$name is over 2 GiB, the GitHub limit for one release file"; exit 1; }

work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
echo "Checksum of $name ..."
(cd "$(dirname "$iso")" && sha256sum "$name") > "$work/$name.sha256"
files=("$iso" "$work/$name.sha256")
deb="dist/grimm-desktop_${ver}_all.deb"
[ -f "$deb" ] && files+=("$deb")

tag="v$ver"
if ! gh release view "$tag" >/dev/null 2>&1; then
  commit=$(git rev-parse HEAD)
  gh release create "$tag" --target "$commit" --title "Grimm OS $ver" \
    --notes "${notes:-Grimm OS $ver. Write the ISO to a USB stick (or copy it to a Ventoy stick) and boot from it. Check it first: sha256sum -c $name.sha256}"
fi
echo "Uploading $(numfmt --to=iec "$size") to release $tag. On a slow connection this takes a while; if it drops, run the same command again."
for i in 1 2 3; do
  gh release upload "$tag" "${files[@]}" --clobber && { echo "Done: $(gh release view "$tag" --json url -q .url)"; exit 0; }
  echo "Upload failed (try $i of 3), retrying in 30 s"; sleep 30
done
exit 1
