"""The gate sees each fault: a package that holds it on purpose. `python3 -m unittest test_gate` in this folder."""
import struct
import unittest

import gate

XML = '''N: android=http://schemas.android.com/apk/res/android (line=3)
  E: manifest (line=3)
    A: http://schemas.android.com/apk/res/android:versionCode(0x0101021b)=2020500
      E: uses-sdk (line=8)
        A: http://schemas.android.com/apk/res/android:minSdkVersion(0x0101020c)=29
        A: http://schemas.android.com/apk/res/android:targetSdkVersion(0x01010270)=37
      E: application (line=26)
        A: http://schemas.android.com/apk/res/android:allowBackup(0x01010280)=false
        A: http://schemas.android.com/apk/res/android:theme(0x01010000)=@0x7f0e0006
'''

FILES = {
    'BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map': b'',
    'base/assets/public/index.html': b'<meta content="script-src \'self\'"><script src="/assets/index.js">',
    'base/assets/public/assets/index-1.js': b'open a file',
    'base/assets/public/assets/vendor-pdfjs-1.js': b'isWindows Linux Libertine',
    'base/assets/public/assets/Licences-1.js': b'',
    'base/assets/public/assets/cairo-latin-1.woff2': b'',
    'base/assets/public/licenses/Cairo-OFL-1.1.txt': b'',
    'base/assets/capacitor.config.json': b'{}',
}


def files_faults(changes=None, without=()):
    files = {name: content for name, content in {**FILES, **(changes or {})}.items() if name not in without}
    return gate.check_files(list(files), files.__getitem__)


def manifest_faults(xml=XML, permissions=()):
    return gate.check_manifest(xml, gate.normalise(XML), list(permissions), '2.2.5')


def library(alignment):
    header = bytearray(b'\x7fELF\x02' + bytes(59))
    struct.pack_into('<Q', header, 0x20, 64)
    struct.pack_into('<HH', header, 0x36, 56, 1)
    segment = bytearray(56)
    struct.pack_into('<I', segment, 0, 1)
    struct.pack_into('<Q', segment, 48, alignment)
    return bytes(header + segment)


class GateTest(unittest.TestCase):
    def one(self, faults, words):
        self.assertTrue(any(words in fault for fault in faults), faults)

    def test_a_good_package_passes(self):
        self.assertEqual(files_faults(), [])
        self.assertEqual(manifest_faults(), [])

    def test_a_new_version_or_resource_number_is_no_change(self):
        self.assertEqual(manifest_faults(XML.replace('2020500', '2020600').replace('0x7f0e0006', '0x7f0e0009')), [])

    def test_a_permission_nobody_agreed(self):
        xml = XML + '''      E: uses-permission (line=2)
        A: http://schemas.android.com/apk/res/android:name(0x01010003)="android.permission.INTERNET" (Raw: "x")
'''
        self.one(manifest_faults(xml), 'not agreed: android.permission.INTERNET')
        self.one(manifest_faults(xml), 'manifest changed')

    def test_wrong_versions_backup_and_debugging(self):
        self.one(manifest_faults(XML.replace('=29', '=26')), 'lowest version')
        self.one(manifest_faults(XML.replace('=37', '=35')), 'target is')
        self.one(manifest_faults(XML.replace('=2020500', '=1')), 'versionCode')
        self.one(manifest_faults(XML.replace('=false', '=true')), 'backup')
        self.one(manifest_faults(XML + '  A: a:debuggable(0x0101000f)=true\n'), 'debuggable')

    def test_web_app_updater_and_other_systems(self):
        self.one(files_faults({'base/assets/public/sw.js': b''}), 'web app or of an updater')
        self.one(files_faults({'base/assets/public/assets/index-1.js': b'navigator.serviceWorker.register("x")'}),
                 'service worker')
        self.one(files_faults({'base/assets/public/assets/index-1.js': b'Also for Windows'}), 'another system')

    def test_a_hook_for_tests(self):
        def code(content):
            return gate.check_code(['base/dex/classes.dex'], {'base/dex/classes.dex': content}.__getitem__)

        self.assertEqual(code(b'..studio/namat/pdf/MainActivity..'), [])
        for word in (b'namat.test.script', b'NAMAT-READ', b'NAMAT-STALL', b'chrome://crash'):
            self.one(code(b'..' + word + b'..'), 'hook for tests')
        self.one(gate.check_code([], {}.__getitem__), 'no compiled code')

    def test_code_from_elsewhere(self):
        page = b'<meta content="script-src \'self\'"><script src="https://example.com/a.js">'
        self.one(files_faults({'base/assets/public/index.html': page}), 'from an address')
        self.one(files_faults({'base/assets/public/index.html': b'<p>'}), 'only its own code')
        self.one(files_faults({'base/assets/capacitor.config.json': b'{"server": {}}'}), 'from a server')

    def test_libraries(self):
        lib = 'base/lib/arm64-v8a/a.so'
        symbols = 'BUNDLE-METADATA/com.android.tools.build.debugsymbols/arm64-v8a/a.so.sym'
        self.assertEqual(files_faults({lib: library(0x4000), symbols: b''}), [])
        self.one(files_faults({lib: library(0x1000), symbols: b''}), '16 KB')
        self.one(files_faults({'base/lib/armeabi-v7a/a.so': b'x', symbols: b''}), 'no 64-bit')
        self.one(files_faults({lib: library(0x4000)}), 'symbols')

    def test_missing_licences_and_mapping(self):
        self.one(files_faults(without=['base/assets/public/licenses/Cairo-OFL-1.1.txt']), 'font Cairo')
        self.one(files_faults(without=['base/assets/public/assets/Licences-1.js']), 'list of licences')
        self.one(files_faults(without=['BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map']), 'mapping')

    def test_the_privacy_and_support_pages(self):
        addresses = ['https://example.org/privacy/', 'https://example.org/support/']
        files = {'base/assets/public/assets/index-1.js': b'const site="https://example.org"'}

        def pages(status, files=files):
            return gate.check_pages(addresses, list(files), files.__getitem__, status)

        def there(address):
            return 200, 'Privacy policy | Namat PDF' if 'privacy' in address else 'الدعم | تطبيق نمط PDF'

        self.assertEqual(pages(there), [])
        self.one(pages(lambda a: (404, '') if 'support' in a else there(a)), 'https://example.org/support/ (404)')
        self.one(pages(lambda _: ('no such host', '')), 'no such host')
        self.one(pages(lambda _: (200, 'The home page')), 'titled “The home page”')
        # the website's own page of that kind is not the app's
        self.one(pages(lambda a: (200, 'Privacy policy | Namat Studio') if 'privacy' in a else there(a)),
                 'titled “Privacy policy | Namat Studio”')
        self.one(pages(there, {'base/assets/public/assets/index-1.js': b''}), 'does not lead')

    def test_the_publisher_and_the_address(self):
        def owner(given, page=b'mailto:help@example.org'):
            files = {'base/assets/public/assets/index-1.js': page}
            if given is not None:
                files['base/assets/public/publisher.json'] = given
            return gate.check_publisher(list(files), files.__getitem__)

        both = b'{"publisher": "Example", "email": "help@example.org"}'
        self.assertEqual(owner(both), [])
        self.assertEqual(len(owner(None)), 2)
        self.one(owner(b'{"publisher": "Example", "email": ""}'), 'SUPPORT_EMAIL')
        self.one(owner(b'{"publisher": "", "email": "help@example.org"}'), 'PUBLISHER')
        self.one(owner(both, b''), 'not in the page')

    def test_the_trial_key_signs_no_release(self):
        def signed(block):
            return gate.check_signer(['META-INF/UPLOAD.RSA'], {'META-INF/UPLOAD.RSA': block}.__getitem__)

        self.assertEqual(signed(b'CN=Somebody'), [])
        self.one(signed(b'..Namat PDF trial builds - not for any store..'), 'trial builds')

    def test_a_text_in_one_language(self):
        both = ''.join(f'  resource 0x7f string/{n}\n      () "a"\n      (ar) "b"\n' for n in gate.OWN_STRINGS)
        self.assertEqual(gate.check_strings(both), [])
        self.one(gate.check_strings(both.replace('(ar) "b"', '(fr) "b"', 1)), 'app_name is not in both')


if __name__ == '__main__':
    unittest.main()
