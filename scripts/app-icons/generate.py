#!/usr/bin/env python3
"""
App icons people can pick: the Somos "S" on the classic blue tile, a dark one, and a
recognizable item for each of ten sports. One drawing per icon, written out as:

  web/static/icons/<id>.svg                 rounded tile, for the web favicon and the pickers
  ios .../AppIcon-<id>.appiconset/icon.png  1024 px full-bleed (iOS rounds it)
  android res/mipmap-*/ic_icon_<id>_bg.png  adaptive-icon background layer
  android res/mipmap-*/ic_icon_<id>_fg.png  the S alone (also the monochrome layer)
  android res/mipmap-anydpi-v26/ic_icon_<id>.xml

Run from the repo root:  python3 scripts/app-icons/generate.py
PNGs are rendered on macOS by rasterize.swift (AppKit draws SVG).
"""
import json, math, os, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERE = os.path.dirname(os.path.abspath(__file__))

# The Somos "S" from the brand kit, centred on (256, 256) in a 512 tile.
S_PATH = None
with open(os.path.join(ROOT, 'web/static/favicon.svg')) as f:
    import re
    S_PATH = re.findall(r'<path d="([^"]+)"', f.read())[-1]

NAVY = '#16235C'
WHITE = '#FFFFFF'


def stripes(color, opacity):
    pts = []
    for k in range(9):
        x = -706.2 + k * 154.7
        pts.append(f'<polygon points="{x:.1f},{606.2 + k*72.1:.1f} {x+46.4:.1f},{627.9 + k*72.1:.1f} {-47.8 + k*154.7:.1f},{-684.6 + k*72.1:.1f} {-94.2 + k*154.7:.1f},{-706.2 + k*72.1:.1f}"/>')
    return f'<g fill="{color}" fill-opacity="{opacity}">' + ''.join(pts) + '</g>'


def stitches(curve, color):
    """A ball's seam: the curve plus short V stitches along it (baseball, softball)."""
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = curve
    out = [f'<path d="M{x0} {y0} C{x1} {y1} {x2} {y2} {x3} {y3}" fill="none" stroke="{color}" stroke-width="7"/>']
    n = 13
    for i in range(1, n):
        t = i / n
        bx = (1-t)**3*x0 + 3*(1-t)**2*t*x1 + 3*(1-t)*t**2*x2 + t**3*x3
        by = (1-t)**3*y0 + 3*(1-t)**2*t*y1 + 3*(1-t)*t**2*y2 + t**3*y3
        dx = 3*(1-t)**2*(x1-x0) + 6*(1-t)*t*(x2-x1) + 3*t**2*(x3-x2)
        dy = 3*(1-t)**2*(y1-y0) + 6*(1-t)*t*(y2-y1) + 3*t**2*(y3-y2)
        L = math.hypot(dx, dy)
        ux, uy = dx / L, dy / L  # along the seam
        nx, ny = -uy, ux  # across it
        for side in (1, -1):
            ax, ay = bx + side * nx * 16, by + side * ny * 16
            cx, cy = ax + ux * 9, ay + uy * 9
            out.append(f'<line x1="{bx:.1f}" y1="{by:.1f}" x2="{cx:.1f}" y2="{cy:.1f}" stroke="{color}" stroke-width="5" stroke-linecap="round"/>')
    return ''.join(out)


def mirror(curve):
    return [(512 - x, y) for x, y in curve]


SEAM = [(52, -20), (150, 150), (150, 362), (52, 532)]  # stays clear of the S

ICONS = [
    # id, label, background art, S colour
    ('classic', 'Classic', f'<rect width="512" height="512" fill="#3B5BFF"/>{stripes("#fff", 0.16)}', WHITE),
    ('night', 'Night', f'<rect width="512" height="512" fill="#0D1233"/>{stripes("#3B5BFF", 0.35)}', WHITE),
    ('soccer', 'Soccer', '<rect width="512" height="512" fill="#2B9A47"/>'
        + ''.join(f'<rect x="{x}" y="0" width="64" height="512" fill="#33A852"/>' for x in range(0, 512, 128))
        + '<g fill="none" stroke="#fff" stroke-width="10" stroke-opacity="0.9">'
          '<line x1="0" y1="256" x2="512" y2="256"/><circle cx="256" cy="256" r="168"/>'
          '<rect x="136" y="-10" width="240" height="78"/><rect x="136" y="444" width="240" height="78"/></g>', WHITE),
    ('basketball', 'Basketball', '<rect width="512" height="512" fill="#E0762B"/>'
        '<g fill="none" stroke="#3A1C0B" stroke-width="12">'
        '<line x1="0" y1="256" x2="512" y2="256"/><line x1="256" y1="0" x2="256" y2="512"/>'
        '<path d="M112 -10 Q236 256 112 522"/><path d="M400 -10 Q276 256 400 522"/></g>', WHITE),
    ('baseball', 'Baseball', '<rect width="512" height="512" fill="#F6F2E8"/>' + stitches(SEAM, '#D0342C') + stitches(mirror(SEAM), '#D0342C'), NAVY),
    ('softball', 'Softball', '<rect width="512" height="512" fill="#E2EE3A"/>' + stitches(SEAM, '#D0342C') + stitches(mirror(SEAM), '#D0342C'), NAVY),
    ('football', 'Football', '<rect width="512" height="512" fill="#7B3F1D"/>'
        '<g fill="#fff"><rect x="0" y="418" width="512" height="20"/><rect x="0" y="456" width="512" height="20"/></g>'
        '<g stroke="#fff" stroke-linecap="round"><line x1="168" y1="66" x2="344" y2="66" stroke-width="11"/>'
        + ''.join(f'<line x1="{x}" y1="44" x2="{x}" y2="88" stroke-width="10"/>' for x in range(184, 344, 30)) + '</g>', WHITE),
    ('volleyball', 'Volleyball', '<rect width="512" height="512" fill="#2B53D3"/>'
        '<g fill="none" stroke-width="40"><circle cx="512" cy="0" r="112" stroke="#F6C619"/><circle cx="512" cy="0" r="168" stroke="#fff"/>'
        '<circle cx="0" cy="512" r="112" stroke="#fff"/><circle cx="0" cy="512" r="168" stroke="#F6C619"/></g>', WHITE),
    ('hockey', 'Hockey', '<rect width="512" height="512" fill="#EAF2F9"/>'
        '<rect x="0" y="245" width="512" height="22" fill="#D2232A"/>'
        '<g fill="#1E4FA0"><rect x="0" y="92" width="512" height="18"/><rect x="0" y="402" width="512" height="18"/></g>'
        '<circle cx="256" cy="256" r="160" fill="none" stroke="#1E4FA0" stroke-width="8"/>', NAVY),
    ('tennis', 'Tennis', '<rect width="512" height="512" fill="#D4E63A"/>'
        '<g fill="none" stroke="#fff" stroke-width="20"><path d="M-10 128 C190 168 190 344 -10 384"/><path d="M522 128 C322 168 322 344 522 384"/></g>', NAVY),
    ('golf', 'Golf', '<rect width="512" height="512" fill="#F4F6F3"/><g fill="#DCE2DC">'
        + ''.join(f'<circle cx="{x + (20 if (y // 40) % 2 else 0)}" cy="{y}" r="13"/>' for y in range(0, 552, 40) for x in range(-20, 552, 40)) + '</g>', '#1C7A36'),
    ('swim', 'Swimming', '<rect width="512" height="512" fill="#178BD6"/>'
        '<g fill="none" stroke="#fff" stroke-opacity="0.22" stroke-width="10">'
        + ''.join(f'<path d="M-20 {y} q32 -16 64 0 t64 0 t64 0 t64 0 t64 0 t64 0 t64 0 t64 0 t64 0"/>' for y in (150, 200, 312, 362)) + '</g>'
        + ''.join(f'<circle cx="{x}" cy="{y}" r="13" fill="{"#E23A3A" if (x // 32) % 2 else "#fff"}"/>' for y in (64, 448) for x in range(16, 512, 32)), WHITE),
]


def s_layer(color, scale=1.0):
    t = f' transform="translate(256 256) scale({scale}) translate(-256 -256)"' if scale != 1 else ''
    return f'<path d="{S_PATH}" fill="{color}"{t}/>'


def svg(body, rounded=False):
    clip = ''
    if rounded:
        clip = '<clipPath id="r"><rect width="512" height="512" rx="128"/></clipPath>'
        body = f'<g clip-path="url(#r)">{body}</g>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">{clip}{body}</svg>\n'


def main():
    web_dir = os.path.join(ROOT, 'web/static/icons')
    os.makedirs(web_dir, exist_ok=True)
    assets = os.path.join(ROOT, 'ios/SomosSports/Resources/Assets.xcassets')
    res = os.path.join(ROOT, 'android/app/src/main/res')
    densities = {'mdpi': 108, 'hdpi': 162, 'xhdpi': 216, 'xxhdpi': 324, 'xxxhdpi': 432}
    jobs = []  # (svg path, png path, size)
    tmp = tempfile.mkdtemp()
    for icon_id, _label, art, s_color in ICONS:
        with open(os.path.join(web_dir, f'{icon_id}.svg'), 'w') as f:
            f.write(svg(art + s_layer(s_color), rounded=True))
        full = os.path.join(tmp, f'{icon_id}-full.svg')
        open(full, 'w').write(svg(art + s_layer(s_color)))
        bg = os.path.join(tmp, f'{icon_id}-bg.svg')
        open(bg, 'w').write(svg(art))
        fg = os.path.join(tmp, f'{icon_id}-fg.svg')
        # Android crops adaptive icons to a circle in the middle 61%: a smaller S keeps clear of it.
        open(fg, 'w').write(svg(s_layer(s_color, 0.82)))
        # iOS: the default is AppIcon itself; the rest are alternate icon sets.
        # (The classic one stays the brand kit's AppIcon and ic_launcher, untouched.)
        set_dir = os.path.join(assets, f'AppIcon-{icon_id}.appiconset')
        if icon_id != 'classic':
            os.makedirs(set_dir, exist_ok=True)
            json.dump({'images': [{'filename': 'icon.png', 'idiom': 'universal', 'platform': 'ios', 'size': '1024x1024'}], 'info': {'author': 'xcode', 'version': 1}},
                      open(os.path.join(set_dir, 'Contents.json'), 'w'), indent=2)
            jobs.append((full, os.path.join(set_dir, 'icon.png'), 1024))
        # The picker in Settings shows the rounded tile (vector, from the same drawing).
        prev = os.path.join(assets, f'IconPreview-{icon_id}.imageset')
        os.makedirs(prev, exist_ok=True)
        open(os.path.join(prev, f'{icon_id}.svg'), 'w').write(svg(art + s_layer(s_color), rounded=True))
        json.dump({'images': [{'filename': f'{icon_id}.svg', 'idiom': 'universal'}], 'info': {'author': 'xcode', 'version': 1}, 'properties': {'preserves-vector-representation': True}},
                  open(os.path.join(prev, 'Contents.json'), 'w'), indent=2)
        for d, px in densities.items():
            ddir = os.path.join(res, f'mipmap-{d}')
            os.makedirs(ddir, exist_ok=True)
            jobs.append((bg, os.path.join(ddir, f'ic_icon_{icon_id}_bg.png'), px))
            jobs.append((fg, os.path.join(ddir, f'ic_icon_{icon_id}_fg.png'), px))
        xml_dir = os.path.join(res, 'mipmap-anydpi-v26')
        open(os.path.join(xml_dir, f'ic_icon_{icon_id}.xml'), 'w').write(
            '<?xml version="1.0" encoding="utf-8"?>\n'
            f'<!-- Generated by scripts/app-icons/generate.py: the "{icon_id}" app icon. -->\n'
            '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
            f'    <background android:drawable="@mipmap/ic_icon_{icon_id}_bg" />\n'
            f'    <foreground android:drawable="@mipmap/ic_icon_{icon_id}_fg" />\n'
            f'    <monochrome android:drawable="@mipmap/ic_icon_{icon_id}_fg" />\n'
            '</adaptive-icon>\n')
    listing = os.path.join(tmp, 'jobs.txt')
    open(listing, 'w').write(''.join(f'{a}\t{b}\t{n}\n' for a, b, n in jobs))
    subprocess.run(['swift', os.path.join(HERE, 'rasterize.swift'), listing], check=True)
    print(f'{len(ICONS)} icons, {len(jobs)} images')


if __name__ == '__main__':
    sys.exit(main())
