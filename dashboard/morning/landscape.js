// Dawn over the guild's hillside, painted at native pixel resolution.
let breeze=0,aim=0
$('scene').addEventListener('pointermove',e=>{const r=sky.getBoundingClientRect();aim=(e.clientX-r.left)/r.width-.5})
$('scene').addEventListener('pointerleave',()=>aim=0)
function grad(a,b,...stops){const g=c.createLinearGradient(0,a,0,b);stops.forEach((color,i)=>g.addColorStop(i/(stops.length-1),color));return g}
function branch(x,y,a,b,k,w=1){
const n=Math.max(Math.abs(a-x),Math.abs(b-y),1)
for(let i=0;i<=n;i++)rect(x+(a-x)*i/n,y+(b-y)*i/n,w,w,k)}
function blossom(x,y,d,shade=0){
let palette=[['#773c61','#ae506f','#e67385','#ffab94','#ffdab0'],['#18384b','#205463','#338077','#78aa74','#c2d881'],['#39254c','#62305e','#a24573','#e96890','#ffb0a3']][shade]
for(let i=0;i<10;i++){
let a=x+(rand(24)-12)*d/12,b=y+(rand(16)-8)*d/12,h=Math.floor(d*.66)
oval(a,b,d,h,palette[0]);oval(a,b-2,d,h,palette[1]);oval(a+1,b-4,d-1,h-1,palette[2]);oval(a+1,b-6,d-3,h-2,palette[3])
for(let k=0;k<12;k++)rect(a+rand(2*d)-d,b-h+rand(h+2)-4,rand(3)+1,2,palette[3+rand(2)])
}}
function sakura(x,y,s=1){
branch(x,y,x+s*5,y-29,ink,7);branch(x+s*5,y-23,x+s*21,y-45,ink,4);branch(x,y-10,x-s*15,y-34,ink,4)
for(let i of [-1,1,0])blossom(x+16*i,y-39+Math.abs(i)*9,12)
}
function pennant(x,y,t,color){
rect(x,y-16,1,18,ink);star(x,y-16,cream)
for(let i=1;i<16;i++)rect(x+i,y-14+Math.sin(t*3+i/3)*1.5,1,8-Math.floor(i/2),color)
}
function ridge(x,y,w,h,shade){
for(let i=0;i<=w;i+=2){
let a=Math.round(i*h/w)
rect(x-i,y+a,2,h-a+6,shade);rect(x+i,y+a,2,h-a+6,shade)
rect(x-i,y+a,3,3,'#ffc6ab66')
if(a<9){rect(x-i,y+a,2,rand(5)+2,'#ffe4bd');rect(x+i,y+a,2,rand(3)+1,'#ffb1a1')}
}}
function cloud(x,y,s){
for(let i=0;i<10;i++){let a=x+rand(s),b=2+rand(6)
oval(a,y-b/2,8+rand(8),b,'#ffe1b478');rect(a-9,y,27,1,'#ffe4bb')}
rect(x-14,y+2,s+38,1,'#ffddba8a')}
function dawnSky(t,dawn){
breeze+=((quiet?0:aim)-breeze)*.05
rect(0,0,600,150,grad(0,93,'#625594','#bd719f','#fa958f','#ffbd88','#fff3b1'))
c.save();c.translate(Math.round(breeze*7),0)
let y=46+(1-dawn)*38+sunDrop()
for(let i=5;i>0;i--)oval(300,y,i*15,i*15,'#ffdf7a29')
oval(300,y,28,28,'#fffbd0')
for(let i=0;i<80;i++){let a=rand(600),b=rand(43);if(i%9===0)star(a,b,cream);else rect(a,b,1,1,'#fff1d7')}
for(let i=0;i<13;i++)cloud((i*54+t*1.9)%705-90,15+rand(46),28+rand(35))
for(let i=0;i<22;i++)rect(rand(580),44+rand(28),11+rand(42),2,'#ffdfac70')
for(let i=0;i<9;i++){let x=(t*8+i*8+235)%670-30,b=32+Math.sin(i)*7+Math.sin(t+i)*2;[x,b]=flee(i,x,b);rect(x,b,2,2,ink);branch(x-3,b+Math.sin(t*5+i)*2,x,b,ink);branch(x+4,b+Math.sin(t*5+i)*2,x+1,b,ink)}
for(let i=0;i<11;i++){let x=i*64-13;ridge(x,41+rand(23)+20*Math.sin(Math.PI*x/600),73,57,'#ba688a')}
c.restore()
for(let j=0;j<2;j++)for(let x=0;x<600;x+=2){let y=58+17*j+Math.sin(x/25+j)*8+Math.cos(x/17)*6+20*Math.sin(Math.PI*x/600)+rand(4);rect(x,y,2,94,['#855786','#464879'][j])}
for(let [x,h] of [[220,31],[230,49],[240,36],[248,23],[353,28],[362,37],[370,22]]){
rect(x-4,92-h,9,h+5,'#84517a');rect(x-4,92-h,3,h,'#b46283')
for(let i=0;i<12;i++)rect(x-i/2,81-h+i,i+1,1,'#584575')
for(let i=0;i<3;i++)rect(x,96-h+i*6,1,3,cream)
if(h>36)pennant(x,82-h,t,'#ff766e')}
rect(0,87,600,52,grad(87,126,'#ffe3a7','#f29493','#7a79a3','#558794'))
for(let i=0;i<120;i++)rect(172+rand(245)+Math.sin(t+i)*5,87+rand(34),2+rand(20),1,'#ffebb65e')
for(let i=0;i<55;i++)rect(277+rand(38)+Math.sin(t+i)*2,87+rand(35),rand(16)+1,1,'#fff3ba')
for(let i=0;i<65;i++){let x=rand(600);if(Math.abs(x-300)>52)pine(x,116+rand(11),14+rand(24))}
}
function cottage(x,y,j,t){
let w=[0,25,30,21,22,17,25][j],h=[0,30,25,31,28,50,29][j],a=y-h,
p=[null,['#17445d','#267a7e','#45bc96'],['#752d50','#b7434f','#fa7553'],['#2e355d','#4d579e','#88a6cf'],['#503366','#7c498c','#c774ab'],['#26365f','#425993','#7094cc'],['#803656','#bd5265','#ee8972']][j]
rect(x-w-2,a,w*2+4,h+2,ink);rect(x-w,a,w*2,h,'#cc7e61');rect(x-w,a,w+6,h,'#ffc888')
for(let i=-w;i<w;i+=11)rect(x+i,a,2,h,'#813d48')
for(let b of [a,a+4,y-5])rect(x-w,b,2*w,3,'#74354a')
if(j===2||j===6){rect(x+13,a-27,9,24,ink);rect(x+14,a-25,7,23,'#b76b60');rect(x+11,a-27,13,4,ink)
for(let n=0;n<5;n++)oval(x+17+Math.sin(t+n)*3,a-31-((n*8+t*6)%40),3+n,2+n,'#ffe9c470')}
for(let i=0;i<16;i++){
let k=Math.round((w+6)*(.19+.81*(i/15)**1.4)),b=a-28+i*2
rect(x-k-2,b,2*k+4,5,ink);rect(x-k,b,2*k,2,p[i%3===0?0:1]);rect(x-k,b,k-1,2,p[i%3===0?1:2])
for(let l=-k;l<k;l+=6)rect(x+l,b,1,2,p[0]+'7d')
rect(x-k,b,3,2,'#ffcb84')}
rect(x-7,y-20,14,21,ink);rect(x-5,y-18,10,18,'#8a4853');rect(x+2,y-10,2,2,cream);rect(x-4,y-16,8,5,'#ffc065')
for(let k of [-1,1]){let l=x+k*(w-7)-4;rect(l-2,y-21,12,14,ink);rect(l,y-19,8,10,focusRole===j?'white':'#ffdb77');rect(l+3,y-19,2,10,'#ab5757');rect(l,y-15,8,1,'#ab5757')
rect(l-3,y-8,14,3,'#542b41');for(let i=0;i<6;i++)rect(l+rand(10),y-10+rand(3),2,2,rand(2)?'#ffe47e':'#c75564')}
if(j===5){oval(x,a+16,11,11,ink);oval(x,a+16,9,9,cream);rect(x,a+9,1,8,ink);rect(x,a+16,5,1,ink);pennant(x,a-27,t,'#ef766b')}
if(j===1){oval(x,a-23,15,15,ink);oval(x,a-23,13,13,'#347478');for(let i=0;i<3;i++)branch(x+2,a-24+i*2,x+21,a-39+i*2,i===1?'#ffd48c':ink,2)}
if(j===4){blossom(x-7,a-28,9,1);blossom(x+9,a-29,7,1)}
if(j===6||j===2){for(let i=-w;i<w;i+=6){rect(x+i,y-25,6,6,(i+w)%12?cream:p[2]);oval(x+i+3,y-19,3,2,(i+w)%12?cream:p[2])}}
oval(x,a-8,8,8,ink);oval(x,a-8,6,6,p[0]);star(x,a-8,cream)
rect(x-10,y,20,3,'#98505a');rect(x-12,y+3,24,2,'#ffd38a')
}
function landscape(t,dawn){
seed=82;dawnSky(t,dawn)
rect(0,122,600,100,grad(122,220,'#417972','#94bd6a','#72a865','#305366'))
for(let x=0;x<600;x+=2){let y=144+Math.sin(x/35)*4;rect(x,y,2,50,'#c48564');rect(x,y+2,2,45,'#f2b67a');rect(x,y+6,2,36,'#ffcb8e')}
for(let i=0;i<1100;i++){let x=rand(600),y=126+rand(94);rect(x,y,rand(6)+1,rand(2)+1,y>146&&y<192?['#e69a68','#ffe0a0','#eda36f'][i%3]:['#53995c','#bfcf68','#8abd63'][i%3])}
for(let x=248;x<353;x+=2)rect(x,122,2,12,'#765465')
for(let x=248;x<353;x+=5)rect(x,123,4,10,'#e5986c')
for(let i of [120,132])rect(244,i,111,2,ink)
spots.forEach((x,j)=>{if(!j)return;let y=124+Math.abs(300-x)*.04;rect(x-9,y,18,24,'#eebb79');cottage(x,y,j,t)})
for(let x of [2,102,182,417,498,599])sakura(x,142,x>300?-1:1)
for(let x of [16,102,180,254,347,414,497,584]){blossom(x,142,7,1);rect(x-1,120,3,25,ink);rect(x-4,113,9,12,ink);rect(x-3,114,7,8,'#ffac4f');rect(x-2,115,5,6,cream);rect(x-5,112,11,2,ink);oval(x,119,11,11,'#ffc64033')}
for(let i=0;i<12;i++){let x=258+i*7;rect(x,122,2,1,'#ffe8bc')}
for(let i=0;i<140;i++){let x=rand(530),y=196+rand(24);rect(x,y,2,6,'#407357');star(x,y,['#fff4bd','#ff8ba3','#ed755b'][i%3])}
oval(591,214,68,25,'#316577');oval(591,215,65,25,'#55bdb5')
for(let i=0;i<30;i++)rect(545+rand(57)+Math.sin(t+i)*3,196+rand(23),8,1,'#a6ebca')
floatDuck(566+Math.sin(t/2)*10+(c===ctx?village.swim:0),201+Math.sin(t*2)-duckHop())
for(let x of [1,26,52,84,106,214,330,477,523,604])blossom(x,226,11,1)
for(let x of [0,600]){let sign=x? -1:1;branch(x,79,x+sign*16,27,ink,8);branch(x,54,x+sign*61,4,ink,6)
for(let i=0;i<6;i++)blossom(x+sign*(i*18),30-i*9+rand(9),18,2)}
for(let i=0;i<65;i++){let a=(rand(620)+t*7+Math.cos(t+i)*4+windy())%620-10,y=(rand(220)+t*(4+i%5))%220;rect(a,y,2+Math.round(Math.sin(t+i)),2,i%2?'#ffc7ac':'#ffe7a3')}
if(dawn<1)rect(0,0,600,220,'rgba(32,24,80,'+(.72*(1-dawn))+')')
}
// The village answers back. Light and particles go on top; the painted scene stays as it was.
const village={x:-1,y:-1,house:0,hover:-1,duck:0,last:0,seed:91,bits:[],rings:[],flowers:[],flies:[],glow:[0,0,0,0,0,0,0],
wide:[0,25,30,21,22,17,25],tall:[0,30,25,31,28,50,29],sign:document.createElement('div')}
village.sign.id='sign'
function dice(a=1,b=0){village.seed=village.seed*16807%2147483647;return b+(a-b)*village.seed/2147483647}
function step(j){return 124+Math.abs(300-spots[j])*.04}
function houseAt(x,y){for(let j=1;j<7;j++)if(Math.abs(x-spots[j])<=village.wide[j]+3&&y<=step(j)+3&&y>=step(j)-village.tall[j]-30)return j;return 0}
function onWater(x,y){return y>=88&&y<=121&&x>180&&x<412||y>=196&&Math.hypot((x-591)/64,(y-215)/24)<1}
function lamp(x,y,r,color,strength){const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,'rgba('+color+','+strength+')');g.addColorStop(1,'rgba('+color+',0)');c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r)}
function toss(x,y,vx,vy,life,color,more={}){if(village.bits.length<150)village.bits.push({x,y,vx,vy,life,color,age:0,fall:.03,size:2,...more})}
function burst(x,y){
const set=[['#fff3b8','#ffd36e','#ff9d5c'],['#fff0fb','#ff9fc4','#e36bb0'],['#f2fff8','#94f2d4','#4fc3c9']][Math.floor(dice(3))]
for(let i=0;i<46;i++){const a=Math.PI*2*i/46+dice(.1),v=(i%2?1.05:1.75)+dice(.3);toss(x,y,Math.cos(a)*v,Math.sin(a)*v,30+dice(14),set[i%3],{fall:.028,trail:true})}
village.flash={x,y,age:0};hear('burst')}
function splash(x,y){for(let i=0;i<3;i++)village.rings.push({x,y,age:-i*7});for(let i=0;i<7;i++)toss(x,y,dice(.9,-.9),dice(-.6,-1.6),18,'#dffcf4',{fall:.13,size:1});hear('splash');if(x>520){village.duck=1;callDuck(x);hear('quack')}}
function plant(x,y){for(let i=0;i<4;i++)village.flowers.push({x:x+dice(17,-17),y:Math.min(214,y+dice(6,-4)),age:-i*4,color:['#ff8ba3','#fff4bd','#d9a5ff','#ffb35c'][Math.floor(dice(4))]});village.flowers.splice(0,village.flowers.length-48);fx('tick')}
function track(e){const b=sky.getBoundingClientRect();return [(e.clientX-b.left)*600/b.width,(e.clientY-b.top)*220/b.height]}
$('scene').addEventListener('pointermove',e=>{
const v=village,[x,y]=track(e)
if(!quiet&&!watching&&Math.hypot(x-v.last,y-v.y)>13){toss(x,y,dice(.5,-.5),dice(.35),34,dice()>.5?'#ffc7ac':'#ffe7a3',{fall:.008,sway:true});v.last=x}
v.x=x;v.y=y;v.house=e.target===sky?houseAt(x,y):0;sky.style.cursor=v.house||e.target===sky&&onWater(x,y)?'pointer':''
v.sign.hidden=!v.house
if(v.house){if(!v.sign.isConnected)$('cast').append(v.sign);v.sign.textContent=rooms[v.house]+' →';v.sign.style.left=spots[v.house]/6+'%';v.sign.style.top=(step(v.house)-v.tall[v.house]-33)/2.2+'%'}})
$('scene').addEventListener('pointerleave',()=>{village.x=-1;village.house=0;village.sign.hidden=true})
sky.addEventListener('click',e=>{
const [x,y]=track(e),j=houseAt(x,y),light=lanternAt(x,y)
if(light>=0){village.sign.hidden=true;hear('lantern');receipt(village.lanterns[light].row);return}
if(overSun(x,y))return
if(j){village.sign.hidden=true;village.house=0;visit(j);return}
if(quiet)return
if(onWater(x,y))splash(x,y)
else if(leafy(x,y))shake(x,y)
else if(y<96)toss(x,Math.max(y+46,118),0,-5,Math.max(8,(Math.max(y+46,118)-y)/5),'#fff3b8',{fall:0,rocket:true}),hear('rocket')
else if(y>126)plant(x,y)})
$('secret').addEventListener('click',()=>{if(!quiet)splash(569,206)})
for(const [name,on] of [['pointerover',1],['focusin',1],['pointerout',0],['focusout',0]])$('cast').addEventListener(name,e=>{const b=e.target.closest('.person');if(b)village.hover=on?+b.id.slice(1):-1})
function duckHop(){return c===ctx&&village.duck>0?9*Math.sin(Math.PI*village.duck):0}
function lively(t){
if(quiet||c!==ctx)return
const v=village,dt=v.dt,day=1-v.dusk;v.duck=Math.max(0,v.duck-.07*dt)
nightfall(t)
c.save();c.globalCompositeOperation='lighter'
if(!watching){
lamp(300,46+62*v.dusk,165+7*Math.sin(t*.8),'255,196,110',.2*day+.04)
for(let i=0;i<6;i++){const a=150+i*60+Math.sin(t*.22+i*1.9)*16;c.fillStyle='rgba(255,226,160,'+(.028+.02*Math.sin(t*.6+i*2))*day+')';c.beginPath();c.moveTo(297,50);c.lineTo(303,50);c.lineTo(a+18,220);c.lineTo(a-18,220);c.fill()}
for(let i=0;i<22;i++){const k=Math.sin(t*1.7+i*2.3);if(k>.8)star(184+i*83%226,90+i*47%30,k>.93?'#fffbe6':'#ffe3a477')}}
for(let j=1;j<7;j++){
v.glow[j]+=((v.house===j?1:0)-v.glow[j])*Math.min(1,.3*dt);const g=v.glow[j];if(g<.03)continue
const x=spots[j],y=step(j);lamp(x,y-14,56,'255,160,70',.4*g);lamp(x,y-8,16,'255,210,130',.3*g)
c.fillStyle='rgba(255,200,110,'+.2*g+')';c.beginPath();c.moveTo(x-5,y);c.lineTo(x+5,y);c.lineTo(x+20,y+34);c.lineTo(x-20,y+34);c.fill()
for(const k of [-1,1])rect(x+k*(v.wide[j]-7)-4,y-19,8,10,'rgba(255,214,120,'+.45*g+')')
if(dice()<.35)toss(x+dice(12,-12),y-v.tall[j]-6,dice(.2,-.2),dice(-.3,-.8),22,'#ffd36e',{fall:-.004,size:1})}
if(watching||v.dusk>.5){
if(v.x>=0)lamp(v.x,v.y,70,'255,170,84',.34)
while(v.flies.length<14)v.flies.push({x:dice(600),y:dice(190,100),a:dice(6.28)})
v.flies.forEach((f,i)=>{const tx=v.x>=0?v.x+Math.cos(t*.5+f.a)*(20+i*5):40+i*41+Math.sin(t*.4+i)*18,ty=v.x>=0?v.y+Math.sin(t*.8+f.a*2)*(12+i*2.4):148+Math.sin(t*.7+i*2)*24;f.x+=(tx-f.x)*.07*dt;f.y+=(ty-f.y)*.07*dt;const k=.5+.5*Math.sin(t*3+i*1.7);lamp(f.x,f.y,6,'255,214,90',.12+.3*k);rect(f.x,f.y,2,2,'#fff6b8')})}
if(v.flash){v.flash.age+=dt;const k=1-v.flash.age/16;if(k>0){lamp(v.flash.x,v.flash.y,90,'255,220,190',.5*k);lamp(v.flash.x,Math.min(118,180-v.flash.y),44,'255,200,170',.25*k)}else v.flash=null}
c.restore()
for(const f of v.flowers){f.age+=dt;if(f.age<=0)continue;const h=Math.min(8,f.age*.7),sway=Math.sin(t*1.6+f.x)*1.2;rect(f.x,f.y-h,1,h,'#2f6b4f');if(f.age>8){const x=Math.round(f.x+sway),y=Math.round(f.y-h);rect(x-2,y-1,5,3,f.color);rect(x-1,y-2,3,5,f.color);rect(x,y,1,1,'#7a3b52')}}
v.rings=v.rings.filter(r=>{r.age+=dt;if(r.age<=0)return true;const q=r.age*1.25,k=1-r.age/26;if(k<=0)return false;c.globalAlpha=k*.8;for(let i=0;i<48;i++){const a=i*Math.PI/24,x=r.x+Math.cos(a)*q,y=r.y+Math.sin(a)*q*.36;if(onWater(x,y))rect(x,y,2,1,'#eafff7')}c.globalAlpha=1;return true})
v.bits=v.bits.filter(b=>{
b.age+=dt;const k=1-b.age/b.life
if(k<=0){if(b.rocket)burst(b.x,b.y);return false}
b.vy+=b.fall*dt;b.x+=(b.vx+(b.sway?Math.sin(t*4+b.life+b.x*.05)*.4:0))*dt;b.y+=b.vy*dt;if(b.trail){b.vx*=1-.03*dt;b.vy*=1-.02*dt}
c.globalAlpha=Math.min(1,k*1.6)
if(b.heart){rect(b.x-3,b.y-2,3,2,b.color);rect(b.x+1,b.y-2,3,2,b.color);rect(b.x-3,b.y,7,2,b.color);rect(b.x-2,b.y+2,5,1,b.color);rect(b.x-1,b.y+3,3,1,b.color);rect(b.x,b.y+4,1,1,b.color)}
else rect(b.x,b.y,b.size,b.size,b.color)
if(b.trail){c.globalAlpha*=.4;rect(b.x-b.vx*2.4,b.y-b.vy*2.4,b.size,b.size,b.color);c.globalAlpha*=.5;rect(b.x-b.vx*4.6,b.y-b.vy*4.6,1,1,b.color)}
if(b.rocket){c.globalAlpha=.5;rect(b.x,b.y+3,2,7,'#ffb35c')}
c.globalAlpha=1;return true})}
function awake(){return !quiet&&(watching||village.x>=0||village.bits.length+village.rings.length>0||village.toys.some(p=>p.mode)||village.cheer>0||village.rise>0&&village.rise<1||Math.abs(village.wind)>1||Math.abs(village.goal-village.swim)>1||village.stray.some(s=>Math.abs(s[0])>1)||Math.abs(village.dusk-village.duskTo)>.01)}
// Playtime: carry a guide, throw them, and they walk home. Pull the sun down for night.
Object.assign(village,{dt:1,clock:0,dusk:0,duskTo:0,grab:null,dragged:false,rub:0,invited:false,yelp:document.createElement('div'),yelpFor:-1,yelpLeft:0,
toys:guild.map(()=>({mode:'',x:0,y:0,vx:0,vy:0,turn:0,spin:0,wait:0,floor:0,hx:0,hy:0,dizzy:0,cool:0}))})
village.yelp.id='yelp';village.yelp.hidden=true
const landing=['Back to the night shift!','I scouted the sky!','That needs stitches.','Gravity: proven.','I’ll remember that.','I saw that coming.','That’s going in the report.']
const lifted=['Whoa! Who’s on watch?','I can see the castle!','Careful, I’m holding a hammer!','Is this a test?','My notes are falling!','Put me down, please!','Hold on, my letters!']
const puppet=document.createElement('canvas');puppet.width=puppet.height=72
const puppetPen=puppet.getContext('2d')
const lampPosts=[16,102,180,254,347,414,497,584]
village.tick=function(){const now=performance.now();this.dt=Math.min(2.5,(now-(this.clock||now))/40);this.clock=now;this.dusk+=(this.duskTo-this.dusk)*Math.min(1,.07*this.dt);if(watching||quiet)for(const p of this.toys){p.mode='';p.knocked=false}
evening()}
function shout(j,line,time=48){const v=village;if(!v.yelp.isConnected)$('cast').append(v.yelp);v.yelp.textContent=line;v.yelp.hidden=false;v.yelpFor=j;v.yelpLeft=time}
function sunDrop(){return c===ctx?village.dusk*62:0}
function gaze(x){return c===ctx&&village.x>=0?village.x>x+7?2:village.x<x-7?0:1:0}
village.stray=Array.from({length:9},()=>[0,0]);village.cheer=0
function flee(i,x,y){
const v=village,s=v.stray[i];if(c!==ctx||quiet||watching)return [x,y]
const a=x+s[0]-v.x,b=y+s[1]-v.y,d=Math.hypot(a,b)||1
if(v.x>=0&&d<42){s[0]+=a/d*6*v.dt;s[1]+=b/d*4*v.dt}else{s[0]*=1-.03*v.dt;s[1]*=1-.03*v.dt}
s[1]=Math.max(6-y,Math.min(74-y,s[1]));return [x+s[0],y+s[1]]}
function leafy(x,y){return y<52&&(x<112||x>488)||y>92&&y<124&&!houseAt(x,y)&&!onWater(x,y)&&(x<200||x>400)}
function shake(x,y){for(let i=0;i<26;i++)toss(x+dice(26,-26),y+dice(12,-10),dice(.7,-.7),dice(.4,-.5),70+dice(30),['#ff9fb4','#ffc7ac','#ffe0d2'][i%3],{fall:.012,sway:true});fx('paper')}
function applause(){village.cheer=40;village.toys.forEach((p,j)=>{if(!p.mode)for(let i=0;i<4;i++)toss(p.hx+dice(6,-6),p.hy-30,dice(1,-1),dice(-1,-2),30,['#ffd36e','#94f2d4','#ff9fc4','#d9a5ff'][i],{fall:.07})});hear('cheer')}
function walls(p){const s=sky.getBoundingClientRect(),r=$('scene').getBoundingClientRect(),k=600/s.width;p.low=Math.min(p.x,Math.max(14,(r.left-s.left)*k+12));p.high=Math.max(p.x,Math.min(586,(r.right-s.left)*k-12))}
function dust(x,y,n){for(let i=0;i<n;i++)toss(x+dice(8,-8),y,dice(1.5,-1.5),dice(-.2,-1),15,'#f7dcae',{fall:.05})}
function hearts(x,y){toss(x+dice(9,-9),y-30,dice(.3,-.3),-.9,32,'#ff7f9f',{fall:-.004,heart:true})}
function launch(j,x,y,vx,vy){const p=village.toys[j];Object.assign(p,{mode:'fly',x,y,vx:Math.max(-13,Math.min(13,vx)),vy:Math.max(-13,Math.min(13,vy)),spin:Math.max(-.32,Math.min(.32,vx*.035)),cool:6,dizzy:Math.hypot(vx,vy)>5?1:0});p.floor=Math.min(210,Math.max(p.hy,y));p.hot=false;p.knocked=true;walls(p)}
function bump(j,p){
if(Math.hypot(p.vx,p.vy)<2.4)return
village.toys.forEach((q,k)=>{if(k===j||q.mode==='held'||q.knocked||q.cool>0)return
const x=q.mode?q.x:q.hx,y=q.mode?q.y:q.hy
if(Math.abs(x-p.x)<16&&Math.abs(y-p.y)<25){launch(k,x,y,p.vx*.65,-2.6-Math.abs(p.vx)*.18);p.vx*=.6;p.cool=4;shout(k,'Oof!',26);dust(x,y-8,5);fx('tick')}})}
function touchdown(j,p){
if(onWater(p.x,p.y)){splash(p.x,p.y);p.mode='rest';p.wait=26;p.turn=0;p.dizzy=0;shout(j,'Splash! Hello, Byte.');return}
const hard=p.vy
if(hard>1.9){p.vy=-hard*.46;p.vx*=.72;p.spin*=.55;dust(p.x,p.floor,Math.min(9,Math.round(hard*1.5)));hear('land');return}
Object.assign(p,{mode:'rest',vx:0,vy:0,turn:0,wait:p.dizzy?52:18});dust(p.x,p.floor,3);if(p.dizzy){shout(j,landing[j],56);applause()}}
function carried(j,hx,hy){
const p=village.toys[j],dt=village.dt;p.hx=hx;p.hy=hy;p.cool=Math.max(0,p.cool-dt)
if(!p.mode||quiet)return false
if(p.mode==='held'){const x=village.x,y=Math.min(212,village.y+25),pull=(x-p.x)/Math.max(.4,dt);p.x=x;p.y=y;p.turn+=(Math.max(-1,Math.min(1,pull*.13))-p.turn)*.3}
if(p.mode==='fly'){
p.vy+=.44*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.turn+=p.spin*dt
if(p.x<p.low||p.x>p.high){p.x=Math.max(p.low,Math.min(p.high,p.x));p.vx*=-.62;p.spin*=-1;fx('tick')}
if(p.y<34){p.y=34;p.vy=Math.abs(p.vy)*.3}
if(!p.hot&&overSun(p.x,p.y-16)){p.hot=true;shout(j,village.duskTo<.5?'Hot! Hot! Hot!':'One small step!',44);for(let i=0;i<14;i++)toss(p.x,p.y-14,dice(2,-2),dice(1.4,-2),24,i%2?'#ffd36e':'#ff9d5c',{trail:true})}
bump(j,p);if(p.y>=p.floor&&p.vy>0){p.y=p.floor;touchdown(j,p)}}
else if(p.mode==='rest'){p.wait-=dt;if(p.wait<=0)p.mode='home'}
else if(p.mode==='home'){const a=hx-p.x,b=hy-p.y,d=Math.hypot(a,b),s=1.9*dt;if(d<=s+1){p.mode='';p.dizzy=0;p.knocked=false}else{p.x+=a/d*s;p.y+=b/d*s}}
return Boolean(p.mode)}
function playtime(t){
if(quiet)return
village.toys.forEach((p,j)=>{if(!p.mode)return
const x=Math.round(p.x),y=Math.round(p.y),air=p.mode==='held'||p.mode==='fly'
if(!air){person(j,x,y,t+j,p.mode==='home');if(p.mode==='rest'&&p.dizzy)for(let i=0;i<3;i++)star(x+Math.cos(t*5+i*2.1)*13,y-32+Math.sin(t*5+i*2.1)*4,'#ffe27a');return}
const floor=p.mode==='held'?Math.max(p.hy,y):p.floor,w=Math.max(4,11-Math.round((floor-y)/18));oval(x,floor,w,2,'#32244066')
const pen=c;c=puppetPen;c.clearRect(0,0,72,72);person(j,36,52,t*1.6,true,true);c=pen
c.save();c.imageSmoothingEnabled=false;c.translate(x,y-16);c.rotate(p.turn);c.drawImage(puppet,-36,-36);c.restore()})
const v=village;v.yelpLeft-=v.dt;v.cheer=Math.max(0,v.cheer-v.dt)
if(v.yelpLeft<=0||v.yelpFor<0)v.yelp.hidden=true
else{const p=v.toys[v.yelpFor],x=p.mode?p.x:p.hx,y=p.mode?p.y:p.hy;v.yelp.style.left=Math.max(12,Math.min(88,x/6))+'%';v.yelp.style.top=Math.max(14,(y-37)/2.2)+'%'}}
function nightfall(t){
const k=village.dusk;if(k<.02||watching)return
sunset(k)
c.save();c.globalCompositeOperation='multiply';c.fillStyle='rgba(66,58,150,'+.84*k+')';c.fillRect(0,0,600,220);c.restore()
c.save();c.globalAlpha=k
for(let i=0;i<54;i++){const x=(i*137+31)%600,y=(i*53+7)%66,on=Math.sin(t*1.3+i*2.1);if(i%9===0&&on>-.2)star(x,y,'#fff6d8');else rect(x,y,1,1,on>0?'#fff3d6':'#b9b2e6')}
const up=34+(1-k)*44,moon=k*Math.max(0,(k-.6)/.4);c.globalAlpha=moon;oval(262,up,17,17,'#fff6cf');oval(269,up-4,14,14,'#3b356e')
c.globalCompositeOperation='lighter';lamp(262,up,64,'150,150,255',.26);c.globalAlpha=k
lampPosts.forEach((x,i)=>{const lit=lampLit(k,i);if(lit)lamp(x,118,(34+3*Math.sin(t*7+x))*lit,'255,176,84',.62*lit),rect(x-2,115,5,6,'#fff3c4')})
for(let j=1;j<7;j++)lamp(spots[j],step(j)-12,40,'255,160,76',.36)
c.globalAlpha=moon;for(let i=0;i<26;i++)rect(250+i*47%22+Math.sin(t+i)*4,90+i*5%30,3+i%6,1,'#8f95ff88')
c.restore();lanternSky(t,k)}
function overSun(x,y){return village.duskTo<.5?Math.hypot(x-300,y-46-village.dusk*62)<30:Math.hypot(x-262,y-34)<21}
function hint(e,x,y){const v=village;v.over=!v.grab&&e.target===sky?lanternAt(x,y):-1;if(v.grab||e.target!==sky||v.over<0&&!overSun(x,y))return false;if(!v.sign.isConnected)$('cast').append(v.sign);v.sign.hidden=false
if(v.over>=0){const l=v.lanterns[v.over],row=rows[l.row];v.sign.textContent=row.repo+' · '+row.id+' →';v.sign.style.left=Math.max(14,Math.min(86,l.x/6))+'%';v.sign.style.top=(l.y<30?l.y+27:l.y-8)/2.2+'%';sky.style.cursor='pointer';return true}
v.sign.textContent=v.duskTo<.5?'Pull me down ↓':'Bring back the sun ↑';v.sign.style.left=(v.duskTo<.5?300:262)/6+'%';v.sign.style.top=(v.duskTo<.5?94:74)/2.2+'%';sky.style.cursor='grab';return true}
$('scene').addEventListener('pointermove',e=>{
if(quiet||watching)return
const v=village,[x,y]=track(e),b=e.target.closest?.('.person');hint(e,x,y)
if(b&&!v.grab){v.rub+=Math.abs(e.movementX||0);if(!v.invited){v.invited=true;shout(+b.id.slice(1),'Pick me up!',60)}if(v.rub>150){v.rub=0;const p=v.toys[+b.id.slice(1)];hearts(p.hx,p.hy);tone(6)}}})
$('cast').addEventListener('pointerdown',e=>{const b=e.target.closest('.person');village.dragged=false;if(!b||quiet||watching||e.button)return;village.grab={j:+b.id.slice(1),x:e.clientX,y:e.clientY,button:b,id:e.pointerId,trail:[]}})
sky.addEventListener('pointerdown',e=>{const [x,y]=track(e);village.dragged=false;if(quiet||watching||e.button||!overSun(x,y))return;village.grab={sun:true,x:e.clientX,y:e.clientY,from:village.duskTo,button:sky,id:e.pointerId,trail:[]}})
addEventListener('pointermove',e=>{
const v=village,g=v.grab;if(!g||e.pointerId!==g.id)return
const [x,y]=track(e);v.x=x;v.y=y;g.trail.push([performance.now(),x,y]);if(g.trail.length>12)g.trail.shift()
if(!v.dragged&&Math.hypot(e.clientX-g.x,e.clientY-g.y)>6){v.dragged=true;v.sign.hidden=true;g.button.setPointerCapture(g.id);if(!g.sun){const p=v.toys[g.j];Object.assign(p,{mode:'held',x:p.mode?p.x:p.hx,y:p.mode?p.y:p.hy,turn:0});g.button.classList.add('carried');shout(g.j,lifted[g.j],60);fx('paper')}}
if(v.dragged&&g.sun)v.duskTo=Math.max(0,Math.min(1,g.from?1-(108-y)/62:(y-46)/52))})
function letGo(e){
const v=village,g=v.grab;if(!g||e.pointerId!==g.id)return
v.grab=null;setTimeout(()=>{v.dragged=false},0)
if(g.sun){v.duskTo=v.dragged?v.duskTo>.45?1:0:g.from?0:1;v.dragged=true;hear(v.duskTo?'night':'day');return}
g.button.classList.remove('carried');if(!v.dragged)return
const last=g.trail.at(-1),old=g.trail.find(a=>last[0]-a[0]<110)||last,ms=Math.max(16,last[0]-old[0]),p=v.toys[g.j]
launch(g.j,p.x,p.y,(last[1]-old[1])/ms*40,(last[2]-old[2])/ms*40);if(p.dizzy){shout(g.j,'Wheee!',30);hear('throw')}}
sky.addEventListener('touchstart',e=>{const [x,y]=track(e.touches[0]);if(!quiet&&!watching&&overSun(x,y))e.preventDefault()},{passive:false})
addEventListener('pointerup',letGo);addEventListener('pointercancel',letGo)
$('scene').addEventListener('click',e=>{if(village.dragged){village.dragged=false;e.stopPropagation();e.preventDefault()}},true)
