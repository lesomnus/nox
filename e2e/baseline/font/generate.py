# Makes baseline.ttf, the only system font of the browser that measures the stories.
# Run `python generate.py` after installing FontTools in a development environment.
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib.tables._c_m_a_p import CmapSubtable

ADVANCE = 550

font = FontBuilder(1000, isTTF=True)
font.setupGlyphOrder([".notdef", "space", "cell"])
pen = TTGlyphPen(None)
pen.moveTo((60, 0))
pen.lineTo((ADVANCE - 60, 0))
pen.lineTo((ADVANCE - 60, 700))
pen.lineTo((60, 700))
pen.closePath()
cell = pen.glyph()
font.setupGlyf({".notdef": cell, "space": TTGlyphPen(None).glyph(), "cell": cell})
font.setupCharacterMap({32: "space", 0xA0: "space"})
# Format 13 maps a whole range to one glyph, so that every character fits in a few bytes.
every = CmapSubtable.newSubtable(13)
every.platformID, every.platEncID, every.language = 3, 10, 0
every.cmap = {
    code: "space" if code in (0x20, 0xA0) else "cell"
    for code in range(0x20, 0x20000)
    if not (0x7F <= code < 0xA0 or 0xD800 <= code < 0xE000 or code & 0xFFFE == 0xFFFE)
}
font.font["cmap"].tables = [every]
font.setupHorizontalMetrics({name: (ADVANCE, 0) for name in font.font.getGlyphOrder()})
font.setupHorizontalHeader(ascent=900, descent=-250)
font.setupNameTable({"familyName": "Nox Baseline", "styleName": "Regular",
                     "uniqueFontIdentifier": "NoxBaseline",
                     "fullName": "Nox Baseline", "psName": "NoxBaseline"})
font.setupOS2(sTypoAscender=900, sTypoDescender=-250, usWinAscent=900, usWinDescent=250)
font.setupPost()
font.setupMaxp()
font.font.recalcTimestamp = False
font.font["head"].created = font.font["head"].modified = 3660681600
font.save(Path(__file__).with_name("baseline.ttf"))
