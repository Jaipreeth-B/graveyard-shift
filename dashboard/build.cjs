const fs=require('fs'),path=require('path')
process.chdir(__dirname)
const old=fs.readFileSync('reports/judge-v4-original.html','utf8')
const block=k=>old.split('<section aria-labelledby="'+k+'">')[1].split('</section>')[0]
const rows=[...old.matchAll(/<article class="proof-card"[^>]*>(.*?)<\/article>/gs)].map(m=>{
const s=m[1],pick=r=>s.match(r)?.[1],dd=[...s.matchAll(/<dd>(.*?)<\/dd>/g)].map(x=>x[1])
return [pick(/<strong>(.*?)<\/strong>/),pick(/<span[^>]*>(.*?)<\/span>/),pick(/<h3>(.*?)<\/h3>/),pick(/<p>(.*?)<\/p>/),...dd.slice(0,5),pick(/href="(.*?)"/)]
})
const actions=[...old.matchAll(/<article class="recommendation">(.*?)<\/article>/gs)].map(m=>m[1])
if(rows.length!==175||actions.length!==55||rows.some(r=>!r[9]))throw Error('data mismatch')
let font='',licenses=''
for(const [name,weight] of [['jersey-10',400],['nunito',700],['nunito',800]]){
const dir=path.join(__dirname,'fonts',name)
font+='@font-face{font-family:'+name+';font-weight:'+weight+';src:url(data:font/woff2;base64,'+fs.readFileSync(path.join(dir,name+'-latin-'+weight+'-normal.woff2')).toString('base64')+') format("woff2")}'
if(weight!==800)licenses+=fs.readFileSync(path.join(dir,'LICENSE'),'utf8')
}
let page=fs.readFileSync('pixel.html','utf8').replace('/*FONT*/',()=>font).replace('/*DATA*/',()=> 'const rows='+JSON.stringify(rows)+', actions='+JSON.stringify(actions)).replace('<!--SOURCES-->',()=>block('receipts')).replace('<!--FAILURES-->',()=>old.split('<section id="recovery">')[1].split('</section>')[0]).replace('</html>',()=>'</html><!--'+licenses.replaceAll('--','â€”')+'-->')
const guildPart=ext=>fs.readFileSync('guild.'+ext,'utf8').replace(/^\uFEFF/,'')
page=page.replace('</style>',()=>guildPart('css')+'</style>').replace('<main class="wrap">',m=>m+guildPart('html')).replace('</script>',()=>guildPart('js')+'</script>')
const gamePart=ext=>fs.readFileSync('game.'+ext,'utf8')
page=page.replace('</style>',()=>gamePart('css')+'</style>').replace('<section id="guild">',m=>m+gamePart('html')).replace('</script>',()=> 'const times='+JSON.stringify(require('./guild-times.json'))+';'+gamePart('js')+'</script>')
const followup={live:require('./reports/v6-live.json'),morning:require('./reports/v6-offline/2026-12-19T1623-shift/summary.json'),audit:require('./reports/v6-offline/comparison.json'),checks:require('./reports/v6-offline/checks.json')}
page=page.replace('</script>',()=> 'const followupData='+JSON.stringify(followup).replaceAll('<','\\u003c')+';'+fs.readFileSync('v6-panel.js','utf8')+'</script>')
page=page.replace('</script>',()=> 'const readinessData='+JSON.stringify(require('./reports/v7-readiness.json')).replaceAll('<','\\u003c')+';'+fs.readFileSync('v7-panel.js','utf8')+'</script>')
fs.mkdirSync(path.join(__dirname,'../docs'),{recursive:true})
fs.writeFileSync(path.join(__dirname,'../docs/village.html'),page)

