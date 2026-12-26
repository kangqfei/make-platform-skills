import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  resolveOperation,
  verifyOperations,
} from '../skills/make-ai-assistant/scripts/check-service-operations.mjs';
const ops = JSON.parse(
  readFileSync(
    new URL(
      '../skills/make-ai-assistant/references/service-operations.json',
      import.meta.url,
    ),
  ),
);
verifyOperations(ops);
for (const action of ops.actions) {
  const input = {
    path: action.path,
    method: action.method,
    target: action.target || undefined,
    contentType:
      action.mode === 'multipart' ? 'multipart/form-data' : 'application/json',
  };
  assert.equal(resolveOperation(input, ops), action);
  assert.throws(() =>
    resolveOperation({ ...input, target: 'MakeService.DeleteResource' }, ops),
  );
  assert.throws(() =>
    resolveOperation({ ...input, target: [action.target, action.target] }, ops),
  );
  if (action.method === 'POST') {
    assert.throws(() =>
      resolveOperation({ ...input, contentType: 'text/plain' }, ops),
    );
    if (action.mode === 'multipart')
      assert.equal(
        resolveOperation({ ...input, target: undefined }, ops),
        action,
      );
    else
      assert.throws(() =>
        resolveOperation({ ...input, target: undefined }, ops),
      );
  }
}
for (const path of [
  '/oauth/launch',
  '/oauth/complete',
  '/oauth/callback',
  '/oauth/*',
  '/oauth/launch/',
  '/oauth/%6caunch',
  '/agent/plugin-binding',
  '/console/agent',
  '/internal/hands/upload-artifact',
  '/control-gate/extra',
  '/plugin',
  '/model',
]) {
  assert.throws(() => resolveOperation({ method: 'GET', path }, ops));
  if (!['/oauth/launch', '/oauth/complete'].includes(path))
    assert.throws(() =>
      resolveOperation(
        {
          method: 'POST',
          path,
          target: 'MakeService.CreateResource',
          contentType: 'application/json',
        },
        ops,
      ),
    );
}
for (const [side, header] of [
  ['request', 'Last-Event-ID'],
  ['request', 'X-Make-Agent-Capabilities'],
  ['response', 'Retry-After'],
  ['response', 'X-Make-Agent-Capabilities'],
]) {
  const missing = structuredClone(ops);
  assert.ok(missing.headers[side].includes(header));
  missing.headers[side] = missing.headers[side].filter(
    (name) => name !== header,
  );
  assert.throws(() => verifyOperations(missing));
}
for (const patch of [
  { path: '/oauth/*' },
  { audience: 'console' },
  { maxRequestBytes: null },
  { capabilityHeader: true },
]) {
  const extra = structuredClone(ops);
  Object.assign(extra.actions[0], patch);
  assert.throws(() => verifyOperations(extra));
}
// Independent of both the generator and the manifest. A GET with the right
// name but a JSON response mode or a session cursor is not a run stream.
for (const [path, query, requiredQuery] of [
  ['/session/stream', ['sessionId', 'after', 'streamDeltas'], ['sessionId']],
  ['/session/run-stream', ['sessionId', 'runId', 'after_seq'], ['sessionId', 'runId']],
]) {
  const request = { method: 'GET', path };
  const action = resolveOperation(request, ops);
  assert.equal(action.document, 'data.openapi.json');
  assert.equal(action.audience, 'public');
  assert.equal(action.mode, 'sse');
  assert.equal(action.target, '');
  assert.equal(action.capabilityHeader, true);
  assert.deepEqual(action.stream, { query, requiredQuery, cursorHeader: 'Last-Event-ID' });
  for (const change of [
    { method: 'POST', target: 'MakeService.GetResource', contentType: 'application/json' },
    { method: 'HEAD' },
    { target: 'MakeService.GetResource' },
    { path: path + '/' },
    { path: path + '/extra' },
    { path: path.replace('/', '/%2f') },
  ]) assert.throws(() => resolveOperation({ ...request, ...change }, ops));
}
for (const mutate of [
  (action) => { action.mode = 'json'; },
  (action) => { action.stream.query = ['sessionId', 'after', 'streamDeltas']; },
  (action) => { action.stream.requiredQuery = ['sessionId']; },
  (action) => { delete action.stream.cursorHeader; },
]) {
  const broken = structuredClone(ops);
  mutate(broken.actions.find((a) => a.path === '/session/run-stream'));
  assert.throws(() => verifyOperations(broken));
}
console.log('App proxy 36 operations, distinct SSE contracts and rejection fixtures passed');
