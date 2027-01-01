"""
The iPhone and iPad part of the store gate (docs/mobile-plan.md, section 5): opens the finished app, not the source.

    python3 gate.py Namat.xcarchive/Products/Applications/App.app     or an .ipa; fails and lists what is wrong
    python3 gate.py app.ipa --release                                 for what goes to the store: open points fail too

Only the standard library, so that it runs on Linux as well. One thing needs Apple's tools: the icon of 1024 lies in the
compiled catalogue, so the Mac writes `assetutil --info Assets.car > assets.json` beside the app before the gate runs.
"""
import json
import os
import plistlib
import re
import struct
import sys
import tempfile
import urllib.error
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
MIN_OS, MIN_SDK = '17.4', 27
IPAD_ORIENTATIONS = {'UIInterfaceOrientationPortrait', 'UIInterfaceOrientationPortraitUpsideDown',
                     'UIInterfaceOrientationLandscapeLeft', 'UIInterfaceOrientationLandscapeRight'}
# Words about other systems are looked for in what is ours; the PDF and interface libraries name systems to work on
# them, not to tell the person, and the licence list names what others call their works.
OF_OTHERS = re.compile(r'(^|/)(vendor-[^/]*|Licences-[^/]*|pdf\.worker[^/]*)$|(^|/)pdfjs/')
OTHER_SYSTEMS = re.compile(r'\b(Android|Google Play|Windows|macOS|Linux)\b|أندرويد|ويندوز')
UPDATER = re.compile(r'check_for_update|install_update|__TAURI|serviceWorker\s*\.\s*register')
MONEY = re.compile(r'paypal\.(me|com)|patreon\.com|buymeacoffee|ko-fi\.com|opencollective\.com|liberapay\.com|'
                   r'github\.com/sponsors|buy\.stripe\.com|\bdonat(e|ion)|تبرع', re.IGNORECASE)
# What only the tests' hooks say (TestHooks.swift, the test page). Short literals are not stored as text by Swift, so
# the longer ones are looked for.
TEST_MEANS = (b'studio.namat.pdf.test.', b'-NamatEndPageOnPick', b'-NamatForgetPicks', b'studio.namat.pdf.fileowner')
TEST_PAGE = 'namat-trial'
CAMERA = ('AVCaptureDevice', 'AVCaptureSession', 'PHPhotoLibrary', 'UIImagePickerController')
# Of Apple's list of SDKs that need their own privacy manifest, those an app of this kind can hold.
LISTED_SDKS = ('Capacitor', 'Cordova')
ENCRYPTION = 'ITSAppUsesNonExemptEncryption'
# A quick look at a program's bytes before the closer one.
WORD_BYTES = re.compile('|'.join(('Android', 'Google Play', 'Windows', 'macOS', 'Linux', 'أندرويد', 'ويندوز')).encode())
TITLES = {'privacy': ('Privacy policy', 'سياسة الخصوصية'), 'support': ('Support', 'الدعم')}
MH_64, FAT, ARM64 = b'\xcf\xfa\xed\xfe', b'\xca\xfe\xba\xbe', 0x0100000C


def files_of(app):
    """Every file of the app, by its path inside it, with `/`."""
    return sorted(os.path.relpath(os.path.join(folder, name), app).replace(os.sep, '/')
                  for folder, _, names in os.walk(app) for name in names)


def reader(app):
    def read(name):
        with open(os.path.join(app, name), 'rb') as file:
            return file.read()
    return read


def plist(read, name, faults):
    try:
        return plistlib.loads(read(name))
    except Exception as error:  # plistlib raises several kinds; each means the same here.
        faults.append(f'{name} cannot be read: {error}')
        return {}


# Mach-O

def architectures(binary):
    """(cputype, subtype) of each slice; empty when this is no program."""
    if binary[:4] == MH_64:
        return [struct.unpack_from('<II', binary, 4)]
    if binary[:4] == FAT:
        count, = struct.unpack_from('>I', binary, 4)
        if count > 20:  # A Java class file starts the same way.
            return []
        return [struct.unpack_from('>II', binary, 8 + 20 * i) for i in range(count)]
    return []


def slices(binary):
    if binary[:4] == MH_64:
        return [binary]
    found = []
    for i in range(len(architectures(binary))):
        offset, size = struct.unpack_from('>II', binary, 16 + 20 * i)
        found.append(binary[offset:offset + size])
    return found


def signature(binary):
    """The blobs of the code signature, by their magic number."""
    blobs = {}
    for part in slices(binary):
        if part[:4] != MH_64:
            continue
        count, = struct.unpack_from('<I', part, 16)
        at = 32
        for _ in range(count):
            command, size = struct.unpack_from('<II', part, at)
            if command == 0x1D:  # LC_CODE_SIGNATURE
                start, length = struct.unpack_from('<II', part, at + 8)
                data = part[start:start + length]
                if data[:4] == b'\xfa\xde\x0c\xc0':
                    for i in range(struct.unpack_from('>I', data, 8)[0]):
                        _, offset = struct.unpack_from('>II', data, 12 + 8 * i)
                        magic, blob = struct.unpack_from('>II', data, offset)
                        blobs[magic] = data[offset + 8:offset + blob]
            at += size
    return blobs


def entitlements(binary):
    text = signature(binary).get(0xFADE7171)
    return plistlib.loads(text) if text else {}


def certificate(binary):
    """The signature made with a certificate (CMS); empty for an unsigned or ad-hoc signed program."""
    return signature(binary).get(0xFADE0B01, b'')


# Checks

def check_info(info, allowed):
    faults = []
    if info.get('MinimumOSVersion') != MIN_OS:
        faults.append(f'Info.plist: lowest version is {info.get("MinimumOSVersion")}, not {MIN_OS}')
    sdk = str(info.get('DTSDKName', ''))
    found = re.fullmatch(r'iphoneos(\d+)(\.\d+)*', sdk)
    if info.get('CFBundleSupportedPlatforms') != ['iPhoneOS'] or not found:
        faults.append(f'Info.plist: not built for devices (SDK "{sdk}")')
    elif int(found.group(1)) < MIN_SDK:
        faults.append(f'Info.plist: built with {sdk}, older than iOS {MIN_SDK}')
    if sorted(info.get('UIDeviceFamily', [])) != [1, 2]:
        faults.append(f'Info.plist: device family is {info.get("UIDeviceFamily")}, not iPhone and iPad')
    ipad = set(info.get('UISupportedInterfaceOrientations~ipad', info.get('UISupportedInterfaceOrientations', [])))
    for missing in sorted(IPAD_ORIENTATIONS - ipad):
        faults.append(f'Info.plist: the iPad lacks {missing}')
    if info.get('UIRequiresFullScreen'):
        faults.append('Info.plist: UIRequiresFullScreen')
    if 'UIApplicationSceneManifest' not in info:
        faults.append('Info.plist: no scene manifest')
    if 'UILaunchScreen' not in info and 'UILaunchStoryboardName' not in info:
        faults.append('Info.plist: no launch screen')
    if 'arm64' not in info.get('UIRequiredDeviceCapabilities', []):
        faults.append('Info.plist: arm64 is not a required capability')

    asked = [f'usage {key}' for key in info if re.fullmatch(r'NS\w*UsageDescription', key)]
    asked += [f'background {mode}' for mode in info.get('UIBackgroundModes', [])]
    asked += [f'url-scheme {scheme}' for kind in info.get('CFBundleURLTypes', [])
              for scheme in kind.get('CFBundleURLSchemes', [])]
    asked += [f'query-scheme {scheme}' for scheme in info.get('LSApplicationQueriesSchemes', [])]
    asked += [f'ats {key}' for key in info.get('NSAppTransportSecurity', {})]
    faults += [f'Info.plist: not in allowed.txt: {one}' for one in asked if one not in allowed]

    types = [kind for document in info.get('CFBundleDocumentTypes', [])
             for kind in document.get('LSItemContentTypes', ['(no content type)'])]
    if types != ['com.adobe.pdf']:
        faults.append(f'Info.plist: document types are {types}, not PDF alone')
    for key in ('UTExportedTypeDeclarations', 'UTImportedTypeDeclarations'):
        if info.get(key):
            faults.append(f'Info.plist: {key}')
    return faults


def check_encryption(info):
    """The key stays out (docs/mobile-plan.md): Apple then asks at every upload, and the owner answers."""
    if ENCRYPTION not in info:
        return []
    return [f'Info.plist: {ENCRYPTION} is there; docs/mobile-plan.md says that it stays out']


def check_native_words(names, read, allowed):
    """What a person can be shown outside the page: the .strings files and the texts inside the programs."""
    found = []
    for name in names:
        if name.startswith('public/'):
            continue
        content = read(name)
        if name.endswith('.strings'):
            faults = []
            texts = [str(value) for value in plist(read, name, faults).values()]
            found += [(name, text) for text in texts if OTHER_SYSTEMS.search(text)]
            found += [(fault, '') for fault in faults]
        elif architectures(content):
            # Texts in a program end with a zero byte.
            found += [(name, text) for chunk in content.split(b'\0') if WORD_BYTES.search(chunk)
                      for text in [chunk.decode('utf-8', 'replace')] if OTHER_SYSTEMS.search(text)]
    return [f'{name}: a word about another system: {text[:200]!r}' if text else name
            for name, text in found if f'word {text}' not in allowed]


def check_languages(names, read, info):
    faults = []
    if not {'en', 'ar'} <= set(info.get('CFBundleLocalizations', [])):
        faults.append('Info.plist: English and Arabic are not both declared')
    texts = {}
    for language in ('en', 'ar'):
        name = f'{language}.lproj/InfoPlist.strings'
        texts[language] = plist(read, name, faults) if name in names else {}
    for key in ('CFBundleDisplayName', 'CFBundleName'):
        for language in ('en', 'ar'):
            if key not in texts[language]:
                faults.append(f'{language}.lproj/InfoPlist.strings: {key} is missing')
    for key in sorted(set(texts['en']) ^ set(texts['ar'])):
        faults.append(f'InfoPlist.strings: {key} is in one language only')
    return faults


def check_privacy(names, read):
    faults = []
    folders = {''}
    for name in names:
        inside = re.match(r'((?:Frameworks/)?([^/]+)\.(?:framework|bundle)/)', name)
        if inside and inside.group(2).startswith(LISTED_SDKS):
            folders.add(inside.group(1))
    for folder in sorted(folders):
        name = f'{folder}PrivacyInfo.xcprivacy'
        if name not in names:
            faults.append(f'no privacy manifest: {name}')
            continue
        manifest = plist(read, name, faults)
        if manifest.get('NSPrivacyTracking') is not False or manifest.get('NSPrivacyTrackingDomains'):
            faults.append(f'{name}: tracking is not plainly false')
    return faults


def check_binaries(names, read, allowed):
    faults = []
    programs = [(name, content) for name in names
                for content in [read(name)] if architectures(content)]
    if not programs:
        faults.append('no program was found to look into')
    for name, content in programs:
        arches = architectures(content)
        if [(cpu, sub & 0x00FFFFFF) for cpu, sub in arches] != [(ARM64, 0)]:
            faults.append(f'{name}: not arm64 alone ({", ".join(f"{cpu:#x}/{sub & 0xFFFFFF}" for cpu, sub in arches)})')
        faults += [f'{name}: a means for tests: {word.decode()}' for word in TEST_MEANS if word in content]
        faults += [f'{name}: uses a camera or photo library class: {word}' for word in CAMERA
                   if f'_OBJC_CLASS_$_{word}'.encode() in content]
        rights = entitlements(content)
        if rights.get('get-task-allow'):
            faults.append(f'{name}: get-task-allow, a debugger may attach')
        faults += [f'{name}: not in allowed.txt: entitlement {key}' for key in rights
                   if f'entitlement {key}' not in allowed]
    return faults


def check_page(names, read):
    faults = []
    index = 'public/index.html'
    if index not in names:
        return ['the page is missing: public/index.html']
    html = read(index).decode('utf-8', 'replace')
    if re.search(r'(src|href)="(https?:)?//', html):
        faults.append(f'{index}: loads something from an address')
    if "script-src &#39;self&#39;" not in html and "script-src 'self'" not in html:
        faults.append(f'{index}: lacks the rule that only its own code runs')
    for name in (n for n in names if n.startswith('public/')):
        if re.search(r'/(sw\.js|service-?worker[^/]*\.js|manifest\.(json|webmanifest)|version\.json)$', name):
            faults.append(f'{name}: a part of the web app or of an updater')
        if name.endswith('.html') and name != index and '/pdfjs/' not in name:
            faults.append(f'{name}: a page besides the app\'s, as for debugging')
        if not name.endswith(('.js', '.mjs', '.html')):
            continue
        text = read(name).decode('utf-8', 'replace')
        if TEST_PAGE in text:
            faults.append(f'{name}: the page of the tests')
        if OF_OTHERS.search(name):
            continue
        word = OTHER_SYSTEMS.search(text)
        if word:
            faults.append(f'{name}: a word about another system: {word.group(0)}')
        if UPDATER.search(text):
            faults.append(f'{name}: updater or service worker code')
        if re.search(r'importScripts\s*\(|\bimport\s*\(\s*["\'`](https?:)?//', text):
            faults.append(f'{name}: a script loaded from an address')
        money = MONEY.search(text)
        if money:
            faults.append(f'{name}: a payment or donation: {money.group(0)}')

    config = 'capacitor.config.json'
    if config in names:
        settings = json.loads(read(config))
        if 'server' in settings:
            faults.append(f'{config}: the page is loaded from a server')
        if settings.get('ios', {}).get('webContentsDebuggingEnabled'):
            faults.append(f'{config}: the page is open to a debugger')

    licences = {n.rsplit('/', 1)[1] for n in names if n.startswith('public/licenses/')}
    fonts = {n.rsplit('/', 1)[1].split('-')[0].capitalize() for n in names if n.endswith('.woff2')}
    for font in sorted(fonts):
        if not any(licence.startswith(font) for licence in licences):
            faults.append(f'the licence of the font {font} is missing from public/licenses')
    if not any(re.search(r'/Licences-[^/]*\.js$', n) for n in names):
        faults.append('the list of licences inside the app is missing')
    return faults


def check_icon(catalogue):
    """`catalogue`: what `assetutil --info Assets.car` prints, or None."""
    if catalogue is None:
        return ['the icon was not looked at: no assets.json (assetutil --info Assets.car) beside the app']
    large = [entry for entry in json.loads(catalogue)
             if entry.get('Name') == 'AppIcon' and entry.get('PixelWidth') == 1024]
    if not large:
        return ['Assets.car: no app icon of 1024']
    faults = []
    # The ordinary one is what the stores show: no transparency. The dark one is meant to have some.
    if any(entry.get('Opaque') is not True for entry in large if 'Appearance' not in entry):
        faults.append('Assets.car: the app icon of 1024 is not marked opaque')
    looks = {entry.get('Appearance') for entry in large}
    if len(looks) < 3:
        faults.append(f'Assets.car: the app icon has {len(looks)} of its three looks (ordinary, dark, tinted)')
    return faults


def check_signer(read, info):
    """For a release: signed, and not as a build for one's own devices or for tests."""
    if not certificate(read(info.get('CFBundleExecutable', 'App'))):
        return ['the app is not signed with a certificate']
    signed = certificate(read(info.get('CFBundleExecutable', 'App')))
    if b'Apple Development' in signed or b'iPhone Developer' in signed:
        return ['the app is signed with a development identity']
    return []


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


def check_pages(addresses, names, read, fetch=visit):
    """The privacy and support pages: the app leads to them and they are there."""
    faults = []
    ours = b''.join(read(n) for n in names
                    if n.startswith('public/') and n.endswith('.js') and not OF_OTHERS.search(n))
    for site in sorted({re.match(r'https://[^/]+', address).group(0) for address in addresses}):
        if site.encode() not in ours:
            faults.append(f'the app does not lead to {site}')
    for address in addresses:
        answer, title = fetch(address)
        words = TITLES[address.rstrip('/').rsplit('/', 1)[1]]
        if answer != 200:
            faults.append(f'no page at {address} ({answer})')
        elif not any(word in title for word in words):
            faults.append(f'no page at {address}: what answers is titled “{title}”')
    return faults


def check_publisher(names, read):
    """"About" names who publishes the app and where to write: the build writes what it was given beside the page."""
    path = 'public/publisher.json'
    given = json.loads(read(path)) if path in names else {}
    faults = [f'"About" holds no {what}: the build was given no {variable}'
              for key, what, variable in (('publisher', 'publisher', 'PUBLISHER'), ('email', 'address', 'SUPPORT_EMAIL'))
              if not given.get(key)]
    ours = b''.join(read(n) for n in names
                    if n.startswith('public/') and n.endswith('.js') and not OF_OTHERS.search(n))
    if given.get('email') and given['email'].encode() not in ours:
        faults.append('the address given to the build is not in the page')
    return faults


def listed(name):
    with open(os.path.join(HERE, name), encoding='utf-8') as file:
        return [line.strip() for line in file if line.strip() and not line.startswith('#')]


def check_app(app, catalogue, allowed):
    """The faults of the app in the folder `app`."""
    names, read = set(files_of(app)), reader(app)
    faults = []
    info = plist(read, 'Info.plist', faults) if 'Info.plist' in names else {}
    if not info:
        return faults + ['no Info.plist: this is not an app']
    names = sorted(names)
    faults += check_info(info, allowed) + check_encryption(info) + check_native_words(names, read, allowed)
    faults += check_languages(names, read, info) + check_privacy(names, read)
    faults += check_binaries(names, read, allowed) + check_page(names, read) + check_icon(catalogue)
    return faults


def main(arguments):
    path = os.path.abspath(arguments[0])
    release = '--release' in arguments
    beside = os.path.join(os.path.dirname(path), 'assets.json')
    catalogue = None
    if os.path.isfile(beside):
        with open(beside, encoding='utf-8') as file:
            catalogue = file.read()
    with tempfile.TemporaryDirectory() as folder:
        app = path
        if path.endswith('.ipa'):
            with zipfile.ZipFile(path) as package:
                package.extractall(folder)
            apps = os.listdir(os.path.join(folder, 'Payload'))
            app = os.path.join(folder, 'Payload', next(a for a in apps if a.endswith('.app')))
        faults, open_points = check_app(app, catalogue, listed('allowed.txt')), []
        names, read = files_of(app), reader(app)
        info = plistlib.loads(read('Info.plist')) if 'Info.plist' in names else {}
        executable = info.get('CFBundleExecutable', 'App')
        signed = executable in names and bool(certificate(read(executable)))
        if executable in names:
            later = check_pages(listed('addresses.txt'), names, read) + check_publisher(names, read)
            if release:
                later += check_signer(read, info)
            open_points += later
    if release:
        faults, open_points = faults + open_points, []
    print(f'### Store gate (iPhone and iPad): {"FAILED" if faults else "passed"}, the app is '
          f'{"signed" if signed else "UNSIGNED"}\n')
    print('\n'.join(f'- {fault}' for fault in faults))
    print('\n'.join(f'- open, stops a release: {point}' for point in open_points))
    if info and ENCRYPTION not in info:
        print("- reminder: the owner answers Apple's questions about encryption at the upload")
    return 1 if faults else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
