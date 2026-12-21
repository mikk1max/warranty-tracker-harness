import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { parsePlan, firstOpen, checkOff, decide, failureSignature, readSignal, matchTests, epicOf } from './scout.js';
import { Frozen } from './frozen.js';

const PLAN = `# Plan
- [x] E0-01 — First — \`echo ok\`
  - desc one
  - tests: app/supabase/tests/frozen/E0-01-*.test.ts
- [ ] E0-02 — Second thing — \`npm test -- E0-02\`
  - desc two
  - tests: a/x-*.ts, b/y-*.ts
- [ ] E1-01 — Third — \`true\`
`;

test('parsePlan reads steps, commands, tests, descriptions', () => {
  const s = parsePlan(PLAN);
  assert.equal(s.length, 3);
  assert.equal(s[0].done, true);
  assert.equal(s[1].cmd, 'npm test -- E0-02');
  assert.deepEqual(s[1].tests, ['a/x-*.ts', 'b/y-*.ts']);
  assert.deepEqual(s[1].desc, ['desc two']);
  assert.equal(epicOf('E1-01'), 'E1');
});

test('firstOpen respects epic', () => {
  const s = parsePlan(PLAN);
  assert.equal(firstOpen(s).id, 'E0-02');
  assert.equal(firstOpen(s, 'E1').id, 'E1-01');
  assert.equal(firstOpen(s, 'E9'), null);
});

test('checkOff marks only the target and throws on unknown', () => {
  const out = checkOff(PLAN, 'E0-02');
  assert.match(out, /- \[x\] E0-02/);
  assert.match(out, /- \[ \] E1-01/);
  assert.throws(() => checkOff(PLAN, 'E0-01'));
  assert.throws(() => checkOff(PLAN, 'nope'));
});

const green = { criterion: { code: 0, output: '' }, regression: [{ code: 0, output: '' }], violations: [] };
const red = { criterion: { code: 1, output: 'FAIL x' }, regression: [], violations: [] };
const limits = { maxAttemptsPerStep: 3, maxRepeatsPerStep: 2 };
const fresh = () => ({ attempts: 0, repeats: 0, lastSig: null });

test('decide: advance only with green facts', () => {
  assert.equal(decide({ facts: green, verdict: 'advance', step: fresh(), limits }).decision, 'advance');
  const d = decide({ facts: red, verdict: 'advance', step: fresh(), limits });
  assert.equal(d.decision, 'retry');
  assert.match(d.reason, /not green/);
});

test('decide: violations block advance', () => {
  const f = { ...green, violations: ['restored modified x'] };
  assert.equal(decide({ facts: f, verdict: 'advance', step: fresh(), limits }).decision, 'retry');
});

test('decide: missing verdict is a retry', () => {
  assert.equal(decide({ facts: green, verdict: null, step: fresh(), limits }).decision, 'retry');
});

test('decide: attempts limit walls', () => {
  const d = decide({ facts: red, verdict: 'retry', step: { attempts: 2, repeats: 0, lastSig: 'x' }, limits });
  assert.equal(d.decision, 'walled');
});

test('decide: repeated identical failure walls', () => {
  const sig = failureSignature(1, 'FAIL x');
  const d = decide({ facts: red, verdict: 'retry', step: { attempts: 1, repeats: 1, lastSig: sig }, limits });
  assert.equal(d.decision, 'walled');
  assert.match(d.reason, /same failure/);
});

test('decide: detective walled passes through', () => {
  assert.equal(decide({ facts: red, verdict: 'walled', step: fresh(), limits }).decision, 'walled');
});

test('failureSignature ignores numbers and timings', () => {
  assert.equal(failureSignature(1, 'took 12ms line 4'), failureSignature(1, 'took 99ms line 77'));
  assert.notEqual(failureSignature(1, 'a'), failureSignature(1, 'b'));
});

test('readSignal validates agent, step, episode and verdict', () => {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/sig-`);
  const f = `${dir}/s.json`;
  assert.equal(readSignal(f, { agent: 'detektyw', episode: 1, step: 'A' }).reason, 'missing');
  fs.writeFileSync(f, JSON.stringify({ agent: 'detektyw', episode: 1, step: 'A', verdict: 'advance' }));
  assert.ok(readSignal(f, { agent: 'detektyw', episode: 1, step: 'A' }).ok);
  assert.equal(readSignal(f, { agent: 'detektyw', episode: 2, step: 'A' }).ok, false);
  assert.equal(readSignal(f, { agent: 'implementer', episode: 1, step: 'A' }).ok, false);
  fs.writeFileSync(f, JSON.stringify({ agent: 'detektyw', episode: 1, step: 'A', verdict: 'maybe' }));
  assert.equal(readSignal(f, { agent: 'detektyw', episode: 1, step: 'A' }).ok, false);
  fs.writeFileSync(f, '{bad');
  assert.equal(readSignal(f, { agent: 'detektyw', episode: 1, step: 'A' }).reason, 'invalid json');
});

test('matchTests globs files', () => {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/glob-`);
  fs.mkdirSync(`${dir}/t`);
  fs.writeFileSync(`${dir}/t/E0-01-a.test.ts`, '');
  fs.writeFileSync(`${dir}/t/E0-02-a.test.ts`, '');
  assert.deepEqual(matchTests(dir, ['t/E0-01-*.test.ts']), ['t/E0-01-a.test.ts']);
  assert.deepEqual(matchTests(dir, ['t/E9-*.test.ts']), []);
});

test('Frozen restores modified/deleted tests, removes unregistered and protected additions', () => {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/frz-`);
  const w = (p, c) => { fs.mkdirSync(`${dir}/${p.split('/').slice(0, -1).join('/')}`, { recursive: true }); fs.writeFileSync(`${dir}/${p}`, c); };
  w('goal.md', 'goal');
  w('specs/a.md', 'spec');
  w('app/supabase/tests/frozen/T-1.test.ts', 'original');
  const f = new Frozen(dir);
  f.refreezeProtected();
  f.registerNewTests();
  assert.deepEqual(f.verify(), []);

  w('app/supabase/tests/frozen/T-1.test.ts', 'cheat');
  w('goal.md', 'changed');
  fs.rmSync(`${dir}/specs/a.md`);
  w('app/supabase/tests/frozen/T-2.test.ts', 'new');
  w('specs/extra.md', 'extra');
  const v = f.verify();
  assert.equal(v.length, 5);
  assert.equal(fs.readFileSync(`${dir}/app/supabase/tests/frozen/T-1.test.ts`, 'utf8'), 'original');
  assert.equal(fs.readFileSync(`${dir}/goal.md`, 'utf8'), 'goal');
  assert.ok(fs.existsSync(`${dir}/specs/a.md`));
  assert.ok(!fs.existsSync(`${dir}/app/supabase/tests/frozen/T-2.test.ts`));
  assert.ok(!fs.existsSync(`${dir}/specs/extra.md`));
  assert.deepEqual(f.verify(), []);

  w('app/supabase/tests/frozen/T-3.test.ts', 'new');
  assert.deepEqual(f.verify({ allowNewTests: true }), []);
});

test('Frozen.pruneMissing forgets deleted files; verify alone restores them', () => {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/prn-`);
  const w = (p, c) => { fs.mkdirSync(`${dir}/${p.split('/').slice(0, -1).join('/')}`, { recursive: true }); fs.writeFileSync(`${dir}/${p}`, c); };
  w('goal.md', 'goal');
  w('app/supabase/tests/frozen/T-1.test.ts', 'one');
  w('app/mobile/tests/frozen/M-1.test.tsx', 'm');
  const f = new Frozen(dir);
  f.refreezeProtected();
  f.registerNewTests();

  fs.rmSync(`${dir}/app/supabase/tests/frozen/T-1.test.ts`);
  f.refreezeProtected();
  assert.deepEqual(f.verify({ allowNewTests: true }), ['restored deleted app/supabase/tests/frozen/T-1.test.ts']);
  assert.equal(fs.readFileSync(`${dir}/app/supabase/tests/frozen/T-1.test.ts`, 'utf8'), 'one');

  fs.rmSync(`${dir}/app/supabase/tests/frozen/T-1.test.ts`);
  assert.deepEqual(f.pruneMissing(), ['app/supabase/tests/frozen/T-1.test.ts']);
  assert.ok(!fs.existsSync(`${dir}/.harness/frozen-copies/app/supabase/tests/frozen/T-1.test.ts`));
  const reloaded = new Frozen(dir);
  assert.ok(!('app/supabase/tests/frozen/T-1.test.ts' in reloaded.reg));
  assert.ok('app/mobile/tests/frozen/M-1.test.tsx' in reloaded.reg);
  assert.deepEqual(reloaded.verify(), []);
  assert.ok(!fs.existsSync(`${dir}/app/supabase/tests/frozen/T-1.test.ts`));
});
