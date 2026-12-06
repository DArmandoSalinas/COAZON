#!/usr/bin/env python3
"""Turn raw simulator captures (1320x2868 PNG) into responsive AVIF + WebP for the site.
usage: python3 web/tools/shots.py /path/to/sim   (expects sim/es/*.png and sim/en/*.png)
Writes web/assets/screens/v3/{lang}-{key}-{360,720}.{avif,webp}."""
import sys, os
from PIL import Image
MAP = {  # site key -> capture file name (same for both languages)
    'today': 'today', 'meds': 'meds', 'add': 'add-autocomplete', 'scan': 'scan-review',
    'bp': 'metrics-bp', 'glucose': 'metrics-glucose', 'weight': 'metrics-weight',
    'note': 'dose-note', 'report': 'report', 'share': 'share-code', 'privacy': 'privacy',
}
src = sys.argv[1]
out = os.path.join(os.path.dirname(__file__), '..', 'assets', 'screens', 'v3')
os.makedirs(out, exist_ok=True)
for lang in ('es', 'en'):
    for key, name in MAP.items():
        im = Image.open(os.path.join(src, lang, name + '.png')).convert('RGB')
        for w in (360, 720):
            h = round(im.height * w / im.width)
            r = im.resize((w, h), Image.LANCZOS)
            base = os.path.join(out, f'{lang}-{key}-{w}')
            r.save(base + '.webp', 'WEBP', quality=80, method=6)
            r.save(base + '.avif', 'AVIF', quality=58, speed=4)
print('ok', out)
