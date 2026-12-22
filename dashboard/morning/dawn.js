// Session-only interactions. The ledger and exported evidence are read-only.
const pins=new Map(),visited=new Map()
function marks(store){if(!store.has(run.id))store.set(run.id,new Set);return store.get(run.id)}
function pinButton(i){return '<button data-pin="'+i+'" onclick="togglePin('+i+')">'+(marks(pins).has(i)?'★ Saved':'☆ Save for later')+'</button>'}
function togglePin(i){
let p=marks(pins);if(p.has(i))p.delete(i);else p.add(i)
document.querySelectorAll('[data-pin="'+i+'"]').forEach(b=>b.outerHTML=pinButton(i))
tone(6);syncBook()
}
function syncBook(){$('book').textContent='★ Saved · '+marks(pins).size}
function factStrip(){
const m=summary(run)
return '<div class=paper><div class=eyebrow>THE MORNING EDITION　 /　 '+esc(run.id)+'</div><h2>'+m.p+' proven　·　'+m.h+' turned down</h2>'+m.u+' unfinished · '+m.rate+' success · '+m.duration+'<br>'+esc(run.stop||'Partial snapshot')+'<br>'+esc(run.events.filter(e=>e[1]==='report.fact_check').at(-1)?.[2]||'No saved report check')+'</div>'
}
function journal(){
let p=[...marks(pins)]
show(6,'My morning review',factStrip()+'<h3>Your pins · '+p.length+'</h3>'+(p.length?p.map(i=>card(link(rows[i])+esc(rows[i].reason)+'<br>'+pinButton(i))).join(''):'Open a receipt and pin it here. Pins stay in this tab for this shift.')+'<div class=row>'+btn('Find receipts','vault()')+btn('Save handover ↓','saveNote()','primary')+'</div>'+notes())
}
function saveNote(){
let m=summary(run)
let lines=['# Morning Gathering · '+run.id,'','Start '+run.start+' / End '+(run.finish||'No final receipt'),run.stop||'Partial snapshot','Policy '+(run.policy||'version unavailable'),m.p+' proven, '+m.h+' refused, '+m.u+' other fixes tried. Success '+m.rate+' (proven / decisions).', 'Error events '+m.errors,'',run.events.filter(e=>e[1]==='report.fact_check').at(-1)?.[2]||'No saved report check',...run.warnings,'','## Pinned for review']
for(let i of marks(pins)){
const r=rows[i];lines.push('- [ ] '+r.id+' / '+r.repo+' / '+r.issue.file+'#'+r.issue.line+' · '+r.status,'  '+r.reason,'  '+(r.land.stagingCommit||'No staging commit recorded'),'  '+run.id+'/'+r.id+'/state.json')}
if(!marks(pins).size)lines.push('No personal pins')
lines.push('','## Recurring same spot in REPOs (investigate independently)',...groups().filter(x=>x[1].length>1).slice(0,5).map(([k,a])=>k+' · '+a.length+' turned down'),'','## Unresolved',...rows.filter(r=>!['proven','refused'].includes(r.status)).map(r=>r.id+' / '+r.repo+' · '+r.reason))
const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/markdown'}));a.download=run.id+'-handover.md';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
function dispatch(){
syncBook()
const g=groups()[0],s=summary(run),fail=run.events.filter(e=>e[1]==='report.fact_check').at(-1)?.[2]?.includes('FAIL')
$('dispatch').innerHTML='<div><div class=eyebrow>✦　FIRST THING THIS MORNING</div><h2>'+esc(fail?'The saved report failed its fact-check':!run.finish?'There’s no closing receipt yet':g&&g[1].length>1?g[1].length+' turned down in '+g[1][0].repo+' share a same spot in REPO':s.u?s.u+' fixes tried need a closer look':s.p?'Review the staged changes':'Look through the shift log')+'</h2></div>'+btn('See why →',fail?'logView('+run.events.findLastIndex(e=>e[1]==='report.fact_check')+')':!run.finish?'tower()':g&&g[1].length>1?'cluster(0)':s.u?'vault(3)':s.p?'vault(1)':'logView()')
$('ribbon').onclick=e=>{const r=$('ribbon').getBoundingClientRect();$('time').value=(e.clientX-r.left)*10000/r.width;stop();scrub()}
}
function drawRibbon(at){
const canvas=$('ribbon'),g=canvas.getContext('2d')
const px=t=>Math.min(1078,Math.max(0,Math.floor((t-start)/Math.max(1,end-start)*1078)))
g.clearRect(0,0,1080,60)
const bins=new Uint16Array(180)
for(let [t] of run.events)if(t<=end)bins[Math.floor(px(t)/6)]++
let max=Math.max(1,...bins)
bins.forEach((v,i)=>{const h=3+Math.sqrt(v/max)*30;g.fillStyle=i*6<=px(at)?'#786aaf':'#393351';g.fillRect(i*6,59-h,4,h)})
for(let r of rows)if(r.end){g.fillStyle=r.status==='proven'?'#72ebcb':r.status==='refused'?'#ffa586':'#e8b2ff';g.fillRect(px(Date.parse(r.end)),r.status==='proven'?2:13,3,7)}
g.fillStyle=cream;g.fillRect(px(at),0,2,60)
}
function finale(){
$('dispatch').innerHTML='<div><div class=eyebrow>✦　DAYBREAK　 /　 '+marks(visited).size+' OF 7 GUIDES MET</div><h2>Your handover is ready, Mohana.</h2>Review the record notes and save your pins before closing this tab.</div>'+btn('Group photo','photo()')+btn('Open my review →','journal()','primary')
if(quiet)draw(1);if(!quiet){$('scene').animate([{filter:'brightness(1)'},{filter:'brightness(1.6) saturate(1.4)'},{filter:'brightness(1)'}],1300);[0,2,4,6].forEach((j,i)=>setTimeout(()=>tone(j),i*140))}
}
const rooms=['The sunroom','The star atlas','The copper forge','The trial hall','The moon garden','The clockworks','The post office']
function decorate(j,title){
const stage=$('stage');stage.replaceChildren()
box.style.setProperty('--theme',guild[j][2])

if(!['Morning decisions','Tara’s atlas','Would you approve?','The wisdom tree','Recovery tower','Morning mail'].includes(title)&&!title.startsWith('Workshop ·'))return
marks(visited).add(j)
stage.innerHTML='<div class=room><canvas id=illustration width=420 height=88></canvas><div class=roomtitle><small>CHAPTER 0'+(j+1)+'　/　07</small><div>'+rooms[j]+'</div></div></div><div class=route>'+guild.map(([name,,color],i)=>'<button style="--hero:'+color+'" title="'+name+'" aria-label="Meet '+name+'" onclick="visit('+i+')" class="'+(i===j?'here':marks(visited).has(i)?'seen':'')+'"><span>'+(marks(visited).has(i)?'✦':'◇')+'</span> '+name+'</button>').join('')+'</div>'
const el=$('illustration')
let lastDraw=0
function loop(t){
if(!el.isConnected)return
if(t-lastDraw>70||!lastDraw){paintRoom(el,j,quiet?1:t/1000);lastDraw=t}
if(!quiet)requestAnimationFrame(loop)}
loop(performance.now())
}
function gear(x,y,r,t,col){
for(let k=0;k<12;k++){let a=t+k*Math.PI/6;rect(x+Math.sin(a)*r-2,y+Math.cos(a)*r-2,5,5,col)}
oval(x,y,r,r,col);oval(x,y,r-3,r-3,'#372945')
for(let k=0;k<6;k++){let a=t+k*Math.PI/3;branch(x,y,x+Math.sin(a)*r*.9,y+Math.cos(a)*r*.9,col,2)}
oval(x,y,4,4,cream)}
function paintRoom(canvas,j,t){
c=canvas.getContext('2d');seed=101
let col=guild[j][2]
rect(0,0,420,88,grad(0,88,'#181530','#332956',col))
for(let i=0;i<60;i++){let x=rand(420),y=rand(75);if(i%8===0)star(x,y,cream);else rect(x,y,1,1,col)}
for(let x of [15,115,211,390]){rect(x,0,3,73,'#2a1f38');rect(x+4,0,1,73,'#9a5761')}
rect(0,70,420,18,'#502d45');rect(0,70,420,2,'#e7956e')
for(let i=0;i<50;i++)rect(rand(420),73+rand(14),rand(24),1,'#714050')
if(j===0){
rect(233,7,127,61,ink);rect(237,10,119,54,grad(10,64,'#865ea4','#ff9776','#ffe294'))
oval(298,38,19,19,'#fff7b7')
ridge(256,40,27,20,'#925282');ridge(335,33,27,25,'#814f76')
rect(236,57,120,7,'#f99675')
for(let i=0;i<22;i++)rect(280+rand(26),57+rand(6),rand(16),1,cream)
for(let x of [265,329])rect(x,10,3,54,ink)
for(let x of [213,370]){rect(x,47,11,22,'#ffbc78');oval(x+6,42+Math.sin(t*5),3,7,cream)}
}
if(j===1){
let points=[[191,43],[220,14],[246,33],[260,20],[289,46],[320,21],[352,33]]
points.forEach(([x,y],i)=>{if(i)branch(...points[i-1],x,y,'#79bac3');star(x,y,cream);if(i===Math.floor(t*2)%7)oval(x,y,7,7,'#fffca94a')})
branch(268,43,238,70,ink,4);branch(268,43,300,70,ink,4);branch(234,56,317,19,ink,12);branch(235,57,318,20,'#d18550',9);branch(239,56,318,21,'#ffdf94',3);branch(312,15,322,34,ink,6);branch(315,15,325,34,col,3)
}
if(j===2){
rect(212,0,100,70,'#562e42')
for(let i=0;i<6;i++)for(let k=0;k<5;k++)rect(213+k*20,1+i*11,19,10,i%2===k%2?'#915054':'#7c3c4a')
oval(261,50,33,29,ink);rect(228,49,66,21,ink)
for(let k=0;k<15;k++){let h=11+Math.sin(t*5+k)*6+rand(17);oval(237+k*3.5,65-h/2,4,Math.round(h/2),k%3?'#ff683d':'#ffce5d')}
rect(279,54,49,6,'#92adbf');rect(290,60,25,10,'#3c354f');rect(283,68,38,4,ink)
branch(326,40,351,14+Math.sin(t*5)*8,'#b56148',4);rect(319,32,15,17,'#bfcdda')
}
if(j===3){
for(let x of [211,298]){rect(x,0,41,53,'#6c3459');for(let n=0;n<20;n++)rect(x+n,53,41-2*n,20-n,'#823855');star(x+20,17,cream)}
for(let i=0;i<3;i++){let x=225+42*i,y=47+Math.sin(i+t*3)*4;rect(x,y,23,17,ink);rect(x+2,y+2,19,12,'#bb74e8');rect(x,y-5,4,6,'#bb74e8');rect(x+19,y-5,4,6,'#bb74e8');rect(x+6,y+6,3,5,ink);rect(x+14,y+6,3,5,ink)}
}
if(j===4){
oval(264,32,26,26,'#ffdbac');oval(274,25,24,24,'#504074')
branch(285,74,290,11,'#512d48',8)
for(let [x,y] of [[235,28],[264,11],[321,24],[351,36],[270,44]]){branch(287,52,x,y,ink,4);blossom(x,y,12,2)}
for(let n=0;n<34;n++)star(200+rand(160),rand(69),cream)
}
if(j===5){
gear(245,42,27,t*.35,'#d79654');gear(285,20,17,-t*.53,'#edc77e');gear(311,57,22,t*.5,'#c47d5c')
oval(245,42,18,18,cream);branch(245,42,245+Math.sin(t)*14,42-Math.cos(t)*14,ink,2);branch(245,42,238,35,ink,2)}
if(j===6){
for(let i=0;i<3;i++)for(let k=0;k<4;k++){let x=209+36*k,y=7+i*21;rect(x,y,35,20,'#7a4755');rect(x+2,y+2,31,16,ink);rect(x+12,y+15,10,3,'#ebb969')}
for(let i=0;i<5;i++){let x=216+i*31,y=45+Math.sin(t*2+i)*7;rect(x,y,26,16,cream);branch(x,y,x+13,y+9,'#bc785a');branch(x+13,y+9,x+25,y,'#bc785a');rect(x+11,y+6,5,5,col)}
}
for(let i=0;i<17;i++)rect(215+rand(183)+Math.sin(t+i)*5,(rand(88)+88-t*6%88)%88,2,2,'#fff7c4')
c.save();c.translate(366,81);c.scale(2.3,2.3);person(j,0,0,t);c.restore()
rect(0,0,234,88,(()=>{let g=c.createLinearGradient(0,0,234,0);g.addColorStop(0,'#17132bf9');g.addColorStop(.66,'#19142cd6');g.addColorStop(1,'#19142c00');return g})())
c=ctx
}
let filmIndex=0,filmRequest=0
function stopFilm(){cancelAnimationFrame(filmRequest);box.classList.remove('cinema')}
function chapters(){
let s=summary(run),top=projects.map((p,i)=>({p,i,n:rows.filter(r=>r.repo===p).length})).sort((a,b)=>b.n-a.n)[0],
candidate=rows.find(r=>r.status==='proven'&&r.diff)||rows.find(r=>r.diff),
held=rows.find(r=>r.status==='refused'&&r.proof.mutation?.changedLine?.survived>0)||rows.find(r=>r.status==='refused'),
g=groups()[0],signal=run.events.filter(recovery),check=run.events.filter(e=>e[1]==='report.fact_check').at(-1)
let proof=held?.proof.mutation?.changedLine
return [
['Clock in',clock(start)+' IST',run.finish?'From the first bell to clock-out, the log spans '+s.duration+'. We recorded '+rows.length+' fixes tried.':'This shift has no closing receipt. The snapshot includes '+rows.length+' fixes tried so far.','Read the log','logView()'],
['Where we worked',projects.length+' projects',top?'Our busiest stop was '+top.p+' with '+top.n+' fixes tried. See which ones reached staging.':'The ledger has no attempted projects yet. The saved forecast is separate.','Open atlas','mapView()'],
['Inside the workshop',candidate?candidate.repo+' / '+candidate.id:'No patch saved',candidate?'I found the local diff for '+candidate.issue.file+' at line '+candidate.issue.line+'. The recorded decision was '+candidate.status+'.':'Local candidate diffs are missing for this snapshot. The ledger still shows the recorded decisions.',candidate?'Reveal the edit':'Inspect the ledger',candidate?'forge('+rows.indexOf(candidate)+')':'vault()'],
['The line we held',s.h+' turned down',held?held.id+' · '+held.repo+' — '+(proof?.survived>0?proof.survived+' changed-line mutants survived the tests.':plainReason(held)):'No refusal is recorded. Review unresolved fixes tried separately before drawing conclusions.',held?'Inspect the refusal':'Open the ledger',held?'receipt('+rows.indexOf(held)+')':'vault()'],
['A pattern worth checking',g&&g[1].length>1?g[1].length+' turned down together':'No repeated range',g&&g[1].length>1?'These fixes tried share '+g[0]+'. This is a lead for test review.':'I found no repeated same spot in REPO among the recorded refusals. You can still explore the historical experiment.',g&&g[1].length>1?'See the group':'Visit the tree',g&&g[1].length>1?'cluster(0)':'memory()'],
['The night watch',s.errors+' crew errors',signal.length?signal.length+' interruption or recovery signals were logged. They may describe the same incident.':'No recovery signals were found in the exported logs. '+(run.stop||'No stop reason saved.'),'Inspect the log','tower()'],
['Your morning handover',s.p+' proven',s.rate+' success across '+(s.h+s.p)+' decisions. '+s.u+' unfinished. '+(check?.[2]||'No original report check found.'),'Review decisions','brief(1)']
]}
function recap(index=0,paused=quiet){
const stories=chapters()
show(0,'The night in 42 seconds','',()=>{
box.classList.add('cinema');$('steps').replaceChildren()
body.innerHTML='<div id=filmArt><canvas id=movie width=420 height=88></canvas><div id=who></div></div><div id=filmRail>'+guild.map(([name],i)=>'<button aria-label="Chapter '+(i+1)+' '+name+'"><i></i></button>').join('')+'</div><div id=caption><div class=eyebrow></div><h2></h2><p></p></div><div class="row controls"><button id=previous aria-label="Previous chapter">◀</button><button id=toggle></button><button id=next aria-label="Next chapter">▶</button><div class=spacer></div><button id=source class=primary></button></div>'
const rail=[...$('filmRail').children]
let elapsed=0,then=performance.now(),frame=-100,done=false
function swap(i){
filmIndex=i;elapsed=0;done=false;frame=-100
let [label,head,copy,action,fn]=stories[i]
$('movie').setAttribute('aria-label',rooms[i])
$('who').innerHTML='<div>0'+(i+1)+' / 07</div>'+guild[i][0]+'<small>'+guild[i][1]+'</small>'
box.style.setProperty('--theme',guild[i][2]);portrait('face',i)
$('role').textContent=run.id+' · '+(run.finish?'Recorded':'Partial')
$('caption').children[0].textContent=label.toUpperCase()
$('caption').children[1].textContent=head;$('caption').children[2].textContent=copy
$('source').textContent=action;$('source').setAttribute('onclick',fn)
$('previous').disabled=i===0;$('next').disabled=i===6
rail.forEach((b,k)=>{b.firstChild.style.width=k<i?'100%':'0%';b.onclick=()=>swap(k)})
tone(i)
}
$('previous').onclick=()=>swap(Math.max(0,filmIndex-1))
$('next').onclick=()=>swap(Math.min(6,filmIndex+1))
$('toggle').onclick=()=>{if(done){swap(0);paused=false}else paused=!paused}
function render(now){
if(!$('movie'))return
if(!paused&&!document.hidden)elapsed+=Math.min(500,now-then)
then=now
if(elapsed>=6000){if(filmIndex<6){let extra=elapsed-6000;swap(filmIndex+1);elapsed=extra}else{paused=true;done=true}}
if(elapsed-frame>65||frame<0){paintRoom($('movie'),filmIndex,quiet?1:elapsed/1000);frame=elapsed}
$('toggle').textContent=done?'↻ Replay':paused?'▶ Play':'Ⅱ Pause'
rail[filmIndex].firstChild.style.width=Math.min(100,elapsed/60)+'%'
filmRequest=requestAnimationFrame(render)}
swap(index);render(then)
})
}
