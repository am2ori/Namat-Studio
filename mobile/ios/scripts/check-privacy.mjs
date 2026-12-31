// Apple asks for a reason for some functions (developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api).
// The app declares none. This fails when the app's sources or Capacitor's start to use one.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const folders = [
  'ios/App/App',
  'plugins/document/ios/Sources',
  'node_modules/@capacitor/ios/Sources',
  'node_modules/@capacitor/app/ios/Sources',
];
const forbidden = {
  UserDefaults: /\b(NS)?UserDefaults\b|@AppStorage/,
  'file timestamps': /\b(creationDate|modificationDate|fileModificationDate|contentModificationDate(Key)?|creationDateKey|getattrlist(bulk|at)?|[fl]?stat(at)?)\b\s*[(.,:\]]/,
  'system boot time': /\b(systemUptime|mach_absolute_time)\b/,
  'disk space': /\b(volume(Available|Total)Capacity\w*|systemFreeSize|systemSize|f?statv?fs)\b/,
  'active keyboards': /\bactiveInputModes\b/,
};

const files = (folder) =>
  readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    return statSync(path).isDirectory() ? files(path) : /\.(swift|m|h)$/.test(name) ? [path] : [];
  });

let found = 0;
for (const folder of folders) {
  for (const file of files(join(root, folder))) {
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, index) => {
        if (line.trim().startsWith('//') || line.trim().startsWith('*')) return;
        for (const [category, pattern] of Object.entries(forbidden)) {
          if (pattern.test(line)) {
            console.log(`${file}:${index + 1}: ${category}: ${line.trim()}`);
            found++;
          }
        }
      });
  }
}
if (found) process.exit(1);
console.log('No required-reason API is used.');
