let watching=false,watchIndex=-1,watchAt=0,lastSound=0,nightAction='',interruptUntil=0,interruptLabel='',ambientTimer
const features=[
['Night rewind','Replay the night','openWatch()','#a9baff'],
['Midnight Times','Read the front page','paper()','#ffca85'],
['Would you ship it?','Play the reviewer','game()','#ff9eac'],
['Galaxy of Projects','Pick a project','constellation()','#9cf4d4'],
['Guild table','Hear both sides','chatAt()','#e6b0ff'],
['Group photo','Take a keepsake','photo()','#ffce95']]
function resetExtras(){
watching=false;watchIndex=-1;interruptUntil=0;$('rewind').hidden=true;$('blackout').hidden=true
$('adventures').innerHTML=features.slice(0,4).map(([title,caption,a,col],j)=>'<button style="--accent:'+col+'" onclick="'+a+'"><canvas id="token'+j+'" width=36 height=30></canvas><span>'+title+'</span><small>'+caption+'</small></button>').join('')
for(let j=0;j<4;j++){c=$('token'+j).getContext('2d');let col=features[j][3]
if(j===0){oval(17,15,11,11,col);oval(22,11,10,10,'#252039');star(23,8,cream);star(29,17,cream)}
if(j===1){rect(4,6,28,21,'#ce8565');rect(5,3,26,22,cream);rect(7,6,22,3,'#74394a');rect(8,12,9,8,'#b35954');for(let i=0;i<4;i++)rect(19,12+i*3,9,1,'#773849')}
if(j===2){for(let i=0;i<12;i++){rect(6+i,6+i*1.6,24-i*2,2,col);if(i<10)rect(9+i,7+i*1.6,18-i*2,2,'#9e4864')}star(18,12,cream);star(28,6,cream)}
if(j===3)c.drawImage(planetArt(0),0,0,36,30)
if(j===4){rect(11,12,21,11,'#ce80c2');rect(25,23,4,4,'#ce80c2');rect(3,4,22,13,cream);rect(6,17,4,4,cream);for(let i=0;i<3;i++)rect(8+5*i,9,2,3,ink)}
if(j===5){rect(3,8,30,17,col);rect(11,5,13,4,col);oval(18,16,8,8,ink);oval(18,16,5,5,'#54869b');rect(16,12,3,3,cream);rect(27,10,4,2,'#ae4c53')}
}c=ctx
}
function soundSwitch(){
clearInterval(ambientTimer)
if(muted){audio?.suspend();return}
audio??=new AudioContext();audio.resume()
const ambience=()=>{if(document.hidden||muted)return
if(watching){note(980,1200,.12,.014);note(1040,1160,.12,.012,.18)}
else{note(1180,1800,.15,.015);note(1500,1270,.19,.012,.17);note(194,196,2,.009,0)}}
ambience();ambientTimer=setInterval(ambience,5200)
}
function note(a,b,d,v,offset=0,type='sine'){
if(muted||!audio)return
const t=audio.currentTime+offset,o=audio.createOscillator(),g=audio.createGain()
o.type=type;o.frequency.setValueAtTime(a,t);o.frequency.exponentialRampToValueAtTime(b,t+d);g.gain.setValueAtTime(.0001,t);g.gain.linearRampToValueAtTime(v,t+.008);g.gain.exponentialRampToValueAtTime(.0001,t+d);o.connect(g).connect(audio.destination);o.start(t);o.stop(t+d+.02)
}
function fx(kind){
if(muted)return
if(kind==='forge'){note(140,60,.18,.07,0,'triangle');note(1630,1410,.35,.022);note(2270,2000,.24,.012)}
if(kind==='paper'){for(let i=0;i<7;i++)note(430+i*56,170,.07,.009,i*.021,'sawtooth')}
if(kind==='battle'){note(390,82,.3,.022,0,'square');note(680,168,.2,.02,.08,'triangle')}
if(kind==='tick')note(930,130,.074,.025)
if(kind==='win')[392,494,587,784,988,1175].forEach((f,i)=>note(f,f,.46,.046,i*.115,'triangle'))
if(kind==='snap'){note(130,38,.1,.065,0,'square');note(440,55,.08,.04,.09,'triangle')}
}
function watchRole(e){
let key=e?.[1]||''
if(/memory|adaptive/.test(key))return 4
if(/kill|restart|resume|crash|stale_lock/.test(key))return 5
if(/land\.landed|report\.|chronicler/.test(key))return 6
return ({scout:1,surgeon:2,prover:3,chronicler:6,supervisor:5,crew:0})[e?.[4]]??0
}
function openWatch(){
if(box.open)closeBox()
stop();ended=false;begin=-8000;watchIndex=-1;$('time').value=0;scrub();$('scene').scrollIntoView({block:'start',behavior:quiet?'instant':'smooth'})
if(!quiet)$('play').click()
}
function toggleWatch(){$('play').click()}
function leaveWatch(){stop();watching=false;$('time').value=10000;scrub();endWatch()}
function endWatch(){watching=false;$('rewind').hidden=true;$('blackout').hidden=true;interruptUntil=0;focusRole=-1;say(0,run.finish?'That’s the end of the night. The Midnight Times has the summary.':'That’s all we have so far. This shift isn’t finished yet.');if(quiet)draw(1)}
function stepEvent(delta){
stop();let n=Math.min(run.events.length-1,Math.max(0,watchIndex+delta)),e=run.events[n]
if(!e||e[0]>end)return
$('time').value=Math.min(9999,Math.round(10000*(e[0]-start)/Math.max(1,end-start)));scrub(n)
}
function syncWatch(at,i,e){
watchAt=at
if(+$('time').value>=10000&&!playing){watching=false;$('rewind').hidden=true;$('blackout').hidden=true;watchIndex=-1;return}
watching=true;$('rewind').hidden=false;$('watchTime').textContent=clock(at)+' IST';$('seek').value=$('time').value
const k=watchRole(e)
if(playing&&i>=watchIndex){
const signals=run.events.slice(watchIndex+1,i+1).filter(x=>/drill\.kill|supervisor\.restart|worker\.crash/.test(x[1]))
if(signals.length){interruptUntil=performance.now()+1350;interruptLabel=plainEvent(signals[0])+' · '+clock(signals[0][0])}
}else if(!playing)interruptUntil=0
nightAction=e?.[1]||''
if(i!==watchIndex&&performance.now()-lastSound>630){fx(['tick','tick','forge','battle','paper','tick','paper'][k]);lastSound=performance.now()}
watchIndex=i
$('watchNote').innerHTML='<small>Illustrated replay</small> '+(e?plainEvent(e):'Starting')+' '+(e?btn('Read the log','logView('+i+')'):'')+(/kill|restart|resum|crash/.test(nightAction)?' · Check recovery log':'')
if(innerWidth<720&&watching)$('scene').scrollLeft=spots[k]/600*sky.clientWidth-$('scene').clientWidth/2
}
$('seek').oninput=()=>{stop();$('time').value=$('seek').value;scrub();if(+$('time').value===10000)endWatch()}
function moonlight(t){
const night=Math.min(1,(1-+$('time').value/10000)*5)
c.save();c.globalAlpha=night
rect(0,0,600,220,grad(0,220,'#0a1038e9','#211547cd','#091841b0','#1d205876'))
oval(304,40,26,26,'#c4dbff2b');oval(304,40,19,19,'#fffbd5');oval(311,35,16,16,'#383460')
seed=53
for(let i=0;i<93;i++){let x=rand(600),y=rand(85);if(Math.abs(x-304)<24)continue;if(i%10===0&&Math.sin(t+i)>.1)star(x,y,cream);else rect(x,y,1,1,'#e4ddff')}
for(let i=0;i<10;i++)rect(287+Math.sin(t+i)*11,89+i*3,rand(22),1,'#eff4ff90')
for(let x of [16,102,180,254,347,414,497,584]){
oval(x,119,10,11,'#ffd36f32');rect(x-2,115,5,6,cream)}
for(let j of [1,2,3,4,5,6]){
let x=spots[j],y=124+Math.abs(300-x)*.04
rect(x-4,y-16,8,5,'#ffbe62');if(j===focusRole){oval(x,y-11,21,20,'#ff974344');star(x,y-24,cream)}
}
c.restore()
let black=performance.now()<interruptUntil||!playing&&/drill\.kill|supervisor\.restart|worker\.crash/.test(nightAction)
$('blackout').hidden=!black
if(black)$('blackout').textContent='⚡ '+(playing?interruptLabel:plainEvent(run.events[watchIndex])+' · '+clock(watchAt))
if(focusRole===2){for(let i=0;i<13;i++){let h=(i*4+t*18)%35;rect(145+Math.sin(i)*h/2,123-h,2,2,'#ffcf71')}oval(145,117,12,10,'#ff853d65')}
if(focusRole===3&&/mutation/.test(nightAction)){for(let i=0;i<3;i++){let a=200+i*19,b=132+Math.sin(t*3+i)*3;rect(a,b,13,9,'#ad74ec');rect(a+3,b+2,2,3,ink);rect(a+8,b+2,2,3,ink)}}
}
function nightActor(j,t){
let x=spots[j],y=171,phase=t+j
if(j===1){x+=38*Math.sin(t*1.2);y-=Math.abs(Math.cos(t*1.2))*19}
if(j===2&&focusRole===2)y-=18
if(j===3&&focusRole===3)y-=10
if(j===4)x+=9*Math.sin(phase)
if(j===5)y-=9*(1+Math.sin(t))
if(j===6&&focusRole===6)y-=12
if(j===0)y+=8
person(j,x,y,phase,j===1||j===5||j===focusRole)
if(j===1||j===6){rect(x-15,y-14,9,11,cream);for(let l=0;l<3;l++)rect(x-14,y-12+l*3,6,1,ink)}
if(j===2){let b=y-26+Math.sin(t*8)*6;rect(x+11,b,2,13,'#cc9059');rect(x+8,b,9,5,'#bed7ed')}
if(j===focusRole){
let label=['Lead','Scout','Edit','Verify','Memory','Watch','Report'][j]
c.font='bold 8px monospace';rect(x-21,y-48,42,13,ink);c.fillStyle=cream;c.textAlign='center';c.fillText(label,x,y-39);c.textAlign='start'
}else if(j===0||j===4){rect(x+10,y-10,6,5,cream);rect(x+12,y-14+Math.sin(t),1,3,'#fffbd8')}
const el=$('p'+j);el.style.left=x/6+'%';el.style.top=(y+3)/2.2+'%'
}
