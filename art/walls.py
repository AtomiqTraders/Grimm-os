# Pre-render the three wallpapers as JPEGs for Performance Mode (cheap to repaint).
import subprocess
C = {
 'dark':  dict(sky1='#040409', sky2='#2b2a38', ridge='#1b1b25', mtn='#0b0b11', snow='#cfcfdc', ring='#f3f1ff', disc='#040407', cloud='#3a3948'),
 'cyber': dict(sky1='#080528', sky2='#451a74', ridge='#151a52', mtn='#090b26', snow='#29e0ff', ring='#ff9fd0', disc='#12063a', cloud='#3a2a7a'),
 'light': dict(sky1='#c9cedb', sky2='#f5f6fa', ridge='#a3a7b8', mtn='#474a59', snow='#ffffff', ring='#ffffff', disc='#b4b8c8', cloud='#ffffff'),
}
def city(c):
    seed = 7
    def rnd():
        nonlocal seed
        seed = (seed * 16807) % 2147483647
        return seed / 2147483647
    B = [[0,560,90],[90,480,70],[160,600,110],[270,420,80],[350,540,100],[450,360,60],[510,500,120],[630,440,70],[700,580,90],[790,330,70],[860,520,110],[970,400,80],[1050,560,100],[1150,460,70],[1220,340,90],[1310,540,110],[1420,470,80],[1500,580,100]]
    out = []
    for i, (x, y, w) in enumerate(B):
        out.append('<rect x="%d" y="%d" width="%d" height="%d" fill="%s"/>' % (x, y, w - 4, 900 - y, c['mtn'] if i % 2 else c['ridge']))
        for n in range(4):
            out.append('<rect x="%d" y="%d" width="8" height="5" fill="%s" opacity=".8"/>' % (x + 8 + int(rnd() * (w - 28)), y + 16 + int(rnd() * 220), c['snow'] if n % 2 else c['ring']))
    return ''.join(out)
def mountains(c):
    return ('<polygon fill="{ridge}" points="0,620 180,540 340,600 520,470 700,560 900,430 1100,560 1300,480 1480,570 1600,520 1600,900 0,900"/>'
            '<polygon fill="{mtn}" points="300,900 560,640 660,560 730,440 810,350 880,450 960,520 1060,640 1250,780 1420,900"/>'
            '<g fill="{snow}"><polygon points="810,350 778,424 800,410 790,474 830,430 852,484 860,430 880,450"/><polygon opacity=".55" points="730,440 700,524 742,490 722,566 772,500"/><polygon opacity=".4" points="960,520 950,580 990,560 1010,620 1040,618"/></g>'
            '<polygon fill="{disc}" points="880,900 1010,760 1080,702 1132,690 1180,740 1270,800 1400,900"/>'
            '<path fill="{disc}" d="M1108,694 L1116,652 Q1122,636 1128,652 L1138,694 Z"/><circle fill="{disc}" cx="1122" cy="638" r="7"/>').format(**c)
for name, c in C.items():
    svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" width="1920" height="1080">'
           '<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{sky1}"/><stop offset="1" stop-color="{sky2}"/></linearGradient>'
           '<radialGradient id="g"><stop offset=".5" stop-color="{ring}" stop-opacity=".3"/><stop offset="1" stop-color="{ring}" stop-opacity="0"/></radialGradient></defs>'
           '<rect width="1600" height="900" fill="url(#s)"/><circle cx="790" cy="300" r="290" fill="url(#g)"/>'
           '<circle cx="790" cy="300" r="150" fill="{disc}" stroke="{ring}" stroke-width="5"/>'
           '<g fill="{cloud}" opacity=".35"><ellipse cx="260" cy="430" rx="300" ry="46"/><ellipse cx="1320" cy="380" rx="340" ry="52"/><ellipse cx="1050" cy="610" rx="420" ry="40"/><ellipse cx="420" cy="650" rx="380" ry="36"/></g>').format(**c)
    svg += city(c) if name == 'cyber' else mountains(c)
    svg += '</svg>'
    open('wall-%s.svg' % name, 'w').write(svg)
    subprocess.run(['rsvg-convert', '-w', '1920', '-h', '1080', 'wall-%s.svg' % name, '-o', 'wall-%s.png' % name], check=True)
    subprocess.run(['convert', 'wall-%s.png' % name, '-quality', '86', '-sampling-factor', '4:2:0', '-strip',
                    '/home/claude/grimm-build/src/grimm-desktop/usr/share/grimm/shell/wall-%s.jpg' % name], check=True)
