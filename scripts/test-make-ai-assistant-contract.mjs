#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(
  process.argv[2] ??
    path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
);
const skill = path.join(root, 'skills/make-ai-assistant');
const read = (name) => fs.readFileSync(path.join(skill, name), 'utf8');
const guide = read('SKILL.md');
const workflow = fs.readFileSync(
  path.join(root, '.github/workflows/skill-metadata-lint.yml'),
  'utf8',
);
const agentPackagePins = (steps) =>
  [...steps.matchAll(/--package=@qfei-design\/make-ai-assistant@([^\s\\]+)/gu)].map(([, version]) => version);
const steps = workflow.split('\n      - name: ').slice(1);
const lockedStep = steps.find((step) => step.startsWith('Check locked Agent 0.4.6 compatibility\n'));
assert.ok(lockedStep, 'CI must retain verification for existing 0.4.6 locks');
assert.deepEqual(agentPackagePins(lockedStep), ['0.4.6']);
const defaultSteps = steps.filter((step) => step !== lockedStep).join('\n');
const packagePins = agentPackagePins(defaultSteps);
const { selectDistribution, released } = await import(
  pathToFileURL(path.join(skill, 'scripts/agent-distribution.mjs')).href
);
const legacy = { version: '0.4.10', tree: '51cf1130572d8299bd78affdf9819d2b7a8855b736555ef50ca744a0331c18b3' };
assert.deepEqual(released, legacy);
assert.deepEqual(packagePins, Array(4).fill(released.version));
for (const step of steps.filter((step) => agentPackagePins(step).length)) {
  assert.match(step, /--registry=https:\/\/registry\.npmjs\.org\//);
}
assert.match(defaultSteps, /^\s+node skills\/make-ai-assistant\/scripts\/check-service-operations\.mjs$/m);
if (released.version === legacy.version) assert.doesNotMatch(defaultSteps, /--run-stream/);

const wire = 'node skills/make-ai-assistant/scripts/verify-agent-default-contract.mjs "$agent_test_dependencies"';
function assertWireStep(step, release) {
  assert.ok(step, 'CI must verify the default Agent wire contract');
  assert.deepEqual(agentPackagePins(step), [release.version]);
  const commands = step.split('\n').filter((line) => line.includes('verify-agent-default-contract.mjs'));
  const expected = release.version === '0.4.11' ? wire + ' --run-stream' : wire;
  assert.deepEqual(commands.map((line) => line.trim()), [expected],
    'CI must verify message identity and the run stream on the matching public SDK');
}
const official = steps.find((step) => step.startsWith('Check official Agent package and documented host example\n'));
assertWireStep(official, released);

// Simulated promotion exercises selection only, never package acceptance.
const future = { version: '0.4.11', tree: 'a'.repeat(64) };
const tgz = path.resolve('candidate.tgz');
const candidate = ['--run-stream', '0.4.11-beta.1', tgz, 'b'.repeat(64)];
assert.equal(selectDistribution(['--run-stream', future.version, tgz, candidate[3]]).channel, 'candidate');
assert.deepEqual(selectDistribution([], legacy), { ...legacy, channel: 'public', runStream: false });
assert.throws(() => selectDistribution(['--run-stream'], legacy), /expected --run-stream/);
assert.deepEqual(selectDistribution(['--run-stream'], future), { ...future, channel: 'public', runStream: true });
const promoted = '--package=@qfei-design/make-ai-assistant@0.4.11\n' + wire;
assertWireStep(promoted + ' --run-stream', future);
assert.throws(() => assertWireStep(promoted, future));
assert.throws(() => assertWireStep(promoted + ' --run-stream', legacy));
assert.deepEqual(selectDistribution([], future), { ...future, channel: 'public', runStream: true });
for (const release of [legacy, future]) {
  const profile = selectDistribution(candidate, release);
  assert.equal(profile.channel, 'candidate');
  assert.equal(profile.runStream, true);
  assert.equal(profile.version, candidate[1]);
  assert.equal(profile.archive, tgz);
  assert.equal(profile.approved, candidate[3]);
}
for (const args of [
  candidate.slice(0, 2), candidate.slice(0, 3), [...candidate, '--fallback'],
  ['--other', ...candidate.slice(1)], [...candidate.slice(0, 3), 'invalid'],
  ['--run-stream', candidate[1], 'relative.tgz', candidate[3]],
  ...['0.4.10', '^0.4.11', 'latest', 'beta'].map((version) =>
    ['--run-stream', version, tgz, candidate[3]]),
]) {
  for (const release of [legacy, future]) assert.throws(() => selectDistribution(args, release));
}
assert.throws(() => selectDistribution([], { ...future, version: candidate[1] }));
assert.throws(() => selectDistribution([], { ...future, tree: null }));
for (const file of ['verify-agent-package', 'verify-agent-terminal-notice', 'verify-agent-ui', 'verify-host-example']) {
  const command = `node skills/make-ai-assistant/scripts/${file}.mjs`;
  assert.ok(defaultSteps.includes(command), `CI must run ${file} against the default package`);
  assert.ok(lockedStep.includes(command), `CI must run ${file} against the existing lock`);
}
assert.match(defaultSteps, /verify-agent-ui\.mjs[^\n]* --verify-makedesign-theme/);
const service = fs.readFileSync(path.join(root, 'skills/make-app-service/SKILL.md'), 'utf8');
assert.ok(service.includes('../make-ai-assistant/references/package-integration.md'),
  'Service must refer to the Agent package baseline');
assert.doesNotMatch(service, /\b\d+\.\d+\.\d+\s+(?:Agent Public API v1|public `assertAgentRequest`)/u,
  'the Service Agent instructions must inherit the SDK release from the Agent Skill');
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
const overview = readme.match(/^### make-ai-assistant\n([^\n]+)/mu)?.[1];
assert.ok(overview?.includes('@qfei-design/make-ai-assistant@' + packagePins[0]),
  'the README introduction must identify the verified SDK release');
assert.doesNotMatch(overview, /\bSkill\s+\d+\.\d+\.\d+/iu, 'the README must not duplicate Skill metadata');
for (const file of fs.readdirSync(path.join(skill, 'references'))) {
  assert.ok(
    guide.includes('references/' + file),
    file + ' must be discoverable'
  );
  if (!file.endsWith('.md')) continue;
  const text = read('references/' + file);
  assert.doesNotMatch(
    text,
    /\/(?:Users|home|var\/folders)\/|ExpensePoc|expensePoc|报销|tenant-87/,
    file + ' must be portable'
  );
  assert.doesNotMatch(
    text,
    /createMakeAgentClient|ResponseSnapshot|Make-AI-Api-Version|client\.responses\.subscribe|AI_UNSUPPORTED_MEDIA/,
    file + ' retains a retired protocol'
  );
}
assert.match(guide, /MakeAppAssistantEntry/);
const integration = read('references/package-integration.md');
assert.match(integration, /createAgentClient/);
assert.ok(guide.includes('--expected-package-version=' + released.version));
assert.ok(guide.includes('**' + released.version + '**'));
const validation = read('references/validation-tools.md');
assert.ok(validation.includes('--expected-package-version=' + released.version));
assert.ok(validation.includes('--run-stream "$EXACT_VERSION" "$ABSOLUTE_TGZ" "$APPROVED_SHA256"'));
assert.ok(integration.includes('@qfei-design/make-ai-assistant@' + released.version));
assert.match(integration, /存量项目[^\n]*锁(?:定|版|文件)/);
assert.ok(read('agents/openai.yaml').includes('official ' + released.version + ' SDK'));
assert.match(
  read('references/make-app-host-integration.md'),
  /app\.id|app: \{ id/
);
assert.match(read('references/testing-and-pitfalls.md'), /独立|independent/);
assert.match(read('agents/openai.yaml'), /MakeAppAssistantEntry/);
console.log('make-ai-assistant skill portability and resources passed');
