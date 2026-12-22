const $=id=>document.getElementById(id),sky=$('sky'),ctx=sky.getContext('2d'),ink='#342441',cream='#fff0bc'
const guild=[
 ['Nisha','Night lead','#d2a2ff','Gather round, Mohana. I’ve saved the most important decisions for you.'],
 ['Tara','Scout','#68e3c5','Follow my compass! Pick an island to see the work we found there.'],
 ['Taksha','Surgeon','#ff914f','Mind the sparks. I’ll show you exactly what changed.'],
 ['Tarka','Prover','#90caff','A green test suite can fool you. Care to try my trial?'],
 ['Smriti','Memory keeper','#e19bfa','See these leaves? Each one marks a place we kept coming back to.'],
 ['Dhruva','Supervisor','#7898ff','Let’s turn the clock back. I kept a watch over the checkpoints.'],
 ['Usha','Chronicler','#ff91b5','Morning mail! Pick an envelope and I’ll open the records.']]
let c=ctx,seed=7,quiet=matchMedia('(prefers-reduced-motion: reduce)').matches,begin=performance.now(),ended=false,selected=0,focusRole=-1
function rand(n){seed=seed*16807%2147483647;return Math.floor(seed/2147483647*n)}
function rect(x,y,w,h,col){c.fillStyle=col;c.fillRect(Math.round(x),Math.round(y),w,h)}
function oval(x,y,w,h,col){for(let i=-h;i<=h;i+=2){let a=Math.round(w*Math.sqrt(1-i*i/h/h));rect(x-a,y+i,2*a,2,col)}}
function star(x,y,col){rect(x-2,y,5,1,col);rect(x,y-2,1,5,col)}
function pine(x,y,h){rect(x-2,y-h,4,h,'#533449');for(let j=0;j<3;j++)for(let i=0;i<9;i++){const w=i*(1+j*.21);let yy=y-h-10+j*9+i*2;rect(x-w,yy,Math.ceil(w*2+2),2,'#24465a');rect(x-w+2,yy,Math.ceil(w),2,j?'#408279':'#68a689')}}
function person(j,x,y,t,walk=false,air=false){
let col=guild[j][2],hair=['#392852','#653647','#873c34','#3d355b','#68357c','#30325f','#a24657'][j],skin=['#efad80','#b96e51','#e59561','#f1b27d','#a76149','#c17a56','#ffbe8e'][j]
const step=walk?Math.sin(t*10+j)*2:0,b=Math.round(Math.sin(t*(2+j*.25)+j)),blink=(t+j*.83)%3.7<.14||ended&&j===4
function r(a,d,w,h,k){rect(x+a,y+d,w,h,k)}
if(!air)oval(x,y,11,2,'#32244077')
r(-6,-5+step,5,6,ink);r(1,-5-step,5,6,ink);y+=b
if([0,1,4,6].includes(j))r(-10,-18,20,14,hair)
r(-8,-13,16,10,ink);r(-7,-12,14,8,col);r(-4,-9,8,5,'#ffffff60');r(-1,-10,2,3,cream)
let wave=air||selected===j||(village.hover===j||village.cheer>0)&&c===ctx||j===0&&!ended
r(7,-9-(wave?4+b:0),4,5,skin);r(-10,-9,4,4,skin)
r(-10,-22,20,11,ink);r(-8,-25,16,16,ink);r(-8,-22,16,11,skin);r(-10,-22,3,7,hair);r(7,-22,3,7,hair)
r(-9,-24,18,6,hair);r(-7,-26,14,3,hair);r(-7,-20,5,4,hair);r(-3,-20,4,2,hair)
for(let k of [-5,3]){r(k,-16+(blink?2:0),3,blink?1:4,ink);if(!blink)r(k+gaze(x),-16,1,1,'white');r(k-1,-12,4,1,'#ef7779')}
r(-1,-12,2,1,ink)
if(j===0){r(-11,-23,22,3,col);r(-9,-26,18,4,col);r(-7,-29,14,4,col);r(-4,-30,10,2,col);star(x+4,y-24,cream)}
if(j===1){r(-10,-25,20,4,col);r(5,-29,3,7,cream);r(8,-30,2,4,cream)}
if(j===2){r(-11,-23,22,3,col);for(let a of [-6,1]){r(a,-24,6,5,ink);r(a+1,-23,4,3,'#82dfee')}r(9,-16,2,13,'#723e36');r(6,-18,9,5,'#abbad1')}
if(j===3){r(-10,-23,20,3,col);r(-8,-26,16,4,col);r(-1,-29,3,8,cream);r(5,-11,8,8,ink);r(6,-10,6,6,col);star(x+9,y-7,cream)}
if(j===4){for(let l of [-10,5]){r(l,-24,6,6,col);r(l+1,-23,4,4,hair)}r(3,-9,9,6,'#b34f63');r(4,-8,8,3,cream)}
if(j===5){r(-9,-24,19,4,col);r(-7,-26,15,3,col);star(x,y-23,cream);r(9,-17,2,17,ink);r(7,-20,6,6,cream)}
if(j===6){r(6,-26,6,6,col);star(x+8,y-24,cream);r(3,-9,9,6,cream);r(6,-7,3,2,'#d13e5b')}
if(j===0&&!ended){r(7,-9,6,5,cream);r(8,-9,4,1,'#773e51');r(9,-13+Math.sin(t*2),1,3,cream)}
if(ended&&j===4){c.font='9px monospace';c.fillStyle=cream;c.fillText('zZ',x+10,y-27)}
}
const spots=[300,64,145,224,377,455,535]
function portrait(id,j){c=$(id).getContext('2d');c.clearRect(0,0,32,32);person(j,16,31,1);c=ctx}
function draw(t){
seed=82;c=ctx;village.tick()
let dawn=quiet?1:Math.min(1,(performance.now()-begin)/3600)
$('skip').hidden=dawn>=1
landscape(t,dawn)
if(watching){moonlight(t);for(let j=0;j<7;j++)nightActor(j,t);lively(t);return}
spots.forEach((a,j)=>{
let k=Math.min(1,Math.max(0,dawn*1.5-j*.07)),x=a+(1-k)*14*Math.sin(j+1),y=129+k*(j===0?49:42)+Math.sin(t+j)*1.2
if(focusRole===j)y-=9
if(village.hover===j&&!quiet)y-=8*Math.abs(Math.sin(t*5))
else if(village.cheer>0&&!quiet)y-=7*Math.abs(Math.sin(t*6+j))
if(ended){x+=j%2?7:-7;y+=j===4?7:2}
else if(focusRole===j&&$('time').value<10000){x+=Math.sin(t*2)*9;y-=6*Math.abs(Math.sin(t*2))}
if(carried(j,x,y)){x=village.toys[j].x;y=village.toys[j].y}
else person(j,x,y,t+j,k<1||focusRole===j&&$('time').value<10000)
if(!village.toys[j].mode&&(j===selected||j===focusRole))star(x,y-36+Math.sin(t*3)*2,cream)
const el=$('p'+j);el.style.left=x/6+'%';el.style.top=(y+3)/2.2+'%'
})
playtime(t)
lively(t)
}
let prev=0
function frames(now){if(!box.open&&now-prev>(awake()?33:64)){draw(quiet?1:now/1000);prev=now}if(!quiet)requestAnimationFrame(frames)}
