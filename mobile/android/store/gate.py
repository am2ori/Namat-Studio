"""
The Android part of the store gate (docs/mobile-plan.md, section 5): opens the finished .aab, not the source.

    python3 gate.py app-release.aab            fails and lists what is wrong
    python3 gate.py app-release.aab --write    writes manifest.txt and permissions.txt anew, to be reviewed and committed

    python3 gate.py app-release.aab --release   for what goes to the store: a dead privacy or support page fails too

Needs the SDK's aapt2 (ANDROID_HOME).
"""
import difflib
import json
import os
import re
import struct
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
MIN_SDK, TARGET_SDK = 29, 37
# Words about other systems are looked for in what is ours; the PDF and interface libraries name systems to work on
# them, not to tell the person.
LIBRARY_CHUNKS = re.compile(r'/(vendor-|pdf\.worker)')
OTHER_SYSTEMS = re.compile(r'\b(Windows|macOS|Linux|iOS|iPhone|iPad|App Store)\b')
UPDATER = re.compile(r'check_for_update|install_update|__TAURI|serviceWorker\s*\.\s*register')
OWN_STRINGS = ('app_name', 'old_web_view_title', 'old_web_view_message', 'old_web_view_button', 'old_web_view_no_store',
               'broken_web_view_message', 'page_stopped', 'namat_recovered_before', 'namat_recovered_saved')


def normalise(xmltree):
    """The merged manifest without what changes with every build: line numbers, version and resource numbers."""
    lines = []
    for line in xmltree.splitlines():
        line = re.sub(r' \(line=\d+\)', '', line.rstrip())
        line = re.sub(r'@0x7f[0-9a-f]{6}', '@resource', line)
        if re.search(r':(versionCode|versionName)\(0x', line):
            continue
        lines.append(line)
    return '\n'.join(lines) + '\n'


def permissions_of(xmltree):
    """Every permission the app asks for."""
    names, inside = [], False
    for line in xmltree.splitlines():
        element = re.match(r'\s*E: (\S+)', line)
        if element:
            inside = element.group(1).startswith('uses-permission')
        name = re.search(r':name\(0x01010003\)="([^"]+)"', line)
        if inside and name:
            names.append(name.group(1))
    return sorted(names)


def check_manifest(xmltree, expected_manifest, expected_permissions, version):
    faults = []
    permissions = permissions_of(xmltree)
    for name in sorted(set(permissions) - set(expected_permissions)):
        faults.append(f'a permission that is not agreed: {name}')
    for name in sorted(set(expected_permissions) - set(permissions)):
        faults.append(f'a permission on the list is gone: {name}')

    def number(attribute):
        found = re.search(rf':{attribute}\(0x[0-9a-f]+\)=(\d+)', xmltree)
        return int(found.group(1)) if found else None

    if number('minSdkVersion') != MIN_SDK:
        faults.append(f'lowest version is {number("minSdkVersion")}, not {MIN_SDK}')
    if number('targetSdkVersion') != TARGET_SDK:
        faults.append(f'target is {number("targetSdkVersion")}, not {TARGET_SDK}')
    if number('versionCode') is None or number('versionCode') < version_code(version):
        faults.append(f'versionCode {number("versionCode")} is below the rule for {version}')
    if re.search(r':(debuggable|testOnly)\(0x[0-9a-f]+\)=true', xmltree):
        faults.append('the package is debuggable or for tests only')
    if not re.search(r':allowBackup\(0x[0-9a-f]+\)=false', xmltree):
        faults.append('backup is not switched off')
    difference = list(difflib.unified_diff(expected_manifest.splitlines(), normalise(xmltree).splitlines(),
                                           'manifest.txt', 'this package', lineterm='', n=2))
    if difference:
        faults.append('the merged manifest changed:\n    ' + '\n    '.join(difference[:60]))
    return faults


def version_code(version):
    major, minor, patch = (int(part) for part in version.split('.'))
    return (major * 10000 + minor * 100 + patch) * 100


def alignment_of(library):
    """The smallest alignment of the loaded segments of a 64-bit library; 0 for anything else."""
    if library[:5] != b'\x7fELF\x02':
        return 0
    offset, = struct.unpack_from('<Q', library, 0x20)
    size, count = struct.unpack_from('<HH', library, 0x36)
    loads = [struct.unpack_from('<Q', library, offset + i * size + 48)[0]
             for i in range(count) if struct.unpack_from('<I', library, offset + i * size)[0] == 1]
    return min(loads, default=0)


def check_files(names, read):
    """`names`: the files of the bundle; `read(name)`: their bytes."""
    faults = []
    libraries = [n for n in names if n.endswith('.so')]
    by_abi = {}
    for name in libraries:
        by_abi.setdefault(name.split('/')[-2], set()).add(name.split('/')[-1])
    for short, long in (('armeabi-v7a', 'arm64-v8a'), ('x86', 'x86_64')):
        for missing in sorted(by_abi.get(short, set()) - by_abi.get(long, set())):
            faults.append(f'no 64-bit build of {missing}')
    for name in libraries:
        if name.split('/')[-2] in ('arm64-v8a', 'x86_64') and alignment_of(read(name)) < 0x4000:
            faults.append(f'not built for 16 KB pages: {name}')
    if libraries and not any(n.startswith('BUNDLE-METADATA/com.android.tools.build.debugsymbols/') for n in names):
        faults.append('native libraries without their symbols for crash reports')
    if not any(n.endswith('obfuscation/proguard.map') for n in names):
        faults.append('the mapping file of the shrunk build is not in the bundle')

    page = [n for n in names if n.startswith('base/assets/public/')]
    for name in page:
        if re.search(r'/(sw\.js|service-?worker[^/]*\.js|manifest\.(json|webmanifest)|version\.json)$', name):
            faults.append(f'a part of the web app or of an updater: {name}')
        if not name.endswith(('.js', '.mjs', '.html')) or LIBRARY_CHUNKS.search(name):
            continue
        text = read(name).decode('utf-8', 'replace')
        word = OTHER_SYSTEMS.search(text)
        if word:
            faults.append(f'a word about another system in {name}: {word.group(0)}')
        if UPDATER.search(text):
            faults.append(f'updater or service worker code in {name}')
    index = 'base/assets/public/index.html'
    if index not in names:
        faults.append('the page is missing')
    else:
        html = read(index).decode('utf-8', 'replace')
        if re.search(r'(src|href)="(https?:)?//', html):
            faults.append('the page loads something from an address')
        if "script-src &#39;self&#39;" not in html and "script-src 'self'" not in html:
            faults.append('the page lacks the rule that only its own code runs')
    config = 'base/assets/capacitor.config.json'
    if config in names and 'server' in json.loads(read(config)):
        faults.append('the app is told to load its page from a server')

    licences = {n.rsplit('/', 1)[1] for n in names if n.startswith('base/assets/public/licenses/')}
    fonts = {n.rsplit('/', 1)[1].split('-')[0].capitalize() for n in page if n.endswith('.woff2')}
    for font in sorted(fonts):
        if not any(licence.startswith(font) for licence in licences):
            faults.append(f'the licence of the font {font} is missing')
    if not any(re.search(r'/Licences-[^/]*\.js$', n) for n in page):
        faults.append('the list of licences inside the app is missing')
    return faults


# What only the tests' hooks say (app/src/debug). The activity is open to every app, so a package that holds them lets any
# of them run a script inside the page.
TEST_HOOKS = (b'namat.test', b'NAMAT-READ', b'NAMAT-STALL', b'chrome://crash')


def check_code(names, read):
    """The compiled code of the package (`classes.dex`)."""
    faults = []
    code = [n for n in names if re.search(r'(^|/)classes\d*\.dex$', n)]
    if not code:
        faults.append('no compiled code was found to look into')
    for name in code:
        content = read(name)
        faults += [f'a hook for tests in {name}: {word.decode()}' for word in TEST_HOOKS if word in content]
    return faults


def check_strings(resources):
    """`resources`: what `aapt2 dump resources` prints."""
    faults = []
    for name in OWN_STRINGS:
        block = re.search(rf'string/{name}\n((?:\s+\(.*\n)+)', resources)
        if not block:
            faults.append(f'the text {name} is missing')
        elif '(ar)' not in block.group(1) or '()' not in block.group(1):
            faults.append(f'the text {name} is not in both languages')
    return faults


# Named in the certificate of app/trial.keystore, the public key of the trial builds.
TRIAL_KEY = b'Namat PDF trial builds'


def check_signer(names, read):
    """A release signed with the trial key could be replaced on a phone by anyone: the key is public."""
    blocks = (n for n in names if re.match(r'META-INF/.*\.(RSA|EC|DSA)$', n))
    return ['signed with the public key of the trial builds'] if any(TRIAL_KEY in read(n) for n in blocks) else []


def visit(address):
    """How a plain visit of the page ends (the code, or why there was none) and the title of what came."""
    request = urllib.request.Request(address, headers={'User-Agent': 'store-gate'})
    try:
        with urllib.request.urlopen(request, timeout=30) as answer:
            body = answer.read(200_000).decode('utf-8', 'replace')
            title = re.search(r'<title[^>]*>(.*?)</title>', body, re.DOTALL)
            return answer.status, title.group(1).strip() if title else ''
    except urllib.error.HTTPError as error:
        return error.code, ''
    except (urllib.error.URLError, TimeoutError) as error:
        return str(getattr(error, 'reason', error)), ''


# What the title of each page says. A site that answers every address with its home page would pass a status check, and
# the website's own privacy and support pages are not these: a phone app's page names the app.
APP_NAMES = ('Namat PDF', 'نمط PDF')
TITLES = {'privacy': ('Privacy policy', 'سياسة الخصوصية'), 'support': ('Support', 'الدعم')}


def check_pages(addresses, names, read, fetch=visit):
    """The privacy and support pages: the app leads to them and they are there."""
    faults = []
    ours = b''.join(read(n) for n in names
                    if n.startswith('base/assets/public/') and n.endswith('.js') and not LIBRARY_CHUNKS.search(n))
    for site in sorted({re.match(r'https://[^/]+', address).group(0) for address in addresses}):
        if site.encode() not in ours:
            faults.append(f'the app does not lead to {site}')
    for address in addresses:
        answer, title = fetch(address)
        words = TITLES[address.rstrip('/').rsplit('/', 1)[1]]
        if answer != 200:
            faults.append(f'no page at {address} ({answer})')
        elif not (any(word in title for word in words) and any(name in title for name in APP_NAMES)):
            faults.append(f'no page at {address}: what answers is titled “{title}”')
    return faults


def check_publisher(names, read):
    """"About" names who publishes the app and where to write: the build writes what it was given beside the page."""
    path = 'base/assets/public/publisher.json'
    given = json.loads(read(path)) if path in names else {}
    faults = [f'"About" holds no {what}: the build was given no {variable}'
              for key, what, variable in (('publisher', 'publisher', 'PUBLISHER'), ('email', 'address', 'SUPPORT_EMAIL'))
              if not given.get(key)]
    ours = b''.join(read(n) for n in names
                    if n.startswith('base/assets/public/') and n.endswith('.js') and not LIBRARY_CHUNKS.search(n))
    if given.get('email') and given['email'].encode() not in ours:
        faults.append('the address given to the build is not in the page')
    return faults


def read_manifest_and_resources(bundle):
    """aapt2 reads the bundle's own form of manifest and resources once they lie like a package's."""
    aapt2 = os.path.join(os.environ['ANDROID_HOME'], 'build-tools')
    aapt2 = os.path.join(aapt2, sorted(os.listdir(aapt2), key=lambda v: [int(p) for p in re.findall(r'\d+', v)])[-1],
                         'aapt2')
    with tempfile.TemporaryDirectory() as folder:
        proto, binary = os.path.join(folder, 'proto.apk'), os.path.join(folder, 'binary.apk')
        with zipfile.ZipFile(proto, 'w') as out:
            for name in bundle.namelist():
                if name in ('base/manifest/AndroidManifest.xml', 'base/resources.pb') or name.startswith('base/res/'):
                    out.writestr('AndroidManifest.xml' if name.endswith('AndroidManifest.xml') else name[5:],
                                 bundle.read(name))
        def run(*arguments):
            return subprocess.run([aapt2, *arguments], check=True, capture_output=True, text=True).stdout
        run('convert', '--output-format', 'binary', '-o', binary, proto)
        return (run('dump', 'xmltree', '--file', 'AndroidManifest.xml', binary), run('dump', 'resources', binary))


def listed(name):
    with open(os.path.join(HERE, name), encoding='utf-8') as file:
        return file.read()


def addresses():
    return [line for line in listed('addresses.txt').splitlines() if line and not line.startswith('#')]


def gate(path):
    with open(os.path.join(HERE, '../../../package.json'), encoding='utf-8') as file:
        version = json.load(file)['version']
    with zipfile.ZipFile(path) as bundle:
        xmltree, resources = read_manifest_and_resources(bundle)
        permissions = [line for line in listed('permissions.txt').splitlines() if line and not line.startswith('#')]
        return (check_manifest(xmltree, listed('manifest.txt'), permissions, version)
                + check_files(bundle.namelist(), bundle.read) + check_code(bundle.namelist(), bundle.read)
                + check_strings(resources)
                + check_signer(bundle.namelist(), bundle.read))


def main(arguments):
    path = arguments[0]
    if '--write' in arguments:
        with zipfile.ZipFile(path) as bundle:
            xmltree, _ = read_manifest_and_resources(bundle)
        with open(os.path.join(HERE, 'manifest.txt'), 'w', encoding='utf-8') as file:
            file.write(normalise(xmltree))
        with open(os.path.join(HERE, 'permissions.txt'), 'w', encoding='utf-8') as file:
            file.write('# Every permission the app may ask for. A new one is a decision, not a side effect.\n')
            file.write(''.join(f'{name}\n' for name in permissions_of(xmltree)))
        return 0
    faults = gate(path)
    with zipfile.ZipFile(path) as bundle:
        signed = any(re.match(r'META-INF/.*\.(RSA|EC|DSA)$', n) for n in bundle.namelist())
        pages = (check_pages(addresses(), bundle.namelist(), bundle.read)
                 + check_publisher(bundle.namelist(), bundle.read))
    open_points = []
    if '--release' in arguments:
        faults += pages
    else:
        open_points = pages
    print(f'### Store gate (Android): {"FAILED" if faults else "passed"}, the bundle is '
          f'{"signed" if signed else "UNSIGNED"}\n')
    print('\n'.join(f'- {fault}' for fault in faults))
    print('\n'.join(f'- open, stops a release: {point}' for point in open_points))
    return 1 if faults else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
