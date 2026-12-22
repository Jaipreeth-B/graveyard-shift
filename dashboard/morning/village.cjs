const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
;(async()=>{let b=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge'})
try{
let errors=[],page=async o=>{let p=await b.newPage({viewport:{width:1280,height:900},...o});p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message));await p.goto(require('url').pathToFileURL(require('path').resolve('Morning.html')).href);await p.click('#skip').catch(()=>{});await p.waitForTimeout(500);let r=await p.locator('#sky').boundingBox();return {p,at:(x,y)=>[r.x+x/600*r.width,r.y+y/220*r.height]}}
let drag=async(p,from,to)=>{await p.mouse.move(...from);await p.mouse.down();await p.mouse.move(...to,{steps:6});await p.mouse.up()}
let mid=async(p,s)=>{let r=await p.locator(s).boundingBox();return [r.x+r.width/2,r.y+r.height/2]}
let {p,at}=await page()
await drag(p,await mid(p,'#p2'),at(300,70))
assert.equal(await p.evaluate(()=>village.toys[2].mode),'fly')
assert.equal(await p.evaluate(()=>box.open),false,'throwing a guide must not open a window')
await p.waitForFunction(()=>village.toys.every(t=>!t.mode),null,{timeout:20000})
await p.click('#p2');assert.equal(await p.evaluate(()=>box.open),true);await p.evaluate(()=>closeBox())
await drag(p,at(300,46),at(300,106));await p.waitForFunction(()=>village.dusk>.9)
await p.mouse.click(...at(262,34));await p.waitForFunction(()=>village.dusk<.1)
let calm=await page({reducedMotion:'reduce'})
await drag(calm.p,await mid(calm.p,'#p4'),calm.at(300,60))
assert.equal(await calm.p.evaluate(()=>village.toys[4].mode),'')
assert.deepEqual(errors,[])
console.log('PASS: throw, walk home, click, night, day, motion off')
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)})
