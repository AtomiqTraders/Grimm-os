# A tiny MPRIS player for testing the island: plays "Moonlight Drive" by "The Test Band"; PlayPause toggles, Next changes track.
import sys
from gi.repository import Gio, GLib
XML = '''<node><interface name="org.mpris.MediaPlayer2"><method name="Raise"/><property name="Identity" type="s" access="read"/>
<property name="DesktopEntry" type="s" access="read"/></interface>
<interface name="org.mpris.MediaPlayer2.Player"><method name="PlayPause"/><method name="Next"/><method name="Previous"/>
<property name="PlaybackStatus" type="s" access="read"/><property name="Metadata" type="a{sv}" access="read"/>
<property name="CanGoNext" type="b" access="read"/><property name="CanGoPrevious" type="b" access="read"/></interface></node>'''
tracks = [('Second Light', 'Aurora Choir'), ('Moonlight Drive', 'The Test Band')]
st = {'status': 'Playing', 'i': 0}
def meta():
    t, a = tracks[st['i']]
    return {'xesam:title': GLib.Variant('s', t), 'xesam:artist': GLib.Variant('as', [a]), 'mpris:trackid': GLib.Variant('o', '/t/%d' % st['i'])}
def props(iface):
    if iface.endswith('Player'):
        return {'PlaybackStatus': GLib.Variant('s', st['status']), 'Metadata': GLib.Variant('a{sv}', meta()),
                'CanGoNext': GLib.Variant('b', True), 'CanGoPrevious': GLib.Variant('b', True)}
    return {'Identity': GLib.Variant('s', 'Music'), 'DesktopEntry': GLib.Variant('s', 'mpv')}
node = Gio.DBusNodeInfo.new_for_xml(XML)
def changed(conn):
    conn.emit_signal(None, '/org/mpris/MediaPlayer2', 'org.freedesktop.DBus.Properties', 'PropertiesChanged',
                     GLib.Variant('(sa{sv}as)', ('org.mpris.MediaPlayer2.Player', props('Player'), [])))
def call(conn, sender, path, iface, method, params, inv):
    if method == 'PlayPause': st['status'] = 'Paused' if st['status'] == 'Playing' else 'Playing'
    elif method in ('Next', 'Previous'): st['i'] = 1 - st['i']
    print('called', method, '->', st, flush=True)
    inv.return_value(None); changed(conn)
def get(conn, sender, path, iface, name): return props(iface)[name]
def acquired(conn, name):
    for i in node.interfaces:
        conn.register_object('/org/mpris/MediaPlayer2', i, call, get, None)
Gio.bus_own_name(Gio.BusType.SESSION, 'org.mpris.MediaPlayer2.grimmtest', 0, acquired, None, None)
GLib.MainLoop().run()
