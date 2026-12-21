import { spawn } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';

const STEP_RE = /^- \[( |x)\] (\S+) — (.+?)(?: — `(.*)`)?\s*$/;

export function parsePlan(text) {
  const lines = text.split('\n');
  const steps = [];
  let cur = null;
  for (const line of lines) {
    const m = line.match(STEP_RE);
    if (m) {
      cur = { id: m[2], title: m[3], cmd: m[4] || '', done: m[1] === 'x', desc: [], tests: [] };
      steps.push(cur);
      continue;
    }
    if (cur && /^\s+\S/.test(line)) {
      const t = line.trim().replace(/^- /, '');
      const tm = t.match(/^tests:\s*(.+)$/);
      if (tm) cur.tests.push(...tm[1].split(',').map((s) => s.trim()).filter(Boolean));
      else cur.desc.push(t);
    } else if (cur && line.trim() === '') {
      continue;
    } else {
      cur = null;
    }
  }
  return steps;
}

export function epicOf(id) {
  return id.split('-')[0];
}

export function firstOpen(steps, epic) {
  return steps.find((s) => !s.done && (!epic || epicOf(s.id) === epic)) || null;
}

export function checkOff(text, id) {
  let changed = false;
  const out = text
    .split('\n')
    .map((l) => {
      const m = l.match(STEP_RE);
      if (m && m[2] === id && m[1] === ' ') {
        changed = true;
        return l.replace('- [ ]', '- [x]');
      }
      return l;
    })
    .join('\n');
  if (!changed) throw new Error(`step ${id} not found or already done`);
  return out;
}

export function globToRegExp(glob) {
  const esc = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*');
  return new RegExp(`^${esc}$`);
}

export function listFiles(root, dir) {
  const abs = `${root}/${dir}`;
  const out = [];
  if (!fs.existsSync(abs)) return out;
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) out.push(...listFiles(root, rel));
    else out.push(rel);
  }
  return out;
}

export function matchTests(root, globs) {
  const found = new Set();
  for (const g of globs) {
    const dir = g.split('/').slice(0, -1).join('/');
    const re = globToRegExp(g);
    for (const f of listFiles(root, dir)) if (re.test(f)) found.add(f);
  }
  return [...found].sort();
}

export function runCmd(cmd, cwd, timeoutMs = 600000, env = process.env) {
  return new Promise((resolve) => {
    const child = spawn('sh', ['-c', cmd], { cwd, env: { ...env, CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const add = (d) => {
      out += d.toString();
      if (out.length > 200000) out = out.slice(-100000);
    };
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    const timer = setTimeout(() => {
      out += '\n[scout] timeout, killing';
      child.kill('SIGKILL');
    }, timeoutMs);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, output: out });
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: 127, output: String(e) });
    });
  });
}

export function tail(s, n = 4000) {
  return s.length > n ? `…${s.slice(-n)}` : s;
}

export function failureSignature(code, output) {
  const norm = tail(output, 1500)
    .replace(/\d+(\.\d+)?\s?(ms|s)\b/g, '')
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z?/g, '')
    .replace(/[0-9]+/g, '#');
  return crypto.createHash('sha1').update(`${code}:${norm}`).digest('hex').slice(0, 12);
}

export function loadState(file) {
  if (!fs.existsSync(file)) return { episode: 0, steps: {}, cost: 0, wall: null };
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function saveState(file, state) {
  fs.writeFileSync(file, JSON.stringify(state, null, 2));
}

export function stepState(state, id) {
  state.steps[id] ||= { attempts: 0, repeats: 0, lastSig: null, leads: [], humanNote: null };
  return state.steps[id];
}

export function readSignal(file, { agent, episode, step }) {
  if (!fs.existsSync(file)) return { ok: false, reason: 'missing' };
  let j;
  try {
    j = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return { ok: false, reason: 'invalid json' };
  }
  if (j.agent !== agent) return { ok: false, reason: `agent mismatch (${j.agent})` };
  if (j.step !== step) return { ok: false, reason: `step mismatch (${j.step})` };
  if (j.episode !== episode) return { ok: false, reason: `episode mismatch (${j.episode})` };
  if (agent === 'detektyw' && !['advance', 'retry', 'walled'].includes(j.verdict)) return { ok: false, reason: `bad verdict (${j.verdict})` };
  if (agent !== 'detektyw' && !['ok', 'fail'].includes(j.status)) return { ok: false, reason: `bad status (${j.status})` };
  return { ok: true, signal: j };
}

// Pure decision: scout facts always veto an `advance`.
export function decide({ facts, verdict, step, limits }) {
  const green = facts.criterion.code === 0 && facts.regression.every((r) => r.code === 0) && facts.violations.length === 0;
  const sig = green ? 'green' : failureSignature(facts.criterion.code, facts.criterion.output + facts.regression.map((r) => r.output).join(''));
  let decision;
  let reason = '';
  if (!verdict) {
    decision = 'retry';
    reason = 'no detective verdict';
  } else if (verdict === 'advance' && !green) {
    decision = 'retry';
    reason = 'detective said advance but scout facts are not green';
  } else {
    decision = verdict;
  }
  if (decision === 'advance') return { decision, reason, sig };
  const attempts = step.attempts + 1;
  const repeats = !green && sig === step.lastSig ? step.repeats + 1 : 0;
  if (decision === 'retry' && attempts >= limits.maxAttemptsPerStep) {
    return { decision: 'walled', reason: `max attempts (${limits.maxAttemptsPerStep}) reached`, sig, attempts, repeats };
  }
  if (decision === 'retry' && repeats >= limits.maxRepeatsPerStep) {
    return { decision: 'walled', reason: `same failure ${repeats + 1} times in a row`, sig, attempts, repeats };
  }
  return { decision, reason, sig, attempts, repeats };
}
