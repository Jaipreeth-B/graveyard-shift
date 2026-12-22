"""Exercise discovery and a partial-to-complete handover with synthetic copies."""
from pathlib import Path
import tempfile,os,json,subprocess,shutil,sys
here=Path(__file__).resolve().parent
src=here.parents[1]
with tempfile.TemporaryDirectory() as tmp:
    p=Path(tmp)
    for f in ('build.py','index.html','art.js','watch.js','galaxy.js','extras.js','print.js','dawn.js','landscape.js','night.js','style.css','app.js'):shutil.copy(here/f,p)
    shutil.copytree(src/'dashboard/fonts',p/'dashboard/fonts')
    shift=p/'runs/2026-12-22T2201-shift'
    fix=shift/'fix-01'
    fix.mkdir(parents=True)
    (shift/'shift.json').write_text(json.dumps(dict(startedAt='2026-12-22T22:01:00+05:30',options=dict(hours=6.5),fixes=[])))
    (shift/'log.jsonl').write_text('{"at":"2026-12-22T22:01:00+05:30","event":"shift.started","message":"</script>"}\n{"partial":')
    def build():
        files={f:f.read_bytes() for f in shift.rglob('*') if f.is_file()}
        subprocess.run([sys.executable,'-B',p/'build.py'],env={**os.environ,'GUILD_ROOT':tmp},check=True)
        assert files=={f:f.read_bytes() for f in shift.rglob('*') if f.is_file()}
        text=(p/'Morning.html').read_text().split('const DATA=')[1].splitlines()[0]
        assert '</script>' not in text
        d=json.loads(text)
        assert d['selected']==shift.name
        return d['shifts'][0]
    a=build()
    assert a['warnings'] and a['rows'][0]['status']=='unfinished'
    s=json.loads((shift/'shift.json').read_text())
    s['fixes']=[dict(runId='fix-01',target='geodesy',outcome='refused',reason='Synthetic test')]
    (shift/'shift.json').write_text(json.dumps(s))
    (shift/'done.json').write_text(json.dumps(dict(finishedAt='2026-12-23T04:31:00+05:30',counts=dict(tried=1,refused=1))))
    (fix/'state.json').write_text(json.dumps({'steps':{
        'surgeon_fix':{'commit':'a'*40},'prover_land':{'landed':False,'stagingCommit':'b'*40}}}))
    b=build()
    assert b['rows'][0]['sha']=='a'*40
    assert b['rows'][0]['land']['observedStagingTip']=='b'*40
    assert 'stagingCommit' not in b['rows'][0]['land']
    assert b['rows'][0]['status']=='refused' and b['finish']
    if '--browser' in sys.argv:
        shutil.copy(p/'Morning.html',here/'Synthetic-test.html')
    (p/'watch.js').write_text('')
    before=(p/'Morning.html').read_bytes()
    result=subprocess.run([sys.executable,'-B',p/'build.py'],env={**os.environ,'GUILD_ROOT':tmp},capture_output=True)
    assert result.returncode and b'Missing report component' in result.stderr and (p/'Morning.html').read_bytes()==before
    print('PASS: discovery, partial snapshot, completed receipt, escaped HTML, unchanged inputs')
