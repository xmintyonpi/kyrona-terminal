const {test}=require('node:test');
const assert=require('node:assert/strict');
const {fork}=require('node:child_process');
const {once}=require('node:events');

for (const kind of ['shell','powershell']) {
  test(`${kind}: real PTY, resize, command, clean tab teardown`, {timeout:24000},async()=>{
    const child=fork(require.resolve('../session.cjs'),[],{windowsHide:true});
    const exited=once(child,'exit');
    let output='',sent=false,code,pid;
    const timer=setTimeout(()=>child.kill(),19000);
    child.on('message',m=>{
      if (m.type==='ready') pid=m.pid;
      if (m.type==='exit') code=m.code;
      if (m.type!=='data') return;
      output+=m.data;
      if(!sent && (kind==='shell'?output.includes('❯'):/PS .+>/.test(output))) {
        sent=true;
        child.send({type:'resize',cols:112,rows:32});
        const data=kind==='shell'?'jana && test -f public/index.html && markets && test -f run.py && projects && type health >/dev/null && type pi >/dev/null && test -z "$HISTFILE" && printf "passed:%d\\n" $((20+22)); exit $?\r':"Write-Output ('passed:' + (20+22))\r";
        child.send({type:'input',data});
      }
      if(kind==='powershell' && output.includes('passed:42') && child.connected) child.send({type:'close'});
    });
    child.send({type:'start',kind,cols:105,rows:30});
    const [rc]=await exited;
    clearTimeout(timer);
    assert.equal(rc,0,output.slice(0,250));
    if(kind==='shell') {assert.equal(code,0);assert.match(output,/Welcome back, Ky/);}
    assert.match(output,/passed:42/);
    assert.ok(pid>0);
    assert.throws(()=>process.kill(pid,0),{code:'ESRCH'});
  });
}
