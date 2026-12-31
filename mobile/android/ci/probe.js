// Runs inside the app's page (mobile/android/ci/probe.py): how can a large native copy be read in pieces?
// __URL__, __SIZE__, __PIECES__ and __PASS__ are filled in by the script that puts this into the app.
(async () => {
  const url = '__URL__';
  const size = __SIZE__;
  const pieces = __PIECES__; // [{ at, sha }] : 64 KB at the start, in the middle and at the end
  const LENGTH = 65536;
  const log = (window.__probe = []);
  const say = (line) => log.push(`__PASS__ ${line}`);
  const hash = async (buffer) =>
    [...new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  const pause = () => new Promise((r) => setTimeout(r, 3000)); // lets the memory sampler see the state between steps
  const verdict = async (buffer, piece) => {
    const got = await hash(buffer);
    if (got === piece.sha) return 'right';
    return got === pieces[0].sha ? 'WRONG: the start of the file' : `WRONG (${buffer.byteLength} bytes)`;
  };
  try {
    say('phase idle');
    await pause();

    // 2. Range requests: never read more than one piece
    say('phase range');
    for (const piece of pieces) {
      const from = performance.now();
      const response = await fetch(url, { headers: { Range: `bytes=${piece.at}-${piece.at + LENGTH - 1}` } });
      const reader = response.body.getReader();
      const got = new Uint8Array(LENGTH);
      let filled = 0;
      let beyond = false;
      while (filled < LENGTH) {
        const { value, done } = await reader.read();
        if (done) break;
        got.set(value.subarray(0, LENGTH - filled), filled);
        beyond = value.length > LENGTH - filled;
        filled += Math.min(value.length, LENGTH - filled);
      }
      const after = await reader.read();
      await reader.cancel();
      say(
        `range at ${piece.at}: status ${response.status}, ${await verdict(got.slice(0, filled).buffer, piece)}, ` +
          `${Math.round(performance.now() - from)} ms, more than asked: ${beyond || !after.done}`
      );
    }
    await pause();

    // 1. one blob, sliced
    say('phase blob');
    if (!window.__blob) {
      const from = performance.now();
      window.__blob = await (await fetch(url)).blob();
      say(`blob of ${window.__blob.size} bytes in ${Math.round(performance.now() - from)} ms (file ${size})`);
    }
    await pause();
    say('phase slices');
    for (const piece of pieces) {
      const from = performance.now();
      const buffer = await window.__blob.slice(piece.at, piece.at + LENGTH).arrayBuffer();
      say(`slice at ${piece.at}: ${await verdict(buffer, piece)}, ${Math.round(performance.now() - from)} ms`);
    }
    await pause();
    say('phase end');
  } catch (error) {
    say(`failed: ${error && error.name}: ${error && error.message}`);
  }
  log.push('done');
})();
