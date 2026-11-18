# Grimm OS: notes for Claude

A Linux OS that makes old laptops feel fast and calm. It uses the Linux kernel and Debian 13 ("trixie") packages, so apt works, with a fully custom Grimm desktop and branding on top. The target is old low-spec laptops (4 GB RAM, dual-core, integrated graphics). **Performance comes before decorative effects.**

Product principles (Claude directs this project; Sanskar handed it over in 0.3):
- Nothing runs that the user didn't ask for. Every feature has to justify its RAM and idle CPU.
- Defaults suit anyone. Personal things (sites, pins, to-dos) are set up by the user in Settings, never shipped in the package.
- Prefer one general tool over many specific ones (web apps instead of hard-coded site shortcuts; the launcher as a command bar).

## How it fits together
- `src/grimm-desktop/` is the tree for the `grimm-desktop` .deb. Its paths mirror where the files install on the system.
  - `usr/lib/grimm/grimm-shell.py` is the shell host, written in Python with GTK3 and WebKitGTK 4.1. It runs these WebKit views, all sharing one web process:
    - the desktop window: a full-screen wallpaper with three floating islands on top (apps + launcher button, clock, status) and the widget
    - the overlay window (launcher and dashboard)
    - the built-in app windows
  - The host also bridges the views to the system:
    - X11 window list via python-xlib, event driven
    - .desktop app scanning
    - stats from /proc, plus battery health from /sys
    - Wi-Fi via nmcli
    - Bluetooth via bluetoothctl
    - volume via wpctl, brightness via brightnessctl, both with a dunst popup on key presses
    - power via systemctl and dm-tool; power modes via powerprofilesctl
    - night light via one-shot `redshift -O` (no daemon), checked by the 60 s timer
    - updates via `apt list --upgradable` every 6 h; installs run `grimm-update` in a terminal
    - notification history via `dunstctl history`; Do Not Disturb via `dunstctl set-pause-level 50` (critical notifications override at 60)
    - web apps: `.desktop` files named `grimm-web-*` in `~/.local/share/applications`, category `X-Grimm-Web`
    - launcher actions: `clip.copy` (Gtk clipboard), `run` (terminal), `web.search`; the sum parser is `evalMath` in common.js (no eval)
    - End task (`proc.end`) sends SIGTERM to the user's own processes only and refuses anything in `PROTECTED`
    - themes: `SKINS` in grimm-shell.py and the `[data-skin]` blocks in common.css must list the same six; the accent override is `ACCENT_INK` in common.js
    - wallpapers: `usr/share/grimm/walls/*.jpg` (public domain/CC0 only, credited in `walls/CREDITS`). `wall_src()` caches each one at the exact desktop size in `~/.cache/grimm` so repaints never rescale
    - first login opens the `welcome` built-in until `~/.config/grimm/welcome-done` exists; the welcome screen reuses Settings pages through `settings(host)`
    - Move in: `usr/bin/grimm-move` is plain bash (it runs on the old computer too); the shell only finds backups (`move.find`), mounts drives (`move.mount`) and opens `grimm-move import` in a terminal
    - launch counts for the Frequent row live in `~/.config/grimm/usage.json`
    - window borders and notifications follow the theme: `apply_theme_files()` recolours the shipped Eclipse `themerc` and `dunstrc` into `~/.local/share/themes/Grimm` and `~/.config/grimm/dunstrc` (colours in `SKIN_COLORS`, which must match common.css), then runs `openbox --reconfigure` / `dunstctl reload`
    - apps follow the theme: `apply_app_theme()` fills `usr/share/grimm/gtk/{gtk-3.0.css,gtk-4.0.css,terminalrc}` (`@@token@@` placeholders) into `~/.config/gtk-3.0/gtk.css`, `gtk-4.0/gtk.css`, `xfce4/terminal/terminalrc`, and writes `gtk-3.0/settings.ini` (dark or light Adwaita, Papirus icons). It only replaces files whose first line says "Grimm OS:", so a user's own files are kept
    - dashboard = header + quick-settings tiles (Wi-Fi, Bluetooth, Night light, Do Not Disturb, Power mode, Performance) + sliders; launcher shows a grid when not searching
    - a `grimmctl` unix socket
  - `usr/share/grimm/shell/` holds the UI pages:
    - `desktop.html`, `overlay.html` and `app.html` (`?app=notes|calc|monitor|settings`)
    - shared `common.css` and `common.js`
    - The JS calls the host with `G.call(cmd, args)` and receives pushes through `G.on(event, fn)`.
  - Session flow: `grimm-session` → Openbox (`usr/share/grimm/openbox/rc.xml`) → `grimm-start` → `grimm-shell-loop`. The loop restarts the shell after a crash; exit code 75 means reload.
  - Openbox `<margins>` keep app windows below the islands (top 54 px = 8 + 38 + 8, nothing on the sides). Change them together with `BAR_H` in grimm-shell.py and the CSS in desktop.html.
  - Design identity: floating islands, not a top bar plus side dock, so Grimm does not look like Ubuntu. Overlay windows stay square because rounded windows would need a compositor.
- `live/` is the live-build config for the ISO: the package list, a chroot hook, and auto scripts.
- `build.sh` runs `make-deb.sh` and then live-build inside a `debian:trixie` Docker container. `container-build.sh` ends with a self-check (live user setup, installer tools, GRUB pool, grimm-desktop) and fails the build if anything is missing.
- Recommends are off in the ISO, so anything a component only *recommends* must be listed explicitly. That is how `user-setup` (live login) and the GRUB pool (`grimm.list.binary`) were missed in the first ISO.

- A visible maximized or fullscreen window sends `covered`, and the desktop widget stops polling until it goes away.
- System tuning lives in the .deb: `/usr/lib/sysctl.d/90-grimm.conf`, `/usr/lib/udev/rules.d/60-grimm-iosched.rules` (BFQ on HDDs), the Firefox policies in `/etc/firefox-esr/policies/`, and the touchpad config in `/etc/X11/xorg.conf.d/`.

## Rules
- No blur, backdrop filters or always-running animation loops. Keep idle polling minimal and event driven where possible.
- Performance Mode (`perfNow`) must keep working: no transitions or animations, a JPEG instead of the SVG art, and 15 s stat polling. Static shadows and glows stay on: measured at no idle-CPU difference, and it is on by default on 4 GB machines, so it must not strip the look.
- Visual language: floating islands, accent gradient (`--grad`), corona glow (`--glow`) on active things, layered panels (`--hi`, `--lift`), ring gauges. No blur, no backdrop-filter, no animation loops.
- Every new setting goes through `SETTING_KEYS` in grimm-shell.py and is broadcast as the `settings` event.
- The WebKit renderer is CPU-only by default (`GRIMM_GPU=1` opts in to GPU). Measured shell memory was about 230 MB PSS. Re-measure after big changes.
- Run scripts with `bash script.sh`, because executable bits can get lost when files are copied.

## Status (0.6)
- 0.5 booted on the real Inspiron: live session, Wi-Fi and the desktop work. Found on hardware and fixed in 0.6: no SVG icon loader (librsvg2-common, a Recommends) so Papirus icons were blank or blurry; nmcli run with LC_ALL=C garbled emoji SSIDs (now C.UTF-8); dock open/closed too subtle; installer launcher (pkexec, no install-debian) failed silently, now `grimm-installer` uses sudo in the live session and reports errors. Felt not smooth in the live session (running from USB); judge speed after installing.
- Tested in an Xvfb plus Openbox session: shell, dock, launcher, dashboard, built-in apps, themes, boot splash, and the .deb install/remove scripts.
- 0.4 (welcome, themes, wallpapers, Move in) was checked in Xvfb. Shell is about 244 MB PSS, idle about 0.7% CPU with a photo wallpaper.
- 0.3 additions (launcher actions, web apps, Do Not Disturb, End task) were checked in Xvfb. Quarter snapping and Do Not Disturb with a real dunst are untested.
- 0.2 additions were checked in Xvfb against real bluetoothctl, powerprofilesctl and apt. Night light, xss-lock, maim, tap-to-click, BFQ and the Firefox policies still need a real session.
- Not tested yet:
  - the ISO build
  - Calamares branding
  - LightDM look
  - real NetworkManager and PipeWire
  - real hardware
- Sanskar's laptop is a Dell Inspiron 15 3567 (Core i3, 2016). It currently runs Ubuntu 26.04 on a 119 GB SSD (`sdb`). The 1 TB NTFS hard drive (`sda`) is failing: it gives I/O errors and link resets on read, so never use it for backups. Install Grimm OS on the SSD only. Sanskar has one USB stick (57 GB), so the move-in plan uses Ventoy: the ISO, the grimm-move backup and their files all share that stick.
