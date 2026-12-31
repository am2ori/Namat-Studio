"""
Measures reading a large native copy in pieces (Range requests against one blob), on the running emulator with the
debug app installed. `python3 probe.py 300 500`: sizes in MB. Prints what the page said and the memory in each phase.
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time

APP = 'studio.namat.pdf'
HERE = os.path.dirname(os.path.abspath(__file__))
PIECE = 65536


def adb(*arguments, check=True):
    return subprocess.run(['adb', *arguments], check=check, capture_output=True, text=True, errors='replace').stdout


def as_app(command):
    adb('shell', f'run-as {APP} sh -c "{command}"')


def memory():
    """Anonymous memory and swap in MB of the app's process and of the processes drawing pages."""
    listing = adb('shell', 'ps -A -o PID,NAME', check=False)
    totals = [0, 0]
    for line in listing.splitlines():
        parts = line.split()
        if len(parts) != 2:
            continue
        pid, name = parts
        kind = 0 if name == APP else 1 if 'webview' in name and 'sandboxed_process' in name else None
        if kind is None:
            continue
        status = adb('shell', f'cat /proc/{pid}/status', check=False)
        totals[kind] += sum(int(n) for n in re.findall(r'(?:RssAnon|VmSwap):\s+(\d+) kB', status)) // 1024
    return totals


def run_pass(name, script, phases):
    """Starts one script in the page and samples memory until it is done."""
    with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False) as file:
        file.write(script)
    adb('push', file.name, f'/data/local/tmp/{name}')
    as_app(f'cp /data/local/tmp/{name} files/{name}')
    adb('logcat', '-c')
    adb('shell', f'am start -W -n {APP}/.MainActivity --es namat.test.probe {name}')
    seen, phase, end = 0, 'start', time.monotonic() + 600
    while time.monotonic() < end:
        app, page = memory()
        lines = [line.split('NAMAT-READ: ', 1)[-1].split('NAMAT-READ : ', 1)[-1]
                 for line in adb('logcat', '-d', '-s', 'NAMAT-READ').splitlines() if 'NAMAT-READ' in line]
        for line in lines[seen:]:
            print('  ' + line, flush=True)
            if ' phase ' in line:
                phase = line.split(' phase ')[1]
        seen = len(lines)
        peak = phases.setdefault(phase, [0, 0])
        peak[0], peak[1] = max(peak[0], app), max(peak[1], page)
        if lines and lines[-1] == 'done':
            return True
        if page == 0 and phase != 'start':
            print(f'  the process drawing the page was ended during "{phase}"')
            return False
    print('  not finished in ten minutes')
    return False


def measure(megabytes):
    size = megabytes * 1024 * 1024
    pieces = []
    with tempfile.NamedTemporaryFile(delete=False) as file:
        for _ in range(megabytes):
            file.write(os.urandom(1024 * 1024))
    with open(file.name, 'rb') as data:
        for at in (0, size // 2 + 12345, size - PIECE):
            data.seek(at)
            pieces.append({'at': at, 'sha': hashlib.sha256(data.read(PIECE)).hexdigest()})
    print(f'## {megabytes} MB, ' + adb('shell', 'cat /proc/meminfo').splitlines()[0])
    adb('shell', f'am force-stop {APP}')
    adb('push', file.name, '/data/local/tmp/probe.bin')
    os.unlink(file.name)
    as_app('mkdir -p files && cp /data/local/tmp/probe.bin files/probe.bin')
    adb('shell', 'rm /data/local/tmp/probe.bin')
    adb('shell', f'am start -W -n {APP}/.MainActivity')
    time.sleep(8)  # the start screen is up and its memory settled: there is nothing else to wait on from outside

    with open(os.path.join(HERE, 'probe.js')) as source:
        script = source.read()
    script = (script.replace('__URL__', f'https://localhost/_capacitor_file_/data/user/0/{APP}/files/probe.bin')
              .replace('__SIZE__', str(size)).replace('__PIECES__', json.dumps(pieces)))
    phases = {}
    if run_pass('probe1.js', script.replace('__PASS__', 'first'), phases):
        adb('shell', 'input keyevent KEYCODE_HOME')
        time.sleep(60)  # the scenario: a minute in the background
        adb('shell', f'am start -W -n {APP}/.MainActivity')
        run_pass('probe2.js', script.replace('__PASS__', 'after-background'), phases)
    for phase, (app, page) in phases.items():
        print(f'  memory during {phase}: app {app} MB, page {page} MB')
    as_app('rm -f files/probe.bin files/probe1.js files/probe2.js')


if __name__ == '__main__':
    for argument in sys.argv[1:]:
        measure(int(argument))
