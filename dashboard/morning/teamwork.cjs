const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
;(async()=>{const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge'});try{
const p=await b.newPage(),errors=[]
p.on('pageerror',e=>errors.push(e.message))
await p.goto(require('url').pathToFileURL(require('path').resolve('Morning.html')).href)
const nights=await p.evaluate(()=>DATA.shifts.map(r=>{$('shift').value=r.id;load();brief(1);const words=body.innerText,event=run.events.findLast(e=>e[1]==='report.teamwork');closeBox();return {id:r.id,team:r.team,words,said:event?.[2],spoken:event&&spoken(event),fixes:rows.length,slips:run.events.filter(e=>e[1]==='surgeon.failed').length}}))
for(const n of nights){
if(!n.team){assert(!n.words.includes('Teamwork check'),n.id);continue}
assert(n.words.includes(n.said),n.id+' shows what the saved report says')
if(n.team.status==='watch'){
assert.match(n.words,/a warning, not a failed fix/);assert.match(n.spoken,/warning/)
if(n.team.ready===n.team.total&&!n.team.failed){assert(n.words.includes('We did '+n.fixes+' fixes, so Scout passed work to Surgeon '+n.team.handed+' times'));assert(n.words.includes('All '+n.team.total+' fixes passed this check one by one'));assert.equal(/Tirion had/.test(n.words),n.slips>0,'a Tirion error is not hidden')}}
if(n.team.status==='blocked'){assert.match(n.words,/some hand-offs failed/);assert(!n.words.includes('not a failed fix'))}
console.log(n.id,n.team.status,n.team.ready+'/'+n.team.total)}
assert.deepEqual(errors,[]);console.log('PASS teamwork check explained')
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)})
