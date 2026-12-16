"""将用户提供的英文摘录排成可阅读双页；离线生成，不在运行时绘字。"""
from pathlib import Path
import json
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'src/lib/scene/props/FerrymanPassages.json'
DEST = ROOT / 'src/assets/books/ferryman'
FONT = ROOT / 'src/assets/fonts/cormorant-regular.ttf'
BODY = ImageFont.truetype(str(FONT), 43)
HEADER = ImageFont.truetype(str(FONT), 28)
WIDTH, HEIGHT = 1000, 1450
LEFT, TOP, TEXT_WIDTH, STEP, LINES = 108, 148, 784, 51, 23


def paginate(text):
    lines = []
    for paragraph in text.splitlines():
        if not paragraph.strip():
            continue
        current = ''
        for word in paragraph.split():
            candidate = f'{current} {word}'.strip()
            if current and BODY.getlength(candidate) > TEXT_WIDTH:
                lines.append(current)
                current = word
            else:
                current = candidate
        if current:
            lines.append(current)
        lines.append('')
    if lines[-1] == '':
        lines.pop()
    pages = [lines[i:i+LINES] for i in range(0, len(lines), LINES)]
    # 每次换一整个双页，末尾补空白纸而不是复用上一页。
    if len(pages) % 2:
        pages.append([])
    assert ' '.join(text.split()) == ' '.join(' '.join(' '.join(p) for p in pages).split())
    return pages


data = json.loads(DATA.read_text())
for volume, entry in data.items():
    pages = paginate(entry['passage'])
    entry['pages'] = ['\n'.join(page) for page in pages]
    for index, lines in enumerate(pages):
        sheet = Image.new('RGB', (WIDTH, HEIGHT), '#f5efdf')
        draw = ImageDraw.Draw(sheet)
        # 静态纸纤维与书口微阴影，控制幅度保证细小文字可读。
        for y in range(HEIGHT):
            tone = 1 if y % 7 == 0 else 0
            draw.line((0, y, WIDTH, y), fill=(245-tone, 239-tone, 223-tone))
        for x in range(38):
            shade = int(18 * (1-x/38)**2)
            draw.line((x, 0, x, HEIGHT), fill=(245-shade,239-shade,223-shade))
        if lines:
            draw.text((WIDTH/2, 76), entry['title'], fill='#777064', font=HEADER, anchor='mm')
            for row, line in enumerate(lines):
                draw.text((LEFT, TOP+row*STEP), line, font=BODY, fill='#332e2a')
            # 此编号为本次摘录排版顺序，非冒充出版物原页码。
            draw.text((WIDTH/2, 1370), str(index+1), fill='#777064', font=HEADER, anchor='mm')
        # 800×1160 足够详情阅读；不让小书的内页吞占大幅照片级GPU内存。
        sheet.resize((800, 1160), Image.Resampling.LANCZOS).save(
            DEST / f'page-{volume}-{index+1}.webp', quality=94, method=6)
    print(f'{entry["title"]}: {len(pages)} pages / {len(pages)//2} spreads')
DATA.write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n')

# 三侧书口共用纸张纹理，细线沿厚度方向排列。
edge = Image.new('RGB', (512, 256), '#e7decb')
draw = ImageDraw.Draw(edge)
for y in range(256):
    tone = 14 if y % 3 == 0 else 2
    draw.line((0, y, 512, y), fill=(231-tone,222-tone,203-tone))
edge.save(DEST / 'page-edge.webp', quality=90, method=6)
