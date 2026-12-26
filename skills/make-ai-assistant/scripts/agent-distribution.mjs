import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const sdk = '@qfei-design/make-ai-assistant';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const digest = /^[0-9a-f]{64}$/;

// Reviewed public npm tarball. Promote the version, file tree and CI pins together.
export const released = Object.freeze({
  version: '0.4.10',
  tree: '51cf1130572d8299bd78affdf9819d2b7a8855b736555ef50ca744a0331c18b3',
});

export function selectDistribution(args, release = released) {
  // A standalone flag verifies only an independently pinned public release.
  // Candidate verification always needs all three artifact arguments.
  const publicStream = release.version === '0.4.11' && args.length === 1 && args[0] === '--run-stream';
  if (!args.length || publicStream) {
    assert.match(release.version, /^0\.4\.(10|11)$/);
    assert.match(release.tree, digest);
    return { ...release, channel: 'public', runStream: release.version === '0.4.11' };
  }
  const [mode, version, archive, approved] = args;
  assert.ok(args.length === 4 && mode === '--run-stream' && path.isAbsolute(archive),
    'expected --run-stream <exact-version> <absolute-tgz> <approved-sha256>');
  assert.match(version, /^0\.4\.11(?:-beta(?:\.[0-9A-Za-z-]+)*)?$/);
  assert.match(approved, digest);
  // The caller supplies the approved digest independently. This proves byte
  // identity only. A local archive never establishes a registry release.
  return { channel: 'candidate', version, archive, approved, runStream: true };
}

function packageTree(root, expected) {
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json')));
  assert.equal(pkg.name, sdk);
  assert.equal(pkg.version, expected);
  const entries = [];
  function visit(dir) {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules') continue;
      const file = path.join(dir, name);
      const stat = lstatSync(file);
      if (stat.isDirectory()) visit(file);
      else {
        assert.ok(stat.isFile(), 'unexpected SDK file type');
        entries.push([path.relative(root, file).split(path.sep).join('/'), sha256(readFileSync(file))]);
      }
    }
  }
  visit(root);
  entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return sha256(JSON.stringify(entries));
}

export function verifiedEntry(workspace, profile) {
  assert.ok(statSync(workspace).isDirectory(), 'consumer workspace must be a directory');
  const require = createRequire(path.resolve(workspace, '__agent_default_verify__.cjs'));
  const entry = require.resolve(sdk + '/agent');
  const installed = packageTree(path.dirname(path.dirname(entry)), profile.version);
  if (profile.channel === 'candidate') {
    const bytes = readFileSync(profile.archive);
    assert.equal(sha256(bytes), profile.approved, 'candidate SHA256 mismatch');
    const dir = mkdtempSync(path.join(tmpdir(), 'agent-check-'));
    try {
      execFileSync('tar', ['-xzf', '-', '-C', dir], { input: bytes });
      assert.equal(installed, packageTree(path.join(dir, 'package'), profile.version),
        'installed SDK differs from the approved candidate');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  } else {
    assert.equal(installed, profile.tree, 'installed SDK differs from the public release');
  }
  console.log('Verified SDK', profile.channel, profile.version, 'tree', installed);
  if (profile.channel === 'candidate') console.log('Candidate archive SHA256', profile.approved);
  return entry;
}
