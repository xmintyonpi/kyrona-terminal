'use strict';
// Quick action buttons and the Build Your Agent panel. Uses the shared globals from renderer.js.
(function(){
const panel=$('agent-panel');
const bashLike=t=>t && !t.exited && t.kind!=='powershell' && t.kind!=='pi';
const BASH={
  gpu:'nvidia-smi',
  health:'health; echo; echo "Local listeners on 127.0.0.1:"; netstat -an | grep "127.0.0.1" | grep -i "listen" | head -n 25',
  git:'git status --short --branch',
  projects:'projects',
  ky:'cd ~/Projects/ky-small-llm && ls -la',
  agents:'ls -la ~/.kyrona/agents 2>/dev/null || echo "No saved agents yet. Click Build Your Agent to make one."',
  clear:'clear'
};
const POWERSHELL={
  gpu:'nvidia-smi',
  health:'Get-CimInstance Win32_OperatingSystem | Select-Object LastBootUpTime,@{n="Free RAM (GB)";e={[math]::Round($_.FreePhysicalMemory/1MB,1)}}; Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object LocalAddress -eq "127.0.0.1" | Sort-Object LocalPort | Format-Table LocalAddress,LocalPort,OwningProcess',
  git:'git status --short --branch',
  projects:'Set-Location "$HOME\\Projects"',
  ky:'Set-Location "$HOME\\Projects\\ky-small-llm"; Get-ChildItem',
  agents:'if (Test-Path "$HOME\\.kyrona\\agents") { Get-ChildItem "$HOME\\.kyrona\\agents" } else { "No saved agents yet. Click Build Your Agent to make one." }',
  clear:'Clear-Host'
};
function runQuick(name){
  closePanel(false);
  if(active && !active.exited && active.kind==='powershell'){
    api.input(active.id,POWERSHELL[name]+'\r');active.term.focus();return;
  }
  if(bashLike(active)){api.input(active.id,BASH[name]+'\r');active.term.focus();return;}
  // No usable shell (none open, exited, or the Pi assistant tab): open a fresh Git Bash and run it there.
  if(tabs.size>=12){$('state').textContent='12 tabs maximum';return;}
  start('shell');
  pendingCommand={id:serial,text:BASH[name]};
}
for(const b of document.querySelectorAll('[data-quick]'))b.onclick=()=>b.dataset.quick==='agent'?openPanel():runQuick(b.dataset.quick);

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
    ?'Local model file: '+m.file+' at '+m.endpoint+'. The GPU stays off until you approve starting it.'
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
$('agent-open').onclick=()=>panel.hidden?openPanel():closePanel();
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
for(const b of document.querySelectorAll('[data-kind],#add'))b.addEventListener('click',()=>closePanel(false));
$('tabs').addEventListener('click',()=>closePanel(false));
window.addEventListener('keydown',e=>{
  if(e.key==='Escape' && !panel.hidden && !document.querySelector('dialog[open]')){closePanel();e.preventDefault();}
},true);
})();
