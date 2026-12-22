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
await p.evaluate(()=>{launch(3,400,80,-9,-4);launch(5,290,90,6,-5)});await p.waitForFunction(()=>village.toys.every(t=>!t.mode),null,{timeout:20000})
await p.click('#p2');assert.equal(await p.evaluate(()=>box.open),true);await p.evaluate(()=>closeBox())
await drag(p,at(300,46),at(300,106));await p.waitForFunction(()=>village.dusk>.9&&village.rise===1)
assert(await p.evaluate(()=>village.lanterns.length===rows.filter(r=>r.status==='proven').length&&village.lanterns.every(l=>rows[l.row].status==='proven')),'one lantern for each proven fix')
let light=await p.evaluate(()=>({x:village.lanterns[4].x,y:village.lanterns[4].y,id:rows[village.lanterns[4].row].id}));await p.mouse.click(...at(light.x,light.y))
assert((await p.textContent('#title')).includes(light.id),'a lantern opens its own proof');await p.evaluate(()=>closeBox())
await p.mouse.click(...at(262,34));await p.waitForFunction(()=>village.dusk<.1)
let hand=await page({viewport:{width:390,height:844},hasTouch:true,isMobile:true}),cdp=await hand.p.context().newCDPSession(hand.p)
let swipe=async(a,b)=>{let send=(type,q)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:q?[{x:q[0],y:q[1],id:1}]:[]});await send('touchStart',a);for(let i=1;i<9;i++){await send('touchMove',[a[0]+(b[0]-a[0])*i/8,a[1]+(b[1]-a[1])*i/8]);await hand.p.waitForTimeout(16)}await send('touchEnd')}
await swipe(await mid(hand.p,'#p0'),hand.at(340,70));assert.equal(await hand.p.evaluate(()=>village.toys[0].mode),'fly','a finger can throw')
await hand.p.waitForFunction(()=>village.toys.every(t=>!t.mode),null,{timeout:20000})
let top=await hand.p.evaluate(()=>scrollY);await swipe(hand.at(300,46),hand.at(300,106));await hand.p.waitForFunction(()=>village.dusk>.9);assert.equal(await hand.p.evaluate(()=>scrollY),top,'pulling the sun must not scroll')
let calm=await page({reducedMotion:'reduce'})
await drag(calm.p,await mid(calm.p,'#p4'),calm.at(300,60))
assert.equal(await calm.p.evaluate(()=>village.toys[4].mode),'')
assert.deepEqual(errors,[])
console.log('PASS: throw, walk home, click, night, day, finger, motion off')
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)})
