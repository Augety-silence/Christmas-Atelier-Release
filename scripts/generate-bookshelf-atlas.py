"""书架印刷图集：自制书衣，真实书目，不虚构出版社或封底文案。"""
import json
import math
import random
import textwrap
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / 'src/lib/scene/props/BookshelfCatalog.json'
OUTPUT = ROOT / 'src/assets/books/bookshelf-atlas.webp'
SERIF = '/usr/share/fonts/truetype/source-han-serif/SourceHanSerifSC-VF.ttf'
LATIN = '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf'
PALETTE = ['#72494b', '#627661', '#405769', '#bba98b', '#6e6855', '#92674e', '#676079', '#7d8171']

def font(size, latin=False):
    return ImageFont.truetype(LATIN if latin else SERIF, size)

def centered(draw, text, y, face, fill, width=128):
    box = draw.textbbox((0, 0), text, font=face)
    draw.text(((width - box[2]) / 2, y), text, font=face, fill=fill)

def ornament(draw, index, color, height=160):
    # 古典书衣的叶枝、日轮与山水线条由矢量路径印刷；不会增加场景网格。
    y = height * 0.63
    if index % 3 == 0:
        for side in [-1, 1]:
            points = [(64 + side * (10 + t * 3), y - 24 + t * 5) for t in range(10)]
            draw.line(points, fill=color, width=1)
            for x, yy in points[1:-1:2]:
                draw.ellipse((x - 5, yy - 2, x + 4, yy + 3), outline=color)
    elif index % 3 == 1:
        draw.ellipse((48, y - 19, 80, y + 13), outline=color)
        for k in range(12):
            a = k * math.pi / 6
            draw.line((64 + 19 * math.cos(a), y - 3 + 19 * math.sin(a),
                       64 + 24 * math.cos(a), y - 3 + 24 * math.sin(a)), fill=color)
    else:
        draw.line((24, y + 16, 50, y - 10, 63, y + 3, 79, y - 20, 105, y + 16), fill=color)
        draw.line((20, y + 20, 108, y + 20), fill=color)

def cover(item, index, back=False):
    rng = random.Random(index + (400 if back else 100))
    image = Image.new('RGB', (128, 160), PALETTE[index % len(PALETTE)])
    draw = ImageDraw.Draw(image)
    base = image.getpixel((0, 0))
    for _ in range(1500):
        x, y = rng.randrange(128), rng.randrange(160)
        shade = rng.randrange(-4, 5)
        draw.point((x, y), tuple(max(0, min(255, channel + shade)) for channel in base))
    ink = '#ece2c8' if index % len(PALETTE) != 3 else '#5a4b3d'
    draw.rectangle((7, 7, 120, 152), outline=ink)
    if index % 4 == 0:
        draw.rectangle((10, 10, 117, 149), outline=ink)
    ornament(draw, index, ink)
    if back:
        return image
    title = item['title']
    lines = [title[i:i + 5] for i in range(0, len(title), 5)]
    for line, text in enumerate(lines):
        centered(draw, text, 20 + line * 21, font(17), ink)
    for line, text in enumerate(textwrap.wrap(item['english'], width=24)):
        centered(draw, text, 25 + len(lines) * 21 + line * 10, font(8, latin=True), ink)
    author = item['author']
    size = min(11, int(111 / max(1, len(author))))
    centered(draw, author, 135, font(size), ink)
    return image

def spine(item, index):
    image = Image.new('RGB', (128, 320), PALETTE[index % len(PALETTE)])
    draw = ImageDraw.Draw(image)
    ink = '#ece2c8' if index % len(PALETTE) != 3 else '#5a4b3d'
    for y in [18, 23, 294, 299]:
        draw.line((11, y, 117, y), fill=ink)
    title = item['title']
    size = min(26, int(214 / len(title)) - 3)
    step = size + 3
    start = 44 + max(0, (210 - len(title) * step) / 2)
    for i, letter in enumerate(title):
        centered(draw, letter, start + i * step, font(size), ink)
    author = item['author']
    size = min(13, int(112 / max(1, len(author))))
    centered(draw, author, 274, font(size), ink)
    return image

def main():
    items = json.loads(CATALOG.read_text(encoding='utf-8'))
    assert len(items) == 40
    atlas = Image.new('RGB', (2048, 1600), '#ffffff')
    for index, item in enumerate(items):
        x, y = (index % 8) * 256, (index // 8) * 320
        atlas.paste(cover(item, index), (x, y))
        atlas.paste(cover(item, index, back=True), (x, y + 160))
        atlas.paste(spine(item, index), (x + 128, y))
    ImageDraw.Draw(atlas).rectangle((2043, 1595, 2047, 1599), fill='white')
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    atlas.save(OUTPUT, 'WEBP', quality=91, method=6)
    print(json.dumps({'books': len(items), 'dimensions': atlas.size, 'bytes': OUTPUT.stat().st_size}, ensure_ascii=False))

if __name__ == '__main__':
    main()
