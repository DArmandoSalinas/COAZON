"""Frame raw 1320x2868 screenshots on the COAZON notebook-paper background.
usage: frame.py headlines.json raw_dir out_dir [W H]"""
import json, sys, os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

heads = json.load(open(sys.argv[1]))
raw, out = sys.argv[2], sys.argv[3]
W, H = (int(sys.argv[4]), int(sys.argv[5])) if len(sys.argv) > 5 else (1320, 2868)
ICON = '/workspace/coazon-launch/web/assets/brand/icon.png'
SERIF = '/usr/share/fonts/truetype/sand-box/google/Fraunces/Fraunces-VariableFont_SOFT,WONK,opsz,wght.ttf'
PAPER, LINE, HEART, INK = (244, 239, 230), (11, 124, 124), (119, 22, 23), (26, 29, 33)
os.makedirs(out, exist_ok=True)

def font(size, wght=600):
    f = ImageFont.truetype(SERIF, size)
    try:
        f.set_variation_by_axes([72, wght, 0, 0])
    except Exception:
        pass
    return f

def wrap(draw, text, f, maxw):
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if draw.textlength(t, font=f) <= maxw: cur = t
        else: lines.append(cur); cur = w
    lines.append(cur); return lines

def render(name, text):
    s = W / 1320
    bg = Image.new('RGB', (W, H), PAPER)
    d = ImageDraw.Draw(bg)
    step = int(64 * s)
    for y in range(int(120 * s), H, step):  # faint ruled lines
        d.line([(0, y), (W, y)], fill=(*[int(PAPER[i] * 0.88 + LINE[i] * 0.12) for i in range(3)],), width=max(1, int(2 * s)))
    mx = int(110 * s)  # red margin line
    d.line([(mx, 0), (mx, H)], fill=tuple(int(PAPER[i] * 0.45 + HEART[i] * 0.55) for i in range(3)), width=max(2, int(3 * s)))
    # heart mark
    ic = Image.open(ICON).convert('RGBA'); isz = int(120 * s)
    ic = ic.resize((isz, isz), Image.LANCZOS)
    m = Image.new('L', (isz, isz), 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, isz, isz], radius=int(isz * 0.23), fill=255)
    bg.paste(ic, ((W - isz) // 2, int(110 * s)), m)
    # headline
    f = font(int(92 * s)); maxw = W - int(260 * s)
    lines = wrap(d, text, f, maxw)
    while len(lines) > 2:
        f = font(int(f.size * 0.92)); lines = wrap(d, text, f, maxw)
    y = int(275 * s); lh = int(f.size * 1.18)
    for ln in lines:
        d.text(((W - d.textlength(ln, font=f)) / 2, y), ln, font=f, fill=INK); y += lh
    # phone screenshot with rounded corners + shadow
    shot = Image.open(os.path.join(raw, name)).convert('RGB')
    top = y + int(70 * s)
    ph = H - top - int(90 * s); pw = int(ph * shot.width / shot.height)
    if pw > W - int(220 * s):
        pw = W - int(220 * s); ph = int(pw * shot.height / shot.width)
    shot = shot.resize((pw, ph), Image.LANCZOS)
    r = int(pw * 0.12); bz = int(22 * s)
    x0 = (W - pw) // 2
    sh = Image.new('L', (W, H), 0)
    ImageDraw.Draw(sh).rounded_rectangle([x0 - bz, top - bz + int(24 * s), x0 + pw + bz, top + ph + bz + int(24 * s)], radius=r + bz, fill=110)
    sh = sh.filter(ImageFilter.GaussianBlur(int(40 * s)))
    bg.paste(Image.new('RGB', (W, H), (60, 40, 30)), (0, 0), sh)
    d = ImageDraw.Draw(bg)
    d.rounded_rectangle([x0 - bz, top - bz, x0 + pw + bz, top + ph + bz], radius=r + bz, fill=(24, 24, 27))  # device bezel
    mk = Image.new('L', (pw, ph), 0); ImageDraw.Draw(mk).rounded_rectangle([0, 0, pw, ph], radius=r, fill=255)
    bg.paste(shot, (x0, top), mk)
    bg.save(os.path.join(out, name), optimize=True)
    print(name, bg.size)

for name, text in heads.items():
    if os.path.exists(os.path.join(raw, name)): render(name, text)
    else: print('missing', name)
