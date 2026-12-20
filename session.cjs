// Each tab owns its ConPTY worker. Exiting this process also releases node-pty's
// Windows pipe reader, which can outlive the shell on a normal `exit`.
const pty = require('node-pty');
const {profile, shellEnv, size} = require('./core.cjs');
const fs = require('node:fs');
let term, closing = false, queued = 0;
function stop() {
  if (closing) return;
  closing = true;
  setTimeout(()=>process.exit(0), 1500).unref();
  if (!term) process.exit(0);
  term.resume();
  term.kill();
}
function send(message) {
  if (process.connected && !closing) process.send(message);
}
function start({kind, cols, rows}) {
  const {exe,args,cwd} = profile(kind);
  if (!fs.existsSync(exe) || !fs.existsSync(cwd)) throw Error('Missing shell or workspace: '+(!fs.existsSync(exe)?exe:cwd));
  term = pty.spawn(exe,args,{cwd,...size(cols,rows),useConptyDll:true,env:{...shellEnv(),KYRONA_START:kind}});
  term.onExit(({exitCode})=>{
    if (!process.connected || closing) process.exit(0);
    process.send({type:'exit',code:exitCode},()=>process.exit(0));
  });
  term.onData(data=>{
    queued+=data.length;
    if (queued>262144) term.pause();
    send({type:'data',data});
  });
  send({type:'ready',pid:term.pid});
}
if (process.send) {
  process.on('disconnect',stop);
  process.on('message',m=>{
    if (closing) return;
    try {
      if (m.type==='start' && !term) start(m);
      if (m.type==='input') term.write(m.data);
      if (m.type==='resize') { size(m.cols,m.rows); term.resize(m.cols,m.rows); }
      if (m.type==='ack') {
        const paused=queued>262144;
        queued=Math.max(0,queued-m.count);
        if (paused && queued<=262144) term.resume();
      }
      if (m.type==='close') stop();
    } catch (e) {
      send({type:'data',data:'\r\nKyrona: '+e.message+'\r\n'});
      stop();
    }
  });
}
