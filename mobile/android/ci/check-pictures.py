#!/usr/bin/env python3
"""The pictures of one size: every scene in both languages, of that many pixels, PNG without a channel for transparency.

    python3 check-pictures.py folder-of-the-size width height
"""
import glob
import json
import os
import struct
import sys

folder, width, height = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
scenes = os.path.join(os.path.dirname(__file__), '..', '..', 'store-pictures', 'scenes.json')
with open(scenes, encoding='utf-8') as file:
    names = [f'{n}-{scene["id"]}.png' for n, scene in enumerate(json.load(file)['scenes'], 1)]
faults = []
for language in ('ar', 'en'):
    for name in names:
        path = os.path.join(folder, language, name)
        if not os.path.isfile(path):
            faults.append(f'{language}/{name}: missing')
            continue
        with open(path, 'rb') as file:
            head = file.read(33)
            rest = file.read()
        size = struct.unpack('>II', head[16:24])
        if head[:8] != b'\x89PNG\r\n\x1a\n' or size != (width, height):
            faults.append(f'{language}/{name}: {size[0]}x{size[1]}, not {width}x{height}')
        # colour type 2 is red, green, blue; a palette or grey picture could carry transparency in a tRNS chunk
        if head[25] != 2 or b'tRNS' in rest:
            faults.append(f'{language}/{name}: may be see-through (colour type {head[25]})')
print(f'pictures: {len(glob.glob(os.path.join(folder, "*", "*.png")))} of {2 * len(names)}, {len(faults)} faults')
for fault in faults:
    print(f'  {fault}')
sys.exit(1 if faults else 0)
