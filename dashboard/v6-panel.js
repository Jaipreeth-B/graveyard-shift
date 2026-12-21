// Keep the offline review separate from original shift metrics.
function followup(){
const {screen,baselineCounts,delta,compared}=followupData.audit
const m=followupData.morning
const checks=followupData.checks
const lab=checks.find(x=>x.id==='fix-144')
const probe=name=>checks.filter(c=>c.name?.startsWith(name)).map(c=>c.passed).join(' / ')
openBox('After the shift · Offline review',
'<h3>Recovery journal</h3><p>'+m.crewErrorEvents+' crew error events. '+m.retriedToDecision.length+' attempts reached a later decision. '+m.decisions.crew_error+' ended unfinished. A decision can still be a hold.</p>'+
'<div class="tabs">'+m.retriedToDecision.map(id=>'<button class="btn" onclick="caseFile('+Number(id.slice(4))+')">'+id+'</button>').join('')+'</div>'+
'<p>'+m.failureStages.mutation+' holds occurred at mutation testing. Follow-up results from known test recipes are listed below.</p>'+
m.offlineLab.map(r=>'<p>'+r.id+' · '+(r.status==='qualified'?r.statuses.Killed+' injected faults caught':'Unverified')+'</p>').join('')+
'<div class="mini">Dec 19 · Historical patch screening</div>'+
'<p>Compared '+compared+' recorded decisions against the local commits. '+screen['no screening flag']+' had no screening flag. These checks alone cannot prove correctness.</p>'+
'<div class="detail"><div><small>Missing direct evidence only</small><b>'+screen['missing direct proof']+'</b></div><div><small>Review the actual diff</small><b>'+screen['manual diff review']+'</b></div></div>'+
'<button class="btn" onclick="audit()">Review flagged patches</button>'+
'<h3 style="margin-top:22px">Why did the pilot change?</h3>'+
'<p>The same candidate and base were compared against different issue lists. The second baseline included '+delta[0][0]+' at '+delta[0][1]+' line '+delta[0][2]+', the only issue first marked new. Baseline counts went from '+baselineCounts.join(' to ')+'. The cause is unresolved. No repair credited.</p>'+
'<div class="mini">Offline checks · Parent / candidate</div>'+
'<p>Validator.js identity cards · '+probe('validator')+'<br>ExcelJS callback checks · '+probe('ExcelJS')+'</p>'+
(lab?'<p>Fix 144 · The review-only test passed '+lab.parentPasses+' times on the parent and '+lab.candidatePasses+' times on the patch. It caught '+lab.statuses.Killed+' injected faults on the edited line.</p><button class="btn primary" onclick="lab()">Explore the experiment</button>':'')+
'<p>No new SonarQube scan, staging or publication. The original run is unchanged.</p>')
}
for(const target of ['#chapters','.more']){
 const button=document.createElement('button')
 button.className='btn';button.textContent='Offline review ↗'
 button.onclick=()=>{playing=false;refreshGame();followup()}
 $(target).after(button)
}
function livePilot(){
const html=followupData.live.map(r=>'<div class="box" style="margin:12px 0;padding:16px"><h3>'+r.name+' · Gate '+r.gate+'</h3><code>'+r.file+' · '+r.range[0]+'</code><p>'+r.tests.toLocaleString('en-US')+' passing tests · '+r.direct.killed+'/'+r.direct.total+' injected faults caught on the edited line</p><p>'+r.issues+' baseline issues · '+r.removed+' removed · '+r.newIssues+' introduced</p><details><summary>Scan records</summary><p>Base '+r.base.slice(0,12)+' → '+r.commit.slice(0,12)+'</p>'+r.scans.map((id,i)=>'<div>'+['Baseline','Candidate','Pull request analysis'][i]+'<br><code style="overflow-wrap:anywhere">'+id+'</code></div>').join('')+'</details></div>').join('')
openBox('Live pilot · Two projects','<div class="mini">Fresh SonarQube scans · GPT-5.6 Luna</div><p>Isolated copies at selected starting commits. Validator.js needed a build before testing. No changes were merged or pushed.</p>'+html+'<p>These results are separate from the Dec 19 replay.</p>')
}
for(const target of ['#chapters','.more']){
const button=document.createElement('button')
button.className='btn primary';button.style.margin='8px';button.textContent='Live pilot results ↗'
button.onclick=()=>{playing=false;refreshGame();livePilot()}
$(target).after(button)
}
