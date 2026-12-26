'use strict';
// GPU Operator Panel (main-process module): read-only telemetry plus the two
// actions only Ky chooses: saving her limits to gpu-panel.json, and running the
// identity-guarded `kyrona gpu stop`. This module NEVER starts the GPU worker
// and NEVER touches clocks, power limits, AWCC profiles or drivers.
// Every call is a one-shot spawn; nothing here polls or stays resident.
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const run = promisify(execFile);
const { shellEnv } = require('./core.cjs');

const RTX_DIR = path.join(os.homedir(), '.pi', 'agent', 'local-rtx');
const PANEL_CFG = path.join(RTX_DIR, 'gpu-panel.json');
const OWNER_RECORD = path.join(RTX_DIR, 'kyrona-direct.json');
const KYRONA_CMD = path.join(os.homedir(), '.pi', 'agent', 'bin', 'kyrona.cmd');

// Same defaults and clamps as the Pi-side gpu-panel extension: one brain, two doors.
const DEFAULTS = { vramCeilingMiB: 5632, vramHardMiB: 6144, tempCautionC: 75, tempAbortC: 82,
  launch: { ctxSize: 16384, threads: 2, gpuLayers: 99 } };
const CLAMPS = { vramCeilingMiB: [256, 8192], vramHardMiB: [256, 8192],
  tempCautionC: [50, 95], tempAbortC: [50, 95], ctxSize: [512, 65536], threads: [1, 8], gpuLayers: [0, 99] };

function asInt(v, dflt) { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : dflt; }
function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }
function normalizeConfig(raw) {
  const c = { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
  c.launch = { ...DEFAULTS.launch, ...(c.launch && typeof c.launch === 'object' ? c.launch : {}) };
  for (const [k, [min, max]] of Object.entries(CLAMPS)) {
    if (k in c.launch) c.launch[k] = clamp(asInt(c.launch[k], DEFAULTS.launch[k]), min, max);
    else c[k] = clamp(asInt(c[k], DEFAULTS[k]), min, max);
  }
  return c;
}

// Read-only. Returns the effective config (existing file merged onto defaults).
function config() {
  return fs.readFile(PANEL_CFG, 'utf8')
    .then(text => normalizeConfig(JSON.parse(text)))
    .catch(() => normalizeConfig(DEFAULTS))
    .then(c => ({ ok: true, config: c, file: PANEL_CFG }));
}

// Ky-driven save: merge patch onto the live file, validate, back up the previous
// contents to gpu-panel.json.bak-kyrona-terminal, write atomically-ish.
async function saveConfig(patch) {
  let current = null;
  try { current = normalizeConfig(JSON.parse(await fs.readFile(PANEL_CFG, 'utf8'))); }
  catch { current = normalizeConfig(DEFAULTS); }
  const next = normalizeConfig({ ...current, ...(patch && typeof patch === 'object' ? patch : {}) });
  if ((patch && typeof patch === 'object' ? patch : null) && 'launch' in patch) {
    next.launch = normalizeConfig({ launch: { ...current.launch, ...(patch.launch && typeof patch.launch === 'object' ? patch.launch : {}) } }).launch;
  }
  if (next.vramHardMiB < next.vramCeilingMiB)
    return { ok: false, error: `vramHardMiB (${next.vramHardMiB}) must be >= vramCeilingMiB (${next.vramCeilingMiB}).` };
  if (next.tempAbortC < next.tempCautionC + 1)
    return { ok: false, error: `tempAbortC (${next.tempAbortC} °C) must be above tempCautionC (${next.tempCautionC} °C).` };
  const previous = await fs.readFile(PANEL_CFG, 'utf8').catch(() => null);
  if (previous != null) await fs.writeFile(PANEL_CFG + '.bak-kyrona-terminal', previous, 'utf8').catch(() => {});
  await fs.writeFile(PANEL_CFG, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return { ok: true, config: next, file: PANEL_CFG, backedUp: previous != null };
}

async function nvidia(fields, timeout = 8000) {
  try {
    const { stdout } = await run('nvidia-smi', ['--query-gpu=' + fields.join(','), '--format=csv,noheader,nounits'], { windowsHide: true, timeout, maxBuffer: 65536 });
    return { ok: true, out: stdout.trim().split(/\r?\n/)[0].split(',').map(s => s.trim()) };
  } catch (e) { return { ok: false, error: String(e.message || e).split('\n')[0] }; }
}

const THROTTLE_BITS = [[0x1, 'Gpu idle'], [0x2, 'App clocks setting'], [0x4, 'SW power cap'], [0x8, 'HW slowdown'],
  [0x10, 'Sync boost'], [0x20, 'SW thermal'], [0x40, 'HW thermal'], [0x80, 'HW power brake']];
function translateThrottle(raw) {
  const n = /^0x[0-9a-f]+$/i.test(raw) ? parseInt(raw, 16) : Number(raw);
  if (!Number.isInteger(n)) return raw || null;
  const bits = THROTTLE_BITS.filter(([b]) => n & b).map(([, label]) => label);
  return bits.length ? bits.join(' + ') : 'none';
}

async function workerSnapshot() {
  const servers = run('tasklist', ['/FI', 'IMAGENAME eq llama-server.exe', '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 8000, maxBuffer: 65536 })
    .then(({ stdout }) => stdout.split(/\r?\n/).filter(l => /llama-server\.exe/i.test(l))
      .map(l => { const p = l.split('","')[1]; return Number.isFinite(Number(p)) ? Number(p) : null; }).filter(pid => pid != null))
    .catch(() => []);
  const ports = run('netstat', ['-ano', '-p', 'tcp'], { windowsHide: true, timeout: 8000, maxBuffer: 65536 })
    .then(({ stdout }) => {
      const listening = port => stdout.split(/\r?\n/).some(l => l.includes(':' + port + ' ') && l.includes('LISTENING') && l.includes('127.0.0.1'));
      return { port19931: listening(19931), port19932: listening(19932) };
    }).catch(() => ({ port19931: null, port19932: null }));
  const owner = fs.readFile(OWNER_RECORD, 'utf8').then(text => {
    const j = JSON.parse(text);
    const pid = Number(j.pid);
    return Number.isFinite(pid) ? { pid, started: Number.isFinite(Number(j.started)) ? Number(j.started) : null } : null;
  }).catch(() => null);
  const [pids, port, ownerRec] = await Promise.all([servers, ports, owner]);
  return { llamaServers: pids, owner: ownerRec, ...port };
}

// Read-only telemetry. One-shot spawns; returns nulls for anything unavailable.
async function telemetry() {
  const base = await nvidia(['name', 'temperature.gpu', 'memory.used', 'memory.total', 'utilization.gpu', 'power.draw', 'clocks.current.graphics', 'pstate']);
  if (!base.ok)
    return { ok: false, error: 'nvidia-smi unavailable: ' + base.error, workers: await workerSnapshot() };
  let throttle = null;
  for (const field of ['clocks_event_reasons.active', 'clocks_throttle_reasons.active']) {
    const r = await nvidia([field], 5000);
    if (r.ok) { throttle = translateThrottle(r.out[0]); break; }
  }
  const [name, temp, memUsed, memTotal, util, power, clock, pstate] = base.out;
  return { ok: true, gpu: {
      name, tempC: Number(temp), memUsedMiB: Number(memUsed), memTotalMiB: Number(memTotal),
      utilPct: Number(util), powerW: Number(power), clockMhz: Number(clock), pstate, throttle
    }, workers: await workerSnapshot() };
}

// Ky-driven stop: runs the real CLI with its own identity guard; we add nothing.
async function stopWorker() {
  try { await fs.access(KYRONA_CMD); }
  catch { return { ok: false, error: 'kyrona.cmd not found at ' + KYRONA_CMD }; }
  try {
    const { stdout, stderr } = await run('cmd.exe', ['/d', '/c', KYRONA_CMD, 'gpu', 'stop'], { windowsHide: true, timeout: 20000, maxBuffer: 65536 });
    return { ok: true, output: (stdout + '\n' + stderr).trim() };
  } catch (e) {
    return { ok: false, error: (e.message || String(e)).trim(), output: ((e && e.stdout) || '') + ((e && e.stderr) || '') };
  }
}

module.exports = { config, saveConfig, telemetry, stopWorker };
