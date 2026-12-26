// Independent positive requests for the App proxy allowlist. No credentials or live calls.
const id = (type) => type + '_01a161562d0078558a5e0982108b1aa4';
const requestId = 'sample', sessionId = id('session'), taskId = id('task');
const messageId = id('message'), agentId = id('agent'), runId = id('run');
const gateId = 'sample-gate';
const source = { type: 'channel', channelType: 'webchat', externalId: null };

export const baseRequests = {
  'agent.GetResource': { key: 'Sample', appKey: 'SampleApp' },
  'agent.ListResources': { view: 'webchat' },
  'agent.input-capabilities.GetResource': { agentId, source: 'webchat' },
  'session.CreateResource': { requestId, title: 'Sample', type: 'personal', source },
  'session.GetResource': { id: sessionId },
  'session.ListResources': {},
  'session.preference.UpdateResource': { requestId, sessionId, pinned: true },
  'session.message.CreateResource': {
    requestId, sessionId, recipients: [{ type: 'agent', id: agentId }],
    parts: [{ type: 'text', text: 'sample', contentId: null, fileName: null, mediaType: null }],
  },
  'session.message.GetResource': { id: messageId },
  'session.message.ListResources': { sessionId },
  'session.message.queue.ListResources': { sessionId, agentId },
  'session.message.cancel.CreateResource': { requestId, messageId, agentId },
  'session.message.resume.CreateResource': { requestId, messageId, agentId },
  'session.message.feedback.UpdateResource': { requestId, messageId, rating: 'positive' },
  'session.task.GetResource': { id: taskId },
  'session.task.ListResources': { sessionId },
  'session.task.stop.CreateResource': { requestId, taskId },
  'session.task.steer.ListResources': { taskId },
  'session.run.GetResource': { id: runId },
  'session.run.ListResources': { sessionId },
  'session.run.answer.CreateResource': { requestId, runId, answer: {} },
  'session.request.GetResource': { requestId, operation: { resource: '/session/message', action: 'CreateResource' } },
  'session.stream.GetResource': { sessionId, after: '0' },
  'content.CreateResource': { requestId, fileName: 'sample.png', mediaType: 'image/png' },
  'content.GetResource': { contentId: id('content') },
};

export const extensionRequests = {
  'control-gate.ListResources': { sessionId },
  'control-gate.GetResource': { gateId },
  'control-gate.decision.CreateResource': { gateId, decision: 'reject' },
  'control-gate.rollback.CreateResource': { gateId },
  'control-gate.challenge.CreateResource': { gateId },
  'control-gate.challenge.StatusResource': { gateId },
  'control-gate.challenge.response.CreateResource': { gateId, callbackUrl: 'https://example.invalid/callback' },
  'oauth.launch.CreateResource': { gateId },
  'oauth.complete.CreateResource': { state: 'sample', code: 'sample' },
  'session.task.step.ListResources': { sessionId, taskId, size: 100 },
  'session.run-stream.GetResource': { sessionId, runId, after_seq: '0' },
};
