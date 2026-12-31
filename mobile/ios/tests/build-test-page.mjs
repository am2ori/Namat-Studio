// Puts the test page where the app's page belongs, with the content security policy of the real page.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const real = readFileSync(resolve(root, 'dist-mobile/index.html'), 'utf8');
const policy = /<meta http-equiv="Content-Security-Policy"[^>]*>/.exec(real)?.[0];
if (!policy) throw new Error('The built page has no content security policy');
const target = resolve(here, '../App/App/public');
rmSync(target, { recursive: true, force: true });
cpSync(resolve(here, 'page'), target, { recursive: true });
const page = readFileSync(resolve(target, 'index.html'), 'utf8').replace('<!-- policy -->', policy);
writeFileSync(resolve(target, 'index.html'), page);
console.log(policy);
