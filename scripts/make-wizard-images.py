"""
Generate the Inno Setup wizard artwork from the app's own palette, so the
installer looks like the product and the files can be rebuilt any time.

  resources/installer/wizard-large.bmp   164x314  (WizardImageFile)
  resources/installer/wizard-small.bmp    55x55   (WizardSmallImageFile)

Inno Setup only accepts 24-bit BMP without an alpha channel, so everything is
composited on white first.
"""
from PIL import Image, ImageDraw, ImageFont
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "resources" / "installer"
OUT.mkdir(parents=True, exist_ok=True)

RED = (225, 29, 72)
RED_DARK = (190, 18, 60)
INK = (27, 35, 48)
MUTED = (102, 112, 133)
LINE = (230, 232, 236)
WHITE = (255, 255, 255)

BOLD = "C:/Windows/Fonts/segoeuib.ttf"
SEMI = "C:/Windows/Fonts/seguisb.ttf"
REG = "C:/Windows/Fonts/segoeui.ttf"


def font(path, size):
    try:
        return ImageFont.truetype(path, size)
    except OSError:
        return ImageFont.load_default()


def rounded(draw, box, radius, fill):
    draw.rounded_rectangle(box, radius=radius, fill=fill)


def logo(size):
    """Red rounded tile with a white 7 — the same mark as the title bar."""
    tile = Image.new("RGB", (size, size), RED)
    d = ImageDraw.Draw(tile)
    d.rounded_rectangle((0, 0, size - 1, size - 1), radius=int(size * 0.26), fill=RED)
    d.rounded_rectangle((0, int(size * 0.62), size - 1, size - 1), radius=int(size * 0.26), fill=RED_DARK)
    f = font(BOLD, int(size * 0.62))
    text = "7"
    tw = d.textbbox((0, 0), text, font=f)
    d.text(((size - (tw[2] - tw[0])) / 2 - tw[0], (size - (tw[3] - tw[1])) / 2 - tw[1] - size * 0.04), text, font=f, fill=WHITE)
    return tile


def large():
    W, H = 164, 314
    img = Image.new("RGB", (W, H), WHITE)
    d = ImageDraw.Draw(img)

    # soft band on the right edge so the panel reads as part of the wizard
    for x in range(W - 6, W):
        d.line([(x, 0), (x, H)], fill=(248, 249, 251))

    img.paste(logo(46), (18, 26))

    d.text((18, 88), "Local Server 7", font=font(BOLD, 16), fill=INK)
    d.text((18, 110), "v0.1.0  ·  MIT", font=font(REG, 10), fill=MUTED)
    d.text((18, 126), "Free software", font=font(REG, 10), fill=MUTED)

    d.line([(18, H - 74), (W - 24, H - 74)], fill=LINE)

    y = H - 62
    for line, f, col in (
        ("Apache · Nginx", font(SEMI, 9), MUTED),
        ("PHP · MySQL · Mailpit", font(SEMI, 9), MUTED),
        ("www · SSL · one-click apps", font(SEMI, 9), MUTED),
    ):
        d.text((18, y), line, font=f, fill=col)
        y += 14

    d.text((18, H - 26), "Olance AI", font=font(SEMI, 9), fill=RED)
    return img


def small():
    S = 55
    img = Image.new("RGB", (S, S), WHITE)
    img.paste(logo(45), (5, 5))
    return img


if __name__ == "__main__":
    a = OUT / "wizard-large.bmp"
    b = OUT / "wizard-small.bmp"
    large().save(a, "BMP")
    small().save(b, "BMP")
    print(f"wrote {a} ({a.stat().st_size} bytes)")
    print(f"wrote {b} ({b.stat().st_size} bytes)")
