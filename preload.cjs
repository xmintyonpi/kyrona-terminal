const {contextBridge,ipcRenderer}=require('electron');
const send=(id,m)=>ipcRenderer.send('terminal:action',id,m);
contextBridge.exposeInMainWorld('kyrona',{
  buildNumber:Number(process.getSystemVersion().split('.')[2]),
  start:(id,kind,cols,rows)=>send(id,{type:'start',kind,cols,rows}),
  resize:(id,cols,rows)=>send(id,{type:'resize',cols,rows}),
  input:(id,data)=>send(id,{type:'input',data}),
  ack:(id,count)=>send(id,{type:'ack',count}),
  close:id=>send(id,{type:'close'}),
  listen:fn=>{ipcRenderer.on('terminal:event',(_,id,m)=>fn(id,m));},
  agents:{
    defaults:()=>ipcRenderer.invoke('agents:defaults'),
    list:()=>ipcRenderer.invoke('agents:list'),
    save:profile=>ipcRenderer.invoke('agents:save',profile)
  },
  mcp:{
    status:()=>ipcRenderer.invoke('mcp:status'),
    probe:()=>ipcRenderer.invoke('mcp:probe')
  },
  watcher:{
    status:()=>ipcRenderer.invoke('watcher:status'),
    validate:text=>ipcRenderer.invoke('watcher:validate',text),
    open:()=>ipcRenderer.invoke('watcher:open'),
    samples:()=>ipcRenderer.invoke('watcher:samples')
  }
});
