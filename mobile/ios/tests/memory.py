"""The most memory the app and the page held: over the whole run, and between the marks of the tests.

memory.py <log of the tests> <samples: time, process, kilobytes>
"""
import re
import sys

marks = [(int(at), name) for name, at in re.findall(r"NAMAT-MARK ([\w-]+) (\d+)", open(sys.argv[1], errors="replace").read())]
samples = [line.split() for line in open(sys.argv[2])]


def peak(process, start=0, end=float("inf")):
    found = [int(kb) for at, name, kb in samples if name == process and start <= int(at) <= end]
    return f"{max(found) // 1024} MB" if found else "not seen"


for process in ("app", "page"):
    print(f"NAMAT-RESULT peak memory of the {process}, all tests: {peak(process)}")
    for (start, name), (end, _) in zip(sorted(marks), sorted(marks)[1:]):
        if name != "done":
            print(f"NAMAT-RESULT memory of the {process}, from '{name}' on: {peak(process, start, end)}")
