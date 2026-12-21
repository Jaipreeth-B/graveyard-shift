const seconds=s=>s.split(':').reduce((n,x)=>n*60+ +x,0)
const jobs=rows.map((r,i)=>({r,i,start:seconds(times[r[0]][0]),end:seconds(times[r[0]][1])})).sort((a,b)=>a.end-b.end)
const chapters=[
[0,0,'Clock in','The village wakes up','Nisha opens five project queues. Tap a moving character to discover their job, or follow the gold arrow through the night.'],
[1,3,'First patch','The first patch is staged','Validator.js passed 323 tests and caught all three faults on the edited line. Taksha sends the patch for human review.'],
[40,6,'Restart','A crash in the watchtower','A planned shutdown interrupted proof. Omega resumed from its checkpoint without repeating the patch. Fix 40 was held.'],
[83,1,'Missing report','A report goes missing','Stryker returned no readable report after a retry. The crew recorded the failure and kept working through the queue.'],
[144,4,'Your call','Would you stage fix 144?','ExcelJS passed 1,078 tests. Nine of ten planted faults were caught, but one survived on the edited line. Choose a verdict to continue.'],
[166,2,'Retry limit','The second interruption','Tirion exhausted its retry on Day.js before proof began. This was the second execution failure. Both attempts remain in the report.'],
[175,5,'Handover','Usha delivers the morning report','69 staged for review, 104 held for verification and 2 execution failures. A later audit flagged 37 staged changes for another look.']]
const points=chapters.map(([n])=>n?jobs.find(j=>Number(j.r[0].slice(4))===n).end:seconds('16:23:37'))
let position=0,speed=1,playing=!reduce.matches,verdict='',current=-1,previous=performance.now()
const visited=new Set()
const activities=['Queueing','Scouting','Indexing','Patching','Testing','Writing','Saving']
const duties=['Watch','Scout','Remember','Patch','Verify','Report','Recover']
$('#actors').innerHTML=guild.map(([name,role,,color],i)=>'<button class="actor" style="--tone:'+color+'" onclick="visit('+i+')" aria-label="'+name+' · '+role+'" title="'+role+'"><canvas width="52" height="52"></canvas><em></em><span>'+name+'</span></button>').join('')
const cast=all('.actor')
$('#chapters').innerHTML=chapters.map((c,i)=>'<button onclick="seek('+i*140+')">'+c[2]+'</button>').join('')
function visit(i){
playing=false;refreshGame()
visited.add(i);cast[i].classList.add('visited')
$('#stamps').textContent=visited.size===7?'★ Guild complete · 7/7':'★ Meet the crew · '+visited.size+'/7'
beep(440+i*65)
openBox(guild[i][0]+' · '+guild[i][1],'<div class="stage"><canvas width="52" height="52" id="visitor" style="width:116px;height:116px"></canvas><h3>'+duties[i]+'</h3>'+guild[i][4]+'</div><div class="tabs"><button class="btn primary" id="doJob">'+guild[i][5]+'</button><button class="btn" onclick="dialog.close();if(position<840)toggleReplay()">Back to village</button></div>')
portrait($('#visitor'),i,0,false);$('#doJob').onclick=guild[i][6]
}
function toggleReplay(){if(position===840){position=0;verdict='';playing=true}else playing=!playing;refreshGame();drawMap()}
function seek(n){if(n>=560&&n<700&&!verdict)n=560;position=Math.min(840,Math.max(0,n));playing=false;refreshGame();drawMap()}
function seekChapter(d){seek((current+d)*140)}
function decide(hold){verdict=hold?'You matched Tarka!':'Tarka held it.';current=-1;playing=true;beep(hold?850:350);refreshGame();drawMap()}
function refreshGame(){
const ch=Math.floor(position/140),[num,person,,title,desc]=chapters[ch],locked=ch===4&&!verdict
if(locked||ch===6)playing=false
$('#play').textContent=ch===6?'↻ Replay':locked?'Your call':playing?'Ⅱ Pause':'▶ Play'
$('#play').disabled=locked
$('#scrub').value=position
const now=locked?points[4]-1:Math.floor(points[ch]+((points[ch+1]??points[ch])-points[ch])*(position%140)/140)
const done=jobs.filter(j=>j.end<=now)
$('#localTime').textContent=new Date(now*1000).toISOString().slice(11,16)+' IST'
$('#counts').innerHTML=[1,2,3].map(i=>'<span style="color:'+colors[i]+'">'+done.filter(j=>idx(j.r)===i).length+' '+['','staged','held','failed'][i]+'</span>').join(' · ')
$('#scrub').setAttribute('aria-valuetext',$('#localTime').textContent+' · '+done.length+' attempts')
if(ch===current)return
current=ch
cast.forEach((b,i)=>b.classList.toggle('focus',i===person))
all('#chapters button').forEach((b,i)=>b.setAttribute('aria-current',i===ch))
$('#chapter').textContent='Chapter '+(ch+1)+' / 7 · '+guild[person][0]+(num?' · Fix '+num:'')
$('#eventTitle').textContent=ch===4&&verdict?verdict:title
$('#eventText').textContent=ch===4&&verdict?'Only three of four faults on the edited line were caught. The crew held the patch before SonarQube ran. Your choice leaves the recorded result unchanged.':desc
$('#choices').innerHTML=locked?'<button class="btn" onclick="decide(false)">Stage it</button><button class="btn primary" onclick="decide(true)">Hold it</button>':ch===6?'<button class="btn primary" onclick="go(0)">Open report ↗</button><button class="btn" onclick="audit()">Audit</button>':ch===0?'<button class="btn" onclick="visit(0)">Meet Nisha</button>':'<button class="btn" onclick="caseFile('+num+')">Inspect #'+num+' ↗</button>'
}
function drawMap(){
const mobile=matchMedia('(max-width:680px)').matches,W=mobile?200:400,H=mobile?216:154,el=$('#scene'),c=el.getContext('2d')
if(el.width!==W){el.width=W;el.height=H}
let seed=17,rand=()=> (seed=seed*16807%2147483647)/2147483647
const r=(...a)=>rect(c,...a),t=reduce.matches?0:position/10,k='#201939',light='#ffdf8d'
const places=mobile?[[91,126],[30,77],[99,75],[34,178],[166,74],[167,132],[133,182]]:[[200,115],[51,70],[142,64],[102,119],[251,64],[345,71],[297,119]]
const sunrise=Math.max(0,(position-730)/110),dusk=Math.max(0,1-position/350)
for(let j=0;j<61;j+=3)r(0,j,W,3,'hsl('+(244+j*.8+sunrise*53+dusk*19)+' 57% '+(16+j*.65+sunrise*24+dusk*6)+'%)')
for(let i=0;i<W/3;i++){let x=rand()*W,y=rand()*41;r(x,y,1,1,Math.sin(i+t)>.4?light:'#b197e0');if(i%11===0){r(x-1,y,3,1,light);r(x,y-1,1,3,light)}}
let mx=W*(.32+.4*position/840),my=21-7*Math.sin(position/840*Math.PI)
for(let j=-10;j<=10;j++)for(let a=-10;a<=10;a++)if(a*a+j*j<=100&&(sunrise>.6||(a-5)**2+(j+3)**2>100))r(mx+a,my+j,1,1,light)
for(let l=0;l<3;l++)for(let x=0;x<W;x+=2)r(x,36+l*7+Math.sin(x*.07+l)*6+rand()*3,2,H,['#69488d','#493874','#262345'][l])
function pine(x,y,h){r(x-1,y-6,3,7,k);for(let j=0;j<h;j++){let a=Math.floor(j*.24+(j%7)*.5);r(x-a,y-h+j-3,2*a+1,1,j%7===0?'#407579':'#163548');r(x-a,y-h+j-3,a,1,'#285265')}}
for(let x=0;x<W;x+=5)pine(x,54+rand()*10,14+rand()*19)
r(0,58,W,H,'#28435c')
for(let j=0;j<750;j++)r(rand()*W,59+rand()*(H-59),rand()*6,2,j%2?'#30556b':'#223953')
function road(a,b){for(let j=0;j<=100;j++){let x=a[0]+(b[0]-a[0])*j/100,y=a[1]+(b[1]-a[1])*j/100;r(x-6,y-4,13,10,'#755572');r(x-6,y-4,13,8,'#96708a')}}
for(let i of [1,2,3,4,5,6])road(places[0],places[i])
for(let [a,b] of [[1,3],[2,4],[3,6],[5,4],[1,2],[6,5],[3,2]])road(places[a],places[b])
for(let j=0;j<180;j++){let x=rand()*W,y=62+rand()*(H-62);r(x,y,2,2,'#3c7778');if(j%3===0)r(x,y-1,2,1,j%2?'#ffa29f':light)}
for(let x of [4,W-5])for(let y=80;y<H+10;y+=23)pine(x,y,24)
for(let [i,[x,y]] of places.entries()){
let tone=guild[i][3],side=i%2?1:-1
x+=side*(mobile?9:15);y-=5
r(x-17,y-1,35,4,'#19223d');r(x-15,y-20,31,21,k);r(x-13,y-18,27,17,'#714968')
r(x+7,y-30,5,12,k)
for(let n=0;n<3;n++)r(x+8+Math.sin(t+n)*2,y-33-n*4,3+n,2,'#ffdef15c')
for(let j=0;j<10;j++){r(x-2-j*2,y-36+j*2,5+j*4,3,k);r(x-1-j*2,y-35+j*2,3+j*4,2,j%3?'#584476':tone)}
r(x-4,y-13,9,13,k);r(x-2,y-11,5,11,'#512e53');r(x+1,y-6,1,1,light)
for(let a of [-11,6]){r(x+a-1,y-13,8,9,k);r(x+a,y-12,6,7,light);r(x+a+2,y-12,1,7,'#b05a58');r(x+a,y-9,6,1,'#b05a58')}
r(x-5,y-27,11,10,k);r(x-4,y-26,9,8,tone)
const glyph=['0111010001101011000101110','0010000100111110010000100','0010001110111110111000100','1111001110001000010000100','0000100010101000100000000','1111111011101011000111111','1111110101100010111000100'][i]
;[...glyph].forEach((v,n)=>{if(v==='1')r(x-2+n%5,y-25+Math.floor(n/5),1,1,k)})
}
for(let i=0;i<34;i++){let x=rand()*W+Math.sin(t+i)*3,y=55+rand()*(H-55)+Math.cos(t+i)*3;r(x,y,1,1,light);r(x-1,y-1,3,3,'#ffff9944')}
const scene=meeting(places,mobile)
cast.forEach((b,i)=>{
const {x,y,walking,working,partner,flip,step,hop,beat,talk,tilt,phase}=scene.actors[i]
const greeting=b.matches(':hover,:focus-visible')&&!reduce.matches
b.dataset.activity=phase
b.style.left=x/W*100+'%';b.style.top=(y-hop)/H*100+'%'
b.style.zIndex=String(Math.round(y))
b.firstChild.style.transform='scaleX('+(flip?-1:1)+') rotate('+(reduce.matches?0:tilt)+'deg)'
portrait(b.firstChild,i,t,greeting,{talk,working,greeting,beat,listen:partner&&!talk&&!walking})
const tool=b.firstChild.getContext('2d'),color=guild[i][3]
if(walking){
for(const side of [-1,1]){
const foot=side*step>0?2:0
rect(tool,22+side*8,42+foot,7,4,'#201537')
rect(tool,23+side*8,42+foot,5,3,color)
}
r(x-3,y+2,2,1,'#e3b5b0')
}else if(working)jobEffect(tool,i,beat,color)
if(partner&&!walking&&scene.u<.63){let px=x+10,py=y-hop-15;r(px-2,py,5,1,color);r(px,py-2,1,5,light)}
})
const parcel=$('#parcel')
if(parcel.width!==W){parcel.width=W;parcel.height=H}
const ctx=parcel.getContext('2d')
ctx.clearRect(0,0,W,H)
if(position<840)delivery(scene,(...args)=>rect(ctx,...args))
}
// A villager walks to a nearby work spot, performs a task and returns.
// The replay position drives each schedule so pause and rewind stay deterministic.
function routine(i,scene,mobile,t){
const [homeX,homeY]=scene.points[i],partner=i===scene.first||i===scene.second
const n=Math.min(11,Math.floor(position/70)),station=stations[n].indexOf(i)
const [dx,dy]=(mobile?
 [[-37,-5],[8,35],[-2,30],[32,7],[0,26],[-32,5],[-28,-4]]:
 [[-24,6],[-24,11],[31,5],[-30,3],[29,3],[27,6],[31,7]])[station]
const u=scene.u,variant=(n*5+i*3)%7
const start=.015+.026*variant,stop=.99-.019*((i+n)%6)
const f=clamp01((u-start)/(stop-start)),out=.19+.025*(i%4),back=.74+.02*(variant%4)
const progress=Math.min(1,f/out,(1-f)/(1-back))
const moving=f>0&&f<out||f>back&&f<1
const phase=partner?'meeting':moving?'walking':f>=out&&f<=back?'working':'ready'
const dist=partner||reduce.matches?0:progress*progress*(3-2*progress)*(.7+.05*variant)
const x=homeX+dx*dist,y=homeY+dy*dist+Math.sin(dist*Math.PI)*(variant%2?4:-4)
const walking=(partner?scene.walking:moving)&&!reduce.matches
const other=scene.points[i===scene.first?scene.second:scene.first]
const flip=partner?(u>.63?other[0]>x:other[0]<x):dx*(f>back?-1:1)<0
const working=phase==='working',talk=scene.speaker===i
const beat=t*[4,3,3.5,6,4.3,5.5,2.6][i]+i
const wave=Math.sin(beat),strike=Math.max(0,wave)**4
const lean=[wave*2,wave*7,-4+wave*2,strike*10-3,wave*6,wave*4,2*wave][i]
const step=Math.sin(t*(12+i*.65)+i)
const hop=walking?Math.abs(step)*2:working?[0,1,.6,3,1,2,1][i]*strike:partner&&talk?Math.abs(wave)*1.4:0
return {x,y,walking,working,partner,flip,step,hop,beat,talk,tilt:walking?step*6:working?lean:partner&&!talk?wave*4:0,phase}
}
function jobEffect(c,i,beat,color){
const ink='#211530',cream='#fff1be',r=(x,y,w,h,k)=>rect(c,x,y,w,h,k)
const q=Math.floor(beat*1.6)%4,w=Math.sin(beat),spark=(x,y)=>{r(x-1,y,3,1,cream);r(x,y-1,1,3,color)}
switch(i){
case 0:
for(let a=0;a<=q;a++)r(18,35+a*2,5+a,1,'#a2ffea')
r(40+w,34-q,2,2,cream);r(42-w,30-q,1,2,cream);break
case 1:
for(let a=0;a<6;a++)r(42+a,28-a*(1+w),1,1,cream)
spark(47,14+w*4);break
case 2:
r(17,34+q,7,1,'#9261ce');r(26+q,34,2,6,cream)
for(let j=0;j<3;j++)r(4+j,20-q*2+j*2,3,3,color)
break
case 3:
r(37,43,12,3,ink);r(39,41,9,2,'#94a3d7')
for(let a=0;a<4;a++)r(35+a*4,39-(a+1)*q,2,2,q===1?cream:color)
break
case 4:
r(37,30+q,8,1,'#39eaa1');r(3,12,8,9,ink);r(4,13,6,7,cream)
for(let j=0;j<=q;j++)r(5,14+j,4,1,color)
break
case 5:
r(19,35,2+q*3,1,'#9d5076')
r(40,15-q*2,10,7,ink);r(41,16-q*2,8,5,cream)
for(let a=0;a<4;a++){r(41+a,16-q*2+a,1,1,color);r(48-a,16-q*2+a,1,1,color)}
break
case 6:
r(26,31+q*2,16,1,'#a0ffde')
spark(8,21+w*6);spark(44,15-w*5)
}
}

// Station pairs exchange occupants. Each stop starts where the previous one ended.
const encounters=[
[1,3,'Taksha! Five projects on our list.','Let’s start with Validator.js.','map'],
[1,2,'Smriti, save me a spot for fix 1.','Ready. I’ll note the test results.','book'],
[2,0,'323 tests passed on fix 1!','Great. Staged for a human review.','patch'],
[0,6,'Dhruva, are the checkpoints ready?','Saved. Let’s try the restart drill.','shield'],
[6,5,'Usha, fix 40 resumed at proof.','Logged! No second patch needed.','letter'],
[0,4,'Tarka, keep an eye on the reports.','I’ll check what Stryker sends back.','lens'],
[4,5,'Fix 83 has no readable report.','I’ll leave it alone. Next patch!','alert'],
[5,6,'Usha, log that interruption.','One failure recorded. Onward!','book'],
[4,0,'Fix 144 passed 1,078 tests.','But one fault survived. Hold it!','lens'],
[2,1,'Smriti, check our retry notes.','I’ll mark any unfinished attempts.','map'],
[3,2,'What happened on Day.js?','Fix 166 ran out of retries.','alert'],
[5,4,'Tarka, time for the handover!','Include every hold and both failures.','letter']
]
const stations=[[0,1,2,3,4,5,6]]
for(const [a,b] of encounters){
const next=stations.at(-1).slice()
;[next[a],next[b]]=[next[b],next[a]]
stations.push(next)
}
$('#world').insertAdjacentHTML('beforeend','<canvas id="parcel"></canvas>')
const bubble=document.createElement('div')
bubble.className='chat'
$('#world').append(bubble)
const clamp01=x=>Math.max(0,Math.min(1,x))
function meeting(places,mobile){
const n=Math.min(11,Math.floor(position/70)),u=position/70-n
const [a,b,line,answer,item]=encounters[n],first=stations[n][a],second=stations[n][b]
const [x,y]=places[a],[X,Y]=places[b],distance=Math.hypot(X-x,Y-y)
const vertical=Math.abs(Y-y)>Math.abs(X-x)
const approach=clamp01(u/.34),depart=clamp01((u-.63)/.37)
const gap=Math.min(.44,(mobile?19:21)/distance)
const bias=[.65,-.8,.12,-.55,.83,0,-.7,.66,-.2,.85,-.78,.5][n]*(.5-gap)
const ease=v=>v*v*(3-2*v)
const pass=Math.sin(depart*Math.PI)
const points=cast.map((_,i)=>places[stations[n].indexOf(i)])
for(const sign of [1,-1]){
const stop=.5+bias-sign*gap
const f=(sign===1?0:1)*(1-ease(approach))+stop*ease(approach)+(sign===1?1-stop:-stop)*ease(depart)
const lane=sign*pass*(mobile?17:16)
points[sign===1?first:second]=[x+(X-x)*f+(vertical?lane:0),y+(Y-y)*f+(vertical?0:lane)]
}
let speaker=u<.46?first:second,words=u<.46?line:answer
if(current===4&&!verdict){speaker=4;words='Fix 144 is yours to judge!'}
if(position===840){speaker=5;words='Morning report ready. 175 attempts!'}
const walking=u<.34||u>.63&&u<1
const actors=cast.map((_,i)=>routine(i,{first,second,points,speaker,u,walking},mobile,reduce.matches?0:position/10))
// Reserve extra space below each sprite for its nameplate.
for(let pass=0;pass<8;pass++){
for(let i=0;i<actors.length;i++){
const a=actors[i]
for(const b of actors.slice(i+1)){
const dx=b.x-a.x,dy=(b.y-a.y)*.78,d=Math.hypot(dx,dy)||.01
if(d>=32)continue
const push=(32-d)/d,weight=a.partner===b.partner?.5:a.partner?.16:.84
a.x-=dx*push*weight;a.y-=dy*push*weight/.78
b.x+=dx*push*(1-weight);b.y+=dy*push*(1-weight)/.78
}
}
for(const a of actors){
a.x=Math.max(20,Math.min((mobile?200:400)-20,a.x))
a.y=Math.max(mobile?74:62,Math.min(mobile?193:126,a.y))
}
}
actors.forEach(({x,y},i)=>points[i]=[x,y])
const [sx,sy]=points[speaker]
const below=!mobile && sy>100 && $('#world').clientWidth>1100
bubble.classList.toggle('below',below)
const width=mobile?200:400,height=mobile?216:154
const center=Math.min(mobile?134:351,Math.max(mobile?66:49,sx))
bubble.style.left=center/width*100+'%'
bubble.style.top=(below?sy+(mobile?21:17):sy-(mobile?30:27))/height*100+'%'
bubble.style.setProperty('--tail',(sx-center)/width*$('#world').clientWidth+'px')
bubble.style.setProperty('--voice',guild[speaker][3])
const sentence=guild[speaker][0]+' · '+words
if(bubble.textContent!==sentence)bubble.textContent=sentence
return {first,second,points,speaker,item,u,walking,vertical,actors}
}
function delivery(scene,r){
const {first,second,points,item,u}=scene
const f=clamp01((u-.35)/.24),[x,y]=points[first],[X,Y]=points[second]
const px=x+(X-x)*f,py=y+(Y-y)*f-4-Math.sin(f*Math.PI)*8
const color={alert:'#ff827e',shield:'#80adff',map:'#85f5ce',book:'#c498ff',patch:'#ffb965',letter:'#fff1b5',lens:'#80edff'}[item]
const dot=(a,b,w,h,k='#231533')=>r(px+a,py+b,w,h,k)
dot(-5,-4,11,9);dot(-4,-3,9,7,color)
if(item==='alert'){dot(0,-2,1,3);dot(0,2,1,1)}
else if(item==='letter'){for(let j=0;j<4;j++){dot(-4+j,-3+j,1,1);dot(4-j,-3+j,1,1)}}
else if(item==='patch'){dot(-2,0,5,1);dot(0,-2,1,5)}
else if(item==='shield'){dot(-2,-1,1,2);dot(-1,1,1,1);for(let j=0;j<4;j++)dot(j,1-j,1,1)}
else{dot(-3,-2,6,1);dot(-3,0,4,1);dot(-3,2,5,1)}
}

refreshGame();drawMap()
window.addEventListener('resize',drawMap)
setInterval(()=>{
const now=performance.now(),dt=Math.min(180,now-previous);previous=now
if(document.hidden||dialog.open||$('#guild').hidden||!playing)return

const next=position+dt/100*speed
position=position<560&&next>=560&&!verdict?560:Math.min(840,next)
refreshGame();drawMap()
},40)
