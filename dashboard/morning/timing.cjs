const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
;(async()=>{const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge'});try{
const p=await b.newPage(),errors=[]
p.on('pageerror',e=>errors.push(e.message))
await p.goto(require('url').pathToFileURL(require('path').resolve('Morning.html')).href)
await p.evaluate(()=>{recap();window.started=performance.now()})
await p.waitForFunction(()=>document.querySelector('#toggle').textContent.includes('Replay'),null,{timeout:50000})
const result=await p.evaluate(()=>[performance.now()-window.started,filmIndex,document.querySelector('#caption h2').textContent])
console.log('Autoplay',result)
assert.equal(result[1],6);assert(result[0]>=41900&&result[0]<45000);assert.deepEqual(errors,[])
}finally{await b.close()}})()
