const {app, BrowserWindow, ipcMain, dialog, session, Menu, shell} = require('electron');
const {fork} = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const {pathToFileURL} = require('node:url');
const {profile,size,shellEnv} = require('./core.cjs');
const {monitor} = require('./stats.cjs');
const {defaults, saveAgent, listAgents} = require('./agents.cjs');
const {mcpStatus, probeRobinhood} = require('./mcp.cjs');
const {skillPackStatus, validateProposal, validateFile, samples: watcherSamples} = require('./watcher.cjs');
const gpu = require('./gpu.cjs');
const skillsLib = require('./skills.cjs');
const entry=pathToFileURL(path.join(__dirname,'index.html')).href;
const tabs=new Map();
let win, stopMonitor, closing=false;
function emit(id,message) {
  if (!closing && win && !win.isDestroyed()) win.webContents.send('terminal:event',id,message);
}
function post(child,message) {
  if (child?.connected) child.send(message,err=>{if (err && child.connected) child.disconnect();});
}
function open(id,m) {
  if (tabs.has(id)) return;
  if (tabs.size>=12) return emit(id,{type:'exit',message:'Close a tab before starting another (12 max).'});
  profile(m.kind);
  const dimensions=size(m.cols,m.rows);
  const child=fork(path.join(__dirname,'session.cjs'),[],{
    windowsHide:true,env:{...shellEnv(),ELECTRON_RUN_AS_NODE:'1'},stdio:['ignore','ignore','ignore','ipc'],execArgv:[]
  });
  tabs.set(id,child);
  let reported=false;
  child.on('message',message=>{
    if (message.type==='exit') reported=true;
    emit(id,message);
  });
  child.on('error',()=>{reported=true;emit(id,{type:'exit',message:'Failed to start shell worker.'});});
  child.on('exit',code=>{
    tabs.delete(id);
    if (!reported) emit(id,{type:'exit',code});
  });
  post(child,{type:'start',kind:m.kind,...dimensions});
}
ipcMain.on('terminal:action',(event,id,m)=>{
  if (closing || event.sender!==win.webContents || event.senderFrame!==win.webContents.mainFrame || event.senderFrame.url!==entry) return;
  if (!Number.isSafeInteger(id)||id<1||!m) return;
  try {
    const child=tabs.get(id);
    switch(m.type) {
      case 'start': return open(id,m);
      case 'resize': return post(child,{type:'resize',...size(m.cols,m.rows)});
      case 'input': if (typeof m.data==='string' && m.data.length<=65536) post(child,{type:'input',data:m.data}); break;
      case 'ack': if (Number.isSafeInteger(m.count) && m.count>0) post(child,{type:'ack',count:m.count}); break;
      case 'close': return post(child,{type:'close'});
    }
  } catch {emit(id,{type:'data',data:'\r\nKyrona: Could not complete the terminal action.\r\n'});}
});
// Build Your Agent: local JSON profiles only. No model, server or GPU is started here.
function trusted(event) {
  return !closing && win && event.sender===win.webContents && event.senderFrame===win.webContents.mainFrame && event.senderFrame.url===entry;
}
ipcMain.handle('agents:defaults',event=>trusted(event)?defaults():null);
ipcMain.handle('agents:list',event=>trusted(event)?listAgents():[]);
ipcMain.handle('agents:save',(event,profile)=>{
  if (!trusted(event)) return {ok:false,error:'Not allowed.'};
  try { return saveAgent(profile); } catch (e) { return {ok:false,error:e.message}; }
});
// Robinhood MCP panel: read-only status of local MCP configs plus a credential-free reachability check.
ipcMain.handle('mcp:status', event => {
  if (!trusted(event)) return null;
  try { return mcpStatus(); } catch (e) { return {error: e.message}; }
});
ipcMain.handle('mcp:probe', async event => {
  if (!trusted(event)) return null;
  try { return await probeRobinhood(); } catch (e) { return {ok:false, summary:'Check failed: '+e.message}; }
});
// Watcher Gate panel: deterministic local validation of Scout proposals. Reads skill files only.
ipcMain.handle('watcher:status', event => {
  if (!trusted(event)) return null;
  try { return skillPackStatus(); } catch (e) { return {error: e.message}; }
});
ipcMain.handle('watcher:validate', (event, text) => {
  if (!trusted(event)) return null;
  try { return validateProposal(typeof text === 'string' ? text : ''); } catch (e) { return {verdict:'FAIL', evidence_coverage:0, failures:[{code:'VALIDATOR_ERROR', claim_id:null, message:e.message}], warnings:[]}; }
});
ipcMain.handle('watcher:open', async event => {
  if (!trusted(event)) return null;
  try {
    const r = await dialog.showOpenDialog(win, {title: 'Open a proposal JSON file', properties: ['openFile'],
      filters: [{name: 'JSON files', extensions: ['json']}, {name: 'All files', extensions: ['*']}]});
    if (r.canceled || !r.filePaths.length) return {canceled: true};
    return validateFile(r.filePaths[0]);
  } catch (e) { return {verdict: 'FAIL', evidence_coverage: 0, failures: [{code: 'FILE_UNREADABLE', claim_id: null, message: e.message}], warnings: []}; }
});
ipcMain.handle('watcher:samples', event => trusted(event) ? watcherSamples() : null);
// GPU Operator panel: read-only telemetry plus Ky's own two actions, saving her
// limits to gpu-panel.json and the identity-guarded `kyrona gpu stop`. Never
// starts the GPU worker.
ipcMain.handle('gpu:telemetry', async event => {
  if (!trusted(event)) return null;
  try { return await gpu.telemetry(); } catch (e) { return {ok:false, error:e.message}; }
});
ipcMain.handle('gpu:config', event => trusted(event) ? gpu.config() : null);
ipcMain.handle('gpu:save', (event, patch) => {
  if (!trusted(event)) return {ok:false, error:'Not allowed.'};
  try { return gpu.saveConfig(patch); } catch (e) { return {ok:false, error:e.message}; }
});
ipcMain.handle('gpu:stop', async event => {
  if (!trusted(event)) return {ok:false, error:'Not allowed.'};
  try { return await gpu.stopWorker(); } catch (e) { return {ok:false, error:e.message}; }
});
// Quickstart substitution: hands the renderer Ky's OpenRouter key from the local
// secrets store so no key is ever hardcoded in shipped files. Read-only, no logging.
const QUICKSTART_ENV = path.join(os.homedir(), '.secrets', 'free-ai-stack.env');
ipcMain.handle('quickstart:key', event => {
  if (!trusted(event)) return null;
  try {
    const line = fs.readFileSync(QUICKSTART_ENV, 'utf8').split(/\r?\n/)
      .find(l => l.startsWith('OPENROUTER_API_KEY='));
    return line ? line.slice('OPENROUTER_API_KEY='.length).trim() : null;
  } catch { return null; }
});
// Skills Browser panel: reads the local skills index, pins, category guides and mini-skills. Local files only.
ipcMain.handle('skills:list', event => {
  if (!trusted(event)) return null;
  try { return skillsLib.listSkills(); } catch (e) { return {ok:false, error:e.message, skills:[], categories:[], pinned:[], miniSkills:[]}; }
});
ipcMain.handle('skills:read', (event, id) => {
  if (!trusted(event)) return null;
  try { return skillsLib.readSkill(id); } catch (e) { return {ok:false, error:e.message}; }
});
ipcMain.handle('skills:readMini', (event, id) => {
  if (!trusted(event)) return null;
  try { return skillsLib.readMiniSkill(id); } catch (e) { return {ok:false, error:e.message}; }
});
ipcMain.handle('skills:togglePin', (event, id) => {
  if (!trusted(event)) return null;
  try { return skillsLib.togglePin(id); } catch (e) { return {ok:false, error:e.message}; }
});
ipcMain.handle('skills:openFolder', async (event, req) => {
  if (!trusted(event)) return null;
  try {
    const r = skillsLib.resolveFolder(req);
    if (!r.ok) return r;
    const err = await shell.openPath(r.path);
    return err ? {ok:false, error:err, path:r.path} : {ok:true, path:r.path};
  } catch (e) { return {ok:false, error:e.message}; }
});
function cleanup() {
  closing=true;
  stopMonitor?.();stopMonitor=null;
  for (const child of tabs.values()) post(child,{type:'close'});
}
app.setAppUserModelId('Kyrona.Terminal');
app.whenReady().then(()=>{
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((_,__,answer)=>answer(false));
  session.defaultSession.setPermissionCheckHandler(()=>false);
  win=new BrowserWindow({width:1170,height:762,minWidth:680,minHeight:430,show:false,
    title:'Kyrona Terminal',backgroundColor:'#090b0f',icon:path.join(__dirname,'assets','kyrona.ico'),
    titleBarStyle:'hidden',titleBarOverlay:{color:'#101116',symbolColor:'#dedad2',height:45},
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,
      contextIsolation:true,sandbox:true,webSecurity:true,webviewTag:false,devTools:!app.isPackaged}
  });
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  win.webContents.on('will-attach-webview',e=>e.preventDefault());
  win.webContents.on('render-process-gone',()=>{cleanup();win.destroy();});
  win.once('ready-to-show',()=>{win.show();stopMonitor=monitor(stats=>emit(0,stats));});
  win.on('close',event=>{
    if (tabs.size && !closing && dialog.showMessageBoxSync(win,{type:'question',buttons:['Keep open','Close all'],defaultId:0,cancelId:0,
      title:'Kyrona Terminal',message:'End all open terminal sessions?',detail:'Running commands in these tabs may stop.'})!==1) return event.preventDefault();
    cleanup();
  });
  win.loadURL(entry);
});
app.on('window-all-closed',()=>app.quit());
