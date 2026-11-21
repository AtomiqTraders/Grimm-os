"""Grimm 'Corona' colour system.

One source colour (picked from the wallpaper, or chosen by the user) becomes a full tonal palette for
the shell, the apps, window borders, notifications and the terminal. Works in OKLCH: perceptual
lightness, chroma and hue, so tones are evenly spaced the way Material 3's HCT tones are.
No dependencies; the shell calls this only when the wallpaper or a colour setting changes.
"""
import math

# Fixed colours the user can pick instead of "from the wallpaper": name -> (hue, chroma) in OKLCH.
PRESETS = {
    'violet': (300.0, 0.15), 'blue': (262.0, 0.15), 'teal': (195.0, 0.11), 'green': (155.0, 0.14),
    'amber': (70.0, 0.15), 'red': (22.0, 0.16), 'pink': (350.0, 0.15),
}
DEFAULT_SOURCE = PRESETS['violet']  # Grimm's own colour, used when a wallpaper has no real colour (the eclipse)
# The bundled wallpapers ship with a hand-picked colour each (like macOS): chosen for their mood, and so the six
# looks differ. Your own pictures get theirs picked by source_from_file().
WALL_SOURCES = {'eclipse': (300.0, 0.15), 'nebula': (52.0, 0.14), 'starlake': (262.0, 0.10),
                'beacon': (240.0, 0.13), 'fjord': (225.0, 0.08), 'lake': (250.0, 0.13), 'mist': (192.0, 0.08),
                'pines': (200.0, 0.05), 'dusk': (285.0, 0.09)}


# ---------------------------------------------------------------- colour maths (sRGB <-> OKLab <-> OKLCH)
def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _gam(c):
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def rgb_to_oklch(r, g, b):
    """sRGB components 0..1 -> (L 0..1, C, h degrees)."""
    r, g, b = _lin(r), _lin(g), _lin(b)
    l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s
    a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
    bb = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
    return L, math.hypot(a, bb), math.degrees(math.atan2(bb, a)) % 360


def _oklch_to_lin_rgb(L, C, h):
    a, b = C * math.cos(math.radians(h)), C * math.sin(math.radians(h))
    l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
    return (4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
            -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
            -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)


def oklch_to_hex(L, C, h):
    """OKLCH -> '#rrggbb'. Colours outside sRGB keep their lightness and hue and lose chroma until they fit."""
    L = min(max(L, 0.0), 1.0)
    lo, hi = 0.0, max(C, 0.0)
    rgb = _oklch_to_lin_rgb(L, hi, h)
    if not all(-1e-4 <= c <= 1 + 1e-4 for c in rgb):
        for _ in range(24):  # binary search for the largest chroma that is still displayable
            mid = (lo + hi) / 2
            if all(-1e-4 <= c <= 1 + 1e-4 for c in _oklch_to_lin_rgb(L, mid, h)):
                lo = mid
            else:
                hi = mid
        rgb = _oklch_to_lin_rgb(L, lo, h)
    return '#%02x%02x%02x' % tuple(round(min(max(_gam(min(max(c, 0.0), 1.0)), 0.0), 1.0) * 255) for c in rgb)


def hex_to_oklch(hx):
    hx = hx.lstrip('#')
    return rgb_to_oklch(*(int(hx[i:i + 2], 16) / 255 for i in (0, 2, 4)))


# ---------------------------------------------------------------- picking a source colour from a picture
def source_from_pixels(pixels):
    """pixels: iterable of (r, g, b) 0..255. Returns (hue, chroma) of the most prominent real colour,
    or None for a picture with no real colour (black-and-white photos, the eclipse).

    Scored like Material's colour scorer: each hue family (10 degree bins, smoothed with its neighbours)
    gets 0.7 x its share of the picture plus a bonus for vivid chroma, so a few bright city lights beat a
    large dull sky. Families under 0.15% of the picture are ignored; the winner's exact hue is the
    circular mean of its pixels."""
    cnt, csum, samples, n = [0] * 36, [0.0] * 36, [], 0
    for r, g, b in pixels:
        n += 1
        L, C, h = rgb_to_oklch(r / 255, g / 255, b / 255)
        if C < 0.04 or L < 0.18 or L > 0.97:
            continue
        i = int(h // 10) % 36
        cnt[i] += 1
        csum[i] += C
        samples.append((h, C))
    if not n or not samples:
        return None
    best, best_score = None, None
    for i in range(36):
        share = (cnt[i - 1] * 0.5 + cnt[i] + cnt[(i + 1) % 36] * 0.5) / n * 100
        if cnt[i] == 0 or share < 0.15:
            continue
        hct_chroma = csum[i] / cnt[i] * 440  # OKLCH chroma -> roughly Material's HCT chroma
        score = 0.7 * share + (hct_chroma - 48) * (0.3 if hct_chroma > 48 else 0.1)
        if best_score is None or score > best_score:
            best, best_score = i, score
    if best is None:
        return None
    centre = best * 10 + 5
    sx = sy = cs = k = 0.0
    for h, C in samples:
        if min(abs(h - centre), 360 - abs(h - centre)) <= 20:
            sx += math.cos(math.radians(h)) * C
            sy += math.sin(math.radians(h)) * C
            cs += C
            k += 1
    return math.degrees(math.atan2(sy, sx)) % 360, min(max(cs / k, 0.06), 0.18)


def source_from_file(path, gdkpixbuf):
    """Read a picture with GdkPixbuf (passed in, so this module needs no GTK) and pick its colour.
    Sampled with nearest-neighbour, not averaged: small bright details (city lights) keep their colour."""
    pb = gdkpixbuf.Pixbuf.new_from_file(path)
    sw = 160
    sh = max(1, round(pb.get_height() * sw / pb.get_width()))
    pb = pb.scale_simple(sw, sh, gdkpixbuf.InterpType.NEAREST)
    w, h, n, rs = pb.get_width(), pb.get_height(), pb.get_n_channels(), pb.get_rowstride()
    data = pb.get_pixels()
    return source_from_pixels((data[y * rs + x * n], data[y * rs + x * n + 1], data[y * rs + x * n + 2])
                              for y in range(h) for x in range(w))


# ---------------------------------------------------------------- the scheme
def scheme(hue, chroma, light):
    """All the colours the UI uses, as '#rrggbb'. Surfaces carry a faint tint of the hue; the accent is
    pastel on dark (Material tone ~80) and deep on light (tone ~40). accent2 sits 45 degrees round the
    colour wheel for gradients: the 'corona'."""
    t = lambda L, C, h=hue: oklch_to_hex(L, C, h)
    tint = min(chroma * 0.16, 0.022)
    ac = min(max(chroma, 0.09), 0.16)
    h2 = (hue + 45) % 360
    if not light:
        p = {
            'bg': t(0.145, tint), 'panel': t(0.185, tint), 'panel2': t(0.225, tint * 1.1), 'panel3': t(0.27, tint * 1.2),
            'line': t(0.325, tint * 1.3), 'text': t(0.94, 0.012), 'muted': t(0.74, min(tint * 1.6, 0.035)),
            'accent': t(0.80, ac), 'accent2': t(0.78, ac, h2), 'ink': t(0.24, min(ac * 0.5, 0.07)),
            'container': t(0.34, min(ac * 0.6, 0.09)), 'oncontainer': t(0.92, min(ac * 0.4, 0.06)),
            'good': oklch_to_hex(0.80, 0.14, 152), 'warn': oklch_to_hex(0.84, 0.13, 80), 'bad': oklch_to_hex(0.72, 0.17, 22),
            # the illustrated wallpaper
            'sky1': t(0.11, tint), 'sky2': t(0.30, tint * 2.4), 'ridge': t(0.22, tint * 1.4), 'mtn': t(0.12, tint),
            'snow': t(0.90, 0.04), 'ring': t(0.96, 0.03), 'disc': t(0.09, tint), 'cloud': t(0.36, tint * 1.6),
        }
    else:
        p = {
            'bg': t(0.955, tint * 0.8), 'panel': t(0.99, tint * 0.35), 'panel2': t(0.955, tint * 0.75), 'panel3': t(0.925, tint),
            'line': t(0.87, tint * 1.1), 'text': t(0.22, min(tint * 1.2, 0.03)), 'muted': t(0.47, min(tint * 1.6, 0.04)),
            'accent': t(0.52, min(ac + 0.02, 0.18)), 'accent2': t(0.56, min(ac + 0.02, 0.18), h2), 'ink': t(0.99, 0.01),
            'container': t(0.90, min(ac * 0.45, 0.07)), 'oncontainer': t(0.30, min(ac * 0.7, 0.1)),
            'good': oklch_to_hex(0.55, 0.13, 152), 'warn': oklch_to_hex(0.60, 0.13, 70), 'bad': oklch_to_hex(0.55, 0.18, 22),
            'sky1': t(0.84, tint * 2), 'sky2': t(0.97, tint), 'ridge': t(0.74, tint * 2), 'mtn': t(0.45, tint * 2.4),
            'snow': t(1.0, 0), 'ring': t(1.0, 0), 'disc': t(0.80, tint * 2), 'cloud': t(1.0, 0),
        }
    p['light'] = light
    p['hue'] = round(hue, 1)
    return p


def graphite(light):
    """Harbor's colours: neutral greys with one solid blue accent, the same in every wallpaper. Same keys as
    scheme(); accent2 equals accent, so the gradients Grimm draws from the two become plain colour."""
    if not light:
        p = {'bg': '#1c1c1e', 'panel': '#242426', 'panel2': '#2c2c2e', 'panel3': '#3a3a3c', 'line': '#48484a',
             'text': '#f5f5f7', 'muted': '#a1a1a6', 'accent': '#0a84ff', 'accent2': '#0a84ff', 'ink': '#ffffff',
             'container': '#1d3554', 'oncontainer': '#d4e6ff', 'good': '#30d158', 'warn': '#ffd60a', 'bad': '#ff453a',
             'sky1': '#141416', 'sky2': '#3a3a3e', 'ridge': '#2a2a2e', 'mtn': '#161618', 'snow': '#e6e6ea',
             'ring': '#f2f2f5', 'disc': '#101012', 'cloud': '#4a4a4f'}
    else:
        p = {'bg': '#ececee', 'panel': '#fbfbfd', 'panel2': '#f2f2f4', 'panel3': '#e5e5ea', 'line': '#d1d1d6',
             'text': '#1d1d1f', 'muted': '#6e6e73', 'accent': '#007aff', 'accent2': '#007aff', 'ink': '#ffffff',
             'container': '#d8e9ff', 'oncontainer': '#003b80', 'good': '#28a745', 'warn': '#c98a00', 'bad': '#ff3b30',
             'sky1': '#c9c9cf', 'sky2': '#f5f5f7', 'ridge': '#b4b4bb', 'mtn': '#6a6a72', 'snow': '#ffffff',
             'ring': '#ffffff', 'disc': '#c4c4ca', 'cloud': '#ffffff'}
    p['light'] = light
    p['hue'] = 255.0
    return p
