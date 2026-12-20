const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {profile, size, rates, shellEnv} = require('../core.cjs');
const home = 'C:\\Users\\Ky';
test('only fixed workspaces are accepted', () => {
  for (const name of ['__proto__','constructor','cmd /c start','../live','',undefined]) assert.throws(()=>profile(name,home));
  assert.equal(profile('shell',home).cwd,home);
  assert.equal(profile('jana',home).cwd,path.join(home,'Projects','jana-proof','site'));
  const trading = profile('trading',home);
  assert.match(trading.cwd,/live-v1$/);
  assert.deepEqual(trading.args, profile('shell',home).args);
  assert.equal(profile('pi',home).cwd,path.join(home,'Projects'));
  assert.match(profile('powershell',home).exe,/powershell\.exe$/i);
});
test('size remains within PTY limits',()=>{
  assert.deepEqual(size(92,34),{cols:92,rows:34});
  for(const n of [0,NaN,-1,1.5,5000,'33']) assert.throws(()=>size(n,24));
});
test('throughput uses elapsed time and rejects resets',()=>{
  assert.deepEqual(rates([10,20],[1010,720],2000),[500,350]);
  assert.equal(rates([20,20],[1,2],500),null);
  assert.equal(rates([0,0],[1,1],0),null);
});
test('child shell gets its own history and no inherited automation flags',()=>{
  const env = shellEnv({Path:'test',ELECTRON_RUN_AS_NODE:'1',NODE_OPTIONS:'--inspect',BASH_ENV:'oops',HISTFILE:'external',PI_SESSION_ID:'other'},home);
  assert.equal(env.HOME,home); assert.equal(env.TERM,'xterm-256color');
  for (const k of ['ELECTRON_RUN_AS_NODE','NODE_OPTIONS','BASH_ENV','HISTFILE','PI_SESSION_ID']) assert.equal(env[k],undefined);
});
