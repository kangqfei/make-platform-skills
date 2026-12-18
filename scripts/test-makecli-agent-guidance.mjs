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

assert.match(skill, /## Make Agent management/, 'makecli SKILL.md must expose Make Agent management heading');
assert.match(skill, /references\/agent-management\.md/, 'makecli SKILL.md must link references/agent-management.md');
assert.match(skill, /Agent Vault|保险箱/, 'makecli SKILL.md must route Agent Vault requests');
assert.match(skill, /Feishu|飞书群聊/, 'makecli SKILL.md must route Feishu group chat requests');
assert.match(cliRef, /agent-management\.md/, 'cli-reference.md must point to agent-management.md');

for (const snippet of [
  'makecli agent create',
  'makecli agent model list',
  'makecli agent binding add',
  'makecli agent channel feishu register',
  'makecli agent channel feishu sync',
  'makecli agent channel feishu config',
  'makecli agent channel feishu credential',
  'makecli agent vault create',
  'makecli agent vault replace',
  '127.0.0.1',
  'open.feishu.cn',
  '正式企业',
]) {
  assert.ok(guide.includes(snippet), `agent-management.md must include ${JSON.stringify(snippet)}`);
}

console.log('makecli agent/feishu/vault skill guidance contract passed');
