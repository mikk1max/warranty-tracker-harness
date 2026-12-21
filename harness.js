#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Frozen, TEST_DIRS } from './frozen.js';
import {
  parsePlan, firstOpen, checkOff, matchTests, runCmd, tail, loadState, saveState,
  stepState, readSignal, decide, epicOf,
} from './scout.js';

const ROOT = process.env.HARNESS_ROOT || path.dirname(fileURLToPath(import.meta.url));
const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const P = {
  plan: `${ROOT}/plan.md`,
  state: `${ROOT}/.harness/scout-state.json`,
  cfg: `${ROOT}/.harness/config.snapshot.json`,
  chronicle: `${ROOT}/episodes/CHRONICLE.md`,
};
const EXIT = { ok: 0, usage: 1, walled: 2, fatal: 3, limit: 4 };

const log = (...a) => console.log(`[harness ${new Date().toISOString().slice(11, 19)}]`, ...a);
const read = (f) => fs.readFileSync(f, 'utf8');

const FATAL_RE = /rate.?limit|429|usage limit|credit balance|quota|overloaded|invalid api key|authentication|not logged in|please run \/login|does not support this model|claude update|api error: 40[0-4]|hit your .{0,20}limit/i;

function runSession({ role, prompt, epDir, cfg, limits }) {
  const rc = cfg.roles[role];
  const logFile = `${epDir}/${role}.jsonl`;
  const args = [
    '-p', prompt,
    '--agent', role,
    '--model', rc.model,
    '--effort', rc.effort,
    '--max-turns', String(rc.maxTurns),
    '--max-budget-usd', String(rc.maxBudgetUsd),
    '--output-format', 'stream-json', '--verbose',
    '--no-session-persistence',
    '--strict-mcp-config',
    '--setting-sources', 'project',
    '--disable-slash-commands',
    '--permission-mode', 'acceptEdits',
    '--allowedTools', rc.tools,
  ];
  return new Promise((resolve) => {
    const out = fs.createWriteStream(logFile);
    const child = spawn(CLAUDE_BIN, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let buf = '';
    let stderr = '';
    let result = null;
    child.stdout.on('data', (d) => {
      out.write(d);
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        try {
          const j = JSON.parse(line);
          if (j.type === 'result') result = j;
        } catch { /* not json */ }
      }
    });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    const timer = setTimeout(() => {
      log(`${role}: session timeout, killing`);
      child.kill('SIGKILL');
    }, limits.sessionTimeoutMin * 60000);
    child.on('error', (e) => { stderr += String(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      out.end();
      const text = result?.result ? String(result.result) : '';
      const fatal = (result?.is_error && (result.terminal_reason === 'api_error' || FATAL_RE.test(text))) || (!result && code !== 0 && FATAL_RE.test(stderr));
      resolve({
        exitCode: code,
        subtype: result?.subtype || (result ? 'unknown' : 'no_result'),
        isError: !!result?.is_error,
        cost: result?.total_cost_usd || 0,
        turns: result?.num_turns || 0,
        denials: (result?.permission_denials || []).map((d) => d.tool_name || String(d)),
        text, fatal, stderr: tail(stderr, 800),
      });
    });
  });
}

function rolePrompt(role, ctx) {
  const { episode, step, epDir, signalFile, extra } = ctx;
  const head = [
    `EPISODE: ${episode}`,
    `STEP: ${step.id}`,
    `TITLE: ${step.title}`,
    `CRITERION: ${step.cmd || '(none)'}`,
    `SIGNAL_FILE: ${signalFile}`,
    `Working directory is the harness root. Application code lives in app/. Write your signal file as your last action (use exactly the values above for episode and step).`,
    '',
    'DESCRIPTION:',
    ...(step.desc.length ? step.desc.map((d) => `- ${d}`) : ['(see plan.md)']),
  ];
  return [...head, '', ...(extra || [])].join('\n');
}

async function session(role, ctx, cfg, state, total) {
  const signalFile = `${ctx.epDir}/${role}-signal.json`;
  const prompt = rolePrompt(role, { ...ctx, signalFile });
  log(`${role}: start (${ctx.step.id}, episode ${ctx.episode})`);
  let r = await runSession({ role, prompt, epDir: ctx.epDir, cfg, limits: cfg.limits });
  state.cost += r.cost;
  total.cost += r.cost;
  log(`${role}: ${r.subtype}, turns=${r.turns}, cost=$${r.cost.toFixed(2)}${r.denials.length ? `, denied: ${[...new Set(r.denials)].join(',')}` : ''}`);
  if (r.fatal) return { fatal: true, r };
  let sig = readSignal(signalFile, { agent: role, episode: ctx.episode, step: ctx.step.id });
  if (!sig.ok) {
    log(`${role}: no valid signal (${sig.reason}), repeating the session once`);
    r = await runSession({ role, prompt, epDir: ctx.epDir, cfg, limits: cfg.limits });
    state.cost += r.cost;
    total.cost += r.cost;
    if (r.fatal) return { fatal: true, r };
    sig = readSignal(signalFile, { agent: role, episode: ctx.episode, step: ctx.step.id });
  }
  return { fatal: false, r, signal: sig.ok ? sig.signal : null, reason: sig.reason };
}

function chronicle(entry) {
  fs.mkdirSync(path.dirname(P.chronicle), { recursive: true });
  fs.appendFileSync(P.chronicle, `${entry}\n`);
}

async function commit(step, cfg) {
  if (!cfg.autoCommit) return;
  if (!fs.existsSync(`${ROOT}/app/.git`)) { log('app/ is not a git repo, skipping commit'); return; }
  const g = (c) => runCmd(`git -C app ${c}`, ROOT, 60000);
  await g('add -A');
  const diff = await g('diff --cached --quiet');
  if (diff.code === 0) return;
  const msg = `feat: ${step.id} ${step.title}`.replace(/[^A-Za-z0-9 ._:,()+\/-]/g, '');
  const c = await g(`commit -q -m "${msg}"`);
  if (c.code !== 0) log('commit failed:', tail(c.output, 300));
}

async function scoutFacts(step, cfg, extraViolations) {
  const crit = step.cmd
    ? await runCmd(step.cmd, ROOT, cfg.limits.criterionTimeoutMin * 60000)
    : { code: 0, output: '(no criterion)' };
  const regression = [];
  for (const r of cfg.regression) {
    if (r.if && !fs.existsSync(`${ROOT}/${r.if}`)) continue;
    const res = await runCmd(r.cmd, ROOT, cfg.limits.criterionTimeoutMin * 60000);
    regression.push({ name: r.name, cmd: r.cmd, ...res });
    if (res.code !== 0) break;
  }
  return { criterion: crit, regression, violations: extraViolations };
}

function factsText(f) {
  const lines = [
    'SCOUT FACTS (deterministic, run by the harness itself):',
    `- criterion exit code: ${f.criterion.code}`,
    `- regression: ${f.regression.length ? f.regression.map((r) => `${r.name}=${r.code === 0 ? 'green' : 'RED'}`).join(', ') : 'nothing to run yet'}`,
    `- violations restored by the harness: ${f.violations.length ? f.violations.join('; ') : 'none'}`,
  ];
  if (f.criterion.code !== 0) lines.push('', 'criterion output (tail):', tail(f.criterion.output, 3500));
  const bad = f.regression.find((r) => r.code !== 0);
  if (bad) lines.push('', `${bad.name} output (tail):`, tail(bad.output, 3500));
  return lines;
}

function status(steps, state) {
  const done = steps.filter((s) => s.done).length;
  console.log(`Plan: ${done}/${steps.length} steps done, episodes: ${state.episode}, cost so far: $${state.cost.toFixed(2)}`);
  const epics = [...new Set(steps.map((s) => epicOf(s.id)))];
  for (const e of epics) {
    const es = steps.filter((s) => epicOf(s.id) === e);
    console.log(`  ${e}: ${es.filter((s) => s.done).length}/${es.length}`);
  }
  const next = firstOpen(steps);
  if (next) {
    const st = state.steps[next.id];
    console.log(`Next: ${next.id} — ${next.title}${st ? ` (attempts ${st.attempts}, repeats ${st.repeats})` : ''}`);
  } else console.log('Everything is done.');
  if (state.wall) console.log(`WALLED at ${state.wall.step}: ${state.wall.reason}\n  Fix the cause, then: node harness.js run --note "..."`);
}

function parseArgs(argv) {
  const a = { cmd: argv[0] || 'help', epic: null, max: null, note: null };
  for (let i = 1; i < argv.length; i++) {
    if (argv[i] === '--epic') a.epic = argv[++i];
    else if (argv[i] === '--max-episodes') a.max = Number(argv[++i]);
    else if (argv[i] === '--note') a.note = argv[++i];
  }
  return a;
}

async function run(args) {
  const cfgSrc = JSON.parse(read(`${ROOT}/scout-config.json`));
  const frozen = new Frozen(ROOT);
  frozen.refreezeProtected();
  const unreg = frozen.registerNewTests();
  if (unreg.length) log(`registered ${unreg.length} existing test file(s) as frozen`);
  // restore only: a frozen test deleted or edited outside `refreeze` comes back
  const restored = frozen.verify({ allowNewTests: true });
  if (restored.length) log(`restored at start: ${restored.join('; ')}`);
  fs.mkdirSync(`${ROOT}/.harness`, { recursive: true });
  fs.writeFileSync(P.cfg, JSON.stringify(cfgSrc, null, 2));
  const cfg = cfgSrc;
  const state = loadState(P.state);
  const total = { cost: 0 };
  const maxEpisodes = args.max ?? cfg.limits.maxEpisodesPerRun;

  if (state.wall) {
    if (!args.note) {
      console.log(`Walled at ${state.wall.step}: ${state.wall.reason}\nPass --note "<your decision/fix>" to continue.`);
      return EXIT.walled;
    }
    const st = stepState(state, state.wall.step);
    st.attempts = 0; st.repeats = 0; st.lastSig = null; st.humanNote = args.note;
    state.wall = null;
    saveState(P.state, state);
    log('wall cleared with human note');
  } else if (args.note) {
    const next = firstOpen(parsePlan(read(P.plan)), args.epic);
    if (next) stepState(state, next.id).humanNote = args.note;
  }

  for (let n = 0; n < maxEpisodes; n++) {
    const planText = read(P.plan);
    const steps = parsePlan(planText);
    const step = firstOpen(steps, args.epic);
    if (!step) {
      log(args.epic ? `epic ${args.epic} is done` : 'plan is complete');
      saveState(P.state, state);
      return EXIT.ok;
    }
    if (total.cost >= cfg.limits.maxCostUsdPerRun) {
      log(`run cost cap reached ($${total.cost.toFixed(2)})`);
      saveState(P.state, state);
      return EXIT.limit;
    }

    state.episode += 1;
    const episode = state.episode;
    const epDir = `${ROOT}/episodes/episode-${episode}`;
    fs.mkdirSync(epDir, { recursive: true });
    const st = stepState(state, step.id);
    saveState(P.state, state);
    log(`=== episode ${episode}: ${step.id} — ${step.title} (attempt ${st.attempts + 1}) ===`);

    const violations = [];
    const guard = (allowNewTests = false) => {
      violations.push(...frozen.verify({ allowNewTests }));
      if (read(P.plan) !== planText) { fs.writeFileSync(P.plan, planText); violations.push('restored plan.md'); }
    };
    const notes = [];
    if (st.humanNote) notes.push(`HUMAN NOTE (binding): ${st.humanNote}`);
    if (st.leads.length) notes.push('LEADS FROM THE PREVIOUS ATTEMPT (address each):', ...st.leads.map((l) => `- ${l}`));
    let fatalOut = null;

    // 1. test-author (only if the step has tests and none exist yet)
    let testsGreenBefore = false;
    if (step.tests.length && matchTests(ROOT, step.tests).length === 0) {
      const ta = await session('test-author', { episode, step, epDir, extra: [`TESTS TO CREATE: ${step.tests.join(', ')}`, ...notes] }, cfg, state, total);
      if (ta.fatal) fatalOut = ta;
      else {
        guard(true);
        const created = matchTests(ROOT, step.tests);
        if (!ta.signal || ta.signal.status !== 'ok' || created.length === 0) {
          chronicle(`## Episode ${episode} — ${step.id}: test-author failed (${ta.reason || ta.signal?.summary || 'no tests created'})`);
          st.attempts += 1;
          saveState(P.state, state);
          if (st.attempts >= cfg.limits.maxAttemptsPerStep) {
            state.wall = { step: step.id, reason: 'test-author could not produce tests' };
            saveState(P.state, state);
            console.log(`WALLED: ${state.wall.reason}`);
            return EXIT.walled;
          }
          continue;
        }
        for (const f of frozen.expand(TEST_DIRS)) if (!frozen.reg[f]) frozen.register(f);
        frozen.save();
        const pre = step.cmd ? await runCmd(step.cmd, ROOT, cfg.limits.criterionTimeoutMin * 60000) : { code: 1 };
        testsGreenBefore = pre.code === 0;
        if (testsGreenBefore) log('WARNING: fresh tests are already green before implementation');
      }
    }
    if (fatalOut) { saveState(P.state, state); console.log(`FATAL API error: ${tail(fatalOut.r.text || fatalOut.r.stderr, 400)}`); return EXIT.fatal; }

    // 2. implementer
    const impl = await session('implementer', { episode, step, epDir, extra: notes }, cfg, state, total);
    if (impl.fatal) { saveState(P.state, state); console.log(`FATAL API error: ${tail(impl.r.text || impl.r.stderr, 400)}`); return EXIT.fatal; }
    guard();

    // 3. release-manager
    const rel = await session('release-manager', { episode, step, epDir }, cfg, state, total);
    if (rel.fatal) { saveState(P.state, state); console.log(`FATAL API error: ${tail(rel.r.text || rel.r.stderr, 400)}`); return EXIT.fatal; }
    guard();

    // 4. scout facts
    const facts = await scoutFacts(step, cfg, violations);
    log(`scout: criterion=${facts.criterion.code}, regression=${facts.regression.map((r) => `${r.name}:${r.code}`).join(',') || '-'}, violations=${violations.length}`);

    // 5. detective
    const detExtra = [
      ...factsText(facts),
      '',
      `implementer signal: ${impl.signal ? `${impl.signal.status} — ${impl.signal.summary}` : `none (${impl.reason})`}`,
      ...(impl.signal?.details?.length ? impl.signal.details.map((d) => `  - ${d}`) : []),
      `release-manager signal: ${rel.signal ? `${rel.signal.status} — ${rel.signal.summary}` : `none (${rel.reason})`}`,
      ...(rel.signal?.issues?.length ? rel.signal.issues.map((d) => `  - issue: ${d}`) : []),
      ...(testsGreenBefore ? ['NOTE: the freshly written tests were already green before any implementation; check they are not vacuous.'] : []),
      '',
      `attempt ${st.attempts + 1} of ${cfg.limits.maxAttemptsPerStep}.`,
    ];
    const det = await session('detektyw', { episode, step, epDir, extra: detExtra }, cfg, state, total);
    if (det.fatal) { saveState(P.state, state); console.log(`FATAL API error: ${tail(det.r.text || det.r.stderr, 400)}`); return EXIT.fatal; }
    guard();

    const verdict = det.signal?.verdict || null;
    const d = decide({ facts, verdict, step: st, limits: cfg.limits });
    log(`verdict: detective=${verdict || 'none'} -> ${d.decision}${d.reason ? ` (${d.reason})` : ''}`);

    const summary = det.signal?.summary || '';
    const leads = det.signal?.leads || [];
    chronicle(`## Episode ${episode} — ${step.id} ${step.title}\n- decision: **${d.decision}** (detective: ${verdict || 'none'}${d.reason ? `; ${d.reason}` : ''})\n- criterion: ${facts.criterion.code}, regression: ${facts.regression.map((r) => `${r.name}=${r.code === 0 ? 'ok' : 'RED'}`).join(', ') || '-'}\n- violations: ${violations.join('; ') || 'none'}\n- implementer: ${impl.signal?.summary || '(no signal)'}\n- detective: ${summary}\n${leads.map((l) => `  - lead: ${l}`).join('\n')}\n`);

    if (d.decision === 'advance') {
      fs.writeFileSync(P.plan, checkOff(read(P.plan), step.id));
      st.attempts = 0; st.repeats = 0; st.lastSig = null; st.leads = []; st.humanNote = null;
      saveState(P.state, state);
      await commit(step, cfg);
      log(`step ${step.id} accepted`);
    } else if (d.decision === 'retry') {
      st.attempts = d.attempts; st.repeats = d.repeats; st.lastSig = d.sig; st.humanNote = null;
      st.leads = leads.length ? leads : facts.criterion.code !== 0 ? ['criterion still failing; see output in the previous episode logs'] : [];
      saveState(P.state, state);
    } else {
      state.wall = { step: step.id, reason: d.reason || summary || 'detective: walled', leads };
      st.attempts = d.attempts ?? st.attempts;
      saveState(P.state, state);
      console.log(`\nWALLED at ${step.id}: ${state.wall.reason}\n${summary}\n${leads.map((l) => `- ${l}`).join('\n')}\nSee episodes/CHRONICLE.md. Continue with: node harness.js run --note "<what you decided/fixed>"`);
      return EXIT.walled;
    }
  }
  log(`episode limit for this run (${maxEpisodes}) reached`);
  saveState(P.state, state);
  return EXIT.limit;
}

const args = parseArgs(process.argv.slice(2));
if (args.cmd === 'run') {
  process.exit(await run(args));
} else if (args.cmd === 'status') {
  status(parsePlan(read(P.plan)), loadState(P.state));
} else if (args.cmd === 'refreeze') {
  const f = new Frozen(ROOT);
  const pruned = f.pruneMissing();
  f.refreezeProtected();
  for (const t of f.expand(TEST_DIRS)) f.register(t);
  f.save();
  if (pruned.length) console.log(`Forgot ${pruned.length} deleted file(s):\n${pruned.map((p) => `  ${p}`).join('\n')}`);
  console.log('Protected files and frozen tests refrozen from the current state on disk.');
} else {
  console.log('Usage: node harness.js run [--epic E0] [--max-episodes N] [--note "..."] | status | refreeze');
  process.exit(args.cmd === 'help' ? 0 : EXIT.usage);
}
