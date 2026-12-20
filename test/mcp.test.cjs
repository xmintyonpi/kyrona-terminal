'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {ROBINHOOD,ensureRegistry,registryPath,mcpStatus,clients}=require('../mcp.cjs');

test('Robinhood MCP preset uses Streamable HTTP and the trading endpoint',()=>{
  assert.equal(ROBINHOOD.name,'robinhood-trading');
  assert.equal(ROBINHOOD.transport,'http');
  assert.equal(ROBINHOOD.url,'https://agent.robinhood.com/mcp/trading');
  assert.equal(ROBINHOOD.mode,'read-first / isolated MCP account');
});
test('registry is written as clean JSON, keeps other servers, and is not rewritten when unchanged',()=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'kyrona-mcp-'));
  try {
    fs.mkdirSync(path.join(home,'.kyrona'),{recursive:true});
    fs.writeFileSync(registryPath(home),JSON.stringify({schema:'kyrona.mcp-servers/1',mcpServers:{other:{transport:'http',url:'https://example.com/mcp'}}}));
    assert.equal(ensureRegistry(home).changed,true);
    assert.equal(ensureRegistry(home).changed,false);
    const text=fs.readFileSync(registryPath(home),'utf8');
    const j=JSON.parse(text);
    assert.ok(text.endsWith('\n'));
    assert.equal(j.mcpServers.other.url,'https://example.com/mcp');
    assert.deepEqual(fs.readdirSync(path.join(home,'.kyrona')),['mcp-servers.json']);
    const s=mcpStatus(home);
    assert.equal(s.saved,true);
    assert.deepEqual(s.clients.map(c=>c.state),['not configured','not installed','not installed','not installed']);
  } finally { fs.rmSync(home,{recursive:true,force:true}); }
});
test('client check finds robinhood-trading in Pi JSON, Codex TOML and Cursor JSON',()=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'kyrona-mcp-'));
  try {
    fs.mkdirSync(path.join(home,'.pi','agent'),{recursive:true});
    fs.writeFileSync(path.join(home,'.pi','agent','mcp.json'),JSON.stringify({mcpServers:{'robinhood-trading':{url:ROBINHOOD.url}}}));
    fs.mkdirSync(path.join(home,'.codex'),{recursive:true});
    fs.writeFileSync(path.join(home,'.codex','config.toml'),'[mcp_servers.node_repl]\ncommand = "x"\n\n[mcp_servers.robinhood-trading]\nurl = "'+ROBINHOOD.url+'"\n');
    fs.mkdirSync(path.join(home,'.cursor'),{recursive:true});
    fs.writeFileSync(path.join(home,'.cursor','mcp.json'),JSON.stringify({mcpServers:{'robinhood-trading':{url:'https://wrong.example'}}}));
    assert.deepEqual(clients(home).map(c=>c.id+':'+c.state),['pi:wired','codex:wired','cursor:not wired','claude:not installed']);
  } finally { fs.rmSync(home,{recursive:true,force:true}); }
});
test('Robinhood MCP panel is present and UI files keep the dash rules',()=>{
  const root=path.join(__dirname,'..');
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.match(html,/data-quick="robinhood"/);
  assert.match(html,/id="mcp-panel"/);
  assert.match(html,/id="mcp-login"/);
  for (const f of ['mcp.cjs','panel.js','renderer.js','main.cjs','preload.cjs','index.html','styles.css','README.md']) {
    const text=fs.readFileSync(path.join(root,f),'utf8');
    assert.ok(!text.includes('\u2014'),f+' has an em dash');
    assert.ok(!text.split('\n').some(l=>/^\s*-{4,}\s*$/.test(l)),f+' has a dash divider');
  }
});
