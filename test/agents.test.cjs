'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {MODELS,defaults,validate,saveAgent,listAgents,slug}=require('../agents.cjs');

test('model presets keep local Ky models and free fallbacks, with no Venice',()=>{
  assert.deepEqual(MODELS.map(m=>m.id),['ky-local','qwen3-4b','gemma-2-2b','gemini-flash-latest','openrouter/free']);
  assert.equal(MODELS[0].file,'ky-Q4_K_M.gguf');
  assert.doesNotMatch(JSON.stringify(MODELS)+JSON.stringify(defaults()),/venice/i);
  assert.equal(defaults().profile.name,'Ky');
  assert.match(defaults().profile.systemPrompt,/hold on lemme see what setup u got here/);
});
test('profile validation rejects bad names and unknown or removed models',()=>{
  assert.throws(()=>validate({name:'',model:'ky-local'}));
  assert.throws(()=>validate({name:'!!!',model:'ky-local'}));
  assert.throws(()=>validate({name:'Ky',model:'venice-uncensored'}));
  assert.throws(()=>validate({name:'Ky',model:'toString'}));
  assert.equal(slug('My Agent!'),'my-agent');
});
test('saving writes clean JSON in ~/.kyrona/agents and lists it back',()=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'kyrona-agents-'));
  try {
    const res=saveAgent({name:'Ky',model:'ky-local',mode:'execute_narrowly',systemPrompt:'Be Ky.\r\nBe kind.',
      tools:{git:true,shell:false,unknown:true},luaPlugins:{themes:true}},home);
    assert.equal(res.file,path.join(home,'.kyrona','agents','ky.json'));
    const text=fs.readFileSync(res.file,'utf8');
    const p=JSON.parse(text);
    assert.equal(p.schema,'kyrona.agent/1');
    assert.equal(p.modelFile,'ky-Q4_K_M.gguf');
    assert.equal(p.endpoint,'http://127.0.0.1:8080/v1');
    assert.equal(p.mode,'execute_narrowly');
    assert.equal(p.systemPrompt,'Be Ky.\nBe kind.');
    assert.deepEqual(p.tools,{shell:false,files:false,git:true,gpuStatus:false,health:false,web:false});
    assert.equal(p.luaPlugins.themes,true);
    assert.equal(p.unknown,undefined);
    assert.ok(text.endsWith('\n'));
    assert.deepEqual(fs.readdirSync(path.dirname(res.file)),['ky.json']);
    saveAgent({name:'Cloud helper',model:'openrouter/free'},home);
    const list=listAgents(home);
    assert.deepEqual(list.map(a=>a.id),['cloud-helper','ky']);
    assert.equal(list[0].profile.provider,'openrouter');
  } finally { fs.rmSync(home,{recursive:true,force:true}); }
});
test('Kyrona Terminal UI files have no Venice defaults and no dash dividers',()=>{
  const root=path.join(__dirname,'..');
  for (const f of ['index.html','renderer.js','panel.js','main.cjs','preload.cjs','agents.cjs','core.cjs','kyrona.bash','styles.css']) {
    const text=fs.readFileSync(path.join(root,f),'utf8');
    assert.doesNotMatch(text,/venice/i,f);
    assert.ok(!text.includes('\u2014'),f+' has an em dash');
    assert.ok(!text.split('\n').some(l=>/^\s*-{4,}\s*$/.test(l)),f+' has a dash divider');
  }
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  for (const q of ['gpu','health','git','clear','agent']) assert.match(html,new RegExp('data-quick="'+q+'"'));
  assert.match(html,/id="agent-panel"/);
  assert.match(html,/id="agent-save"/);
});
