# Grimm OS 0.8

**Grimm OS makes an old laptop feel fast and calm.** Nothing runs that you didn't ask for, every feature has to justify its memory, and the whole desktop idles at well under 1% CPU.

The Linux kernel and Debian 13 packages are underneath (so `apt` works), and everything you see is Grimm. That covers the boot splash, login screen, desktop, dock, launcher, dashboard, Settings, window theme, installer and the OS name.

Built for 4 GB RAM, dual-core, integrated graphics.

## What you get

- **Boot splash**: Grimm logo with pulsing dots, plus a password prompt for encrypted disks.
- **Login screen**: LightDM with the Grimm wallpaper and avatar.
- **Welcome screen** on first login: theme, Wi-Fi, moving in from your old computer, web apps, and the keys worth knowing.
- **Desktop**: three floating islands over the wallpaper: your apps with the Grimm button on the left, the clock in the middle (opens quick settings), and Wi-Fi, sound, battery and power on the right. There's no side dock, so apps get the full width of the screen. A widget shows a greeting, clock, CPU, RAM and disk.
- **Themes**: Eclipse, Aurora, Ember, Neon (dark) and Lake, Mist (light). Each has its own photo wallpaper. Any of 7 accent colours goes on top, and the wallpaper can be any of the photos, the original Grimm art, or your own picture. Auto theme switches to Lake by day.
- **Wallpapers**: NASA photos (a 2017 total solar eclipse, an aurora, city lights from Mumbai to Goa, New York at night) and two CC0 mountain lakes. All are public domain or CC0; see `usr/share/grimm/walls/CREDITS`. Each is cached at the exact screen size, so a photo costs no more CPU than the plain art.
- **Move in** (`grimm-move`): carries your files, projects, SSH/GPG keys, browser profiles, Wi-Fi networks and app list from any Linux computer. See "Moving in from your old computer" below.
- **Launcher** (Super+Space) shows your most-used apps first, and is also a command bar:
  - type an app name to open it; pin apps to the dock from here
  - type a setting (`wifi`, `bluetooth`, `night`) to jump straight to it
  - type a sum like `2400*1.5%` and press Enter to copy the answer
  - type `> command` to run it in a terminal, or `? words` to search the web
  - `lock`, `sleep` and `dnd` work too
- **Web apps**: turn any site into a launcher app in Settings → Get apps, with one-click suggestions such as WhatsApp, Discord, Spotify and YouTube. They open as browser tabs, so they cost no extra memory.
- **Do Not Disturb** (Super+N, or the dashboard): holds notifications back. Battery warnings still get through.
- **Dashboard** (click the clock): calendar, Wi-Fi, volume, brightness, power mode (Saver / Balanced / Fast), night light, Performance Mode, auto theme, recent notifications, to-do list, and Lock / Sleep / Log out / Restart / Shut down.
- **Built-in apps**: Notes, Calculator, System Monitor (real CPU/RAM/swap/disk, top programs with End task, battery health), and Grimm Settings (themes, display, power, Wi-Fi, Bluetooth, sound, dock order, Get apps, Updates, About).
- **Laptop basics**: tap-to-click, lock on lid close and after 10 minutes idle, battery warnings at 15% and 5% (sleeps at 3%), popups for volume and brightness keys, screenshots.
- **Updates**: security updates install by themselves daily; everything else is offered in Settings → Updates.
- **Performance Mode**: turns itself on only with 2 GB RAM or 2 CPU threads. It removes transitions and shadows, uses a pre-rendered wallpaper and refreshes stats less often.
- **Low-RAM helpers**: zram (compressed swap in RAM) and earlyoom (closes a runaway app before the system freezes), with memory settings tuned for zram.
- **Old-hardware tuning**: the BFQ scheduler on spinning hard drives, video decoding on the graphics chip (Firefox and mpv), Firefox capped at 4 content processes with tab unloading and uBlock Origin, and thermald for Intel CPUs.
- **Rune**, Grimm's own terminal: pill tabs that show the folder and git branch, a dot while a command runs and ✓ or ✕ when one finishes in another tab, split panes, search, and a drop-down (Super+\`) that slides out under the islands. Its prompt shows the git branch, how long slow commands took and a red ❯ after a failure; Ctrl+R searches your history.
- **Saved commands** in any terminal: `,save "git pull" pull` keeps a command (optionally for a number of uses, after which it deletes itself), `,run pull` runs it, `,list` and `,delete` manage them.
- **Closing an app quits it**: apps that would hide in a tray when you click ✕ (and keep using memory) are ended, with everything they started. Switch it off in Settings → Power.
- **Apps included**: Firefox ESR, PCManFM (files), Rune (terminal), Mousepad, mpv.
- **Get apps**: Discord, VS Code and Spotify install from Settings → Get apps, using their official sources. On 4 GB of RAM a web app is the lighter choice.

## Moving in from your old computer

On the old computer (any Linux: Ubuntu, Mint, Debian and so on), with a USB drive or second disk plugged in:

```bash
bash grimm-move plan
bash grimm-move export /media/YOU/YOUR-DRIVE
```

`plan` only shows what would be saved and how big it is. `export` writes a `grimm-move-HOST-DATE` folder containing:
- your files and projects
- SSH/GPG keys, git and shell settings, fonts
- Firefox, Brave and Chrome profiles, plus VS Code settings
- your Wi-Fi networks (it asks for your password)
- a list of your apps

Caches and `node_modules` are left out. Add `--everything` to save the whole home folder.

Then on Grimm OS, plug the drive in and open the Welcome screen or Settings → Move in. **Bring it over** restores the files (anything already there is kept as `name.~1~`), then offers the Wi-Fi networks and reinstalls the apps that Debian has.

**Brave and Chrome passwords** are locked to the old computer's keyring, so they don't move. Turn on Brave Sync, or export them first (`brave://password-manager/settings` → Export passwords). Firefox passwords move fine.

## 1. Build the ISO (on your Ubuntu PC)

You need Docker, about 15 GB of free disk space, and an internet connection.

> **Mobile data warning:** the first build downloads about **2 GB** from Debian. Builds after that reuse the cache and download much less.

```bash
sudo apt install docker.io
cd ~/projects/grimm-os
bash build.sh
```

It takes 20–60 minutes. The result is `dist/grimm-os-0.6-amd64.hybrid.iso`.

The build checks every package name against Debian 13 first. If a name is wrong, it stops in the first minute and tells you which one.

## 2. Try it in a virtual machine first

Give the VM the same specs as the old laptop, so you see the real experience:

```bash
sudo apt install qemu-system-x86 ovmf
qemu-system-x86_64 -enable-kvm -m 4096 -smp 2 -vga std -cdrom dist/grimm-os-0.6-amd64.hybrid.iso
```

VirtualBox or GNOME Boxes also work: 4 GB RAM, 2 CPUs, boot from the ISO.

The live session logs in automatically as `grimm`. The password is `live`, which you'll need for installing apps or running the installer. The dock starts with **Install Grimm OS**.

## 3. Put it on a USB stick and install

- **Easiest:** copy the ISO onto a [Ventoy](https://www.ventoy.net) USB.
- **Or:** `sudo dd if=dist/grimm-os-0.6-amd64.hybrid.iso of=/dev/sdX bs=4M status=progress oflag=sync`. Check `sdX` with `lsblk` first, because this erases that drive.

Boot from the USB, try it live, then click **Install Grimm OS**.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| Super+Space or Alt+F1 | Launcher |
| Super+D | Dashboard |
| Super+I | Grimm Settings |
| Ctrl+Shift+Esc | System Monitor |
| Super+E | Files |
| Super+Enter or Ctrl+Alt+T | Rune (terminal) |
| Super+\` | Drop-down terminal |
| Super+L | Lock |
| Super+Left / Right | Snap window to half the screen |
| Super+Up / Down | Maximize / restore |
| Super+H | Minimize |
| Super+1 / 2 / 3 / 4 | Snap window to the top-left / top-right / bottom-left / bottom-right quarter |
| Super+G | Centre the window |
| Super+N | Do Not Disturb on/off |
| Print | Screenshot of the whole screen |
| Shift+Print or Super+Shift+S | Screenshot of an area |
| Alt+Print | Screenshot of the active window |
| Alt+Tab | Switch windows |
| Alt+F4 or Super+Q | Close window |

Volume and brightness keys work too, with a popup. Screenshots go to Pictures/Screenshots and are also copied to the clipboard.

## Changing Grimm OS

Everything Grimm lives in `src/grimm-desktop/`:

| Path | What it is |
|---|---|
| `usr/share/grimm/shell/` | The desktop, launcher, dashboard and built-in apps (HTML/CSS/JS) |
| `usr/lib/grimm/grimm-shell.py` | The system helper: windows, apps, stats, Wi-Fi, sound, power |
| `usr/share/grimm/openbox/rc.xml` | Window manager settings and keyboard shortcuts |
| `usr/share/themes/Grimm/` | Window title bar theme |
| `usr/share/plymouth/themes/grimm/` | Boot splash |
| `usr/share/grimm/os-release` | The OS name and version |
| `etc/calamares/branding/grimm/` | Installer look |
| `DEBIAN/control` | Package version and dependencies |

`live/config/package-lists/grimm.list.chroot` is the list of packages on the ISO.

**Updating an installed Grimm OS without a new ISO:** bump `Version:` in `DEBIAN/control`, run `bash make-deb.sh`, copy `dist/grimm-desktop_*.deb` to the machine, then run `sudo apt install ./grimm-desktop_*.deb` and `grimmctl reload`.

**Your own apt repository:** `repo/make-repo.sh` turns `dist/*.deb` into a signed repository you can host for free on GitHub Pages. After that, Grimm OS machines get your updates with `sudo apt upgrade`. The script header explains the one-time key setup.

**Debug the shell:** run `grimmctl quit`, then `GRIMM_DEBUG=1 /usr/lib/grimm/grimm-shell-loop &` to enable right-click → Inspect. The log is in `~/.cache/grimm/shell.log`.

## What was tested, and what wasn't

**Tested in a virtual X screen (WebKitGTK 2.52, Openbox):**
- Desktop, dock, launcher search, dashboard, Settings and System Monitor all render and respond.
- Dock clicks launch, minimize and restore real app windows.
- Keyboard commands (`grimmctl`) work.
- All three themes and Performance Mode work.
- The boot splash renders, including the password prompt.
- The `.deb` installs and removes cleanly, putting back the original OS name.
- The Wi-Fi output parser passes its unit test.

**Measured:**
- Shell memory: about **230 MB** (PSS) for the desktop plus launcher.
- Idle CPU: about **0.6%** of one core.

**Not tested (no Debian access, no real hardware from here):**
- The ISO build itself.
- The installer (Calamares) branding.
- Boot menu renaming. This is best effort and may still say "Live system".
- Wi-Fi and volume controls against a real NetworkManager and PipeWire.
- The login screen look.
- The live session autologin.

The first build or first boot may need a fix or two. Send me the error or a photo of the screen.

**New in 0.2, checked in a virtual X screen against this PC's real Bluetooth, power-profiles-daemon and apt:** Display, Power, Bluetooth and Updates pages, the dashboard additions, battery health, brightness keys, and the notification list.
**Not tested yet:** pairing a new Bluetooth device, the night light (redshift), xss-lock locking, screenshots (maim), tap-to-click, BFQ, and the Firefox policies, because they need a real Grimm OS session.

**New in 0.3, checked in a virtual X screen:** the command-bar launcher (sums, settings, commands, web search, copy to clipboard), adding and removing web apps, Do Not Disturb and its bar icon, End task (including its refusal to end session programs), and the new defaults. **Not tested yet:** the Super+1 to 4 snapping and Do Not Disturb against a real dunst.

**New in 0.4, checked in a virtual X screen:**
- the welcome screen, step by step
- all six themes, accent colours and wallpapers, switching live
- the Frequent row in the launcher
- Move in finding a backup
- `grimm-move` export and import round trip: caches and `node_modules` left out, key permissions kept, the snap Firefox profile mapped to `~/.mozilla`, and existing files backed up

**Measured after 0.4:** about 244 MB PSS, and about 0.7% idle CPU with a photo wallpaper (same as the SVG art).

**Not tested yet:** choosing your own picture through the file dialog, and restoring Wi-Fi from a backup (it needs a real NetworkManager).

**Known limits in 0.4:**
- Single monitor (the desktop uses the primary screen).
- X11 only.
- 64-bit PCs only.
- Apps installed in the live session are gone after a restart.

## Licence and name

Copyright (C) 2026 Sanskar Tiwari ("Grimm").

Grimm OS's own code is free software under the **GNU General Public License, version 3 or later**
(`LICENSE`): use it, study it, change it and share it, as long as what you share stays under the
same licence with this notice kept. Details and third-party credits are in `NOTICE`.

**The names "Grimm OS" and "Rune" and the Grimm logo are not covered by the licence.** Forks are
welcome under their own name and logo; see `TRADEMARKS.md`.

Grimm OS is built on Debian 13 and the Linux kernel, and is not affiliated with or endorsed by the
Debian Project. Each Debian package keeps its own licence, and its source is available from Debian.
