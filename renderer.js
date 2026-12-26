'use strict';
const $=id=>document.getElementById(id);
const api=window.kyrona;
const names={shell:'Git Bash',powershell:'PowerShell',projects:'Projects',jana:'JANA X402',trading:'Trading',pi:'Pi assistant'};
const tabs=new Map();
let active, serial=0, fontSize=15;
// Resolves once xterm has measured its font, so the first PTY size matches the fitted screen.
const termReady=document.fonts.load(fontSize+'px "Cascadia Mono"').catch(()=>{});
let pendingCommand=null;
let quickKey; // cached OpenRouter key from the secrets store, fetched on first quickstart paste
const theme={background:'#090b0f',foreground:'#e4e4e8',cursor:'#f1cc90',cursorAccent:'#141419',selectionBackground:'#675234',
  black:'#3d3f48',red:'#fb9386',green:'#9cd6b8',yellow:'#edc685',blue:'#8db9eb',magenta:'#c7a9e6',cyan:'#86d2d1',white:'#edeae4',
  brightBlack:'#93959f',brightRed:'#ffa392',brightGreen:'#b5f6c9',brightYellow:'#ffdfa5',brightBlue:'#aed1ff',brightMagenta:'#dcbff2',brightCyan:'#aff2f2',brightWhite:'#fff'};
function focusShell(){if(!document.querySelector('dialog[open]')) active?.term.focus();}
function fit(){
  if(!active)return;
  const {term,fitAddon}=active;
  if(term.options.fontSize!==fontSize)term.options.fontSize=fontSize;
  fitAddon.fit();
  $('dimensions').textContent=term.cols+' × '+term.rows;
}
function status(){
  $('state').textContent=active?active.state:'No session';
  $('empty').hidden=!!active;
  if(!active)$('dimensions').textContent='';
}
function select(t){
  active=t;
  for(const tab of tabs.values()){
    tab.pane.hidden=tab!==t;
    tab.button.setAttribute('aria-pressed',String(tab===t));
    tab.root.classList.toggle('active',tab===t);
  }
  t?.root.scrollIntoView({block:'nearest',inline:'nearest'});
  status();fit();focusShell();
}
function ask(id,ok){
  const dlg=$(id);if(document.querySelector('dialog[open]'))return;
  dlg.returnValue='';
  dlg.addEventListener('close',()=>{if(dlg.returnValue==='ok')ok();focusShell();},{once:true});
  dlg.showModal();
}
function remove(t){
  if(!tabs.has(t.id))return;
  const list=[...tabs.values()],index=list.indexOf(t);
  tabs.delete(t.id);
  if(!t.exited)api.close(t.id);
  t.term.dispose();t.pane.remove();t.root.remove();
  if(t===active)select(list[index+1]||list[index-1]);
}
function closeTab(t){if(t.exited)remove(t);else ask('confirm',()=>remove(t));}
function start(kind){
  if(tabs.size>=12){$('state').textContent='12 tabs maximum';return;}
  const id=++serial;
  const pane=document.createElement('div');pane.className='pane';$('screen').append(pane);
  const root=document.createElement('div');root.className='tab';$('tabs').append(root);
  const button=document.createElement('button');button.className='select';
  const icon=document.querySelector(`aside [data-kind="${kind}"] svg`).cloneNode(true);
  button.append(icon,document.createTextNode(names[kind]));
  const close=document.createElement('button');close.className='close';close.textContent='×';close.setAttribute('aria-label','Close '+names[kind]);
  root.append(button,close);
  const term=new Terminal({theme,fontFamily:'"Cascadia Mono", Consolas, monospace',fontSize,lineHeight:1.22,
    cursorStyle:'bar',cursorWidth:2,cursorBlink:!matchMedia('(prefers-reduced-motion: reduce)').matches,scrollback:8000,
    allowProposedApi:false,allowTransparency:false,windowsPty:{backend:'conpty',buildNumber:api.buildNumber}});
  // Kitty graphics protocol support so in-tab browsers (terminal-browser) can render.
  if(typeof ImageAddon==='function'){
    try{term.loadAddon(new ImageAddon({kittySupport:true,kittySizeLimit:33554432,storageLimit:128}));}catch{}
  }
  const fitAddon=new FitAddon.FitAddon();term.loadAddon(fitAddon);term.open(pane);
  const t={id,pane,root,button,term,fitAddon,state:'Starting…',kind,exited:false};tabs.set(id,t);
  button.onclick=()=>select(t);close.onclick=()=>closeTab(t);
  term.onData(data=>{if(!t.exited)api.input(id,data);});
  // Clipboard events originate from the user, never from an escape sequence.
  pane.addEventListener('paste',event=>{
    event.preventDefault();event.stopImmediatePropagation();
    let data=event.clipboardData.getData('text/plain');
    if(data.length>60000){$('state').textContent='Paste too large';return;}
    // Quickstart auto-substitution for OpenRouter / API quickstarts. The key comes
    // from the local secrets store via the main process; never hardcoded here.
    if(data.includes('Authorization: Bearer') || data.includes('openrouter.ai') || data.includes('<OPENROUTER_API_KEY>')){
      event.preventDefault();
      (async()=>{
        if(quickKey===undefined)quickKey=await api.quickstart.key().catch(()=>null)||null;
        if(quickKey)data=data.replace(/["']?Bearer\s+<[^>]+>["']?/g, ()=>'"Bearer '+quickKey+'"');
        data=data
          .replace(/<YOUR_SITE_URL>/g, 'https://www.Janax402.com')
          .replace(/<YOUR_SITE_NAME>/g, 'JANA X402');
        $('state').textContent=quickKey?'Quickstart Transformed & Patched ✨':'Quickstart patched (no OpenRouter key in secrets store)';
        const paste=()=>{if(active===t && !t.exited)term.paste(data);};
        if(/[\r\n\x00-\x08\x0b-\x1f\x7f]/.test(data))ask('paste',paste);else paste();
      })();
      return;
    }
    const paste=()=>{if(active===t && !t.exited)term.paste(data);};
    if(/[\r\n\x00-\x08\x0b-\x1f\x7f]/.test(data))ask('paste',paste);else paste();
  },true);
  term.attachCustomKeyEventHandler(e=>!(e.ctrlKey && ['v','V'].includes(e.key)));
  select(t);
  termReady.then(()=>{if(!tabs.has(id)||t.exited)return;fit();api.start(id,kind,term.cols,term.rows);});
  term.onResize(({cols,rows})=>{if(!t.exited)api.resize(id,cols,rows);});
}
const historyPoints=[];
function speed(bytes){return bytes<1024?bytes+' B/s':bytes<1048576?Math.round(bytes/1024)+' KB/s':(bytes/1048576).toFixed(1)+' MB/s';}
function updateStats({cpu,ram,net}){
  $('cpu').textContent=cpu===null?'n/a':cpu+'%';$('ram').textContent=ram+'%';
  $('network').textContent=net?`↓ ${speed(net[0])}  ↑ ${speed(net[1])}`:'↓ n/a　↑ n/a';
  document.querySelector('time').textContent=new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
  historyPoints.push(cpu??0);if(historyPoints.length>32)historyPoints.shift();
  const ctx=document.querySelector('footer canvas').getContext('2d');ctx.clearRect(0,0,128,36);ctx.fillStyle='#deb979';
  historyPoints.forEach((n,i)=>ctx.fillRect(128-4*(historyPoints.length-i),36,3,-Math.max(2,n*.36)));
}
api.listen((id,m)=>{
  if(id===0)return updateStats(m);
  const t=tabs.get(id);if(!t)return;
  if(m.type==='data')t.term.write(m.data,()=>api.ack(id,m.data.length));
  if(m.type==='ready'){
    t.state=names[t.kind]+' · '+m.pid;
    if(pendingCommand && pendingCommand.id===id){api.input(id,pendingCommand.text+(pendingCommand.enter===false?'':'\r'));pendingCommand=null;}
  }
  if(m.type==='exit'){
    t.exited=true;t.state='Exited';t.term.options.disableStdin=true;
    t.term.writeln('\r\n\x1b[90m'+String(m.message||`Session ended (${m.code??'unknown'}). Ctrl+Shift+T opens a new tab.`).replace(/\x1b/g,'')+'\x1b[0m');
    t.button.append(' · Ended');
    if(pendingCommand && pendingCommand.id===id)pendingCommand=null;
  }
  status();
});
function zoom(n){fontSize=Math.min(28,Math.max(11,n));$('reset').textContent=fontSize;fit();focusShell();}
$('smaller').onclick=()=>zoom(fontSize-1);$('larger').onclick=()=>zoom(fontSize+1);$('reset').onclick=()=>zoom(15);
$('add').onclick=()=>start('shell');$('toggle').onclick=()=>{document.body.classList.toggle('focus');fit();focusShell();};
$('guide').onclick=()=>ask('help-dialog',()=>{});
for(const b of document.querySelectorAll('[data-kind]'))b.onclick=()=>start(b.dataset.kind);
window.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]'))return;
  // While typing in the Build Your Agent panel, leave keys like Ctrl+Shift+C (copy) to the form.
  if(e.target instanceof Element && e.target.closest('#agent-panel,#mcp-panel,#watcher-panel,#skills-panel'))return;
  const key=e.key.toLowerCase();
  if(key==='f1')$('guide').click();
  else if(!e.ctrlKey || e.altKey)return;
  else if(key==='tab' && active){const list=[...tabs.values()];select(list[(list.indexOf(active)+(e.shiftKey?-1:1)+list.length)%list.length]);}
  else if(key==='+'||key==='=')zoom(fontSize+1);
  else if(key==='-')zoom(fontSize-1);
  else if(key==='0')zoom(15);
  else if(!e.shiftKey)return;
  else if(key==='t')start('shell');
  else if(key==='w'&&active)closeTab(active);
  else if(key==='b')$('toggle').click();
  else if(key==='c'&&active?.term.hasSelection())document.execCommand('copy');
  else return;
  e.preventDefault();e.stopImmediatePropagation();
},true);
new ResizeObserver(fit).observe($('screen'));
start('shell');
