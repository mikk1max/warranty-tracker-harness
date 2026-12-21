#!/usr/bin/env python3
"""Builds the status page (single HTML file) from plan.md, .harness/scout-state.json,
episodes/CHRONICLE.md and tools/milestones.json. Usage: python3 tools/build-status-page.py OUT.html"""
import html, json, re, sys, os, datetime
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
E = html.escape
def rd(p, d=''):
    try: return open(os.path.join(ROOT, p), encoding='utf8').read()
    except FileNotFoundError: return d

EPICS = {'E0':'Foundation','E1':'Products','E2':'Warranties','E3':'Notifications','E4':'Repairs','E5':'OCR','E6':'Export','EZ':'Final'}
STEP = re.compile(r'^- \[( |x)\] (\S+) — (.+?)(?: — `(.*)`)?\s*$')
steps, cur = [], None
for line in rd('plan.md').split('\n'):
    m = STEP.match(line)
    if m: cur = dict(id=m[2], title=m[3], done=m[1]=='x', desc=[]); steps.append(cur); continue
    if cur and re.match(r'^\s+\S', line):
        t = line.strip().lstrip('- ').strip()
        if not t.startswith('tests:'): cur['desc'].append(t)
state = json.loads(rd('.harness/scout-state.json', '{"episode":0,"steps":{},"cost":0,"wall":null}'))
wall = state.get('wall')
nxt = next((s for s in steps if not s['done']), None)
def status(s):
    if s['done']: return 'done'
    if wall and wall['step']==s['id']: return 'blocked'
    if s is nxt and state['episode']>0: return 'in progress'
    return 'next'
PILL = {'done':'done','blocked':'warn','in progress':'now','next':'next'}
done = sum(s['done'] for s in steps)
now = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d %H:%M UTC')

# chronicle -> episodes
chron = rd('episodes/CHRONICLE.md')
def parse(chron):
    out = []
    for blk in re.split(r'(?m)^## ', chron):
        if not blk.strip(): continue
        head, *rest = blk.split('\n')
        out.append((head.strip(), [r.strip() for r in rest if r.strip()]))
    return out
eps = parse(chron)
runs = []  # archived runs: (name, episodes)
adir = os.path.join(ROOT, 'archive')
if os.path.isdir(adir):
    for d in sorted(os.listdir(adir)):
        c = rd(f'archive/{d}/episodes/CHRONICLE.md')
        if c: runs.append((d, parse(c)))
ms = json.loads(rd('tools/milestones.json', '[]'))

def epic_rows():
    out = []
    for k, name in EPICS.items():
        es = [s for s in steps if s['id'].split('-')[0]==k]
        if not es: continue
        d = sum(s['done'] for s in es); pct = int(100*d/len(es))
        out.append(f'<tr><td>{k}</td><td>{E(name)}</td><td>{d}/{len(es)}</td><td><div class="bar"><i style="width:{pct}%"></i></div></td></tr>')
    return '\n'.join(out)

def step_rows():
    out = []
    for s in steps:
        st = status(s); desc = ' '.join(s['desc'])
        out.append(f'<tr><td><code>{E(s["id"])}</code></td><td><b>{E(s["title"])}</b><div class="meta">{E(desc)}</div></td><td><span class="pill {PILL[st]}">{st}</span></td></tr>')
    return '\n'.join(out)

def history():
    out = []
    for e in eps[::-1]:
        body = ''.join(f'<li>{E(r.lstrip("- ").strip())}</li>' for r in e[1])
        out.append(f'<details><summary>{E(e[0])}</summary><ul>{body}</ul></details>')
    for name, es in runs[::-1]:
        out.append(f'<h3>Archived run {E(name)} (old Fastify architecture, replaced by Supabase)</h3>')
        for e in es[::-1]:
            body = ''.join(f'<li>{E(r.lstrip("- ").strip())}</li>' for r in e[1])
            out.append(f'<details><summary>{E(e[0])}</summary><ul>{body}</ul></details>')
    if not eps: out.insert(0, '<p class="meta">No episodes in the current run yet. Each harness episode (one attempt at one step) will appear here, newest first. The archived earlier run is below.</p>')
    if not out: out.append('<p class="meta">No implementation episodes yet. Each harness episode (one attempt at one step) will appear here, newest first, with the verdict, test results and detective notes.</p>')
    return '\n'.join(out)

def milestones():
    return '\n'.join(f'<tr><td class="nw">{E(m["date"])}</td><td>{E(m["phase"])}</td><td><b>{E(m["title"])}</b><div class="meta">{E(m["detail"])}</div></td></tr>' for m in ms[::-1])

if wall: banner = 'BLOCKED at ' + wall['step']; lead = E(wall['reason'])
elif state['episode']==0: banner = 'REPLANNED FOR SUPABASE · RUN 2 NOT STARTED'; lead = 'Replanned for Supabase (41 steps, 3 already done). Waiting for the first run of epic E0.'
elif nxt: banner = f'IMPLEMENTATION · {nxt["id"].split("-")[0]}'; lead = f'Current step: {E(nxt["id"])} — {E(nxt["title"])}'
else: banner = 'ALL STEPS DONE'; lead = 'Plan complete.'
if state['episode']==0:
    nexts = ['<li><span class="who">Owner</span> — <code>node harness.js run --epic E0</code> <span class="meta">— new foundation: app/supabase, test database with RLS, fakes. First step checks RLS on PGlite</span></li>']
elif wall:
    nexts = [f'<li><span class="who">Owner</span> — decide and run <code>node harness.js run --note "..."</code> <span class="meta">— {E(wall["reason"])}</span></li>']
else:
    nexts = [f'<li><span class="who">Harness</span> — continue with {E(nxt["id"])} <span class="meta">— {E(nxt["title"])}</span></li>'] if nxt else []

# earlier (archived) runs count toward the totals
old_cost = old_eps = 0
if os.path.isdir(adir):
    for d in sorted(os.listdir(adir)):
        try: st = json.loads(rd(f'archive/{d}/scout-state.json'))
        except Exception: continue
        old_cost += st.get('cost', 0); old_eps += st.get('episode', 0)
tot_cost = state['cost'] + old_cost; tot_eps = state['episode'] + old_eps
cost_note = f' (this run ${state["cost"]:.2f} + earlier Fastify run ${old_cost:.2f})' if old_cost else ''
ep_note = f' ({state["episode"]} this run + {old_eps} earlier)' if old_eps else ''
page_state = json.dumps({'as_of': now, 'done': done, 'total': len(steps), 'episodes': tot_eps, 'cost_usd': round(tot_cost,2), 'steps': {s['id']: status(s) for s in steps}}).replace('<', '\\u003c')
TPL = rd('tools/status-template.html')
for k, v in {'{{NOW}}':now,'{{BANNER}}':E(banner),'{{LEAD}}':lead,'{{DONE}}':str(done),'{{TOTAL}}':str(len(steps)),
             '{{EPISODES}}':str(tot_eps),'{{COST}}':f'{tot_cost:.2f}','{{COST_NOTE}}':cost_note,'{{EP_NOTE}}':ep_note,'{{NEXT_COUNT}}':f'{len(nexts)} items' if nexts else 'none pending',
             '{{NEXTS}}':'\n'.join(nexts),'{{EPICS}}':epic_rows(),'{{STEPS}}':step_rows(),'{{HISTORY}}':history(),'{{MILESTONES}}':milestones(),'{{STATE}}':page_state}.items():
    TPL = TPL.replace(k, v)
open(sys.argv[1], 'w', encoding='utf8').write(TPL)
print('written', sys.argv[1], f'{done}/{len(steps)}')
