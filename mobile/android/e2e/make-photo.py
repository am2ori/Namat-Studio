#!/usr/bin/env python3
# Makes src/main/assets/photo.heic, the test photo: `pip install pillow pillow-heif`, then run this file.
#
# It lies on its side (1280 x 640) and says so (turn a quarter: upright it is 640 x 1280, magenta over lime). Both sides
# are multiples of 64, so the encoder pads nothing and writes no "clap" box: Android 11 ignores that box and would show
# the padding. The two colours are none that the app's interface has, so a screenshot can be searched for them.
import pathlib

import pillow_heif
from PIL import Image

pillow_heif.register_heif_opener()

photo = Image.new('RGB', (1280, 640), (230, 0, 230))
photo.paste((150, 230, 0), (640, 0, 1280, 640))
notes = Image.Exif()
notes[0x0112] = 6  # turn a quarter clockwise
notes[0x010E] = 'NAMAT-SECRET-PLACE'
place = notes.get_ifd(0x8825)  # GPS, an invented spot
place[1], place[2], place[3], place[4] = 'N', (24.0, 42.0, 0.0), 'E', (46.0, 40.0, 0.0)
notes[0x8825] = place

target = pathlib.Path(__file__).parent / 'src/main/assets/photo.heic'
photo.save(target, exif=notes.tobytes(), quality=90)

written = target.read_bytes()
size = written[written.index(b'ispe') + 8 : written.index(b'ispe') + 16]
assert b'clap' not in written, 'the encoder padded the picture'
assert (int.from_bytes(size[:4]), int.from_bytes(size[4:])) == (1280, 640), 'the stored size is not the real one'
assert b'irot' in written and b'NAMAT-SECRET-PLACE' in written
assert Image.open(target).size == (640, 1280), 'upright it is not twice as high as wide'
print(f'{target}: {len(written)} bytes')
