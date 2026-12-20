"""Passt das frisch erzeugte Android-Projekt an: Standort-Rechte und App-Icon."""
import os
from PIL import Image, ImageDraw

man = 'android/app/src/main/AndroidManifest.xml'
s = open(man).read()
if 'ACCESS_FINE_LOCATION' not in s:
    s = s.replace('<uses-permission android:name="android.permission.INTERNET" />',
                  '<uses-permission android:name="android.permission.INTERNET" />\n'
                  '    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />\n'
                  '    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />')
    assert 'ACCESS_FINE_LOCATION' in s
    open(man, 'w').write(s)

# Fester Debug-Schlüssel (liegt im Repo), damit Updates über die alte Installation möglich sind
if os.path.exists('debug.keystore'):
    gp = 'android/app/build.gradle'
    g = open(gp).read()
    if 'debug.keystore' not in g:
        block = (
            'android {\n'
            '    signingConfigs {\n'
            '        debug {\n'
            '            storeFile file("$rootDir/../debug.keystore")\n'
            '            storePassword "android"\n'
            '            keyAlias "androiddebugkey"\n'
            '            keyPassword "android"\n'
            '        }\n'
            '    }\n'
        )
        assert 'android {\n' in g
        g = g.replace('android {\n', block, 1)
        open(gp, 'w').write(g)

BG = (228, 0, 124)

def fg(size):
    S = size * 4
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im); u = S / 108
    P = [(x * u, y * u) for x, y in [(30, 74), (44, 58), (54, 66), (66, 46), (78, 40)]]
    d.line(P, fill=(255, 255, 255, 255), width=int(7 * u), joint='curve')
    x, y = P[0]; d.ellipse([x - 5 * u, y - 5 * u, x + 5 * u, y + 5 * u], fill=(255, 255, 255, 255))
    cx, cy = 70 * u, 36 * u
    d.polygon([(cx - 9 * u, cy + 2 * u), (cx + 9 * u, cy + 2 * u), (cx, cy + 22 * u)], fill=(255, 255, 255, 255))
    d.ellipse([cx - 12 * u, cy - 14 * u, cx + 12 * u, cy + 10 * u], fill=(255, 255, 255, 255))
    d.ellipse([cx - 5 * u, cy - 7 * u, cx + 5 * u, cy + 3 * u], fill=BG + (255,))
    return im.resize((size, size), Image.LANCZOS)

res = 'android/app/src/main/res'
for k, v in {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}.items():
    fg(int(108 * v)).save(f'{res}/mipmap-{k}/ic_launcher_foreground.png')
    n = int(48 * v)
    full = Image.new('RGBA', (n * 4, n * 4), BG + (255,))
    f = fg(n * 4).resize((int(n * 6), int(n * 6)), Image.LANCZOS)
    full.alpha_composite(f, ((n * 4 - f.width) // 2, (n * 4 - f.height) // 2))
    full.resize((n, n), Image.LANCZOS).save(f'{res}/mipmap-{k}/ic_launcher.png')
    m = Image.new('L', (n * 4, n * 4), 0); ImageDraw.Draw(m).ellipse([0, 0, n * 4 - 1, n * 4 - 1], fill=255)
    r = full.copy(); r.putalpha(m); r.resize((n, n), Image.LANCZOS).save(f'{res}/mipmap-{k}/ic_launcher_round.png')
open(f'{res}/values/ic_launcher_background.xml', 'w').write(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#E4007C</color>\n</resources>\n')
print('Android-Projekt angepasst')
