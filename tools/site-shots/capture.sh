#!/bin/bash
# Website screenshots of Grimm on a hidden screen, with a demo user and demo data (no real names, networks,
# notifications or apps). Usage:  bash tools/site-shots/capture.sh dark|light WALLPAPER OUTDIR [PREFIX]
# Writes PREFIX-{desktop,launcher,dash,settings,rune}.png into OUTDIR. Needs Xvfb, openbox, maim, xdotool.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); D=$(cd "$HERE/../../src/grimm-desktop" && pwd); REPO=$(cd "$HERE/../.." && pwd)
mode=$1 wall=$2 outdir=$3 prefix=${4:-$1}; out=$outdir/$prefix
mkdir -p "$outdir"
T=$(mktemp -d); RT=/run/user/$(id -u)/gshots-$$   # short: the shell's socket path has a length limit
mkdir -p "$T/cfg/grimm" "$T/cache" "$T/home/projects" "$RT"; chmod 700 "$RT"
printf '{"mode":"%s","color":"wallpaper","wall":"%s","effects":true}' "$mode" "$wall" > "$T/cfg/grimm/settings.json"
date > "$T/cfg/grimm/welcome-done"
git clone -q "$REPO" "$T/home/projects/grimm-os"
printf '#!/bin/bash\nexec bash --rcfile %s/usr/share/grimm/bash/grimm.bash "$@"\n' "$D" > "$T/devshell"; chmod +x "$T/devshell"
SCR=:$(( 70 + $$ % 20 ))
export DISPLAY=$SCR XDG_CONFIG_HOME=$T/cfg XDG_CACHE_HOME=$T/cache XDG_RUNTIME_DIR=$RT GRIMM_SHELL_DIR=$D/usr/share/grimm/shell \
       PATH=$HERE/demobin:$D/usr/bin:$PATH GRIMM_TERMINAL_ALONE=1 SHELL=$T/devshell HOME=$T/home
Xvfb "$SCR" -screen 0 1600x900x24 >/dev/null 2>&1 & XV=$!
sleep 1
openbox --config-file "$D/usr/share/grimm/openbox/rc.xml" >/dev/null 2>&1 & OB=$!
python3 "$HERE/as-demo.py" > "$T/shell.log" 2>&1 & SH=$!
sleep 12
xdotool mousemove 1590 890
maim "$out-desktop.png"
grimmctl launcher; sleep 2.5; maim "$out-launcher.png"; xdotool key Escape; sleep 1
grimmctl dash; sleep 2.5; maim "$out-dash.png"; xdotool key Escape; sleep 1
grimmctl open settings; sleep 4; maim "$out-settings.png"
xdotool key super+q; sleep 1
(cd "$HOME/projects/grimm-os" && grimm-terminal >/dev/null 2>&1 &); sleep 3.5
t() { xdotool type --delay 14 "$1"; xdotool key Return; sleep "${2:-0.8}"; }
t 'clear; git log --oneline -5'
t ',save "git pull --rebase" sync'
t 'sleep 3' 3.8
xdotool key ctrl+shift+d; sleep 1.5
t 'ls'
t ',list'
xdotool key ctrl+shift+t; sleep 1.2; xdotool key ctrl+Page_Up; sleep 1
maim "$out-rune.png"
for p in $(pgrep -x grimm-terminal); do tr '\0' '\n' < "/proc/$p/environ" 2>/dev/null | grep -q GRIMM_TERMINAL_ALONE && kill "$p"; done
pkill -P "$SH" 2>/dev/null; kill "$SH" "$OB" 2>/dev/null; sleep 0.5; kill "$XV" 2>/dev/null
grep -iE "traceback|error" "$T/shell.log" | grep -viE "portal|dbind|AT-SPI|deprecat" | head -5
rm -rf "$T" "$RT"
ls "$out"-*.png
