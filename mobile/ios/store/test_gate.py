"""The gate sees each fault: a package that holds it on purpose. `python3 -m unittest test_gate` in this folder."""
import contextlib
import io
import json
import os
import plistlib
import struct
import tempfile
import unittest
import zipfile

import gate

ALLOWED = gate.listed('allowed.txt')


def program(extra=b'', cpu=gate.ARM64, sub=0, rights=None, certificate=None):
    """A small Mach-O: its header, one command for the signature, the text `extra`, the signature."""
    blobs = []
    if rights is not None:
        blobs.append((0xFADE7171, plistlib.dumps(rights)))
    if certificate is not None:
        blobs.append((0xFADE0B01, certificate))
    head = 32 + 16
    start = head + len(extra)
    index, bodies, at = b'', b'', 12 + 8 * len(blobs)
    for slot, (magic, content) in enumerate(blobs):
        index += struct.pack('>II', slot, at)
        bodies += struct.pack('>II', magic, 8 + len(content)) + content
        at += 8 + len(content)
    signed = struct.pack('>III', 0xFADE0CC0, at, len(blobs)) + index + bodies
    header = gate.MH_64 + struct.pack('<IIIIIII', cpu, sub, 2, 1, 16, 0, 0)
    return header + struct.pack('<IIII', 0x1D, 16, start, len(signed)) + extra + signed


INFO = {
    'CFBundleExecutable': 'App', 'MinimumOSVersion': '17.4', 'DTSDKName': 'iphoneos27.0',
    'CFBundleSupportedPlatforms': ['iPhoneOS'], 'UIDeviceFamily': [1, 2],
    'UISupportedInterfaceOrientations~ipad': sorted(gate.IPAD_ORIENTATIONS),
    'UIApplicationSceneManifest': {}, 'UILaunchScreen': {}, 'UIRequiredDeviceCapabilities': ['arm64'],
    'CFBundleDocumentTypes': [{'LSItemContentTypes': ['com.adobe.pdf']}], 'CFBundleLocalizations': ['en', 'ar'],
}
NAMES = {'CFBundleDisplayName': 'Namat PDF', 'CFBundleName': 'Namat PDF'}
PRIVACY = plistlib.dumps({'NSPrivacyTracking': False, 'NSPrivacyTrackingDomains': []})
ICON = {'Name': 'AppIcon', 'PixelWidth': 1024, 'Opaque': True}
CATALOGUE = json.dumps([ICON, {**ICON, 'Appearance': 'UIAppearanceDark', 'Opaque': False},
                        {**ICON, 'Appearance': 'ISAppearanceTintable'}])
FILES = {
    'App': program(),
    'PrivacyInfo.xcprivacy': PRIVACY,
    'Capacitor_Capacitor.bundle/PrivacyInfo.xcprivacy': PRIVACY,
    'en.lproj/InfoPlist.strings': plistlib.dumps(NAMES, fmt=plistlib.FMT_BINARY),
    'ar.lproj/InfoPlist.strings': plistlib.dumps(NAMES, fmt=plistlib.FMT_BINARY),
    'capacitor.config.json': b'{}',
    'public/index.html': b'<meta content="script-src \'self\'"><script src="/assets/index.js">',
    'public/assets/index-1.js': b'open a file, https://namat.umarali.cc',
    'public/assets/vendor-pdfjs-1.js': b'isWindows Linux Libertine',
    'public/assets/pdf.worker-1.mjs': b'Windows',
    'public/assets/Licences-1.js': b'',
    'public/assets/cairo-latin-1.woff2': b'',
    'public/licenses/Cairo-OFL-1.1.txt': b'',
}


class GateTest(unittest.TestCase):
    def faults(self, info=None, files=None, without=(), without_keys=(), catalogue=CATALOGUE):
        content = {**FILES, **(files or {})}
        settings = {key: value for key, value in {**INFO, **(info or {})}.items() if key not in without_keys}
        content['Info.plist'] = plistlib.dumps(settings, fmt=plistlib.FMT_BINARY)
        with tempfile.TemporaryDirectory() as app:
            for name, data in content.items():
                if name in without:
                    continue
                os.makedirs(os.path.dirname(os.path.join(app, name)), exist_ok=True)
                with open(os.path.join(app, name), 'wb') as file:
                    file.write(data)
            return gate.check_app(app, catalogue, ALLOWED)

    def one(self, faults, words):
        self.assertTrue(any(words in fault for fault in faults), faults)

    def test_a_good_package_passes(self):
        self.assertEqual(self.faults(), [])
        self.assertEqual(self.faults(files={'App': program(rights={'application-identifier': 'T.a',
                                                                  'get-task-allow': False})}), [])

    def test_versions_and_devices(self):
        self.one(self.faults({'MinimumOSVersion': '18.0'}), 'lowest version')
        self.one(self.faults({'DTSDKName': 'iphoneos26.2'}), 'older than')
        self.one(self.faults({'DTSDKName': 'iphonesimulator27.0',
                              'CFBundleSupportedPlatforms': ['iPhoneSimulator']}), 'not built for devices')
        self.one(self.faults({'UIDeviceFamily': [1]}), 'device family')
        self.one(self.faults({'UISupportedInterfaceOrientations~ipad': ['UIInterfaceOrientationPortrait']}),
                 'the iPad lacks')
        self.one(self.faults({'UIRequiresFullScreen': True}), 'UIRequiresFullScreen')
        self.one(self.faults({'UIRequiredDeviceCapabilities': ['armv7']}), 'required capability')

    def test_scene_and_launch_screen(self):
        self.one(self.faults(without_keys=['UIApplicationSceneManifest']), 'scene manifest')
        self.one(self.faults(without_keys=['UILaunchScreen']), 'launch screen')

    def test_what_nobody_agreed(self):
        self.one(self.faults({'NSCameraUsageDescription': 'x'}), 'usage NSCameraUsageDescription')
        self.one(self.faults({'UIBackgroundModes': ['audio']}), 'background audio')
        self.one(self.faults({'CFBundleURLTypes': [{'CFBundleURLSchemes': ['namat']}]}), 'url-scheme namat')
        self.one(self.faults({'NSAppTransportSecurity': {'NSAllowsArbitraryLoads': True}}), 'ats NSAllowsArbitraryLoads')
        self.one(self.faults(files={'App': program(rights={'aps-environment': 'production'})}),
                 'entitlement aps-environment')

    def test_document_types(self):
        self.one(self.faults({'CFBundleDocumentTypes': [{'LSItemContentTypes': ['public.data']}]}), 'document types')
        self.one(self.faults({'UTImportedTypeDeclarations': [{}]}), 'UTImportedTypeDeclarations')

    def test_the_encryption_key_stays_out(self):
        self.assertEqual(gate.check_encryption(INFO), [])
        for value in (False, True):
            self.one(self.faults({gate.ENCRYPTION: value}), 'stays out')

    def test_other_systems_outside_the_page(self):
        texts = plistlib.dumps({**NAMES, 'NSExample': 'Also for Android'}, fmt=plistlib.FMT_BINARY)
        self.one(self.faults(files={'en.lproj/InfoPlist.strings': texts}), 'another system')
        for text in (b'\0Open this on Windows\0', '\0متوفر على أندرويد\0'.encode()):
            self.one(self.faults(files={'App': program(text)}), 'another system')
        self.assertEqual(self.faults(files={'App': program(b'\0_$sWindowsSomething\0')}), [])
        hidden = {'App': program(b'\0Linux\0')}
        self.one(self.faults(files=hidden), "another system: 'Linux'")
        self.assertEqual(gate.check_native_words(['App'], hidden.__getitem__, ['word Linux']), [])

    def test_one_language_only(self):
        only = plistlib.dumps({**NAMES, 'NSExample': 'x'})
        self.one(self.faults(files={'en.lproj/InfoPlist.strings': only}), 'one language only')
        self.one(self.faults(without=['ar.lproj/InfoPlist.strings']), 'CFBundleDisplayName is missing')
        self.one(self.faults({'CFBundleLocalizations': ['en']}), 'not both declared')

    def test_privacy_manifests(self):
        self.one(self.faults(without=['PrivacyInfo.xcprivacy']), 'no privacy manifest: PrivacyInfo')
        self.one(self.faults(without=['Capacitor_Capacitor.bundle/PrivacyInfo.xcprivacy'],
                             files={'Capacitor_Capacitor.bundle/Info.plist': b''}), 'Capacitor_Capacitor.bundle')
        self.one(self.faults(files={'Frameworks/Cordova.framework/Cordova': b''}), 'Frameworks/Cordova.framework')
        self.one(self.faults(files={'PrivacyInfo.xcprivacy': plistlib.dumps({'NSPrivacyTracking': True})}), 'tracking')

    def test_programs(self):
        self.one(self.faults(files={'App': program(cpu=0x01000007, sub=3)}), 'not arm64 alone')
        self.one(self.faults(files={'App': program(sub=2)}), 'not arm64 alone')
        both = gate.FAT + struct.pack('>I', 2) + struct.pack('>IIIII', gate.ARM64, 0, 48, 0, 14) \
            + struct.pack('>IIIII', 0x01000007, 3, 48, 0, 14)
        self.one(self.faults(files={'App': both}), 'not arm64 alone')
        self.one(self.faults(files={'App': program(b'studio.namat.pdf.test.save-stalled')}), 'a means for tests')
        self.one(self.faults(files={'App': program(b'_OBJC_CLASS_$_AVCaptureDevice')}), 'camera')
        self.one(self.faults(files={'App': program(rights={'get-task-allow': True})}), 'get-task-allow')
        self.one(self.faults(without=['App']), 'no program')

    def test_the_page(self):
        for text, words in ((b'Also for Android', 'another system'), (b'on Google Play', 'another system'),
                            (b'navigator.serviceWorker.register("x")', 'service worker'),
                            (b'importScripts("x")', 'from an address'), (b'https://paypal.me/x', 'payment'),
                            (b'Donate', 'payment'), (b'indexedDB.open("namat-trial")', 'page of the tests')):
            self.one(self.faults(files={'public/assets/index-1.js': text}), words)
        self.one(self.faults(files={'public/sw.js': b''}), 'web app or of an updater')
        self.one(self.faults(files={'public/debug.html': b''}), 'besides')
        self.one(self.faults(files={'public/index.html': b'<script src="https://example.org/a.js">'}),
                 'loads something from an address')
        self.one(self.faults(files={'capacitor.config.json': b'{"server": {"url": "x"}}'}), 'from a server')
        self.one(self.faults(files={'capacitor.config.json': b'{"ios": {"webContentsDebuggingEnabled": true}}'}),
                 'debugger')

    def test_licences(self):
        self.one(self.faults(without=['public/licenses/Cairo-OFL-1.1.txt']), 'font Cairo')
        self.one(self.faults(without=['public/assets/Licences-1.js']), 'list of licences')

    def test_the_icon(self):
        self.one(self.faults(catalogue=None), 'was not looked at')
        self.one(self.faults(catalogue='[]'), 'no app icon')
        self.one(self.faults(catalogue=CATALOGUE.replace('true', 'false')), 'not marked opaque')
        self.one(self.faults(catalogue=json.dumps([ICON])), '1 of its three looks')

    def test_who_signed(self):
        def signer(content):
            return gate.check_signer(lambda _: content, INFO)
        self.one(signer(program()), 'not signed')
        self.one(signer(program(certificate=b'... Apple Development: x ...')), 'development')
        self.assertEqual(signer(program(certificate=b'... Apple Distribution: x ...')), [])

    def test_privacy_and_support_pages(self):
        read = FILES.__getitem__
        addresses = ['https://namat.umarali.cc/privacy/']
        good = lambda _: (200, 'Privacy policy')
        self.assertEqual(gate.check_pages(addresses, list(FILES), read, good), [])
        self.one(gate.check_pages(addresses, list(FILES), read, lambda _: (404, '')), 'no page at')
        self.one(gate.check_pages(addresses, list(FILES), read, lambda _: (200, 'Home')), 'titled')
        self.one(gate.check_pages(['https://example.org/support/'], list(FILES), read, lambda _: (200, 'Support')),
                 'does not lead')

    def test_the_publisher_and_the_address(self):
        def owner(given, page=b'mailto:help@example.org'):
            files = {'public/assets/index-1.js': page}
            if given is not None:
                files['public/publisher.json'] = given
            return gate.check_publisher(list(files), files.__getitem__)

        both = b'{"publisher": "Example", "email": "help@example.org"}'
        self.assertEqual(owner(both), [])
        self.assertEqual(len(owner(None)), 2)
        self.one(owner(b'{"publisher": "Example", "email": ""}'), 'SUPPORT_EMAIL')
        self.one(owner(b'{"publisher": "", "email": "help@example.org"}'), 'PUBLISHER')
        self.one(owner(both, b''), 'not in the page')

    def test_an_ipa_is_opened(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 'app.ipa')
            with zipfile.ZipFile(path, 'w') as package:
                package.writestr('Payload/App.app/Info.plist', plistlib.dumps(INFO))
            said = io.StringIO()
            original = gate.check_pages
            gate.check_pages = lambda *_: []
            try:
                with contextlib.redirect_stdout(said):
                    self.assertEqual(gate.main([path]), 1)
            finally:
                gate.check_pages = original
            self.assertIn('the page is missing', said.getvalue())


if __name__ == '__main__':
    unittest.main()
