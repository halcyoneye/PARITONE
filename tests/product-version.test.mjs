import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
test('lockfile and current user documentation match the application version', () => {
  const {version} = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, version);
  assert.equal(lock.packages[''].version, version);
  for (const file of ['README.md', 'RELEASE.md', 'docs/workflows.md']) {
    assert.ok(read(file).includes(`PARITONE ${version}`), `${file}: wrong product version`);
  }
  for (const line of read('README.md').split('\n').filter(l => /当前源码版本|The source tree is at version/.test(l))) {
    assert.ok(line.includes(`**${version}**`));
  }
});
