#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (n) => argv[argv.indexOf(n) + 1];
const role = arg('--agent');
const prompt = arg('-p') || '';
const pick = (k) => (prompt.match(new RegExp(`^${k}: (.*)$`, 'm')) || [])[1];
const episode = Number(pick('EPISODE'));
const step = pick('STEP');
const signalFile = pick('SIGNAL_FILE');

const scenario = JSON.parse(fs.readFileSync(process.env.FAKE_SCENARIO, 'utf8'));
const stateFile = `${process.env.FAKE_SCENARIO}.counter`;
const counter = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};
const list = scenario[role] || [{}];
const i = counter[role] || 0;
counter[role] = i + 1;
fs.writeFileSync(stateFile, JSON.stringify(counter));
const entry = list[Math.min(i, list.length - 1)];

fs.appendFileSync(`${process.env.FAKE_SCENARIO}.calls`, `${role} ep=${episode} step=${step} allowed=${arg('--allowedTools') ? 'y' : 'n'}\n`);

for (const a of entry.actions || []) {
  if (a.write) {
    fs.mkdirSync(path.dirname(a.write.path), { recursive: true });
    fs.writeFileSync(a.write.path, a.write.content);
  }
  if (a.delete) fs.rmSync(a.delete, { force: true });
  if (a.signal) fs.writeFileSync(signalFile, JSON.stringify({ agent: role, episode, step, summary: 'fake', ...a.signal }));
}

const res = entry.result || {};
console.log(JSON.stringify({ type: 'system', subtype: 'init' }));
console.log(JSON.stringify({
  type: 'result', subtype: res.subtype || 'success', is_error: !!res.is_error,
  result: res.result || 'done', total_cost_usd: 0.01, num_turns: 3, permission_denials: [],
}));
process.exit(res.is_error ? 1 : 0);
