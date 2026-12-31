import assert from 'node:assert/strict';
import { test } from 'node:test';
import { versionSettings } from './version.mjs';

const order = (value) => value.split('.').map(Number);
const later = (a, b) => order(a)[0] - order(b)[0] || (order(a)[1] ?? 0) - (order(b)[1] ?? 0);

test('the build number grows with every version', () => {
  const versions = ['2.2.5', '2.2.6', '2.2.999', '2.3.0', '2.10.0', '3.0.0', '10.0.0'];
  const builds = versions.map((version) => versionSettings(version).build);
  for (let i = 1; i < builds.length; i++) assert.ok(later(builds[i], builds[i - 1]) > 0, versions[i]);
});

test('a repeated upload of one version grows too, and stays below the next version', () => {
  const builds = [versionSettings('2.2.5'), versionSettings('2.2.5', '1'), versionSettings('2.2.5', '2'), versionSettings('2.2.6')];
  for (let i = 1; i < builds.length; i++) assert.ok(later(builds[i].build, builds[i - 1].build) > 0);
});

test('a version the rule cannot order is refused', () => {
  for (const bad of ['2.2', '2.2.5-rc.1', '2.1000.0', '2.0.1000']) assert.throws(() => versionSettings(bad), bad);
  assert.throws(() => versionSettings('2.2.5', '0'));
});
