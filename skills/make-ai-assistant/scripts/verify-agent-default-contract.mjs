#!/usr/bin/env node
// Exercise the default SDK's public App behavior against an isolated Gateway transport.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { selectDistribution, verifiedEntry } from './agent-distribution.mjs';
import { baseRequests, extensionRequests } from './agent-request-samples.mjs';
import { verifyOperations, resolveOperation } from './check-service-operations.mjs';

const [workspace, ...extra] = process.argv.slice(2);
assert.ok(workspace, 'expected a consumer workspace');
const profile = selectDistribution(extra);
const { runStream } = profile;
const { AgentSessionController, createAgentClient, assertAgentRequest, assertAgentResponse } = await import(
  pathToFileURL(verifiedEntry(workspace, profile)).href
);
const manifest = JSON.parse(readFileSync(
  new URL('../references/service-operations.json', import.meta.url), 'utf8',
));
verifyOperations(manifest);

test('public request validator matches the selected distribution across all 36 operations', () => {
  const samples = { ...baseRequests, ...extensionRequests };
  const operations = manifest.actions.map(({ path, method, target }) =>
    path.slice(1).replaceAll('/', '.') + '.' + (method === 'GET' ? 'GetResource' : target.split('.')[1]));
  assert.equal(operations.length, 36);
  assert.equal(Object.keys(baseRequests).length, 25);
  assert.deepEqual(Object.keys(samples).sort(), operations.sort());
  const create = 'session.message.CreateResource';
  const attached = { ...baseRequests[create], clientMsgId: 'sample', idempotentAttach: true };
  if (runStream) assertAgentRequest(create, attached);
  else assert.throws(() => assertAgentRequest(create, attached), { code: 'AI_INVALID_ARGUMENT' });
  assert.throws(() => assertAgentRequest(create, { ...attached, idempotentAttach: 'yes' }),
    { code: 'AI_INVALID_ARGUMENT' });
  for (const [operation, input] of Object.entries(samples)) {
    const invalid = { code: 'AI_INVALID_ARGUMENT' };
    if (runStream || Object.hasOwn(baseRequests, operation)) {
      assertAgentRequest(operation, input);
      assert.throws(() => assertAgentRequest(operation, { ...input, unexpectedProperty: true }), invalid, operation);
    } else {
      assert.throws(() => assertAgentRequest(operation, input), invalid, operation);
    }
  }
});

const id = (resource) => resource + '_01a161562d0078558a5e0982108b1aa4';
const sessionId = id('session');
const agent = { type: 'agent', id: id('agent') };
const taskId = id('task');
const messageId = id('message');
const configVersion = { id: id('agent_config_version'), version: 1 };
const at = '2026-11-13T00:00:00Z';
const session = {
  id: sessionId,
  title: 'Sample',
  type: 'personal',
  source: { type: 'channel', channelType: 'webchat', externalId: null },
  createdBy: { type: 'user', id: '101' },
  meta: { createdAt: at, updatedAt: at },
};
const task = {
  id: taskId,
  sessionId,
  triggerMessageId: messageId,
  agent,
  state: 'running',
  waitReason: 'document_processing',
  endReason: null,
  meta: { createdAt: at, updatedAt: at, startedAt: at, finishedAt: null },
  configVersion,
};
const text = [{ type: 'text', text: 'sample', contentId: null, fileName: null, mediaType: null }];
const frozenPlugins = [{
  pluginKey: 'SampleTool',
  pluginType: 'skill',
  name: 'Sample Tool',
  description: 'Fixture Skill',
  ownerScope: 'app',
  version: 1,
}];
const taskExpansion = { id: taskId, expand: ['frozenPlugins', 'pluginLoads'] };
const prefix = '/api/make/app/agent/v1';

function json(data, { code = 200, msg = 'ok', pagination } = {}) {
  return {
    status: code,
    headers: { 'content-type': 'application/json' },
    body: (async function* () {
      yield new TextEncoder().encode(JSON.stringify({ code, msg, data, pagination }));
    })(),
  };
}

function makeGateway({ runningTask, rejectDetail = false } = {}) {
  const sent = [];
  const expansions = [];
  const unexpected = [];
  const cursors = [];
  const client = createAgentClient({
    scope: { appKey: 'SampleApp', identityKey: 'sample-tenant:sample-user' },
    basePath: prefix,
    transport: {
      retryOwner: 'sdk',
      async request(request, options) {
        assert.ok(request.path.startsWith(prefix + '/'), request.path);
        const resource = request.path.slice(prefix.length).split('?')[0];
        const headers = new Headers(request.headers);
        const expected = runStream ? 'control-gate-v1, plugin-package-v1, external-authorization-v1' : null;
        // Optional calls can recover from transport errors. Retain any mismatch for the outer assertion.
        if (headers.get('X-Make-Agent-Capabilities') !== expected) unexpected.push({ resource, header: 'capabilities' });
        assert.equal(headers.get('X-Make-Agent-Capabilities'), expected);
        if (resource === '/session/stream') {
          assert.equal(headers.get('Last-Event-ID'), new URL(request.path,'https://fixture.invalid').searchParams.get('after'));
          assert.equal(request.method, 'GET');
          const signal = options.signal;
          return {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
            body: (async function* () {
              if (signal && !signal.aborted) await once(signal, 'abort');
            })(),
          };
        }
        assert.equal(request.method, 'POST');
        const action = Object.entries(request.headers).find(
          ([name]) => name.toLowerCase() === 'x-make-target',
        )?.[1];
        const body = JSON.parse(new TextDecoder().decode(request.body));
        switch (resource + ' ' + action) {
          case '/session MakeService.GetResource':
            return json({ session, asOf: '7' });
          case '/control-gate MakeService.ListResources':
            if (!runStream) unexpected.push({ resource, action });
            return json({items:[]});
          case '/session/task/step MakeService.ListResources':
            cursors.push(body.cursor);
            return json({segments:[],nextCursor:body.cursor ? null : 'page-two'});
          case '/session/task MakeService.GetResource':
            expansions.push(body);
            return rejectDetail
              ? json({ reason: 'invalid_request' }, { code: 400, msg: 'unknown expansion' })
              : json({ task: { ...task, related: { frozenPlugins } } });
          case '/session/task MakeService.ListResources':
          case '/session/message MakeService.ListResources':
          case '/session/message/queue MakeService.ListResources':
          case '/session/run MakeService.ListResources':
            return json({
              items: resource === '/session/task' && runningTask ? [{ task: runningTask }] : [],
              asOf: '7',
            }, { pagination: { size: body.pagination?.size ?? 50, nextCursor: null } });
          case '/session/message MakeService.CreateResource': {
            sent.push(body);
            return json({
              message: {
                id: messageId,
                sessionId,
                sequence: sent.length,
                type: 'user',
                author: { type: 'user', id: '101' },
                recipients: [agent],
                producedByTaskId: null,
                replyToMessageId: null,
                parts: text,
                state: 'completed',
                meta: { createdAt: at, finishedAt: at },
              },
              agentMsg: '',
              related: {
                requestResult: {
                  requestId: body.requestId,
                  operation: { resource, action: 'CreateResource' },
                  recordedAt: at,
                  resources: [{ type: 'message', id: messageId }],
                  decisions: [],
                },
              },
            });
          }
          default:
            unexpected.push({ resource, action });
            return json({ reason: 'not_found' }, { code: 404, msg: 'unexpected route' });
        }
      },
    },
  });
  const controller = new AgentSessionController({
    client,
    agentId: agent.id,
    sessionId,
    title: 'Sample',
    source: 'webchat',
  });
  return { client, controller, sent, expansions, unexpected, cursors };
}

test('default SDK accepts the nullable input capability and document processing state', () => {
  assert.doesNotThrow(() => assertAgentResponse('agent.input-capabilities.GetResource', {
    code: 200, msg: 'ok', data: { agent, configVersion, inputCapabilities: null },
  }));
  const taskResponse = (value) =>
    assertAgentResponse('session.task.GetResource', {
      code: 200, msg: 'ok', data: { task: value },
    });
  assert.doesNotThrow(() => taskResponse(task));
  assert.throws(() => taskResponse({
    ...task, state: 'queued', meta: { ...task.meta, startedAt: null },
  }));
});

test('default SDK sends ordinary messages without adding unselected Skill references', {
  timeout: 10000,
}, async () => {
  const { client, controller, sent, unexpected } = makeGateway();
  try {
    assert.equal(typeof client.stream.subscribeRun, runStream ? 'function' : 'undefined');
    assert.equal((await controller.send(text)).message.id, messageId);
    assert.equal((await controller.send(text, undefined, [{ pluginKey: 'SampleTool' }]))
      .message.id, messageId);
    assert.equal(sent.length, 2);
    assert.ok(sent[0].requestId);
    assert.ok(sent[1].requestId && sent[1].requestId !== sent[0].requestId);
    const intent = (requestId) => runStream ? { clientMsgId: requestId, idempotentAttach: true } : {};
    assert.deepEqual(sent[0], {
      ...intent(sent[0].requestId),
      requestId: sent[0].requestId, sessionId, parts: text, recipients: [agent],
    });
    assert.deepEqual(sent[1], {
      ...intent(sent[1].requestId),
      requestId: sent[1].requestId,
      sessionId,
      parts: text,
      recipients: [{ ...agent, pluginReferences: [{ pluginKey: 'SampleTool' }] }],
    });
    assert.deepEqual(unexpected, []);
  } finally {
    controller.dispose();
    client.dispose();
  }
});

for (const rejectDetail of [false, true]) {
  test(rejectDetail
    ? 'task restore remains usable when Gateway rejects optional expansion'
    : 'task restore reads plugin details through the allowed task Get operation',
  { timeout: 10000 }, async () => {
    const { client, controller, expansions, sent, unexpected, cursors } = makeGateway({
      runningTask: task, rejectDetail,
    });
    try {
      await controller.restore();
      // The optional expansion is intentionally independent of the main restore promise.
      await setImmediate();
      const snapshot = controller.getSnapshot();
      assert.deepEqual(expansions, [taskExpansion]);
      assert.deepEqual(cursors, runStream ? [undefined, 'page-two'] : []);
      assert.deepEqual(sent, []);
      assert.deepEqual(unexpected, []);
      assert.equal(snapshot.state.sessionId, sessionId);
      assert.equal(snapshot.error, '');
      assert.equal(snapshot.state.tasks[taskId]?.waitReason, 'document_processing');
      assert.deepEqual(snapshot.state.tasks[taskId]?.related?.frozenPlugins,
        rejectDetail ? undefined : frozenPlugins);
    } finally {
      controller.dispose();
      client.dispose();
    }
  });
}

if (runStream) {
  test('run stream uses the App GET route, resumes once and cancels the reader', {
    timeout: 10000,
  }, async () => {
    const runId = id('run');
    const operation = 'session.run-stream.GetResource';
    const query = { sessionId, runId, after_seq: '0' };
    assertAgentRequest(operation, query);
    assert.throws(() => assertAgentRequest(operation, { sessionId }));
    assert.throws(() => assertAgentRequest(operation, { ...query, after: '1' }));
    assert.throws(() => assertAgentRequest(operation, { ...query, after_seq: '-1' }));
    const attempts = [];
    const frame = (seqNo, stage) => new TextEncoder().encode(
      'id: ' + seqNo + '\nevent: run.event\ndata: ' +
      JSON.stringify({ sessionId, runId, seqNo, stage, occurredAt: at }) + '\n\n',
    );
    const client = createAgentClient({
      basePath: prefix,
      scope: { appKey: 'SampleApp', identityKey: 'sample-tenant:sample-user' },
      retry: { maxDelayMs: 0 },
      transport: {
        retryOwner: 'sdk',
        async request(request, { signal }) {
          const attempt = attempts.push({ request, signal });
          return {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
            body: (async function* () {
              if (attempt === 3) {
                yield frame(8, 'STEP_STARTED');
                if (!signal.aborted) await once(signal, 'abort');
                return;
              }
              yield frame(1, 'STEP_RETRYING');
              if (attempt === 2) yield frame(2, 'RUN_TERMINAL_FAILED');
            })(),
          };
        },
      },
    });
    try {
      const observed = [];
      for await (const event of client.stream.subscribeRun({ sessionId, runId }))
        observed.push([event.seqNo, event.stage]);
      assert.deepEqual(observed, [[1, 'STEP_RETRYING'], [2, 'RUN_TERMINAL_FAILED']]);
      assert.equal(attempts.length, 2);
      const stop = new AbortController();
      const reader = client.stream.subscribeRun({ sessionId, runId, afterSeq: 7 }, { signal: stop.signal });
      assert.equal((await reader.next()).value.seqNo, 8);
      stop.abort();
      assert.ok(attempts[2].signal.aborted);
      await reader.return();
      assert.equal(attempts.length, 3);
      for (const [i, cursor] of ['0', '1', '7'].entries()) {
        const { request } = attempts[i];
        const url = new URL(request.path, 'https://fixture.invalid');
        const headers = new Headers(request.headers);
        assert.equal(request.method, 'GET');
        assert.equal(url.pathname, prefix + '/session/run-stream');
        assert.equal(headers.get('Accept'), 'text/event-stream');
        assert.equal(headers.get('Last-Event-ID'), cursor);
        assert.equal(headers.has('X-Make-Target'), false);
        const action = resolveOperation({
          method: request.method, path: url.pathname.slice(prefix.length),
        }, manifest);
        assert.equal(action.mode, 'sse');
        assert.deepEqual([...url.searchParams.keys()].sort(), [...action.stream.query].sort());
        const dto = Object.fromEntries(url.searchParams);
        assert.deepEqual(dto, { sessionId, runId, after_seq: cursor });
        assertAgentRequest(operation, dto);
      }
    } finally {
      client.dispose();
    }
  });
}
