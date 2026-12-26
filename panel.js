'use strict';
// Quick action buttons and the Build Your Agent panel. Uses the shared globals from renderer.js.
(function(){
const panel=$('agent-panel');
const gpuPanel=$('gpu-panel');
const bashLike=t=>t && !t.exited && t.kind!=='powershell' && t.kind!=='pi';
const BASH={
  gpu:'nvidia-smi',
  health:'health; echo; echo "Local listeners on 127.0.0.1:"; netstat -an | grep "127.0.0.1" | grep -i "listen" | head -n 25',
  git:'git status --short --branch 2>/dev/null || git -C ~/Projects/kyrona-terminal status --short --branch',
  projects:'projects',
  ky:'cd ~/Projects/ky-small-llm && ls -la',
  agents:'ls -la ~/.kyrona/agents 2>/dev/null || echo "No saved agents yet. Click Build Your Agent to make one."',
  clear:'clear',
  browser:'npx -y @konaito/terminal-browser open'
};
const POWERSHELL={
  gpu:'nvidia-smi',
  health:'Get-CimInstance Win32_OperatingSystem | Select-Object LastBootUpTime,@{n="Free RAM (GB)";e={[math]::Round($_.FreePhysicalMemory/1MB,1)}}; Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object LocalAddress -eq "127.0.0.1" | Sort-Object LocalPort | Format-Table LocalAddress,LocalPort,OwningProcess',
  git:'git status --short --branch 2>$null; if ($LASTEXITCODE -ne 0) { git -C \"$HOME\\Projects\\kyrona-terminal\" status --short --branch }',
  projects:'Set-Location "$HOME\\Projects"',
  ky:'Set-Location "$HOME\\Projects\\ky-small-llm"; Get-ChildItem',
  agents:'if (Test-Path "$HOME\\.kyrona\\agents") { Get-ChildItem "$HOME\\.kyrona\\agents" } else { "No saved agents yet. Click Build Your Agent to make one." }',
  clear:'Clear-Host',
  browser:'npx -y @konaito/terminal-browser open'
};
// Clear any half typed line first (for example the Robinhood sign-in command, which is typed without Enter)
// so the quick action does not get glued onto it.
function runQuick(name){
  closePanel(false);
  closeMcp(false);
  closeWatcher(false);
  closeSkills(false);
  closeGpu(false);
  if(active && !active.exited && active.kind==='powershell'){
    api.input(active.id,'\x1b'+POWERSHELL[name]+(name==='browser'?' ':'\r'));active.term.focus();return;
  }
  if(bashLike(active)){api.input(active.id,'\x15'+BASH[name]+(name==='browser'?' ':'\r'));active.term.focus();return;}
  // No usable shell (none open, exited, or the Pi assistant tab): open a fresh Git Bash and run it there.
  if(tabs.size>=12){$('state').textContent='12 tabs maximum';return;}
  start('shell');
  pendingCommand={id:serial,text:BASH[name]+(name==='browser'?' ':''),enter:name!=='browser'};
  if(name==='browser')$('state').textContent='Browser: type a URL after the command, then press Enter';
}
for(const b of document.querySelectorAll('[data-quick]'))b.onclick=()=>{
  const q=b.dataset.quick;
  if(q==='agent'){closeMcp(false);closeWatcher(false);closeSkills(false);closeGpu(false);return openPanel();}
  if(q==='robinhood'){closePanel(false);closeWatcher(false);closeSkills(false);closeGpu(false);return openMcp();}
  if(q==='watcher'){closePanel(false);closeMcp(false);closeSkills(false);closeGpu(false);return openWatcher();}
  if(q==='skills'){closePanel(false);closeMcp(false);closeWatcher(false);closeGpu(false);return skillsPanel.hidden?openSkills():closeSkills();}
  if(q==='gpupanel'){closePanel(false);closeMcp(false);closeWatcher(false);closeSkills(false);return gpuPanel.hidden?openGpu():closeGpu();}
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
  closeSkills(false);
  closeGpu(false);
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
$('agent-open').onclick=()=>{closeMcp(false);closeWatcher(false);closeSkills(false);closeGpu(false);panel.hidden?openPanel():closePanel();};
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
for(const b of document.querySelectorAll('[data-kind],#add'))b.addEventListener('click',()=>{closePanel(false);closeMcp(false);closeWatcher(false);closeSkills(false);closeGpu(false);});
$('tabs').addEventListener('click',()=>{closePanel(false);closeMcp(false);closeWatcher(false);closeSkills(false);closeGpu(false);});
window.addEventListener('keydown',e=>{
  if(e.key==='Escape' && !document.querySelector('dialog[open]')){
    if(!panel.hidden){closePanel();e.preventDefault();}
    else if(!mcpPanel.hidden){closeMcp();e.preventDefault();}
    else if(!watcherPanel.hidden){closeWatcher();e.preventDefault();}
    else if(!skillsPanel.hidden){closeSkills();e.preventDefault();}
    else if(!gpuPanel.hidden){closeGpu();e.preventDefault();}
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
  closeSkills(false);
  closeGpu(false);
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
  closeSkills(false);
  closeGpu(false);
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

// Skills Browser panel: browse every local skill by type, pin a Daily Stack, read SKILL.md,
// see each category's Preferred Language and Token Saver guide, and browse niche mini-skills.
const skillsPanel=$('skills-panel');
let skillsData=null, skillsView={kind:'pinned'}, skillsQuery='', skillsSelected=null, skillsReader=null;
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};

function closeSkills(focus=true){
  if(skillsPanel.hidden)return;
  skillsPanel.hidden=true;
  if(focus)focusShell();
}
function closeOthers(){closePanel(false);closeMcp(false);closeWatcher(false);closeGpu(false);}

async function loadSkills(){
  $('skills-status').textContent='Loading skills...';
  try{
    const d=await api.skills.list();
    if(!d){$('skills-status').textContent='Skills Browser is unavailable';return false;}
    skillsData=d;
    $('skills-sub').textContent=d.total+' skills · '+d.categoryCount+' categories · '+(d.miniSkills||[]).length+' mini-skills';
    if(!d.ok){$('skills-status').textContent='Could not read the skills index: '+d.error;return true;}
    $('skills-status').textContent=d.pinsError?d.pinsError:(d.byTypeExists?'':'The by-type folder view is missing. Run python sync-by-type.py in the skills folder.');
    return true;
  }catch(err){$('skills-status').textContent='Could not load skills: '+err.message;return false;}
}
async function openSkills(){
  closeOthers();
  skillsPanel.hidden=false;
  if(await loadSkills()){renderTypes();renderSkills();}
  $('skills-search').focus();
}
function typeButton(label,count,view,cls){
  const b=el('button','stype'+(cls?' '+cls:''));
  b.type='button';
  b.append(el('span','stype-name',label));
  if(count!=null)b.append(el('span','scount',String(count)));
  const on=skillsView.kind===view.kind && skillsView.category===view.category;
  b.classList.toggle('on',on);
  b.setAttribute('aria-pressed',on?'true':'false');
  b.onclick=()=>{skillsView=view;renderTypes();renderSkills();$('skills-list').scrollTop=0;};
  return b;
}
function renderTypes(){
  const nav=$('skills-types');
  nav.replaceChildren();
  if(!skillsData)return;
  nav.append(typeButton('Pinned / Daily Stack',skillsData.pinned.length,{kind:'pinned'},'pin'));
  nav.append(typeButton('All',skillsData.total,{kind:'all'}));
  nav.append(typeButton('Mini-Skills',(skillsData.miniSkills||[]).length,{kind:'mini'},'mini'));
  nav.append(el('div','stypes-label','Types'));
  const cats=[...skillsData.categories];
  const tr=cats.findIndex(c=>c.name==='Trading & Research');
  if(tr>0)cats.unshift(cats.splice(tr,1)[0]);
  for(const c of cats)nav.append(typeButton(c.name,c.count,{kind:'category',category:c.name},c.name==='Trading & Research'?'trade':''));
}
function matches(s,q){
  if(!q)return true;
  const hay=(s.name+' '+s.id+' '+(s.category||'')+' '+(s.tags||[]).join(' ')+' '+(s.description||'')+' '+(s.file||'')).toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every(t=>hay.includes(t));
}
function renderBanner(){
  const box=$('skills-banner');
  box.replaceChildren();
  if(!skillsData || skillsView.kind!=='category'){box.hidden=true;return;}
  const cat=skillsData.categories.find(c=>c.name===skillsView.category);
  box.hidden=false;
  const head=el('div','sbanner-head');
  head.append(el('b','',skillsView.category),el('span','sbanner-tag','Preferred Language & Token Saver'));
  box.append(head);
  const g=cat && cat.guide;
  if(!g){box.append(el('p','note','No category guide yet. Add this category to category-guides.json in the skills folder.'));return;}
  const langs=el('div','slangs');
  langs.append(el('span','note','Preferred languages'));
  for(const l of g.preferred_languages)langs.append(el('span','slang',l));
  box.append(langs);
  if(g.automations.length){
    const ul=el('ul','sautos');
    for(const a of g.automations)ul.append(el('li','',a));
    box.append(ul);
  }
  if(g.token_rule)box.append(el('p','srule',g.token_rule));
}
function skillRow(s,isMini){
  const row=el('div','srow');
  row.setAttribute('role','listitem');
  row.dataset.id=s.id;
  if(skillsSelected && skillsSelected.id===s.id && skillsSelected.mini===!!isMini)row.classList.add('sel');
  const open=el('button','sopen');
  open.type='button';
  const top=el('span','srow-top');
  top.append(el('b','sname',s.name));
  top.append(el('span','sbadge'+(s.category==='Trading & Research'?' trade':''),isMini?'Mini-Skill':s.category));
  if(!isMini && skillsData.pinned.includes(s.id))top.append(el('span','spinned','Pinned'));
  open.append(top);
  open.append(el('span','sdesc',s.description||''));
  open.title=isMini?s.path:s.id;
  open.onclick=()=>isMini?readMini(s):readOne(s);
  row.append(open);
  if(isMini){
    row.append(el('span','slines',s.lines+' lines'));
  }else{
    const pinned=skillsData.pinned.includes(s.id);
    const pin=el('button','spin'+(pinned?' on':''),pinned?'Unpin':'Pin');
    pin.type='button';
    pin.title=(pinned?'Remove ':'Add ')+s.name+(pinned?' from':' to')+' Pinned / Daily Stack';
    pin.setAttribute('aria-pressed',pinned?'true':'false');
    pin.onclick=()=>toggleSkillPin(s.id);
    row.append(pin);
  }
  return row;
}
function renderSkills(){
  renderBanner();
  const list=$('skills-list');
  list.replaceChildren();
  if(!skillsData)return;
  const q=skillsQuery.trim();
  let rows=[], label='';
  if(skillsView.kind==='mini'){
    rows=(skillsData.miniSkills||[]).filter(m=>matches(m,q));
    for(const m of rows)list.append(skillRow(m,true));
    label=rows.length+' mini-skill'+(rows.length===1?'':'s');
    if(!rows.length)list.append(el('p','note sempty',q?'No mini-skills match "'+q+'".':'No mini-skills yet. Save a .md file in '+skillsData.miniSkillsDir+' and click Refresh.'));
  }else{
    const pinned=new Set(skillsData.pinned);
    let items=skillsData.skills;
    if(skillsView.kind==='pinned')items=items.filter(s=>pinned.has(s.id));
    if(skillsView.kind==='category')items=items.filter(s=>s.category===skillsView.category);
    rows=items.filter(s=>matches(s,q));
    if(skillsView.kind==='pinned')rows=[...rows].sort((a,b)=>skillsData.pinned.indexOf(a.id)-skillsData.pinned.indexOf(b.id));
    for(const s of rows)list.append(skillRow(s,false));
    label=rows.length+' skill'+(rows.length===1?'':'s');
    if(!rows.length){
      const msg=skillsView.kind==='pinned' && !q?'Nothing pinned yet. Click Pin on any skill to add it to your Daily Stack.':q?'No skills match "'+q+'".':'No skills here.';
      list.append(el('p','note sempty',msg));
    }
  }
  if(skillsData.ok){
    const where=skillsView.kind==='category'?skillsView.category:skillsView.kind==='pinned'?'Pinned / Daily Stack':skillsView.kind==='mini'?'Mini-Skills':'All';
    $('skills-status').textContent=label+' in '+where+(q?' matching "'+q+'"':'');
  }
}
async function toggleSkillPin(id){
  try{
    const r=await api.skills.togglePin(id);
    if(!r || !r.ok){$('skills-status').textContent='Could not change pin: '+((r&&r.error)||'unavailable');return;}
    skillsData.pinned=r.pinned;
    renderTypes();renderSkills();
    const again=$('skills-list').querySelector('.srow[data-id="'+CSS.escape(id)+'"] .spin');
    if(again)again.focus();
    $('skills-status').textContent=(r.pinnedNow?'Pinned ':'Unpinned ')+id+'. '+r.pinned.length+' pinned in Daily Stack.';
  }catch(err){$('skills-status').textContent='Could not change pin: '+err.message;}
}
// Small safe Markdown renderer: builds DOM nodes with textContent only, never innerHTML.
function inlineMd(parent,text){
  const re=/(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)]+\))/g;
  let last=0,m;
  while((m=re.exec(text))){
    if(m.index>last)parent.append(document.createTextNode(text.slice(last,m.index)));
    const tok=m[0];
    if(tok[0]==='`')parent.append(el('code','',tok.slice(1,-1)));
    else if(tok.startsWith('**'))parent.append(el('strong','',tok.slice(2,-2)));
    else{const mm=/^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);parent.append(document.createTextNode(mm[1]));const u=el('span','surl',' ('+mm[2]+')');parent.append(u);}
    last=m.index+tok.length;
  }
  if(last<text.length)parent.append(document.createTextNode(text.slice(last)));
}
function renderMarkdown(box,text){
  box.replaceChildren();
  const lines=String(text||'').replace(/\r\n?/g,'\n').split('\n');
  let i=0;
  if(lines[0] && lines[0].trim()==='---'){
    const end=lines.indexOf('---',1);
    if(end>0){
      const pre=el('pre','sfront',lines.slice(1,end).join('\n'));
      box.append(pre);i=end+1;
    }
  }
  let list=null, para=null;
  const flush=()=>{para=null;};
  while(i<lines.length){
    const line=lines[i];
    if(/^```/.test(line.trim())){
      list=null;flush();
      const buf=[];i++;
      while(i<lines.length && !/^```/.test(lines[i].trim())){buf.push(lines[i]);i++;}
      box.append(el('pre','scode',buf.join('\n')));i++;continue;
    }
    const h=/^(#{1,6})\s+(.*)$/.exec(line);
    if(h){list=null;flush();const e=el('h'+Math.min(6,h[1].length+1));inlineMd(e,h[2]);box.append(e);i++;continue;}
    const li=/^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if(li){
      flush();
      const ordered=/\d/.test(li[1]);
      if(!list || list.ordered!==ordered){const l=el(ordered?'ol':'ul','');l.ordered=ordered;box.append(l);list=l;}
      const item=el('li');inlineMd(item,li[2]);list.append(item);i++;continue;
    }
    if(/^\s*>/.test(line)){list=null;flush();const q=el('blockquote');inlineMd(q,line.replace(/^\s*>\s?/,''));box.append(q);i++;continue;}
    if(!line.trim()){list=null;flush();i++;continue;}
    if(/^(---+|\*\*\*+|___+)$/.test(line.trim())){list=null;flush();box.append(el('hr'));i++;continue;}
    list=null;
    if(para){para.append(document.createTextNode(' '));inlineMd(para,line.trim());}
    else{para=el('p');inlineMd(para,line.trim());box.append(para);}
    i++;
  }
  if(!box.childNodes.length)box.append(el('p','note','This file is empty.'));
}
function showReader(title,pathText,folderReq,text,error){
  $('skills-reader-title').textContent=title;
  $('skills-reader-path').textContent=pathText||'';
  skillsReader=folderReq;
  $('skills-copy-path').disabled=!pathText;
  $('skills-open-folder').disabled=!folderReq;
  const body=$('skills-reader-body');
  if(error){body.replaceChildren(el('p','note',error));return;}
  renderMarkdown(body,text);
  body.scrollTop=0;
}
async function readOne(s){
  skillsSelected={id:s.id,mini:false};
  renderSkills();
  try{
    const r=await api.skills.read(s.id);
    if(!r){showReader(s.name,'',null,'','Reading skills is unavailable.');return;}
    if(!r.ok){showReader(s.name,r.folder||'',r.folder?{kind:'skill',id:s.id}:null,'',r.error);return;}
    showReader(r.skill.name,r.path,{kind:'skill',id:s.id},r.text);
  }catch(err){showReader(s.name,'',null,'','Could not read skill: '+err.message);}
}
async function readMini(m){
  skillsSelected={id:m.id,mini:true};
  renderSkills();
  try{
    const r=await api.skills.readMini(m.id);
    if(!r || !r.ok){showReader(m.name,m.path,{kind:'mini-skills'},'',(r&&r.error)||'Reading mini-skills is unavailable.');return;}
    showReader(r.mini.name,r.path,{kind:'mini-skills'},r.text);
  }catch(err){showReader(m.name,'',null,'','Could not read mini-skill: '+err.message);}
}
async function openSkillsFolder(req,label){
  try{
    const r=await api.skills.openFolder(req);
    $('skills-status').textContent=!r?'Opening folders is unavailable':r.ok?'Opened '+r.path:('Could not open '+label+': '+r.error);
  }catch(err){$('skills-status').textContent='Could not open '+label+': '+err.message;}
}
$('skills-close').onclick=()=>closeSkills();
$('skills-refresh').onclick=async()=>{if(await loadSkills()){renderTypes();renderSkills();}};
$('skills-open-bytype').onclick=()=>skillsView.kind==='mini'?openSkillsFolder({kind:'mini-skills'},'the mini-skills folder'):openSkillsFolder({kind:'by-type'},'the by-type folder');
$('skills-open-folder').onclick=()=>{if(skillsReader)openSkillsFolder(skillsReader,'the folder');};
$('skills-copy-path').onclick=async()=>{
  const p=$('skills-reader-path').textContent;
  try{await navigator.clipboard.writeText(p);$('skills-status').textContent='Copied '+p;}
  catch{const ta=document.createElement('textarea');ta.value=p;document.body.append(ta);ta.select();document.execCommand('copy');ta.remove();$('skills-status').textContent='Copied '+p;}
};
$('skills-search').oninput=()=>{skillsQuery=$('skills-search').value;renderSkills();$('skills-list').scrollTop=0;};
$('skills-search').onkeydown=e=>{
  if(e.key==='Enter'){const first=$('skills-list').querySelector('.sopen');if(first)first.click();}
};
$('skills-clear').onclick=()=>{$('skills-search').value='';skillsQuery='';renderSkills();$('skills-search').focus();};

// GPU Operator panel: read-only nvidia-smi telemetry, Ky's saved limits, and the
// identity-guarded stop. This panel never starts the GPU worker and never touches
// clocks, power limits, AWCC profiles or drivers. Shares gpu-panel.json with the Pi side.
function closeGpu(focus=true){
  if(gpuPanel.hidden)return;
  gpuPanel.hidden=true;
  if(focus)focusShell();
}
let stopArmed=false, stopTimer=null;
function disarmStop(){
  stopArmed=false;
  clearTimeout(stopTimer);stopTimer=null;
  $('gpu-stop').textContent='Stop GPU Worker';
}
async function refreshGpu(){
  $('gpu-refresh').disabled=true;
  $('gpu-status').textContent='Reading GPU...';
  try{
    const t=await api.gpu.telemetry();
    const rows=$('gpu-rows');
    rows.replaceChildren();
    if(!t || !t.gpu){
      rows.append(el('dt','','Telemetry'),el('dd','',t&&t.error?t.error:'Telemetry is unavailable'));
      $('gpu-workers').replaceChildren(chip('nvidia-smi: not readable','bad'));
      $('gpu-status').textContent='Could not read the GPU.';
      return;
    }
    const g=t.gpu, fmt=v=>(v==null?'n/a':String(v));
    const add=(k,v)=>{rows.append(el('dt','',k),el('dd','',v));};
    add('GPU',g.name||'n/a');
    add('State',fmt(g.pstate)+' · '+fmt(g.clockMhz)+' MHz · '+fmt(g.utilPct)+'% util');
    let ceiling=null;
    try{const c=await api.gpu.config();if(c&&c.config)ceiling=c.config.vramCeilingMiB;}catch{}
    add('VRAM',fmt(g.memUsedMiB)+' / '+fmt(g.memTotalMiB)+' MiB'+(ceiling?' · your ceiling '+ceiling:''));
    add('Temp',fmt(g.tempC)+' °C');
    add('Power',fmt(g.powerW)+' W');
    add('Throttle reasons',g.throttle||'unknown');
    const w=t.workers||{}, chips=[];
    chips.push(chip('llama-server x'+(w.llamaServers?w.llamaServers.length:0),(w.llamaServers&&w.llamaServers.length)?'':'ok'));
    if(w.owner)chips.push(chip('owner pid '+w.owner.pid,(w.llamaServers&&w.llamaServers.includes(w.owner.pid))?'':'bad'));
    chips.push(chip('port 19931 '+(w.port19931==null?'unknown':w.port19931?'listening':'closed'),w.port19931?'':'ok'));
    chips.push(chip('port 19932 '+(w.port19932==null?'unknown':w.port19932?'listening':'closed'),w.port19932?'':'ok'));
    $('gpu-workers').replaceChildren(...chips);
    $('gpu-status').textContent='Read '+new Date().toLocaleTimeString()+'. Low clocks at P8 while idle are normal resting, not a fault.';
  }catch(err){$('gpu-status').textContent='Could not read the GPU: '+err.message;}
  $('gpu-refresh').disabled=false;
}
function fillGpuLimits(c){
  $('gpu-vram-ceiling').value=c.vramCeilingMiB;
  $('gpu-vram-hard').value=c.vramHardMiB;
  $('gpu-temp-caution').value=c.tempCautionC;
  $('gpu-temp-abort').value=c.tempAbortC;
  $('gpu-ctx').value=c.launch.ctxSize;
  $('gpu-threads').value=c.launch.threads;
  $('gpu-layers').value=c.launch.gpuLayers;
}
async function openGpu(){
  gpuPanel.hidden=false;
  closePanel(false);closeMcp(false);closeWatcher(false);closeSkills(false);
  $('gpu-close').focus();
  try{const c=await api.gpu.config();if(c&&c.config)fillGpuLimits(c.config);}catch{}
  await refreshGpu();
}
$('gpu-close').onclick=()=>closeGpu();
$('gpu-refresh').onclick=()=>refreshGpu();
$('gpu-save').onclick=async()=>{
  $('gpu-save').disabled=true;
  $('gpu-status').textContent='Saving limits...';
  try{
    const r=await api.gpu.save({vramCeilingMiB:Number($('gpu-vram-ceiling').value),vramHardMiB:Number($('gpu-vram-hard').value),
      tempCautionC:Number($('gpu-temp-caution').value),tempAbortC:Number($('gpu-temp-abort').value),
      launch:{ctxSize:Number($('gpu-ctx').value),threads:Number($('gpu-threads').value),gpuLayers:Number($('gpu-layers').value)}});
    if(r&&r.ok){fillGpuLimits(r.config);$('gpu-status').textContent='Limits saved'+(r.backedUp?' · previous file backed up':'')+'.';}
    else $('gpu-status').textContent='Could not save: '+((r&&r.error)||'unavailable');
  }catch(err){$('gpu-status').textContent='Could not save: '+err.message;}
  $('gpu-save').disabled=false;
};
$('gpu-stop').onclick=async()=>{
  if(!stopArmed){
    stopArmed=true;
    $('gpu-stop').textContent='Confirm Stop?';
    stopTimer=setTimeout(disarmStop,4000);
    $('gpu-status').textContent='Armed. Click again within 4 seconds to confirm the stop.';
    return;
  }
  disarmStop();
  $('gpu-stop').disabled=true;
  $('gpu-status').textContent='Stopping the local GPU worker...';
  try{
    const r=await api.gpu.stop();
    if(r&&r.ok){
      $('gpu-status').textContent=(r.output||'Kyrona GPU worker stopped.').slice(0,220);
      await new Promise(res=>setTimeout(res,600));
      await refreshGpu();
    } else $('gpu-status').textContent='Stop failed: '+((r&&r.error)||'unavailable');
  }catch(err){$('gpu-status').textContent='Stop failed: '+err.message;}
  $('gpu-stop').disabled=false;
};
})();
