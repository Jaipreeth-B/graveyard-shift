const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
;(async()=>{
 const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge'})
 try{
 const p=await b.newPage({reducedMotion:'reduce'})
 await p.goto(require('url').pathToFileURL(require('path').resolve('Morning.html')).href)
 await p.evaluate(()=>document.fonts.ready)
 for(const width of [760,969,1360,390,320]){
 await p.setViewportSize({width,height:880})
 const result=await p.evaluate(()=>{
 openWatch()
 const texts=['Surgeon asked Tirion to fix javascript:S7773 lib/xlsx/xform/strings/text-xform.js:22','Surgeon committed 17d8b7828f3b579c67749a57486543c60f1904dd on night-shift/fix-NZfj5vCY (2 lines, Tirion completed, 51.843s)','x'.repeat(300)]
 const positions=new Set(),scroll=[]
 const check=()=>{
 const b=$('meet').getBoundingClientRect()
 positions.add([b.x,b.y,$('rewind').getBoundingClientRect().top].join('/'))
 if($('speech').scrollWidth>$('speech').clientWidth)throw Error('horizontal overflow')
 }
 for(const t of texts){$('speech').textContent=t;check();scroll.push($('speech').scrollHeight>$('speech').clientHeight)}
 $('speech').scrollTop=200
 for(let i=0;i<run.events.length;i+=31){scrub(i);check()}
 const top=$('speech').scrollTop
 leaveWatch()
 return {positions:[...positions],scroll,top}
 })
 console.log(width,result)
 assert.equal(result.positions.length,1)
 assert.equal(result.top,0)
 }
 }finally{await b.close()}
})()
