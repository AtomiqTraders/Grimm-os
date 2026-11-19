# Grimm OS: notes for Claude

A Linux OS that makes older laptops look and feel premium. It uses the Linux kernel and Debian 13 ("trixie") packages, so apt works, with a fully custom Grimm desktop and branding on top. The reference machine is a 4 GB, 2-core/4-thread Intel laptop with HD 520 graphics: it handles motion, a compositor and effects. **Look and feel come first; performance is a budget to spend well, not a reason to be plain.** (Sanskar, after testing 0.5: the UI was too basic, and "low spec" was being taken too seriously.)

Product principles (Claude directs this project; Sanskar handed it over in 0.3):
- Nothing runs in the background that the user didn't ask for. Idle CPU stays near zero; motion and effects happen when the user does something.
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
    - colours ("Corona"): one source colour becomes the whole palette. `grimm_palette.py` builds it in OKLCH (Material-style tones) from the wallpaper (`WALL_SOURCES` for the bundled photos, `source_from_file()` for your own picture) or a preset (`PRESETS`). Settings: `mode` dark/light/auto (auto = light 07:00–18:00), `color` wallpaper or a preset, `wall`. The shell sends the palette as `pal` in the `settings` event and `applyLook()` in common.js turns it into CSS variables; common.css only holds the Eclipse dark defaults. Old `skin`/`accent`/`auto` settings are migrated in `load_settings()`
    - wallpapers: `usr/share/grimm/walls/*.jpg` (public domain/CC0 only, credited in `walls/CREDITS`). `wall_src()` caches each one at the exact desktop size in `~/.cache/grimm` so repaints never rescale
    - first login opens the `welcome` built-in until `~/.config/grimm/welcome-done` exists; the welcome screen reuses Settings pages through `settings(host)`
    - Move in: `usr/bin/grimm-move` is plain bash (it runs on the old computer too); the shell only finds backups (`move.find`), mounts drives (`move.mount`) and opens `grimm-move import` in a terminal
    - launch counts for the Frequent row live in `~/.config/grimm/usage.json`
    - window borders and notifications follow the theme: `apply_theme_files()` recolours the shipped Eclipse `themerc` and `dunstrc` into `~/.local/share/themes/Grimm` and `~/.config/grimm/dunstrc` (each Eclipse hex maps to a palette token), then runs `openbox --reconfigure` / `dunstctl reload`
    - apps follow the theme: `apply_app_theme()` fills `usr/share/grimm/gtk/{gtk-3.0.css,gtk-4.0.css,terminalrc}` (`@@token@@` placeholders, palette tokens) into `~/.config/gtk-3.0/gtk.css`, `gtk-4.0/gtk.css`, `xfce4/terminal/terminalrc`, and writes `gtk-3.0/settings.ini` (dark or light Adwaita, Papirus icons). It only replaces files whose first line says "Grimm OS:", so a user's own files are kept
    - dashboard = header + quick-settings tiles (Wi-Fi, Bluetooth, Night light, Do Not Disturb, Power mode, Performance) + sliders; launcher shows a grid when not searching
    - window effects: the shell starts picom (`usr/share/grimm/picom.conf`) when `effects` is on. picom 12 `rules` hold every per-window setting (the legacy *-exclude options are ignored once `rules` exists). Animations: apps open from 94% on a spring and close to 96%; minimised windows shrink into the dock island and come back out of it; the launcher and dashboard grow out of their island (anchor `var-a` = left or right edge from the window's x); notifications slide in from the right. No geometry animation: Debian 13's picom 12.5 has no `size`-only trigger (it rejects the whole `animations` list over one, which silently turned off every app animation in the first 0.7 ISO), and `geometry` also fires on every step of a window drag. Test picom.conf against the picom in the build (`live/chroot`), not the host's. The desktop rule has `unredir = false`: if the full-screen desktop let picom stop compositing at idle, the next window to open skipped its animation and flashed white while compositing came back. Script variables must be named `var-*`. Backend is xrender: with glx, WebKit windows that are hidden and shown again kept stale pictures in Xvfb testing (software GL). Try glx on the real laptop before switching. picom idles at 0% (frames are verified with the bench's frame grabber)
    - frosted glass: `wall_src()` also writes a pre-blurred copy of the wallpaper (`wallBlur`); islands, widget, launcher and dashboard tint it (`body.glass`), the overlay offsets it by its own position (`geom` event). No backdrop-filter
    - the overlay builds its page before it maps (`emit('overlay','panel', …)`, then `show()`), so it grows in with its content already drawn; the search box takes focus when the window does. Its tiles are kept between draws so icons never reload
    - app icons are rendered once to PNG (`icon_uri()`, `~/.cache/grimm/icons`): theme icons are SVG, and WebKit re-drew every one each time a panel opened, which left the launcher empty for its first ~250 ms
    - the shell's own windows paint the palette colour until their page draws (`window_css()`, `bg_rgba(win_id)`), not the colour of whatever GTK theme file existed at startup
    - components ported from shadcn/ui (React registry, read via the shadcn CLI/MCP, re-implemented in plain JS/CSS in common.js/common.css): Slider (all range inputs; `--p` fill kept in sync by a value-setter hook), Switch focus ring, Tooltip (replaces `title` tooltips except on the desktop, `data-tips="native"`), `toast()` (Sonner), `confirmDialog()` (Alert Dialog), Calendar cells, and the launcher's Command palette (groups, `data-selected` row moved with ↑↓ while typing)
    - a `grimmctl` unix socket
  - `usr/share/grimm/shell/` holds the UI pages:
    - `desktop.html`, `overlay.html` and `app.html` (`?app=notes|calc|monitor|settings`)
    - shared `common.css` and `common.js`
    - The JS calls the host with `G.call(cmd, args)` and receives pushes through `G.on(event, fn)`.
  - Session flow: `grimm-session` → Openbox (`usr/share/grimm/openbox/rc.xml`) → `grimm-start` → `grimm-shell-loop`. The loop restarts the shell after a crash; exit code 75 means reload.
  - Openbox `<margins>` keep app windows below the islands (top 54 px = 8 + 38 + 8, nothing on the sides). Change them together with `BAR_H` in grimm-shell.py and the CSS in desktop.html.
  - Design identity: floating islands, not a top bar plus side dock, so Grimm does not look like Ubuntu. Islands are frosted-glass pills; the dock shows every icon in full colour, open apps in a faint capsule with a glowing dot per window, the app in front in the accent capsule with a bar. Shapes use the radius scale in common.css (`--r-s` 8, `--r-m` 12, `--r-l` 16, `--r-xl` 22, `--r-pill`). Rounded windows and shadows come from picom.
- `live/` is the live-build config for the ISO: the package list, a chroot hook, and auto scripts.
- `build.sh` runs `make-deb.sh` and then live-build inside a `debian:trixie` Docker container. `container-build.sh` ends with a self-check (live user setup, installer tools, GRUB pool, grimm-desktop, no system file owned by the host user, setuid on su/passwd/mount/sudo, the cracklib dictionary, pam_gnome_keyring, the patched Calamares files) and fails the build if anything is missing. Its EXIT trap hands back only the results, never `chroot`, `binary`, `cache` or `.build`: the first 0.7 ISO was built from a bootstrap cache an earlier `chown -R /live` had given to uid 1000, so the installed base system belonged to the user and every setuid bit was gone (the installed laptop was repaired by reinstalling the 136 affected packages). The build also deletes any cache folder with non-root files before starting.
- Every ISO is kept as a GitHub Release (`vX.Y.Z`, with its .sha256 and the matching .deb): `bash tools/publish-iso.sh dist/grimm-os-X.Y.Z-amd64.hybrid.iso`. Never commit an ISO to git.
- The boot menus are named by `live/config/hooks/live/9000-grimm-boot-menu.hook.binary` (live-build writes its own "Live system" labels into GRUB, so patching the templates is not enough).
- Installer (Calamares, Debian's settings plus Grimm's): the chroot hook drops the welcome page's `storage` check (it probes every disk and a failing one left it on "Waiting for 1 module..." for minutes); `etc/calamares/modules/locale.conf` turns GeoIP off and preselects Asia/Kolkata. The boot menu has "Try Grimm OS (ignore the disk on SATA port 1)" (`libata.force=1:disable`) for Sanskar's laptop, whose dead WD10JPVX sits on ata1 (the SSD is on ata2); `grub.d/grimm.cfg` copies `libata.force` from the boot that installed Grimm, so the port stays off. Never make it the default: on other laptops port 1 is the main drive. The hook also sets `allowWeakPasswords: true` / `allowWeakPasswordsDefault: false` in Debian's users.conf (cracklib-runtime supplies the dictionary; without it the password page said "error loading dictionary"), and adds `preservefiles` before `umount` so the install log is kept at `/var/log/calamares.log` (config in grimm-desktop).
- Keyring: Chromium and Electron (Claude, Brave) choose their password store from `XDG_CURRENT_DESKTOP`, and fall back to plain files for an unknown desktop, so the session is `Grimm:GNOME` (grimm-session and the xsession's `DesktopNames`); `usr/share/xdg-desktop-portal/grimm-portals.conf` picks the GTK portals and gnome-keyring for secrets. libpam-gnome-keyring lets LightDM's PAM file (which already lists it) unlock the login keyring with the login password.
- Terminal (0.7.2): xfce4-terminal 1.1 reads `terminalrc` only on first start and then keeps settings in xfconf, so `apply_terminal` in grimm-shell.py copies the themed `usr/share/grimm/gtk/terminalrc` into the `xfce4-terminal` channel with `xfconf-query` (colours on every theme change; the other keys once per `TERMINAL_DEFAULTS`, bump it when they change). Open terminals update at once. Padding comes from `vte-terminal` in the GTK CSS. `usr/share/grimm/bash/grimm.bash` is the prompt (folder, git branch, ● for changes, time for commands over 5 s, red ❯ after a failure), shared history, case-insensitive completion, fzf on Ctrl+R, and a notification when a command over 10 s ends while another window is active; the chroot hook adds its source line to /etc/skel/.bashrc. Folder and branch names reach PS1 only as variable values (never pasted into PS1, which bash would expand, running `$(...)` in a branch name). Super+` is the drop-down terminal.
- dunst is 1.12 in Debian 13: use `height = (0, N)` and `offset = (x, y)`, and name the icon theme (`icon_theme`, `enable_recursive_icon_lookup`).
- Recommends are off in the ISO, so anything a component only *recommends* must be listed explicitly. That is how `user-setup` (live login) and the GRUB pool (`grimm.list.binary`) were missed in the first ISO.

- A visible maximized or fullscreen window sends `covered`, and the desktop widget stops polling until it goes away.
- System tuning lives in the .deb: `/usr/lib/sysctl.d/90-grimm.conf`, `/usr/lib/udev/rules.d/60-grimm-iosched.rules` (BFQ on HDDs), the Firefox policies in `/etc/firefox-esr/policies/`, and the touchpad config in `/etc/X11/xorg.conf.d/`.

## Rules
- No always-running animation loops and no CSS backdrop-filter in WebKit (CPU-rendered). One-shot motion (opening, hovering, switching) is welcome. Keep idle polling minimal and event driven.
- Performance Mode (`perfNow`) must keep working: no transitions or animations, a JPEG instead of the SVG art, and 15 s stat polling. Static shadows and glows stay on (no measured idle cost). It turns itself on only at <= 2.5 GB RAM or <= 2 threads: on the 4 GB Inspiron it made the UI feel static and "basic", so it is off there.
- Motion: one-shot only, never loops. Tokens in common.css: `--spring` (damping 0.72, ~4% overshoot: switches, toggles, presses) and `--spring-soft` (damping 0.9: pages, panels, sliding indicators), written as `linear()` with cubic-bezier fallbacks; `--t-fast/--t/--t-spring/--t-soft` durations. Classes: `.g-up`, `.g-pop`, `.g-zoom`, `.g-stagger` (children rise in turn), `replay(el, cls)` restarts one. Nothing animates on its own: the widget's gauges sweep only when it appears (animating every 5 s update cost ~6% of a core). Measured idle: shell 0.5%, web 0.9%, picom 0%.
- WebKitGTK reports `prefers-reduced-motion` whenever GTK's `gtk-enable-animations` is off. The shell sets it on for its own process (Grimm's Calm setting controls the shell's motion instead), and writes `gtk-enable-animations` into the apps' settings.ini from Calm. Before 0.7 this switched every transition in the shell off. The no-motion rules must list `::before`/`::after` too (switch thumbs and tile fills are pseudo-elements).
- Window effects: picom (`usr/share/grimm/picom.conf`) is started/stopped by the shell (`effects` setting, default on) with the xrender backend (see the picom note above for why not glx yet). Rounded corners, shadows and window motion for all windows; the desktop window is excluded. Untested on hardware: if it flickers, the Settings switch turns it off.
- Visual language: floating islands with frosted glass (a pre-blurred copy of the wallpaper, so it costs nothing at runtime), accent gradient (`--grad`), corona glow (`--glow`) on active things, layered panels (`--hi`, `--lift`), ring gauges, short motion. Window effects (rounded corners, shadows, fades) come from the picom compositor, on by default with a switch in Settings.
- Every new setting goes through `SETTING_KEYS` in grimm-shell.py and is broadcast as the `settings` event.
- The WebKit renderer is CPU-only by default (`GRIMM_GPU=1` opts in to GPU). Measured shell memory was about 230 MB PSS. Re-measure after big changes.
- Run scripts with `bash script.sh`, because executable bits can get lost when files are copied.

## Security rules (0.7 pass)
- Every page in the shell's views can message the shell, and the shell can run programs (`run`, `apps.launch`, terminals). So:
  - the views may only show the three pages in `SHELL_PAGES` (`on_policy`); web and mail links open in the browser, everything else is refused
  - each page has a Content-Security-Policy: scripts only from files (`desktop.js`, `overlay.js`, `app.js`, `common.js`; no inline `<script>` or `on…=` attributes), images and fonts only from `file:`/`data:`, nothing from the network. Keep page code in the .js files
  - WebKit settings: no file access from file URLs, no media, WebRTC, storage or automatic windows
  - never build HTML from strings: `h()` with `text`, `textContent` or text nodes for anything that came from outside (app names, Wi-Fi names, notifications, backups). The icon sprite is the only `insertAdjacentHTML`, from constants
  - the message bridge drops malformed messages; Settings section names are `[a-z]{1,20}` (`open_builtin`)
- `grimmctl` socket: `$XDG_RUNTIME_DIR` (0700), or a private `/tmp/grimm-UID` that must be ours, 0700 and not a link; the socket is created 0600 under a tight umask.
- polkit (`50-grimm-network.rules`): only the NetworkManager actions Wi-Fi needs, for the active local session in sudo/netdev. Hostname, DNS, hotspots and the rest keep their password check.
- `grimm-move import` restores Wi-Fi as the user into a temp folder first; only plain `type=wifi` keyfiles without VPN/proxy sections go into `/etc/NetworkManager/system-connections` (root, 0600). Backup folder names reach shell commands only as quoted arguments.

## Status (0.7.5)
- Not built into an ISO yet (waiting for Wi-Fi): the next build is 0.7.5 and must pass container-build.sh's checks, then go to the Ventoy stick and a GitHub Release (tools/publish-iso.sh; also upload the old 0.7 ISO from the stick, marked do-not-install). 0.7.5 is installed on the laptop as a package.
- 0.7 was installed on the real Inspiron (SSD) and the restore worked. 0.7.1 fixes what that install found: system files owned by the user (build cache bug), "error loading dictionary" on the password page, no keyring (Claude warned "No system keyring is available"), RTKit missing for PipeWire, no installer log kept.
- 0.7 "Corona": the wallpaper-colour palette, spring motion (shell + picom), pill islands, launcher, control-centre dashboard, Settings and apps, round title-bar buttons, card notifications, GTK app theme, greeter, and the security pass above. Built and checked in Xvfb; the first 0.7 ISO build was verified against the programs it ships (picom 12.5, dunst 1.12, WebKitGTK 2.54), which found the picom trigger and dunst syntax problems now fixed. Needs a session on the real laptop: motion smoothness with picom xrender, the greeter, dunst, and Wi-Fi restore.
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
- Sanskar's laptop is a Dell Inspiron 15 3567 (Core i3, 2016). It currently runs Ubuntu 26.04 on a 119 GB SSD (model XPD0240221TNSR128G). The 1 TB NTFS hard drive (WDC WD10JPVX) is failing: it gives I/O errors and link resets on read, so never use it for backups. Install Grimm OS on the SSD only. Device letters (sda/sdb/sdc) change between boots: always identify drives by model, size or label, never by letter. Sanskar has one USB stick (57 GB), so the move-in plan uses Ventoy: the ISO, the grimm-move backup and their files all share that stick.
