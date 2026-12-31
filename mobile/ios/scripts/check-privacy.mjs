// Apple asks for a reason for some functions (developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api).
// This fails when the app's sources or Capacitor's use a kind that PrivacyInfo.xcprivacy does not declare, and when it
// declares one that nothing uses.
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

/** What the manifest declares, by the names above. */
const CATEGORY = {
  UserDefaults: 'UserDefaults',
  'file timestamps': 'FileTimestamp',
  'system boot time': 'SystemBootTime',
  'disk space': 'DiskSpace',
  'active keyboards': 'ActiveKeyboards',
};
const manifest = readFileSync(join(root, 'ios/App/App/PrivacyInfo.xcprivacy'), 'utf8');
const declared = new Set([...manifest.matchAll(/NSPrivacyAccessedAPICategory(\w+)/g)].map((match) => match[1]));

const used = new Set();
let found = 0;
for (const folder of folders) {
  for (const file of files(join(root, folder))) {
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, index) => {
        if (line.trim().startsWith('//') || line.trim().startsWith('*')) return;
        for (const [category, pattern] of Object.entries(forbidden)) {
          if (pattern.test(line)) {
            used.add(CATEGORY[category]);
            if (declared.has(CATEGORY[category])) continue;
            console.log(`${file}:${index + 1}: ${category}, not declared: ${line.trim()}`);
            found++;
          }
        }
      });
  }
}
for (const category of declared) {
  if (!used.has(category)) {
    console.log(`PrivacyInfo.xcprivacy declares ${category}, which nothing uses.`);
    found++;
  }
}
if (found) process.exit(1);
console.log(`Required-reason APIs used and declared: ${[...used].join(', ') || 'none'}.`);
