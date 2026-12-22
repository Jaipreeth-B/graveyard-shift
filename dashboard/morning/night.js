// Night falls: one lantern for each project, a real sunset, and a sound for each big moment.
Object.assign(village,{lanterns:[],over:-1,rise:0,dark:false,comet:null,wait:70,swim:0,goal:0,facing:1,chicks:0,brood:[0,0,0],wind:0,drift:0,idle:0})
const halo=document.createElement('canvas');halo.width=halo.height=64
{const pen=halo.getContext('2d'),g=pen.createRadialGradient(32,32,0,32,32,32);g.addColorStop(0,'rgba(255,196,104,1)');g.addColorStop(.4,'rgba(255,150,70,.42)');g.addColorStop(1,'rgba(255,120,60,0)');pen.fillStyle=g;pen.fillRect(0,0,64,64)}
let hissTape
function hiss(delay,time,volume,from,to,kind='bandpass'){
if(!hissTape){hissTape=audio.createBuffer(1,audio.sampleRate,audio.sampleRate);const d=hissTape.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=dice(1,-1)}
const at=audio.currentTime+delay,s=audio.createBufferSource(),f=audio.createBiquadFilter(),g=audio.createGain()
s.buffer=hissTape;f.type=kind;f.frequency.setValueAtTime(from,at);f.frequency.exponentialRampToValueAtTime(to,at+time)
g.gain.setValueAtTime(.0001,at);g.gain.linearRampToValueAtTime(volume,at+Math.min(.01,time/4));g.gain.exponentialRampToValueAtTime(.0001,at+time)
s.connect(f).connect(g).connect(audio.destination);s.start(at,dice(.5));s.stop(at+time+.02)}
const loud={
rocket(){for(let i=0;i<6;i++)note(480+i*230,760+i*230,.17,.05,i*.075);hiss(0,.6,.09,1200,4600)},
burst(){hiss(0,.36,.55,1700,120,'lowpass');note(150,36,.4,.22,0,'triangle');for(let i=0;i<24;i++)hiss(.07+i*.034+dice(.03),.016+dice(.022),.55*(1-i/32)*dice(1,.45),dice(6200,2600),2200)},
splash(){hiss(0,.36,.22,2000,380);note(620,180,.16,.035);note(300,720,.07,.025,.13);note(420,920,.06,.02,.21)},
quack(){for(const at of [0,.17]){note(560,310,.13,.075,at,'sawtooth');note(840,470,.12,.03,at,'square')}},
throw(){hiss(0,.42,.42,420,2300);note(300,900,.34,.04)},
land(){note(135,42,.18,.16,0,'triangle');hiss(0,.1,.2,520,180,'lowpass')},
cheer(){for(let i=0;i<30;i++)hiss(i*.032+dice(.03),.03,.4*dice(1,.4),dice(2100,1000),900);[523,659,784].forEach((f,i)=>note(f,f,.4,.035,.05+i*.09,'triangle'))},
night(){[784,659,523,392].forEach((f,i)=>note(f,f*.99,.6,.035,i*.16,'triangle'));for(let i=0;i<8;i++)note(4300,4200,.03,.012,.95+i*.07+(i>3?.3:0))},
day(){[392,523,659,784].forEach((f,i)=>note(f,f,.45,.035,i*.12,'triangle'));for(let i=0;i<4;i++)note(2100+i*160,3000,.07,.016,.65+i*.13)},
lantern(){note(1047,1047,.9,.075);note(1568,1568,1.1,.045,.08);note(2093,2093,1,.022,.16)}}
function hear(name){if(muted)return;audio??=new AudioContext();loud[name]()}
function windy(){return c===ctx?(village.drift%620+620)%620:0}
function duckling(x,y,way){rect(x,y,5,3,'#ffe07a');rect(way>0?x+3:x-1,y-2,3,3,'#ffe07a');rect(way>0?x+6:x-2,y-1,1,1,'#ff9d4a')}
function floatDuck(x,y){
const live=c===ctx,left=live&&village.facing<0
if(live)for(let i=0;i<village.chicks;i++)duckling(village.brood[i],y+3,village.facing)
rect(x,y,10,5,cream);rect(left?x-2:x+7,y-4,5,6,cream);rect(left?x-5:x+12,y-1,3,2,'#ffad56');rect(left?x-1:x+10,y-3,1,1,ink)}
function callDuck(x){const v=village;v.goal=Math.max(-26,Math.min(20,x-571));v.chicks=Math.min(3,v.chicks+1)}
const perches=[[340,28],[186,30],[420,46],[150,58],[500,64],[390,20],[308,64],[130,26],[452,18],[104,66]]
function hangLanterns(){
village.lanterns=galaxyProjects().filter(p=>p.repo!=='unknown').slice(0,perches.length).map((p,n)=>({p,x:perches[n][0],y:perches[n][1],color:worlds[p.id%10][4],lit:p.s.p/Math.max(1,p.s.p+p.s.h)}))}
function openLantern(l){hear('lantern');constellation();inspectWorld(galaxyProjects().find(p=>p.repo===l.p.repo))}
function lanternAt(x,y){
const v=village;let best=-1,near=12
if(v.dusk>.6&&v.rise>.6&&!watching)v.lanterns.forEach((l,i)=>{const d=Math.hypot(l.x-x,l.y-y);if(d<near){near=d;best=i}})
return best}
function evening(){
const v=village,dt=v.dt
if(quiet){v.dusk=v.duskTo=v.rise=0;v.dark=false;return}
if(v.idle<330&&!watching&&!box.open){const was=v.idle;v.idle+=dt;if(v.x>=0||v.grab)v.idle=999;else if(was<170&&v.idle>=170)hint({target:sky},300,46);else if(v.idle>=330)v.sign.hidden=true}
const dark=v.duskTo>.99&&v.dusk>.6
if(dark!==v.dark&&!watching&&!v.grab){
v.dark=dark
if(dark){hangLanterns();const n=v.lanterns.length;say(0,n?'One lantern for each project. The brighter it glows, the higher its success rate. Pick one!':'No projects yet, so there are no lanterns tonight.')}
else say(0,'Good morning again, Mohana!')}
v.rise=Math.max(0,Math.min(1,v.rise+(v.dark?.011:-.045)*dt))
v.wind*=Math.max(0,1-.05*dt);v.drift+=v.wind*dt
if(Math.abs(v.wind)>2.5&&dice()<.7)toss(dice(600),dice(165,15),v.wind*dice(.8,.4),dice(.4,-.3),30,['#ff9fb4','#ffc7ac','#ffe0d2'][Math.floor(dice(3))],{fall:.006,sway:true})
const move=Math.max(-1.1*dt,Math.min(1.1*dt,v.goal-v.swim));v.swim+=move;if(Math.abs(move)>.3)v.facing=Math.sign(move)
v.brood=v.brood.map((x,i)=>{const to=566+v.swim-v.facing*(8+i*8)+(v.facing<0?5:0);return x?x+(to-x)*Math.min(1,(.13-i*.03)*dt):to})
v.wait-=dt
if(v.dark&&v.wait<0&&!v.comet){v.comet={x:dice(330,130),y:dice(24,6),age:0};v.wait=dice(260,120)}
if(v.comet){v.comet.x+=5.5*dt;v.comet.y+=1.8*dt;v.comet.age+=dt;if(v.comet.age>22)v.comet=null}}
function sunset(k){
const warm=Math.sin(Math.PI*k);if(warm<.02)return
c.save();c.globalCompositeOperation='multiply';c.globalAlpha=.75*warm;c.fillStyle=grad(0,135,'#8a55a8','#ee6a80','#ffa257');c.fillRect(0,0,600,220);c.restore()
c.save();c.globalCompositeOperation='lighter';lamp(300,94,240,'255,110,50',.34*warm);c.restore()}
function lampLit(k,i){return Math.max(0,Math.min(1,(k-.35-i*.06)*6))}
function shine(x,y,r,strength){c.globalAlpha=strength;c.drawImage(halo,x-r,y-r,2*r,2*r)}
function handLight(x,y,k){c.globalAlpha=k;rect(x-1,y-2,3,5,'#ff9f45');rect(x,y-2,1,5,'#ffe6a6');rect(x-1,y-3,3,1,'#94453f')}
function paperLantern(x,y,l,bright){
c.globalAlpha=bright
rect(x-4,y-5,9,11,l.color);rect(x-5,y-3,11,7,l.color);rect(x-2,y-4,5,9,l.lit?'#ffe9b0':'#5b4668');if(l.lit)rect(x-1,y-2,3,5,'#fffbe6')
rect(x-3,y-7,7,2,'#7a3b45');rect(x-3,y+6,7,1,'#7a3b45');rect(x,y+7,1,4,'#ffcf83')}
function lanternSky(t,k){
const v=village
c.save();c.globalCompositeOperation='lighter'
for(let x=112;x<492;x+=3){
const tall=13+8*Math.sin(x*.03+t*.5)+6*Math.sin(x*.071-t*.3),y=25+8*Math.sin(x*.018+t*.25),a=.13*(.55+.45*Math.sin(x*.05+t*.6))*k*Math.min(1,(x-112)/70,(492-x)/70)
c.fillStyle='rgba(80,255,190,'+a+')';c.fillRect(x,y,3,tall);c.fillStyle='rgba(160,110,255,'+a*.9+')';c.fillRect(x,y-tall*.7,3,tall*.7)}
if(v.comet)for(let i=0;i<11;i++){c.globalAlpha=(1-i/11)*k*Math.min(1,(22-v.comet.age)/7);rect(v.comet.x-i*3,v.comet.y-i,3,i<3?2:1,'#fffbe0')}
v.toys.forEach(p=>{const x=p.mode?p.x:p.hx,y=p.mode?p.y:p.hy;shine(x+9,y-9,24,.5*k);handLight(x+10,y-10,k)})
v.lanterns.forEach((l,n)=>{
const r=Math.max(0,Math.min(1,v.rise*1.5-n/v.lanterns.length*.5));if(r<=0)return
const up=1-(1-r)**3,x=l.x+Math.sin(t*.5+n)*2.4*up,y=l.y+Math.sin(t*.7+n*2)*1.6+(1-up)*(128-l.y),on=v.over===n
shine(x,y,on?38:20+14*l.lit,(on?.95:.22+.6*l.lit+.06*Math.sin(t*2.3+n*1.7))*Math.min(1,r*3))
c.globalCompositeOperation='source-over';paperLantern(x,y,l,Math.min(1,r*3));c.globalCompositeOperation='lighter'
if(x>252&&x<346&&up>.95){const q=90+(84-l.y)*.3;for(let i=0;i<3;i++){c.globalAlpha=.55-i*.15;rect(x-3+Math.sin(t*2+n+i)*1.6,q+i*3,7-i*2,1,'#ffc97a')}}})
c.restore()}
$('scene').addEventListener('pointermove',e=>{
const v=village,[x]=track(e),now=performance.now(),speed=(x-(v.fromX??x))/Math.max(8,now-(v.fromAt||0))*40;v.fromX=x;v.fromAt=now
if(Math.abs(speed)>28&&!quiet&&!watching&&!v.grab)v.wind+=(Math.sign(speed)*10-v.wind)*.4})
$('scene').addEventListener('pointerleave',()=>{village.fromX=undefined;village.over=-1})
