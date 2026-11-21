# Harbor: a second desktop layout for Grimm OS

A Mac-like arrangement offered beside the Grimm layout (which stays exactly as it is), chosen in Settings.
Plain JavaScript and CSS like the rest of the shell; no React. Grimm's rules still hold: nothing animates
while idle, no live blur (WebKit draws on the CPU), every motion answers something the user did.

Not Apple's: no Apple logo, fonts (San Francisco is licensed for Apple devices only), wallpapers, icons or
the name "macOS". The arrangement and the feel are fair to borrow; the assets and the name are not.

## Layout
- A slim menu bar along the top (about 28 px): the Grimm mark (opens the launcher), the active app's name,
  then on the right status icons, the clock and the Control Centre button.
- A dock centred along the bottom, floating, with magnification.
- Openbox margins: top for the menu bar, bottom for the dock (the Grimm layout reserves only the top 54 px).
  The shell will write the margins for the chosen layout and reconfigure Openbox.

## Components (picked from React Bits, rebuilt in our own code; React Bits' licence has a Commons
## Clause, so nothing is copied)
- **Dock**: magnification by mouse distance (a cosine bell), slots widen so neighbours make room, a launch
  bounce. Prototype already on this branch (written for the top dock; Harbor flips it to grow upwards).
- **Elastic Slider**: Control Centre volume and brightness stretch like rubber past their ends and spring back.
- **Animated List**: the notification centre and the search results spring in row by row; a highlight
  glides between rows with the arrow keys.
- **Magic Bento** (added 2026-11-21, when Sanskar found Grimm's dashboard too big for Harbor): the Control
  Centre is a bento of cards (Wi-Fi/Bluetooth/Night light, Do Not Disturb, Performance, power mode, Display,
  Sound, now playing, power row). Kept: the edge light that follows the pointer, the press ripple. Dropped:
  its floating particles (an always-running loop) and the tilt.
- **Folder**: a Downloads stack at the dock's right end; clicking it fans out the newest files.
- **Glass Surface (look only)**: menu bar, dock and panels as liquid glass, made from Grimm's pre-blurred
  wallpaper plus a bright rim and inner highlight. No backdrop-filter, no SVG displacement.

## Order of work
1. A `layout` setting (grimm | harbor) through SETTING_KEYS; desktop-harbor.html chosen by the shell;
   Openbox margins per layout.
2. Menu bar and bottom dock (with the magnification moved over from the prototype).
3. Control Centre with elastic sliders; notification centre with the animated list. Done in 0.9.7~harbor2:
   `#hcc` in overlay.html, built by overlay-harbor.js; the clock opens the calendar, notifications (rising in
   turn) and to-do. Windows open, close and minimise toward the bottom dock (picom-harbor.conf).
4. The Downloads stack.
5. Settings switch, welcome-screen choice, Xvfb screenshots, then the website.

## Ideas from trying a web macOS (2026-11-21)
- Menu-bar menus instead of big panels: the clock opens a small menu (date, recent notifications, calendar);
  Wi-Fi opens the network list, sound a slider, battery its status. Control Centre stays for everything at once.
- The Grimm mark opens a system menu: About this computer, Settings, Lock, Sleep, Restart, Shut down.
- Files on the desktop: ~/Desktop shown as icons on the wallpaper (top right, newest first), opened with a
  double click, dragged to the dock's Downloads stack. Read with a file monitor, never polled.
- Not possible here: an app's own File/Edit menus in the bar (X11 apps keep their menus in their windows).

## Atlas, the third layout (2026-11-22)
Sanskar found Harbor still felt like Grimm (same colours, launcher, buttons). Rather than change Harbor, its
graphite version became a third layout, **Atlas**, and Harbor keeps Grimm's look with the bar and dock:
- graphite palette (neutral greys, one blue accent) for everything, whatever the wallpaper; flat: no gradient,
  no glow, rounded rectangles instead of capsules
- red, yellow and green window buttons on the left, title in the middle
- Spotlight instead of the launcher: one search field, results as an Animated List (ported from React Bits,
  licence in /usr/share/doc/grimm-desktop/REACT-BITS-LICENSE)
- an app grid (Launchpad) from the dock's All apps tile
- the same bento Control Centre as Harbor
