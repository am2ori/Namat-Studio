// Who publishes and where to write: what the repository never holds, given when the site (`build-site.mjs`) or the
// phone apps (`vite.mobile.config.ts`) are built. The checks of both are here.

export function supportEmail(value) {
  const address = value?.trim();
  if (!address) throw new Error('SUPPORT_EMAIL is not set: the address people write to for help');
  if (!/^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(address)) {
    throw new Error(`SUPPORT_EMAIL is not a mail address: ${address}`);
  }
  return address;
}

export function publisher(value) {
  const name = value?.trim();
  if (!name) throw new Error('PUBLISHER is not set: the name of who publishes the apps');
  return name;
}

/**
 * What "About" of the phone apps shows of their owner. Both may be left out: then it is '' and About says nothing of
 * it. One that is given is checked as for the site.
 */
export function appOwner(values) {
  const faults = [];
  const read = (name, check) => {
    if (!values[name]) return '';
    try {
      return check(values[name]);
    } catch (e) {
      faults.push(e.message);
      return '';
    }
  };
  const owner = { publisher: read('PUBLISHER', publisher), email: read('SUPPORT_EMAIL', supportEmail) };
  if (faults.length) throw new Error(faults.join('\n'));
  return owner;
}
