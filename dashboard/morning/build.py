"""Read-only report export. Only writes to this presentation directory."""
import base64, json, os, re, subprocess, sys
from pathlib import Path
from datetime import datetime
here=Path(__file__).resolve().parent
demo=sys.argv[1:]==['--demo']
save=sys.argv[1:]==['--save-edits']
root=here.parents[1] if demo or save else Path(os.getenv('GUILD_ROOT',here.parents[1]))
runs=root/'runs'
def read(p):
    try: return json.loads(p.read_text())
    except (OSError,ValueError): return {}
def pick(d,keys):
    return {k:d[k] for k in keys.split() if isinstance(d,dict) and k in d}
def events(p,fix='',warnings=None):
    out=[]
    if p.exists():
        for line in p.read_text(errors='replace').splitlines():
            try:
                e=json.loads(line)
                t=datetime.fromisoformat(e['at']).timestamp()
                out.append([int(t*1000),e['event'],e.get('message','')[:300],fix,e.get('role','')])
            except (ValueError,KeyError,TypeError):
                if warnings is not None: warnings.append('Unreadable event in '+str(p.relative_to(runs)))
    return out
saved={}
if demo:saved=read(here/'edits.json')
def patch(repo,sha):
    example=here/'validator-example.diff'
    if repo=='validator.js' and sha=='7a1d757a9eabc24d2b1bb8ecbffda5118b5ab6d9' and example.exists():
        return example.read_text()
    if demo:return saved.get(sha,'')
    if not re.fullmatch(r'[\w.-]+',repo) or repo in ('.','..') or not re.fullmatch('[a-f0-9]{40}',sha):return ''
    try:
        return subprocess.check_output(['git','--no-optional-locks','-C',str(Path.home()/'ns-work'/repo),'show','--no-textconv','--no-ext-diff','--format=','-U2',sha,'--'],stderr=subprocess.DEVNULL,timeout=3,env={**os.environ,'GIT_NO_LAZY_FETCH':'1'}).decode(errors='replace')[:5000]
    except (OSError,subprocess.SubprocessError):return ''
def teamwork(p,ev):
    e=[x for x in ev if x[1]=='report.teamwork']
    if not e:return None
    m=re.search(r'(PASS|FAIL): ([\w/]+), score ([\d.]+)',e[-1][2])
    report=p/'report.md'
    k=re.search(r'Teamwork check per fix: ready on (\d+) of (\d+)',report.read_text(errors='replace') if report.exists() else '')
    trace=[x for x in read(p/'trace.json') or [] if isinstance(x,dict)]
    tasks=[(x.get('data') or {}).get('task') or {} for x in trace if x.get('kind')=='agent.task.delegated']
    who=lambda q,s:(q.get(s) or {}).get('id')
    return dict(said=e[-1][2],status=m and m[2],score=m and float(m[3]),ready=k and int(k[1]),total=k and int(k[2]),
        handed=sum(who(q,'from')=='scout' and who(q,'to')=='surgeon' for q in tasks),
        failed=sum(x.get('kind')=='subagent.failed' for x in trace))
def load(p):
    s=read(p/'shift.json')
    d=read(p/'done.json')
    if not s.get('startedAt'):raise ValueError('Missing shift header '+p.name)
    w=[]
    ev=events(p/'log.jsonl','',w)
    ledger={x['runId']:x for x in s.get('fixes',[])}
    rows=[]
    for k in sorted(set(ledger)|{f.name for f in p.glob('fix-*') if f.is_dir()},key=lambda n:int(n.split('-')[-1])):
        if not re.fullmatch('fix-[0-9]+',k):raise ValueError(k)
        f=p/k
        a=ledger.get(k,{})
        state=read(f/'state.json')
        steps=state.get('steps',{})
        scout=steps.get('scout_pick') or {}
        surgeon=steps.get('surgeon_fix') or {}
        proof=steps.get('prover_prove') or {}
        land=steps.get('prover_land') or {}
        done=read(f/'done.json')
        ls=events(f/'log.jsonl',k,w)
        ev.extend(ls)
        repo=a.get('target') or scout.get('target') or 'unknown'
        if land.get('stagingCommit') and not land.get('landed'):
            land=dict(land)
            land['observedStagingTip']=land.pop('stagingCommit')
        sha=surgeon.get('commit') or land.get('stagingCommit') or ''
        evidence=proof.get('evidence') or {}
        sonar=evidence.get('sonar') or {}
        if isinstance(sonar.get('stagingIssues'),list):sonar['stagingIssueCount']=len(sonar.pop('stagingIssues'))
        status=a.get('outcome','unfinished')
        if not a or not state: w.append(k+' · incomplete record')
        elif done.get('outcome') and done['outcome']!=status:w.append(k+' · ledger '+status+' / worker '+str(done['outcome']))
        if status=='proven' and not (proof.get('proven') and land.get('landed') and land.get('stagingCommit')):w.append(k+' · check proof and staging')
        rows.append(dict(id=k,repo=repo,status=status,reason=(a.get('reason') or proof.get('reason') or 'No decision recorded')[:380],
            issue=scout.get('issue') or {},stage=a.get('failedAt'),sha=sha,diff=patch(repo,sha),
            end=done.get('finishedAt') or state.get('updatedAt'),scout=pick(scout,'sourceRevision candidates totalChecked recalledMemories memoryPicks forecast'),
            surgeon=pick(surgeon,'tirion branch commit baseCommit changedRange linesChanged taskId reused'),
            proof=pick(proof.get('evidence'),'tests mutation sonar commitIdentity'),land=pick(land,'landed stagingCommit observedStagingTip stagingConfirm skipped outcome'),
            decision=pick(done,'finishedAt workflowStatus outcome')))
    ev.sort()
    check=[e for e in ev if e[1]=='report.fact_check']
    if check and 'FAIL' in check[-1][2]:w.insert(0,check[-1][2])
    counts=d.get('counts',{})
    for key in ['proven','refused','crew_error']:
        if counts.get('crewErrorFixes' if key=='crew_error' else key,0)!=sum(r['status']==key for r in rows):w.append('Check ledger totals · '+key)
    if counts.get('tried')!=len(rows):w.append('Attempt count differs from ledger')
    if not d.get('finishedAt'):w.append('No final receipt. Partial snapshot only.')
    return dict(id=p.name,start=s['startedAt'],finish=d.get('finishedAt'),stop=d.get('stopReason'),counts=counts,policy=s.get('policy',{}).get('version'),calls=s.get('tirionCalls'),team=teamwork(p,ev),warnings=w,events=ev,rows=rows)
folders=sorted(p for p in runs.glob('*-shift') if re.fullmatch(r'\d{4}-\d\d-\d\dT\d{4}-shift',p.name) and (p/'shift.json').exists())
old=runs/'2026-12-19T1623-shift'
selected=next((p for p in reversed(folders) if p.name>='2026-12-22T2000-shift' and read(p/'shift.json').get('options',{}).get('hours',0)>=6),old)
if demo or save:
    # The public page shows the two full nights and needs nothing outside this repository.
    selected=runs/'2026-12-22T2200-shift'
    if not {old,selected}<=set(folders):raise ValueError('Missing a public shift')
    folders=[old,selected]
elif len(sys.argv)>1:selected=next(p for p in folders if p.name==sys.argv[1])
if selected not in folders: selected=folders[-1]
data=dict(selected=selected.name,shifts=[load(p) for p in folders if p>=old or p==selected],forecast={} if demo else read(runs/'forecast.json').get('targets',{}),drills=[])
for p in sorted((runs/'replay-evidence').glob('*')):
    r=read(p/'receipt.json')
    if r.get('interrupted'):data['drills'].append(dict(**pick(r,'mode killObserved recoveryDrillOk pushes receipts surgeonExecutions remoteSha stagingCommit'),events=events(p/'log.jsonl')))
cpal=read(runs/'2026-12-21T-offline-cpal/opentype-cpal-two-revisions.json')
data['cpal']=pick(cpal,'kind generatedAt rawPointers historicalLimitations')
if save:
    edits={r['sha']:r['diff'] for s in data['shifts'] for r in s['rows'] if r['diff']}
    (here/'edits.json').write_text(json.dumps(edits,indent=0,sort_keys=True)+'\n')
    print('Saved',len(edits),'edits')
    sys.exit()
def clean(s):
    return re.sub(r'(?i)(?:bearer\s+|gh[pousr]_|github_pat_|sk-|squ_|(?:token|password|api_key)=)[a-z0-9._/-]{8,}','[redacted]',s).replace('/home/krish/','~/')
html=(here/'index.html').read_text()
for key,font in [('PIX','jersey-10'),('BODY','nunito')]:
    html=html.replace('@'+key,base64.b64encode(sorted((root/'dashboard/fonts'/font).glob('*.woff2'))[0].read_bytes()).decode())
for key,file in [('STYLE','style.css'),('ART','art.js'),('LAND','landscape.js'),('NIGHT','night.js'),('DAWN','dawn.js'),('GALAXY','galaxy.js'),('WATCH','watch.js'),('EXTRAS','extras.js'),('PRINT','print.js'),('APP','app.js')]:
    html=html.replace('@'+key,(here/file).read_text())
html=html.replace('@DATA',clean(json.dumps(data,separators=(',',':'))).replace('<',r'\u003c'))
tmp=here/('Morning-'+str(os.getpid())+'.tmp')
for name in ('resetExtras','load','openWatch','photo','paper','game','chatAt','planetArt','constellation','soundSwitch','scrub','draw','landscape','edition'):
    if 'function '+name+'(' not in html: raise ValueError('Missing report component '+name)
tmp.write_text(html)
tmp.replace(root/'docs/morning.html' if demo else here/'Morning.html')
for s in data['shifts']:print(s['id'],len(s['rows']),len(s['warnings']),sum(bool(r['diff']) for r in s['rows']))
print('Selected',selected.name)
