function dialogue(r){
const a=r.proof.mutation||{},v=a.changedLine,peers=groups().find(g=>g[1].includes(r))?.[1]||[],tests=r.proof.tests?.passing
return [[1,'The project is '+r.repo+'. The issue is in '+(r.issue.file||r.id)+(r.issue.line?' at line '+r.issue.line:'')+'.'],
[2,r.surgeon.commit||r.surgeon.reused?(tests!=null?tests+' tests passed after the edit.':'The edit was saved, but no test count is here.'):'No edit was saved.'],
[3,v?.survived?'The tests missed '+v.survived+' planted bug'+(v.survived===1?'':'s')+' on the changed line.':v?.total===0?'No planted bug could be scored there.':v?.noCoverage?'No test ran the changed line.':a.score!=null?pct(a.score)+' of planted bugs were caught.':'No planted bug could be scored there.'],
[4,peers.length>1?peers.length+' fixes were turned down at the same spot.':'No other fix was turned down at the same spot.'],
[5,r.land.stagingCommit?'It was saved for review.':'It was not saved for review.'],
[6,'I filed it as '+plainStatus(r)+'. '+plainReason(r)],
[0,r.status==='proven'?'Ready for you to review.':r.status==='refused'?'We leave this one out.':'We still need to finish this one.']]}
function chatAt(i){
if(!rows.length)return show(0,'The guild table','No attempts recorded yet.')
if(i==null){i=rows.findIndex(r=>r.status==='refused'&&r.proof.mutation?.changedLine?.survived);if(i<0)i=0}
let r=rows[i],talk=dialogue(r)
show(0,'Around the guild table','<div class=row><select id=whichTalk aria-label="Attempt">'+rows.map((v,n)=>'<option '+(i===n?'selected':'')+'>'+esc(v.repo+' · '+v.id+' · '+plainStatus(v))+'</option>').join('')+'</select>'+btn('See the proof','receipt('+i+')')+'</div><p><small>Scripted lines based on the real record.</small></p><div id=talk></div><div class=row><button id=speak>Next speaker →</button><button id=allTalk>Hear everyone</button>'+pinButton(i)+'</div>',()=>{
$('whichTalk').onchange=()=>chatAt($('whichTalk').selectedIndex)
let n=0
function speak(){
if(n>=talk.length)return
let [j,line]=talk[n++],el=document.createElement('div');el.className='bubble';el.style.setProperty('--who',guild[j][2]);el.innerHTML='<canvas width=32 height=32 id="speaker'+j+'"></canvas><div><b>'+guild[j][0]+'</b><br>'+esc(line)+'</div>'
$('talk').append(el);portrait('speaker'+j,j);$('talk').scrollTop=$('talk').scrollHeight
$('speak').disabled=n===talk.length;$('speak').textContent=n<talk.length?'Next · '+guild[talk[n][0]][0]:'Everyone heard'}
$('speak').onclick=()=>{tone(talk[n][0]);speak()};$('allTalk').onclick=()=>{while(n<talk.length)speak();fx('paper')};speak()})}
// Quiz tests a review judgement. No interaction can change the recorded outcome.
function game(){
let choose=(s,test)=>s?.rows.find(test)
let tests=[r=>r.status==='refused'&&r.proof.mutation?.changedLine?.survived>0,r=>r.status==='proven'&&r.land.stagingCommit&&r.proof.mutation?.changedLine?.total>0&&!r.proof.mutation?.changedLine?.survived&&!r.proof.mutation?.changedLine?.noCoverage&&r.proof.sonar?.issueGone,r=>r.status==='refused'&&r.stage==='mutation'&&r.proof.mutation?.changedLine?.total===0]
let rounds=tests.map((fn,i)=>{let source=choose(run,fn)?run:archive;return {source,r:choose(source,fn),answer:[1,0,2][i]}}).filter(x=>x.r)
if(!rounds.length)return show(3,'Would you ship it?','No suitable cases in this export.')
show(3,'Would you ship it?','<div id=quiz></div>',()=>{
let n=0,correct=0
function turn(){
let {source,r,answer}=rounds[n],m=r.proof.mutation,d=m.changedLine
$('quiz').innerHTML='<div class=eyebrow>CASE '+(n+1)+' / '+rounds.length+(source===run?'':' · from an earlier night')+'</div><h3>'+esc(r.repo+' / '+r.id)+'</h3>'+esc(r.issue.message)+
'<div class="grid clues">'+[['Tests passed',r.proof.tests?.passing],['Planted bugs caught',m.testKills??m.killed],['Bugs on the changed line',d.total],['Missed there',d.survived],['Never tested',d.noCoverage],['SonarQube',r.proof.sonar?.gate]].map(([l,v])=>card('<em>'+esc(v)+'</em>'+l)).join('')+'</div><p>Approve if everything was caught. Hold if a planted bug got away. Investigate if no bug could be planted on the changed line.</p><div id=choices><button>Approve</button><button>Hold</button><button>Investigate</button></div><div id=explanation></div>'
Array.from($('choices').children).forEach((el,k)=>el.onclick=()=>{
for(let b of $('choices').children)b.disabled=true
if(k===answer){correct++;tone(5)}else fx('battle')
$('explanation').innerHTML=card('<b class="'+(k===answer?'good':'bad')+'">'+(k===answer?'Good call.':'Look at the direct evidence.')+'</b> '+['This one was proven.','The tests missed a planted bug on the changed line.','No planted bug could be scored there, so nobody can be sure.'][answer]+'<p>The crew said: '+esc(plainStatus(r)+'. '+plainReason(r))+'</p>'+tech(json([r.issue,r.proof.mutation,r.land])))+'<button class=primary id=advance>'+(n+1===rounds.length?'Collect badge':'Next case →')+'</button>'
$('advance').onclick=()=>{n++;if(n<rounds.length)turn();else badge(correct,n,rounds)}
$('advance').scrollIntoView({block:'nearest'})})
box.scrollTop=0}
turn()})}
function badge(correct,n,rounds){
fx('win')
$('quiz').innerHTML='<center><h3>Welcome, eighth guild member!</h3><input maxlength=22 aria-label="Badge name" id=badgeName value="Mohana"><canvas class=keepsake id=badge width=900 height=480></canvas>'+btn('Download badge ↓','downloadCanvas(&quot;badge&quot;)','primary')+btn('Play again','game()')+'</center>'+tech('<b>Case sources</b>'+json(rounds.map(a=>a.source.id+'/'+a.r.id)))
function render(){
const g=$('badge').getContext('2d')
g.fillStyle='#211c3b';g.fillRect(0,0,900,480);g.strokeStyle='#ffd487';g.lineWidth=4;g.strokeRect(18,18,864,444);g.strokeRect(26,26,848,428)
g.textAlign='center';g.font='38px pixel';g.fillStyle=cream;g.fillText('✦   THE MIDNIGHT GUILD   ✦',450,84)
c=g;c.save();c.translate(450,245);c.scale(4.5,4.5);person(3,0,0,1);c.restore();c=ctx
g.font='70px pixel';g.fillStyle='#91e7d1';g.fillText($('badgeName').value||'Guild guest',450,315,800);g.font='40px pixel';g.fillStyle=cream;g.fillText('Guild reviewer    ·    '+correct+' / '+n+' cases',450,372);g.font='21px body';g.fillText('Would you ship it?   /   Graveyard Shift',450,420)
}
$('badgeName').oninput=render;render();box.scrollTop=0}
