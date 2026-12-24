# pack.py <folder with clip/ and art/> [id...]: the clips and pictures of the exercises as the app carries them (assets/mo/, docs/ARCHITECTURE.md D87)
#   <id>.mp4     the moving loop as it is (720 square, white ground); held exercises have none
#   <id>-a.webp  the start, <id>-b.webp the end, clear ground: 512 px, a held exercise's one picture 768 px
#   <id>.webp    the tile: the clearest picture cut to the person, 288 px
# and js/figure/mo.js gets the list of who has a clip and who has a picture. A file made anew needs a NEW NAME in the app's cache: bump REV there.
import sys, os, re, shutil, subprocess
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
SRC, only = sys.argv[1], sys.argv[2:]; ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))); OUT = ROOT + '/assets/mo'
# see-through masters: gaps the ground shows through (between the legs, under a band), a point in each; the socks are as white, so by hand
GAPS = {'banded-lat-pulldown-b': [(438, 197), (316, 213)], 'band-chest-press-b': [(348, 614)], 'band-bicep-curl-a': [(356, 612), (420, 585), (442, 426)],
        'band-overhead-press-a': [(425, 377), (404, 600), (428, 261)], 'goblet-squat-a': [(373, 629)]}
FIRST = {"trunk-twist", "deep-squat-reach", "body-wave"}   # the clip starts in another pose than the drawing: its own first frame is the start
TILE = {"burpee": "c"}   # the picture of the tile where it is not the end (-b)
clips = {f[:-4] for f in os.listdir(SRC + '/clip') if f.endswith('.mp4')}
arts = {}
for f in os.listdir(SRC + '/art'):
    m = re.fullmatch(r'(.+)-([a-d])\.webp', f)
    if m: arts.setdefault(m[1], {})[m[2]] = f'{SRC}/art/{f}'
def pic(p):
    """The picture with a clear ground and a solid person. Some masters are see-through inside as well (dark on a dark theme): those
    are put on white again, and only the white that hangs together with the edge of the picture, and GAPS, is cleared, soft at the outline."""
    im = (Image.open(p) if isinstance(p, str) else p).convert('RGBA'); a = np.asarray(im)[..., 3]
    if a.min() < 255 and ((a > 40) & (a < 245)).sum() < .1 * (a > 40).sum(): return im
    on = Image.new('RGBA', im.size, 'white'); on.alpha_composite(im); x = np.asarray(on.convert('RGB'), np.float32); low = x.min(2)
    pad = Image.fromarray(np.pad(np.where(low > 236, 255, 0).astype(np.uint8), 1, constant_values=255)).copy(); ImageDraw.floodfill(pad, (0, 0), 128)
    for x0, y0 in GAPS.get(os.path.basename(p)[:-5] if isinstance(p, str) else '', []):
        ys, xs = np.nonzero(np.asarray(pad)[y0 - 15:y0 + 17, x0 - 15:x0 + 17] == 255); k = np.argmin((ys - 16) ** 2 + (xs - 16) ** 2); ImageDraw.floodfill(pad, (int(x0 - 15 + xs[k]), int(y0 - 15 + ys[k])), 128)
    out = np.asarray(pad)[1:-1, 1:-1] == 128
    near = np.asarray(Image.fromarray((out * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))) > 0          # the outline: 2 px inwards
    alpha = np.where(out, 0, np.where(near, np.clip((255 - low) / (255 - 60), 0, 1), 1)); un = np.clip((x - 255 * (1 - alpha[..., None])) / np.maximum(alpha[..., None], .02), 0, 255)
    return Image.fromarray(np.dstack([np.where(alpha[..., None] < 1, un, x), alpha * 255]).round().astype(np.uint8), 'RGBA')
def first(i):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{SRC}/clip/{i}.mp4', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True, check=True).stdout
    return Image.frombytes('RGB', (720, 720), raw)
def save(im, name, q): im.save(f'{OUT}/{name}.webp', quality=q, alpha_quality=90, method=6)
def one(i):
    a = arts[i]; moving = i in clips
    if moving: shutil.copyfile(f'{SRC}/clip/{i}.mp4', f'{OUT}/{i}.mp4')
    end = 'b' if 'b' in a else 'a'
    if moving: save(pic(first(i) if i in FIRST else a['a']).resize((512, 512), Image.LANCZOS), i + '-a', 80); save(pic(a[end]).resize((512, 512), Image.LANCZOS), i + '-b', 80)
    else: save(pic(a[end]), i + '-b', 82)
    t = pic(a[TILE.get(i, end)]); x0, y0, x1, y1 = t.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox(); w = max(x1 - x0, y1 - y0) * 1.06; cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    save(t.transform((288, 288), Image.AFFINE, (w / 288, 0, cx - w / 2, 0, w / 288, cy - w / 2), Image.BICUBIC) if w <= 288 else t.crop(tuple(round(v) for v in (cx - w / 2, cy - w / 2, cx + w / 2, cy + w / 2))).resize((288, 288), Image.LANCZOS), i, 80)
ids = sorted(i for i in arts if (not only or i in only)); os.makedirs(OUT, exist_ok=True)
with ThreadPoolExecutor(6) as ex: list(ex.map(one, ids))
have = sorted(f[:-5] for f in os.listdir(OUT) if f.endswith('.webp') and not re.search(r'-[ab]\.webp$', f)); moving = [i for i in have if os.path.exists(f'{OUT}/{i}.mp4')]; held = [i for i in have if i not in moving]
def lines(name, ids):
    out, row = [], ' '
    for i in ids:
        if len(row) + len(i) > 128: out.append(row); row = ' '
        row += f" {i}"
    return f"const {name} = `\n" + '\n'.join(out + [row]) + '`;'
path = ROOT + '/js/figure/mo.js'; s = open(path, encoding='utf-8', newline='').read()
s = re.sub(r'(// <list>.*?\n).*?(// </list>)', lambda m: m[1] + lines('MOVING', moving) + '\n' + lines('HELD', held) + '\n' + m[2], s, flags=re.S)
open(path, 'w', encoding='utf-8', newline='\n').write(s)
size = lambda end: sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT) if re.search(end, f)) / 1e6
print(len(moving), 'clips', round(size(r'mp4$'), 2), 'MB;', len(held), 'held; tiles', round(size(r'[^ab]\.webp$|[^-][ab]\.webp$'), 2), 'MB; start and end', round(size(r'-[ab]\.webp$'), 2), 'MB; all', round(size('.'), 2), 'MB')
