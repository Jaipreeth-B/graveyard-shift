const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
;(async()=>{const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge'});try{
for(const width of [1360,390]){
let p=await b.newPage({viewport:{width,height:900},reducedMotion:'reduce'}),errors=[]
p.on('pageerror',e=>{console.log(e.message);errors.push(e)})
await p.goto(require('url').pathToFileURL(require('path').resolve('Morning.html')).href)
await p.waitForTimeout(450)
await p.screenshot({path:width+'.png'})
console.log(await p.locator('#stats').textContent())
await p.evaluate(()=>{
for(let r of DATA.shifts){
$('shift').value=r.id;load()
for(let j=0;j<7;j++){visit(j);closeBox()}
for(let i=0;i<projects.length;i++){island(i);closeBox()}
for(let i=0;i<rows.length;i++){receipt(i);closeBox();arena(i);closeBox()}
for(let i=0;i<6;i++){challenge();tamper(i);if($('check').querySelector('button'))verify();closeBox()}
for(let i=0;i<DATA.drills.length;i++){drill(i);closeBox()}
trial();verdict(1);xml(true);if(!$('xml').textContent.endsWith('4'))throw Error('xml');closeBox()
compare();closeBox();cpal();closeBox();ask();answer(1);answer(2);closeBox()
$('time').value=5000;scrub()
}
$('shift').value=DATA.selected;load()
})
await p.click('#meet');await p.locator('#steps .primary').click();await p.keyboard.press('Escape')
console.log(width,await p.evaluate(()=>[document.body.scrollWidth,DATA.drills.length,summary(archive),groups()[0]?.[1].length]))
assert.equal(errors.length,0);await p.close()
}
}finally{await b.close()}})()
