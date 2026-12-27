"""
Draws the app's icons and the installer's pictures from the Buzzard mark.

    python resources/build_icons.py        (from apps/buzzard-go, with the repository's .venv)

Every size is drawn on its own. The small ones get a larger, plainer bird, because the shades between the feathers
turn into a smudge at taskbar size. The results are committed: electron-builder takes them from this folder.
"""

import io
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
SIZES = (16, 20, 24, 32, 40, 48, 64, 128, 256)
SMALL = 48  # up to this size the bird is larger and has less shading
FEATHERS = (("M156 150 274 212 304 266 254 246 174 192Z", 1, 1), ("M174 192 254 246 242 312 182 350 238 274Z", .74, .86),
            ("M254 246 304 266 294 308 242 312Z", .52, .7), ("M304 266 338 238 352 248 348 260 334 264 308 296 294 308Z", 1, 1))
CENTRE = (254, 250)  # of the bird, in its own coordinates
TILE = ('<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c3aed"/>'
        '<stop offset="1" stop-color="#4c1d95"/></linearGradient></defs>')


def bird(x: float, y: float, scale: float, small: bool) -> str:
    paths = "".join(f'<path d="{shape}" opacity="{plain if small else shaded}"/>' for shape, shaded, plain in FEATHERS)
    return f'<g fill="#fff" transform="translate({x - CENTRE[0] * scale} {y - CENTRE[1] * scale}) scale({scale})">{paths}</g>'


def tile(small: bool) -> str:
    margin, radius, scale = (0, 96, 1.92) if small else (16, 108, 1.6)
    side = 512 - 2 * margin
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">{TILE}<rect x="{margin}" y="{margin}" width="{side}" '
            f'height="{side}" rx="{radius}" fill="url(#g)"/>{bird(256, 256, scale, small)}</svg>')


def sidebar() -> str:
    """The picture beside the installer's first and last page."""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 164 314">{TILE}<rect width="164" height="314" fill="url(#g)"/>'
            f'{bird(82, 128, .5, False)}<text x="82" y="222" fill="#fff" font-family="Segoe UI" font-size="19" font-weight="600" '
            f'text-anchor="middle">Buzzard Go</text></svg>')


def main() -> None:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        page = browser.new_page()

        def draw(svg: str, width: int, height: int) -> Image.Image:
            page.set_viewport_size({"width": width, "height": height})
            page.set_content(f"<style>*{{margin:0}}svg{{display:block;width:{width}px;height:{height}px}}</style>{svg}")
            return Image.open(io.BytesIO(page.screenshot(omit_background=True))).convert("RGBA")

        icons = [draw(tile(size <= SMALL), size, size) for size in SIZES]
        icons[-1].save(HERE / "icon.ico", sizes=[(size, size) for size in SIZES], append_images=icons[:-1])
        draw(tile(False), 512, 512).save(HERE / "icon.png", optimize=True)
        draw(sidebar(), 164, 314).convert("RGB").save(HERE / "installerSidebar.bmp")
        browser.close()


if __name__ == "__main__":
    main()
