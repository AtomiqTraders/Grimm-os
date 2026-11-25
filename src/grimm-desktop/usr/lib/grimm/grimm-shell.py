#!/usr/bin/python3
"""Grimm OS shell host.

Runs the Grimm desktop (top bar, dock, widgets), the launcher/dashboard overlay and the
built-in Grimm apps as WebKitGTK views that share one web process, and gives them access
to the system: app launching, window list, CPU/RAM/disk, Wi-Fi, volume, battery and power.

Idle cost is kept low: no polling loops except a 60 s battery/theme/night-light check
(plus an `apt list` every 6 hours). Window and network changes are event driven
(X11 property events, `nmcli monitor`).
"""
import hashlib
import json
import os
import pwd
import re
import shlex
import signal
import socket
import stat
import struct
import subprocess
import sys
import time
import traceback

if not os.environ.get('GRIMM_GPU'):
    # Keep the GPU stack (Mesa/LLVM, ~30 MB) out of the shell entirely: CPU painting only.
    os.environ.setdefault('WEBKIT_DISABLE_DMABUF_RENDERER', '1')
    os.environ.setdefault('WEBKIT_DISABLE_COMPOSITING_MODE', '1')
    os.environ.setdefault('GDK_GL', 'disable')

import grimm_palette as P  # noqa: E402  (next to this file)
import gi
gi.require_version('Gtk', '3.0')
gi.require_version('Gdk', '3.0')
gi.require_version('GdkX11', '3.0')
gi.require_version('WebKit2', '4.1')
from gi.repository import Gdk, GdkX11, Gio, GLib, Gtk, WebKit2  # noqa: E402
try:  # instant plug and unplug (the battery is otherwise read once a minute)
    gi.require_version('GUdev', '1.0')
    from gi.repository import GUdev  # noqa: E402
except (ValueError, ImportError):
    GUdev = None

try:
    from Xlib import X, display as xdisplay
    from Xlib.protocol import event as xevent
except ImportError:  # the shell still runs, without a window list
    X = None

VERSION = '0.9.7~harbor7'
TERMINAL_DEFAULTS = '4'  # bump when terminalrc's non-colour defaults change, so existing users get them once
SHELL_DIR = os.environ.get('GRIMM_SHELL_DIR', '/usr/share/grimm/shell')
CONF_DIR = os.path.join(os.environ.get('XDG_CONFIG_HOME') or os.path.expanduser('~/.config'), 'grimm')
RUNTIME = os.environ.get('XDG_RUNTIME_DIR') or '/tmp/grimm-%d' % os.getuid()
SOCK = os.path.join(RUNTIME, 'grimm-shell.sock')
LIVE = os.path.isdir('/run/live/medium')
DEBUG = bool(os.environ.get('GRIMM_DEBUG'))
SHELL_PAGES = ('desktop.html', 'desktop-harbor.html', 'overlay.html', 'app.html')  # the only pages the views may show (on_policy)
EXIT_RELOAD = 75
BAR_H, DOCK_W, GAP = 54, 0, 8  # floating islands: 8 + 38 + 8 px at the top, no side dock
# The space each desktop layout keeps free of app windows (top, bottom). The desktop window declares it as a strut
# (_NET_WM_STRUT_PARTIAL), which Openbox applies at once, so switching layouts needs no logout; rc.xml's <margins>
# stay at 0. Grimm: the floating islands. Harbor: a 30 px menu bar and a dock floating 8 px above the bottom edge.
# Atlas: Harbor's bar and dock in graphite, with Spotlight, an app grid and red/yellow/green window buttons.
LAYOUTS = {'grimm': (BAR_H, 0), 'harbor': (30, 84), 'atlas': (30, 84)}
LAYOUT_PAGES = {'grimm': 'desktop.html', 'harbor': 'desktop-harbor.html', 'atlas': 'desktop-harbor.html'}
LAYOUT_PICOM = {'grimm': 'picom.conf', 'harbor': 'picom-harbor.conf', 'atlas': 'picom-harbor.conf'}  # window motion toward each layout's dock
HARBOR_CC_H, HARBOR_MEDIA_H = 516, 66  # Harbor's and Atlas's Control Centre: its bento's height, and the now-playing card's

DEFAULT_PINNED = ['pcmanfm.desktop', 'firefox-esr.desktop', 'grimm-terminal.desktop', 'org.xfce.mousepad.desktop',
                  'grimm:settings']
BUILTINS = {  # name: (title, theme icon, default size)
    'welcome': ('Welcome to Grimm OS', 'preferences-desktop', (760, 560)),
    'notes': ('Notes', 'accessories-text-editor', (620, 460)),
    'calc': ('Calculator', 'accessories-calculator', (320, 500)),
    'monitor': ('System Monitor', 'utilities-system-monitor', (500, 560)),
    'settings': ('Grimm Settings', 'preferences-system', (880, 600)),
}
CAT_MAP = [('web', {'X-Grimm-Web'}), ('dev', {'Development'}),
           ('media', {'AudioVideo', 'Audio', 'Video', 'Graphics'}), ('internet', {'Network'}),
           ('office', {'Office', 'Finance'}), ('games', {'Game'}), ('system', {'System', 'Settings'}),
           ('util', {'Utility', 'Accessories'})]
HIDE_IDS = {'install-debian.desktop', 'calamares.desktop', 'debian-xterm.desktop', 'debian-uxterm.desktop',
            'openbox.desktop', 'lxpolkit.desktop', 'pcmanfm-desktop-pref.desktop'}
WALLPAPERS = ('eclipse', 'nebula', 'starlake', 'beacon', 'fjord', 'lake', 'mist', 'pines', 'dusk')  # bundled photos, usr/share/grimm/walls
RETIRED_WALLS = {'aurora': 'starlake', 'ember': 'nebula', 'neon': 'beacon'}  # dropped in 0.9.7, and what replaces each
LAYOUT_WALLS = {'grimm': 'eclipse', 'harbor': 'beacon', 'atlas': 'pines'}  # each layout's own wallpaper
USER_WALL = re.compile(r'u-[0-9a-f]{10}')  # pictures you added (Settings > Appearance > Yours), named by their content


def user_wall_dir():
    return os.path.join(GLib.get_user_data_dir(), 'grimm', 'wallpapers')
WALLS = WALLPAPERS + ('art', 'custom')
OLD_SKINS = {'dark': 'eclipse', 'cyber': 'beacon', 'light': 'lake'}  # theme names before 0.4
SETTING_KEYS = {'mode': str, 'color': str, 'perf': bool, 'calm': bool, 'quote': str, 'night': str, 'dnd': bool,
                'wall': str, 'widget': str, 'effects': bool, 'quit': bool, 'layout': str}
WIDGET_PARTS = ('hello', 'clock', 'date', 'quote', 'cpu', 'ram', 'disk')  # the desktop widget; '' hides it
SETTING_CHOICES = {'mode': ('dark', 'light', 'auto'), 'color': ('wallpaper',) + tuple(P.PRESETS),
                   'night': ('off', 'on', 'auto'), 'wall': WALLS, 'layout': tuple(LAYOUTS)}
NIGHT_K = 4200  # night light colour temperature
BAT_ALERTS = ((3, 'critical', 'Battery at {}%', 'Grimm OS will sleep in 30 seconds unless you plug in.'),
              (5, 'critical', 'Battery at {}%', 'Plug in now.'),
              (15, 'normal', 'Battery low: {}%', 'Plug in soon.'))
WEB_PREFIX = 'grimm-web-'
# End task never touches the session itself: killing these would log you out or break sound
PROTECTED = {'Xorg', 'openbox', 'lightdm', 'systemd', 'dbus-daemon', 'dbus-broker', 'pipewire', 'pipewire-pulse',
             'wireplumber', 'dunst', 'lxpolkit', 'xss-lock', 'grimm-shell-loo', 'python3', 'WebKitWebProcess',
             'WebKitNetworkProcess', 'sh', 'bash', '(sd-pam)', 'gvfsd', 'at-spi-bus-laun', 'at-spi2-registr'}
MAC_RE = re.compile(r'^[0-9A-F]{2}(:[0-9A-F]{2}){5}$')
ASYNC = object()


def log(*a):
    print('[grimm]', *a, file=sys.stderr, flush=True)


def load_json(name, default):
    try:
        with open(os.path.join(CONF_DIR, name), encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def save_json(name, data):
    os.makedirs(CONF_DIR, exist_ok=True)
    path = os.path.join(CONF_DIR, name)
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def meminfo():
    out = {}
    with open('/proc/meminfo') as f:
        for line in f:
            k, v = line.split(':', 1)
            out[k] = int(v.split()[0])
    return out


def nm_split(line):
    """Split one line of `nmcli -t` output (':' separated, '\\:' escaped)."""
    out, cur, esc = [], '', False
    for ch in line:
        if esc:
            cur += ch
            esc = False
        elif ch == '\\':
            esc = True
        elif ch == ':':
            out.append(cur)
            cur = ''
        else:
            cur += ch
    out.append(cur)
    return out


def have(cmd):
    return GLib.find_program_in_path(cmd) is not None


# ---------------------------------------------------------------- X11 windows
def proc_id(pid):
    """(pid, start time): a process id that cannot be mistaken for a later process given the same number."""
    try:
        with open('/proc/%d/stat' % pid) as f:
            return pid, int(f.read().rsplit(')', 1)[1].split()[19])
    except (OSError, ValueError, IndexError):
        return None


def proc_info(pid):
    """(name, parent pid, uid) of a process, or None."""
    try:
        with open('/proc/%d/status' % pid) as f:
            st = dict(l.split(':', 1) for l in f if ':' in l)
        return st.get('Name', '').strip(), int(st.get('PPid', '0')), int(st.get('Uid', '-1').split()[0])
    except (OSError, ValueError, IndexError):
        return None


SHELLS = {'sh', 'bash', 'dash', 'zsh', 'fish'}


def proc_tree(root):
    """pid and every process started under it, as (pid, start time), the root first."""
    kids = {}
    for name in os.listdir('/proc'):
        if name.isdigit():
            try:
                with open('/proc/%s/stat' % name) as f:
                    rest = f.read().rsplit(')', 1)[1].split()
                kids.setdefault(int(rest[1]), []).append((int(name), int(rest[19])))
            except (OSError, ValueError, IndexError):
                pass
    out, todo = [root], [root[0]]
    while todo:
        for kid in kids.get(todo.pop(), ()):
            out.append(kid)
            todo.append(kid[0])
    return out


class Windows:
    """Tracks normal app windows through EWMH properties. Event driven, no polling."""

    NAMES = ['_NET_CLIENT_LIST', '_NET_CLIENT_LIST_STACKING', '_NET_ACTIVE_WINDOW', '_NET_WM_NAME', 'WM_NAME',
             'UTF8_STRING', '_NET_WM_STATE', '_NET_WM_STATE_HIDDEN', '_NET_WM_STATE_SKIP_TASKBAR',
             '_NET_WM_WINDOW_TYPE', '_NET_WM_WINDOW_TYPE_NORMAL', '_NET_CLOSE_WINDOW', 'WM_CHANGE_STATE',
             '_NET_WM_STATE_MAXIMIZED_VERT', '_NET_WM_STATE_MAXIMIZED_HORZ', '_NET_WM_STATE_FULLSCREEN', '_NET_WM_PID']

    def __init__(self, on_change, on_app_gone=None):
        self.on_change, self.on_app_gone = on_change, on_app_gone
        self.list, self.active, self.watched, self.timer = [], 0, set(), 0
        self.xpid = {}  # window -> (pid, start time) of the program that owns it
        self.app_pids = set()  # programs that have shown an app window and still have a window of any kind
        self.d = xdisplay.Display()
        self.d.set_error_handler(lambda *a: None)  # windows vanish all the time; ignore BadWindow
        self.root = self.d.screen().root
        self.a = {n: self.d.intern_atom(n) for n in self.NAMES}
        self.interesting = {self.a[n] for n in ('_NET_CLIENT_LIST', '_NET_CLIENT_LIST_STACKING', '_NET_ACTIVE_WINDOW',
                                                '_NET_WM_NAME', 'WM_NAME', '_NET_WM_STATE')}
        self.root.change_attributes(event_mask=X.PropertyChangeMask)
        self.d.flush()
        GLib.io_add_watch(self.d.fileno(), GLib.PRIORITY_DEFAULT, GLib.IO_IN, self._io)
        self.refresh()

    def _prop(self, w, name, typ=None):
        try:
            p = w.get_full_property(self.a[name], typ if typ is not None else X.AnyPropertyType)
        except Exception:
            return None
        return p.value if p else None

    def _io(self, *_):
        self._drain()
        return True

    def _drain(self):
        changed = False
        try:
            while self.d.pending_events():
                e = self.d.next_event()
                if e.type == X.PropertyNotify and e.atom in self.interesting:
                    changed = True
        except Exception:
            changed = True
        if changed and not self.timer:
            self.timer = GLib.timeout_add(60, self._fire)

    def _fire(self):
        self.timer = 0
        self.refresh()
        self.on_change()
        self._drain()
        return False

    def refresh(self):
        ids = self._prop(self.root, '_NET_CLIENT_LIST_STACKING')
        if ids is None:
            ids = self._prop(self.root, '_NET_CLIENT_LIST') or []
        act = self._prop(self.root, '_NET_ACTIVE_WINDOW')
        self.active = int(act[0]) if act is not None and len(act) else 0
        out, owners = [], set()
        for xid in ids:
            xid = int(xid)
            w = self.d.create_resource_object('window', xid)
            if xid not in self.watched:
                try:
                    w.change_attributes(event_mask=X.PropertyChangeMask)
                except Exception:
                    pass
                self.watched.add(xid)
            if xid not in self.xpid:
                pid = self._prop(w, '_NET_WM_PID')
                self.xpid[xid] = proc_id(int(pid[0])) if pid is not None and len(pid) else None
            if self.xpid[xid]:
                owners.add(self.xpid[xid])
            types = list(self._prop(w, '_NET_WM_WINDOW_TYPE') or [])
            if types and self.a['_NET_WM_WINDOW_TYPE_NORMAL'] not in types:
                continue
            state = list(self._prop(w, '_NET_WM_STATE') or [])
            if self.a['_NET_WM_STATE_SKIP_TASKBAR'] in state:
                continue
            try:
                cls = w.get_wm_class() or ('', '')
            except Exception:
                cls = ('', '')
            if cls[0].startswith('grimm-desktop') or cls[0].startswith('grimm-overlay'):
                continue
            title = self._prop(w, '_NET_WM_NAME', self.a['UTF8_STRING']) or self._prop(w, 'WM_NAME') or b''
            if isinstance(title, bytes):
                title = title.decode('utf-8', 'replace')
            big = self.a['_NET_WM_STATE_FULLSCREEN'] in state or (
                self.a['_NET_WM_STATE_MAXIMIZED_VERT'] in state and self.a['_NET_WM_STATE_MAXIMIZED_HORZ'] in state)
            out.append({'xid': xid, 'title': str(title), 'inst': (cls[0] or '').lower(), 'cls': (cls[1] or '').lower(),
                        'hidden': self.a['_NET_WM_STATE_HIDDEN'] in state, 'big': big,
                        'full': self.a['_NET_WM_STATE_FULLSCREEN'] in state})
            if self.xpid[xid]:
                self.app_pids.add(self.xpid[xid])
        self.watched &= {int(i) for i in ids}
        self.xpid = {x: p for x, p in self.xpid.items() if x in self.watched}
        self.list = out
        # a program whose last window went away (closed, or hidden in a tray Grimm does not have)
        for gone in self.app_pids - owners:
            self.app_pids.discard(gone)
            if self.on_app_gone:
                self.on_app_gone(gone)

    def _send(self, xid, atom, data):
        w = self.d.create_resource_object('window', xid)
        ev = xevent.ClientMessage(window=w, client_type=self.a[atom], data=(32, (list(data) + [0] * 5)[:5]))
        self.root.send_event(ev, event_mask=X.SubstructureRedirectMask | X.SubstructureNotifyMask)
        self.d.flush()

    def activate(self, xid):
        self._send(xid, '_NET_ACTIVE_WINDOW', [2, X.CurrentTime, 0])  # 2 = from a pager: skips focus-stealing checks

    def minimize(self, xid):
        self._send(xid, 'WM_CHANGE_STATE', [3])  # IconicState

    def close(self, xid):
        self._send(xid, '_NET_CLOSE_WINDOW', [X.CurrentTime, 2])

    def geometry(self, xid):
        """Where a window's content sits on the screen: (x, y, width, height), or None."""
        try:
            w = self.d.create_resource_object('window', xid)
            g = w.get_geometry()
            at = self.root.translate_coords(w, 0, 0)
            return int(at.x), int(at.y), int(g.width), int(g.height)
        except Exception:
            return None


class SuperTap:
    """Tapping Super on its own (pressed and let go within 600 ms, no other key or click in between) opens the
    overview, as on Ubuntu. Openbox binds keys on press only, so it cannot tell a tap from Super+L; this watches
    XInput 2 raw key events instead (event driven, nothing is kept or logged). python-xlib does not decode raw
    events, so the key code is read from the event's bytes: device (2), time (4), detail (4)."""

    def __init__(self, on_tap):
        from Xlib import XK
        from Xlib.ext import xinput
        self.xi, self.on_tap = xinput, on_tap
        self.d = xdisplay.Display()
        self.op = self.d.query_extension('XInputExtension').major_opcode
        self.d.screen().root.xinput_select_events([(xinput.AllMasterDevices, xinput.RawKeyPressMask
                                                    | xinput.RawKeyReleaseMask | xinput.RawButtonPressMask)])
        self.supers = {k for n in ('Super_L', 'Super_R') for k, _ in self.d.keysym_to_keycodes(XK.string_to_keysym(n))}
        self.down, self.other, self.t0 = None, False, 0
        self.d.flush()
        GLib.io_add_watch(self.d.fileno(), GLib.PRIORITY_DEFAULT, GLib.IO_IN, self._io)

    def _io(self, *_):
        try:
            while self.d.pending_events():
                e = self.d.next_event()
                if getattr(e, 'extension', None) != self.op or not isinstance(getattr(e, 'data', None), (bytes, bytearray)):
                    continue
                key = struct.unpack_from('<HII', e.data, 0)[2]
                if e.evtype == self.xi.RawKeyPress:
                    if key in self.supers and self.down is None:
                        self.down, self.other, self.t0 = key, False, time.monotonic()
                    elif self.down is not None:
                        self.other = True
                elif e.evtype == self.xi.RawButtonPress and self.down is not None:
                    self.other = True
                elif e.evtype == self.xi.RawKeyRelease and key == self.down:
                    tap = not self.other and time.monotonic() - self.t0 < 0.6
                    self.down = None
                    if tap:
                        GLib.idle_add(lambda: self.on_tap() and False)
        except Exception as e:
            log('super key watch:', e)
        return True



class Media:
    """Music and video players through MPRIS, event driven: players appearing and leaving on the session bus, and
    their PropertiesChanged signals. Nothing is polled. `current()` is the player to show: the one playing (the
    most recent if several), else the last one paused in the past five minutes."""

    PFX = 'org.mpris.MediaPlayer2.'
    PATH = '/org/mpris/MediaPlayer2'

    def __init__(self, on_change, icon_for):
        self.on_change, self.icon_for = on_change, icon_for
        self.players = {}  # well-known name -> state
        self.owner = {}  # unique name (:1.42) -> well-known name
        self.stale = 0
        self.bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        self.bus.signal_subscribe('org.freedesktop.DBus', 'org.freedesktop.DBus', 'NameOwnerChanged', '/org/freedesktop/DBus',
                                  'org.mpris.MediaPlayer2', Gio.DBusSignalFlags.MATCH_ARG0_NAMESPACE, self._owner_changed)
        self.bus.signal_subscribe(None, 'org.freedesktop.DBus.Properties', 'PropertiesChanged', self.PATH, None,
                                  Gio.DBusSignalFlags.NONE, self._props)
        self.bus.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'ListNames', None,
                      GLib.VariantType('(as)'), Gio.DBusCallFlags.NONE, -1, None, self._listed)

    def _listed(self, bus, res):
        try:
            names = bus.call_finish(res).unpack()[0]
        except GLib.Error:
            return
        for n in names:
            if n.startswith(self.PFX):
                self._add(n)

    def _owner_changed(self, bus, sender, path, iface, signal, params):
        name, old, new = params.unpack()
        if not name.startswith(self.PFX):
            return
        if old:
            self.owner.pop(old, None)
            if self.players.pop(name, None) is not None:
                self._changed()
        if new:
            self._add(name)

    def _add(self, name):
        self.players[name] = {'name': name, 'status': 'Stopped', 'meta': {}, 'identity': '', 'entry': '', 'ts': 0,
                              'next': False, 'prev': False}

        def got_owner(bus, res):
            try:
                uniq = bus.call_finish(res).unpack()[0]
            except GLib.Error:
                return
            self.owner[uniq] = name
        self.bus.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'GetNameOwner',
                      GLib.Variant('(s)', (name,)), GLib.VariantType('(s)'), Gio.DBusCallFlags.NONE, -1, None, got_owner)
        for iface in ('org.mpris.MediaPlayer2', 'org.mpris.MediaPlayer2.Player'):
            self.bus.call(name, self.PATH, 'org.freedesktop.DBus.Properties', 'GetAll', GLib.Variant('(s)', (iface,)),
                          GLib.VariantType('(a{sv})'), Gio.DBusCallFlags.NONE, 2000, None,
                          lambda bus, res, n=name: self._got_all(n, bus, res))

    def _got_all(self, name, bus, res):
        try:
            props = bus.call_finish(res).unpack()[0]
        except GLib.Error:
            return
        self._apply(name, props)

    def _props(self, bus, sender, path, iface, signal, params):
        name = self.owner.get(sender)
        if name and name in self.players:
            self._apply(name, params.unpack()[1])

    def _apply(self, name, props):
        p = self.players.get(name)
        if p is None:
            return
        if 'PlaybackStatus' in props and props['PlaybackStatus'] != p['status']:
            p['status'] = props['PlaybackStatus']
            p['ts'] = time.monotonic()
        if 'Metadata' in props:
            p['meta'] = props['Metadata'] or {}
        p['identity'] = props.get('Identity', p['identity'])
        p['entry'] = props.get('DesktopEntry', p['entry'])
        p['next'] = props.get('CanGoNext', p['next'])
        p['prev'] = props.get('CanGoPrevious', p['prev'])
        self._changed()

    def _changed(self):
        if self.stale:
            GLib.source_remove(self.stale)
            self.stale = 0
        cur = self.current()
        if cur and not cur['playing']:  # a paused player leaves the island after five minutes
            self.stale = GLib.timeout_add_seconds(301, lambda: (setattr(self, 'stale', 0), self.on_change(self.current()))[1] and False)
        self.on_change(cur)

    def current(self):
        live = [p for p in self.players.values() if p['status'] == 'Playing']
        if not live:
            live = [p for p in self.players.values() if p['status'] == 'Paused' and time.monotonic() - p['ts'] < 300]
        if not live:
            return None
        p = max(live, key=lambda q: q['ts'])
        m = p['meta']
        title = str(m.get('xesam:title') or '').strip()
        artist = m.get('xesam:artist') or []
        artist = ', '.join(a for a in artist if a) if isinstance(artist, list) else str(artist)
        art = ''
        url = str(m.get('mpris:artUrl') or '')
        if url.startswith('file://'):
            path = GLib.filename_from_uri(url)[0]
            try:
                if os.path.getsize(path) < 600000:
                    with open(path, 'rb') as f:
                        data = f.read()
                    kind = 'png' if data[:4] == b'\x89PNG' else 'jpeg'
                    art = 'data:image/%s;base64,%s' % (kind, GLib.base64_encode(data))
            except OSError:
                pass
        app = p['identity'] or p['name'][len(self.PFX):].split('.')[0].capitalize()
        return {'id': p['name'], 'app': app, 'title': title or app, 'artist': artist, 'playing': p['status'] == 'Playing',
                'next': bool(p['next']), 'prev': bool(p['prev']), 'art': art, 'icon': self.icon_for(p['entry'])}

    def send(self, name, method):
        if name in self.players:
            self.bus.call(name, self.PATH, 'org.mpris.MediaPlayer2.Player', method, None, None,
                          Gio.DBusCallFlags.NONE, 2000, None, None)


# ---------------------------------------------------------------- the shell
class Shell:
    def __init__(self):
        self.exit_code = 0
        self.views, self.ready, self.bwins = {}, set(), {}
        self.apps, self.app_index = {}, {}
        self.cpu_prev = None
        self.net = {'available': False}
        self.volume = {'available': False}
        self.battery = self.read_battery()
        self.bat_warned, self.bat_sleep = 100, 0
        self.bright = {'available': False}
        self.updates, self.updates_told, self.mins = {'available': False, 'count': 0, 'names': []}, False, 0
        self.night_on, self.covered = False, False
        self.ov_panel, self.ov_hidden_at, self.ov_last = None, 0.0, None
        self.apps_timer = self.net_timer = 0
        self.mem_total = meminfo().get('MemTotal', 0)
        # Only really weak machines get Performance Mode by itself; a 4 GB, 4-thread laptop handles short animations fine
        self.low_spec = self.mem_total <= int(2.5 * 1048576) or (os.cpu_count() or 4) <= 2
        self.s = self.load_settings()
        self.usage = load_json('usage.json', {})
        self.theme = Gtk.IconTheme.get_default()

        # The shell's own motion follows Grimm's Calm setting, not GTK's: WebKit reports "prefers-reduced-motion"
        # whenever gtk-enable-animations is off, which would switch every transition in the pages off with it.
        Gtk.Settings.get_default().set_property('gtk-enable-animations', True)
        self.start_socket()
        self.scan_apps()
        self.watch_app_dirs()
        self.wins = None
        if X is not None and os.environ.get('DISPLAY'):
            try:
                self.wins = Windows(self.on_windows, self.on_app_gone)
            except Exception as e:
                log('window tracking unavailable:', e)
            try:
                self.supertap = SuperTap(lambda: self.toggle_overlay('overview'))
            except Exception as e:
                log('tapping Super will not open the overview:', e)
        self.media, self.media_now = None, None
        try:
            self.media = Media(self.on_media, self.media_icon)
        except GLib.Error as e:
            log('media players unavailable:', e.message)
        self.udev = None
        if GUdev is not None:  # the kernel says at once when the charger goes in or out
            self.udev = GUdev.Client.new(['power_supply'])
            self.udev.connect('uevent', lambda *a: GLib.idle_add(lambda: self.power_changed() and False))
        self.build_desktop()
        self.build_overlay()
        self.start_net_monitor()
        self.read_volume()
        self.read_bright()
        self.apply_night()
        self.ensure_locker()
        self.archiver_default()
        self.import_old_custom_wall()
        self.apply_theme_files()
        # xrender (CPU compositing): verified that the WebKit panels show and hide correctly with it. With glx,
        # re-shown WebKit windows kept stale pictures in testing (Xvfb's software GL); try glx on real hardware later.
        self.picom, self.picom_backend = None, 'xrender'
        GLib.timeout_add_seconds(1, lambda: self.apply_effects() and False)
        GLib.timeout_add_seconds(3, lambda: self.apply_dnd() and False)  # dunst starts alongside the shell
        GLib.timeout_add_seconds(60, self.minute)
        if not os.path.exists(os.path.join(CONF_DIR, 'welcome-done')):
            GLib.timeout_add_seconds(2, lambda: self.open_builtin('welcome') and False)

    # ---------- settings
    def load_settings(self):
        raw = load_json('settings.json', {})
        d = {'mode': 'dark', 'color': 'wallpaper', 'wall': 'eclipse', 'perf': None, 'calm': False,
             'quote': 'Better things are coming.', 'night': 'off', 'dnd': False, 'widget': ','.join(WIDGET_PARTS),
             'effects': True, 'quit': True, 'layout': 'grimm', 'pinned': list(DEFAULT_PINNED)}
        d.update({k: v for k, v in raw.items() if k in d})
        if 'mode' not in raw and 'skin' in raw:
            # 0.4 to 0.6: a 'skin' theme, an optional fixed 'accent' and 'auto' theme. Keep what the person saw.
            skin = OLD_SKINS.get(raw['skin'], raw['skin'])
            d['mode'] = 'auto' if raw.get('auto') else 'light' if skin in ('lake', 'mist') else 'dark'
            if raw.get('wall', 'theme') == 'theme':
                d['wall'] = skin if skin in WALLPAPERS else 'eclipse'
            if raw.get('accent'):
                hue = P.hex_to_oklch(raw['accent'])[2]
                d['color'] = min(P.PRESETS, key=lambda n: min(abs(P.PRESETS[n][0] - hue), 360 - abs(P.PRESETS[n][0] - hue)))
        d['wall'] = RETIRED_WALLS.get(d['wall'], d['wall'])
        for k, ok in SETTING_CHOICES.items():
            if k == 'wall' and USER_WALL.fullmatch(d[k]) and os.path.exists(os.path.join(user_wall_dir(), d[k] + '.jpg')):
                continue
            if d[k] not in ok:
                d[k] = ok[0]
        # 0.8: Grimm Terminal takes xfce4-terminal's place in the dock
        d['pinned'] = ['grimm-terminal.desktop' if k == 'xfce4-terminal.desktop' else k for k in d['pinned']]
        return d

    def light_now(self):
        """Light or dark right now: 'auto' is light from 07:00 to 18:00."""
        m = self.s['mode']
        return m == 'light' or (m == 'auto' and 7 <= time.localtime().tm_hour < 18)

    def color_source(self):
        """(hue, chroma) everything is built from: a fixed colour, or the wallpaper's."""
        return P.PRESETS[self.s['color']] if self.s['color'] in P.PRESETS else self.wall_source()

    def palette(self):
        """The colours of everything (grimm_palette.scheme), from the wallpaper's colour or a fixed one."""
        src, atlas = self.color_source(), self.s.get('layout') == 'atlas'  # Atlas: graphite, whatever the wallpaper
        key = (src, self.light_now(), atlas)
        if getattr(self, '_pal_key', None) != key:
            self._pal_key, self._pal = key, P.graphite(key[1]) if atlas else P.scheme(src[0], src[1], key[1])
        return self._pal

    def wall_source(self):
        w = self.s['wall']
        if w in P.WALL_SOURCES:
            return P.WALL_SOURCES[w]
        if w == 'custom' or USER_WALL.fullmatch(w):
            path = self.wall_file(w)
            try:
                key = (path, os.path.getmtime(path))
            except OSError:
                return P.DEFAULT_SOURCE
            if getattr(self, '_src_key', None) != key:
                try:
                    from gi.repository import GdkPixbuf
                    self._src = P.source_from_file(path, GdkPixbuf) or P.DEFAULT_SOURCE
                except Exception as e:
                    log('could not read the colour of the wallpaper:', e)
                    self._src = P.DEFAULT_SOURCE
                self._src_key = key
            return self._src
        return P.DEFAULT_SOURCE

    def swatches(self):
        """Accent of each colour choice in the current mode, for the pickers in Settings."""
        light = self.light_now()
        out = {n: P.scheme(h, c, light)['accent'] for n, (h, c) in P.PRESETS.items()}
        ws = self.wall_source()
        out['wallpaper'] = P.scheme(ws[0], ws[1], light)['accent']
        return out

    def look_changed(self):
        """Mode, colour or wallpaper changed: recolour the window backgrounds, then the system's own theme files."""
        for wid, view in self.views.items():
            view.set_background_color(self.bg_rgba(wid))
        self.window_css()
        self.apply_theme_files()

    def window_css(self):
        """The colour the shell's own windows show for the moment before their page paints: the palette's, not
        whatever GTK theme file was there when the shell started (and is rewritten under it by apply_app_theme)."""
        pal = self.palette()
        if not getattr(self, 'win_css', None):
            self.win_css = Gtk.CssProvider()
            Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), self.win_css,
                                                     Gtk.STYLE_PROVIDER_PRIORITY_USER + 10)
        self.win_css.load_from_data(('window.grimm-shell { background: %s; }\nwindow.grimm-desk { background: %s; }\n'
                                     % (pal['panel'], pal['bg'])).encode())

    def settings_state(self):
        perf = self.s['perf'] if self.s['perf'] is not None else self.low_spec
        custom = os.path.join(CONF_DIR, 'wall-custom.jpg')
        wall_uri = ''
        if os.path.exists(custom):
            wall_uri = GLib.filename_to_uri(custom, None) + '?' + str(int(os.path.getmtime(custom)))
        pal, src = self.palette(), self.color_source()
        # a few colours of both styles, for the Dark / Light / Auto previews in Settings
        look = (lambda light: P.graphite(light)) if self.s.get('layout') == 'atlas' else (lambda light: P.scheme(src[0], src[1], light))
        modes = {m: {k: look(m == 'light')[k] for k in ('panel', 'panel3', 'text', 'accent', 'accent2')}
                 for m in ('dark', 'light')}
        return dict(self.s, perfNow=perf, nightNow=self.night_now(), lowSpec=self.low_spec, live=LIVE,
                    wallUri=wall_uri, userWalls=self.user_walls(), wallSrc=self.wall_src(), wallBlur=self.wall_blur, lightNow=pal['light'],
                    pal=pal, swatches=self.swatches(), modes=modes)

    def wall_src(self):
        """The desktop photo, scaled and cropped once to the exact desktop size and cached, so WebKit never has to
        rescale it when the clock or stats widget repaints over it."""
        self.wall_blur = ''
        w = self.s['wall']
        if w == 'art':
            return ''
        src = self.wall_file(w)
        if not os.path.exists(src):
            return ''
        try:
            r = self.monitor_rect()
            tw, th = max(1, r.width), max(1, r.height)  # the wallpaper fills the whole screen behind the islands
        except Exception:
            return GLib.filename_to_uri(src, None)
        cache_dir = os.path.join(GLib.get_user_cache_dir(), 'grimm')
        name = 'wall-%s-%d-%dx%d.jpg' % (os.path.basename(src)[:-4], int(os.path.getmtime(src)), tw, th)
        out = os.path.join(cache_dir, name)
        blur = os.path.join(cache_dir, 'wall-blur-' + name[5:])
        if not os.path.exists(out) or not os.path.exists(blur):
            try:
                from gi.repository import GdkPixbuf
                pb = GdkPixbuf.Pixbuf.new_from_file(src)
                sc = max(tw / pb.get_width(), th / pb.get_height())
                sw, sh = max(tw, round(pb.get_width() * sc)), max(th, round(pb.get_height() * sc))
                pb = pb.scale_simple(sw, sh, GdkPixbuf.InterpType.BILINEAR).new_subpixbuf((sw - tw) // 2, (sh - th) // 2, tw, th)
                os.makedirs(cache_dir, exist_ok=True)
                for old in os.listdir(cache_dir):  # one cached wallpaper (and its blur) at a time
                    if old.startswith('wall-') and old not in (name, os.path.basename(blur)):
                        os.unlink(os.path.join(cache_dir, old))
                pb.savev(out, 'jpeg', ['quality'], ['88'])
                # Frosted glass for the islands, widget and panels: blurred once here (shrink a lot, grow back
                # smoothly in two steps), so the glass costs nothing at runtime. No CSS backdrop-filter.
                hyper = GdkPixbuf.InterpType.HYPER
                small = pb.scale_simple(max(1, tw // 10), max(1, th // 10), hyper).scale_simple(max(1, tw // 40), max(1, th // 40), hyper)
                small.scale_simple(max(1, tw // 10), max(1, th // 10), GdkPixbuf.InterpType.BILINEAR) \
                     .scale_simple(tw, th, GdkPixbuf.InterpType.BILINEAR).savev(blur, 'jpeg', ['quality'], ['82'])
            except Exception as e:
                log('wallpaper scaling failed:', e)
                return GLib.filename_to_uri(src, None)
        if os.path.exists(blur):
            self.wall_blur = GLib.filename_to_uri(blur, None)
        return GLib.filename_to_uri(out, None)

    def save_settings(self):
        save_json('settings.json', self.s)
        self.broadcast('settings', self.settings_state())

    def minute(self):
        self.mins += 1
        changed = self.apply_night()
        if self.s['mode'] == 'auto':
            now = self.light_now()
            if now != getattr(self, '_last_light', now):
                changed = True
                self.look_changed()
            self._last_light = now
        if changed:
            self.broadcast('settings', self.settings_state())
        self.power_changed()
        if self.mins % 360 == 5:  # 5 minutes after login, then every 6 hours
            self.check_updates()
        return True

    # ---------- night light (redshift one-shot: sets the colour ramp and exits, no daemon)
    def night_now(self):
        n = self.s['night']
        if n == 'auto':
            hour = time.localtime().tm_hour
            return hour >= 19 or hour < 7
        return n == 'on'

    def apply_night(self, force=False):
        """Returns True when the night light changed."""
        want = self.night_now()
        if want == self.night_on and not force:
            return False
        self.night_on = want
        if have('redshift'):
            self.spawn(['redshift', '-m', 'randr', '-P', '-O', str(NIGHT_K)] if want else ['redshift', '-m', 'randr', '-x'])
        return True

    # ---------- window effects (picom): rounded corners, shadows, fades
    def apply_effects(self):
        want = bool(self.s['effects']) and have('picom') and bool(os.environ.get('DISPLAY'))
        if want and not self.picom:
            conf = os.path.normpath(os.path.join(SHELL_DIR, '..', LAYOUT_PICOM.get(self.s.get('layout'), 'picom.conf')))
            try:
                self.picom = Gio.Subprocess.new(['picom', '--config', conf, '--backend', self.picom_backend],
                                                Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE)
            except GLib.Error as e:
                log('picom:', e.message)
                return
            started = time.monotonic()

            def ended(proc, res):
                try:
                    proc.wait_finish(res)
                except GLib.Error:
                    pass
                if proc is not self.picom:
                    return
                self.picom = None
                # glx needs a working graphics driver; if it gives up at once, fall back to the CPU backend
                if self.s['effects'] and self.picom_backend == 'glx' and time.monotonic() - started < 5:
                    log('picom glx backend failed, trying xrender')
                    self.picom_backend = 'xrender'
                    self.apply_effects()
            self.picom.wait_async(None, ended)
        elif not want and self.picom:
            p, self.picom = self.picom, None
            p.send_signal(signal.SIGTERM)

    # ---------- Do Not Disturb: dunst holds notifications back until it ends.
    # Pause level 50, so critical ones (battery) still get through: dunstrc gives them override_pause_level 60.
    def apply_dnd(self):
        if have('dunstctl'):
            self.spawn(['dunstctl', 'set-pause-level', '50' if self.s['dnd'] else '0'])

    # ---------- window borders and notifications follow the theme
    def apply_theme_files(self):
        """Recolour the Openbox window theme and the dunst notifications from the shipped (Eclipse) files.
        Written to the user's own folders, only when something changed."""
        pal = self.palette()
        panel, panel2, line, text, muted, accent, ink, light = (pal[k] for k in
                                                                 ('panel', 'panel2', 'line', 'text', 'muted', 'accent', 'ink', 'light'))
        cmap = {'#13111b': panel, '#1b1826': panel2, '#2c2840': line, '#3a3550': line, '#24202f': pal['panel3'], '#4a4560': muted, '#6d6884': muted,
                '#928da8': muted, '#8f6ff7': accent, '#c9bdf9': accent, '#ebe9f3': text, '#ffffff': ink, '#fd7273': pal['bad']}
        recolour = lambda t: re.sub(r'#[0-9a-fA-F]{6}', lambda m: cmap.get(m.group(0).lower(), m.group(0)), t)
        share = os.path.normpath(os.path.join(SHELL_DIR, '..', '..'))
        atlas = self.s.get('layout') == 'atlas'
        # Openbox always loads the theme named Grimm; in Atlas its files come from the Atlas theme (traffic-light
        # buttons on the left). The button order is rc.xml's <titleLayout>, so the shell keeps its own copy of rc.xml
        # (grimm-session starts Openbox with it; a session started before the copy existed needs one new login).
        title = lambda t: re.sub(r'<titleLayout>\w*</titleLayout>', '<titleLayout>%s</titleLayout>' % ('CIML' if atlas else 'LIMC'), t)
        jobs = [(os.path.join(share, 'themes', 'Atlas' if atlas else 'Grimm', 'openbox-3', 'themerc'),
                 os.path.join(GLib.get_user_data_dir(), 'themes', 'Grimm', 'openbox-3', 'themerc'), ['openbox', '--reconfigure'], recolour),
                (os.path.join(share, 'grimm', 'dunstrc'), os.path.join(CONF_DIR, 'dunstrc'), None, recolour),
                (os.path.join(share, 'grimm', 'openbox', 'rc.xml'), os.path.join(CONF_DIR, 'openbox-rc.xml'), ['openbox', '--reconfigure'], title)]
        # the title-bar buttons live beside the theme that Openbox loads (and an Atlas button left behind would win)
        obsrc, obdst = os.path.dirname(jobs[0][0]), os.path.dirname(jobs[0][1])
        names = [n for n in os.listdir(obsrc) if n.endswith('.xbm')] if os.path.isdir(obsrc) else []
        for name in os.listdir(obdst) if names and os.path.isdir(obdst) else ():
            if name.endswith('.xbm') and name not in names:
                try:
                    os.remove(os.path.join(obdst, name))
                except OSError as e:
                    log('theme file', name, e)
        for name in names:
            try:
                with open(os.path.join(obsrc, name), 'rb') as f:
                    data = f.read()
                dst = os.path.join(obdst, name)
                if not os.path.exists(dst) or open(dst, 'rb').read() != data:
                    os.makedirs(obdst, exist_ok=True)
                    with open(dst, 'wb') as f:
                        f.write(data)
            except OSError as e:
                log('theme file', name, e)
        for src, dst, after, change in jobs:
            try:
                with open(src, encoding='utf-8') as f:
                    out = change(f.read())
                try:
                    with open(dst, encoding='utf-8') as f:
                        if f.read() == out:
                            continue
                except OSError:
                    pass
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                with open(dst + '.tmp', 'w', encoding='utf-8') as f:
                    f.write(out)
                os.replace(dst + '.tmp', dst)
            except OSError as e:
                log('theme file', dst, e)
                continue
            if after and have(after[0]) and os.environ.get('DISPLAY'):
                self.spawn(after)
            elif dst.endswith('dunstrc') and have('dunstctl'):
                self.spawn(['dunstctl', 'reload', dst])
        self.apply_app_theme(pal)

    def apply_app_theme(self, pal):
        """Apps follow the theme too: GTK 3 and GTK 4 colours, the GTK settings (dark or light, icons) and the
        terminal's colours. Files the user edited themselves (no Grimm first line) are left alone.
        Apps pick it up when they next open; the terminal updates at once."""
        tok = {k: v for k, v in pal.items() if isinstance(v, str)}
        light, accent, panel2 = pal['light'], pal['accent'], pal['panel2']
        look = '%s, %s' % ('light' if light else 'dark', self.s['color'] if self.s['color'] != 'wallpaper' else 'colour from the wallpaper')
        tok['look'] = look
        tok['knob'] = '#ffffff' if light else pal['text']  # switch and slider knobs: white on light themes
        tok['palette'] = ';'.join(
            ['#2a2a35', '#c8304a', '#16935b', '#a86a00', '#2f6fde', accent, '#0f8a80', '#d5dde8',
             '#566377', '#e04a63', '#1fb072', '#c78400', '#4c8dff', accent, '#16a89c', '#ffffff'] if light else
            [panel2, '#ff5d73', '#3ddc97', '#f2b84b', '#4c8dff', accent, '#2ec4b6', '#d8d5e3',
             '#4a4560', '#ff8597', '#6ff0b6', '#ffd27a', '#7aaaff', accent, '#5fe0d4', '#ffffff'])
        fill = lambda t: re.sub(r'@@(\w+)@@', lambda m: tok.get(m.group(1), m.group(0)), t)
        tmpl = os.path.normpath(os.path.join(SHELL_DIR, '..', 'gtk'))
        conf = GLib.get_user_config_dir()
        settings_ini = ('# Grimm OS: written by the Grimm shell to match your theme (%s). It is replaced when you change the theme.\n'
                        '# To keep your own settings instead, delete this first line.\n[Settings]\ngtk-theme-name=Adwaita\n'
                        'gtk-application-prefer-dark-theme=%d\ngtk-icon-theme-name=%s\ngtk-font-name=Inter 10\n'
                        'gtk-enable-animations=%d\ngtk-overlay-scrolling=0\n') % (look, 0 if light else 1, 'Papirus-Light' if light else 'Papirus-Dark',
                                                                     0 if self.s['calm'] else 1)
        # Grimm Terminal reads its colours from here and follows changes at once
        term = {k: tok[k] for k in ('bg', 'panel', 'panel2', 'line', 'text', 'muted', 'accent', 'ink', 'bad') if k in tok}
        term.update(light=bool(light), top=self.reserved()[0], palette=tok['palette'].split(';'))
        try:
            out = json.dumps(term, indent=1)
            dst = os.path.join(CONF_DIR, 'terminal.json')
            old = None
            try:
                with open(dst, encoding='utf-8') as f:
                    old = f.read()
            except OSError:
                pass
            if old != out:
                os.makedirs(CONF_DIR, exist_ok=True)
                with open(dst + '.tmp', 'w', encoding='utf-8') as f:
                    f.write(out)
                os.replace(dst + '.tmp', dst)
        except OSError as e:
            log('terminal theme', e)
        jobs = [(os.path.join(conf, 'gtk-3.0', 'gtk.css'), 'gtk-3.0.css', None),
                (os.path.join(conf, 'gtk-4.0', 'gtk.css'), 'gtk-4.0.css', None),
                (os.path.join(conf, 'xfce4', 'terminal', 'terminalrc'), 'terminalrc', None),
                (os.path.join(conf, 'gtk-3.0', 'settings.ini'), None, settings_ini)]
        for dst, name, content in jobs:
            try:
                if content is None:
                    with open(os.path.join(tmpl, name), encoding='utf-8') as f:
                        content = fill(f.read())
                old = None
                try:
                    with open(dst, encoding='utf-8') as f:
                        old = f.read()
                except OSError:
                    pass
                if old is not None and old != content and not old.lstrip('/*# ').startswith('Grimm OS:'):
                    continue  # the user's own file
                if name == 'terminalrc':
                    self.apply_terminal(content, old != content)
                if old == content:
                    continue
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                with open(dst + '.tmp', 'w', encoding='utf-8') as f:
                    f.write(content)
                os.replace(dst + '.tmp', dst)
            except OSError as e:
                log('app theme', dst, e)

    def apply_terminal(self, rc, changed):
        """xfce4-terminal 1.1 reads terminalrc only on its first start, then keeps its settings in xfconf; setting
        them there updates the open terminals too. Colours follow every theme change; the other keys (font,
        tabs, drop-down) are set once per TERMINAL_DEFAULTS, so changes made in the terminal's Preferences stay."""
        if not have('xfconf-query'):
            return
        stamp = os.path.join(CONF_DIR, 'terminal-defaults')
        try:
            with open(stamp, encoding='utf-8') as f:
                everything = f.read().strip() != TERMINAL_DEFAULTS
        except OSError:
            everything = True
        # The drop-down can only be placed by percent: (screen height - its height) * percent from the top.
        # Pick the percent that puts it just under the top islands (BAR_H) on this screen.
        m = re.search(r'^DropdownHeight=(\d+)$', rc, re.M)
        if m:
            sh = self.monitor_rect().height
            free = sh - sh * int(m.group(1)) // 100
            vert = min(100, -(-self.reserved()[0] * 100 // free)) if free > 0 else 0
            rc = re.sub(r'^DropdownPositionVertical=\d+$', 'DropdownPositionVertical=%d' % vert, rc, flags=re.M)
        try:
            with open(os.path.join(CONF_DIR, 'terminal-dropdown'), encoding='utf-8') as f:
                placed = f.read() == rc
        except OSError:
            placed = False
        if not (changed or everything or not placed):
            return
        for line in rc.splitlines():
            key, sep, value = line.partition('=')
            if not sep or line.startswith(('#', '[')) or not (everything or key.startswith(('Color', 'TabActivityColor', 'DropdownPositionVertical'))):
                continue
            prop = '/' + re.sub(r'(?<!^)(?=[A-Z])', '-', key).lower()  # ColorForeground -> /color-foreground
            if value in ('TRUE', 'FALSE'):
                kind, value = 'bool', value.lower()
            elif re.fullmatch(r'\d+', value):
                kind = 'uint'
            elif re.fullmatch(r'\d+\.\d+', value):
                kind = 'double'
            else:
                kind = 'string'
            self.spawn(['xfconf-query', '-c', 'xfce4-terminal', '-p', prop, '-n', '-t', kind, '-s', value])
        try:
            with open(os.path.join(CONF_DIR, 'terminal-dropdown'), 'w', encoding='utf-8') as f:
                f.write(rc)
            if everything:
                with open(stamp, 'w', encoding='utf-8') as f:
                    f.write(TERMINAL_DEFAULTS + '\n')
        except OSError as e:
            log('terminal defaults', e)

    # ---------- small helpers
    def spawn(self, argv):
        """Start a program and forget it (GLib reaps it, no zombies)."""
        try:
            Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE)
        except GLib.Error as e:
            log('could not start', argv[0], e.message)

    def notify(self, summary, body='', urgency='normal', icon='', app='Grimm OS', hints=()):
        if not have('notify-send'):
            return
        argv = ['notify-send', '-a', app, '-u', urgency]
        if icon:
            argv += ['-i', icon]
        for hint in hints:
            argv += ['-h', hint]
        self.spawn(argv + [summary, body])

    def osd(self, title, pct, icon):
        """Volume/brightness change. The clock island shows it; over a fullscreen app, which covers the island,
        it is a dunst bubble that replaces itself and stays out of the history."""
        full = any(w.get('full') and not w['hidden'] for w in self.win_list())
        if not full and 'desktop' in self.ready:
            self.broadcast('osd', {'kind': 'bright' if 'bright' in icon else 'vol', 'pct': pct, 'muted': title == 'Muted'})
            return
        self.notify(title, '%d%%' % pct, 'low', icon, 'Grimm OSD',
                    ('string:x-dunst-stack-tag:grimm-osd', 'int:value:%d' % pct))

    def ensure_locker(self):
        """xss-lock is started once, at login (grimm-start). If it runs an older locker command (a package update
        since login), restart it with the current one, so a fix to locking applies without logging out."""
        if LIVE or not have('xss-lock') or not os.environ.get('DISPLAY'):
            return
        want = '/usr/lib/grimm/grimm-lock'
        stale, current = [], False
        for pid in os.listdir('/proc'):
            if not pid.isdigit():
                continue
            try:
                if os.stat('/proc/' + pid).st_uid != os.getuid():
                    continue
                with open('/proc/%s/cmdline' % pid, 'rb') as f:
                    argv = f.read().split(b'\0')
            except OSError:
                continue
            if argv and os.path.basename(argv[0].decode(errors='replace')) == 'xss-lock':
                if want.encode() in argv:
                    current = True
                else:
                    stale.append(int(pid))
        for pid in stale:
            try:
                os.kill(pid, signal.SIGTERM)
            except OSError:
                pass
        if stale and not current:
            log('xss-lock ran an old locker; restarted with', want)
            subprocess.Popen(['xss-lock', '--', want], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)

    def archiver_default(self):
        """Files (PCManFM) extracts archives only through the archiver named in libfm.conf, and an existing user's
        file has none: name xarchiver once, if it is installed and nothing else was chosen."""
        if not have('xarchiver'):
            return
        path = os.path.join(GLib.get_user_config_dir(), 'libfm', 'libfm.conf')
        try:
            with open(path, encoding='utf-8') as f:
                text = f.read()
        except OSError:
            return  # first start of Files writes it from /etc/skel, which already names xarchiver
        if re.search(r'^archiver=', text, re.M) or '[config]' not in text:
            return
        try:
            with open(path + '.tmp', 'w', encoding='utf-8') as f:
                f.write(text.replace('[config]\n', '[config]\narchiver=xarchiver\n', 1))
            os.replace(path + '.tmp', path)
        except OSError as e:
            log('archiver default', e)

    # ---------- the living island: power and media
    def power_changed(self):
        """Battery read now (a udev event or the minute timer); plugging in flashes the island."""
        bat = self.read_battery()
        if bat != self.battery:
            was = bool(self.battery.get('charging')) if self.battery else False
            self.battery = bat
            self.broadcast('battery', bat)
            if bat.get('charging') and not was and bat.get('level') is not None:
                self.broadcast('osd', {'kind': 'charge', 'pct': bat['level'], 'filling': bool(bat.get('filling'))})
        self.battery_alerts(bat)
        return True

    def media_icon(self, entry):
        key = (entry or '') + '.desktop'
        if key in self.apps:
            return self.apps[key]['icon']
        return self.icon_uri(name='audio-x-generic')

    def on_media(self, state):
        if state != self.media_now:
            self.media_now = state
            self.broadcast('media', state)

    def cmd_media_control(self, a, done, win):
        act = {'toggle': 'PlayPause', 'next': 'Next', 'prev': 'Previous'}.get(str(a.get('action', '')))
        if not act or not self.media or not self.media_now:
            raise ValueError('Nothing is playing')
        self.media.send(self.media_now['id'], act)

    def cmd_media_raise(self, a, done, win):
        if self.media and self.media_now:
            self.media.bus.call(self.media_now['id'], Media.PATH, 'org.mpris.MediaPlayer2', 'Raise', None, None,
                                Gio.DBusCallFlags.NONE, 2000, None, None)

    def terminal(self, cmd):
        subprocess.Popen(['x-terminal-emulator', '-e', cmd], start_new_session=True)

    # ---------- battery alerts
    def battery_alerts(self, bat):
        lvl = bat.get('level')
        if lvl is None or bat.get('charging'):
            self.bat_warned = 100
            if self.bat_sleep:
                GLib.source_remove(self.bat_sleep)
                self.bat_sleep = 0
            return
        for limit, urgency, title, body in BAT_ALERTS:
            if lvl <= limit:
                if limit < self.bat_warned:
                    self.bat_warned = limit
                    self.notify(title.format(lvl), body, urgency, 'battery-caution')
                    if limit == BAT_ALERTS[0][0] and not self.bat_sleep:
                        self.bat_sleep = GLib.timeout_add_seconds(30, self._battery_sleep)
                break

    def _battery_sleep(self):
        self.bat_sleep = 0
        bat = self.read_battery()
        if bat.get('level') is not None and not bat.get('charging') and bat['level'] <= BAT_ALERTS[0][0]:
            self.spawn(['systemctl', 'suspend'])
        return False

    # ---------- apps
    def app_dirs(self):
        dirs = [os.path.join(d, 'applications') for d in reversed(GLib.get_system_data_dirs())]
        dirs += ['/var/lib/flatpak/exports/share/applications',
                 os.path.expanduser('~/.local/share/flatpak/exports/share/applications'),
                 os.path.join(GLib.get_user_data_dir(), 'applications')]
        seen, out = set(), []
        for d in dirs:  # lowest priority first, so later directories override
            if d not in seen:
                seen.add(d)
                out.append(d)
        return out

    def icon_uri(self, gicon=None, name=None, size=64):
        """A PNG of an app icon at one size. Theme icons are mostly SVG, which WebKit would draw again every time
        a panel opens; GTK renders each one once and it is kept in ~/.cache/grimm/icons."""
        try:
            if gicon is None and name:
                gicon = Gio.ThemedIcon.new(name)
            if gicon is None:
                return ''
            info = None
            if isinstance(gicon, Gio.FileIcon):
                path = gicon.get_file().get_path()
                if not path:
                    return gicon.get_file().get_uri()
            else:
                info = self.theme.lookup_by_gicon(gicon, size, Gtk.IconLookupFlags.FORCE_SIZE)
                path = info.get_filename() if info else None
                if not path:
                    return ''
            key = hashlib.sha1(('%s|%d|%d' % (path, os.stat(path).st_mtime_ns, size)).encode()).hexdigest()
            out = os.path.join(GLib.get_user_cache_dir(), 'grimm', 'icons', key + '.png')
            if not os.path.exists(out):
                try:
                    from gi.repository import GdkPixbuf
                    pb = info.load_icon() if info else GdkPixbuf.Pixbuf.new_from_file_at_size(path, size, size)
                    os.makedirs(os.path.dirname(out), exist_ok=True)
                    pb.savev(out + '.tmp', 'png', [], [])
                    os.replace(out + '.tmp', out)
                except Exception:
                    return GLib.filename_to_uri(path, None)  # could not render it: let WebKit try the original
            return GLib.filename_to_uri(out, None)
        except Exception:
            return ''

    def scan_apps(self):
        found = {}
        for d in self.app_dirs():
            try:
                names = os.listdir(d)
            except OSError:
                continue
            for f in names:
                if f.endswith('.desktop'):
                    try:
                        info = Gio.DesktopAppInfo.new_from_filename(os.path.join(d, f))
                    except Exception:
                        info = None
                    if info is not None:
                        found[f] = info
        apps, index = {}, {}
        for key, info in found.items():
            if key in HIDE_IDS or (key == 'grimm-installer.desktop' and not LIVE):
                continue
            if key != 'grimm-installer.desktop' and not info.should_show():
                continue
            cats = set((info.get_categories() or '').split(';'))
            # Grimm's own apps (X-Grimm, such as Rune) sit only under Grimm, with the built-ins
            mine = ['grimm'] if 'X-Grimm' in cats else [c for c, need in CAT_MAP if cats & need] or ['util']
            kw = ' '.join([info.get_generic_name() or '', ' '.join(info.get_keywords() or []), info.get_description() or ''])
            a = {'key': key, 'name': info.get_name() or key[:-8], 'icon': self.icon_uri(info.get_icon()),
                 'cats': mine, 'kw': kw.lower()[:300], 'info': info}
            apps[key] = a
            stem = key[:-8].lower()
            names = {stem, stem.split('.')[-1], (info.get_startup_wm_class() or '').lower(),
                     os.path.basename(info.get_executable() or '').lower()}
            for n in names:
                if n and n not in index:
                    index[n] = key
        for name, (title, ico, _) in BUILTINS.items():
            key = 'grimm:' + name
            apps[key] = {'key': key, 'name': title, 'icon': self.icon_uri(name=ico), 'cats': ['grimm'], 'kw': name, 'info': None}
            index['grimm-' + name] = key
        self.apps, self.app_index = apps, index

    def apps_public(self):
        return sorted(({k: v for k, v in a.items() if k != 'info'} for a in self.apps.values()), key=lambda a: a['name'].lower())

    def watch_app_dirs(self):
        self.monitors = []
        for d in self.app_dirs():
            try:
                os.makedirs(d, exist_ok=True) if d == os.path.join(GLib.get_user_data_dir(), 'applications') else None
                m = Gio.File.new_for_path(d).monitor_directory(Gio.FileMonitorFlags.NONE, None)
                m.connect('changed', self.on_apps_changed)
                self.monitors.append(m)
            except Exception:
                pass

    def on_apps_changed(self, *_):
        if self.apps_timer:
            GLib.source_remove(self.apps_timer)
        self.apps_timer = GLib.timeout_add(1500, self._rescan)

    def _rescan(self):
        self.apps_timer = 0
        self.scan_apps()
        self.broadcast('apps', self.apps_public())
        self.broadcast('dock', self.dock_model())
        return False

    def launch(self, key):
        if key.startswith('grimm:'):
            self.open_builtin(key[6:])
            self.count_use(key)
            return
        a = self.apps.get(key)
        if not a:
            raise ValueError('That app is not installed.')
        ctx = Gdk.Display.get_default().get_app_launch_context()
        a['info'].launch([], ctx)
        self.count_use(key)

    def count_use(self, key):
        """Launch counts for the launcher's Frequent row. Halved now and then so old habits fade."""
        self.usage[key] = self.usage.get(key, 0) + 1
        if sum(self.usage.values()) > 400:
            self.usage = {k: v // 2 for k, v in self.usage.items() if v > 1}
        try:
            save_json('usage.json', self.usage)
        except OSError:
            pass

    def cmd_apps_frequent(self, a, done, win):
        return [k for k, _ in sorted(self.usage.items(), key=lambda x: -x[1]) if k in self.apps][:6]

    # ---------- windows + dock
    def key_for(self, w):
        for n in (w['inst'], w['cls']):
            if n in self.app_index:
                return self.app_index[n]
        return 'win:' + (w['cls'] or w['inst'] or str(w['xid']))

    def win_list(self):
        return self.wins.list if self.wins else []

    def dock_model(self):
        groups, order = {}, []
        for w in self.win_list():
            k = self.key_for(w)
            if k not in groups:
                groups[k] = []
                order.append(k)
            groups[k].append(w)
        active = self.wins.active if self.wins else 0
        items, seen = [], set()

        def item(k, pinned):
            ws = groups.get(k, [])
            a = self.apps.get(k)
            if a:
                name, ico = a['name'], a['icon']
            else:
                name = ws[-1]['title'] if ws else k[4:]
                ico = self.icon_uri(name=k[4:])
            return {'key': k, 'name': name, 'icon': ico, 'running': len(ws), 'pinned': pinned,
                    'active': any(w['xid'] == active and not w['hidden'] for w in ws)}
        pins = list(self.s['pinned'])
        if LIVE and 'grimm-installer.desktop' in self.apps:
            pins.insert(0, 'grimm-installer.desktop')  # live session: installer first
        for k in pins:
            if k in self.apps and k not in seen:
                items.append(item(k, True))
                seen.add(k)
        for k in order:
            if k not in seen:
                items.append(item(k, False))
                seen.add(k)
        return items

    def active_title(self):
        if not self.wins:
            return ''
        for w in self.win_list():
            if w['xid'] == self.wins.active:
                return w['title']
        return ''

    def on_windows(self):
        self.broadcast('dock', self.dock_model())
        self.broadcast('title', self.active_title())
        covered = any(w['big'] and not w['hidden'] for w in self.win_list())
        if covered != self.covered:  # a maximized window hides the desktop: its widget stops polling
            self.covered = covered
            self.broadcast('covered', covered)

    # ---------- closing an app quits it
    KEEP_RUNNING = {'grimm-terminal', 'xfce4-terminal'}  # their hidden drop-down terminal is meant to stay
    QUIT_COMMANDS = {'steam': ['steam', '-shutdown']}  # apps that have their own clean way to quit

    def app_root(self, ident):
        """The process to end for a closed window. Often the window belongs to a helper (Steam's web helper,
        an app's renderer) whose parent restarts it when it dies, so the window came straight back. Walk up
        through same-user parents, skipping shell scripts, and stop at Grimm, the session, a terminal, or a
        process that shows a window of its own (a game started from another app must not end that app)."""
        root, pid, uid = ident, ident[0], os.getuid()
        for _ in range(12):
            info = proc_info(pid)
            if not info:
                break
            ppid = info[1]
            parent = proc_info(ppid)
            if ppid <= 1 or ppid == os.getpid() or not parent or parent[2] != uid:
                break
            if parent[0] in self.KEEP_RUNNING or (parent[0] in PROTECTED and parent[0] not in SHELLS):
                break
            pid_ = proc_id(ppid)
            if not pid_ or pid_ in self.wins.app_pids or pid_ in self.wins.xpid.values():
                break
            pid = ppid
            if parent[0] not in SHELLS:
                root = pid_  # never a shell: from a terminal, that would be your own command line
        return root

    def on_app_gone(self, ident):
        """An app's last window went away. Apps such as Claude, Discord and Brave keep running in a tray when their
        window is closed; Grimm has no tray to bring them back, so after a short grace (a splash screen swapping for
        the main window, a restart) the app and everything it started are ended."""
        if self.s.get('quit', True):
            GLib.timeout_add_seconds(3, lambda: self.quit_app(ident) and False)

    def quit_app(self, ident):
        if not self.s.get('quit', True) or proc_id(ident[0]) != ident or ident in self.wins.app_pids:
            return  # gone by itself, a different process now, or it opened a window again
        if any(p == ident for p in self.wins.xpid.values()):
            return  # it still has a window of some kind (a dialog)
        try:
            with open('/proc/%d/status' % ident[0]) as f:
                st = dict(l.split(':', 1) for l in f if ':' in l)
        except OSError:
            return
        name = st.get('Name', '').strip()
        if int(st.get('Uid', '-1').split()[0]) != os.getuid() or name in PROTECTED or name in self.KEEP_RUNNING \
                or ident[0] == os.getpid():
            return
        root = self.app_root(ident)
        if root != ident:
            info = proc_info(root[0])
            if not info or info[0] in PROTECTED or info[0] in self.KEEP_RUNNING:
                root = ident
            else:
                name = info[0]
        if name in self.QUIT_COMMANDS and have(self.QUIT_COMMANDS[name][0]):
            log('closed app still running, asking it to quit:', name)
            self.spawn(self.QUIT_COMMANDS[name])
            return False
        tree = [t for t in proc_tree(root) if proc_id(t[0]) == t and t[0] != os.getpid()]
        log('closed app still running, ending it:', name, 'and', len(tree) - 1, 'processes it started')
        for pid, _ in tree:
            try:
                os.kill(pid, signal.SIGTERM)
            except OSError:
                pass

        def force():
            for t in tree:
                if proc_id(t[0]) == t:
                    try:
                        os.kill(t[0], signal.SIGKILL)
                    except OSError:
                        pass
            return False
        GLib.timeout_add_seconds(4, force)
        return False

    def dock_click(self, key):
        ws = [w for w in self.win_list() if self.key_for(w) == key]
        if not ws:
            self.launch(key)
            return
        act = next((w for w in ws if w['xid'] == self.wins.active and not w['hidden']), None)
        if act and len(ws) == 1:
            self.wins.minimize(act['xid'])
        elif act:
            self.wins.activate(next(w for w in ws if w is not act)['xid'])  # cycle to the least recent one
        else:
            self.wins.activate(ws[-1]['xid'])

    # ---------- views
    def monitor_rect(self):
        disp = Gdk.Display.get_default()
        mon = disp.get_primary_monitor() or disp.get_monitor(0)
        return mon.get_geometry()

    def bg_rgba(self, win_id='desktop'):
        """The page background a view shows before it paints: the wallpaper's base under the desktop, panels elsewhere."""
        c = Gdk.RGBA()
        c.parse(self.palette()['bg' if win_id == 'desktop' else 'panel'])
        return c

    def page_uri(self, page, **q):
        q = {k: v for k, v in q.items() if v}
        return GLib.filename_to_uri(os.path.join(SHELL_DIR, page), None) + '?' + '&'.join(
            '%s=%s' % (k, GLib.uri_escape_string(str(v), None, True)) for k, v in q.items())

    def setup_view(self, view, win_id):
        view.set_background_color(self.bg_rgba(win_id))
        view.connect('decide-policy', self.on_policy)
        if not DEBUG:
            view.connect('context-menu', lambda *a: True)
        self.views[win_id] = view
        view.connect('load-changed', lambda v, ev: ev == WebKit2.LoadEvent.STARTED and self.ready.discard(win_id))

    def on_policy(self, view, decision, kind):
        """The views may only ever show Grimm's own pages: every page in them can talk to the shell, and the shell
        can run programs. Web and mail links open in the browser; anything else (other local files, other schemes,
        new windows) is refused."""
        if kind not in (WebKit2.PolicyDecisionType.NAVIGATION_ACTION, WebKit2.PolicyDecisionType.NEW_WINDOW_ACTION):
            return False
        uri = decision.get_navigation_action().get_request().get_uri() or ''
        if kind == WebKit2.PolicyDecisionType.NAVIGATION_ACTION and uri.startswith('file://'):
            try:
                path = GLib.filename_from_uri(uri.split('#', 1)[0].split('?', 1)[0])[0]
            except GLib.Error:
                path = ''
            if path and os.path.basename(path) in SHELL_PAGES and \
                    os.path.dirname(os.path.realpath(path)) == os.path.realpath(SHELL_DIR):
                return False  # one of ours: load it
        decision.ignore()
        if uri.split(':', 1)[0].lower() in ('http', 'https', 'mailto'):
            Gio.AppInfo.launch_default_for_uri(uri, None)
        else:
            log('refused to open', uri[:120])
        return True

    def build_desktop(self):
        ucm = WebKit2.UserContentManager()
        ucm.register_script_message_handler('grimm')
        ucm.connect('script-message-received::grimm', self.on_message)
        # One small web process for every Grimm page, with the smallest caches WebKit has.
        ctx_props = {}
        try:
            mps = WebKit2.MemoryPressureSettings.new()
            mps.set_memory_limit(160)  # MB; WebKit starts dropping caches well before this
            mps.set_conservative_threshold(0.3)
            mps.set_strict_threshold(0.5)
            ctx_props['memory_pressure_settings'] = mps
        except (AttributeError, TypeError):
            pass
        ctx = WebKit2.WebContext(**ctx_props)
        ctx.set_cache_model(WebKit2.CacheModel.DOCUMENT_VIEWER)
        view = WebKit2.WebView(web_context=ctx, user_content_manager=ucm)
        st = view.get_settings()
        # The pages talk to the shell only through the message bridge: they never read other files, open windows,
        # play media or reach the network (the pages' Content-Security-Policy blocks that too).
        st.set_allow_file_access_from_file_urls(False)
        st.set_allow_universal_access_from_file_urls(False)
        st.set_javascript_can_open_windows_automatically(False)
        st.set_enable_webgl(False)
        st.set_enable_webaudio(False)
        st.set_enable_page_cache(False)
        for name in ('enable_media', 'enable_media_stream', 'enable_mediasource', 'enable_webrtc', 'enable_encrypted_media',
                     'enable_html5_database', 'enable_html5_local_storage', 'enable_hyperlink_auditing', 'enable_dns_prefetching'):
            try:
                getattr(st, 'set_' + name)(False)
            except (AttributeError, TypeError):
                pass  # not in this WebKitGTK version
        st.set_enable_developer_extras(DEBUG)
        st.set_enable_write_console_messages_to_stdout(DEBUG)  # GRIMM_DEBUG=1: page errors go to the shell log
        # GPU compositing costs memory and is flaky on old integrated graphics; the shell
        # is mostly static, so CPU painting is the better default. GRIMM_GPU=1 turns it on.
        try:
            st.set_hardware_acceleration_policy(WebKit2.HardwareAccelerationPolicy.ALWAYS if os.environ.get('GRIMM_GPU')
                                                else WebKit2.HardwareAccelerationPolicy.NEVER)
        except Exception:
            pass
        self.setup_view(view, 'desktop')
        self.desk_view = view
        self.window_css()
        win = Gtk.Window(title='Grimm Desktop')
        win.get_style_context().add_class('grimm-desk')
        win.set_wmclass('grimm-desktop', 'Grimm')
        win.set_type_hint(Gdk.WindowTypeHint.DESKTOP)
        win.set_decorated(False)
        win.set_skip_taskbar_hint(True)
        win.set_skip_pager_hint(True)
        win.add(view)
        self.desk = win
        self.place_desktop()
        Gdk.Screen.get_default().connect('monitors-changed', lambda *a: (self.place_desktop(), self.apply_night(True),
                                                                            self.broadcast('settings', self.settings_state())))
        win.connect('delete-event', lambda *a: True)
        view.load_uri(self.page_uri(LAYOUT_PAGES.get(self.s.get('layout'), 'desktop.html'), win='desktop'))
        win.show_all()
        GLib.idle_add(self.set_struts)

    def place_desktop(self):
        r = self.monitor_rect()
        self.desk.move(r.x, r.y)
        self.desk.set_default_size(r.width, r.height)
        self.desk.resize(r.width, r.height)
        GLib.idle_add(self.set_struts)  # the strut spans the monitor's width

    def related_view(self, win_id):
        view = WebKit2.WebView.new_with_related_view(self.desk_view)  # same web process, same message handler
        self.setup_view(view, win_id)
        return view

    def build_overlay(self):
        win = Gtk.Window(title='Grimm')
        win.get_style_context().add_class('grimm-shell')
        win.set_wmclass('grimm-overlay', 'Grimm')
        win.set_decorated(False)
        win.set_keep_above(True)
        win.set_skip_taskbar_hint(True)
        win.set_skip_pager_hint(True)
        win.set_type_hint(Gdk.WindowTypeHint.DIALOG)
        win.connect('focus-out-event', self.on_overlay_blur)
        win.connect('delete-event', lambda *a: self.hide_overlay() or True)
        self.ov_view = self.related_view('overlay')
        win.add(self.ov_view)
        self.ov = win
        self.ov_view.load_uri(self.page_uri('overlay.html', win='overlay', panel='launcher'))
        self.ov_view.show()

    def overlay_rect(self, panel):
        r = self.monitor_rect()
        top_h, bottom_h = self.reserved()
        free = r.height - top_h - bottom_h
        if panel == 'overview':  # every open window, laid out side by side: the whole work area, in every layout
            return r.x, r.y + top_h, r.width, free
        if self.s.get('layout') in ('harbor', 'atlas'):  # the bar-and-dock layouts
            if panel == 'launcher':  # search in the middle of the screen, a little above centre (Atlas: Spotlight)
                w, h = (680, min(430, free - 2 * GAP)) if self.s['layout'] == 'atlas' else (640, min(480, free - 2 * GAP))
                return r.x + (r.width - w) // 2, r.y + top_h + max(GAP, free // 7), w, h
            if panel == 'apps':  # the app grid (Launchpad) fills the space between the menu bar and the dock
                return r.x, r.y + top_h, r.width, free  # (Openbox keeps a normal window off the struts anyway)
            if panel == 'clock':  # the clock's menu: calendar, notifications, to-do
                w, h = 360, min(600, free - 2 * GAP)
                return r.x + r.width - w - GAP, r.y + top_h + 6, w, h
            w, h = 340, min(HARBOR_CC_H + (HARBOR_MEDIA_H if self.media_now else 0), free - 2 * GAP)  # Control Centre (bento)
            return r.x + r.width - w - GAP, r.y + top_h + 6, w, h
        top = r.y + top_h  # just below the islands
        if panel == 'more':  # the dock's overflow: a small grid under its "+N" button
            n = max(1, len(getattr(self, 'ov_more', {}).get('keys', [])))
            cols = min(4, n)
            w, h = cols * 88 + 20, -(-n // cols) * 96 + 44
            x = max(r.x + GAP, min(r.x + self.ov_more['x'] - 24, r.x + r.width - w - GAP))
            return x, top, w, min(h, free - 2 * GAP)
        if panel == 'launcher':
            w, h = 560, min(540, free - 2 * GAP)
            return r.x + GAP, top, w, h
        w, h = 380, min(760, free - 2 * GAP)
        return r.x + r.width - w - GAP, top, w, h

    # ---------- desktop layouts (Grimm, Harbor, Atlas)
    def reserved(self):
        return LAYOUTS.get(self.s.get('layout'), LAYOUTS['grimm'])

    def set_struts(self):
        """Keep app windows off the layout's bars: a strut on the desktop window, which Openbox honours live."""
        if X is None or not getattr(self, 'desk', None) or not self.desk.get_window():
            return False
        top_h, bottom_h = self.reserved()
        r = self.monitor_rect()
        try:
            from Xlib import Xatom
            d = xdisplay.Display()
            w = d.create_resource_object('window', self.desk.get_window().get_xid())
            x0, x1 = r.x, r.x + r.width - 1
            w.change_property(d.intern_atom('_NET_WM_STRUT_PARTIAL'), Xatom.CARDINAL, 32,
                              [0, 0, top_h, bottom_h, 0, 0, 0, 0, x0, x1, x0, x1])
            w.change_property(d.intern_atom('_NET_WM_STRUT'), Xatom.CARDINAL, 32, [0, 0, top_h, bottom_h])
            d.flush()
            d.close()
        except Exception as e:
            log('struts', e)
        return False

    def layout_wall(self, new):
        """Each layout has its own wallpaper (LAYOUT_WALLS): switching brings it along, unless you picked another."""
        old = self.s.get('layout')
        if new != old and self.s['wall'] == LAYOUT_WALLS.get(old) and new in LAYOUT_WALLS:
            self.s['wall'] = LAYOUT_WALLS[new]  # layout_changed() recolours with it

    def layout_changed(self):
        self.hide_overlay()
        self.set_struts()
        if self.picom:  # window motion heads for the new layout's dock: restart picom with its config
            p, self.picom = self.picom, None
            p.send_signal(signal.SIGTERM)
            GLib.timeout_add(400, lambda: self.apply_effects() and False)
        page = LAYOUT_PAGES.get(self.s['layout'], 'desktop.html')
        self.desk_view.load_uri(self.page_uri(page, win='desktop'))
        self.look_changed()  # Atlas is graphite with its own window buttons; also moves the drop-down terminal

    def toggle_overlay(self, panel):
        if panel is None:
            self.hide_overlay()
            return
        if self.ov.get_visible() and self.ov_panel == panel:
            self.hide_overlay()
            return
        if not self.ov.get_visible() and panel == self.ov_last and time.monotonic() - self.ov_hidden_at < 0.35:
            return  # this click is what just closed it
        self.show_overlay(panel)

    def show_overlay(self, panel):
        x, y, w, h = self.overlay_rect(panel)
        self.ov_panel = self.ov_last = panel
        self.ov.resize(w, h)
        self.ov.move(x, y)
        r = self.monitor_rect()
        self.emit('overlay', 'geom', {'x': x - r.x, 'y': y - r.y, 'sw': r.width, 'sh': r.height})
        # build the page first, then map: the window grows out of its island (picom) with its content already
        # drawn, instead of an empty panel that fills in afterwards
        if panel == 'overview':
            self.emit('overlay', 'overview', {'w': w, 'h': h, 'items': self.overview_model(x, y)})
        if panel == 'more':
            want, model = getattr(self, 'ov_more', {}).get('keys', []), {it['key']: it for it in self.dock_model()}
            self.emit('overlay', 'more', [model[k] for k in want if k in model])
        self.emit('overlay', 'panel', panel)
        self.ov.show()
        self.ov.move(x, y)
        self.ov.present()
        gw = self.ov.get_window()
        if self.wins and isinstance(gw, GdkX11.X11Window):
            self.wins.activate(gw.get_xid())

    def overview_model(self, ox, oy):
        """Every app window for the overview: where it is now (relative to the overlay, so each card can fly from
        its window into the grid), its app icon, and a small picture of it. Minimised windows have no picture."""
        out = []
        for w in self.win_list():
            g = self.wins.geometry(w['xid']) if self.wins else None
            k = self.key_for(w)
            a = self.apps.get(k)
            item = {'xid': w['xid'], 'title': w['title'] or (a['name'] if a else ''), 'app': a['name'] if a else w['cls'],
                    'icon': a['icon'] if a else self.icon_uri(name=w['inst'] or w['cls']), 'hidden': w['hidden'],
                    'active': w['xid'] == self.wins.active, 'thumb': None}
            if g:
                item.update(x=g[0] - ox, y=g[1] - oy, w=g[2], h=g[3])
                if not w['hidden']:
                    item['thumb'] = self.win_thumb(w['xid'], g[2], g[3])
            out.append(item)
        return out

    def win_thumb(self, xid, w, h):
        """A small JPEG of a window's content, as a data URI. With the compositor on, a window's own picture is
        whole even where other windows cover it."""
        if w < 2 or h < 2:
            return None
        disp = Gdk.Display.get_default()
        disp.error_trap_push()
        try:
            gw = GdkX11.X11Window.foreign_new_for_display(disp, xid)
            pb = Gdk.pixbuf_get_from_window(gw, 0, 0, w, h) if gw else None
            if not pb:
                return None
            sc = min(1.0, 560 / max(w, h))
            if sc < 1:
                pb = pb.scale_simple(max(1, round(w * sc)), max(1, round(h * sc)), 2)  # BILINEAR
            ok, buf = pb.save_to_bufferv('jpeg', ['quality'], ['80'])
            return 'data:image/jpeg;base64,' + GLib.base64_encode(buf) if ok else None
        except Exception as e:
            log('window picture failed:', e)
            return None
        finally:
            disp.error_trap_pop_ignored()

    def cmd_win_activate(self, a, done, win):
        xid = a.get('xid')
        if self.wins and any(w['xid'] == xid for w in self.win_list()):
            self.hide_overlay()
            self.wins.activate(xid)

    def cmd_win_close(self, a, done, win):
        xid = a.get('xid')
        if self.wins and any(w['xid'] == xid for w in self.win_list()):
            self.wins.close(xid)

    def hide_overlay(self):
        if self.ov.get_visible():
            self.ov_hidden_at = time.monotonic()
            self.ov.hide()
        self.ov_panel = None

    def on_overlay_blur(self, *_):
        if self.ov_panel:
            GLib.idle_add(self.hide_overlay)
        return False

    def open_builtin(self, name, section=None):
        if name not in BUILTINS:
            raise ValueError('No such app')
        if not (isinstance(section, str) and re.fullmatch(r'[a-z]{1,20}', section)):
            section = None  # a page name like "wifi", nothing else reaches the page
        if name in self.bwins:
            self.bwins[name].present()
            if section:
                self.emit(name, 'section', section)
            return
        title, ico, (w, h) = BUILTINS[name]
        win = Gtk.Window(title=title)
        win.get_style_context().add_class('grimm-shell')
        win.set_wmclass('grimm-' + name, 'Grimm')
        win.set_icon_name(ico)
        r = self.monitor_rect()
        win.set_default_size(min(w, r.width - DOCK_W - 2 * GAP), min(h, r.height - sum(self.reserved()) - 2 * GAP))
        win.set_position(Gtk.WindowPosition.CENTER)
        view = self.related_view(name)
        win.add(view)
        view.load_uri(self.page_uri('app.html', app=name, win=name, section=section))
        win.connect('destroy', lambda *a: self._builtin_closed(name))
        self.bwins[name] = win
        win.show_all()

    def _builtin_closed(self, name):
        if name == 'welcome' and not os.path.exists(os.path.join(CONF_DIR, 'welcome-done')):
            self.cmd_welcome_done(None, None, None)  # closing it counts as "not now": it stays in the launcher
        self.bwins.pop(name, None)
        self.views.pop(name, None)
        self.ready.discard(name)

    # ---------- JS bridge
    def js(self, win_id, code):
        view = self.views.get(win_id)
        if view is None:
            return
        try:
            view.evaluate_javascript(code, -1, None, None, None, None, None)
        except (AttributeError, TypeError):
            view.run_javascript(code, None, None, None)

    def emit(self, win_id, name, data):
        if win_id in self.ready:
            self.js(win_id, '__grimm.event(%s,%s)' % (json.dumps(name), json.dumps(data)))

    def broadcast(self, name, data):
        code = '__grimm.event(%s,%s)' % (json.dumps(name), json.dumps(data))
        for w in list(self.ready):
            self.js(w, code)

    def reply(self, win_id, mid, ok, data=None):
        self.js(win_id, '__grimm.reply(%s,%s,%s)' % (json.dumps(mid), json.dumps(bool(ok)), json.dumps(data)))

    def on_message(self, _ucm, res):
        try:
            v = res.get_js_value() if hasattr(res, 'get_js_value') else res
            msg = json.loads(v.to_string())
        except Exception as e:
            log('bad message:', e)
            return
        if not isinstance(msg, dict):
            return
        win_id, mid, cmd, args = msg.get('win'), msg.get('id'), msg.get('cmd', ''), msg.get('args') or {}
        if not isinstance(cmd, str) or not isinstance(args, dict):
            log('bad message from', win_id)
            return
        fn = getattr(self, 'cmd_' + cmd.replace('.', '_'), None)

        def done(ok, data=None):
            self.reply(win_id, mid, ok, data)
        if fn is None:
            done(False, 'Unknown command: ' + cmd)
            return
        try:
            r = fn(args, done, win_id)
            if r is not ASYNC:
                done(True, r)
        except Exception as e:
            if DEBUG:
                traceback.print_exc()
            done(False, str(e))

    # ---------- commands from the pages
    def cmd_hello(self, a, done, win):
        self.ready.add(win)
        return {'settings': self.settings_state(), 'apps': self.apps_public(), 'dock': self.dock_model(),
                'title': self.active_title(), 'net': self.net, 'volume': self.volume, 'battery': self.battery,
                'bright': self.bright, 'covered': self.covered, 'updates': self.updates, 'media': self.media_now,
                'user': self.user_name(), 'version': VERSION}

    def cmd_settings_set(self, a, done, win):
        k, v = a.get('k'), a.get('v')
        if k not in SETTING_KEYS or not isinstance(v, SETTING_KEYS[k]):
            raise ValueError('Bad setting')
        if k in SETTING_CHOICES and v not in SETTING_CHOICES[k] and not (k == 'wall' and self.wall_ok(v)):
            raise ValueError('Bad value for ' + k)
        if k == 'layout':
            self.layout_wall(v)
        if k == 'widget':  # keep the parts in their fixed order, drop anything unknown
            v = ','.join(p for p in WIDGET_PARTS if p in v.split(','))
        self.s[k] = v[:80] if isinstance(v, str) else v
        if k == 'night':
            self.apply_night()
        if k in ('mode', 'color', 'wall'):
            self._last_light = self.light_now()
            self.look_changed()
        if k == 'calm':
            self.apply_app_theme(self.palette())  # GTK apps calm down too
        if k == 'dnd':
            self.apply_dnd()
        if k == 'effects':
            self.apply_effects()
        if k == 'layout':
            GLib.idle_add(lambda: self.layout_changed() and False)
        self.save_settings()

    def cmd_apps_all(self, a, done, win):
        return self.apps_public()

    def cmd_apps_launch(self, a, done, win):
        self.launch(a.get('key', ''))

    def cmd_dock_click(self, a, done, win):
        self.dock_click(a.get('key', ''))

    def cmd_pin(self, a, done, win):
        k, on = a.get('key', ''), bool(a.get('on'))
        p = [x for x in self.s['pinned'] if x != k]
        if on and k in self.apps:
            p.append(k)
        self.s['pinned'] = p
        self.save_settings()
        self.broadcast('dock', self.dock_model())

    def cmd_pin_move(self, a, done, win):
        visible = [k for k in self.s['pinned'] if k in self.apps]
        k, d = a.get('key'), int(a.get('dir', 0))
        if k in visible:
            i = visible.index(k)
            j = max(0, min(len(visible) - 1, i + d))
            visible[i], visible[j] = visible[j], visible[i]
            hidden = [x for x in self.s['pinned'] if x not in self.apps]
            self.s['pinned'] = visible + hidden  # keep pins for apps that are not installed yet
            self.save_settings()
            self.broadcast('dock', self.dock_model())

    def cmd_overlay(self, a, done, win):
        if a.get('panel') == 'more':  # the dock's "+N": which apps did not fit, and where its button is
            keys, x = a.get('keys'), a.get('x')
            if not isinstance(keys, list) or not keys or not isinstance(x, int):
                raise ValueError('Bad dock overflow')
            keys = [k for k in keys[:40] if isinstance(k, str) and len(k) < 300]
            self.ov_more = {'keys': keys, 'x': x}
        GLib.idle_add(lambda: self.toggle_overlay(a.get('panel')) and False)

    def cmd_builtin_open(self, a, done, win):
        self.open_builtin(a.get('name', ''), a.get('section'))

    def cmd_stats(self, a, done, win):
        return self.stats(bool(a.get('procs')))

    def cmd_about(self, a, done, win):
        return self.about()

    def cmd_notes_get(self, a, done, win):
        try:
            with open(os.path.join(CONF_DIR, 'notes.txt'), encoding='utf-8') as f:
                return f.read()
        except OSError:
            return ''

    def cmd_notes_set(self, a, done, win):
        os.makedirs(CONF_DIR, exist_ok=True)
        tmp = os.path.join(CONF_DIR, 'notes.txt.tmp')
        with open(tmp, 'w', encoding='utf-8') as f:
            f.write(str(a.get('text', ''))[:1000000])
        os.replace(tmp, os.path.join(CONF_DIR, 'notes.txt'))

    def cmd_todos_get(self, a, done, win):
        return load_json('todos.json', [])

    def cmd_todos_set(self, a, done, win):
        items = [{'t': str(i.get('t', ''))[:200], 'd': bool(i.get('d'))} for i in (a.get('items') or [])[:200]]
        save_json('todos.json', items)

    def cmd_apps_install(self, a, done, win):
        name = a.get('name')
        if name not in ('discord', 'vscode', 'spotify'):
            raise ValueError('Unknown app')
        self.terminal('/usr/lib/grimm/grimm-get-app ' + name)

    def cmd_power(self, a, done, win):
        act = a.get('action')
        cmds = {'lock': ['/usr/lib/grimm/grimm-lock'], 'logout': ['openbox', '--exit'], 'suspend': ['systemctl', 'suspend'],
                'reboot': ['systemctl', 'reboot'], 'shutdown': ['systemctl', 'poweroff']}
        if act not in cmds:
            raise ValueError('Unknown action')
        subprocess.Popen(cmds[act], start_new_session=True)

    def cmd_shell_reload(self, a, done, win):
        GLib.timeout_add(100, lambda: self.quit(EXIT_RELOAD))

    # ---------- network (NetworkManager through nmcli)
    def run(self, argv, cb):
        """Run a command without blocking the UI; cb(exit_code, output)."""
        try:
            lau = Gio.SubprocessLauncher.new(Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_MERGE)
            lau.setenv('LC_ALL', 'C.UTF-8', True)  # English output, but names keep their emoji and accents (plain C turns them into ?)
            p = lau.spawnv(argv)
        except GLib.Error as e:
            cb(127, e.message)
            return

        def fin(proc, res):
            try:
                _, out, _ = proc.communicate_utf8_finish(res)
            except GLib.Error as e:
                out = e.message
            cb(proc.get_exit_status() if proc.get_if_exited() else 1, out or '')
        p.communicate_utf8_async(None, None, fin)

    def start_net_monitor(self):
        if not have('nmcli'):
            return
        self.refresh_net()
        try:
            self.nm_proc = Gio.Subprocess.new(['nmcli', 'monitor'], Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE)
            self.nm_stream = Gio.DataInputStream.new(self.nm_proc.get_stdout_pipe())
            self.nm_stream.read_line_async(GLib.PRIORITY_LOW, None, self._nm_line)
        except GLib.Error as e:
            log('nmcli monitor failed:', e.message)

    def _nm_line(self, stream, res):
        try:
            line, _ = stream.read_line_finish_utf8(res)
        except GLib.Error:
            line = None
        if line is None:
            return  # nmcli exited
        if not self.net_timer:
            self.net_timer = GLib.timeout_add(700, self._net_tick)
        stream.read_line_async(GLib.PRIORITY_LOW, None, self._nm_line)

    def _net_tick(self):
        self.net_timer = 0
        self.refresh_net()
        return False

    def refresh_net(self, then=None):
        def got_radio(code, out):
            wifi_on = out.strip().startswith('enabled')
            self.run(['nmcli', '-t', '-f', 'TYPE,STATE,CONNECTION', 'device'], lambda c, o: got_dev(wifi_on, c, o))

        def got_dev(wifi_on, code, out):
            state, name = 'none', ''
            for line in out.splitlines():
                f = nm_split(line)
                if len(f) < 3 or not f[1].startswith('connected'):
                    continue
                if f[0] == 'wifi':
                    state, name = 'wifi', f[2]
                    break
                if f[0] in ('ethernet', 'gsm', 'bt') and state == 'none':
                    state, name = 'wired', f[2]
            if state == 'wifi':
                self.run(['nmcli', '-t', '-f', 'IN-USE,SIGNAL', 'device', 'wifi', 'list', '--rescan', 'no'],
                         lambda c, o: finish(wifi_on, state, name, next((int(nm_split(l)[1] or 0) for l in o.splitlines() if l.startswith('*')), 0)))
            else:
                finish(wifi_on, state, name, 0)

        def finish(wifi_on, state, name, signal_):
            net = {'available': True, 'wifiOn': wifi_on, 'state': state, 'name': name, 'signal': signal_}
            if net != self.net:
                self.net = net
                self.broadcast('net', net)
            if then:
                then(net)
        self.run(['nmcli', 'radio', 'wifi'], got_radio)

    def cmd_net_status(self, a, done, win):
        if not have('nmcli'):
            return {'available': False}
        self.refresh_net(lambda n: done(True, n))
        return ASYNC

    def cmd_net_scan(self, a, done, win):
        def got(code, out):
            if code != 0:
                done(False, out.strip() or 'Scan failed')
                return
            best = {}
            for line in out.splitlines():
                f = nm_split(line)
                if len(f) < 4 or not f[1]:
                    continue
                n = {'ssid': f[1], 'signal': int(f[2] or 0), 'secure': bool(f[3] and f[3] != '--'), 'inUse': f[0] == '*'}
                o = best.get(n['ssid'])
                if not o or n['inUse'] or (n['signal'] > o['signal'] and not o['inUse']):
                    best[n['ssid']] = n

            def got_known(code2, out2):
                known = {nm_split(l)[0] for l in out2.splitlines() if l.endswith(':802-11-wireless')}
                nets = sorted(best.values(), key=lambda n: (not n['inUse'], -n['signal']))
                for n in nets:
                    n['known'] = n['ssid'] in known
                done(True, nets[:40])
            self.run(['nmcli', '-t', '-f', 'NAME,TYPE', 'connection', 'show'], got_known)
        self.run(['nmcli', '-t', '-f', 'IN-USE,SSID,SIGNAL,SECURITY', 'device', 'wifi', 'list', '--rescan', 'auto'], got)
        return ASYNC

    def cmd_net_connect(self, a, done, win):
        ssid, pw = str(a.get('ssid', '')), str(a.get('password', ''))
        argv = ['nmcli', 'device', 'wifi', 'connect', ssid] + (['password', pw] if pw else [])
        self.run(argv, lambda c, o: (done(True) if c == 0 else done(False, (o.strip().splitlines() or ['Failed'])[-1].replace('Error: ', '')), self.refresh_net()))
        return ASYNC

    def cmd_net_disconnect(self, a, done, win):
        self.run(['nmcli', 'connection', 'down', 'id', str(a.get('name', ''))], lambda c, o: (done(c == 0, o.strip()), self.refresh_net()))
        return ASYNC

    def cmd_net_radio(self, a, done, win):
        self.run(['nmcli', 'radio', 'wifi', 'on' if a.get('on') else 'off'], lambda c, o: (done(c == 0, o.strip()), self.refresh_net()))
        return ASYNC

    # ---------- your own wallpaper: scaled once to the screen and saved as a JPEG, so it is as cheap as the built-in ones
    # ---------- your own wallpapers: copied in once (scaled to at most 2560 px, with a thumbnail), then one click away
    def wall_file(self, w):
        if w == 'custom':  # "Your picture" before 0.9.7
            return os.path.join(CONF_DIR, 'wall-custom.jpg')
        if USER_WALL.fullmatch(w or ''):
            return os.path.join(user_wall_dir(), w + '.jpg')
        return os.path.normpath(os.path.join(SHELL_DIR, '..', 'walls', w + '.jpg'))

    def wall_ok(self, w):
        return isinstance(w, str) and (w in WALLS or bool(USER_WALL.fullmatch(w)) and os.path.exists(self.wall_file(w)))

    def user_walls(self):
        """Your pictures, oldest first: [{id, thumb}] for Settings."""
        d, items = user_wall_dir(), []
        try:
            names = os.listdir(d)
        except OSError:
            return []
        for n in names:
            if n.endswith('.jpg') and USER_WALL.fullmatch(n[:-4]):
                items.append((os.path.getmtime(os.path.join(d, n)), n[:-4]))
        out = []
        for _, wid in sorted(items):
            thumb = os.path.join(d, wid + '-thumb.jpg')
            out.append({'id': wid, 'thumb': GLib.filename_to_uri(thumb if os.path.exists(thumb) else os.path.join(d, wid + '.jpg'), None)})
        return out

    def import_wall(self, path):
        """Copy a picture into your wallpapers; returns its id (the same picture twice is kept once)."""
        from gi.repository import GdkPixbuf
        with open(path, 'rb') as f:
            wid = 'u-' + hashlib.sha1(f.read()).hexdigest()[:10]
        d = user_wall_dir()
        if os.path.exists(os.path.join(d, wid + '.jpg')):
            return wid
        pb = GdkPixbuf.Pixbuf.new_from_file(path)
        pb = pb.apply_embedded_orientation() or pb
        w, h = pb.get_width(), pb.get_height()
        sc = min(1.0, 2560 / max(w, h))
        if sc < 1:
            pb = pb.scale_simple(max(1, round(w * sc)), max(1, round(h * sc)), GdkPixbuf.InterpType.BILINEAR)
            w, h = pb.get_width(), pb.get_height()
        os.makedirs(d, exist_ok=True)
        tsc = max(300 / w, 200 / h)  # the thumbnail: 300x200, cropped from the middle
        tw, th = max(300, round(w * tsc)), max(200, round(h * tsc))
        pb.scale_simple(tw, th, GdkPixbuf.InterpType.BILINEAR).new_subpixbuf((tw - 300) // 2, (th - 200) // 2, 300, 200) \
          .savev(os.path.join(d, wid + '-thumb.jpg'), 'jpeg', ['quality'], ['82'])
        pb.savev(os.path.join(d, wid + '.jpg.tmp'), 'jpeg', ['quality'], ['88'])
        os.replace(os.path.join(d, wid + '.jpg.tmp'), os.path.join(d, wid + '.jpg'))
        return wid

    def import_old_custom_wall(self):
        """0.9.7: the one "Your picture" becomes the first of your wallpapers."""
        old = os.path.join(CONF_DIR, 'wall-custom.jpg')
        if not os.path.exists(old):
            return
        try:
            wid = self.import_wall(old)
        except Exception as e:
            log('could not move your picture into your wallpapers:', e)
            return
        if self.s['wall'] == 'custom':
            self.s['wall'] = wid
            save_json('settings.json', self.s)
        os.unlink(old)

    def cmd_wall_add(self, a, done, win):
        parent = self.bwins.get(win)
        dlg = Gtk.FileChooserNative.new('Add wallpapers', parent, Gtk.FileChooserAction.OPEN, 'Add', 'Cancel')
        dlg.set_select_multiple(True)
        f = Gtk.FileFilter()
        f.set_name('Pictures')
        for m in ('image/jpeg', 'image/png', 'image/webp'):
            f.add_mime_type(m)
        dlg.add_filter(f)
        pics = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES)
        if pics:
            dlg.set_current_folder(pics)

        def resp(d, r):
            paths = d.get_filenames() if r == Gtk.ResponseType.ACCEPT else []
            d.destroy()
            if not paths:
                done(False, 'cancelled')
                return
            added, bad = [], 0
            for path in paths[:50]:
                try:
                    added.append(self.import_wall(path))
                except Exception as e:
                    log('could not add wallpaper', path, e)
                    bad += 1
            if not added:
                done(False, 'Could not use %s.' % ('that picture' if len(paths) == 1 else 'those pictures'))
                return
            self.s['wall'] = added[-1]  # the last one you added goes on the desktop
            self.look_changed()  # its own colour may change the whole palette
            self.save_settings()
            done(True, {'added': len(added), 'failed': bad})
        dlg.connect('response', resp)
        self._wall_dlg = dlg  # keep a reference while it is open
        dlg.show()
        return ASYNC

    def cmd_wall_remove(self, a, done, win):
        wid = a.get('id')
        if not isinstance(wid, str) or not USER_WALL.fullmatch(wid):
            raise ValueError('No such wallpaper')
        for n in (wid + '.jpg', wid + '-thumb.jpg'):
            try:
                os.unlink(os.path.join(user_wall_dir(), n))
            except OSError:
                pass
        if self.s['wall'] == wid:
            self.s['wall'] = LAYOUT_WALLS.get(self.s.get('layout'), 'eclipse')
            self.look_changed()
        self.save_settings()

    # ---------- welcome screen
    def cmd_welcome_done(self, a, done, win):
        os.makedirs(CONF_DIR, exist_ok=True)
        with open(os.path.join(CONF_DIR, 'welcome-done'), 'w') as f:
            f.write(time.strftime('%Y-%m-%d %H:%M\n'))
        if 'welcome' in self.bwins:
            GLib.idle_add(lambda: self.bwins.get('welcome') and self.bwins['welcome'].destroy() and False)

    # ---------- Move in (grimm-move backups)
    def move_roots(self):
        user = pwd.getpwuid(os.getuid()).pw_name
        roots = []
        for base in ('/media/' + user, '/run/media/' + user, '/media', '/mnt'):
            try:
                roots += [os.path.join(base, d) for d in os.listdir(base)]
            except OSError:
                pass
        return [r for r in roots if os.path.ismount(r)] + [os.path.expanduser('~')]

    def cmd_move_find(self, a, done, win):
        found = []
        for root in self.move_roots():
            try:
                names = os.listdir(root)
            except OSError:
                continue
            for n in names:
                if n.startswith('grimm-move-'):
                    try:
                        with open(os.path.join(root, n, 'manifest.json'), encoding='utf-8') as f:
                            m = json.load(f)
                    except (OSError, ValueError):
                        m = None
                    if m:
                        found.append({'dir': os.path.join(root, n), 'host': m.get('host', '?'), 'os': m.get('os', ''),
                                      'date': m.get('date', '')[:10], 'bytes': m.get('bytes', 0), 'wifi': bool(m.get('wifi')),
                                      'drive': 'your home folder' if root == os.path.expanduser('~') else os.path.basename(root)})
        moved = load_json('moved-in.json', None)
        drives = [os.path.basename(r) for r in self.move_roots()[:-1]]
        return {'backups': sorted(found, key=lambda b: b['date'], reverse=True), 'drives': drives,
                'movedFrom': moved and {'host': moved.get('host'), 'date': (moved.get('date') or '')[:10]}}

    def cmd_move_mount(self, a, done, win):
        """Mount drives that are plugged in but not mounted yet (an internal data disk, say). Asks for the password when needed."""
        def got(code, out):
            try:
                devs = json.loads(out).get('blockdevices', [])
            except ValueError:
                done(True, 0)
                return
            todo = []

            def walk(ds):
                for d in ds:
                    if d.get('fstype') in ('ntfs', 'ntfs3', 'exfat', 'vfat', 'ext4', 'btrfs', 'xfs') and not d.get('mountpoint') \
                            and d.get('type') == 'part':
                        todo.append(d['path'])
                    walk(d.get('children') or [])
            walk(devs)

            def step(i=0):
                if i >= len(todo):
                    done(True, len(todo))
                    return
                self.run(['udisksctl', 'mount', '-b', todo[i]], lambda c, o: step(i + 1))
            step()
        self.run(['lsblk', '-J', '-o', 'PATH,FSTYPE,MOUNTPOINT,TYPE'], got)
        return ASYNC

    def cmd_move_import(self, a, done, win):
        d = str(a.get('dir', ''))
        if not os.path.isfile(os.path.join(d, 'manifest.json')):
            raise ValueError('That backup is not there any more. Is the drive still plugged in?')
        self.terminal('grimm-move import ' + shlex.quote(d))

    def cmd_move_tool(self, a, done, win):
        """Put a copy of grimm-move on a drive, to run on the old computer."""
        drive = str(a.get('drive', ''))
        root = next((r for r in self.move_roots()[:-1] if os.path.basename(r) == drive), None)
        if not root:
            raise ValueError('Plug in a USB drive first.')
        src = GLib.find_program_in_path('grimm-move') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../bin/grimm-move')
        with open(src, 'rb') as f:
            data = f.read()
        with open(os.path.join(root, 'grimm-move'), 'wb') as f:
            f.write(data)
        return os.path.join(root, 'grimm-move')

    # ---------- web apps: any site as a launcher entry (a .desktop file in ~/.local/share/applications)
    def web_dir(self):
        return os.path.join(GLib.get_user_data_dir(), 'applications')

    def cmd_webapps_list(self, a, done, win):
        return sorted(({'key': k, 'name': v['name'], 'icon': v['icon'], 'url': v['info'].get_string('X-Grimm-Url') or ''}
                       for k, v in self.apps.items() if k.startswith(WEB_PREFIX) and v['info']), key=lambda x: x['name'].lower())

    def cmd_webapps_add(self, a, done, win):
        name = ' '.join(str(a.get('name', '')).split())[:40]
        url = str(a.get('url', '')).strip()
        if url and '://' not in url:
            url = 'https://' + url
        if not name or not re.match(r'^https?://[^\s"\'`$\\]+$', url) or len(url) > 500:
            raise ValueError('Give it a name and a web address like example.com')
        slug = re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-') or 'app'
        icon = slug if self.theme.has_icon(slug) else 'web-browser'
        exec_url = url.replace('%', '%%')  # % is special in desktop-file Exec lines
        os.makedirs(self.web_dir(), exist_ok=True)
        path = os.path.join(self.web_dir(), WEB_PREFIX + slug + '.desktop')
        with open(path + '.tmp', 'w', encoding='utf-8') as f:
            f.write('[Desktop Entry]\nType=Application\nName=%s\nComment=Opens %s in your browser\nExec=xdg-open "%s"\n'
                    'Icon=%s\nCategories=Network;X-Grimm-Web;\nX-Grimm-Url=%s\n' % (name, url, exec_url, icon, url))
        os.replace(path + '.tmp', path)
        self._rescan()  # right away, so the launcher and this page see it now
        return {'key': WEB_PREFIX + slug + '.desktop'}

    def cmd_webapps_remove(self, a, done, win):
        key = str(a.get('key', ''))
        if not re.match(r'^' + WEB_PREFIX + r'[a-z0-9-]+\.desktop$', key):
            raise ValueError('Not a web app')
        try:
            os.unlink(os.path.join(self.web_dir(), key))
        except FileNotFoundError:
            pass
        self.s['pinned'] = [k for k in self.s['pinned'] if k != key]
        self.save_settings()
        self._rescan()

    # ---------- launcher actions
    def cmd_clip_copy(self, a, done, win):
        cb = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD)
        cb.set_text(str(a.get('text', ''))[:10000], -1)
        cb.store()

    def cmd_run(self, a, done, win):
        cmd = str(a.get('cmd', '')).strip()
        if not cmd:
            raise ValueError('Type a command after >')
        # keep the window open afterwards so the output can be read
        self.terminal('sh -c ' + shlex.quote(cmd + '; echo; echo "[finished, press Enter to close]"; read _'))

    def cmd_web_search(self, a, done, win):
        q = str(a.get('q', '')).strip()
        if q:
            Gio.AppInfo.launch_default_for_uri('https://duckduckgo.com/?q=' + GLib.uri_escape_string(q, None, True), None)

    # ---------- End task (System Monitor)
    def cmd_proc_end(self, a, done, win):
        name = str(a.get('name', ''))
        if not name or name in PROTECTED:
            raise ValueError('Grimm OS will not end ' + (name or 'that') + ': the session needs it.')
        me, uid, n = os.getpid(), os.getuid(), 0
        for pid in os.listdir('/proc'):
            if not pid.isdigit() or int(pid) == me:
                continue
            try:
                with open('/proc/%s/status' % pid) as f:
                    st = dict(l.split(':', 1) for l in f if ':' in l)
            except OSError:
                continue
            if st.get('Name', '').strip() == name and int(st.get('Uid', '-1').split()[0]) == uid:
                try:
                    os.kill(int(pid), signal.SIGTERM)
                    n += 1
                except OSError:
                    pass
        if not n:
            raise ValueError('Nothing to end: it is not running as you.')
        return n

    # ---------- screen brightness (brightnessctl, which goes through logind: no root needed)
    def read_bright(self, then=None):
        if not have('brightnessctl'):
            return

        def got(code, out):
            b = {'available': False}
            for line in out.splitlines():
                f = line.split(',')  # name,class,value,percent,max
                if len(f) >= 5 and f[1] == 'backlight':
                    try:
                        b = {'available': True, 'pct': int(f[3].rstrip('%'))}
                    except ValueError:
                        pass
                    break
            if b != self.bright:
                self.bright = b
                self.broadcast('bright', b)
            if then:
                then(b)
        self.run(['brightnessctl', '-m', '-c', 'backlight', 'info'], got)

    def set_bright(self, pct, then=None, osd=False):
        pct = max(5, min(100, int(pct)))  # never all the way to a black screen

        def fin(code, out):
            self.read_bright(lambda b: (osd and b.get('available') and self.osd('Brightness', b['pct'], 'display-brightness'),
                                        then and then(b)))
        self.run(['brightnessctl', '-q', '-c', 'backlight', 'set', '%d%%' % pct], fin)

    def step_bright(self, delta):
        self.read_bright(lambda b: b.get('available') and self.set_bright(b['pct'] + delta, osd=True))

    def cmd_bright_get(self, a, done, win):
        if not have('brightnessctl'):
            return {'available': False}
        self.read_bright(lambda b: done(True, b))
        return ASYNC

    def cmd_bright_set(self, a, done, win):
        self.set_bright(float(a.get('pct', 50)), lambda b: done(True, b))
        return ASYNC

    # ---------- power profiles (power-profiles-daemon)
    def cmd_profile_get(self, a, done, win):
        if not have('powerprofilesctl'):
            return {'available': False}

        def got(code, out):
            opts, cur = [], ''
            for line in out.splitlines():
                m = re.match(r'^(\*?)\s*([a-z-]+):\s*$', line)
                if m:
                    opts.append(m.group(2))
                    if m.group(1):
                        cur = m.group(2)
            order = ['power-saver', 'balanced', 'performance']
            opts.sort(key=lambda o: order.index(o) if o in order else 9)
            done(True, {'available': code == 0 and bool(opts), 'current': cur, 'options': opts})
        self.run(['powerprofilesctl', 'list'], got)
        return ASYNC

    def cmd_profile_set(self, a, done, win):
        name = a.get('name')
        if name not in ('power-saver', 'balanced', 'performance'):
            raise ValueError('Unknown power mode')
        self.run(['powerprofilesctl', 'set', name], lambda c, o: done(c == 0, o.strip() or None))
        return ASYNC

    # ---------- Bluetooth (bluetoothctl)
    def bt_devices(self, which, then):
        def got(code, out):
            devs = {}
            for line in out.splitlines():
                f = line.strip().split(' ', 2)
                if len(f) >= 2 and f[0] == 'Device' and MAC_RE.match(f[1]):
                    name = f[2] if len(f) > 2 else f[1]
                    devs[f[1]] = name
            then(devs)
        self.run(['bluetoothctl', 'devices'] + ([which] if which else []), got)

    def cmd_bt_status(self, a, done, win):
        if not have('bluetoothctl'):
            return {'available': False}

        def got_show(code, out):
            if 'Controller' not in out:
                done(True, {'available': False})
                return
            powered = bool(re.search(r'Powered:\s*yes', out))
            self.bt_devices('Paired', lambda paired: self.bt_devices('Connected', lambda conn: done(True, {
                'available': True, 'powered': powered,
                'devices': sorted(({'mac': m, 'name': n, 'connected': m in conn} for m, n in paired.items()),
                                  key=lambda d: (not d['connected'], d['name'].lower()))})))
        self.run(['bluetoothctl', 'show'], got_show)
        return ASYNC

    def cmd_bt_power(self, a, done, win):
        def fin(code, out):
            ok = 'succeeded' in out or code == 0
            if not ok and a.get('on') and 'Blocked' in out and have('rfkill'):  # the Fn key or Wi-Fi switch turned it off
                self.run(['rfkill', 'unblock', 'bluetooth'], lambda c, o: self.run(['bluetoothctl', 'power', 'on'], lambda c2, o2: done(
                    'succeeded' in o2 or c2 == 0, None if c2 == 0 else 'Bluetooth is switched off in hardware (check the Fn key).')))
                return
            done(ok, None if ok else (out.strip().splitlines() or ['Failed'])[-1])
        self.run(['bluetoothctl', 'power', 'on' if a.get('on') else 'off'], fin)
        return ASYNC

    def cmd_bt_scan(self, a, done, win):
        def fin(code, out):
            self.bt_devices('Paired', lambda paired: self.bt_devices('', lambda every: done(True, sorted(
                ({'mac': m, 'name': n} for m, n in every.items()
                 if m not in paired and n.replace('-', ':').upper() != m),  # skip devices with no name
                key=lambda d: d['name'].lower()))))
        self.run(['bluetoothctl', '--timeout', '8', 'scan', 'on'], fin)
        return ASYNC

    def bt_mac(self, a):
        mac = str(a.get('mac', '')).upper()
        if not MAC_RE.match(mac):
            raise ValueError('Bad device address')
        return mac

    def bt_steps(self, steps, done):
        """Run bluetoothctl commands one after another; stop at the first that fails."""
        if not steps:
            done(True)
            return

        def fin(code, out):
            if code != 0 and 'already' not in out.lower():
                lines = [l for l in out.strip().splitlines() if l.strip()]
                done(False, (lines or ['Failed'])[-1].replace('Failed to ', 'Could not '))
                return
            self.bt_steps(steps[1:], done)
        self.run(['bluetoothctl', '--timeout', '25'] + steps[0], fin)

    def cmd_bt_connect(self, a, done, win):
        mac = self.bt_mac(a)
        steps = [['connect', mac]] if a.get('paired') else [['pair', mac], ['trust', mac], ['connect', mac]]
        self.bt_steps(steps, lambda ok, err=None: done(ok, err))
        return ASYNC

    def cmd_bt_disconnect(self, a, done, win):
        self.bt_steps([['disconnect', self.bt_mac(a)]], lambda ok, err=None: done(ok, err))
        return ASYNC

    def cmd_bt_forget(self, a, done, win):
        self.bt_steps([['remove', self.bt_mac(a)]], lambda ok, err=None: done(ok, err))
        return ASYNC

    # ---------- updates (lists are refreshed daily by apt's own timer; this only reads them)
    def check_updates(self, then=None):
        if LIVE or not have('apt'):
            if then:
                then(self.updates)
            return

        def got(code, out):
            names = list(dict.fromkeys(l.split('/', 1)[0] for l in out.splitlines() if '[upgradable from' in l))  # amd64 + i386 = once
            self.updates = {'available': True, 'count': len(names), 'names': names[:60]}
            self.broadcast('updates', self.updates)
            if names and not self.updates_told:
                self.updates_told = True
                self.notify('%d update%s available' % (len(names), '' if len(names) == 1 else 's'),
                            'Open Grimm Settings → Updates to install them.', 'low', 'software-update-available')
            if then:
                then(self.updates)
        self.run(['apt', 'list', '--upgradable'], got)

    def cmd_updates_get(self, a, done, win):
        self.check_updates(lambda u: done(True, u))
        return ASYNC

    def cmd_updates_install(self, a, done, win):
        if LIVE:
            raise ValueError('Install Grimm OS first: the live system cannot keep updates.')
        self.terminal('/usr/lib/grimm/grimm-update')

    # ---------- notification history (dunst)
    def cmd_notifs_get(self, a, done, win):
        if not have('dunstctl'):
            return []

        def got(code, out):
            try:
                rows = json.loads(out)['data'][0]
            except (ValueError, KeyError, IndexError, TypeError):
                done(True, [])
                return
            now = time.clock_gettime(time.CLOCK_BOOTTIME) * 1e6  # dunst stamps with the boot clock, in µs
            val = lambda r, k: (r.get(k) or {}).get('data', '')
            items = []
            for r in rows:
                if val(r, 'appname') == 'Grimm OSD':
                    continue
                items.append({'app': val(r, 'appname'), 'summary': re.sub(r'<[^>]+>', '', str(val(r, 'summary'))),
                              'body': re.sub(r'<[^>]+>', '', str(val(r, 'body')))[:200],
                              'ago': max(0, int((now - (val(r, 'timestamp') or now)) / 1e6))})
                if len(items) >= 8:
                    break
            done(True, items)
        self.run(['dunstctl', 'history'], got)
        return ASYNC

    def cmd_notifs_clear(self, a, done, win):
        self.run(['dunstctl', 'history-clear'], lambda c, o: done(c == 0, o.strip() or None))
        return ASYNC

    # ---------- sound (PipeWire through wpctl)
    def read_volume(self):
        v = {'available': False}
        if have('wpctl'):
            try:
                out = subprocess.run(['wpctl', 'get-volume', '@DEFAULT_AUDIO_SINK@'], capture_output=True, text=True, timeout=2).stdout
                if out.startswith('Volume:'):
                    v = {'available': True, 'level': float(out.split()[1]), 'muted': '[MUTED]' in out}
            except (OSError, ValueError, subprocess.SubprocessError):
                pass
        if v != self.volume:
            self.volume = v
            self.broadcast('volume', v)
        return v

    def set_volume(self, *args):
        if have('wpctl'):
            subprocess.run(['wpctl'] + list(args), timeout=2)
        return self.read_volume()

    def cmd_vol_get(self, a, done, win):
        return self.read_volume()

    def cmd_vol_set(self, a, done, win):
        v = max(0.0, min(1.0, float(a.get('v', 0))))
        return self.set_volume('set-volume', '-l', '1.0', '@DEFAULT_AUDIO_SINK@', '%.2f' % v)

    def cmd_vol_mute(self, a, done, win):
        return self.set_volume('set-mute', '@DEFAULT_AUDIO_SINK@', 'toggle')

    # ---------- system info
    def read_battery(self):
        """The battery level, and whether the laptop is on its charger. 'charging' means plugged in: a battery that is
        kept at its limit reports "Not charging" (Dell at 100%, ThinkPads at their threshold) while the charger runs
        the laptop, so the mains supply's own 'online' decides, and the battery's status only when there is none."""
        base = '/sys/class/power_supply'
        level, status, mains = None, '', None
        try:
            names = sorted(os.listdir(base))
        except OSError:
            names = []
        for n in names:
            p = os.path.join(base, n)
            try:
                with open(os.path.join(p, 'type')) as f:
                    kind = f.read().strip()
                if kind == 'Mains' or (kind == 'USB' and os.path.exists(os.path.join(p, 'online'))):
                    with open(os.path.join(p, 'online')) as f:
                        mains = bool(mains) or f.read().strip() == '1'
                elif kind == 'Battery' and level is None:
                    with open(os.path.join(p, 'capacity')) as f:
                        level = int(f.read().strip())
                    with open(os.path.join(p, 'status')) as f:
                        status = f.read().strip()
            except (OSError, ValueError):
                continue
        if level is None:
            return {'level': None}
        plugged = mains if mains is not None else status in ('Charging', 'Full', 'Not charging')
        return {'level': level, 'charging': bool(plugged), 'filling': status == 'Charging'}

    @staticmethod
    def battery_health():
        """How much charge the battery holds now, compared with when it was new."""
        base = '/sys/class/power_supply'

        def num(p, *names):
            for n in names:
                try:
                    with open(os.path.join(p, n)) as f:
                        return int(f.read().strip())
                except (OSError, ValueError):
                    continue
            return None
        try:
            for n in sorted(os.listdir(base)):
                p = os.path.join(base, n)
                try:
                    with open(os.path.join(p, 'type')) as f:
                        if f.read().strip() != 'Battery':
                            continue
                except OSError:
                    continue
                full, design = num(p, 'energy_full', 'charge_full'), num(p, 'energy_full_design', 'charge_full_design')
                if full and design:
                    return {'pct': min(100, round(full * 100 / design)), 'cycles': num(p, 'cycle_count') or None}
        except OSError:
            pass
        return None

    def cpu_percent(self):
        with open('/proc/stat') as f:
            v = [int(x) for x in f.readline().split()[1:9]]
        idle, total = v[3] + v[4], sum(v)
        prev, self.cpu_prev = self.cpu_prev, (idle, total)
        if not prev or total == prev[1]:
            return 0.0
        return round(100.0 * (1 - (idle - prev[0]) / (total - prev[1])), 1)

    def stats(self, procs=False):
        m = meminfo()
        st = os.statvfs('/')
        dt, df = st.f_blocks * st.f_frsize // 1024, st.f_bfree * st.f_frsize // 1024
        with open('/proc/uptime') as f:
            up = float(f.read().split()[0])
        out = {'cpu': self.cpu_percent(), 'cores': os.cpu_count(),
               'mem': {'total': m.get('MemTotal', 0), 'used': m.get('MemTotal', 0) - m.get('MemAvailable', 0)},
               'swap': {'total': m.get('SwapTotal', 0), 'used': m.get('SwapTotal', 0) - m.get('SwapFree', 0)},
               'disk': {'total': dt, 'used': dt - df, 'pct': (dt - df) * 100.0 / dt if dt else 0},
               'uptime': up, 'load': ['%.2f' % x for x in os.getloadavg()]}
        if procs:
            out['procs'], out['shellKb'] = self.top_procs()
            out['batHealth'] = self.battery_health()
        return out

    def top_procs(self, n=8):
        groups, parent, rss = {}, {}, {}
        for pid in os.listdir('/proc'):
            if not pid.isdigit():
                continue
            name, kb, ppid, puid = None, 0, 0, -1
            try:
                with open('/proc/%s/status' % pid) as f:
                    for line in f:
                        if line.startswith('Name:'):
                            name = line.split(None, 1)[1].strip()
                        elif line.startswith('PPid:'):
                            ppid = int(line.split()[1])
                        elif line.startswith('VmRSS:'):
                            kb = int(line.split()[1])
                        elif line.startswith('Uid:'):
                            puid = int(line.split()[1])
            except (OSError, ValueError, IndexError):
                continue
            parent[int(pid)], rss[int(pid)] = ppid, kb
            if kb and name:
                g = groups.setdefault(name, [0, 0, False])
                g[0] += kb
                g[1] += 1
                g[2] = g[2] or puid == os.getuid()
        me, shell = os.getpid(), 0
        for pid, kb in rss.items():  # this process plus its WebKit children
            p, hops = pid, 0
            while p and p != me and hops < 8:
                p, hops = parent.get(p, 0), hops + 1
            if p == me:
                shell += self.pss_kb(pid, kb)
        top = sorted(groups.items(), key=lambda x: -x[1][0])[:n]
        return [{'name': k, 'kb': v[0], 'n': v[1], 'end': v[2] and k not in PROTECTED} for k, v in top], shell

    @staticmethod
    def pss_kb(pid, fallback):
        """Proportional memory: shared libraries are split between the processes using them."""
        try:
            with open('/proc/%d/smaps_rollup' % pid) as f:
                for line in f:
                    if line.startswith('Pss:'):
                        return int(line.split()[1])
        except (OSError, ValueError):
            pass
        return fallback

    def about(self):
        osr = {}
        try:
            with open('/etc/os-release') as f:
                for line in f:
                    if '=' in line:
                        k, v = line.rstrip('\n').split('=', 1)
                        osr[k] = v.strip('"')
        except OSError:
            pass
        cpu = ''
        try:
            with open('/proc/cpuinfo') as f:
                cpu = next((l.split(':', 1)[1].strip() for l in f if l.startswith('model name')), '')
        except OSError:
            pass
        st = os.statvfs('/')
        return {'os': osr.get('PRETTY_NAME', 'Grimm OS'), 'version': VERSION, 'kernel': os.uname().release,
                'cpu': cpu or os.uname().machine, 'cores': os.cpu_count(), 'memKb': self.mem_total,
                'diskKb': st.f_blocks * st.f_frsize // 1024, 'host': socket.gethostname(), 'live': LIVE,
                'batHealth': self.battery_health()}

    def user_name(self):
        try:
            pw = pwd.getpwuid(os.getuid())
            return (pw.pw_gecos.split(',')[0] or pw.pw_name).strip()
        except KeyError:
            return 'Grimm'

    # ---------- grimmctl socket (keyboard shortcuts)
    def start_socket(self):
        if os.environ.get('XDG_RUNTIME_DIR'):
            os.makedirs(RUNTIME, exist_ok=True)  # the session's own private folder (/run/user/UID)
        else:
            # no session folder: a private one of our own in /tmp, never one somebody else made first
            try:
                os.mkdir(RUNTIME, 0o700)
            except FileExistsError:
                pass
            st = os.lstat(RUNTIME)
            if not stat.S_ISDIR(st.st_mode) or st.st_uid != os.getuid() or st.st_mode & 0o077:
                log('grimmctl is off:', RUNTIME, 'is not a private folder of this user')
                return
        try:
            s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            s.settimeout(0.5)
            s.connect(SOCK)
            s.close()
            log('another Grimm shell is already running')
            sys.exit(0)
        except OSError:
            pass
        try:
            os.unlink(SOCK)
        except FileNotFoundError:
            pass
        self.srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        mask = os.umask(0o177)  # the socket exists only as rw------- (no moment with looser rights)
        try:
            self.srv.bind(SOCK)
        finally:
            os.umask(mask)
        os.chmod(SOCK, 0o600)
        self.srv.listen(4)
        self.srv.setblocking(False)
        GLib.io_add_watch(self.srv.fileno(), GLib.PRIORITY_DEFAULT, GLib.IO_IN, self._on_conn)

    def _on_conn(self, *_):
        try:
            c, _ = self.srv.accept()
            c.settimeout(0.5)
            line = c.recv(256).decode('utf-8', 'replace').strip()
            c.close()
        except OSError:
            return True
        try:
            self.ctl(line.split())
        except Exception as e:
            log('ctl failed:', line, e)
        return True

    def ctl(self, words):
        if not words:
            return
        cmd = words[0]
        if cmd in ('launcher', 'dash', 'apps', 'overview'):  # apps: Atlas's app grid; overview: every open window
            self.toggle_overlay(cmd)
        elif cmd == 'open' and len(words) > 1:
            self.open_builtin(words[1], words[2] if len(words) > 2 else None)
        elif cmd == 'volume' and len(words) > 1:
            arg = {'up': ['set-volume', '-l', '1.0', '@DEFAULT_AUDIO_SINK@', '5%+'],
                   'down': ['set-volume', '@DEFAULT_AUDIO_SINK@', '5%-'],
                   'mute': ['set-mute', '@DEFAULT_AUDIO_SINK@', 'toggle']}.get(words[1])
            if arg:
                v = self.set_volume(*arg)
                if v.get('available'):
                    pct = 0 if v['muted'] else round(v['level'] * 100)
                    self.osd('Muted' if v['muted'] else 'Volume', pct,
                             'audio-volume-muted' if v['muted'] or not pct else 'audio-volume-high')
        elif cmd == 'bright' and len(words) > 1:
            step = {'up': 5, 'down': -5}.get(words[1])
            if step:
                self.step_bright(step)
        elif cmd == 'updates':
            self.check_updates()
        elif cmd == 'dnd':
            self.s['dnd'] = not self.s['dnd']
            self.apply_dnd()
            self.save_settings()
            if not self.s['dnd']:
                self.notify('Do Not Disturb is off', '', 'low', 'notifications')
        elif cmd == 'layout' and len(words) > 1 and words[1] in LAYOUTS:
            if self.s.get('layout') != words[1]:
                self.layout_wall(words[1])
                self.s['layout'] = words[1]
                self.save_settings()
                self.layout_changed()
        elif cmd == 'reload':
            self.quit(EXIT_RELOAD)
        elif cmd == 'quit':
            self.quit(0)

    def quit(self, code):
        self.exit_code = code
        Gtk.main_quit()
        return False

    def cleanup(self):
        try:
            os.unlink(SOCK)
        except OSError:
            pass
        if getattr(self, 'nm_proc', None):
            self.nm_proc.force_exit()
        if getattr(self, 'picom', None):
            self.picom.send_signal(signal.SIGTERM)


def main():
    Gtk.init(sys.argv)
    shell = Shell()
    GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, signal.SIGTERM, shell.quit, 0)
    GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, signal.SIGINT, shell.quit, 0)
    try:
        Gtk.main()
    finally:
        shell.cleanup()
    sys.exit(shell.exit_code)


if __name__ == '__main__':
    main()
