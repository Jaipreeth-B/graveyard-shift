const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
;(async()=>{const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge'});try{
for(let width of [1360,390]){
const p=await b.newPage({viewport:{width,height:900},reducedMotion:'reduce'}),errors=[]
p.setDefaultTimeout(4000)
p.on('pageerror',e=>{errors.push(e);console.error(e)})
await p.goto(require('url').pathToFileURL(require('path').resolve('Morning.html')).href)
await p.getByText('▶ Watch 42s recap').click()
await p.click('#next');await p.click('#next')
if(width>400)await p.locator('dialog').screenshot({path:'Chapter.png'})
await p.click('#source');await p.getByText('Inspect receipt').click()
await p.getByText('☆ Pin for review').click()
await p.keyboard.press('Escape')
await p.click('#book')
const download=p.waitForEvent('download')
await p.getByText('Save handover ↓').click()
console.log(width,(await download).suggestedFilename())
await p.keyboard.press('Escape')
await p.click('#meet')
for(let i=0;i<7;i++){
assert.equal(await p.locator('.route .here').count(),1)
assert.equal(await p.locator('#box').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)
if(i===3&&width>400)await p.locator('dialog').screenshot({path:'Trial.png'})
await p.click('#steps .primary')}
await p.evaluate(()=>{for(let r of DATA.shifts){$('shift').value=r.id;load();recap();for(let j=0;j<7;j++)$('filmRail').children[j].click();closeBox()}})
assert.equal(errors.length,0)
await p.close()}
}finally{await b.close()}})()
