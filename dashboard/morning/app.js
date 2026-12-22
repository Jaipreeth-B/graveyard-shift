const esc=v=>String(v??'—').replace(/[&<>"']/g,k=>'&#'+k.charCodeAt(0)+';'), json=v=>'<pre>'+esc(JSON.stringify(v,null,2))+'</pre>',btn=(s,a,cls='')=>'<button class="'+cls+'" onclick="'+a+'">'+s+'</button>',info=(s,h)=>'<details><summary>'+s+'</summary>'+h+'</details>',card=s=>'<div class=card>'+s+'</div>',pct=v=>Number.isFinite(v)?(100*v).toFixed(1)+'%':'—'
const fmt=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'Asia/Kolkata'}),clock=v=>Number.isFinite(+new Date(v))?fmt.format(new Date(v)):'—'
const body=document.querySelector('article'),box=$('box'),archive=DATA.shifts.find(x=>x.id==='2026-12-19T1623-shift')
let run,rows,start,end,projects,playing=false,last=0,timer,audio,typing,stack=[],current,tour=false,muted=true
function tone(j=selected){if(muted)return;audio??=new AudioContext();let a=audio.createOscillator(),g=audio.createGain();a.type='triangle';a.frequency.value=260+j*45;a.connect(g).connect(audio.destination);g.gain.setValueAtTime(.05,audio.currentTime);g.gain.exponentialRampToValueAtTime(.0001,audio.currentTime+.42);a.start();a.stop(audio.currentTime+.44)}
$('sound').onclick=()=>{muted=!muted;$('sound').textContent=muted?'♫ Off':'♫ On';soundSwitch();tone()}
function motion(){document.body.classList.toggle('static',quiet);$('motion').textContent=quiet?'▶ Motion':'Ⅱ Motion';if(quiet){stop();draw(1)}else requestAnimationFrame(frames)}
$('motion').onclick=()=>{quiet=!quiet;motion()}
$('skip').onclick=()=>{begin=-5000;draw(0);$('speech').click()}
function say(j,line=guild[j][3]){
selected=j;portrait('avatar',j);$('speaker').textContent=guild[j][0]+'  ·  '+guild[j][1];$('speaker').style.color=guild[j][2]
clearInterval(typing);let n=0;const done=()=>{clearInterval(typing);$('speech').textContent=line}
$('speech').onclick=done
if(quiet)done();else typing=setInterval(()=>{if(++n>=line.length)done();else $('speech').textContent=line.slice(0,n)},15)
if(quiet)draw(1)
}
const order=[1,2,3,0,4,5,6]
$('cast').innerHTML=order.map(j=>'<button id=p'+j+' title="'+guild[j][1]+'" class=person onclick="visit('+j+')"><span>'+guild[j][0]+'</span></button>').join('')
for(let j of order)$('p'+j).onmouseenter=()=>{if(!watching&&!playing&&!ended)say(j,handover(j))}
$('secret').onclick=()=>say(0,'You found Byte, our pond duck. His only review comment is “quack”.')
function stop(){playing=false;$('play').textContent='▶ Replay';$('resume').textContent='▶ Continue'}
function closeBox(){box.classList.remove('galaxyView');stopFilm();clearInterval(timer);box.close();if(watching)$('resume').textContent='▶ Continue';$('stage').replaceChildren();stack=[];current=null;tour=false}
box.oncancel=e=>{e.preventDefault();closeBox()}
box.onclick=e=>{if(e.target===box&&e.clientX<box.getBoundingClientRect().left)closeBox()}
function show(j,title,html,init){
box.classList.remove('galaxyView')
stopFilm();clearInterval(timer);stop();say(j);tone(j)
if(current)stack.push(current)
current={j,title,html,init}
$('role').textContent=guild[j].slice(0,2).join(' · ');portrait('face',j);$('title').textContent=title
body.innerHTML='<div class=voice style="border-color:'+guild[j][2]+'">'+esc(handover(j))+'</div>'+html
$('steps').innerHTML=(stack.length?btn('← Back','back()'):'')+btn('Ask '+guild[j][0],'ask('+j+')')+(tour?btn(j===6?'See sunrise →':'Next · '+guild[j+1][0]+' →',j===6?'finish()':'visit('+(j+1)+')','primary'):btn('Decision board','brief(1)'))
if(!box.open)box.showModal();box.scrollTop=0;init?.();decorate(j,title)
}
function back(){const x=stack.pop();current=null;if(x.title==='The night in 42 seconds'){recap(filmIndex,true);return}show(x.j,x.title,x.html,x.init)}
function handover(j){
const m=summary(run),g=groups()[0],scored=rows.filter(r=>r.proof.mutation).length
return [
'We tried '+rows.length+' fixes across '+projects.length+' projects. Here’s what needs you.',
'We worked on '+projects.length+' projects. Pick one to see how it went.',
'I have '+rows.filter(r=>r.diff).length+' local patches to show you. Tap the anvil to see the change.',
'I plant small bugs to see if the tests notice. Want to try?',
g&&g[1].length>1?g[1].length+' fixes in '+g[1][0].repo+' were turned down at the same spot. It’s worth a look.':'Nothing was turned down twice at the same spot.',
'The crew hit '+m.errors+' errors. The clock tower has the full story.',
m.p+' proven, '+m.h+' turned down, '+m.u+' unfinished. It’s all sorted for you.'
][j]}
function visit(j){[()=>brief(1),mapView,()=>rows.some(r=>r.diff)?forge():show(2,'Workshop · local copies','No patch available. '+btn('Inspect decisions','vault()')),trial,memory,tower,mail][j]()}
$('meet').onclick=()=>{ended=false;$('meet').textContent='Meet the Guild →';tour=true;visit(0)}
function finish(){closeBox();if(watching)leaveWatch();ended=true;focusRole=-1;say(0,'We did what we could prove. We left the rest for you. Until next night, Mohana.');$('meet').textContent='Gather again ↻';tone(6);finale()}
const recovery=e=>/restart|resum|crash|\.kill|stale_lock|reconcil/.test(e[1])
function summary(r){
const n=k=>r.rows.filter(x=>x.status===k).length,p=n('proven'),h=n('refused'),u=r.rows.length-p-h,min=(Date.parse(r.finish)-Date.parse(r.start))/60000
return {p,h,u,rate:pct(p/(p+h)),duration:isFinite(min)?Math.floor(min/60)+'h '+Math.floor(min%60)+'m':'Partial',hour:min>0?(60*p/min).toFixed(1):'—',errors:r.events.filter(e=>e[1]==='shift.crew_error').length}
}
function plainReason(r){let x=r.reason||'';if(/status proven/.test(x))return 'Tests passed, the planted bugs were caught and SonarQube found no problem.';let m=x.match(/^mutation score ([\d.]+) below ([\d.]+)/);if(m)return 'The tests caught only '+Math.floor(+m[1]*100)+'% of the planted bugs. We need '+Math.floor(+m[2]*100)+'%.';if(/on the changed line itself survived/.test(x))return 'The tests missed a planted bug on the changed line.';if(/not run by any test/.test(x))return 'No test runs the changed line.';if(/no (direct )?mutants|0 of \d+ fake bugs/.test(x))return 'No planted bug could be scored on the changed line.';if(/still present/.test(x))return 'SonarQube still saw the issue after the edit.';if(/^tests failed/.test(x))return 'The project’s own tests failed.';if(/touched other files/.test(x))return 'The edit touched files it shouldn’t have.';if(/gave up/.test(x))return 'The crew couldn’t finish the edit.';if(/crew error/.test(x))return 'The crew hit an error and couldn’t finish.';return x}
function plainStatus(r){return r.status==='proven'?'Proven':r.status==='refused'?'Turned down':'Unfinished'}
function plainEvent(e){let n=e[1];if(n==='scout.picked')return 'Picked an issue';if(n==='surgeon.started')return 'Started an edit';if(n==='surgeon.fixed')return 'Finished an edit';if(n==='surgeon.failed')return 'Could not finish an edit';if(n==='prover.tests')return 'Ran the tests';if(n==='prover.mutation')return 'Planted bugs to check the tests';if(n==='prover.sonar')return 'Checked with SonarQube';if(n==='prover.verdict')return 'Made a decision';if(n==='land.landed')return 'Saved a proven fix for review';if(n==='land.confirmed')return 'SonarQube confirmed the fix';if(n==='land.refused')return 'Turned a fix down';if(n==='shift.stopped'||n==='shift.clocked_out')return 'Clocked out';if(/kill|crash/.test(n))return 'The crew was stopped';if(/restart|resum/.test(n))return 'The crew picked up where it left off';if(/error|fail/.test(n))return 'Something went wrong';if(/^drill/.test(n))return 'Fire drill';if(/^report|chronicler/.test(n))return 'Wrote the report';return 'Working'}
function tech(html){return info('Technical details',html)}
function stats(){const s=summary(run);$('stats').innerHTML=[[rows.length,'Fixes tried'+(s.u?' · '+s.u+' unfinished':''),'vault()'],[s.p,'Proven','vault(1)'],[s.h,'Turned down','vault(2)'],[s.rate,'Success','compare()'],[s.duration,'Time worked','tower()']].map(([v,l,a])=>btn('<em>'+v+'</em>'+l,a)).join('')}
function load(){
run=DATA.shifts.find(r=>r.id===$('shift').value);rows=run.rows;projects=[...new Set(rows.map(r=>r.repo))];start=Date.parse(run.start);end=Date.parse(run.finish)||run.events.at(-1)?.[0]||start
let date=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date(start));$('stamp').textContent=date+' · '+clock(start)+' — '+(run.finish?clock(end)+' IST':'not finished yet')
$('warning').innerHTML=(run.warnings.length?info((run.warnings[0].includes('FAIL')?'Report fact-check failed · ':'')+run.warnings.length+' small notes about the records',json(run.warnings)):'');if(run.warnings[0]?.includes('FAIL'))$('more').open=true
stop();resetExtras();stats();dispatch();$('time').value=10000;scrub();ended=false;focusRole=-1
let s=summary(run);say(0,'Good morning, Mohana! We tried '+rows.length+' fixes: '+s.p+' proven, '+s.h+' turned down'+(s.u?', '+s.u+' unfinished':'')+'.')
}
$('shift').innerHTML=DATA.shifts.slice().reverse().map(r=>'<option value="'+esc(r.id)+'">'+new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Kolkata'}).format(new Date(r.start))+'</option>').join('');$('shift').value=DATA.selected;$('shift').onchange=load
function scrub(exact){
$('scene').style.setProperty('--shade',0)
let at=start+(end-start)*$('time').value/10000,i=Number.isInteger(exact)?exact:run.events.findLastIndex(e=>e[0]<=at),e=run.events[i];if(Number.isInteger(exact))at=e[0];let sofar=rows.filter(r=>Date.parse(r.end)<=at)
syncWatch(at,i,e);drawRibbon(at);$('clock').textContent=clock(at)+' IST'
$('event').innerHTML='<b>'+plainEvent(e||['',''])+'</b> · '+sofar.filter(r=>r.status==='proven').length+' proven, '+sofar.filter(r=>r.status==='refused').length+' turned down so far'
focusRole=watchRole(e)
if(e&&($('time').value<10000||playing)){clearInterval(typing);selected=focusRole;portrait('avatar',selected);$('speaker').style.color=guild[selected][2];$('speaker').textContent=guild[selected][0]+' · '+clock(e[0]);$('speech').textContent=e[2];$('speech').scrollTop=0;$('speech').onclick=null}
if(quiet)draw(1)
}
$('time').oninput=()=>{stop();scrub();if(+$('time').value===10000)endWatch()}
let cursor=0;function tick(t){if(!playing)return;let v=cursor+(t-last)*parseInt($('speed').value)*10000/Math.max(1,end-start);if(t-last>90){last=t;cursor=v;$('time').value=v;scrub()}if(v>=10000){$('time').value=10000;stop();scrub();endWatch()}else requestAnimationFrame(tick)}
$('play').onclick=()=>{if(playing)return stop();if(+$('time').value===10000)$('time').value=0;cursor=+$('time').value;last=performance.now();playing=true;$('play').textContent='Ⅱ Pause';$('resume').textContent='Ⅱ Pause';requestAnimationFrame(tick)}
function logView(i=0){show(5,'Night log',run.events.slice(Math.max(0,i-3),i+60).map((e,k)=>card('<small>'+clock(e[0])+' · '+esc(e[1])+'</small><br>'+esc(e[2])+(e[3]?btn(esc(e[3]),'receipt('+rows.findIndex(r=>r.id===e[3])+')'):''))).join('')+(i+60<run.events.length?btn('Later events →','logView('+(i+60)+')'):''))}
function link(r){return btn('<b class="'+(r.status==='proven'?'good':'bad')+'">'+plainStatus(r)+'</b> · '+esc(r.repo)+' / '+esc(r.id)+'<br><small>'+esc(r.issue.file)+' · '+esc(r.issue.line)+'　'+esc(plainReason(r))+'</small>','receipt('+rows.indexOf(r)+')','receipt')}
function vault(status=0,project=-1){
show(6,'All the proof','<div class=row><input id=search placeholder="Search file or project" aria-label="Search proof"><select id=filter aria-label="Outcome"><option>All fixes</option><option>Proven</option><option>Turned down</option><option>Unfinished</option></select><select id=project aria-label="Project"><option>All projects</option>'+projects.map(x=>'<option>'+esc(x)+'</option>').join('')+'</select></div><p id=found></p><div id=list></div>'+btn('Download report','save(run,"report")')+tech(json([run.counts,run.warnings])),()=>{
$('filter').selectedIndex=status;$('project').selectedIndex=project+1
function filter(){const s=$('filter').selectedIndex,p=$('project').selectedIndex-1,match=rows.filter(r=>(p<0||r.repo===projects[p])&&(!s||s===(r.status==='proven'?1:r.status==='refused'?2:3))&&[r.repo,r.id,r.sha,r.issue.key,r.issue.file,r.issue.message,r.reason].join(' ').toLowerCase().includes($('search').value.toLowerCase()))
$('found').textContent=match.length+' fixes';$('list').innerHTML=match.map(link).join('')}
$('filter').onchange=$('project').onchange=$('search').oninput=filter;filter()})}
function save(obj,name){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}));a.download=run.id+'-'+name+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
function receipt(i){
const r=rows[i];if(!r)return
const m=r.proof.mutation||{},sha=r.land.stagingCommit
show(2,r.repo+' · '+r.id,'<strong>'+esc(r.issue.file)+' · line '+esc(r.issue.line)+'</strong><p>'+esc(r.issue.message)+'</p>'+card('<b class='+(r.status==='proven'?'good':'bad')+'>'+plainStatus(r)+'</b> · '+plainReason(r))+
'<div class=row>'+pinButton(i)+btn('See the edit','forge('+i+')')+btn('Guild chat','chatAt('+i+')')+'</div>'+
(sha&&/^[a-f0-9]{40}$/.test(sha)&&/^[\w.-]+$/.test(r.repo)?'<p><a target=_blank rel=noopener href="https://github.com/MohanaKrishna090033/'+r.repo+'/commit/'+sha+'">See it on GitHub ↗'+sha.slice(0,10)+'</a></p>':'')+
'<div class="grid clues">'+card(esc(r.proof.tests?.passing)+'<br><small>tests passed</small>')+card(pct(m.score)+'<br><small>planted bugs caught</small>')+card(esc(r.proof.sonar?.gate||'—')+'<br><small>SonarQube</small>')+'</div>'+
tech(info('Actual commit diff','<pre>'+esc(r.diff||'Unavailable in local clone')+'</pre>')+info('Scout & Tirion',json([r.issue,r.scout,r.surgeon]))+info('Tests, mutations & SonarQube',json(r.proof))+info('Staging & decision',json([r.land,r.decision]))+info('Recorded events',json(run.events.filter(e=>e[3]===r.id)))+'<small>'+run.id+'/'+r.id+'/state.json · done.json · log.jsonl</small><p>Recorded reason: '+esc(r.reason)+'</p>'+btn('Planted bugs in detail','arena('+i+')')+btn('Save receipt','save(rows['+i+'],rows['+i+'].id)')))}
function forge(i=rows.findIndex(r=>r.diff)){
const r=rows[i];if(!r)return show(2,'Workshop','No local patches available. '+btn('Inspect decisions','vault()'))
let lines=r.diff.split('\n').filter(s=>!/^([+-]{3}|diff |index |@@)/.test(s)),version=k=>esc(lines.filter(s=>!s.startsWith(k)).map(s=>s.slice(1)).join('\n'))
show(2,'Workshop · '+r.id,esc(r.repo)+' / '+esc(r.issue.file)+'<p>'+esc(r.issue.message)+'</p>'+(r.diff?'<h3>Before</h3><pre>'+version('+')+'</pre>'+btn('⚒ Strike the anvil','reveal()','primary')+'<div hidden id=after><h3>After · '+esc(r.status)+'</h3><pre>'+version('-')+'</pre></div>':'No local patch saved.')+btn('Inspect receipt','receipt('+i+')')+btn('Choose another','vault()'))}
function reveal(){fx('forge');tone(2);$('after').hidden=false;$('after').scrollIntoView({block:'nearest'})}
function mapView(){
const landmarks={'validator.js':'Gatehouse','opentype.js':'Printworks',exceljs:'Archives',dayjs:'Sundial',mathjs:'Observatory',PapaParse:'Library',moment:'Clock Tower',luxon:'Lighthouse',geodesy:'Mapmaker’s Island',formulajs:'Academy'}
show(1,'Tara’s atlas','<p>Choose a destination. Bars show proven fixes out of attempts in the selected shift.</p><div class="map grid">'+[...new Set([...projects,...Object.keys(DATA.forecast)])].map((p,i)=>{
let a=rows.filter(x=>x.repo===p),n=a.filter(x=>x.status==='proven').length
return btn('<h3>'+['⚑','♜','☼','✧','⌂'][i%5]+' '+esc(landmarks[p]||p)+'</h3>'+esc(p)+' · '+n+'/'+a.length+'<div class=bar><div style="width:'+(a.length?100*n/a.length:0)+'%"></div></div>','island('+i+')')}).join('')+'</div><small>Includes sites from the separate saved forecast. Zero attempts does not establish a skip.</small>')}
function island(i){
let p=[...new Set([...projects,...Object.keys(DATA.forecast)])][i],f=DATA.forecast[p],a=rows.filter(r=>r.repo===p),issues=Object.values(f?.issues||{})
show(1,p,card(a.length+' attempts · '+a.filter(r=>r.status==='refused').length+' refused')+(f?'<h3>Separate forecast · '+esc(f.measuredAt)+'</h3>'+issues.length+' measured · '+esc([...new Set(issues.map(x=>x.verdict))].map(k=>k+' '+issues.filter(x=>x.verdict===k).length).join(' / '))+info('Forecast details and exclusions',json(f)):'')+info('Scout activity and skips recorded in this shift',json(run.events.filter(e=>/skip|exhaust|defer|forecast/.test(e[1])&&e[2].includes(p))))+a.map(link).join(''))}
function trial(){
let r=archive?.rows.find(x=>x.id==='fix-144')
if(!r)return show(3,'Trial arena','Historical receipt unavailable.')
show(3,'Would you approve?','<small>HISTORICAL CHALLENGE · DEC 19 · EXCELJS #144</small>'+card('<center><span class=monster>♞　⚔　♟</span><em>'+esc(r.proof.tests?.passing)+' tests passed</em><h3>'+pct(r.proof.mutation?.score)+' planted bugs caught · 80% required</h3></center>')+['Approve','Hold','Investigate'].map((s,i)=>btn(s,'verdict('+i+')')).join('')+'<div id=verdict></div>')}
function verdict(choice){
let r=archive.rows.find(x=>x.id==='fix-144')
$('verdict').innerHTML=card(['Look closer.','Good call.','Here’s the missing detail.'][choice]+' The crew recorded “'+esc(r.reason)+'”.'+tech(json(r.proof.mutation.changedLine)))+
'<h3>Try the XML example</h3><p>Split 42 across two text nodes. A deliberately faulty reader keeps only the first chunk. This illustration is separate from the recorded mutant.</p>'+btn('Read 42','xml(false)')+btn('Split with a comment','xml(true)')+'<pre id=xml></pre>'+tech(json(r.proof.mutation))+btn('Explore this shift’s mutations','chooseArena()')
xml(false);fx('battle');tone(3)}
function xml(split){let s=split?'<integer>4<!--split-->2</integer>':'<integer>42</integer>',nodes=Array.from(new DOMParser().parseFromString(s,'application/xml').documentElement.childNodes).filter(n=>n.nodeType===3)
$('xml').textContent=s+'\nFull text  '+nodes.map(n=>n.data).join('')+'    Injected first-chunk fault  '+nodes[0].data}
function chooseArena(){show(3,'Choose a trial',rows.map((r,i)=>r.proof.mutation?btn(esc(r.repo+' · '+r.id)+'　'+pct(r.proof.mutation.score),'arena('+i+')'):'').join('')||'No recorded mutations.')}
function arena(i){const r=rows[i],m=r.proof.mutation
if(!m)return show(3,r.id,'No mutation report was saved for this attempt.')
let types=[['✦','Caught',m.testKills??m.killed],['♟','Missed',m.survived],['♧','Never tested',m.noCoverage],['◷','Timed out',m.timeouts],['⚠','Crashed',m.runtimeErrors??m.errors]]
show(3,r.repo+' · '+r.id,'<div class=field><canvas width=32 height=32 id=knight></canvas><strong id=impact>Pick a group</strong><span class=imp id=imp></span></div>'+card(plainReason(r))+'<div class=grid>'+types.map(([s,k,v],n)=>btn('<span class=monster>'+s+'</span><em>'+esc(v)+'</em>'+k,'explain('+n+','+(v??'null')+')')).join('')+'</div><p id=hint>Select a group. A dash means no separate count was saved. Older detection totals can include timeouts.</p>'+info('Changed line',json(m.changedLine))+info('Recorded mutation evidence',json(m))+btn('Next trial','chooseArena()'),()=>portrait('knight',3))}
function explain(i,count){if(!count){$('hint').textContent=count===0?'No mutations in this group.':'No separate count in this receipt.';return}tone(i);$('impact').textContent=['✦ Detected','Escaped →','Out of reach','Time elapsed','Execution error'][i];$('imp').className='imp';void $('imp').offsetWidth;$('imp').className='imp '+['hit','escape','hide','', 'hide'][i];$('hint').textContent=['The suite detected these changes under the recorded scoring policy.','A changed behavior escaped the tests. A direct survivor can block landing.','No test reached the planted change.','The test exceeded its allotted time. This is separate from an assertion failure.','The mutation run encountered execution errors.'][i]}
function groups(){
let g=new Map;for(let r of rows)if(r.status==='refused'&&r.stage==='mutation'&&r.proof.mutation?.mutate){let k=r.repo+' / '+r.proof.mutation.mutate;if(!g.has(k))g.set(k,[]);g.get(k).push(r)}
return [...g].sort((a,b)=>b[1].length-a[1].length)}
function memory(){
show(4,'The wisdom tree','<p>Repeated mutation refusals by recorded file and range. Shared locations suggest where to investigate. They don’t prove a common cause.</p>'+btn('OpenType · the alpha experiment','cpal()','primary')+'<div class=branch>'+groups().filter(x=>x[1].length>1).map(([k,a],i)=>btn(a.length+' holds · '+esc(k),'cluster('+i+')','receipt')).join('')+'</div>'+info('Memory events',json(run.events.filter(e=>/memory|adaptive/.test(e[1])))))}
function cluster(i){let [k,a]=groups()[i];show(4,'Inspect '+a.length+' holds',esc(k)+a.map(r=>card(esc(r.reason)+' · '+esc(r.proof.mutation.survived)+' survivors'+link(r))).join(''))}
function cpal(){show(4,'What does 50% mean?','<small>CONTROLLED OFFLINE EXPERIMENT · DEC 21</small><p>Try the injected multiply-instead-of-divide fault. This is a reconstruction. Historical refusals remain unchanged.</p>'+[25,50,80].map(v=>btn(v+'%','alpha('+v+')')).join('')+'<div id=alpha></div>'+(DATA.cpal.rawPointers||[]).map(p=>card(esc(p.sha.slice(0,10))+' · native suite missed fault '+esc(p.survivorExperiment?.nativeMissesFault)+' · added test caught it '+esc(p.survivorExperiment?.addedContractCatchesFault)+info('Experiment & limitations',json(p.survivorExperiment)))).join(''),()=>alpha(50))}
function alpha(n){$('alpha').innerHTML=card('Expected alpha '+n/100+' · injected fault '+n*100+'<div style="height:20px;background:rgba(148,235,218,'+n/100+')"></div>')}
function tower(){
show(5,'Recovery tower','<p>'+summary(run).errors+' crew error events · '+esc(run.stop||'No final stop recorded')+'</p>'+btn('Explore events','logView()')+info('Interruptions and recovery signals',json(run.events.filter(recovery)))+'<h3>Pull the plug</h3>Choose a recorded recovery drill. These are isolated replay results with recorded Sonar responses. No worker is started.'+
'<div class=grid>'+DATA.drills.map((d,i)=>btn(esc(d.mode),'drill('+i+')')).join('')+'</div>')}
function drill(i){let d=DATA.drills[i]
show(5,'Recorded drill · '+d.mode,'<pre id=drill></pre>'+btn('Jump to result','endDrill('+i+')')+'<div id=result></div>',()=>{let n=0;if(quiet)return endDrill(i)
timer=setInterval(()=>{if(n===d.events.length)return endDrill(i);$('drill').textContent+=d.events[n++][2]+'\n';$('drill').scrollTop=9999},220)})}
function endDrill(i){clearInterval(timer);let d=DATA.drills[i];$('drill').textContent=d.events.map(e=>e[2]).join('\n');$('result').innerHTML=card('Kill observed '+esc(d.killObserved)+' · recovery '+(d.recoveryDrillOk?'passed':'check receipt')+'<h3>'+esc(d.pushes)+' pushes · '+esc(d.receipts)+' receipts · '+esc(d.surgeonExecutions)+' surgeon executions</h3>'+info('Saved drill',json(d)))}
function mail(){
show(6,'Morning mail','<div class=grid>'+['Ready for review','Held fixes','Unfinished business','Lessons learned','Evidence vault'].map((s,i)=>btn('<em>✉</em>'+s,['vault(1)','vault(2)','vault(3)','memory()','vault()'][i])).join('')+'</div>'+btn('Download shift JSON','save(run,"report")')+btn('Finish the gathering','finish()','primary'))}
function notes(){
const checks=run.events.filter(e=>e[1]==='report.fact_check'),latest=checks.at(-1),missing=rows.filter(r=>r.status==='proven'&&!r.proof.mutation?.changedLine?.total)
return (latest?info('Last saved report check · '+esc(latest[2]),json(checks)):'<small>No report fact-check recorded</small>')+(missing.length?info(missing.length+' proven records lack positive direct mutation counts','Recorded verdicts reflect the rules at the time. Review these before applying a later policy.'+missing.map(link).join('')):'')
}
function brief(n){
const s=summary(run),g=groups()[0],counts=projects.map(p=>[p,rows.filter(x=>x.repo===p).length])
show(0,'Morning decisions',card('<em>'+s.rate+' success</em>'+s.p+' proven · '+s.h+' turned down · '+s.u+' unfinished · '+s.duration+'<br>'+(run.stop?'Stopped because '+(run.stop==='deadline passed'?'time was up':esc(run.stop)):'Not finished yet'))+
notes()+(run.warnings.length?info('⚠ '+run.warnings.length+' small notes about the records',json(run.warnings)):'')+
(s.u?btn('Look at the '+s.u+' unfinished','vault(3)','receipt'):'')+(g&&g[1].length>1?btn('See '+g[1].length+' turned down at the same spot in '+esc(g[0]),'cluster(0)','receipt'):'')+
btn('Review the '+s.p+' proven fixes','vault(1)','receipt')+btn('See why '+s.h+' were turned down','vault(2)','receipt')+
'<h3>Work by project</h3>'+counts.map(([p,k],i)=>btn(esc(p)+' · '+k+' tried','vault(0,'+i+')')).join('')+tech(json({errors:s.errors,policy:run.policy,notes:notes(),warnings:run.warnings,refusalReasons:rows.filter(r=>r.status==='refused').map(r=>[r.id,r.reason])}))) }
function compare(){
show(0,'Compare shifts','<p>Success = proven ÷ (proven + refused). Per hour uses elapsed wall time. Short practice sessions and different policies or projects are not equivalent.</p><select id=other aria-label="Comparison shift">'+DATA.shifts.map((r,i)=>'<option value='+i+'>'+r.id+'</option>').join('')+'</select><div id=comparison></div>',()=>{$('other').selectedIndex=run===archive?DATA.shifts.length-1:0;$('other').onchange=updateCompare;updateCompare()})}
function updateCompare(){
let r=DATA.shifts[$('other').value],metrics=x=>{let m=summary(x);return [x.id.slice(0,16),m.duration,m.rate,m.p,m.h,m.u,m.hour,m.errors,x.events.filter(recovery).length,x.policy||'unknown',[...new Set(x.rows.map(r=>r.repo))].join(', ')]},a=metrics(run),b=metrics(r)
$('comparison').innerHTML='<table><tr><th>Metric</th><th>Selected</th><th>Comparison</th></tr>'+['Shift','Elapsed','Success','Proven','Refused','Other','Proven/h','Error events','Recovery signals','Policy','Projects'].map((s,i)=>'<tr><td>'+s+'</td><td>'+esc(a[i])+'</td><td>'+esc(b[i])+'</td></tr>').join('')+'</table>'}
function claim(){return {proven:summary(run).p,held:rows.filter(r=>r.status==='refused').map(r=>r.id),commits:rows.map(r=>r.sha).filter(Boolean),recoveries:run.events.filter(recovery).map(e=>e[0]),scans:rows.filter(r=>r.proof.sonar).map(r=>r.id)}}
function challenge(){show(0,'Challenge the report','<p>Alter a synthetic summary. Check it against the exported ledger, scan records and events. This local comparison cannot certify the original logs.</p>'+['Add 27 successes','Hide a refusal','Replace a commit','Hide a recovery event','Invent a scan','Leave intact'].map((s,i)=>btn(s,'tamper('+i+')')).join('')+'<div id=check></div>')}
let copy
function tamper(i){
copy=claim();const a=[null,copy.held,copy.commits,copy.recoveries][i]
if(a&&!a.length){$('check').textContent='No matching record in this shift.';return}
if(i===0)copy.proven+=27;if(i===1||i===3)a.pop();if(i===2)a[0]='changed';if(i===4)copy.scans.push('invented')
$('check').innerHTML=card('Synthetic copy ready. '+btn('Verify','verify()','primary'))}
function verify(){let original=claim(),bad=Object.keys(original).filter(k=>JSON.stringify(original[k])!==JSON.stringify(copy[k]));$('check').innerHTML=bad.length?card('<b class=bad>Mismatch · '+bad.join(', ')+'</b>'+bad.map(k=>json({claimed:copy[k],recorded:original[k]})).join('')):card('All five fields match.')}
function ask(j=0){show(j,'Ask the Guild','Choose a question for an answer from the selected records.<div class=grid>'+['Why was a fix held?','Which project had most refusals?','What happened at 2 AM?','Show me the proof','What should I review first?','What repeated?','Any interruptions?'].map((s,i)=>btn(s,'answer('+i+')')).join('')+'</div><div id=answer></div>')}
function answer(i){
if(i===0)return vault(2);if(i===3)return vault();if(i===4)return brief(1);if(i===5)return memory();if(i===6)return tower()
const a=projects.map((p,j)=>[p,rows.filter(r=>r.status==='refused'&&r.repo===p).length,j]).sort((a,b)=>b[1]-a[1]),ev=run.events.filter(e=>clock(e[0]).startsWith('02:'))
$('answer').innerHTML=i===1?a.map(([p,n,j])=>btn(esc(p)+' · '+n+' refused','vault(2,'+j+')')).join('')||'No projects':ev.length?json(ev):'No recorded events between 02:00 and 02:59 IST.'}
$('nav').innerHTML=['Project map','See an edit','Planted bugs','What we learned','Crash recovery','All the proof','Ask the guild','Guild chat','Group photo','Compare nights','Test this report','Download'].map((s,i)=>btn(s,['mapView()','forge()','trial()','memory()','tower()','vault()','ask()','chatAt()','photo()','compare()','challenge()','save(run,&quot;report&quot;)'][i])).join('')
load();motion()
if(innerWidth<720)$('scene').scrollLeft=(740-$('scene').clientWidth)/2
