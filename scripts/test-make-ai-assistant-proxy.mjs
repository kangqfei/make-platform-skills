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
console.log('App proxy 35 operations and rejection fixtures passed');
