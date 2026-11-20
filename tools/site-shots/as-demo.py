# Runs the Grimm shell as a generic demo user, with demo apps and idle-level CPU and RAM readings,
# for the website's screenshots. Started by capture.sh; never part of the OS.
import sys, os, pwd, runpy, socket, builtins, io, time
HERE = os.path.dirname(os.path.abspath(__file__))
D = os.path.normpath(os.path.join(HERE, '..', '..', 'src', 'grimm-desktop'))
sys.path.insert(0, D + '/usr/lib/grimm')
real = pwd.getpwuid(os.getuid())
pwd.getpwuid = lambda uid: pwd.struct_passwd(('alex', 'x', real.pw_uid, real.pw_gid, 'Alex', real.pw_dir, '/bin/bash'))
socket.gethostname = lambda: 'grimm-laptop'
from gi.repository import GLib
GLib.get_system_data_dirs = lambda: [HERE + '/apps']
_open = builtins.open
def demo_open(path, *a, **k):
    # idle Grimm on a 4 GB laptop: ~2% CPU, ~0.9 GB of 3.7 GB in use
    if path == '/proc/meminfo':
        return io.StringIO('MemTotal: 3878000 kB\nMemFree: 2400000 kB\nMemAvailable: 2960000 kB\nSwapTotal: 1939000 kB\nSwapFree: 1939000 kB\n')
    if path == '/proc/stat':
        t = int(time.monotonic() * 400)
        busy = t * 2 // 100
        return io.StringIO('cpu  %d 0 %d %d 0 0 0 0 0 0\n' % (busy * 3 // 4, busy // 4, t - busy))
    return _open(path, *a, **k)
builtins.open = demo_open
runpy.run_path(D + '/usr/lib/grimm/grimm-shell.py', run_name='__main__')
