#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const scripts = path.dirname(fileURLToPath(import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-fixture-'));
const hashes = {
  "openapi.json": "ca17590de0f858b43814b0c89b140a2750f0cb4872b6b75fb1dc9c534401032a",
  "data.openapi.json": "a4e0144d15c6182ea99cfbd1d5f6eb433806f9300099d36f0d6fc3c09b0ca581",
  "events.schema.json": "d0bf2652fea1090a322136de097ebbc7d5b3bc50c480d6374c46f32b40a53b37",
  "oauth.openapi.json": "bc1dde88465e6faecccdb4bff0935a2d14cfc0d5df0dc1b79e390acb2bb44672"
};
try {
  const installed = path.join(root, '独立 Skill scripts');
  fs.cpSync(scripts, installed, { recursive: true });
  const script = path.join(installed, 'prepare-gateway-fixture.mjs');
  const output = path.join(root, 'blank-app/contracts');
  const run = () =>
    spawnSync(process.execPath, [script, output], {
      cwd: root,
      encoding: 'utf8',
    });
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const source = JSON.parse(fs.readFileSync(path.join(output, 'source.json')));
  assert.equal(source.sourceCommit, 'c727710f36291a45dd3ce9d9be3d5c9ef39f662c');
  assert.deepEqual(source.sha256, hashes);
  for (const [file, hash] of Object.entries(hashes)) {
    assert.equal(
      createHash('sha256')
        .update(fs.readFileSync(path.join(output, file)))
        .digest('hex'),
      hash
    );
  }
  const documents = Object.fromEntries(
    Object.keys(hashes).map((file) => [
      file,
      JSON.parse(fs.readFileSync(path.join(output, file))),
    ])
  );
  const operations = JSON.parse(
    fs.readFileSync(path.join(scripts, '../references/service-operations.json')),
  );
  assert.equal(operations.sourceCommit, source.sourceCommit);
  const approved = Object.values(documents).flatMap(doc =>
    Object.entries(doc.paths ?? {}).flatMap(([path, handlers]) => [
      ...Object.entries(handlers.post?.['x-make-targets'] ?? {})
        .filter(([, op]) => op['x-make-app-proxy'] === true)
        .map(([target]) => ['POST', path, target]),
      ...(handlers.get?.['x-make-app-proxy'] ? [['GET',path,'']] : []),
    ]));
  assert.equal(approved.length, 35);
  assert.deepEqual(operations.actions.map(({method,path,target}) => [method,path,target]), approved);
  let references = 0;
  const verifyReferences = (node, file) => {
    if (!node || typeof node !== 'object') return;
    if (node.$ref) {
      const [target, pointer = ''] = node.$ref.split('#');
      assert.ok(
        !target || Object.hasOwn(documents, target),
        'fixtures must resolve all schema references offline: ' + node.$ref
      );
      let value = documents[target || file];
      for (const key of pointer.split('/').slice(1))
        value = value?.[key.replaceAll('~1', '/').replaceAll('~0', '~')];
      assert.ok(value !== undefined, 'missing schema reference: ' + node.$ref);
      references++;
    }
    for (const value of Object.values(node)) verifyReferences(value, file);
  };
  for (const [file, document] of Object.entries(documents))
    verifyReferences(document, file);
  assert.ok(references > 100, 'verify the actual complete contract graph');
  fs.writeFileSync(path.join(output, 'keep.txt'), 'keep');
  assert.notEqual(
    run().status,
    0,
    'must not overwrite an existing fixture directory'
  );
  assert.equal(fs.readFileSync(path.join(output, 'keep.txt'), 'utf8'), 'keep');
  fs.rmSync(output, { recursive: true });
  fs.appendFileSync(
    path.join(installed, 'fixtures/agent-v1/data.openapi.json'),
    '\n'
  );
  const tampered = run();
  assert.notEqual(tampered.status, 0);
  assert.match(tampered.stderr, /hash_mismatch/);
  assert.equal(
    fs.existsSync(output),
    false,
    'hash verification must finish before output writes'
  );
  console.log(
    'bundled Gateway fixture: isolated install, pinned hashes, no overwrite and tamper checks passed'
  );
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
