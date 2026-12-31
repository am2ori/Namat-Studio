// The app asks for no camera and no photo library. A file input that accepts pictures offers "Take Photo" on an iPhone,
// and without a permission text the system then ends the app: pictures come from `pickImage` only.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const assets = resolve(dirname(fileURLToPath(import.meta.url)), '../../../dist-mobile/assets');
let found = 0;
for (const name of readdirSync(assets).filter((file) => file.endsWith('.js'))) {
  for (const [match] of readFileSync(join(assets, name), 'utf8').matchAll(/type:"file",[^}]*?accept:"[^"]*image[^"]*"/g)) {
    console.log(`${name}: a file input for pictures in the page of the app: ${match}`);
    found++;
  }
}
if (found) process.exit(1);
console.log('No file input of the app accepts pictures.');
