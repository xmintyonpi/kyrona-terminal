const path = require('node:path');
const os = require('node:os');
const git = path.join(process.env.ProgramFiles || 'C:\\Program Files','Git');
const powershell = path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');

function workspaces(home) {
  const projects = path.join(home, 'Projects');
  return {
    shell: home, powershell: home, projects, pi: projects,
    jana: path.join(projects, 'jana-proof', 'site'),
    trading: path.join(projects,'strategy-lab','live-v1-cp1-20261216-2234','live-v1')
  };
}
function profile(kind,home=os.homedir()) {
  const dirs=workspaces(home);
  if (!Object.hasOwn(dirs,kind)) throw Error('Unknown workspace');
  if (kind==='powershell') return {cwd:home,exe:powershell,args:['-NoLogo','-NoProfile','-NoExit','-Command',
    'if (Get-Module -ListAvailable PSReadLine) { Import-Module PSReadLine; Set-PSReadLineOption -HistorySaveStyle SaveNothing }; function prompt { "PS $pwd > " }']};
  const rc=path.join(__dirname,'kyrona.bash').replaceAll('\\','/');
  return {cwd:dirs[kind],exe:path.join(git,'usr','bin','bash.exe'),args:['--noprofile','--rcfile',rc,'-i']};
}
function shellEnv(source=process.env,home=os.homedir()) {
  const env = {};
  // Do not forward the launching agent's session or tokens into the desktop shell.
  for(const [key,value] of Object.entries(source)) {
    if (/^(?:PI_|ELECTRON_|NPM_|VSCODE_|NODE_|KYRONA_|BASH_FUNC_|BASH_ENV$|ENV$|HISTFILE$|PROMPT_COMMAND$|SHLVL$|PS[0-4]$)|(?:TOKEN|SECRET|PASSWORD|PASSWD|PRIVATE_KEY|API_KEY|CREDENTIAL|ACCESS_KEY|SECRET_KEY|KEY)$/i.test(key)) continue;
    env[key] = value;
  }
  const dirs=workspaces(home);
  const key=Object.keys(env).find(k=>k.toLowerCase()==='path') || 'Path';
  env[key]=[path.join(git,'mingw64','bin'),path.join(git,'usr','bin'),path.join(home,'.pi','agent','bin'),env[key]].join(';');
  return {...env,HOME:home,TERM:'xterm-256color',COLORTERM:'truecolor',LANG:'en_US.UTF-8',MSYSTEM:'MINGW64',
    KYRONA_JANA:dirs.jana,KYRONA_TRADING:dirs.trading};
}
function size(cols,rows) {
  if (![cols,rows].every(n=>Number.isInteger(n)&&n>=1&&n<=1000)) throw Error('Invalid terminal size');
  return {cols,rows};
}
function rates(before,after,ms) {
  if (!(ms>0) || !before || !after.every((n,i)=>Number.isFinite(n)&&n>=before[i])) return null;
  return after.map((n,i)=>Math.round((n-before[i])*1000/ms));
}
module.exports = {profile, size, rates, shellEnv, powershell};
