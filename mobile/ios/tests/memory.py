"""The most memory the app and the page held: over the whole run, and while the large file was opened and saved.

memory.py <log of the tests> <samples: time, process, kilobytes>
"""
import re
import sys

marks = dict((name, int(at)) for name, at in re.findall(r"NAMAT-MARK (\w+) (\d+)", open(sys.argv[1], errors="replace").read()))
samples = [line.split() for line in open(sys.argv[2])]


def peak(process, start=0, end=float("inf")):
    found = [int(kb) for at, name, kb in samples if name == process and start <= int(at) <= end]
    return max(found) // 1024 if found else None


for process in ("app", "page"):
    print(f"NAMAT-RESULT peak memory of the {process}, all tests: {peak(process)} MB")
    if {"open", "save", "saved"} <= marks.keys():
        print(f"NAMAT-RESULT large file, {process}: before {peak(process, marks['open'] - 3, marks['open'])} MB, "
              f"opening {peak(process, marks['open'], marks['save'])} MB, saving {peak(process, marks['save'], marks['saved'])} MB")
