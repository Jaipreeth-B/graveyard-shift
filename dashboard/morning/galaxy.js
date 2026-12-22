// Project colors are decorative. Only the orbital markers encode decisions.
const worlds=[
 ['#261b55','#50368c','#8158cb','#b87af1','#ecaaff','#ffdbec','#fff9ea'],
 ['#112752','#154e83','#1489a5','#30bfb1','#78e1b6','#c4f9ca','#fff8cb'],
 ['#542443','#8e3b5d','#cb575a','#f98a60','#ffb978','#ffe597','#fff9dd'],
 ['#1c2059','#3641a0','#526dda','#7ba5fc','#85dbfe','#c6ecff','#f6fbff'],
 ['#482155','#753879','#b54793','#f672ab','#ff9ca6','#ffd9b7','#fff7e2'],
 ['#173848','#235752','#398663','#73af51','#ade775','#e8f99a','#fffdda'],
 ['#352454','#76428b','#b569b6','#eb99c6','#eebcdf','#fae4ed','#ffffff'],
 ['#293864','#296191','#368bb7','#40bfd4','#90f4ef','#c3fbf0','#fffcdc'],
 ['#50354e','#894c51','#b9754e','#eb9c4c','#ffe061','#ffedaa','#fffbe2'],
 ['#26335e','#31547f','#456caa','#7f92cb','#b1b6eb','#e3e3fa','#fff7fa']]
const planets=new Map()
function planetArt(id){
if(planets.has(id))return planets.get(id)
const el=document.createElement('canvas');el.width=128;el.height=104
const g=el.getContext('2d'),p=worlds[id%worlds.length],sin=Math.sin,cos=Math.cos,floor=Math.floor
function dot(x,y,col,w=1){g.fillStyle=col;g.fillRect(Math.round(x),Math.round(y),w,w)}
let ringed=[0,2,6,7,9].includes(id%10),tilt=id%3===2?.33:-.32
function arc(front){
for(let radius=48;radius<64;radius+=.36)for(let n=0;n<520;n++){
if(radius>51&&radius<54)continue
const a=Math.PI*(n/520+(front?0:1)),x=radius*cos(a),y=radius*.25*sin(a)
dot(64+x*cos(tilt)-y*sin(tilt),52+x*sin(tilt)+y*cos(tilt),p[(radius<49||radius>62)?5:front?(radius<57?3:4):2])
}}
if(ringed)arc(false)
const R=ringed?36:39
for(let y=-R;y<=R;y++)for(let x=-R;x<=R;x++){
const u=x/R,v=y/R,z2=1-u*u-v*v
if(z2<0)continue
let z=Math.sqrt(z2),lat=v+.25*u+.18*z,lon=Math.atan2(u,z),s=id*5.41
let cloud=sin(lon*4+s+sin(lat*8))*sin(lat*6-s)+.45*cos(13*lon+lat*8)+.19*sin(lon*16-v*21+s)
let band=sin(16*lat+cloud*.65)+.4*cos(30*lat+cloud)
let h=id%3===1?cloud>.26?1.2:cloud<-.38?-.6:.1:band*.69
if(id%3===0&&Math.abs(lat)>.79)h+=.65
let light=-.64*u-.54*v+.52*z
let value=Math.min(6,Math.max(0,floor(2.65+2.4*light+h+((x+y)%2===0?.08:-.08))))
if(z<.22)value=light>0?6:1
dot(64+x,52+y,p[value])
}
if(ringed)arc(true)
else for(let [x,y,r] of [[19,30,5],[106,82,7],[116,23,2]]){
for(let a=-r;a<=r;a++)for(let b=-r;b<=r;b++)if(a*a+b*b<=r*r)dot(x+a,y+b,p[a+b<-r*.6?5:a+b>0?2:4])
}
planets.set(id,el);return el
}
function galaxyProjects(){
const data=projects.map((repo,id)=>{
 const items=rows.filter(r=>r.repo===repo),s=summary({...run,rows:items})
 const repeats=groups().filter(([,a])=>a.length>1&&a[0].repo===repo)
 return {repo,id,items,s,repeats}
})
return data.sort((a,b)=>b.items.length-a.items.length||a.repo.localeCompare(b.repo))
}
function galaxyName(repo){return repo==='unknown'?'Unassigned':esc(repo)}
const starTypes=['Proven','Refused','Other']
const starSymbols=['✦','◆','✚']
function starKind(r){return r.status==='proven'?0:r.status==='refused'?1:2}
function starCounts(p){return [p.s.p,p.s.h,p.s.u]}
function successText(s){return s.p+s.h?s.rate+' success':'No decisions yet'}
function planetLabels(p){return starCounts(p).map((n,i)=>i===2&&!n?'':'<span class="type'+i+'">'+starSymbols[i]+' '+n+' '+starTypes[i].toLowerCase()+'</span>').join('')}
function constellation(){
const list=galaxyProjects()
const pick=list.filter(p=>p.repeats.length).sort((a,b)=>b.repeats[0][1].length-a.repeats[0][1].length)[0]
let sort=0
show(0,'Galaxy of Projects','<div id=universe></div>',()=>{
box.classList.add('galaxyView')
$('role').textContent='Nisha  ·  '+(run.finish?'Recorded':'Partial')+'  /  '+run.id
$('universe').innerHTML='<section class=guide><b>One planet per project.</b> Choose one to see what passed, what was held and why.</section>'+
'<div class="row cosmicHead"><b>'+list.length+' projects　·　'+rows.length+' attempts</b><span class=spacer></span><select aria-label="Sort projects" id=sortGalaxy><option>Most attempts</option><option>Most refusals</option><option>Project name</option></select></div>'+
'<div class=worlds id=worlds></div><div class=mathNote>Success = proven ÷ (proven + refused). Other attempts include crew errors and unfinished work. Only projects with attempts appear here.</div>'
function render(){
 const sorted=[...list]
 if(sort===1)sorted.sort((a,b)=>b.s.h-a.s.h)
 if(sort===2)sorted.sort((a,b)=>a.repo.localeCompare(b.repo))
 $('worlds').innerHTML=sorted.map(p=>{
 let color=worlds[p.id%10][4]
 return '<button class=planetCard style="--planet:'+color+'" data-world="'+p.id+'"><span class=planetWindow><canvas width=128 height=104></canvas></span><span class=planetText><span class=planetName>'+galaxyName(p.repo)+'</span><span class=planetScore>'+successText(p.s)+'</span><span class=totals>'+planetLabels(p)+'</span><small>'+p.items.length+' attempt'+(p.items.length===1?'':'s')+'　Explore →</small></span></button>'
 }).join('')||'<div class=guide>No attempts are recorded for this shift yet. Select another shift or refresh after the crew finishes.</div>'
 if(pick){
 const tip=document.createElement('button')
 tip.className='navigator';tip.style.gridColumn=list.length%2?'auto':'1/-1'
 tip.innerHTML='<canvas id=guideNisha width=32 height=32></canvas><span><span class=eyebrow>NISHA’S PICK　·　START HERE</span><br>'+pick.repeats[0][1].length+' holds in '+galaxyName(pick.repo)+' share one code range.<br><strong>Investigate together →</strong></span>'
 tip.onclick=()=>inspectWorld(pick,true)
 $('worlds').append(tip);portrait('guideNisha',0)
}
$('worlds').querySelectorAll('.planetCard').forEach((el,n)=>{
 const p=sorted[n];el.querySelector('canvas').getContext('2d').drawImage(planetArt(p.id),0,0)
 el.onclick=()=>inspectWorld(p)
 })
}
$('sortGalaxy').selectedIndex=sort;$('sortGalaxy').onchange=()=>{sort=$('sortGalaxy').selectedIndex;render()}
render()
})
}
function inspectWorld(p,priority=false){
let mode=0,page=0,selectedRow=null,paused=quiet
const {repo,items,s,id,repeats}=p
const byReason=new Map()
for(let r of items)if(r.status==='refused'){
 const m=r.proof.mutation,d=m?.changedLine
 let why=r.stage==='mutation'?(/^mutation score .*below/i.test(r.reason)?'Mutation score below threshold':d?.survived?'Tests missed a planted fault on the edited line':d?.noCoverage?'A changed line lacked test coverage':d?.total===0?'No faults scored on the edited line':'Mutation check'):({tests:'Project tests',sonar:'SonarQube check',surgeon:'Edit step'})[r.stage]||r.stage||'Other holds'
 if(!byReason.has(why))byReason.set(why,[])
 byReason.get(why).push(r)
}
const reasons=[...byReason].sort((a,b)=>b[1].length-a[1].length)
if(priority)mode=4+reasons.length
const filters=[['All',items],...starTypes.map((t,i)=>[t,items.filter(r=>starKind(r)===i)]),...reasons,...repeats.map(([name,a])=>[name.slice(repo.length+3),a])]
show(0,repo==='unknown'?'Unassigned':repo,'<div id=universe></div>',()=>{
box.classList.add('galaxyView');$('role').textContent='Galaxy of Projects · '+run.id
$('universe').style.setProperty('--planet',worlds[id%10][4])
$('universe').innerHTML='<div class="row cosmicHead"><button onclick="back()">← All planets</button><span class=spacer></span><b>'+successText(s)+'</b></div>'+
'<div class=scopeButtons>'+filters.slice(0,4).map(([key,a],i)=>'<button class="type'+(i-1)+'" '+(!a.length?'disabled':'')+'>'+(i?starSymbols[i-1]+' ':'')+key+' '+a.length+'</button>').join('')+'</div>'+
'<div class=observatory><div><div id=orbitSky></div><div class="row pages"><button id=earlier aria-label="Previous attempts">‹</button><small id=pageCount></small><button id=later aria-label="Next attempts">›</button><button id=spin></button></div></div><div class=reading><div id=focusStar></div><div id=why></div></div></div>'+
'<details class=directory><summary>Browse attempts as a list</summary><div id=starList></div></details>'
const chips=[...document.querySelectorAll('.scopeButtons button')]
function choose(index){mode=index;page=0;selectedRow=null;plot()}
chips.forEach((b,i)=>b.onclick=()=>choose(i))
const why=$('why')
if(reasons.length){
 why.innerHTML='<h3>Why fixes were held</h3>'+reasons.map(([reason,a],i)=>'<button class=reason data-index="'+(4+i)+'"><span>'+esc(reason)+'</span><b>'+a.length+' →</b></button>').join('')+
 (repeats.length?'<h3>Repeated locations</h3><small>These holds share a mutation range. Their causes may differ.</small>'+repeats.map(([key,a],i)=>'<button class=reason data-index="'+(4+reasons.length+i)+'"><span>'+esc(key.slice(repo.length+3))+'</span><b>'+a.length+' →</b></button>').join(''):'')
 why.querySelectorAll('button').forEach(b=>b.onclick=()=>{choose(+b.dataset.index);$('orbitSky').scrollIntoView({block:'nearest'})})
}else why.innerHTML='<div class=guide>'+(s.u?'Check the other attempts for unresolved work.':'All recorded attempts here were proven. Open a receipt to review its checks.')+'</div>'
function setSpin(){
 $('orbitSky').classList.toggle('still',paused)
 $('spin').textContent=paused?'▶ Orbit':'Ⅱ Orbit'
}
$('spin').onclick=()=>{paused=!paused;setSpin()}
$('earlier').onclick=()=>{page--;selectedRow=null;plot()}
$('later').onclick=()=>{page++;selectedRow=null;plot()}
function plot(){
 const [label,all]=filters[mode],limit=30,offset=page*limit,a=all.slice(offset,offset+limit)
 chips.forEach((el,k)=>el.setAttribute('aria-pressed',k===mode))
 why.querySelectorAll('button').forEach(el=>el.setAttribute('aria-pressed',+el.dataset.index===mode))
 $('earlier').disabled=page===0;$('later').disabled=offset+a.length>=all.length
 $('pageCount').textContent=(offset+1)+'–'+(offset+a.length)+' of '+all.length
 $('orbitSky').innerHTML='<canvas id=worldArt width=128 height=104></canvas>'+[0,1,2].map((k)=>{
 let start=[0,7,17][k],ring=a.slice(start,[7,17,30][k])
 if(!ring.length)return ''
 return '<div class="orbit ring'+k+'">'+ring.map((r,i)=>{
 let angle=Math.PI*2*i/ring.length+.45*k-.82,kind=starKind(r)
 return '<button aria-label="'+esc(r.id+' '+starTypes[kind])+'" class="satellite type'+kind+'" style="left:'+(50+50*Math.cos(angle))+'%;top:'+(50+50*Math.sin(angle))+'%" title="'+esc(r.id+' · '+r.status)+'"><span>'+starSymbols[kind]+'</span></button>'
 }).join('')+'</div>'
 }).join('')
 $('worldArt').getContext('2d').drawImage(planetArt(id),0,0)
 setSpin()
 const stars=Array.from($('orbitSky').querySelectorAll('.satellite'))
 function pick(r){
 selectedRow=r
 stars.forEach((star,i)=>star.setAttribute('aria-pressed',a[i]===r))
 const i=rows.indexOf(r),kind=starKind(r)
 $('focusStar').innerHTML='<div class=eyebrow>'+(mode>3?'FILTER · '+esc(label):'CHOOSE A STAR TO INSPECT A FIX')+'</div><h3 class="type'+kind+'">'+esc(r.id)+' · '+esc(r.status.replaceAll('_',' '))+'</h3><div class=filepath>'+esc(r.issue.file||'File unavailable')+(r.issue.line?' · line '+esc(r.issue.line):'')+'</div><p>'+esc(r.reason)+'</p>'+btn('Open receipt →','receipt('+i+')','primary')+pinButton(i)
 }
 stars.forEach((star,i)=>{
 star.onclick=()=>{pick(a[i]);tone(i%7)}
 star.onkeydown=e=>{if(!e.key.startsWith('Arrow'))return;e.preventDefault();let n=(i+(['ArrowRight','ArrowDown'].includes(e.key)?1:-1)+a.length)%a.length;stars[n].focus();pick(a[n])}
 })
 pick(a.includes(selectedRow)?selectedRow:a[0])
 $('starList').innerHTML=all.map(link).join('')
}
plot()
})
}
