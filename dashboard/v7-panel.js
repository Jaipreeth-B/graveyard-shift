function verification(){
  const d=verificationData
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
  const checks={
    count:v=>v.attempts===v.staged+v.held+v.failures,
    crash:v=>v.failures>=0&&v.crashReplay.supported.length===2,
    commit:v=>v.live.every(x=>/^[0-9a-f]{40}$/.test(x.commit)&&x.commit!==x.base),
    scan:v=>v.live.every(x=>x.gate==='OK'&&Array.isArray(x.scans)&&x.scans.length>0),
    target:v=>v.live.every(x=>typeof x.name==='string'&&typeof x.file==='string'&&x.file.length>0),
    duplicate:v=>{const ids=v.live.flatMap(x=>x.scans);return ids.length===new Set(ids).size},
  }
  const tamper=(name)=>{const v=JSON.parse(JSON.stringify(d));if(name==='count')v.staged++;if(name==='crash')v.failures=-1;if(name==='commit')v.live[0].commit='tampered';if(name==='scan')v.live[0].gate='UNKNOWN';if(name==='target')v.live[0].file='';if(name==='duplicate')v.live[0].scans.push(v.live[0].scans[0]);const detected=!checks[name](v);return '<p><b>'+esc(name)+'</b> · '+(detected?'detected':'not detected')+'</p>'}
  const cards=d.live.map(x=>'<div class="box"><h3>'+esc(x.name)+' · '+esc(x.file)+'</h3><p>'+x.tests+' tests · '+x.direct.killed+'/'+x.direct.total+' direct faults caught · gate '+esc(x.gate)+'</p><small>commit '+esc(x.commit)+' · scans '+x.scans.length+' · '+esc(x.started)+' → '+esc(x.finished)+'</small></div>').join('')
  const cpal=d.cpal?'<div class="box"><h3>CPAL qualification · '+d.cpal.candidates.length+' candidates</h3>'+d.cpal.candidates.map(x=>'<p><code>'+esc(x.sha)+'</code> · '+x.passing+' tests (delta '+esc(x.testDelta.passing)+') · '+(x.mutation?x.mutation.killed+'/'+x.mutation.total+' killed, '+x.mutation.survived+' survived':'mutation not measured')+'</p>').join('')+'<small>Baseline runs: '+d.cpal.baselines.map(x=>x.passing).join(', ')+' · Historical recurring records: '+(d.cpal.accounting?.historicalHeldRecords??'not recorded')+' · Unknowns: '+(d.cpal.unknowns?.length??0)+'</small></div>':'<div class="box"><h3>CPAL qualification</h3><p>Pending the separately running qualifier; no result is claimed here.</p></div>'
  openBox('Verification lab','<p>Saved evidence only. Every tamper button mutates a different field and runs an independent consistency check.</p><div class="tabs">'+Object.keys(checks).map(k=>'<button class="filter" onclick="this.insertAdjacentHTML(\'afterend\',tamper(\''+k+'\'))">Tamper '+k+'</button>').join('')+'</div><div id="tamperResults" class="stage"></div><h3>Recurring CPAL evidence</h3>'+cpal+'<h3>Behavioral runs</h3>'+cards+'<h3>Review windows</h3><div class="tabs">'+['1m','5m','15m'].map(k=>'<button class="filter" onclick="reviewWindow(\''+k+'\')">'+k+'</button>').join('')+'</div><div id="reviewResult" class="stage">Select a budget to see the saved review queue.</div><h3>Crash replay</h3><p>'+esc(d.crashReplay.evidence)+'</p><code>'+d.crashReplay.commands.map(esc).join('<br>')+'</code><div class="tabs"><button class="btn" onclick="downloadReceipt()">Download verified receipt</button><button class="btn" onclick="replayBoundary(\'after-push\')">Show after-push evidence</button><button class="btn" onclick="replayBoundary(\'after-receipt\')">Show after-receipt evidence</button></div>')
}
function reviewWindow(key){const w=verificationData.review[key];$('#reviewResult').innerHTML='<b class="big">'+w.budgetSeconds/60+' minute budget</b>'+w.selected+' of '+w.groups+' recurring groups selected · '+w.remainingSeconds+' seconds remaining. Selection is calculated from saved refusal records; historical decisions remain unchanged.'}
function replayBoundary(mode){openBox(mode+' recovery boundary','<p>Supported measured boundary: '+mode+'. The dashboard does not claim a run unless the saved evidence contains the corresponding marker.</p><code>'+verificationData.crashReplay.commands[mode==='after-push'?0:1]+'</code>')}
function dashboardReceiptValid(d){const ids=d.live.flatMap(x=>x.scans);return d.attempts===d.staged+d.held+d.failures&&d.failures>=0&&d.live.every(x=>/^[0-9a-f]{40}$/.test(x.commit)&&x.commit!==x.base&&x.gate==='OK'&&Array.isArray(x.scans)&&x.scans.length>0&&typeof x.name==='string'&&typeof x.file==='string'&&x.file.length>0)&&ids.length===new Set(ids).size&&d.crashReplay.results?.['after-push']?.killMarker==='after-push'&&d.crashReplay.results?.['after-receipt']?.killMarker==='after-receipt'}
function downloadReceipt(){const valid=dashboardReceiptValid(verificationData);if(!valid){openBox('Receipt not verified','<p>The embedded facts failed an independent count, identity, scan, duplicate or crash-boundary check. No receipt was downloaded.</p>');return}const body={kind:'dashboard-verification-receipt',generatedAt:new Date().toISOString(),evidence:{attempts:verificationData.attempts,staged:verificationData.staged,held:verificationData.held,failures:verificationData.failures,live:verificationData.live},provenance:{source:'embedded saved dashboard reports'},validation:{valid,checks:['count','crash','commit','scan','target','duplicate']},historicalLimitations:['does not recreate SonarQube or mutation runs']};const a=document.createElement('a');a.href='data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(body,null,2));a.download='verification-receipt.json';a.click()}

function readiness(){
const r=readinessData
const tests=p=>p.tests?.passing??(p.name==='moment'?'3,944 (separate baseline)':'Not recorded')
openBox('Tonight · Queue and readiness',
'<div class="mini">'+(r.queue?.length??r.projects.length)+' projects · '+(r.queue??[]).reduce((n,p)=>n+(p.eligible??0),0)+' eligible findings from saved queue</div>'+
	'<p>Projects rotate after each completed attempt. Interrupted work resumes on its original project.</p>'+
	'<div class="detail">'+(r.queue??r.projects).map(p=>'<div><small>'+p.name+'</small><b>'+(p.eligible??p.supported??0)+' eligible findings</b><small>Saved baseline · '+(p.sha??'unknown').slice(0,10)+'</small></div>').join('')+'</div>'+
'<h3 style="margin-top:18px">Pilot verification</h3>'+
r.pilots.map(p=>'<div class="box" style="padding:14px;margin:12px 0"><h3>'+p.name+' · '+(p.proven?'Verified':'Held')+'</h3><p>'+p.label+' · '+tests(p)+' tests</p><p>'+(p.mutation?p.mutation.killed+'/'+p.mutation.total+' direct faults caught':'No complete mutation proof')+' · Gate '+(p.gate??'not reached')+'</p><details><summary>Evidence</summary><code style="overflow-wrap:anywhere">'+(p.analysis??p.reason)+'</code></details></div>').join('')+
'<p>Math.js now selects tests by coverage for mutation testing. Its full test gate still uses the original runner.</p>'+
'<h3>Held fixes revisited</h3><p>'+r.held.map(h=>h.id+' · '+h.statuses.Killed+' faults caught').join('<br>')+'</p>'+
'<p>These review-only tests passed on the parent and candidate, and caught the intended faults. The historical holds remain unchanged.</p>'+
'<h3>Day.js timezone repair</h3><p>All 795 tests across 93 suites pass. Repeated autumn hours now resolve to the earlier valid instant in both summer and winter. The old test exclusion has been removed.</p>'+
'<h3>Provider availability</h3><p>PapaParse generation encountered a provider limit. A later lightweight request passed. Remaining usage is unknown. Its deterministic fixture is labelled separately.</p>'+
'<p>No overnight run has started. The new public forks contain the upstream projects. Pilot patches remain in isolated local copies.</p>')
}
for(const anchor of ['#chapters','.more']){
const b=document.createElement('button')
b.className='btn primary';b.textContent='Tonight’s queue ↗';b.style.margin='8px'
b.onclick=()=>{playing=false;refreshGame();readiness()}
$(anchor).after(b)
}
