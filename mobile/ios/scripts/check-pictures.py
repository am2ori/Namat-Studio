"""Checks the store pictures by their files: the size of each device and no transparency, 7 scenes in each language.

    python3 check-pictures.py <folder with iphone/, iphone-large/ and ipad/> [device ...]

Named devices alone are checked where a run takes the pictures of only some.
"""
import pathlib
import struct
import sys

SIZES = {'iphone': (1206, 2622), 'iphone-large': (1320, 2868), 'ipad': (2064, 2752)}


def faults(folder, devices):
    found = []
    for device in devices:
        size = SIZES[device]
        for language in ('ar', 'en'):
            pictures = sorted((folder / device / language).glob('*.png'))
            if len(pictures) != 7:
                found.append(f'{device}/{language}: {len(pictures)} pictures, not 7')
            for picture in pictures:
                head = picture.read_bytes()[:33]
                width, height = struct.unpack_from('>II', head, 16)
                kind = head[25]
                if (width, height) != size:
                    found.append(f'{picture.relative_to(folder)}: {width}x{height}, not {size[0]}x{size[1]}')
                if kind != 2:
                    found.append(f'{picture.relative_to(folder)}: PNG colour type {kind}, not 2 (RGB without alpha)')
    return found


if __name__ == '__main__':
    wrong = faults(pathlib.Path(sys.argv[1]), sys.argv[2:] or list(SIZES))
    print('\n'.join(wrong) or 'Every picture has its size and no transparency.')
    sys.exit(1 if wrong else 0)
