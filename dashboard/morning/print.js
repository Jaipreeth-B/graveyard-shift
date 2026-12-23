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
function edition(){
const page=document.createElement('canvas');page.width=1400;page.height=1980
const g=page.getContext('2d'),s=summary(run),r=groups()[0],fact=run.events.filter(e=>e[1]==='report.fact_check').at(-1),parts=projects.map(p=>{let a=rows.filter(x=>x.repo===p);return [p,a.length,a.filter(x=>x.status==='proven').length,a.filter(x=>x.status==='refused').length]}).sort((a,b)=>b[1]-a[1])
const wine='#713747',brown='#392637',teal='#21685d'
const line=(...a)=>printLine(g,...a),rule=(y,h=3)=>{g.fillStyle=brown;g.fillRect(68,y,1264,h)}
g.fillStyle='#fff2d3';g.fillRect(0,0,1400,1980);g.strokeStyle=brown;g.lineWidth=4;g.strokeRect(33,33,1334,1914);g.lineWidth=1;g.strokeRect(41,41,1318,1898)
line('GRAVEYARD SHIFT    /    '+(run.finish?'RECORDED EDITION':'NOT FINISHED YET'),70,94,24)
line(new Date(start).toLocaleDateString('en-GB',{dateStyle:'medium',timeZone:'Asia/Kolkata'}),1328,94,25,'body',brown,600,'right');rule(114,5)
line('The Midnight Times',700,246,158,'pixel',brown,1250,'center')
rule(276,5);line('NISHA & THE MIDNIGHT GUILD    •    '+clock(start)+' – '+(run.finish?clock(end):'snapshot')+' IST    •    '+s.duration,700,318,24,'body',wine,1240,'center');rule(340)
g.imageSmoothingEnabled=false;g.drawImage(sceneImage(0),70,365,1260,462)
line(s.p+' proven, '+s.h+' turned down, '+s.u+' unfinished',700,930,86,'pixel',brown,1250,'center')
line(s.rate+' success  /  '+rows.length+' fixes tried  /  '+s.duration+'  /  '+s.errors+' crew errors',700,982,30,'body',teal,1230,'center')
rule(1014,4)
line('Around the village',70,1084,60,'pixel',wine)
line('First things first',735,1084,60,'pixel',wine)
g.fillStyle='#9b7962';g.fillRect(692,1040,2,580)
let projectRow=(v,y,color)=>v.forEach((x,i)=>line(x,[72,400,506,668][i],y,24,'body',color,[262,80,96,150][i],i?'right':'left'))
projectRow(['Project','Tried','Proven','Turned down'],1134,teal)
parts.slice(0,11).forEach((v,i)=>projectRow(v,1178+40*i,brown))
if(!parts.length)line('No fixes tried yet',72,1198,29)
if(parts.length>11)line('Top 11 projects',72,1615,22)
const text=(v,y,size=26,color=brown)=>line(v,735,y,size,'body',color,582)
text('01   /   How the night ended',1140,28,teal)
text(stopText(),1182)
text(!fact?'The report’s numbers weren’t checked':/^Fact-check PASS/.test(fact[2])?'The report’s numbers were checked and match':fact[2],1217)
if(run.team)text('Teamwork: '+(run.team.total?run.team.ready+' of '+run.team.total+' fixes passed':'checked')+(run.team.status==='watch'?', 1 warning':''),1252)
text('02   /   Turned down at the same spot',1322,28,teal)
text(r&&r[1].length>1?r[1].length+' fixes in '+r[1][0].repo:'Nothing was turned down twice',1364)
text(r&&r[1].length>1?r[0].slice(r[1][0].repo.length+3):'Open any fix to see its details',1402,24)
text('03   /   What to do next',1472,28,teal)
text(s.u?'Look at the '+s.u+' unfinished fixes':s.p?'Review the proven fixes':'Read the night’s log',1514)
text(count(run.warnings.length,'small note')+' about the records',1554)
text('Open “Saved” for your own list.',1594,24)
rule(1645)
line('Where the proof is',72,1715,57,'pixel',wine)
line('shift.json   •   done.json   •   log.jsonl',72,1766,27)
line('Open each fix-XX/state.json. Success = proven ÷ (proven + turned down).',72,1812,26)
line('Illustration by the guild.',72,1856,24)
rule(1880,4);line('FIX FAST. PROVE SLOW.     ✦     LOCAL MORNING EDITION',700,1924,25,'body',teal,1250,'center')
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
