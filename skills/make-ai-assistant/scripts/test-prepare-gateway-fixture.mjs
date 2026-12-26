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
  "openapi.json": "0dc9e7e0096293f3e898b1755f7da5488f617cd392497d0a559f5d83c1140936",
  "data.openapi.json": "7a00a0dd942ccbe3f64b141c4442d55a0c0654d892e684f4c83041b5540c1a96",
  "events.schema.json": "d0bf2652fea1090a322136de097ebbc7d5b3bc50c480d6374c46f32b40a53b37",
  "oauth.openapi.json": "914ed67b6c128beefbb94f9366a641fcbb71895e4e4229699aa28682026febb4"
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
  assert.equal(source.sourceCommit, '5f93f007e681314611cf3600efb66ba498f9ed54');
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
  assert.equal(approved.length, 36);
  const stream = documents['data.openapi.json'].paths['/session/run-stream'].get;
  assert.equal(stream['x-make-app-proxy'], true);
  assert.equal(stream['x-make-audience'], 'public');
  assert.equal(stream['x-make-mode'], 'sse');
  assert.equal(stream.responses['200'].content['text/event-stream'].schema.type, 'string');
  assert.deepEqual(
    stream.parameters.filter((p) => p.in === 'query').map((p) => [p.name, p.required]),
    [['sessionId', true], ['runId', true], ['after_seq', false]],
  );
  for (const [location, name] of [['query', 'after_seq'], ['header', 'Last-Event-ID']]) {
    const parameter = stream.parameters.find((p) => p.in === location && p.name === name);
    assert.equal(parameter.required, false);
    assert.deepEqual(parameter.schema, { type: 'string', pattern: '^[0-9]+$', maxLength: 19 });
  }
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
