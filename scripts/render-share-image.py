"""
Renders public/og/myvow-share.png, the 1200 x 630 default share card.

Run from the repository root:  python3 scripts/render-share-image.py
Needs Pillow and the Inter font family (Debian/Ubuntu: fonts-inter).

The card is a checked-in PNG rather than a runtime `opengraph-image.tsx`
because it never changes per request, and a static file is served by the CDN
with no font loading, no edge runtime and nothing for the CSP to allow.
"""
from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 630
FONTS = '/usr/share/fonts/opentype/inter/'
# Brand ramp from tailwind.config.ts: plum.50 / plum.200 / plum.600 / 800 / 900 / brand.
BG, BAND, KICKER, BODY, INK, BRAND = '#fdf5f9', '#f1d0e0', '#9b4d6d', '#5f2b45', '#4a2338', '#660033'


def hex_rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


img = Image.new('RGB', (W, H), BG)
d = ImageDraw.Draw(img)
for x in range(W):
    t = max(0, (x - 640) / 560)
    d.line([(x, 0), (x, H)], fill=tuple(int(a + (b - a) * t) for a, b in zip(hex_rgb(BG), hex_rgb(BAND))))

logo = Image.open('public/icons/logo-512.png').convert('RGBA').resize((300, 300), Image.LANCZOS)
img.paste(logo, (830, 165), logo)

d.text((80, 112), 'MYVOW', font=ImageFont.truetype(FONTS + 'Inter-SemiBold.otf', 26), fill=KICKER)
y = 168
for line in ['Christian marriage', 'counseling and', 'restoration']:
    d.text((80, y), line, font=ImageFont.truetype(FONTS + 'InterDisplay-Bold.otf', 68), fill=INK)
    y += 80
body = ImageFont.truetype(FONTS + 'Inter-Medium.otf', 30)
d.text((80, y + 26), 'Scripture-anchored guidance, Christ-centered', font=body, fill=BODY)
d.text((80, y + 66), 'counselors and a praying community.', font=body, fill=BODY)
d.rectangle([80, H - 86, 400, H - 40], fill=BRAND)
d.text((104, H - 79), 'myvow.online', font=ImageFont.truetype(FONTS + 'Inter-SemiBold.otf', 28), fill='#ffffff')

img.save('public/og/myvow-share.png', optimize=True)
