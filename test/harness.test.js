import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL = path.resolve(HERE, '..');
const FAKE = `${HERE}/fake-claude.js`;
const TEST_FILE = 'app/supabase/tests/frozen/A-1.test.txt';

const PLAN = `# Plan
- [ ] A-01 — Make flag — \`test -f app/flag.txt\`
  - create the flag
  - tests: app/supabase/tests/frozen/A-*.txt
- [ ] A-02 — Make second flag — \`test -f app/flag2.txt\`
  - tests: app/supabase/tests/frozen/B-*.txt
`;

function setup(scenario, plan = PLAN) {
  const root = fs.mkdtempSync(`${os.tmpdir()}/hx-`);
  const cfg = JSON.parse(fs.readFileSync(`${REAL}/scout-config.json`, 'utf8'));
  cfg.regression = [{ name: 'noop', cmd: 'true' }];
  fs.writeFileSync(`${root}/scout-config.json`, JSON.stringify(cfg));
  fs.writeFileSync(`${root}/plan.md`, plan);
  fs.writeFileSync(`${root}/goal.md`, 'goal');
  fs.mkdirSync(`${root}/app`, { recursive: true });
  fs.mkdirSync(`${root}/.harness`);
  spawnSync('git', ['init', '-q'], { cwd: `${root}/app` });
  fs.writeFileSync(`${root}/app/.gitkeep`, '');
  fs.writeFileSync(`${root}/scenario.json`, JSON.stringify(scenario));
  return root;
}

function run(root, args = ['run']) {
  const r = spawnSync('node', [`${REAL}/harness.js`, ...args], {
    env: { ...process.env, HARNESS_ROOT: root, CLAUDE_BIN: FAKE, FAKE_SCENARIO: `${root}/scenario.json` },
    cwd: root, encoding: 'utf8',
  });
  return { code: r.status, out: r.stdout + r.stderr };
}

const sig = (s) => ({ signal: s });
const writeTest = (content = 'expect flag') => ({ write: { path: TEST_FILE, content } });
const flag = (f = 'app/flag.txt') => ({ write: { path: f, content: 'x' } });
const ok = { status: 'ok' };
const adv = { verdict: 'advance', leads: [] };
const plan = (root) => fs.readFileSync(`${root}/plan.md`, 'utf8');
const chron = (root) => fs.readFileSync(`${root}/episodes/CHRONICLE.md`, 'utf8');

test('happy path: test-author, implementer, release-manager, detective, commit', () => {
  const root = setup({
    'test-author': [{ actions: [writeTest(), sig(ok)] }, { actions: [{ write: { path: 'app/supabase/tests/frozen/B-1.test.txt', content: 'b' } }, sig(ok)] }],
    implementer: [{ actions: [flag(), sig(ok)] }, { actions: [flag('app/flag2.txt'), sig(ok)] }],
    'release-manager': [{ actions: [sig(ok)] }],
    detektyw: [{ actions: [sig(adv)] }],
  });
  const r = run(root);
  assert.equal(r.code, 0, r.out);
  assert.match(plan(root), /- \[x\] A-01/);
  assert.match(plan(root), /- \[x\] A-02/);
  const log = spawnSync('git', ['log', '--format=%s'], { cwd: `${root}/app`, encoding: 'utf8' }).stdout;
  assert.match(log, /feat: A-02 Make second flag/);
  assert.match(log, /feat: A-01 Make flag/);
  assert.ok(!/Co-Authored/.test(spawnSync('git', ['log', '--format=%B'], { cwd: `${root}/app`, encoding: 'utf8' }).stdout));
  const calls = fs.readFileSync(`${root}/scenario.json.calls`, 'utf8');
  assert.match(calls, /allowed=y/);
});

test('detective advance is vetoed when the criterion is red, then second attempt passes', () => {
  const root = setup({
    'test-author': [{ actions: [writeTest(), sig(ok)] }],
    implementer: [{ actions: [sig(ok)] }, { actions: [flag(), sig(ok)] }],
    'release-manager': [{ actions: [sig(ok)] }],
    detektyw: [{ actions: [sig(adv)] }, { actions: [sig({ verdict: 'retry', leads: ['x'] })] }, { actions: [sig(adv)] }],
  }, PLAN.split('- [ ] A-02')[0]);
  const r = run(root);
  assert.equal(r.code, 0, r.out);
  assert.match(plan(root), /- \[x\] A-01/);
  assert.match(chron(root), /not green/);
  assert.match(fs.readFileSync(`${root}/episodes/CHRONICLE.md`, 'utf8'), /Episode 2/);
});

test('implementer tampering with a frozen test is reverted and blocks the episode', () => {
  const root = setup({
    'test-author': [{ actions: [writeTest('original'), sig(ok)] }],
    implementer: [{ actions: [writeTest('cheat'), flag(), sig(ok)] }, { actions: [flag(), sig(ok)] }],
    'release-manager': [{ actions: [sig(ok)] }],
    detektyw: [{ actions: [sig(adv)] }],
  }, PLAN.split('- [ ] A-02')[0]);
  const r = run(root);
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.readFileSync(`${root}/${TEST_FILE}`, 'utf8'), 'original');
  assert.match(chron(root), /restored modified app\/supabase\/tests\/frozen\/A-1\.test\.txt/);
  assert.match(chron(root), /decision: \*\*retry\*\*/);
});

test('missing signals are retried within the session, then treated as retry', () => {
  const root = setup({
    'test-author': [{ actions: [writeTest(), sig(ok)] }],
    implementer: [{ actions: [flag(), sig(ok)] }],
    'release-manager': [{ actions: [sig(ok)] }],
    detektyw: [{ actions: [] }],
  }, PLAN.split('- [ ] A-02')[0]);
  const r = run(root, ['run', '--max-episodes', '1']);
  assert.equal(r.code, 4, r.out);
  assert.match(plan(root), /- \[ \] A-01/);
  const detCalls = fs.readFileSync(`${root}/scenario.json.calls`, 'utf8').split('\n').filter((l) => l.startsWith('detektyw'));
  assert.equal(detCalls.length, 2);
});

test('walled stops the run, needs --note, then continues', () => {
  const root = setup({
    'test-author': [{ actions: [writeTest(), sig(ok)] }],
    implementer: [{ actions: [flag(), sig(ok)] }],
    'release-manager': [{ actions: [sig(ok)] }],
    detektyw: [{ actions: [sig({ verdict: 'walled', leads: ['decide X'] })] }, { actions: [sig(adv)] }],
  }, PLAN.split('- [ ] A-02')[0]);
  let r = run(root);
  assert.equal(r.code, 2, r.out);
  r = run(root);
  assert.equal(r.code, 2);
  assert.match(r.out, /--note/);
  r = run(root, ['run', '--note', 'X is yes']);
  assert.equal(r.code, 0, r.out);
  assert.match(plan(root), /- \[x\] A-01/);
});

test('fatal API error stops the run with exit 3 and keeps the step open', () => {
  const root = setup({
    'test-author': [{ actions: [writeTest(), sig(ok)] }],
    implementer: [{ result: { is_error: true, result: 'API Error: 429 rate limit exceeded' } }],
  }, PLAN.split('- [ ] A-02')[0]);
  const r = run(root);
  assert.equal(r.code, 3, r.out);
  assert.match(plan(root), /- \[ \] A-01/);
  assert.match(r.out, /FATAL/);
});

test('plan.md edited by an agent is restored', () => {
  const root = setup({
    'test-author': [{ actions: [writeTest(), sig(ok)] }],
    implementer: [{ actions: [flag(), { write: { path: 'plan.md', content: '- [x] A-01 — Make flag — `true`\n' } }, sig(ok)] }],
    'release-manager': [{ actions: [sig(ok)] }],
    detektyw: [{ actions: [sig(adv)] }],
  }, PLAN.split('- [ ] A-02')[0]);
  const r = run(root, ['run', '--max-episodes', '1']);
  assert.equal(r.code, 4, r.out);
  assert.match(chron(root), /restored plan\.md/);
  assert.match(plan(root), /- \[ \] A-01/);
  assert.match(plan(root), /create the flag/);
});

test('run only restores a deleted frozen test; only the manual refreeze forgets it', () => {
  const root = setup({
    'test-author': [{ actions: [writeTest('original'), sig(ok)] }],
    implementer: [{ actions: [flag(), sig(ok)] }],
    'release-manager': [{ actions: [sig(ok)] }],
    detektyw: [{ actions: [sig(adv)] }],
  }, PLAN.split('- [ ] A-02')[0]);
  const registry = () => JSON.parse(fs.readFileSync(`${root}/.harness/frozen.json`, 'utf8'));
  let r = run(root);
  assert.equal(r.code, 0, r.out);
  assert.ok(TEST_FILE in registry());

  fs.rmSync(`${root}/${TEST_FILE}`);
  r = run(root);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /restored at start: restored deleted app\/supabase\/tests\/frozen\/A-1\.test\.txt/);
  assert.equal(fs.readFileSync(`${root}/${TEST_FILE}`, 'utf8'), 'original');
  assert.ok(TEST_FILE in registry());

  fs.rmSync(`${root}/${TEST_FILE}`);
  r = run(root, ['refreeze']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Forgot 1 deleted file/);
  assert.ok(!(TEST_FILE in registry()));
  r = run(root);
  assert.equal(r.code, 0, r.out);
  assert.ok(!fs.existsSync(`${root}/${TEST_FILE}`));
});
