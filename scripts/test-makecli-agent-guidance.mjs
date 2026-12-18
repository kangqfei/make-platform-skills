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

// 1. Exact unique H2 heading and real Markdown links in SKILL.md and cli-reference.md.
const skillH2 = extractH2HeadingsOutsideFences(skill);
const agentH2Count = skillH2.filter((h) => h.toLowerCase() === 'make agent management').length;
assert.equal(agentH2Count, 1, `Expected exactly 1 "## Make Agent management" H2 in SKILL.md, got ${agentH2Count}`);
assert.match(skill, /\[[^\]]+\]\(references\/agent-management\.md\)/, 'makecli SKILL.md must contain a Markdown link to references/agent-management.md');
assert.match(cliRef, /\[[^\]]+\]\(agent-management\.md(?:#[^)]+)?\)/, 'cli-reference.md must contain a Markdown link to agent-management.md');
assert.match(skill, /Agent Vault|保险箱/, 'makecli SKILL.md must route Agent Vault requests');
assert.match(skill, /Feishu|飞书群聊/, 'makecli SKILL.md must route Feishu group chat requests');
assert.doesNotMatch(skill, /All create commands accept `--dry-run`/, 'SKILL.md must not claim agent create / agent vault create accept --dry-run');

// 2. cli-reference.md must stay aligned with Make.AgentSkill / Make.Agent support and manifest-scope.mjs boundary.
assert.match(cliRef, /Make\.AgentSkill.*Make\.Agent/, 'cli-reference.md must mention Make.AgentSkill and Make.Agent in diff/apply');
assert.match(cliRef, /manifest-scope\.mjs/, 'cli-reference.md must clarify manifest-scope.mjs schema-only scope');

// 3. Staged YAML safety: dry-run and formal apply MUST NOT share one copy-pasteable shell block.
const guideBlocks = extractFencedBlocks(guide);
for (const block of guideBlocks) {
  const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
  const hasDryRunApply = lines.some((l) => l.startsWith('makecli apply ') && l.includes('--dry-run'));
  const hasFormalApply = lines.some((l) => l.startsWith('makecli apply ') && !l.includes('--dry-run'));
  const hasDiff = lines.some((l) => l.startsWith('makecli diff '));
  assert.ok(!(hasDiff && hasFormalApply), 'YAML diff and formal apply must be in separate code blocks');
  assert.ok(!(hasDryRunApply && hasFormalApply), 'YAML apply --dry-run and formal apply must be in separate code blocks');
}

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

for (const requiredExact of [
  '--capture-mode continuous',
  '--capture-mode trigger_only',
  '--availability partial --department-ids 0 --include-subdepartments',
  '--kind account_password',
  '--version 1',
  '127.0.0.1',
  'open.feishu.cn',
  '正式企业',
  'my-auth',
  'agent create',
  'agent vault create',
  '明文密钥不得进入',
]) {
  assert.ok(guide.includes(requiredExact), `agent-management.md must include ${JSON.stringify(requiredExact)}`);
}

// 5. No internal company domains in published skill guide.
assert.doesNotMatch(guide, /\bqtech\.cn\b|\.internal\b/i, 'Published agent-management.md must use neutral example domains');

console.log('makecli agent/feishu/vault skill guidance contract passed');
