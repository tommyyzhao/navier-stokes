"""Rebuild the outline font from the licensed local Geist source.

Run from the repo root with fonttools[woff] and skia-pathops installed.
"""
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.ttLib.removeOverlaps import removeOverlaps
from fontTools.varLib.instancer import instantiateVariableFont

font = TTFont("demo/fonts/geist.woff2", recalcTimestamp=False)
letters = subset.Subsetter()
letters.populate(text="navier-stokes")
letters.subset(font)
instantiateVariableFont(font, {"wght": 800}, inplace=True)
# Combining contours at a single weight retains the intentional counters.
removeOverlaps(font)
for name in font["name"].names:
    if name.nameID in (1, 4, 6, 16):
        name.string = "NavierWordmark".encode(name.getEncoding())
font.save("demo/fonts/wordmark.woff2")
