"""Writes the PDFs the measurements use: large scanned-like files, a long document, a form with a field at the bottom."""
import os
import sys


def write(path, objects, root):
    """`objects` maps number to bytes (or a list of byte pieces); writes them with a correct cross-reference table."""
    offsets = {}
    with open(path, 'wb') as out:
        out.write(b'%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')
        for number in sorted(objects):
            offsets[number] = out.tell()
            out.write(b'%d 0 obj\n' % number)
            body = objects[number]
            for piece in body() if callable(body) else [body]:
                out.write(piece)
            out.write(b'\nendobj\n')
        start = out.tell()
        count = max(objects) + 1
        out.write(b'xref\n0 %d\n0000000000 65535 f \n' % count)
        for number in range(1, count):
            out.write(b'%010d 00000 n \n' % offsets[number])
        out.write(b'trailer\n<< /Size %d /Root %d 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (count, root, start))


def stream(dictionary, data):
    return b'<< %s /Length %d >>\nstream\n' % (dictionary, len(data)) + data + b'\nendstream'


def document(path, pages):
    """`pages` is a list of (content, image or None). Object 1 is the catalog, 2 the page tree, 3 the font."""
    objects = {3: b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'}
    kids = []
    number = 4
    for content, image in pages:
        page, body = number, number + 1
        number += 2
        resources = b'/Font << /F1 3 0 R >>'
        if image:
            picture, number = number, number + 1
            resources += b' /XObject << /Im %d 0 R >>' % picture
            objects[picture] = image
        objects[body] = stream(b'', content)
        objects[page] = (b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << %s >> /Contents %d 0 R >>'
                         % (resources, body))
        kids.append(b'%d 0 R' % page)
    objects[2] = b'<< /Type /Pages /Count %d /Kids [%s] >>' % (len(kids), b' '.join(kids))
    objects[1] = b'<< /Type /Catalog /Pages 2 0 R >>'
    write(path, objects, 1)


def scanned(path, megabytes):
    """Pages of one picture of 2 MB each, of noise so that nothing can shrink it."""
    width, height = 700, 1000
    info = b'/Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceRGB /BitsPerComponent 8' % (width, height)

    def picture():
        yield stream(info, os.urandom(width * height * 3))

    pages = [(b'q 595 0 0 842 0 0 cm /Im Do Q', picture)] * max(1, round(megabytes * 1024 * 1024 / (width * height * 3)))
    document(path, pages)


def long_text(path, count):
    pages = []
    for page in range(1, count + 1):
        lines = b''.join(b'(Page %d line %d: the quick brown fox jumps over the lazy dog.) Tj 0 -16 Td ' % (page, line)
                         for line in range(1, 46))
        pages.append((b'BT /F1 12 Tf 50 790 Td ' + lines + b'ET', None))
    document(path, pages)


def form(path):
    """One page with a text field at its very bottom."""
    content = b'BT /F1 14 Tf 50 790 Td (A field waits at the bottom of this page.) Tj ET'
    write(path, {
        1: b'<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] /DR << /Font << /Helv 3 0 R >> >> '
           b'/DA (/Helv 12 Tf 0 g) >> >>',
        2: b'<< /Type /Pages /Count 1 /Kids [4 0 R] >>',
        3: b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        4: b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> '
           b'/Contents 5 0 R /Annots [6 0 R] >>',
        5: stream(b'', content),
        6: b'<< /Type /Annot /Subtype /Widget /FT /Tx /T (bottom) /Rect [50 20 545 50] /F 4 /P 4 0 R '
           b'/DA (/Helv 12 Tf 0 g) /MK << /BC [0 0 1] >> >>',
    }, 1)


if __name__ == '__main__':
    folder = sys.argv[1]
    os.makedirs(folder, exist_ok=True)
    for size in [int(s) for s in sys.argv[2:]]:
        scanned(os.path.join(folder, f'scan-{size}mb.pdf'), size)
    long_text(os.path.join(folder, 'pages-300.pdf'), 300)
    form(os.path.join(folder, 'field.pdf'))
