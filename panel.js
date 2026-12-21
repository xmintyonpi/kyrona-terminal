'use strict';
// Quick action buttons and the Build Your Agent panel. Uses the shared globals from renderer.js.
(function(){
const panel=$('agent-panel');
const bashLike=t=>t && !t.exited && t.kind!=='powershell' && t.kind!=='pi';
const BASH={
  gpu:'nvidia-smi',
  health:'health; echo; echo "Local listeners on 127.0.0.1:"; netstat -an | grep "127.0.0.1" | grep -i "listen" | head -n 25',
  git:'git status --short --branch 2>/dev/null || git -C ~/Projects/kyrona-terminal status --short --branch',
  projects:'projects',
  ky:'cd ~/Projects/ky-small-llm && ls -la',
  agents:'ls -la ~/.kyrona/agents 2>/dev/null || echo "No saved agents yet. Click Build Your Agent to make one."',
  clear:'clear'
};
const POWERSHELL={
  gpu:'nvidia-smi',
  health:'Get-CimInstance Win32_OperatingSystem | Select-Object LastBootUpTime,@{n="Free RAM (GB)";e={[math]::Round($_.FreePhysicalMemory/1MB,1)}}; Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object LocalAddress -eq "127.0.0.1" | Sort-Object LocalPort | Format-Table LocalAddress,LocalPort,OwningProcess',
  git:'git status --short --branch 2>$null; if ($LASTEXITCODE -ne 0) { git -C \"$HOME\\Projects\\kyrona-terminal\" status --short --branch }',
  projects:'Set-Location "$HOME\\Projects"',
  ky:'Set-Location "$HOME\\Projects\\ky-small-llm"; Get-ChildItem',
  agents:'if (Test-Path "$HOME\\.kyrona\\agents") { Get-ChildItem "$HOME\\.kyrona\\agents" } else { "No saved agents yet. Click Build Your Agent to make one." }',
  clear:'Clear-Host'
};
// Clear any half typed line first (for example the Robinhood sign-in command, which is typed without Enter)
// so the quick action does not get glued onto it.
function runQuick(name){
  closePanel(false);
  closeMcp(false);
  closeWatcher(false);
  if(active && !active.exited && active.kind==='powershell'){
    api.input(active.id,'\x1b'+POWERSHELL[name]+'\r');active.term.focus();return;
  }
  if(bashLike(active)){api.input(active.id,'\x15'+BASH[name]+'\r');active.term.focus();return;}
  // No usable shell (none open, exited, or the Pi assistant tab): open a fresh Git Bash and run it there.
  if(tabs.size>=12){$('state').textContent='12 tabs maximum';return;}
  start('shell');
  pendingCommand={id:serial,text:BASH[name]};
}
for(const b of document.querySelectorAll('[data-quick]'))b.onclick=()=>{
  const q=b.dataset.quick;
  if(q==='agent'){closeMcp(false);closeWatcher(false);return openPanel();}
  if(q==='robinhood'){closePanel(false);closeWatcher(false);return openMcp();}
  if(q==='watcher'){closePanel(false);closeMcp(false);return openWatcher();}
  runQuick(q);
};

// Build Your Agent
let config=null, saved=[];
function checks(box,list,values,prefix){
  box.replaceChildren();
  for(const item of list){
    const label=document.createElement('label');label.className='check';
    const input=document.createElement('input');input.type='checkbox';input.dataset[prefix]=item.id;input.checked=!!(values && values[item.id]);
    label.append(input,document.createTextNode(item.label));box.append(label);
  }
}
function readChecks(box,prefix){
  const out={};
  for(const input of box.querySelectorAll('input[type=checkbox]'))out[input.dataset[prefix]]=input.checked;
  return out;
}
function modelNote(){
  const m=config?.models.find(x=>x.id===$('agent-model').value);
  $('agent-model-note').textContent=!m?'':m.kind==='local'
    ?(m.fileFound?'Local model file: '+m.file+' at '+m.endpoint+'. The GPU stays off until you approve starting it.'
      :'Local model file '+m.file+' was not found on this PC, so this profile cannot run locally yet. Pick a free cloud fallback to use it now.')
    :'Free cloud fallback through '+m.provider+'. Uses the key already set up in Pi.';
}
function fill(p){
  $('agent-name').value=p.name??'';
  if(config.models.some(m=>m.id===p.model))$('agent-model').value=p.model;
  $('agent-mode').value=config.modes.includes(p.mode)?p.mode:'reason_broadly';
  $('agent-prompt').value=p.systemPrompt??'';
  checks($('agent-tools'),config.tools,p.tools,'tool');
  checks($('agent-plugins'),config.plugins,p.luaPlugins,'plugin');
  modelNote();
}
async function refreshSaved(selectId){
  saved=await api.agents.list()||[];
  const sel=$('agent-saved');
  sel.replaceChildren(new Option(saved.length?'Load a saved profile ('+saved.length+')':'No saved profiles yet',''));
  for(const a of saved)sel.append(new Option(a.name+' ('+a.model+')',a.id));
  sel.value=selectId && saved.some(a=>a.id===selectId)?selectId:'';
}
async function openPanel(){
  if(!config){
    config=await api.agents.defaults();
    if(!config){$('state').textContent='Build Your Agent is unavailable';return;}
    const sel=$('agent-model');
    for(const m of config.models)sel.append(new Option(m.label,m.id));
    $('agent-dir').textContent='Saved in '+config.dir;
    fill(config.profile);
  }
  await refreshSaved();
  panel.hidden=false;
  $('agent-status').textContent='';
  $('agent-name').focus();
}
function closePanel(focus=true){
  if(panel.hidden)return;
  panel.hidden=true;
  if(focus)focusShell();
}
$('agent-open').onclick=()=>{closeMcp(false);closeWatcher(false);panel.hidden?openPanel():closePanel();};
$('agent-close').onclick=()=>closePanel();
$('agent-model').onchange=modelNote;
$('agent-reset').onclick=()=>{if(config){fill(config.profile);$('agent-status').textContent='Reset to Ky defaults (not saved yet)';}};
$('agent-saved').onchange=()=>{
  const a=saved.find(x=>x.id===$('agent-saved').value);
  if(a){fill({...a.profile,name:a.profile.name??a.name});$('agent-status').textContent='Loaded '+a.name;}
};
$('agent-form').onsubmit=async e=>{
  e.preventDefault();
  const profile={
    name:$('agent-name').value, model:$('agent-model').value, mode:$('agent-mode').value,
    systemPrompt:$('agent-prompt').value,
    tools:readChecks($('agent-tools'),'tool'), luaPlugins:readChecks($('agent-plugins'),'plugin')
  };
  $('agent-save').disabled=true;
  try{
    const res=await api.agents.save(profile);
    if(res?.ok){$('agent-status').textContent='Saved '+res.profile.name+' to '+res.file;await refreshSaved(res.profile.id);}
    else $('agent-status').textContent='Could not save: '+(res?.error||'unknown error');
  }catch(err){$('agent-status').textContent='Could not save: '+err.message;}
  $('agent-save').disabled=false;
};
// Opening another tab or shell returns to the terminal view.
for(const b of document.querySelectorAll('[data-kind],#add'))b.addEventListener('click',()=>{closePanel(false);closeMcp(false);closeWatcher(false);});
$('tabs').addEventListener('click',()=>{closePanel(false);closeMcp(false);closeWatcher(false);});
window.addEventListener('keydown',e=>{
  if(e.key==='Escape' && !document.querySelector('dialog[open]')){
    if(!panel.hidden){closePanel();e.preventDefault();}
    else if(!mcpPanel.hidden){closeMcp();e.preventDefault();}
    else if(!watcherPanel.hidden){closeWatcher();e.preventDefault();}
  }
},true);
// Robinhood MCP panel: status of the local MCP wiring, a read-only connection check,
// and a button that types the Pi sign-in command without running it.
const mcpPanel=$('mcp-panel');
function renderMcp(s){
  $('mcp-name').textContent=s.server.name;
  $('mcp-url').textContent=s.server.url;
  $('mcp-mode').textContent=s.server.mode;
  $('mcp-registry').textContent=(s.registryOk?'Saved in ':'Could not write ')+s.registry;
  const list=$('mcp-clients');
  list.replaceChildren();
  for(const c of s.clients){
    const li=document.createElement('li');
    const name=document.createElement('b');name.textContent=c.label;
    const state=document.createElement('span');state.className='mcpstate'+(c.state==='wired'?' ok':'');state.textContent=c.state;
    const hint=document.createElement('span');hint.className='mcphint';hint.textContent=c.state==='wired'?c.signIn:'';
    li.append(name,state,hint);
    list.append(li);
  }
}
async function refreshMcp(){
  $('mcp-status').textContent='Checking local MCP configs...';
  try{
    const s=await api.mcp.status();
    if(!s || s.error){$('mcp-status').textContent='Could not read MCP status'+(s&&s.error?': '+s.error:'');return;}
    renderMcp(s);
    const wired=s.clients.filter(c=>c.state==='wired').map(c=>c.label);
    $('mcp-status').textContent=s.server.name+' is wired in: '+(wired.length?wired.join(', '):'no client yet');
  }catch(err){$('mcp-status').textContent='Could not read MCP status: '+err.message;}
}
async function openMcp(){
  mcpPanel.hidden=false;
  closeWatcher(false);
  $('mcp-close').focus();
  await refreshMcp();
}
function closeMcp(focus=true){
  if(mcpPanel.hidden)return;
  mcpPanel.hidden=true;
  if(focus)focusShell();
}
$('mcp-close').onclick=()=>closeMcp();
$('mcp-refresh').onclick=()=>refreshMcp();
$('mcp-probe').onclick=async()=>{
  $('mcp-probe').disabled=true;
  $('mcp-status').textContent='Checking the Robinhood MCP endpoint (no sign-in)...';
  try{
    const r=await api.mcp.probe();
    $('mcp-status').textContent=r?r.summary:'Connection check is unavailable';
  }catch(err){$('mcp-status').textContent='Connection check failed: '+err.message;}
  $('mcp-probe').disabled=false;
};
$('mcp-login').onclick=()=>{
  closeMcp(false);
  const cmd='pi mcp login robinhood-trading';
  if(bashLike(active)){api.input(active.id,cmd);active.term.focus();return;}
  if(tabs.size>=12){$('state').textContent='12 tabs maximum';return;}
  start('shell');
  pendingCommand={id:serial,text:cmd,enter:false};
};
// Watcher Gate panel: shows the Scout citation skills and runs the deterministic
// proposal validator in watcher.cjs through the watcher IPC handlers.
const watcherPanel=$('watcher-panel');
let watcherSamples=null;
function chip(text,cls){
  const s=document.createElement('span');s.className='wchip'+(cls?' '+cls:'');s.textContent=text;return s;
}
async function refreshWatcher(){
  const strip=$('watcher-skills');
  try{
    const s=await api.watcher.status();
    if(!s || s.error){strip.replaceChildren(chip('Could not read skill status'+(s&&s.error?': '+s.error:''),'bad'));return;}
    const items=s.skills.map(k=>{
      const ok=k.installed && k.indexed;
      return chip(k.id+': '+(ok?'installed':k.installed?'installed, not indexed':'missing'),ok?'ok':'bad');
    });
    items.push(chip('Scout package: '+(s.scout.present?'found':'not found'),s.scout.present?'ok':''));
    strip.replaceChildren(...items);
    $('watcher-index').textContent=(s.allInstalled?'All 5':'Only '+s.installedCount+' of 5')+' Scout citation skills installed in '+s.skillsDir+'. '
      +(s.indexOk?'Pi skill index lists '+s.totalIndexed+' skills, '+s.indexedCount+' of the 5 are indexed.':'Skill index could not be read: '+s.indexError+'.')
      +' Scout package folder: '+s.scout.dir+'.';
  }catch(err){strip.replaceChildren(chip('Could not read skill status: '+err.message,'bad'));}
}
async function openWatcher(){
  watcherPanel.hidden=false;
  $('watcher-close').focus();
  await refreshWatcher();
}
function closeWatcher(focus=true){
  if(watcherPanel.hidden)return;
  watcherPanel.hidden=true;
  if(focus)focusShell();
}
async function loadWatcherSample(kind){
  try{
    if(!watcherSamples)watcherSamples=await api.watcher.samples();
    if(!watcherSamples){$('watcher-status').textContent='Samples are unavailable';return;}
    $('watcher-input').value=watcherSamples[kind]||'';
    $('watcher-result').hidden=true;
    $('watcher-status').textContent='Loaded '+kind.toUpperCase()+' sample. Click Validate Proposal.';
  }catch(err){$('watcher-status').textContent='Could not load sample: '+err.message;}
}
function row(list,code,claim,msg){
  const li=document.createElement('li');
  const c=document.createElement('code');c.textContent=code;
  li.append(c);
  if(claim){const b=document.createElement('b');b.textContent=claim;li.append(b);}
  const m=document.createElement('span');m.textContent=msg;li.append(m);
  list.append(li);
}
function renderVerdict(r){
  const pass=r.verdict==='PASS';
  const badge=$('watcher-badge');
  badge.textContent=pass?'PASS':'FAIL';
  badge.className='wbadge '+(pass?'pass':'fail');
  const c=r.counts||{};
  $('watcher-summary').textContent=pass
    ?'Every material claim is supported. This proposal may move on to review.'
    :'Blocked. No source, no proposal.';
  const dl=$('watcher-counts');
  dl.replaceChildren();
  const add=(k,v)=>{const dt=document.createElement('dt');dt.textContent=k;const dd=document.createElement('dd');dd.textContent=v;dl.append(dt,dd);};
  add('Evidence coverage',String(r.evidence_coverage));
  add('Format',r.format||'unknown');
  if(r.proposal_id)add('Proposal',r.proposal_id);
  if(r.grade_policy)add('Grade policy',r.grade_policy);
  add('Claims',String(c.claims??0));
  add('Material claims',String(c.material_claims??0));
  add('Supported material claims',String(c.supported_material_claims??0));
  if(c.evidence_objects)add('Evidence objects',String(c.evidence_objects));
  if(c.derived_values)add('Derived values',String(c.derived_values));
  add('Checked at',r.checked_at||'');
  const fl=$('watcher-failures');fl.replaceChildren();fl.className='wlist bad';
  for(const f of r.failures||[])row(fl,f.code,f.claim_id,f.message);
  if(!(r.failures||[]).length)row(fl,'none',null,'No failures.');
  const wl=$('watcher-warnings');wl.replaceChildren();
  for(const w of r.warnings||[])row(wl,w.code,w.claim_id,w.message);
  $('watcher-warn-head').hidden=!(r.warnings||[]).length;
  wl.hidden=!(r.warnings||[]).length;
  $('watcher-json').textContent=JSON.stringify(r,null,2);
  $('watcher-result').hidden=false;
}
$('watcher-close').onclick=()=>closeWatcher();
$('watcher-refresh').onclick=()=>refreshWatcher();
$('watcher-load-pass').onclick=()=>loadWatcherSample('pass');
$('watcher-load-fail').onclick=()=>loadWatcherSample('fail');
$('watcher-load-scout').onclick=()=>loadWatcherSample('scout');
$('watcher-open').onclick=async()=>{
  $('watcher-open').disabled=true;
  $('watcher-status').textContent='Choose a proposal JSON file...';
  try{
    const r=await api.watcher.open();
    if(!r){$('watcher-status').textContent='Opening files is unavailable';}
    else if(r.canceled){$('watcher-status').textContent='No file chosen';}
    else{
      renderVerdict(r);
      $('watcher-status').textContent=(r.file?'Checked '+r.file+'. ':'')+'Verdict: '+r.verdict;
    }
  }catch(err){$('watcher-status').textContent='Could not open file: '+err.message;}
  $('watcher-open').disabled=false;
};
$('watcher-clear').onclick=()=>{$('watcher-input').value='';$('watcher-result').hidden=true;$('watcher-status').textContent='Cleared';$('watcher-input').focus();};
$('watcher-validate').onclick=async()=>{
  $('watcher-validate').disabled=true;
  $('watcher-status').textContent='Validating...';
  try{
    const r=await api.watcher.validate($('watcher-input').value);
    if(!r){$('watcher-status').textContent='Watcher Gate is unavailable';return;}
    renderVerdict(r);
    $('watcher-status').textContent='Verdict: '+r.verdict;
  }catch(err){$('watcher-status').textContent='Validation failed: '+err.message;}
  $('watcher-validate').disabled=false;
};
})();
