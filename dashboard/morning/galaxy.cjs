const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
;(async()=>{const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge'});try{
for(let width of [1360,760,390]){
const p=await b.newPage({viewport:{width,height:1020},reducedMotion:'reduce'}),errors=[]
p.setDefaultTimeout(5000)
p.on('pageerror',e=>{errors.push(e.message);console.error(e)})
await p.goto(require('url').pathToFileURL(require('path').resolve('Morning.html')).href)
await p.evaluate(()=>{$('shift').value=archive.id;load()})
await p.evaluate(()=>document.fonts.ready)
await p.locator('#adventures button').nth(3).click()
if(width!==760)await p.locator('dialog').screenshot({path:'Galaxy'+width+'.png'})
await p.click('.navigator')
assert.match(await p.locator('#pageCount').textContent(),/of 22/)
await p.getByText('← All planets').click()
await p.locator('.planetCard').filter({hasText:'opentype.js'}).click()
if(width===1360)await p.locator('dialog').screenshot({path:'Planet.png'})
await p.locator('button.reason').last().click()
await p.locator('.satellite').first().click()
await p.click('#focusStar .primary')
await p.click('#steps button')
assert(!await p.isVisible('#steps'),'the planet window has one way back')
assert(await p.isVisible('#focusStar'))
await p.keyboard.press('Escape')
let totals=await p.evaluate(()=>{
let totals=[]
for(let r of DATA.shifts){
$('shift').value=r.id;load();constellation()
let cards=[...document.querySelectorAll('.planetCard')]
if(cards.length!==new Set(rows.map(x=>x.repo)).size)throw Error('project count')
if(box.scrollWidth>box.clientWidth+2)throw Error('overview overflow')
let ids=new Set
for(let world of galaxyProjects()){
inspectWorld(world)
if(box.scrollWidth>box.clientWidth+2)throw Error('detail overflow')
do{
for(let b of $('orbitSky').querySelectorAll('.satellite')){
b.click()
const id=b.title.split(' · ')[0];ids.add(id)
if(!$('focusStar').textContent.includes(id))throw Error('wrong receipt')
}
if($('later').disabled)break
$('later').click()
}while(true)
for(const chip of document.querySelectorAll('.scopeButtons button'))if(!chip.disabled)chip.click()
back()
}
if(ids.size!==rows.length)throw Error('missing attempts')
totals.push(ids.size);closeBox()
}
return totals})
console.log(width,totals);assert.deepEqual(errors,[])
await p.close()}
}finally{await b.close()}})()
