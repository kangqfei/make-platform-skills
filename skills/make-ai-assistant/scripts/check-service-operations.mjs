#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const read = (url) => JSON.parse(readFileSync(url, 'utf8'));
const fixtures = new URL('./fixtures/agent-v1/', import.meta.url);
const manifest = new URL(
  '../references/service-operations.json',
  import.meta.url,
);
const capability = 'X-Make-Agent-Capabilities';

export function generateOperations() {
  const { sourceCommit, sha256 } = read(new URL('source.json', fixtures));
  const actions = [];
  const post = {};
  const get = [];
  for (const file of [
    'openapi.json',
    'data.openapi.json',
    'oauth.openapi.json',
    'events.schema.json',
  ]) {
    const bytes = readFileSync(new URL(file, fixtures));
    assert.equal(
      createHash('sha256').update(bytes).digest('hex'),
      sha256[file],
      file,
    );
    const browser = file === 'oauth.openapi.json';
    for (const [path, handlers] of Object.entries(
      JSON.parse(bytes).paths ?? {},
    )) {
      const add = (method, target, op) => {
        if (op['x-make-app-proxy'] !== true) return;
        const audience = op['x-make-audience'];
        assert.equal(audience, browser ? 'browser' : 'public', path);
        if (browser) {
          assert.equal(method, 'POST');
          assert.ok(['/oauth/launch', '/oauth/complete'].includes(path));
          assert.equal(target, 'MakeService.CreateResource');
        }
        if (method === 'GET') get.push(path);
        else {
          assert.match(target, /^MakeService\.[A-Za-z]+$/);
          (post[path] ??= []).push(target.slice('MakeService.'.length));
        }
        actions.push({
          document: browser ? 'browser.oauth.openapi.json' : file,
          path,
          method,
          target,
          audience,
          mode: op.mode ?? op['x-make-mode'],
          maxRequestBytes: op['x-make-maxRequestBytes'] ?? null,
          maxResponseBytes: op['x-make-maxResponseBytes'] ?? null,
          capabilityHeader:
            handlers[method.toLowerCase()].parameters?.some(
              (p) => p.in === 'header' && p.name === capability,
            ) ?? false,
        });
      };
      for (const [target, op] of Object.entries(
        handlers.post?.['x-make-targets'] ?? {},
      ))
        add('POST', target, op);
      if (handlers.get) add('GET', '', handlers.get);
    }
  }
  return {
    sourceCommit,
    post,
    get,
    actions,
    headers: {
      request: [capability, 'Last-Event-ID'],
      response: [
        capability,
        'Retry-After',
        'X-Request-ID',
        'Content-Type',
        'Content-Disposition',
        'Cache-Control',
        'WWW-Authenticate',
      ],
    },
  };
}

export function verifyOperations(actual) {
  const expected = generateOperations();
  assert.equal(expected.actions.length, 35);
  assert.deepEqual(expected.get, ['/session/stream', '/content']);
  assert.deepEqual(actual, expected, 'App proxy contract mismatch');
}

// 审计代理声明。只接受同源服务已剥离固定前缀后的原始相对路径。
export function resolveOperation(
  { method, path, target, contentType },
  operations,
) {
  const matches = operations.actions.filter(
    (op) =>
      op.method === method &&
      op.path === path &&
      (target === undefined
        ? method === 'GET' || op.mode === 'multipart'
        : method === 'POST' && op.target === target),
  );
  if (matches.length !== 1) throw new Error('operation not allowed');
  const [op] = matches;
  if (
    method === 'POST' &&
    contentType !==
      (op.mode === 'multipart' ? 'multipart/form-data' : 'application/json')
  )
    throw new Error('content type mismatch');
  return op;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const args = process.argv.slice(2);
    if (args.length > 1)
      throw new Error(
        'Usage: node check-service-operations.mjs [proxy-manifest.json|--print]',
      );
    console.error('Checking App proxy contract');
    if (args[0] === '--print')
      console.log(JSON.stringify(generateOperations(), null, 2));
    else {
      const actual = read(args[0] ?? manifest);
      verifyOperations(actual);
      console.log(
        actual.sourceCommit,
        actual.actions.length,
        'App operations verified',
      );
    }
  } catch (error) {
    console.error('App proxy validation failed:', error.message);
    process.exitCode = 1;
  }
}
