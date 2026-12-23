const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
;(async()=>{const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge'});try{
for(let width of [1360,390]){
const p=await b.newPage({viewport:{width,height:970},reducedMotion:'reduce'}),errors=[]
p.setDefaultTimeout(5000)
p.on('pageerror',e=>{errors.push(e.message);console.error(e)})
await p.goto(require('url').pathToFileURL(require('path').resolve('Morning.html')).href)
await p.evaluate(()=>{$('shift').value=archive.id;load()})
await p.evaluate(()=>document.fonts.ready)
const choose=async i=>p.locator('#adventures button').nth(i).click(),close=async()=>p.keyboard.press('Escape')
async function download(name,save){let event=p.waitForEvent('download',{timeout:15000}).catch(()=>null);await p.getByText(name,{exact:true}).click();let file=await event;if(width>500)await file.saveAs(save);console.log(file.suggestedFilename())}
await p.click('#sound');await choose(0)
await p.evaluate(()=>{let i=run.events.findIndex(e=>e[1]==='prover.mutation');scrub(i)})
if(width>500)await p.locator('#scene').screenshot({path:'Night.png'})
await p.evaluate(()=>scrub(run.events.findIndex(e=>e[1]==='drill.kill')))
assert(await p.isVisible('#blackout'))
await p.getByText('Exit replay').click()
await choose(1);await download('Download PDF ↓','Midnight-Times.pdf');await close()
await choose(2)
for(let n of [1,0,2]){await p.locator('#choices button').nth(n).click();await p.click('#advance')}
await p.fill('#badgeName','Mohana');await download('Download badge ↓','Badge.png');await close()
await choose(3);assert.equal(await p.locator('.planetCard').count(),5)
await p.locator('.planetCard').first().click();await p.locator('.satellite').first().click()
if(width>500)await p.locator('dialog').screenshot({path:'Orbit.png'})
await p.click('#focusStar .primary');await close()
await p.evaluate(()=>chatAt());await p.click('#allTalk');assert.equal(await p.locator('.bubble').count(),7);await close()
await p.evaluate(()=>photo());await p.selectOption('#light',{index:2});await p.click('#pose');await p.click('#shutter');await download('Save portrait PNG ↓','Portrait.png');await close()
await p.click('#sound')
await p.evaluate(()=>{for(let r of DATA.shifts){$('shift').value=r.id;load();openWatch();stepEvent(1);leaveWatch();paper();closeBox();constellation();if(document.querySelectorAll('.planetCard').length!==projects.length)throw Error('stars');closeBox();chatAt();closeBox();photo();closeBox();game();closeBox()}})
console.log('width',width,await p.evaluate(()=>document.body.scrollWidth))
assert.deepEqual(errors,[])
await p.close()}
}finally{await b.close()}})()
