const guild=[
['Nisha','Night lead','Night','#d9baff','I kept the night watch while you slept. Come see how we handled 175 attempts before sunrise.','Replay shift',()=>replay(0),'One more cup of moonlight, please! Tap replay and I’ll walk you through the night.',()=>evidence()],
['Tara','Scout','Star','#6affd5','Five projects in my telescope! Pick a project to see which fixes made it through.','Explore projects',()=>{go(0);$('#repos').scrollIntoView({block:'center'})},'I spy a tiny patch in Validator.js. All three faults on the edited line were caught!',()=>caseFile(1)],
['Smriti','Adaptive scout','Memory','#cb9bff','I keep a notebook of past results. Try my later simulation to see how memory could change the queue.','Try simulator',simulate,'My crystals remember patterns. A stricter threshold can delay good patches too.',audit],
['Taksha','Surgeon','Carpenter','#ffad65','Tap, tap, done! Tirion patched Validator.js on attempt 1. All 323 tests passed. Let’s inspect the result.','Inspect fix 1',()=>caseFile(1),'My hammer makes patches. Only a human gets to approve them!',()=>caseFile(1)],
['Tarka','Prover','Reasoning','#8bcfff','Hmm. ExcelJS passed 1,078 tests, but one planted fault survived. Would you trust fix 144?','Judge fix 144',()=>replay(4),'A clue! A comment between two digits. Can you make 42 turn into 4?',()=>caseFile(144)],
['Usha','Chronicler','Dawn','#ff9cbb','Morning mail! 69 staged for review, 104 held and 2 interrupted. A later audit flagged 37 staged changes.','Read audit',audit,'I saved the morning to-do list. Start with the grouped actions.',()=>go(2)],
['Dhruva','Supervisor','Pole Star','#84acff','We tested a crash on fix 40. Omega resumed at proof, skipped the completed patch and held the change.','Replay restart',()=>replay(2),'Still here. Two other attempts ran out of retries. I kept both records.',()=>caseFile(40)]
]

function caseFile(n){go(1);clearFilters();query.value='fix-'+String(n).padStart(2,'0');render();proof(rows.findIndex(r=>Number(r[0].split('-')[1])===n))}
let who=0,pulse=-2000,alt=false
$('#party').innerHTML=guild.map(([name,role,,tone],i)=>'<button onclick="choose('+i+')" style="--tone:'+tone+'"><canvas width="52" height="52"></canvas><b>'+name+'</b><small>'+role+'</small></button>').join('')
function modes(s){$('#guild').hidden=!s;$('#storyMode').setAttribute('aria-pressed',s);$('#engMode').setAttribute('aria-pressed',!s)}
function story(){if(dialog.open)dialog.close();modes(true);$('#home').hidden=$('#list').hidden=true;window.scrollTo(0,0);paintGuild(performance.now())}
function greet(){alt=!alt;choose(who,true)}
function choose(i,pet=false){
if(!pet)alt=false
if(document.readyState!=="loading"&&!pet)$("#guild").classList.add("details")
who=i;const [name,role,meaning,tone,line,action,fn,extra,record]=guild[i]
$('#speaker').textContent=name+' ('+meaning+') · '+role;$('#speaker').style.color=tone
$('#words').textContent=alt?extra:line;$('#quest').textContent=alt&&i===4?'Try the lab':action;$('#quest').onclick=alt&&i===4?()=>lab():fn
$('#record').onclick=()=>{if(i===2)go(0);record()}
$('#buddy').setAttribute('aria-label','Chat with '+name);$('#buddy').title='Chat with '+name
all('#party button').forEach((b,j)=>b.setAttribute('aria-pressed',j===i))
pulse=performance.now();beep(440+i*65);paintGuild(pulse)
if(!pet&&$('#guild').classList.contains('details'))$('.village').scrollIntoView()
}
function portrait(el,i,time,active,mood={}){
const c=el.getContext('2d'),tone=guild[i][3],dark='#201537',white='#fff9ed',gold='#ffdc75',wave=Math.sin(time*3+i),dy=Math.round(wave*1.6),blink=(time+i*.53)%4>3.82
c.clearRect(0,0,52,52)
const r=(x,y,w,h,k=dark)=>rect(c,x,y,w,h,k),box=(x,y,w,h,k)=>{r(x-1,y-1,w+2,h+2);r(x,y,w,h,k)},star=(x,y,k)=>{r(x-2,y,5,1,k);r(x,y-2,1,5,k);r(x-1,y-1,3,3,k);r(x,y,1,1,white)}
r(13,45,26,2,'#170f3499');r(17,44,18,4,'#170f3477')
c.save();c.translate(0,dy-(active?3:0)+(mood.listen?Math.round(Math.sin(mood.beat*2)):0))
for(let j=0;j<30;j++){let d=[8,5,3,2,1,1][j]??0
let x=11+d,y=12+j,w=30-d*2
r(x-1,y,w+2,1);if(j>0)r(x+1,y,w-2,1,j>24?tone:white)}
for(let x of [13,23,33]){r(x,42,7,2);r(x,40,7,2,tone)}
r(13,26,5,3,'#ffadc0');r(34,26,5,3,'#ffadc0')
for(let x of [18,30]){r(x,blink?25:21,4,blink?1:6);if(!blink)r(x,21,2,2,white)}
if(mood.talk&&Math.sin(time*15)>.1){r(24,27,4,4);r(25,29,2,2,'#ff98b8')}
else if(mood.working&&i===4){r(24,28,4,1);r(27,27,1,1)}
else if(mood.greeting){r(23,27,6,2);r(24,29,4,1,'#ff7796')}
else r(24,28,4,1);if(i!==4&&i!==6){r(23,27,1,1);r(28,27,1,1)}
box(12,32,28,3,tone);r(15,32,19,1,white)
box(8,32+dy,6,5,white);box(38,32-dy,6,5,white)
switch(i){
case 0:
box(11,10,30,4,'#a180f2');box(15,8,22,3,tone);r(14,13,24,2,white)
for(let x of [7,39]){box(x,18,6,11,'#9060d6');r(x+1,19,3,7,tone);star(x+3,23,white)}
box(15,32,21,10,'#7462bc');star(25,37,tone);box(13,42,25,1,tone);box(40,37,6,6,'#ffac88');r(42,32+dy,2,3,white);break
case 1:
box(12,12,26,4,'#39b49e');star(36,13,gold);star(42,8+dy,gold)
for(let j=0;j<4;j++)box(22+j*5,33-j*2+dy,6,4+j,j%2?tone:gold);break
case 2:
for(let x of [14,26]){box(x,19,11,10,'#6b4999');r(x+1,20,9,8,white);r(x+4,23,3,blink?1:4);r(x+2,21,2,2,tone)}
for(let j=0;j<3;j++){let x=18+j*8,y=7+Math.abs(1-j)*4-dy;r(x,y,3,8,tone);r(x-1,y+2,5,4,'#9755ed');r(x,y+1,1,3,white)}
box(16,33,10,8,'#ffdfaa');box(27,33,10,8,white);r(30,34,2,8,tone);break
case 3:
box(11,13,30,3,'#804155');for(let x of [14,28]){box(x,10,10,7,tone);r(x+2,11,6,5,'#513752');r(x+3,11,2,3,white)}
box(40,24+dy*2,3,14,'#b06b43');box(36,20+dy*2,11,6,'#9baacd');r(36,20+dy*2,11,2,white);star(46,35,gold);break
case 4:
box(15,8,22,7,'#4869ae');box(10,14,32,3,tone);r(23,8,2,6,white)
r(17,19,4,1);r(21,20,2,1);box(29,20,8,8,gold);r(30,21,6,6,white);r(31,22,3,4);r(36,28,1,7,gold)
box(37,29+dy,8,8,tone);r(39,30+dy,3,3,white);box(43,37+dy,3,6,'#ac704a');break
case 5:
for(let j=-2;j<=2;j++)box(24+j*6,7+Math.abs(j)*2,4,9-Math.abs(j)*2,gold)
box(13,15,26,2,tone);star(26,13+dy,white);box(17,33,17,9,'#ffe2a4');r(17,37,17,2,'#be526c')
for(let j=0;j<6;j++)r(35+j,37-j*2+dy,4,3,tone);break
case 6:
box(12,12,28,4,'#39499b');star(26,12,gold);star(26,5+dy,white)
box(26,30,16,10,'#334c9a');for(let j=0;j<6;j++)r(26+j,40+j,16-j*2,1,tone);star(34,36+dy,gold)
}
if(mood.greeting){box(4+Math.round(Math.sin(time*14)*2),26,6,6,white);r(5,28,3,2,tone)}
if(active){star(5,15+dy,gold);star(46,11-dy,tone);r(24,3,5,2,'#ff749d');r(25,5,3,2,'#ff749d')}
c.restore()
}
function village(t){
const c=$('#night').getContext('2d'),r=(...a)=>rect(c,...a),dawn=who===5
let seed=21,rand=()=> (seed=seed*16807%2147483647)/2147483647
for(let y=0;y<85;y+=4)r(0,y,240,4,'hsl('+(dawn?310+y:248+y*.45)+' 51% '+(dawn?43+y*.45:19+y*.42)+'%)')
for(let j=0;j<95;j++){let x=rand()*240,y=rand()*60,k=Math.sin(t*2+j)>.3?'#ffedb2':'#ae97e0';r(x,y,1,1,k);if(j%10===0){r(x-1,y,3,1,k);r(x,y-1,1,3,k)}}
for(let j=-14;j<=14;j++){let w=Math.round(Math.sqrt(202-j*j));for(let dx=-w;dx<w;dx++)if(dawn||(dx-6)**2+(j+4)**2>196)r(195+dx,24+j,1,1,'#ffefa4')}
for(let layer=0;layer<3;layer++)for(let x=0;x<240;x+=3){let y=59+layer*12+Math.sin(x*.07+layer)*8+rand()*4;r(x,y,3,100,['#634794','#493879','#262151'][layer])}
for(let j=0;j<52;j++){let x=rand()*240,y=67+rand()*22;for(let k=0;k<18;k++)r(x-Math.floor(k/4),y+k,1+2*Math.floor(k/4),1,'#201e47')}
r(0,88,240,36,'#373266')
for(let j=0;j<36;j++){let x=153+Math.sin(j*.13)*12;r(x-j*.75,88+j,11+j*1.6,1,'#85649a')}
for(let j=0;j<360;j++){let x=rand()*240,y=90+rand()*34;r(x,y,rand()*4+1,1,j%2?'#a990df55':'#17133e66');if(j%10===1){r(x,y-2,1,3,'#71c7ab');r(x-1,y-3,3,2,j%3?'#fa96c2':'#ffce75')}}
for(let x of [78,199]){
let y=x===78?61:66
r(x,y,35,29,'#231939');r(x+2,y,31,27,'#985272');r(x+24,y-13,6,14,'#45244f')
for(let j=0;j<4;j++)r(x+25+Math.sin(t+j)*3,y-16-j*5,4+j,3,'#ffcede44')
for(let j=0;j<12;j++){r(x+15-j*2,y-17+j*2,6+4*j,3,'#29183c');r(x+16-j*2,y-16+j*2,4+4*j,2,j%3?'#bf496b':'#f27978')}
r(x+13,y+12,10,17,'#45244f')
for(let a of [4,25]){r(x+a-1,y+11,9,11,'#512446');r(x+a,y+12,7,9,'#ffbf61');r(x+a+3,y+12,1,9,'#a34850');r(x+a,y+16,7,1,'#a34850')}
}
for(let j=0;j<16;j++)r(75+rand()*164,72+rand()*45+Math.sin(t+j)*3,1,1,'#fffaaa')
}
function paintGuild(ms){
let t=reduce.matches?0:ms/1000,active=t>0&&ms-pulse<950
village(t);portrait($('#buddy canvas'),who,t,active)
all('#party canvas').forEach((e,i)=>portrait(e,i,t,active&&i===who))
}
function narrator(n){
const i=[0,3,6,1,4,2,5][n]
const el=$('#narrator')
el.dataset.person=i
el.setAttribute('aria-label',guild[i][0])
portrait(el,i,0,false)
}
setInterval(()=>{
if(document.hidden||reduce.matches)return
const ms=performance.now()
if(dialog.open){const el=$('#narrator');if(el)portrait(el,+el.dataset.person,ms/1000,false)}
else if(!$('#guild').hidden)paintGuild(ms)
},90)
choose(0);story()
