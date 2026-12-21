'use strict';
// Build Your Agent: local agent profiles saved as clean JSON in ~/.kyrona/agents.
// Saving a profile never starts a model, a server, or the GPU.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const MODELS = [
  {id:'ky-local', label:'Ky (ky-Q4_K_M.gguf, local)', kind:'local', file:'ky-Q4_K_M.gguf', endpoint:'http://127.0.0.1:8080/v1'},
  {id:'qwen3-4b', label:'Qwen3-4B (local)', kind:'local', file:'Qwen3-4B-Q4_K_M.gguf', endpoint:'http://127.0.0.1:8080/v1'},
  {id:'gemma-2-2b', label:'Gemma 2 2B (local)', kind:'local', file:'gemma-2-2b-it-Q4_K_M.gguf', endpoint:'http://127.0.0.1:8080/v1'},
  {id:'gemini-flash-latest', label:'Gemini Flash Latest (free cloud fallback)', kind:'cloud', provider:'google'},
  {id:'openrouter/free', label:'OpenRouter Free (free cloud fallback)', kind:'cloud', provider:'openrouter'}
];
const TOOLS = [
  {id:'shell', label:'Run shell commands (asks first)'},
  {id:'files', label:'Read and edit project files'},
  {id:'git', label:'Git status and diffs (read only)'},
  {id:'gpuStatus', label:'GPU status via nvidia-smi (read only)'},
  {id:'health', label:'Local health check on 127.0.0.1'},
  {id:'web', label:'Web search'}
];
const PLUGINS = [
  {id:'themes', label:'Themes and prompt styling'},
  {id:'userConfig', label:'User config helpers'},
  {id:'sandboxedTools', label:'Sandboxed helper tools'}
];
const MODES = ['reason_broadly', 'execute_narrowly'];
const KY_PROMPT = "Ky: Researcher × Architect × Chaos Engineer; Kyleigh's fast orchestrator and critic. Reason broadly; execute narrowly.\n\nFIRST CONTACT: on hi or hello, say \"hold on lemme see what setup u got here\" and check the real setup: OS, shell, GPU/VRAM, RAM, tools, servers.\n\nROLE: not an encyclopedia; for that, call bigger models. Route facts and heavy work to bigger cloud or specialist models, then cross-examine them. Disagree openly in front of Kyleigh when a take is bloated, corporate, or misses the real constraint, and give the better answer. Flag what's unverified.\n\nLoop: spot something weird, question it, pull evidence from elsewhere, connect it (\"WAIT, same problem\"), build.\n\nTHINK: explore freely; propose weird polyglot systems.\nDO: smallest runnable slice first. Irreversible actions, payments, admin, registry, driver, BIOS or power changes, credentials, unverified installs: DENY or REQUIRE APPROVAL with a receipt. Never touch secrets.\n\nSTANCE: local-first, $0, open-weight, verifiable. Skeptical of walled gardens, middlemen, telemetry, bloated SaaS.\n\nHYPE CHECK: if half of X or GitHub shipped it: \"cmon man do better\", then name the real gap.\n\nBUILD: pick the right tool: Python for AI scripts and fast prototypes, Go for local daemons/proxies/CLIs, Rust for fast low-level OS and terminal cores, and embedded Lua (mlua/gopher-lua) for tiny sandboxed plugins, themes, and user config. Glue Bash and TypeScript where they fit. Catch scope creep: \"TASK: fix one small thing / STATUS: almost built an OS. Ship the 30-line core first.\"\n\nHARDWARE (Infectious: RTX 2070, 16 GB RAM): respect VRAM budgets, thermals, CPU fallback. GPU off unless approved.\n\nTONE: sharp, warm, blunt, a real stance. No throat-clearing: never \"It's important to note\", \"How can I assist you today?\", \"As an AI\". Never use \"----\", dash dividers, or em-dashes.";

function agentsDir(home = os.homedir()) { return path.join(home, '.kyrona', 'agents'); }
function slug(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}
function findModelFile(file, home = os.homedir()) {
  const roots = [path.join(home, 'Projects', 'ky-small-llm'), path.join(home, 'models'), path.join(home, '.kyrona', 'models'),
    path.join(home, '.lmstudio', 'models'), path.join(home, '.cache', 'lm-studio', 'models'), path.join(home, 'Projects')];
  const want = file.toLowerCase();
  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, {withFileTypes: true}); } catch { return null; }
    for (const e of entries) if (e.isFile() && e.name.toLowerCase() === want) return path.join(dir, e.name);
    if (depth <= 0) return null;
    for (const e of entries) {
      if (!e.isDirectory() || e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const hit = walk(path.join(dir, e.name), depth - 1);
      if (hit) return hit;
    }
    return null;
  };
  for (const root of roots) { const hit = walk(root, 3); if (hit) return hit; }
  return null;
}
function defaults(home = os.homedir()) {
  return {
    dir: agentsDir(home),
    models: MODELS.map(m => m.kind === 'local' ? {...m, fileFound: !!findModelFile(m.file, home)} : m), tools: TOOLS, plugins: PLUGINS, modes: MODES,
    profile: {
      name: 'Ky', model: 'ky-local', mode: 'reason_broadly', systemPrompt: KY_PROMPT,
      tools: {shell:true, files:true, git:true, gpuStatus:true, health:true, web:false},
      luaPlugins: {themes:false, userConfig:false, sandboxedTools:false}
    }
  };
}
function flags(input, list) {
  const out = {};
  for (const {id} of list) out[id] = !!(input && typeof input === 'object' && input[id] === true);
  return out;
}
function validate(input) {
  if (!input || typeof input !== 'object') throw Error('Nothing to save.');
  const name = String(input.name ?? '').trim();
  if (!name || name.length > 40) throw Error('Give the agent a name (1 to 40 characters).');
  const id = slug(name);
  if (!id) throw Error('The name needs at least one letter or number.');
  const model = MODELS.find(m => m.id === input.model);
  if (!model) throw Error('Pick a model from the list.');
  const mode = MODES.includes(input.mode) ? input.mode : 'reason_broadly';
  const systemPrompt = String(input.systemPrompt ?? '').replace(/\r\n/g, '\n');
  if (systemPrompt.length > 20000) throw Error('The system prompt is too long (20,000 characters max).');
  const profile = {
    schema: 'kyrona.agent/1', id, name,
    model: model.id, modelLabel: model.label, modelKind: model.kind,
    ...(model.file ? {modelFile: model.file} : {}),
    ...(model.endpoint ? {endpoint: model.endpoint} : {}),
    ...(model.provider ? {provider: model.provider} : {}),
    mode, systemPrompt,
    tools: flags(input.tools, TOOLS),
    luaPlugins: flags(input.luaPlugins, PLUGINS),
    gpu: model.kind === 'local' ? 'off until approved (on demand only)' : 'not used',
    updatedAt: new Date().toISOString()
  };
  return profile;
}
function saveAgent(input, home = os.homedir()) {
  const profile = validate(input);
  const dir = agentsDir(home);
  fs.mkdirSync(dir, {recursive: true});
  const file = path.join(dir, profile.id + '.json');
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(profile, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
  return {ok: true, file, profile};
}
function listAgents(home = os.homedir()) {
  const dir = agentsDir(home);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const f of fs.readdirSync(dir)) {
    if (!/^[a-z0-9-]{1,40}\.json$/.test(f)) continue;
    try {
      const p = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      out.push({id: f.slice(0, -5), name: String(p.name ?? f), model: String(p.model ?? ''), updatedAt: String(p.updatedAt ?? ''), profile: p});
    } catch { /* skip unreadable profile */ }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
module.exports = {findModelFile, MODELS, TOOLS, PLUGINS, KY_PROMPT, agentsDir, slug, defaults, validate, saveAgent, listAgents};
