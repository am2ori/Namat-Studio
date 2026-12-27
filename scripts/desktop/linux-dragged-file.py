"""A small window to drag files from, like a folder of the file manager. Used by scripts/desktop/linux-computer.mjs."""
import pathlib
import sys

import gi

gi.require_version("Gdk", "3.0")
gi.require_version("Gtk", "3.0")
from gi.repository import Gdk, Gtk  # noqa: E402

window = Gtk.Window(title="NamatDragSource", type_hint=Gdk.WindowTypeHint.UTILITY)
window.set_keep_above(True)
window.set_default_size(140, 100)
box = Gtk.EventBox()
box.add(Gtk.Label(label="files"))
window.add(box)
box.drag_source_set(Gdk.ModifierType.BUTTON1_MASK, [], Gdk.DragAction.COPY)
box.drag_source_add_uri_targets()
uris = [pathlib.Path(name).as_uri() for name in sys.argv[1:]]
box.connect("drag-data-get", lambda _w, _c, data, _i, _t: data.set_uris(uris))
box.connect("drag-end", lambda *_: Gtk.main_quit())
window.show_all()
window.move(0, 380)
Gtk.main()
