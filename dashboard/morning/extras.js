function dialogue(r){
const a=r.proof.mutation||{},v=a.changedLine,peers=groups().find(g=>g[1].includes(r))?.[1]||[]
return [[1,'My map points to '+r.repo+' · '+(r.issue.file||r.id)+(r.issue.line?' at line '+r.issue.line:'')+'.'],
[2,r.surgeon.reused?'I reused an existing edit.':r.surgeon.commit?'Here’s my patch, '+r.surgeon.commit.slice(0,9)+'. '+(r.proof.tests?.passing!=null?r.proof.tests.passing+' tests passed.':'Check the test record before deciding.'):'There’s no candidate commit in this record.'],
[3,v?.survived?'Wait! '+v.survived+' planted faults survived on the changed line.':v?.total===0?'I couldn’t score a single mutation on the edited line.':v?.noCoverage?'At least one direct mutation had no coverage.':a.score!=null?'I measured '+pct(a.score)+' for the mutation range. The other gates matter too.':'No mutation score here. Let’s check where the attempt ended.'],
[4,peers.length>1?'I counted '+peers.length+' holds at this range. Worth investigating together.':'I found no repeated refusal group for this attempt.'],
[5,r.land.stagingCommit?'Staging recorded '+r.land.stagingCommit.slice(0,9)+'.':'No staging commit appears in my copy of the receipt.'],
[6,'I filed '+r.id+' as '+r.status+'. '+r.reason.slice(0,175)],
[0,r.status==='proven'?'Ready for human review. Check the original policy and diff.':r.status==='refused'?'Keep the hold. Review the reason before another attempt.':'Let’s resolve the unfinished work before drawing conclusions.']]}
function chatAt(i){
if(!rows.length)return show(0,'The guild table','No attempts recorded yet.')
if(i==null){i=rows.findIndex(r=>r.status==='refused'&&r.proof.mutation?.changedLine?.survived);if(i<0)i=0}
let r=rows[i],talk=dialogue(r)
show(0,'Around the guild table','<div class=row><select id=whichTalk aria-label="Attempt">'+rows.map((v,n)=>'<option '+(i===n?'selected':'')+'>'+esc(v.repo+' · '+v.id+' · '+v.status)+'</option>').join('')+'</select>'+btn('Receipt','receipt('+i+')')+'</div><p><small>Illustrated dialogue based on this receipt. These are scripted lines, not agent transcripts.</small></p><div id=talk></div><div class=row><button id=speak>Next speaker →</button><button id=allTalk>Hear everyone</button>'+pinButton(i)+'</div>',()=>{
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
$('quiz').innerHTML='<div class=eyebrow>CASE '+(n+1)+' / '+rounds.length+'　'+esc(source.id)+' '+(source===run?'· Selected shift':'· Historical example')+'</div><h3>'+esc(r.repo+' / '+r.id)+'</h3>'+esc(r.issue.message)+
'<div class="grid clues">'+[['Tests passed',r.proof.tests?.passing],['Mutation score',pct(m.score)],['Direct mutations',d.total],['Direct survivors',d.survived],['Uncovered direct',d.noCoverage],['Sonar gate',r.proof.sonar?.gate]].map(([l,v])=>card('<em>'+esc(v)+'</em>'+l)).join('')+'</div><p>Choose the most specific review action. Investigate when no direct mutations could be scored. Hold when a planted fault escaped. Approval means staging review only.</p><div id=choices><button>Approve</button><button>Hold</button><button>Investigate</button></div><div id=explanation></div>'
Array.from($('choices').children).forEach((el,k)=>el.onclick=()=>{
for(let b of $('choices').children)b.disabled=true
if(k===answer){correct++;tone(5)}else fx('battle')
$('explanation').innerHTML=card('<b class="'+(k===answer?'good':'bad')+'">'+(k===answer?'Good call.':'Look at the direct evidence.')+'</b> '+['The change was proven under the recorded rules.','A direct mutation survived.','No direct mutations were scored. Investigate testability and keep the refusal.'][answer]+'<p>Recorded verdict · '+esc(r.status)+' / '+esc(r.reason)+'</p>'+info('Check this receipt',json([r.issue,r.proof.mutation,r.land])))+'<button class=primary id=advance>'+(n+1===rounds.length?'Collect badge':'Next case →')+'</button>'
$('advance').onclick=()=>{n++;if(n<rounds.length)turn();else badge(correct,n,rounds)}
$('advance').scrollIntoView({block:'nearest'})})
box.scrollTop=0}
turn()})}
function badge(correct,n,rounds){
fx('win')
$('quiz').innerHTML='<center><h3>Welcome, eighth guild member!</h3><input maxlength=22 aria-label="Badge name" id=badgeName value="Mohana"><canvas class=keepsake id=badge width=900 height=480></canvas>'+btn('Download badge ↓','downloadCanvas(&quot;badge&quot;)','primary')+btn('Play again','game()')+'</center>'+info('Case sources',json(rounds.map(a=>a.source.id+'/'+a.r.id)))
function render(){
const g=$('badge').getContext('2d')
g.fillStyle='#211c3b';g.fillRect(0,0,900,480);g.strokeStyle='#ffd487';g.lineWidth=4;g.strokeRect(18,18,864,444);g.strokeRect(26,26,848,428)
g.textAlign='center';g.font='38px pixel';g.fillStyle=cream;g.fillText('✦   THE MIDNIGHT GUILD   ✦',450,84)
c=g;c.save();c.translate(450,245);c.scale(4.5,4.5);person(3,0,0,1);c.restore();c=ctx
g.font='70px pixel';g.fillStyle='#91e7d1';g.fillText($('badgeName').value||'Guild guest',450,315,800);g.font='40px pixel';g.fillStyle=cream;g.fillText('Guild reviewer    ·    '+correct+' / '+n+' cases',450,372);g.font='21px body';g.fillText('Would you ship it?   /   Graveyard Shift',450,420)
}
$('badgeName').oninput=render;render();box.scrollTop=0}
