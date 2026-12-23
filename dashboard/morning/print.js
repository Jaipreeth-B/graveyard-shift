// In-browser keepsakes. No uploads, no print service.
function downloadBytes(blob,suffix){
let a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=run.id+'-'+suffix;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
function downloadCanvas(id){$(id).toBlob(b=>downloadBytes(b,id+'.png'))}
function sceneImage(mode,pose=0){
let el=document.createElement('canvas');el.width=600;el.height=220
let old=c,sel=selected,f=focusRole,m=breeze,a=aim,oldEnd=ended
c=el.getContext('2d');focusRole=-1;breeze=aim=0;ended=false
try{
landscape(1.8,1)
if(mode===1){rect(0,0,600,220,'#14154b9c');oval(300,45,24,24,'#fff5cc');oval(309,40,20,20,'#595081');seed=44;for(let i=0;i<50;i++)star(rand(600),rand(68),cream)}
if(mode===2){rect(0,0,600,220,'#f65d8330');seed=67;for(let i=0;i<60;i++)rect(rand(600),rand(150),2,3,['#fff7b0','#83ffcf','#ff89b3'][i%3])}
order.forEach((j,i)=>{let x=105+i*65,y=185-(pose?Math.round(10*Math.abs(Math.cos(i))):0)
c.save();c.translate(x,y);c.scale(2,2);selected=pose?j:0;person(j,0,0,pose+i*.6,pose===1);c.restore()
rect(x-21,191,42,13,'#241d3df2');c.font='13px pixel';c.fillStyle=cream;c.textAlign='center';c.fillText(guild[j][0],x,201)})
}finally{c=old;focusRole=f;selected=sel;ended=oldEnd;breeze=m;aim=a}
return el}
function photo(){
show(6,'The guild portrait','<div class=row><select id=light aria-label="Photo lighting"><option>Sunrise</option><option>Moonlight</option><option>Festival</option></select><button id=pose>Change pose</button><button id=shutter class=primary>Take photo</button></div><div class=studio><canvas width=1800 height=1060 class=keepsake id=portraitCard></canvas><div id=countdown aria-live=polite></div></div>'+btn('Save portrait PNG ↓','downloadCanvas(&quot;portraitCard&quot;)')+'<small> Drawn picture, real numbers from this night.</small>',()=>{
let pose=0
function render(){
let g=$('portraitCard').getContext('2d'),s=summary(run)
g.imageSmoothingEnabled=false;g.fillStyle='#fff0ce';g.fillRect(0,0,1800,1060);g.fillStyle='#2a2240';g.fillRect(21,21,1758,1018);g.textAlign='center';g.font='86px pixel';g.fillStyle='#ffda89';g.fillText('Nisha & the Midnight Guild',900,112)
g.drawImage(sceneImage($('light').selectedIndex,pose),45,155,1710,627)
g.font='73px pixel';g.fillStyle='#a0efd1';g.fillText(s.p+' proven / '+s.h+' turned down / '+s.u+' unfinished / '+s.rate+' success',900,883,1650)
g.fillStyle=cream;g.font='35px body';g.fillText(new Date(start).toLocaleDateString('en-GB',{dateStyle:'medium',timeZone:'Asia/Kolkata'})+'   ·   '+s.duration+'   ·   '+(run.finish?'Recorded shift':'Not finished yet')+'   ·   Graveyard Shift',900,972,1650)}
$('pose').onclick=()=>{pose=1-pose;render()};$('light').onchange=render
$('shutter').onclick=()=>{clearInterval(timer);let n=quiet?0:3
function step(){if(n){$('countdown').textContent=n--;fx('tick');return}clearInterval(timer);$('countdown').textContent='';fx('snap');render();if(!quiet)$('portraitCard').animate([{filter:'brightness(1.7)'},{filter:'brightness(1)'}],430)}
if(n)timer=setInterval(step,740);step()}
render()})}
function printLine(g,s,x,y,size,style='body',color='#412b3c',w=1250,align='left'){
g.fillStyle=color;g.font=size+'px '+style;g.textAlign=align;g.fillText(String(s),x,y,w)}
// The front page leads with the most useful story the night can prove.
function leadStory(){
const s=summary(run),bugs=r=>r.proof.mutation?.survived||0
const caught=rows.filter(r=>r.status==='refused'&&bugs(r)&&r.proof.tests?.passing).sort((a,b)=>(b.proof.mutation.killed===0)-(a.proof.mutation.killed===0)||bugs(b)-bugs(a))[0]
const kill=run.events.find(e=>/drill\.kill|worker\.crash/.test(e[1])),back=kill&&run.events.find(e=>e[0]>kill[0]&&e[1]==='run.resumed')
if(kill&&back){const gap=Math.floor(back[0]/1000)-Math.floor(kill[0]/1000);return {art:'power',head:['The lights went out.','The work did not.'],
text:'At '+clock(kill[0])+(/kill/.test(kill[1])?' we pulled the plug on the crew on purpose. ':' the crew crashed. ')+gap+' seconds later Dhruva had them back, picking up '+back[3]+' from its last saved step. By the end of the night '+count(s.p,'fix','fixes')+' had been proven and '+s.h+' turned down.',
note:'From the log: '+clock(kill[0])+' and '+clock(back[0])+' IST',wanted:caught}}
if(caught){const m=caught.proof.mutation,all=m.killed===0;return {art:'bugs',bugs:Math.min(12,m.survived),head:[caught.proof.tests.passing.toLocaleString('en-US')+' tests passed.',(all?m.survived:m.survived+' of '+m.total)+(m.survived===1?' bug':' bugs')+' walked free.'],
text:caught.repo+'’s tests were all green. So Tarka planted '+m.total+' small bugs around '+caught.issue.file.split('/').pop()+', line '+caught.issue.line+', one at a time. '+(all?'Not one was noticed.':m.survived+' went unnoticed.')+' The fix may well be fine. We couldn’t prove it, so it stays off staging until someone writes a better test.',
note:'From '+caught.id+', turned down at '+clock(run.events.filter(e=>e[3]===caught.id).at(-1)?.[0]||end)+' IST',wanted:caught}}
if(s.p&&!s.h)return {art:'party',head:['A clean night.','Every fix proven.'],text:'The guild tried '+count(rows.length,'fix','fixes')+' and could prove all of them. The tests passed, the planted bugs were caught and SonarQube found no problem.',note:'From the shift record'}
return {art:'quiet',head:rows.length?['A careful night.',s.p+' proven, '+s.h+' turned down.']:['A quiet night.','Nothing was tried.'],text:rows.length?'The guild tried '+count(rows.length,'fix','fixes')+'. What it couldn’t prove, it turned down and wrote up for you.':'The crew clocked in, found nothing to try and clocked out.',note:'From the shift record'}}
function invader(x,y,k,col){['0100010','0011100','0111110','1101011','1111111','0101010','1000001'].forEach((row,j)=>[...row].forEach((v,i)=>{if(v==='1')rect(x+i*k,y+j*k,k,k,col)}))}
function leadArt(story){
if(story.art==='party'||story.art==='quiet')return sceneImage(story.art==='party'?2:0,story.art==='party'?1:0)
const el=document.createElement('canvas');el.width=600;el.height=220
const old=c,sel=selected,f=focusRole,m=breeze,a=aim,oldEnd=ended
c=el.getContext('2d');focusRole=selected=-1;breeze=aim=0;ended=false
const actor=(j,x,y,k=2.6)=>{c.save();c.translate(x,y);c.scale(k,k);person(j,0,0,.4);c.restore()}
try{
landscape(1.8,1);rect(0,0,600,220,story.art==='power'?'#0b0b33c9':'#14154ba8');seed=44;for(let i=0;i<50;i++)star(rand(600),rand(68),cream)
if(story.art==='power'){
c.fillStyle='#fff6b5';c.beginPath();c.moveTo(322,0);c.lineTo(286,62);c.lineTo(308,62);c.lineTo(276,124);c.lineTo(344,48);c.lineTo(318,48);c.lineTo(350,0);c.fill()
oval(212,150,66,52,'#ffd98a30');actor(5,212,196);[[1,92],[2,344],[3,424],[6,508]].forEach(([j,x])=>actor(j,x,198,2.1))}
else{oval(300,45,24,24,'#fff5cc');oval(309,40,20,20,'#595081')
oval(84,150,56,46,'#ffd98a26');actor(3,84,196)
rect(134,150,4,46,'#4a2f3b');rect(116,122,104,34,ink);rect(118,124,100,30,'#f2c98a');c.font='15px pixel';c.textAlign='center';c.fillStyle='#21685d';c.fillText('Tests passed',168,144)
for(let i=0;i<story.bugs;i++)invader(236+i*(348/story.bugs),166+(i%2?-11:4)-(i%3===1?5:0),story.bugs>9?3:4,['#c8a2ff','#ff9cb8','#9fd8ff'][i%3])}
}finally{c=old;focusRole=f;selected=sel;ended=oldEnd;breeze=m;aim=a}
return el}
function wrapLines(g,s,size,w,style='body'){
g.font=size+'px '+style;const out=[''];for(const word of s.split(' ')){const next=(out.at(-1)+' '+word).trim();if(g.measureText(next).width>w&&out.at(-1))out.push(word);else out[out.length-1]=next}
return out}
function edition(){
const page=document.createElement('canvas');page.width=1400;page.height=1980
const g=page.getContext('2d'),s=summary(run),story=leadStory(),fact=run.events.filter(e=>e[1]==='report.fact_check').at(-1),parts=projects.map(p=>{let a=rows.filter(x=>x.repo===p);return [p,a.length,a.filter(x=>x.status==='proven').length,a.filter(x=>x.status==='refused').length]}).sort((a,b)=>b[1]-a[1])
const wine='#713747',brown='#392637',teal='#21685d'
const line=(...a)=>printLine(g,...a),rule=(y,h=3)=>{g.fillStyle=brown;g.fillRect(68,y,1264,h)}
const block=(v,x,y,size,w,gap,color=brown)=>{const all=wrapLines(g,v,size,w);all.forEach((t,i)=>line(t,x,y+i*gap,size,'body',color,w));return y+all.length*gap}
g.fillStyle='#fff2d3';g.fillRect(0,0,1400,1980);g.strokeStyle=brown;g.lineWidth=4;g.strokeRect(33,33,1334,1914);g.lineWidth=1;g.strokeRect(41,41,1318,1898)
line('GRAVEYARD SHIFT    /    '+(run.finish?'RECORDED EDITION':'NOT FINISHED YET'),70,94,24)
line(new Date(start).toLocaleDateString('en-GB',{dateStyle:'medium',timeZone:'Asia/Kolkata'}),1328,94,25,'body',brown,600,'right');rule(114,5)
line('The Midnight Times',700,246,158,'pixel',brown,1250,'center')
rule(276,5);line(clock(start)+' – '+(run.finish?clock(end):'snapshot')+' IST    •    '+s.duration+'    •    Weather: '+(rows.length?s.rate+' clear, '+count(s.h,'small cloud'):'still'),700,318,25,'body',wine,1240,'center');rule(340)
line(story.head[0],700,448,104,'pixel',brown,1250,'center');line(story.head[1],700,556,104,'pixel',wine,1250,'center')
g.imageSmoothingEnabled=false;g.drawImage(leadArt(story),0,14,600,196,70,590,1260,412)
line(story.note+'. Illustration by the guild.',70,1036,22,'body',wine)
block(story.text,70,1092,35,1258,49)
rule(1276,4);g.fillStyle='#9b7962';g.fillRect(692,1300,2,440)
line('The score',70,1344,54,'pixel',wine)
line(s.p+' proven',72,1398,40,'pixel',teal,300);line(s.h+' turned down',330,1398,40,'pixel',wine,330)
line((s.u?s.u+' unfinished  /  ':'')+rows.length+' tried  /  '+s.rate+' success  /  '+count(s.errors,'crew error'),72,1434,23,'body',brown,590)
const projectRow=(v,y,color)=>v.forEach((x,i)=>line(x,[72,400,506,668][i],y,22,'body',color,[262,80,96,150][i],i?'right':'left'))
projectRow(['Project','Tried','Proven','Turned down'],1476,teal)
parts.slice(0,8).forEach((v,i)=>projectRow(v,1508+31*i,brown))
if(!parts.length)line('No fixes tried yet',72,1510,26)
if(parts.length>8)line('and '+(parts.length-8)+' more in the galaxy',72,1508+31*8,21)
const w=story.wanted,on=w?.proof.mutation.changedLine?.survived,left=on||w?.proof.mutation.survived
g.fillStyle='#f3d9a6';g.fillRect(735,1304,593,236);g.strokeStyle=brown;g.lineWidth=3;g.strokeRect(735,1304,593,236)
if(w){const old=c;c=g;invader(765,1364,17,'#7d4bb3');c=old
line('Wanted',910,1364,62,'pixel',wine,400)
line(left+(left===1?' bug':' bugs')+(on?' on the changed line':' our tests let through'),910,1406,27,'body',brown,400)
line(w.issue.file.split('/').pop()+', line '+w.issue.line,910,1442,27,'body',teal,400)
line('Seen strolling past '+w.proof.tests.passing.toLocaleString('en-US')+' tests.',910,1478,24,'body',brown,400);line('Reward: one good test.',910,1512,24,'body',brown,400)}
else{line('Lost and found',765,1372,54,'pixel',wine,530);line('Nothing lost. No planted bug got away.',765,1424,27,'body',brown,530)}
line('Your morning',735,1602,48,'pixel',wine)
const todo=[...[s.u&&'Look at the '+count(s.u,'unfinished fix','unfinished fixes')+'.',s.p&&'Review '+(s.p===1?'the proven fix':'the '+s.p+' proven fixes')+' on staging.',w&&'Write a test for '+w.issue.file.split('/').pop()+', line '+w.issue.line+'.'].filter(Boolean).slice(0,2),'Merge what you like. The crew never does.']
todo.forEach((t,i)=>{line(i+1+'.',735,1646+38*i,26,'body',teal);line(t,768,1646+38*i,26,'body',brown,556)})
rule(1762)
line('Where the proof is',72,1808,40,'pixel',wine)
line(stopText()+'.  '+(!fact?'The report’s numbers weren’t checked.':/^Fact-check PASS/.test(fact[2])?'The report’s numbers were checked and match.':fact[2])+(run.team?'  Teamwork: '+(run.team.total?run.team.ready+' of '+run.team.total:'checked')+(run.team.status==='watch'?', 1 warning.':'.'):''),72,1842,23,'body',brown,1256)
line('shift.json  •  done.json  •  log.jsonl  •  fix-XX/state.json.   Success = proven ÷ (proven + turned down).'+(run.warnings.length?'   '+count(run.warnings.length,'small note')+' about the records.':''),72,1870,22,'body',brown,1256)
rule(1888,4);line('FIX FAST. PROVE SLOW.     ✦     LOCAL MORNING EDITION',700,1928,25,'body',teal,1250,'center')
page.setAttribute('role','img');page.setAttribute('aria-label','The Midnight Times. '+story.head.join(' ')+' '+story.text)
return page}
function paper(){fx('paper');show(6,'The Midnight Times','<div class=row>'+btn('Download PDF ↓','exportPaper()','primary')+btn('Save PNG','downloadCanvas(&quot;edition&quot;)')+btn('See all the proof','vault()')+'</div><div id=press></div>',()=>{
let p=edition();p.id='edition';p.className='keepsake';$('press').append(p);p.onclick=()=>p.classList.toggle('zoom')})}
function exportPaper(){
const jpeg=Uint8Array.from(atob($('edition').toDataURL('image/jpeg',.95).split(',')[1]),ch=>ch.charCodeAt(0))
const chunks=[],offset=[0],enc=new TextEncoder();let length=0
function add(x){let bytes=typeof x==='string'?enc.encode(x):x;length+=bytes.length;chunks.push(bytes)}
function obj(s){offset.push(length);add((offset.length-1)+' 0 obj\n'+s+'\nendobj\n')}
add('%PDF-1.4\n%âãÏÓ\n')
obj('<< /Type /Catalog /Pages 2 0 R >>')
obj('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
obj('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Image 4 0 R >> >> /Contents 5 0 R >>')
offset.push(length);add('4 0 obj\n<< /Type /XObject /Subtype /Image /Width 1400 /Height 1980 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>\nstream\n');add(jpeg);add('\nendstream\nendobj\n')
const cmd='q 595 0 0 842 0 0 cm /Image Do Q\n'
obj('<< /Length '+cmd.length+' >>\nstream\n'+cmd+'endstream')
let table=length
add('xref\n0 6\n0000000000 65535 f \n'+offset.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+table+'\n%%EOF\n')
downloadBytes(new Blob(chunks,{type:'application/pdf'}),'midnight-times.pdf');fx('paper')
}
