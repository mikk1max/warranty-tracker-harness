import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { listFiles } from './scout.js';

export const PROTECTED = [
  'goal.md', 'decisions.md', 'CLAUDE.md', 'specs', '.claude',
  'harness.js', 'scout.js', 'frozen.js', 'scout-config.json',
];
export const TEST_DIRS = ['app/supabase/tests/frozen', 'app/mobile/tests/frozen'];

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

export class Frozen {
  constructor(root) {
    this.root = root;
    this.regFile = `${root}/.harness/frozen.json`;
    this.copies = `${root}/.harness/frozen-copies`;
    this.reg = fs.existsSync(this.regFile) ? JSON.parse(fs.readFileSync(this.regFile, 'utf8')) : {};
  }

  save() {
    fs.mkdirSync(path.dirname(this.regFile), { recursive: true });
    fs.writeFileSync(this.regFile, JSON.stringify(this.reg, null, 2));
  }

  expand(entries) {
    const out = [];
    for (const e of entries) {
      const abs = `${this.root}/${e}`;
      if (!fs.existsSync(abs)) continue;
      if (fs.statSync(abs).isDirectory()) out.push(...listFiles(this.root, e));
      else out.push(e);
    }
    return out;
  }

  register(rel) {
    const buf = fs.readFileSync(`${this.root}/${rel}`);
    this.reg[rel] = sha(buf);
    const dest = `${this.copies}/${rel}`;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
  }

  // human edits between runs are accepted: refreeze the protected set
  refreezeProtected() {
    for (const f of this.expand(PROTECTED)) this.register(f);
    for (const k of Object.keys(this.reg)) {
      if (!k.startsWith('app/') && !fs.existsSync(`${this.root}/${k}`)) delete this.reg[k];
    }
    this.save();
  }

  // Manual `refreeze` only: forget registered files that no longer exist (e.g. tests
  // deleted by the human). `run` never calls this, so a test deleted by an agent is restored.
  pruneMissing() {
    const pruned = [];
    const inside = (base, rel) => {
      const full = path.resolve(base, rel);
      return !path.isAbsolute(rel) && full.startsWith(path.resolve(base) + path.sep);
    };
    for (const rel of Object.keys(this.reg)) {
      if (!inside(this.root, rel) || !inside(this.copies, rel)) {
        delete this.reg[rel];
        pruned.push(rel);
        continue;
      }
      if (fs.existsSync(path.resolve(this.root, rel))) continue;
      delete this.reg[rel];
      fs.rmSync(path.resolve(this.copies, rel), { force: true });
      pruned.push(rel);
    }
    if (pruned.length) this.save();
    return pruned;
  }

  // register test files that exist but are unknown; returns the list
  registerNewTests() {
    const added = [];
    for (const f of this.expand(TEST_DIRS)) {
      if (!this.reg[f]) {
        this.register(f);
        added.push(f);
      }
    }
    if (added.length) this.save();
    return added;
  }

  restore(rel) {
    const src = `${this.copies}/${rel}`;
    const dest = `${this.root}/${rel}`;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }

  // `allowNewTests`: the test-author phase may add files
  verify({ allowNewTests = false } = {}) {
    const violations = [];
    for (const [rel, hash] of Object.entries(this.reg)) {
      const abs = `${this.root}/${rel}`;
      if (!fs.existsSync(abs)) {
        this.restore(rel);
        violations.push(`restored deleted ${rel}`);
      } else if (sha(fs.readFileSync(abs)) !== hash) {
        this.restore(rel);
        violations.push(`restored modified ${rel}`);
      }
    }
    for (const f of this.expand(PROTECTED)) {
      if (!this.reg[f]) {
        fs.rmSync(`${this.root}/${f}`);
        violations.push(`removed new file in protected area ${f}`);
      }
    }
    if (!allowNewTests) {
      for (const f of this.expand(TEST_DIRS)) {
        if (!this.reg[f]) {
          fs.rmSync(`${this.root}/${f}`);
          violations.push(`removed unregistered frozen test ${f}`);
        }
      }
    }
    return violations;
  }
}
