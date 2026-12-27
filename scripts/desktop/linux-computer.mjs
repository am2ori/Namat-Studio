/**
 * The installed app on a Linux desktop, for scripts/desktop-functions-test.mjs: the real program, with a real mouse and
 * keyboard (xdotool), and its page read through WebKitWebDriver. Needs a display with a window manager (openbox),
 * dbus-daemon, xdotool, wmctrl, xclip, setxkbmap, x11-utils, scrot, poppler-utils and webkit2gtk-driver.
 */
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { until } from './until.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DRIVER_PORT = 4456;
const DATA = ['.local/share/studio.namat.pdf', '.cache/studio.namat.pdf', '.config/studio.namat.pdf'];
/** Places on the keyboard (evdev), so that a key means what the chosen layout says, as on a real keyboard. */
const PLACES = {
  Control: 37, Shift: 50, Alt: 64, Escape: 'Escape', Enter: 36, Tab: 23, Backspace: 22, Slash: 61, Space: 65, Delete: 119,
  F3: 69,
  F4: 70, F5: 71, F7: 73, F11: 95, F12: 96, Left: 113, Right: 114, Digit0: 19, Equal: 21, Minus: 20,
  KeyQ: 24, KeyW: 25, KeyE: 26, KeyR: 27, KeyT: 28, KeyY: 29, KeyU: 30, KeyI: 31, KeyO: 32, KeyP: 33,
  KeyA: 38, KeyS: 39, KeyD: 40, KeyF: 41, KeyG: 42, KeyH: 43, KeyJ: 44, KeyK: 45, KeyL: 46,
  KeyZ: 52, KeyX: 53, KeyC: 54, KeyV: 55, KeyB: 56, KeyN: 57, KeyM: 58,
}; // prettier-ignore

export async function linuxComputer({ program, work }) {
  const links = join(work, 'opened-links.txt');
  const bin = join(work, 'bin');
  mkdirSync(bin, { recursive: true });
  // The user's browser: writes down what it was asked to open.
  writeFileSync(join(bin, 'xdg-open'), `#!/bin/sh\nprintf '%s\\n' "$1" >> '${links}'\n`);
  chmodSync(join(bin, 'xdg-open'), 0o755);
  const bus = spawnSync('dbus-daemon', ['--session', '--fork', '--print-address=1', '--print-pid=1'], {
    encoding: 'utf8',
  }).stdout.split('\n');
  const env = {
    ...process.env,
    PATH: bin + delimiter + process.env.PATH,
    DBUS_SESSION_BUS_ADDRESS: bus[0],
    GDK_BACKEND: 'x11',
    LC_ALL: 'C.UTF-8', // names of windows are Arabic
    GTK_USE_PORTAL: '0',
    WEBKIT_DISABLE_DMABUF_RENDERER: '1',
  };
  const run = (command, args, options = {}) => {
    const result = spawnSync(command, args, { env, encoding: 'utf8', maxBuffer: 1 << 26, ...options });
    if (result.error) throw result.error;
    return (result.stdout ?? '').trim();
  };
  const xdo = (...args) => run('xdotool', args.map(String));
  xdo('getmouselocation'); // fails here and not later when there is no display

  const words = join(work, 'program.log');
  const log = openSync(words, 'a');
  let driver;
  let session;
  async function ask(method, path, body) {
    const answer = await fetch(`http://127.0.0.1:${DRIVER_PORT}${path}`, {
      method,
      body: body && JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(60_000),
    });
    const { value } = await answer.json();
    if (value?.error) throw new Error(`${value.error}: ${value.message}`);
    return value;
  }

  /** Every window on the screen, menus and dialogs too. */
  const windows = () =>
    [
      ...run('xwininfo', ['-root', '-tree']).matchAll(
        /^\s+(0x\w+) (?:"(.*)"|\(has no name\)): \((.*?)\)\s+(\d+)x(\d+)\S+\s+\+-?\d+\+(-?\d+)/gm
      ),
    ]
      .map(([, id, title = '', kind, width, height, y]) => ({
        id,
        title,
        kind,
        width: +width,
        height: +height,
        y: +y,
      }))
      .filter((w) => w.width > 20 && w.height > 20 && /namat/i.test(w.kind))
      .filter((w) => /IsViewable/.test(run('xwininfo', ['-id', w.id])));
  const main = () => windows().find((w) => w.title.startsWith('Namat Studio — '));
  const others = () => windows().filter((w) => w.id !== main()?.id);
  // Only the program itself, not what was given its path as an argument.
  const itself = `^${program}( |$)`;
  const running = () => spawnSync('pgrep', ['-f', itself]).status === 0;

  const press = async (combo) => {
    xdo('key', combo.split('+').map((name) => PLACES[name] ?? fail(name)).join('+')); // prettier-ignore
    await sleep(350);
  };
  const fail = (name) => {
    throw new Error(`no such key: ${name}`);
  };
  const keyboard = (language) => run('setxkbmap', ['-layout', language === 'ar' ? 'ara' : 'us']);
  const type = async (text) => {
    keyboard('en');
    xdo('type', '--delay', '8', '--', text);
    await sleep(400);
  };

  const computer = {
    system: 'linux',
    async open(files = []) {
      driver?.kill(); // it serves one session, and that ended with the program
      await sleep(200);
      driver = spawn('WebKitWebDriver', [`--port=${DRIVER_PORT}`], {
        env: { ...env, TAURI_AUTOMATION: 'true', TAURI_WEBVIEW_AUTOMATION: 'true' },
        stdio: ['ignore', log, log],
        cwd: work,
      });
      await until('the driver', 10, () => fetch(`http://127.0.0.1:${DRIVER_PORT}/status`));
      const options = { binary: program, args: files };
      const made = await ask('POST', '/session', {
        capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': options } },
      });
      session = `/session/${made.sessionId}`;
      await until('the window', 8, main);
      run('wmctrl', ['-i', '-a', main().id]);
    },
    /** The user double-clicks a file while the app may be open. */
    doubleClick: (file) => spawn(program, [file], { env, stdio: 'ignore', detached: true }).unref(),
    page: (body, ...args) =>
      ask('POST', `${session}/execute/async`, {
        script: `const done = arguments[arguments.length - 1];
          Promise.resolve().then(() => (${body}).apply(null, [...arguments].slice(0, -1)))
            .then((value) => done({ value: value === undefined ? null : value }), (error) => done({ error: String(error) }));`,
        args,
      }).then((answer) => {
        if (answer?.error) throw new Error(answer.error);
        return answer?.value;
      }),
    press,
    keyboard,
    type,
    async click(x, y, { button = 'left' } = {}) {
      xdo('mousemove', '--window', main().id, Math.round(x), Math.round(y));
      await sleep(80);
      xdo('click', { left: 1, middle: 2, right: 3 }[button]);
      await sleep(350);
    },
    async select(from, to) {
      xdo('mousemove', '--window', main().id, Math.round(from.x), Math.round(from.y), 'mousedown', 1);
      for (let i = 1; i <= 5; i += 1) {
        const at = (a, b) => Math.round(a + ((b - a) * i) / 5);
        xdo('mousemove', '--window', main().id, at(from.x, to.x), at(from.y, to.y));
        await sleep(60);
      }
      xdo('mouseup', 1);
      await sleep(300);
    },
    async wheel(x, y, steps, held) {
      xdo('mousemove', '--window', main().id, x, y, 'keydown', PLACES[held]);
      xdo('click', '--repeat', Math.abs(steps), '--delay', 80, steps > 0 ? 4 : 5);
      xdo('keyup', PLACES[held]);
      await sleep(300);
    },
    /** Drags files from a window that plays the file manager onto the app. */
    async drop(files, look = () => {}) {
      const manager = spawn(
        process.env.PYTHON_WITH_GTK ?? 'python3',
        [join(HERE, 'linux-dragged-file.py'), ...files],
        {
          env,
          stdio: ['ignore', 'ignore', 'inherit'],
        }
      );
      const id = await until(
        'the file manager',
        10,
        () => run('xdotool', ['search', '--onlyvisible', '--name', 'NamatDragSource']).split('\n')[0]
      );
      await sleep(400);
      xdo('mousemove', '--window', id, 60, 50, 'mousedown', 1);
      for (let i = 1; i <= 12; i += 1) {
        xdo('mousemove', '--window', main().id, 160 + i * 40, 400);
        await sleep(70);
      }
      await sleep(400);
      await look('over');
      xdo('mouseup', 1);
      await sleep(700);
      await look('dropped');
      manager.kill();
    },
    printDialog: () => others().find((w) => /^print$|طباعة/i.test(w.title)),
    /** Prints with the dialog of the system into this file. */
    async print(path, look = () => {}) {
      const dialog = await until('the print dialog', 20, computer.printDialog);
      await sleep(700);
      await look('dialog');
      xdo('mousemove', '--window', dialog.id, 80, 86, 'click', 1); // «Print to File», the only printer
      await sleep(600);
      await press('Enter');
      const output = join(work, 'output.pdf'); // where the dialog puts it: the folder the app was started in
      await until('the printed file', 20, () => existsSync(output) && computer.others().length === 0);
      await sleep(500);
      renameSync(output, path);
    },
    protect(file) {
      // For root, as in a container, only this keeps a file from being written.
      const root = process.getuid() === 0;
      if (root) run('chattr', ['+i', file]);
      else chmodSync(file, 0o444);
      return () => (root ? run('chattr', ['-i', file]) : chmodSync(file, 0o644));
    },
    others,
    title: () => main()?.title,
    size: () => main(),
    fileDialog: () => others().find((w) => /open|save|فتح|حفظ/i.test(w.title)),
    async chooseFile(path) {
      await until('the file dialog', 10, computer.fileDialog);
      await sleep(500);
      keyboard('en');
      if (/open|فتح/i.test(computer.fileDialog().title)) await press('Slash'); // shows the box for a path
      await press('Control+KeyA');
      run('xclip', ['-selection', 'clipboard'], { input: path, stdio: ['pipe', 'ignore', 'ignore'] });
      await press('Control+KeyV');
      await sleep(400);
      await press('Enter');
      await until('the file dialog to close', 10, () => !computer.fileDialog());
    },
    async cancelDialog() {
      await press('Escape');
      await until('the dialog to close', 10, () => others().length === 0);
    },
    clipboard: () => run('xclip', ['-selection', 'clipboard', '-o']),
    emptyClipboard: () =>
      run('xclip', ['-selection', 'clipboard'], { input: '-', stdio: ['pipe', 'ignore', 'ignore'] }),
    link: () => (existsSync(links) ? readFileSync(links, 'utf8').trim().split('\n').at(-1) : null),
    forgetLinks: () => rmSync(links, { force: true }),
    running,
    /** The last things the program said on its way out. */
    lastWords: () => readFileSync(words, 'utf8').trim().split('\n').slice(-12).join('\n'),
    async closeButton() {
      run('wmctrl', ['-i', '-c', main().id]);
      await sleep(500);
    },
    picture: (file) => run('scrot', ['-o', file]),
    /** Ends the program as a power cut would. */
    async kill() {
      try {
        await ask('DELETE', session);
      } catch {
        // the program is gone already
      }
      driver?.kill();
      spawnSync('pkill', ['-9', '-f', itself]);
      await until('the program to end', 15, () => !running());
      await sleep(500);
    },
    forgetEverything() {
      for (const folder of DATA) rmSync(join(homedir(), folder), { recursive: true, force: true });
    },
    finish: () => {
      keyboard('en');
      if (Number(bus[1])) process.kill(Number(bus[1]));
    },
  };
  return computer;
}
