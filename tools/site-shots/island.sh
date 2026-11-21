#!/bin/bash
# Captures of the living island for the website: playing, hovered (previous/next) and a volume moment.
# Usage: bash tools/site-shots/island.sh OUTDIR   (runs on its own D-Bus session, so no real player shows)
[ -z "${GRIMM_ISLAND_INNER:-}" ] && exec env GRIMM_ISLAND_INNER=1 dbus-run-session bash "$0" "$@"
set -u
HERE=$(cd "$(dirname "$0")" && pwd); D=$(cd "$HERE/../../src/grimm-desktop" && pwd); out=$1; mkdir -p "$out"
T=$(mktemp -d); RT=/run/user/$(id -u)/gisl-$$; mkdir -p "$T/cfg/grimm" "$T/cache" "$RT"; chmod 700 "$RT"
printf '{"mode":"dark","color":"wallpaper","wall":"starlake","effects":true}' > "$T/cfg/grimm/settings.json"; date > "$T/cfg/grimm/welcome-done"
SCR=:$(( 90 + $$ % 9 ))
export DISPLAY=$SCR XDG_CONFIG_HOME=$T/cfg XDG_CACHE_HOME=$T/cache XDG_RUNTIME_DIR=$RT GRIMM_SHELL_DIR=$D/usr/share/grimm/shell PATH=$HERE/demobin:$D/usr/bin:$PATH
Xvfb "$SCR" -screen 0 1600x900x24 >/dev/null 2>&1 & XV=$!; sleep 1
openbox >/dev/null 2>&1 & OB=$!
python3 "$HERE/as-demo.py" > "$T/shell.log" 2>&1 & SH=$!
sleep 9
G="470x46+722+0"   # the island: the clock is centred at x 800 and the island grows to the right
maim -g "$G" "$out/island-clock.png"
python3 "$HERE/fakeplayer.py" >/dev/null 2>&1 & PL=$!
sleep 2.5; xdotool mousemove 1599 899; sleep 0.5; maim -g "$G" "$out/island-playing.png"
xdotool mousemove 1062 27; sleep 0.9; maim -g "$G" "$out/island-hover.png"
xdotool mousemove 1599 899; grimmctl volume up; sleep 0.35; maim -g "$G" "$out/island-volume.png"
kill "$PL" "$SH" "$OB" 2>/dev/null; sleep 0.4; kill "$XV" 2>/dev/null; rm -rf "$T" "$RT"
ls "$out"/island-*.png
