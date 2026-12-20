'use strict';
// Robinhood MCP panel: reads local MCP client configs and keeps ~/.kyrona/mcp-servers.json in sync.
// Nothing here signs in, sends credentials, starts a model, or touches the GPU.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const https = require('node:https');

const ROBINHOOD = Object.freeze({
  name: 'robinhood-trading',
  transport: 'http',
  url: 'https://agent.robinhood.com/mcp/trading',
  mode: 'read-first / isolated MCP account'
});
const LOGIN_COMMAND = 'pi mcp login robinhood-trading';

function registryPath(home = os.homedir()) { return path.join(home, '.kyrona', 'mcp-servers.json'); }
function readText(file) { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } }
function readJson(file) { const t = readText(file); if (t === null) return null; try { return JSON.parse(t); } catch { return undefined; } }
function jsonHasServer(file) {
  const j = readJson(file);
  if (j === undefined) return 'unreadable';
  const s = j && j.mcpServers && j.mcpServers[ROBINHOOD.name];
  return !!(s && s.url === ROBINHOOD.url);
}
function tomlHasServer(file) {
  const t = readText(file);
  if (t === null) return false;
  const lines = t.split(/\r?\n/);
  const head = lines.findIndex(l => /^\s*\[mcp_servers\.(robinhood-trading|"robinhood-trading"|'robinhood-trading')\]\s*$/.test(l));
  if (head < 0) return false;
  for (let i = head + 1; i < lines.length && !/^\s*\[/.test(lines[i]); i++) {
    const m = lines[i].match(/^\s*url\s*=\s*["']([^"']+)["']/);
    if (m) return m[1] === ROBINHOOD.url;
  }
  return false;
}

// Adds or refreshes robinhood-trading in the Kyrona registry and keeps any other entries.
function ensureRegistry(home = os.homedir()) {
  const file = registryPath(home);
  let data = readJson(file);
  if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
  if (!data.schema) data.schema = 'kyrona.mcp-servers/1';
  if (!data.mcpServers || typeof data.mcpServers !== 'object' || Array.isArray(data.mcpServers)) data.mcpServers = {};
  const prev = data.mcpServers[ROBINHOOD.name];
  const next = {...(prev && typeof prev === 'object' ? prev : {}),
    transport: ROBINHOOD.transport, url: ROBINHOOD.url, mode: ROBINHOOD.mode,
    auth: 'oauth, completed by Kyleigh locally'};
  if (JSON.stringify(prev) === JSON.stringify(next)) return {file, changed: false};
  data.mcpServers[ROBINHOOD.name] = next;
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
  return {file, changed: true};
}

function clients(home = os.homedir()) {
  const piFile = path.join(home, '.pi', 'agent', 'mcp.json');
  const codexFile = path.join(home, '.codex', 'config.toml');
  const cursorFile = path.join(home, '.cursor', 'mcp.json');
  const claudeCli = path.join(home, '.claude.json');
  const word = v => v === 'unreadable' ? 'config unreadable' : v ? 'wired' : 'not wired';
  return [
    {id: 'pi', label: 'Pi', config: piFile, state: fs.existsSync(piFile) ? word(jsonHasServer(piFile)) : 'not configured',
      signIn: 'Click Type Pi sign-in command below, then press Enter and finish in your browser.'},
    {id: 'codex', label: 'Codex app', config: codexFile, state: fs.existsSync(codexFile) ? word(tomlHasServer(codexFile)) : 'not installed',
      signIn: 'Open Codex, go to its MCP servers, and sign in to robinhood-trading.'},
    {id: 'cursor', label: 'Cursor', config: cursorFile, state: fs.existsSync(cursorFile) ? word(jsonHasServer(cursorFile)) : 'not installed',
      signIn: 'In Cursor Settings, open MCP and sign in to robinhood-trading.'},
    {id: 'claude', label: 'Claude Code CLI', config: claudeCli, state: fs.existsSync(claudeCli) ? word(jsonHasServer(claudeCli)) : 'not installed',
      signIn: 'Claude Code is not installed on this PC.'}
  ];
}

function mcpStatus(home = os.homedir()) {
  let registry, registryOk = true;
  try { registry = ensureRegistry(home).file; } catch (e) { registry = registryPath(home); registryOk = false; }
  const saved = readJson(registryPath(home));
  return {
    server: {...ROBINHOOD},
    registry, registryOk,
    saved: !!(saved && saved.mcpServers && saved.mcpServers[ROBINHOOD.name]),
    loginCommand: LOGIN_COMMAND,
    clients: clients(home)
  };
}

// Read-only reachability check: one MCP initialize request with no credentials.
function probeRobinhood(timeoutMs = 10000) {
  const body = JSON.stringify({jsonrpc: '2.0', id: 1, method: 'initialize',
    params: {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 'kyrona-terminal', version: '0.1.0'}}});
  return new Promise(resolve => {
    const req = https.request(ROBINHOOD.url, {method: 'POST', timeout: timeoutMs, headers: {
      'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream',
      'Content-Length': Buffer.byteLength(body)}}, res => {
      const challenge = String(res.headers['www-authenticate'] || '');
      res.resume();
      const code = res.statusCode;
      let summary;
      if (code === 401 && /bearer/i.test(challenge)) summary = 'Reachable. Robinhood asks for sign-in (HTTP 401). Nothing was signed in.';
      else if (code === 401) summary = 'Reachable, but it answered HTTP 401.';
      else if (code >= 200 && code < 300) summary = 'Reachable (HTTP ' + code + ').';
      else summary = 'The server answered HTTP ' + code + '.';
      resolve({ok: true, status: code, summary});
    });
    req.on('timeout', () => { req.destroy(); resolve({ok: false, summary: 'Timed out reaching the Robinhood MCP endpoint.'}); });
    req.on('error', e => resolve({ok: false, summary: 'Could not reach the endpoint: ' + e.message}));
    req.end(body);
  });
}

module.exports = {ROBINHOOD, LOGIN_COMMAND, registryPath, ensureRegistry, clients, mcpStatus, probeRobinhood, tomlHasServer, jsonHasServer};
