#!/usr/bin/env python3
"""The signs Roost and HiStak draw: one font made here, from the lines below, so they look the same on Windows, Android,
a Mac and paper. Each sign is drawn on a 24 by 24 grid: s = lines, f = the soft fill behind them, d = solid shapes.
Where a browser can (COLRv1: Chrome, Edge, Android), the fill is the text's own color at 20%; elsewhere only the lines show.
Most keep the letter they already had in the page (a telephone is U+260E); the ones from E101 on are the menu's own.

  pip install fonttools brotli skia-pathops
  python3 qa/signs.py [out.woff2]        writes vendor/fonts/signs-2.woff2 and prints its unicode-range
The same file in Roost and HiStak. test/signs.test.js looks at every sign in a real browser."""
import sys, os
from pathops import Path, LineCap, LineJoin, op, PathOp
from fontTools.svgLib.path import parse_path
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.transformPen import TransformPen
from fontTools.colorLib.builder import buildCOLR, buildCPAL
from fontTools.ttLib.tables import otTables as ot

def rect(x, y, w, h, r):
    return f'M{x+r} {y}H{x+w-r}A{r} {r} 0 0 1 {x+w} {y+r}V{y+h-r}A{r} {r} 0 0 1 {x+w-r} {y+h}H{x+r}A{r} {r} 0 0 1 {x} {y+h-r}V{y+r}A{r} {r} 0 0 1 {x+r} {y}Z'
def circle(x, y, r): return f'M{x-r} {y}A{r} {r} 0 1 1 {x+r} {y}A{r} {r} 0 1 1 {x-r} {y}Z'
def dot(x, y, r=1.15): return circle(x, y, r)

CAL = rect(3.5, 5, 17, 15.5, 2.6)
DOC = 'M7.5 3.5H13.5L18.5 8.5V18.5A2 2 0 0 1 16.5 20.5H7.5A2 2 0 0 1 5.5 18.5V5.5A2 2 0 0 1 7.5 3.5Z'
SPARK = 'M12 3.2C12.7 8.6 15.4 11.3 20.8 12C15.4 12.7 12.7 15.4 12 20.8C11.3 15.4 8.6 12.7 3.2 12C8.6 11.3 11.3 8.6 12 3.2Z'
HOUSE = 'M5.5 9.7L12 4.2L18.5 9.7V18.7A1.6 1.6 0 0 1 16.9 20.3H7.1A1.6 1.6 0 0 1 5.5 18.7Z'
GAUGE = 'M5 18.8A9 9 0 1 1 19 18.8Z'
PHONE = 'M6.2 3.7H8.5A1.5 1.5 0 0 1 9.95 4.8L10.7 7.6A1.5 1.5 0 0 1 10.25 9.1L8.9 10.4A13 13 0 0 0 13.6 15.1L14.9 13.75A1.5 1.5 0 0 1 16.4 13.3L19.2 14.05A1.5 1.5 0 0 1 20.3 15.5V17.8A2.5 2.5 0 0 1 17.6 20.3C10.2 19.8 4.2 13.8 3.7 6.4A2.5 2.5 0 0 1 6.2 3.7Z'
FLAG = 'M5.5 4.6C9 2.6 12 6.6 18.7 4.6V13.4C12 15.4 9 11.4 5.5 13.4Z'
WARN = 'M10.4 4.7A1.85 1.85 0 0 1 13.6 4.7L20.8 17.3A1.85 1.85 0 0 1 19.2 20.1H4.8A1.85 1.85 0 0 1 3.2 17.3Z'
HEART = 'M12 20C5.5 15.6 3.3 12.4 3.3 9.1A4.6 4.6 0 0 1 12 7.1A4.6 4.6 0 0 1 20.7 9.1C20.7 12.4 18.5 15.6 12 20Z'
SHIELD = 'M12 3.3L19.3 5.9V11.4C19.3 15.9 16.2 19.2 12 20.8C7.8 19.2 4.7 15.9 4.7 11.4V5.9Z'
STAR = 'M12 3.4L14.6 8.9L20.6 9.7L16.2 13.9L17.3 19.9L12 17L6.7 19.9L7.8 13.9L3.4 9.7L9.4 8.9Z'
BOOK = 'M12 6.6C10 5.1 7 4.6 3.5 4.8V18.2C7 18 10 18.5 12 20C14 18.5 17 18 20.5 18.2V4.8C17 4.6 14 5.1 12 6.6Z'
SACK = 'M14.9 9.2C14.5 8 13.4 7.4 12 7.4C10.3 7.4 9.1 8.2 9.1 9.6C9.1 12.9 15 11.2 15 14.4C15 15.8 13.7 16.6 12 16.6C10.5 16.6 9.3 16 8.9 14.7M12 5.9V7.4M12 16.6V18.1'
CLOUD = 'M7.3 18.8A4.3 4.3 0 0 1 6.9 10.3A5.6 5.6 0 0 1 17.6 11.7A3.6 3.6 0 0 1 17.2 18.8Z'
BULB = 'M9 17.3C9 15 6 13.6 6 9.7A6 6 0 0 1 18 9.7C18 13.6 15 15 15 17.3Z'
MOON = 'M20 14.3A8.3 8.3 0 1 1 9.7 4A6.6 6.6 0 0 0 20 14.3Z'
SUIT = rect(3.5, 7.5, 17, 12.7, 2.3)
CUP = 'M7.3 4H16.7V9.5A4.7 4.7 0 0 1 7.3 9.5Z'
RCPT = 'M6 3.7H18V20.4L16 18.9L14 20.4L12 18.9L10 20.4L8 18.9L6 20.4Z'
SAVE = 'M5.6 4H15.4L20 8.6V18.4A1.6 1.6 0 0 1 18.4 20H5.6A1.6 1.6 0 0 1 4 18.4V5.6A1.6 1.6 0 0 1 5.6 4Z'
DROP = 'M12 3.4C15.5 7.4 18.6 10.8 18.6 14.1A6.6 6.6 0 0 1 5.4 14.1C5.4 10.8 8.5 7.4 12 3.4Z'
CLIP = rect(5, 4.8, 14, 15.7, 2.2)
UMB = 'M3.4 12.6A8.6 8.6 0 0 1 20.6 12.6Z'
LAYER = 'M12 3.6L20.6 8.1L12 12.6L3.4 8.1Z'
WALL = rect(3.5, 6.8, 17, 13, 2.4)
MAIL = rect(3.5, 5.6, 17, 13, 2.3)
LOCKB = rect(5, 10.5, 14, 10, 2.2)
GLASSH = 'M8 3.6V7C8 10.2 11.3 10.3 11.3 12C11.3 13.7 8 13.8 8 17V20.4H16V17C16 13.8 12.7 13.7 12.7 12C12.7 10.3 16 10.2 16 7V3.6Z'
CAKE = 'M4.9 20.3V13.7A2.2 2.2 0 0 1 7.1 11.5H16.9A2.2 2.2 0 0 1 19.1 13.7V20.3Z'
SPEAK = 'M6 4.3H18A2.4 2.4 0 0 1 20.4 6.7V13.9A2.4 2.4 0 0 1 18 16.3H12.6L8.2 20.2V16.3H6A2.4 2.4 0 0 1 3.6 13.9V6.7A2.4 2.4 0 0 1 6 4.3Z'
TILE = lambda x, y: rect(x, y, 7, 7, 1.8)
CALL = [CAL, 'M3.5 10H20.5M8 3.3V6.6M16 3.3V6.6']
PERSON = 'M4.6 20C5 16 8 14.3 12 14.3C16 14.3 19 16 19.4 20'

# code: (name, lines, soft fill, solid, width of a line, the sign's own width in the text)
S = {
 0x2713: ('check', 'M5 12.6L9.9 17.4L19 7.2', '', '', 2.5, 1.0),
 0x2717: ('cross', 'M6.6 6.6L17.4 17.4M17.4 6.6L6.6 17.4', '', '', 2.5, 1.0),
 0x2715: ('close', 'M6.3 6.3L17.7 17.7M17.7 6.3L6.3 17.7', '', '', 2.1, 1.0),
 0x2705: ('done', circle(12, 12, 8.7) + 'M8.2 12.3L11 15L15.9 9.4', circle(12, 12, 8.7), ''),
 0x21e9: ('download', 'M12 3.8V14.6M7.6 10.4L12 14.8L16.4 10.4M4 16.2V18A2.2 2.2 0 0 0 6.2 20.2H17.8A2.2 2.2 0 0 0 20 18V16.2', '', ''),
 0x21a5: ('upload', 'M12 15V4.2M7.6 8.4L12 4L16.4 8.4M4 16.2V18A2.2 2.2 0 0 0 6.2 20.2H17.8A2.2 2.2 0 0 0 20 18V16.2', '', ''),
 0x260e: ('phone', PHONE, PHONE, ''),
 0x25a6: ('calendar', ''.join(CALL), 'M3.5 10H20.5V7.6A2.6 2.6 0 0 0 17.9 5H6.1A2.6 2.6 0 0 0 3.5 7.6Z', dot(8, 13.7) + dot(12, 13.7) + dot(16, 13.7) + dot(8, 17) + dot(12, 17)),
 0x2399: ('print', 'M7 8.6V4H17V8.6M7 17H5.7A2.2 2.2 0 0 1 3.5 14.8V10.8A2.2 2.2 0 0 1 5.7 8.6H18.3A2.2 2.2 0 0 1 20.5 10.8V14.8A2.2 2.2 0 0 1 18.3 17H17' + rect(7, 13.8, 10, 6.6, 1), rect(3.5, 8.6, 17, 8.4, 2.2), ''),
 0x26a0: ('warning', WARN + 'M12 9.4V13.4', WARN, dot(12, 16.6)),
 0x21bb: ('again', 'M19.6 12A7.6 7.6 0 1 1 17.2 6.5L19.8 9M19.8 4.3V9H15.1', '', ''),
 0x2691: ('flag', 'M5.5 20.8V4.6' + FLAG, FLAG, ''),
 0x2726: ('new', SPARK, SPARK, ''),
 0x2630: ('menu', 'M4 6.5H20M4 12H20M4 17.5H20', '', '', 2.0),
 0x2736: ('insight', 'M10 5.6C10.6 10.2 12.3 11.9 16.9 12.5C12.3 13.1 10.6 14.8 10 19.4C9.4 14.8 7.7 13.1 3.1 12.5C7.7 11.9 9.4 10.2 10 5.6ZM18 3.4V7.4M16 5.4H20M18.6 17V20.2M17 18.6H20.2', 'M10 5.6C10.6 10.2 12.3 11.9 16.9 12.5C12.3 13.1 10.6 14.8 10 19.4C9.4 14.8 7.7 13.1 3.1 12.5C7.7 11.9 9.4 10.2 10 5.6Z', ''),
 0x25ce: ('target', circle(12, 12, 8.7) + circle(12, 12, 4.6), circle(12, 12, 8.7), dot(12, 12, 1.5)),
 0x2605: ('star', STAR, '', STAR),
 0x2606: ('starline', STAR, '', ''),
 0x270e: ('pencil', 'M4 20L5 15.7L15.8 4.9A2 2 0 0 1 18.6 4.9L19.1 5.4A2 2 0 0 1 19.1 8.2L8.3 19ZM13.7 7L17 10.3', 'M4 20L5 15.7L15.8 4.9A2 2 0 0 1 18.6 4.9L19.1 5.4A2 2 0 0 1 19.1 8.2L8.3 19Z', ''),
 0x2709: ('mail', MAIL + 'M4.2 7.4L12 13L19.8 7.4', MAIL, ''),
 0x25f7: ('hourglass', GLASSH + 'M6.4 3.6H17.6M6.4 20.4H17.6', 'M8 20.4V17C8 13.8 11.3 13.7 11.3 12H12.7C12.7 13.7 16 13.8 16 17V20.4Z', ''),
 0x21b6: ('back', 'M8.6 4.8L4 9.4L8.6 14M4 9.4H14.6A5.3 5.3 0 0 1 14.6 20H8', '', ''),
 0x272a: ('medal', circle(12, 9.2, 5.7) + 'M8.6 14L7.4 20.9L12 18.3L16.6 20.9L15.4 14', circle(12, 9.2, 5.7), dot(12, 9.2, 1.7)),
 0x273f: ('leaf', 'M5.2 18.8C4 10 10 4.5 19.5 4.5C19.5 14 14 20 5.2 18.8ZM3.6 20.4C7 14.6 10.3 11.8 14.3 9.7', 'M5.2 18.8C4 10 10 4.5 19.5 4.5C19.5 14 14 20 5.2 18.8Z', ''),
 0x263b: ('person', circle(12, 8, 4.1) + PERSON, circle(12, 8, 4.1), ''),
 0x25a0: ('gauge', GAUGE + 'M12 14.6L15.5 9.6', GAUGE, dot(12, 14.6, 1.5)),
 0x25a4: ('page', DOC + 'M13.5 3.5V8.5H18.5M9 12.6H15M9 16.2H13.4', DOC, ''),
 0x25eb: ('building', rect(5, 3.6, 14, 16.8, 1.8) + 'M10 20.4V16.4H14V20.4', rect(5, 3.6, 14, 16.8, 1.8), dot(9.2, 7.9) + dot(14.8, 7.9) + dot(9.2, 12.1) + dot(14.8, 12.1)),
 0x2211: ('yearend', DOC + 'M14.6 10.2H9.3L12.2 13.4L9.3 16.6H14.6', DOC, ''),
 0x2696: ('scales', 'M12 3.8V20.2M8 20.2H16M4.6 7H19.4M5.6 7L3 13A2.8 2.8 0 0 0 8.2 13ZM18.4 7L15.8 13A2.8 2.8 0 0 0 21 13Z', 'M3 13A2.8 2.8 0 0 0 8.2 13ZM15.8 13A2.8 2.8 0 0 0 21 13Z', ''),
 0x25b3: ('ahead', 'M3.5 20.3H20.5M3.8 15.6L9 10.6L12.2 12.8L20.2 4.4M12.2 12.8L20.2 11.4', 'M12.2 12.8L20.2 4.4V11.4Z', ''),
 0x2611: ('ticked', rect(4, 4, 16, 16, 3.4) + 'M8.2 12.3L11 15L15.9 9.4', rect(4, 4, 16, 16, 3.4), ''),
 0x2610: ('box', rect(4, 4, 16, 16, 3.4), '', ''),
 0x279a: ('rise', 'M3.6 17.6L9.4 11.8L13 15.4L20.2 7.6M14.8 7H20.5V12.7', '', ''),
 0x2609: ('sprout', 'M12 20.6V11.8M12 12.2C12 8.4 9 6.2 4.2 6.2C4.2 10.2 7 12.2 12 12.2M12 15C12 10.4 15 7.8 19.8 7.8C19.8 12.4 17 15 12 15', 'M12 12.2C12 8.4 9 6.2 4.2 6.2C4.2 10.2 7 12.2 12 12.2ZM12 15C12 10.4 15 7.8 19.8 7.8C19.8 12.4 17 15 12 15Z', ''),
 0x2661: ('heart', HEART, HEART, ''),
 0x263c: ('cake', CAKE + 'M3.6 20.3H20.4M12 11.5V7.6M4.9 16C6.8 17.8 8 14.8 10 16.2C12 17.6 13 14.8 15 16.2C16.6 17.3 17.8 16.6 19.1 15.8', CAKE, dot(12, 4.6, 1.4)),
 0x2708: ('suitcase', SUIT + 'M8.7 7.5V5.5A1.7 1.7 0 0 1 10.4 3.8H13.6A1.7 1.7 0 0 1 15.3 5.5V7.5M8 7.5V20.2M16 7.5V20.2', SUIT, ''),
 0x265b: ('cup', CUP + 'M7.3 5.6H4.3V7A3.4 3.4 0 0 0 7.7 10.4M16.7 5.6H19.7V7A3.4 3.4 0 0 1 16.3 10.4M12 14.2V17.2M8.4 20.3H15.6M9.3 20.3C9.3 18.2 10.4 17.2 12 17.2C13.6 17.2 14.7 18.2 14.7 20.3', CUP, ''),
 0x26b2: ('search', circle(10.7, 10.7, 6.4) + 'M15.5 15.5L20.3 20.3', circle(10.7, 10.7, 6.4), ''),
 0x221e: ('onandon', 'M7.6 8.2A3.8 3.8 0 0 0 7.6 15.8C10.6 15.8 13.4 8.2 16.4 8.2A3.8 3.8 0 0 1 16.4 15.8C13.4 15.8 10.6 8.2 7.6 8.2Z', '', ''),
 0x2197: ('steps', 'M3.8 20V16H8.4V12H13V8H17.6V4H20.4M20.4 4V20H3.8', 'M3.8 20V16H8.4V12H13V8H17.6V4H20.4V20Z', ''),
 0x267b: ('kept', SHIELD + 'M12 15.4C9.4 13.6 8.6 12.5 8.6 11.3A1.8 1.8 0 0 1 12 10.5A1.8 1.8 0 0 1 15.4 11.3C15.4 12.5 14.6 13.6 12 15.4Z', SHIELD, ''),
 0x25c9: ('cloud', CLOUD + 'M15.6 5.6A3.7 3.7 0 0 1 20.6 10.2', CLOUD, ''),
 0x21c6: ('compare', 'M4 8H19.4M15.6 4.2L19.4 8L15.6 11.8M20 16H4.6M8.4 12.2L4.6 16L8.4 19.8', '', ''),
 0x21c4: ('swap', 'M4.5 11.2V9.4A3.2 3.2 0 0 1 7.7 6.2H19M15.9 3.1L19 6.2L15.9 9.3M19.5 12.8V14.6A3.2 3.2 0 0 1 16.3 17.8H5M8.1 14.7L5 17.8L8.1 20.9', '', ''),
 0x21c5: ('inout', 'M8 20V4.4M4.2 8.2L8 4.4L11.8 8.2M16 4V19.6M12.2 15.8L16 19.6L19.8 15.8', '', ''),
 0x2636: ('team', rect(9, 3.6, 6, 5, 1.4) + rect(3.4, 15.4, 6, 5, 1.4) + rect(14.6, 15.4, 6, 5, 1.4) + 'M12 8.6V12M6.4 15.4V13.6A1.6 1.6 0 0 1 8 12H16A1.6 1.6 0 0 1 17.6 13.6V15.4', rect(9, 3.6, 6, 5, 1.4), ''),
 0x260d: ('linked', circle(6.1, 12, 2.7) + circle(17.6, 6, 2.7) + circle(17.6, 18, 2.7) + 'M8.5 10.8L15.2 7.3M8.5 13.2L15.2 16.7', circle(6.1, 12, 2.7), ''),
 0x1f4a1: ('bulb', BULB + 'M9.6 20.6H14.4', BULB, ''),
 0x1f512: ('locked', LOCKB + 'M8 10.5V7.8A4 4 0 0 1 16 7.8V10.5', LOCKB, dot(12, 15.5, 1.4)),
 0x1f513: ('unlocked', LOCKB + 'M8 10.5V7.8A4 4 0 0 1 15.6 6.2', LOCKB, dot(12, 15.5, 1.4)),
 0x25c8: ('drop', DROP, 'M12 3.4C8.5 7.4 5.4 10.8 5.4 14.1A6.6 6.6 0 0 0 12 20.7Z', ''),
 0x2616: ('home', HOUSE + 'M3.4 11.4L12 4.2L20.6 11.4M9.6 20.3V15.2A1.2 1.2 0 0 1 10.8 14H13.2A1.2 1.2 0 0 1 14.4 15.2V20.3', HOUSE, ''),
 0x1f4c8: ('chart', 'M4 4V18A2.2 2.2 0 0 0 6.2 20.2H20.3M8 15.2L11.6 11.2L14.4 13.6L19.6 7.4', 'M8 15.2L11.6 11.2L14.4 13.6L19.6 7.4V17H8Z', ''),
 0x1f501: ('loop', 'M4.5 11.2V9.4A3.2 3.2 0 0 1 7.7 6.2H19M15.9 3.1L19 6.2L15.9 9.3M19.5 12.8V14.6A3.2 3.2 0 0 1 16.3 17.8H5M8.1 14.7L5 17.8L8.1 20.9', '', ''),
 0x1f9fe: ('receipt', RCPT + 'M9.3 8H14.7M9.3 11.8H14.7', RCPT, ''),
 0x1f4cb: ('clipboard', CLIP + rect(9, 3, 6, 3.8, 1.2) + 'M9 11.4H15M9 15.4H13', CLIP, ''),
 0x1f4c4: ('sheet', DOC + 'M13.5 3.5V8.5H18.5M9 12.6H15M9 16.2H13.4', DOC, ''),
 0x1f4be: ('save', SAVE + 'M8 4V8.6H14V4M7.6 20V14.2H16.4V20', SAVE, ''),
 0x2600: ('sun', circle(12, 12, 4) + 'M12 2.8V4.6M12 19.4V21.2M2.8 12H4.6M19.4 12H21.2M5.5 5.5L6.8 6.8M17.2 17.2L18.5 18.5M18.5 5.5L17.2 6.8M6.8 17.2L5.5 18.5', circle(12, 12, 4), ''),
 0x263d: ('moon', MOON, MOON, ''),
 0x1f4da: ('book', BOOK + 'M12 6.6V20', BOOK, ''),
 0x1f4b0: ('coin', circle(12, 12, 8.8) + SACK, circle(12, 12, 8.8), ''),
 0x23f0: ('clock', circle(12, 12, 8.7) + 'M12 7.2V12L15.2 14', circle(12, 12, 8.7), ''),
 0x23f8: ('pause', circle(12, 12, 8.7) + 'M9.8 8.8V15.2M14.2 8.8V15.2', circle(12, 12, 8.7), ''),
 0x2298: ('never', circle(12, 12, 8.7) + 'M5.9 5.9L18.1 18.1', circle(12, 12, 8.7), ''),
 0x2297: ('no', circle(12, 12, 8.7) + 'M9 9L15 15M15 9L9 15', circle(12, 12, 8.7), ''),
 0x2699: ('settings', 'M4 7.5H12.4M17.6 7.5H20M4 16.5H6.4M11.6 16.5H20' + circle(15, 7.5, 2.6) + circle(9, 16.5, 2.6), circle(15, 7.5, 2.6) + circle(9, 16.5, 2.6), ''),
 0x27a6: ('leave', 'M13.6 4H6.6A2.2 2.2 0 0 0 4.4 6.2V17.8A2.2 2.2 0 0 0 6.6 20H13.6M10 12H20.2M16.4 8.2L20.2 12L16.4 15.8', '', ''),
 0x1f511: ('key', circle(8.2, 15.4, 4.5) + 'M11.4 12.2L20 3.8M16.4 7.3L19.2 10.1', circle(8.2, 15.4, 4.5), ''),
 0x1f52e: ('ball', circle(12, 10.6, 7.2) + 'M7.2 16.2L5.8 20.4H18.2L16.8 16.2M8.6 9.8A3.8 3.8 0 0 1 11.4 7', circle(12, 10.6, 7.2), ''),
 # the menu's own
 0xe101: ('paydays', CAL + 'M3.5 10H20.5M8 3.3V6.6M16 3.3V6.6M14.1 13.6C13.8 12.9 13 12.6 12 12.6C10.9 12.6 10 13 10 13.9C10 15.9 14.2 14.8 14.2 16.7C14.2 17.5 13.2 18 12 18C10.9 18 10.1 17.6 9.8 16.9', 'M3.5 10H20.5V7.6A2.6 2.6 0 0 0 17.9 5H6.1A2.6 2.6 0 0 0 3.5 7.6Z', '', 1.6),
 0xe102: ('layers', LAYER + 'M3.4 12L12 16.5L20.6 12M3.4 15.9L12 20.4L20.6 15.9', LAYER, ''),
 0xe103: ('checked', circle(10.7, 10.7, 6.7) + 'M15.7 15.7L20.4 20.4M7.9 10.9L10 13L13.6 8.9', circle(10.7, 10.7, 6.7), ''),
 0xe104: ('signed', DOC + 'M13.5 3.5V8.5H18.5M8.6 16.6C10 12.6 11.4 11.8 11.4 13.6C11.4 15.4 10.8 16.8 12 16.4C13 16 13 14.8 13.8 15.2C14.4 15.6 14.4 16.4 15.6 16.2', DOC, '', 1.6),
 0xe105: ('bars', rect(4, 13, 4, 7.2, 1.2) + rect(10, 8.6, 4, 11.6, 1.2) + rect(16, 4, 4, 16.2, 1.2), rect(16, 4, 4, 16.2, 1.2) + rect(10, 8.6, 4, 11.6, 1.2), ''),
 0xe106: ('personplus', circle(10, 8, 3.9) + 'M3.4 20C3.8 16 6.4 14.3 10 14.3C11.9 14.3 13.5 14.8 14.7 15.7M18 12.6V18.6M15 15.6H21', circle(10, 8, 3.9), ''),
 0xe107: ('pie', 'M10.8 4.4A8 8 0 1 0 19.6 13.2H12.4A1.6 1.6 0 0 1 10.8 11.6ZM14.6 3.4A8.2 8.2 0 0 1 20.6 9.4H15.6A1 1 0 0 1 14.6 8.4Z', 'M14.6 3.4A8.2 8.2 0 0 1 20.6 9.4H15.6A1 1 0 0 1 14.6 8.4Z', ''),
 0xe108: ('umbrella', UMB + 'M12 3V4M12 12.6V18.4A2.1 2.1 0 0 0 16.2 18.4', UMB, ''),
 0xe109: ('list', 'M11 6.2H20.4M11 12H20.4M11 17.8H20.4M3.6 6.2L5 7.6L7.6 4.8M3.6 12L5 13.4L7.6 10.6M3.6 17.8L5 19.2L7.6 16.4', '', ''),
 0xe10a: ('handset', rect(6.5, 3, 11, 18, 2.5) + 'M10.6 17.8H13.4M12 7V12.4M9.7 10.3L12 12.6L14.3 10.3', rect(6.5, 3, 11, 18, 2.5), ''),
 0xe10c: ('compass', circle(12, 12, 8.8) + 'M15.8 8.2L13.7 13.7L8.2 15.8L10.3 10.3Z', circle(12, 12, 8.8), ''),
 0xe10d: ('bank', 'M3.8 9.4L12 4L20.2 9.4ZM6.2 9.4V16.6M10.1 9.4V16.6M13.9 9.4V16.6M17.8 9.4V16.6M4.6 16.6H19.4M3.4 20.2H20.6', 'M3.8 9.4L12 4L20.2 9.4Z', ''),
 0xe10e: ('wallet', WALL + 'M20.5 10.9H15.9A2.5 2.5 0 0 0 15.9 15.9H20.5M5.4 6.8L14.6 3.8A1.2 1.2 0 0 1 16.2 5V6.8', WALL, dot(16.1, 13.4, 1.0)),
 0xe111: ('percent', circle(12, 12, 8.8) + 'M9 15L15 9', circle(12, 12, 8.8), dot(9.3, 9.3, 1.35) + dot(14.7, 14.7, 1.35)),
 0xe112: ('people', circle(9, 8.3, 3.7) + 'M2.9 19.7C3.2 15.8 5.6 14.2 9 14.2C12.4 14.2 14.8 15.8 15.1 19.7M15.4 4.9A3.7 3.7 0 0 1 15.4 11.7M17.6 14.6C19.8 15.3 20.9 17 21.1 19.7', circle(9, 8.3, 3.7), ''),
 0xe113: ('speak', SPEAK + 'M12 7.4V10.8', SPEAK, dot(12, 13.3, 1.1)),
 0xe115: ('peak', 'M2.9 20L9.6 9.4L13 14.6L15.3 11.4L21.1 20ZM9.6 9.4V3.4L14 5L9.6 6.7', 'M2.9 20L9.6 9.4L13 14.6L15.3 11.4L21.1 20Z', ''),
 0x25d0: ('halfdark', circle(12, 12, 8.7), '', 'M12 3.3A8.7 8.7 0 0 0 12 20.7Z'),
 0x25d1: ('halflight', circle(12, 12, 8.7), '', 'M12 3.3A8.7 8.7 0 0 1 12 20.7Z'),
 0xe117: ('plus', 'M12 4.8V19.2M4.8 12H19.2', '', '', 2.0),
 0xe118: ('code', rect(4, 4, 6, 6, 1.3) + rect(14, 4, 6, 6, 1.3) + rect(4, 14, 6, 6, 1.3) + 'M14.4 14.4V16.6M19.6 14.4V14.5M17 17.2V19.6M19.8 18V19.6M14.4 19.6V19.7', rect(4, 4, 6, 6, 1.3) + rect(14, 4, 6, 6, 1.3) + rect(4, 14, 6, 6, 1.3), ''),
 0xe119: ('text', SPEAK + 'M7.8 8.6H16.2M7.8 12H13', SPEAK, ''),
 0xe116: ('tiles', TILE(4, 4) + TILE(13, 4) + TILE(4, 13) + TILE(13, 13), TILE(4, 4) + TILE(13, 13), ''),
}
SAME = {0x1f3af: 0x25ce, 0x2728: 0x2736, 0x229e: 0xe116, 0x1f4c5: 0x25a6, 0x25d4: 0x25f7, 0x1f50d: 0x26b2, 0x26bf: 0x1f511}
U, LINE, MID = 1000, 1.75, 362      # MID: the middle of a capital letter of Inter, so a sign sits level with the words beside it

def shape(d, width=None):
    p = Path(); parse_path(d, p.getPen()); p.convertConicsToQuads(.02)
    if width:
        p.stroke(width, LineCap.ROUND_CAP, LineJoin.ROUND_JOIN, 4); p.convertConicsToQuads(.02); p.simplify(fix_winding=True, keep_starting_points=False)
    return p
def glyph(paths, size):
    k = size * U / 24; whole = Path()
    for i, p in enumerate(paths):
        whole = p if i == 0 else op(whole, p, PathOp.UNION)
    whole.simplify(fix_winding=True)
    pen = TTGlyphPen(None); whole.draw(TransformPen(Cu2QuPen(pen, 1.0, reverse_direction=True), (k, 0, 0, -k, 0, MID + 12 * k)))
    return pen.glyph()

def build(out):
    order, glyphs, metrics, cmap, colr = ['.notdef'], {'.notdef': TTGlyphPen(None).glyph()}, {'.notdef': (600, 0)}, {}, {}
    for code, v in S.items():
        name, s, f, d = v[:4]; w = v[4] if len(v) > 4 else LINE; size = v[5] if len(v) > 5 else 1.25
        # the soft fill shows between the lines only: under them it would make the lines look heavier
        line = [shape(s, w)] + ([shape(d)] if d else [])
        order.append(name); glyphs[name] = glyph(line, size); metrics[name] = (round(size * U), 0); cmap[code] = name
        if f:
            soft = op(shape(f), line[0], PathOp.DIFFERENCE); n2 = name + '.soft'; order.append(n2); glyphs[n2] = glyph([soft], size); metrics[n2] = (round(size * U), 0)
            paint = lambda g, a: {'Format': ot.PaintFormat.PaintGlyph, 'Glyph': g, 'Paint': {'Format': ot.PaintFormat.PaintSolid, 'PaletteIndex': 0xFFFF, 'Alpha': a}}
            colr[name] = {'Format': ot.PaintFormat.PaintColrLayers, 'Layers': [paint(n2, .2), paint(name, 1)]}
    for a, b in SAME.items(): cmap[a] = cmap[b]
    fb = FontBuilder(U, isTTF=True); fb.setupGlyphOrder(order); fb.setupCharacterMap(cmap, uvs=[(c, 0xFE0E, None) for c in cmap if c < 0xE000 or c > 0xFFFF]);   # U+FE0E after a sign ("plain, not an emoji") is this same drawing
    fb.setupGlyf(glyphs)
    g = fb.font['glyf']; fb.setupHorizontalMetrics({n: (m[0], getattr(g[n], 'xMin', 0) or 0) for n, m in metrics.items()})
    fb.setupHorizontalHeader(ascent=969, descent=-241); fb.setupOS2(sTypoAscender=969, sTypoDescender=-241, sTypoLineGap=0, usWinAscent=969, usWinDescent=241, sCapHeight=727, sxHeight=546)
    fb.setupNameTable({'familyName': 'Book Signs', 'styleName': 'Regular', 'version': '2', 'copyright': 'Drawn for Roost and HiStak'}); fb.setupPost(keepGlyphNames=False)
    fb.font['COLR'] = buildCOLR(colr, version=1, glyphMap=fb.font.getReverseGlyphMap()); fb.font['CPAL'] = buildCPAL([[(0, 0, 0, 1)]])
    fb.font['head'].created = fb.font['head'].modified = 3881692800   # the same file each time
    fb.font.recalcTimestamp = False; fb.font.flavor = 'woff2'; fb.save(out)
    codes, runs = sorted(cmap), []
    for c in codes:
        if runs and runs[-1][1] == c - 1: runs[-1][1] = c
        else: runs.append([c, c])
    return len(S), os.path.getsize(out), ','.join(f'U+{a:X}' + (f'-{b:X}' if b > a else '') for a, b in runs)

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'vendor', 'fonts', 'signs-2.woff2')
    print('%d signs, %d bytes\n%s' % build(out))
