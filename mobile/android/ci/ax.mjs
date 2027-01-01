// For a trial: each time the test asks (logcat tag namat-ax, the words it waits for), asks the web view itself, over its
// debugging socket, whether its accessibility tree holds them. Node 22 or newer. To be removed after the trial.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const out = process.argv[2];
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' }).trim();

async function tree() {
  const pid = adb('shell', 'pidof', 'studio.namat.pdf').split(/\s+/)[0];
  adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`);
  const pages = await (await fetch('http://127.0.0.1:9333/json', { signal: AbortSignal.timeout(5000) })).json();
  const socket = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
  try {
    return await new Promise((resolve, reject) => {
      setTimeout(() => reject(new Error('no answer')), 5000);
      socket.onerror = () => reject(new Error('socket refused'));
      socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Accessibility.getFullAXTree' }));
      socket.onmessage = (m) => {
        const answer = JSON.parse(m.data);
        if (answer.id === 1) resolve(answer.result.nodes.filter((n) => !n.ignored).map((n) => n.name?.value ?? ''));
      };
    });
  } finally {
    socket.close();
  }
}

let queue = Promise.resolve();
let rest = '';
const log = spawn('adb', ['logcat', '-v', 'raw', '-T', '1', '-s', 'namat-ax']);
log.stdout.on('data', (chunk) => {
  const lines = (rest + chunk).split('\n');
  rest = lines.pop();
  for (const words of lines.filter((l) => l && !l.startsWith('---------'))) {
    queue = queue.then(async () => {
      let line;
      try {
        const names = await tree();
        line = `${names.some((n) => n.includes(words)) ? 'the web view HAS' : 'the web view lacks'} “${words}” (${names.length} nodes); about saving: ${JSON.stringify(names.filter((n) => /Sav|حفظ|محفوظ/.test(n)))}`;
      } catch (error) {
        line = `not asked for “${words}”: ${error.message}`;
      }
      console.log(line);
      appendFileSync(`${out}/ax.txt`, `${new Date().toISOString()} ${line}\n`);
    });
  }
});
