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
let y=46+(1-dawn)*38
for(let i=5;i>0;i--)oval(300,y,i*15,i*15,'#ffdf7a29')
oval(300,y,28,28,'#fffbd0')
for(let i=0;i<80;i++){let a=rand(600),b=rand(43);if(i%9===0)star(a,b,cream);else rect(a,b,1,1,'#fff1d7')}
for(let i=0;i<13;i++)cloud((i*54+t*1.9)%705-90,15+rand(46),28+rand(35))
for(let i=0;i<22;i++)rect(rand(580),44+rand(28),11+rand(42),2,'#ffdfac70')
for(let i=0;i<9;i++){let x=(t*8+i*8+235)%670-30,b=32+Math.sin(i)*7+Math.sin(t+i)*2;rect(x,b,2,2,ink);branch(x-3,b+Math.sin(t*5+i)*2,x,b,ink);branch(x+4,b+Math.sin(t*5+i)*2,x+1,b,ink)}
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
let q=566+Math.sin(t/2)*10,b=201+Math.sin(t*2)
rect(q,b,10,5,cream);rect(q+7,b-4,5,6,cream);rect(q+12,b-1,3,2,'#ffad56');rect(q+10,b-3,1,1,ink)
for(let x of [1,26,52,84,106,214,330,477,523,604])blossom(x,226,11,1)
for(let x of [0,600]){let sign=x? -1:1;branch(x,79,x+sign*16,27,ink,8);branch(x,54,x+sign*61,4,ink,6)
for(let i=0;i<6;i++)blossom(x+sign*(i*18),30-i*9+rand(9),18,2)}
for(let i=0;i<65;i++){let a=(rand(620)+t*7+Math.cos(t+i)*4)%620-10,y=(rand(220)+t*(4+i%5))%220;rect(a,y,2+Math.round(Math.sin(t+i)),2,i%2?'#ffc7ac':'#ffe7a3')}
if(dawn<1)rect(0,0,600,220,'rgba(32,24,80,'+(.72*(1-dawn))+')')
}
