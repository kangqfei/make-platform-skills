#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(process.argv[2] ?? path.join(scriptDir, '..'));

const skillPath = path.join(repoRoot, 'skills/makecli/SKILL.md');
const guidePath = path.join(repoRoot, 'skills/makecli/references/agent-management.md');
const cliRefPath = path.join(repoRoot, 'skills/makecli/references/cli-reference.md');

const skill = fs.readFileSync(skillPath, 'utf8');
const guide = fs.readFileSync(guidePath, 'utf8');
const cliRef = fs.readFileSync(cliRefPath, 'utf8');

const parseFenceOpen = (line) => {
  const m = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
  if (!m) return null;
  const marker = m[1];
  const info = m[2];
  if (marker[0] === '`' && info.includes('`')) return null;
  return { ch: marker[0], len: marker.length };
};

const isFenceClose = (line, fence) => {
  const m = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
  return Boolean(m && m[1][0] === fence.ch && m[1].length >= fence.len);
};

const extractFencedBlocks = (markdown) => {
  const blocks = [];
  const lines = markdown.split(/\r?\n/);
  let fence = null;
  let current = [];
  for (const line of lines) {
    if (!fence) {
      const opened = parseFenceOpen(line);
      if (opened) {
        fence = opened;
        current = [];
      }
      continue;
    }
    if (isFenceClose(line, fence)) {
      blocks.push(current.join('\n'));
      fence = null;
      continue;
    }
    current.push(line);
  }
  return blocks;
};

const extractH2HeadingsOutsideFences = (markdown) => {
  const headings = [];
  const lines = markdown.split(/\r?\n/);
  let fence = null;
  for (const line of lines) {
    if (!fence) {
      const opened = parseFenceOpen(line);
      if (opened) {
        fence = opened;
        continue;
      }
      const h2 = line.match(/^ {0,3}##[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/);
      if (h2) {
        headings.push(h2[1].trim().replace(/\s+/g, ' '));
      }
    } else if (isFenceClose(line, fence)) {
      fence = null;
    }
  }
  return headings;
};

const stripFencedBlocks = (markdown) => {
  const out = [];
  const lines = markdown.split(/\r?\n/);
  let fence = null;
  for (const line of lines) {
    if (!fence) {
      const opened = parseFenceOpen(line);
      if (opened) {
        fence = opened;
        continue;
      }
      out.push(line);
    } else if (isFenceClose(line, fence)) {
      fence = null;
    }
  }
  return out.join('\n');
};

// 1. Exact unique H2 heading and real Markdown links outside code fences in SKILL.md and cli-reference.md.
const skillH2 = extractH2HeadingsOutsideFences(skill);
const agentH2Count = skillH2.filter((h) => h.toLowerCase() === 'make agent management').length;
assert.equal(agentH2Count, 1, `Expected exactly 1 "## Make Agent management" H2 in SKILL.md, got ${agentH2Count}`);
const skillProse = stripFencedBlocks(skill);
const cliRefProse = stripFencedBlocks(cliRef);
assert.match(skillProse, /\[[^\]]+\]\(references\/agent-management\.md\)/, 'makecli SKILL.md prose must contain a Markdown link to references/agent-management.md');
assert.match(cliRefProse, /\[[^\]]+\]\(agent-management\.md(?:#[^)]+)?\)/, 'cli-reference.md prose must contain a Markdown link to agent-management.md');
assert.match(skillProse, /Agent Vault|保险箱/, 'makecli SKILL.md must route Agent Vault requests');
assert.match(skillProse, /Feishu|飞书群聊/, 'makecli SKILL.md must route Feishu group chat requests');
assert.doesNotMatch(skillProse, /All create commands accept `--dry-run`/, 'SKILL.md must not claim agent create / agent vault create accept --dry-run');

// 2. cli-reference.md must stay aligned with Make.AgentSkill / Make.Agent support and manifest-scope.mjs boundary.
assert.match(cliRefProse, /Make\.AgentSkill.*Make\.Agent/, 'cli-reference.md must mention Make.AgentSkill and Make.Agent in diff/apply');
assert.match(cliRefProse, /manifest-scope\.mjs/, 'cli-reference.md must clarify manifest-scope.mjs schema-only scope');

// 3. Staged YAML safety: all 4 stages MUST exist in order in 4 separate code blocks, never combining diff/dry-run with formal apply.
const guideBlocks = extractFencedBlocks(guide);
const yamlStageOrder = [];
for (const block of guideBlocks) {
  const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
  const hasDryRunApply = lines.some((l) => l.startsWith('makecli apply ') && l.includes('--dry-run'));
  const hasFormalApply = lines.some((l) => l.startsWith('makecli apply ') && !l.includes('--dry-run'));
  const hasJsonDiff = lines.some((l) => l.startsWith('makecli diff ') && l.includes('--output json'));
  const hasPlainDiff = lines.some((l) => l.startsWith('makecli diff ') && !l.includes('--output json'));
  assert.ok(!((hasJsonDiff || hasPlainDiff) && hasFormalApply), 'YAML diff and formal apply must be in separate code blocks');
  assert.ok(!(hasDryRunApply && hasFormalApply), 'YAML apply --dry-run and formal apply must be in separate code blocks');
  assert.ok(!((hasJsonDiff || hasPlainDiff) && hasDryRunApply), 'YAML diff and apply --dry-run must be in separate code blocks');
  if (hasJsonDiff) yamlStageOrder.push('diff_json');
  if (hasDryRunApply) yamlStageOrder.push('apply_dry_run');
  if (hasFormalApply) yamlStageOrder.push('apply_formal');
  if (hasPlainDiff) yamlStageOrder.push('diff_readback');
}
assert.deepEqual(
  yamlStageOrder,
  ['diff_json', 'apply_dry_run', 'apply_formal', 'diff_readback'],
  `Expected 4 staged YAML blocks in exact order, got: ${JSON.stringify(yamlStageOrder)}`,
);

// 4. Executable command flags, version guards, context/profile preservation, and security boundaries.
const commandLines = guideBlocks
  .flatMap((b) => b.split('\n'))
  .map((l) => l.trim())
  .filter((l) => l.startsWith('makecli '));

assert.ok(commandLines.length >= 40, `Expected >= 40 documented makecli command examples, got ${commandLines.length}`);
for (const line of commandLines) {
  if (line.startsWith('makecli agent skill init ') || line.startsWith('makecli agent skill validate ')) {
    continue;
  }
  assert.ok(
    line.includes('--context "$CTX"') && line.includes('--profile "$PROFILE"'),
    `Remote example must preserve --context "$CTX" --profile "$PROFILE": ${line}`,
  );
}

for (const guardedPrefix of [
  'makecli agent update ',
  'makecli agent enable ',
  'makecli agent disable ',
  'makecli agent delete ',
  'makecli agent binding add ',
  'makecli agent binding update ',
  'makecli agent binding enable ',
  'makecli agent binding disable ',
  'makecli agent binding remove ',
  'makecli agent channel enable ',
  'makecli agent channel disable ',
  'makecli agent channel feishu config ',
]) {
  const matched = commandLines.filter((l) => l.startsWith(guardedPrefix));
  assert.ok(matched.length > 0, `Expected at least one example starting with ${JSON.stringify(guardedPrefix)}`);
  for (const line of matched) {
    assert.ok(
      line.includes('--expected-version-id "$REV"'),
      `Mutable write example must include --expected-version-id "$REV": ${line}`,
    );
  }
}

// Bind integer version flags directly to their owning commands.
const skillUpdatePushes = commandLines.filter((l) => l.startsWith('makecli agent skill push ') && l.includes('--key '));
assert.ok(skillUpdatePushes.length > 0, 'Expected at least one skill update push example');
for (const line of skillUpdatePushes) {
  assert.match(line, /--expected-version \d+/, `Skill update push must bind --expected-version <n>: ${line}`);
}
const skillDeletes = commandLines.filter((l) => l.startsWith('makecli agent skill delete '));
assert.ok(skillDeletes.length > 0, 'Expected at least one skill delete example');
for (const line of skillDeletes) {
  assert.match(line, /--expected-version \d+/, `Skill delete must bind --expected-version <n>: ${line}`);
}
const vaultReplaces = commandLines.filter((l) => l.startsWith('makecli agent vault replace '));
assert.ok(vaultReplaces.length > 0, 'Expected at least one vault replace example');
for (const line of vaultReplaces) {
  assert.match(line, /--version \d+/, `Vault replace must bind --version <n>: ${line}`);
}

// Negative assertions: commands that do NOT accept --expected-version-id or --dry-run must never show them in examples.
for (const noVersionIDPrefix of [
  'makecli agent create ',
  'makecli agent channel feishu register ',
  'makecli agent channel feishu sync ',
  'makecli agent channel feishu credential ',
  'makecli agent vault ',
]) {
  const matched = commandLines.filter((l) => l.startsWith(noVersionIDPrefix));
  assert.ok(matched.length > 0, `Expected at least one example starting with ${JSON.stringify(noVersionIDPrefix)}`);
  for (const line of matched) {
    assert.ok(
      !line.includes('--expected-version-id'),
      `Command does not accept --expected-version-id: ${line}`,
    );
  }
}

for (const noDryRunPrefix of [
  'makecli agent create ',
  'makecli agent delete ',
  'makecli agent skill delete ',
  'makecli agent channel feishu register ',
  'makecli agent channel feishu sync ',
  'makecli agent channel feishu credential ',
  'makecli agent vault ',
]) {
  const matched = commandLines.filter((l) => l.startsWith(noDryRunPrefix));
  assert.ok(matched.length > 0, `Expected at least one example starting with ${JSON.stringify(noDryRunPrefix)}`);
  for (const line of matched) {
    assert.ok(
      !line.includes('--dry-run'),
      `Command does not accept --dry-run: ${line}`,
    );
  }
}

// Guard prose assertions: ensure scoped version-id & dry-run exception explanations cannot regress to overbroad claims.
assert.doesNotMatch(
  guide,
  /Agent \/ Binding \/ Channel \/ `feishu config` 修改使用/,
  'agent-management.md must not over-generalize --expected-version-id to all Channel commands',
);
assert.match(
  guide,
  /不接受 `--expected-version-id` 的渠道写命令及其实际护栏[\s\S]*agent channel feishu register[\s\S]*agent channel feishu sync[\s\S]*agent channel feishu credential/,
  'agent-management.md must document actual guards for feishu register/sync/credential',
);
assert.match(
  guide,
  /不支持 `--dry-run`：`agent create`、`agent delete`、`agent skill delete`、`agent channel feishu register`、`agent channel feishu sync`、`agent channel feishu credential`（含首次手动绑定 `--app-id`）、`agent vault create\|replace\|delete`、`agent vault my-auth revoke`/,
  'agent-management.md must enumerate all write/create commands that do not accept --dry-run',
);

for (const requiredExact of [
  '--capture-mode continuous',
  '--capture-mode trigger_only',
  '--availability partial --department-ids 0 --include-subdepartments',
  '--kind account_password',
  '127.0.0.1',
  'open.feishu.cn',
  '正式企业',
  'my-auth',
  'agent create',
  'agent vault create',
  'agent channel feishu register',
  'agent channel feishu credential',
  '明文密钥不得进入',
]) {
  assert.ok(guide.includes(requiredExact), `agent-management.md must include ${JSON.stringify(requiredExact)}`);
}

// 5. Strict neutral example-domain allowlist across all URLs in published agent-management.md.
const urls = guide.match(/https?:\/\/[^\s"'`)>]+/g) ?? [];
assert.ok(urls.length >= 2, 'Expected documented example URLs in agent-management.md');
const allowedHosts = new Set(['example.com', 'example.org', 'example.net', 'open.feishu.cn', '127.0.0.1']);
for (const rawUrl of urls) {
  const host = new URL(rawUrl).hostname.toLowerCase();
  const isAllowed =
    allowedHosts.has(host) ||
    host.endsWith('.example.com') ||
    host.endsWith('.example.org') ||
    host.endsWith('.example.net');
  assert.ok(isAllowed, `Published agent-management.md URL must use a neutral allowlisted host, got ${rawUrl}`);
}
assert.doesNotMatch(guide, /\bqtech\.cn\b|\.internal\b/i, 'Published agent-management.md must not reference internal domains');

console.log('makecli agent/feishu/vault skill guidance contract passed');
