'use strict';
// Skills Browser backend: reads the local skills index, pins, category guides and mini-skills.
// Pure deterministic local file access. No network, no model, no GPU.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const STARTER_PINS = [
  'citation-discipline', 'claim-ledger', 'evidence-grading', 'timestamp-normalization', 'proposal-gate',
  'systematic-debugging', 'debugging-and-error-recovery', 'verification-before-completion',
  'test-driven-development', 'shell', 'skill-creator', 'using-agent-skills', 'incremental-implementation'
];
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/;
const MINI_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.md$/i;
const MAX_TEXT = 2 * 1024 * 1024;

function skillsDirOf(opts) { return (opts && opts.skillsDir) || path.join((opts && opts.homeDir) || os.homedir(), 'skills'); }
function homeDirOf(opts) { return (opts && opts.homeDir) || os.homedir(); }
function pinsFileOf(opts) { return path.join(homeDirOf(opts), '.kyrona', 'pinned-skills.json'); }

function decode(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return swapped.toString('utf16le');
  }
  let s = buf.toString('utf8');
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  return s;
}

function readJson(file) {
  return JSON.parse(decode(fs.readFileSync(file)));
}

function loadIndex(skillsDir) {
  const file = path.join(skillsDir, 'index.json');
  let data;
  try { data = readJson(file); }
  catch (e) {
    const missing = e && e.code === 'ENOENT';
    return {ok: false, error: missing ? 'index.json was not found in ' + skillsDir : 'index.json could not be read: ' + e.message, skills: [], order: []};
  }
  if (!data || !Array.isArray(data.skills)) return {ok: false, error: 'index.json has no skills list', skills: [], order: []};
  const seen = new Set();
  const skills = [];
  for (const s of data.skills) {
    if (!s || typeof s.id !== 'string' || !ID_RE.test(s.id) || s.id.startsWith('_') || seen.has(s.id)) continue;
    seen.add(s.id);
    skills.push({
      id: s.id,
      name: typeof s.name === 'string' && s.name ? s.name : s.id,
      category: typeof s.category === 'string' && s.category ? s.category : 'Uncategorized',
      tags: Array.isArray(s.tags) ? s.tags.filter(t => typeof t === 'string') : [],
      description: typeof s.description === 'string' ? s.description : '',
      folder: s.id
    });
  }
  const order = data.categories && typeof data.categories === 'object' && !Array.isArray(data.categories) ? Object.keys(data.categories) : [];
  return {ok: true, error: null, skills, order, total: data.total_skills, generatedAt: data.generated_at || null};
}

function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }

function readPins(opts, ids) {
  const file = pinsFileOf(opts);
  let raw;
  try { raw = readJson(file); }
  catch (e) {
    if (e && e.code === 'ENOENT') {
      const seeded = STARTER_PINS.filter(id => ids.has(id));
      let saved = false;
      if (ids.size) { try { writePins(file, seeded); saved = true; } catch { saved = false; } }
      return {pinned: seeded, seeded: true, saved, file};
    }
    return {pinned: STARTER_PINS.filter(id => ids.has(id)), seeded: false, saved: false, file, error: 'pinned-skills.json could not be read: ' + e.message};
  }
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.pinned) ? raw.pinned : [];
  const out = [];
  for (const id of list) if (typeof id === 'string' && ids.has(id) && !out.includes(id)) out.push(id);
  return {pinned: out, seeded: false, saved: true, file};
}

function writePins(file, pinned) {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const tmp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
  const body = JSON.stringify({version: 1, pinned, updated_at: new Date().toISOString()}, null, 2) + '\n';
  fs.writeFileSync(tmp, body, 'utf8');
  try { fs.renameSync(tmp, file); }
  catch (e) {
    // Windows can refuse to replace a file that another process holds open. Fall back to a direct write.
    try { fs.writeFileSync(file, body, 'utf8'); } finally { try { fs.unlinkSync(tmp); } catch {} }
  }
}

function loadGuides(skillsDir) {
  try {
    const g = readJson(path.join(skillsDir, 'category-guides.json'));
    const cats = g && g.categories && typeof g.categories === 'object' ? g.categories : {};
    const out = {};
    for (const [k, v] of Object.entries(cats)) {
      if (!v || typeof v !== 'object') continue;
      out[k] = {
        preferred_languages: Array.isArray(v.preferred_languages) ? v.preferred_languages.filter(x => typeof x === 'string') : [],
        automations: Array.isArray(v.automations) ? v.automations.filter(x => typeof x === 'string') : [],
        token_rule: typeof v.token_rule === 'string' ? v.token_rule : ''
      };
    }
    return out;
  } catch { return {}; }
}

function titleFromMarkdown(text, fallback) {
  const m = /^#\s+(.+)$/m.exec(text);
  return m ? m[1].trim() : fallback;
}

function listMiniSkills(skillsDir) {
  const dir = path.join(skillsDir, '_mini-skills');
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return {dir, exists: false, items: []}; }
  const items = [];
  for (const n of names.sort((a, b) => a.localeCompare(b))) {
    if (!MINI_RE.test(n) || n.toLowerCase() === 'readme.md') continue;
    const file = path.join(dir, n);
    let text = '';
    try { if (!fs.statSync(file).isFile()) continue; text = decode(fs.readFileSync(file)); } catch { continue; }
    const id = n.replace(/\.md$/i, '');
    const desc = (text.split(/\r?\n/).find(l => l.trim() && !l.startsWith('#')) || '').trim();
    items.push({id, file: n, name: titleFromMarkdown(text, id), description: desc, path: file, lines: text.split(/\r?\n/).length});
  }
  return {dir, exists: true, items};
}

function listSkills(opts = {}) {
  const skillsDir = skillsDirOf(opts);
  const idx = loadIndex(skillsDir);
  const ids = new Set(idx.skills.map(s => s.id));
  const pins = readPins(opts, ids);
  const counts = new Map();
  for (const s of idx.skills) counts.set(s.category, (counts.get(s.category) || 0) + 1);
  const names = [...idx.order.filter(c => counts.has(c)), ...[...counts.keys()].filter(c => !idx.order.includes(c)).sort()];
  const guides = loadGuides(skillsDir);
  const categories = names.map(name => ({name, count: counts.get(name), guide: guides[name] || null}));
  const mini = listMiniSkills(skillsDir);
  const byTypeDir = path.join(skillsDir, '_by-type');
  return {
    ok: idx.ok,
    error: idx.error,
    skillsDir,
    total: idx.skills.length,
    indexTotal: typeof idx.total === 'number' ? idx.total : null,
    categories,
    categoryCount: categories.length,
    skills: idx.skills,
    pinned: pins.pinned,
    pinsSeeded: pins.seeded,
    pinsFile: pins.file,
    pinsError: pins.error || null,
    byTypeDir,
    byTypeExists: isDir(byTypeDir),
    miniSkillsDir: mini.dir,
    miniSkillsDirExists: mini.exists,
    miniSkills: mini.items,
    guidesLoaded: Object.keys(guides).length
  };
}

function inside(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function findSkillFile(skillsDir, s) {
  const candidates = [path.join(skillsDir, s.id, 'SKILL.md'), path.join(skillsDir, s.id, 'skill.md')];
  for (const c of candidates) { try { if (fs.statSync(c).isFile()) return c; } catch {} }
  return null;
}

function readSkill(skillId, opts = {}) {
  const skillsDir = skillsDirOf(opts);
  if (typeof skillId !== 'string' || !ID_RE.test(skillId) || skillId.startsWith('_')) return {ok: false, error: 'Invalid skill id.'};
  const idx = loadIndex(skillsDir);
  if (!idx.ok) return {ok: false, error: idx.error};
  const s = idx.skills.find(x => x.id === skillId);
  if (!s) return {ok: false, error: 'Unknown skill: ' + skillId};
  const folder = path.join(skillsDir, s.id);
  if (!inside(skillsDir, folder)) return {ok: false, error: 'Skill folder is outside the skills folder.'};
  const file = findSkillFile(skillsDir, s);
  if (!file) return {ok: false, error: 'SKILL.md was not found for ' + skillId, skill: s, folder};
  // Resolve links and junctions, then make sure the real file still lives inside the skills folder
  // or is the target of this skill's own folder (for example a skill folder that is itself a junction).
  let real;
  try { real = fs.realpathSync(file); } catch (e) { return {ok: false, error: 'Could not open ' + file + ': ' + e.message}; }
  let realFolder = folder;
  try { realFolder = fs.realpathSync(folder); } catch {}
  let realRoot = skillsDir;
  try { realRoot = fs.realpathSync(skillsDir); } catch {}
  if (!inside(realRoot, real) && !inside(realFolder, real)) return {ok: false, error: 'SKILL.md points outside the skills folder.'};
  let st;
  try { st = fs.statSync(real); } catch (e) { return {ok: false, error: e.message}; }
  if (st.size > MAX_TEXT) return {ok: false, error: 'SKILL.md is too large to show here (' + st.size + ' bytes).'};
  const text = decode(fs.readFileSync(real));
  return {ok: true, skill: s, folder, path: file, text};
}

function readMiniSkill(id, opts = {}) {
  const skillsDir = skillsDirOf(opts);
  const fileName = typeof id === 'string' && !/\.md$/i.test(id) ? id + '.md' : id;
  if (typeof fileName !== 'string' || !MINI_RE.test(fileName)) return {ok: false, error: 'Invalid mini-skill id.'};
  const dir = path.join(skillsDir, '_mini-skills');
  const file = path.join(dir, fileName);
  if (!inside(dir, file)) return {ok: false, error: 'Mini-skill is outside the mini-skills folder.'};
  const known = listMiniSkills(skillsDir).items.find(m => m.file.toLowerCase() === fileName.toLowerCase());
  if (!known) return {ok: false, error: 'Unknown mini-skill: ' + id};
  let real;
  try { real = fs.realpathSync(known.path); } catch (e) { return {ok: false, error: e.message}; }
  let realDir = dir;
  try { realDir = fs.realpathSync(dir); } catch {}
  if (!inside(realDir, real)) return {ok: false, error: 'Mini-skill points outside the mini-skills folder.'};
  let st;
  try { st = fs.statSync(real); } catch (e) { return {ok: false, error: e.message}; }
  if (st.size > MAX_TEXT) return {ok: false, error: 'Mini-skill is too large to show here (' + st.size + ' bytes).'};
  const text = decode(fs.readFileSync(real));
  return {ok: true, mini: known, folder: dir, path: known.path, text};
}

function togglePin(skillId, opts = {}) {
  const skillsDir = skillsDirOf(opts);
  if (typeof skillId !== 'string' || !ID_RE.test(skillId)) return {ok: false, error: 'Invalid skill id.'};
  const idx = loadIndex(skillsDir);
  if (!idx.ok) return {ok: false, error: idx.error};
  const ids = new Set(idx.skills.map(s => s.id));
  if (!ids.has(skillId)) return {ok: false, error: 'Unknown skill: ' + skillId};
  const cur = readPins(opts, ids);
  const wasPinned = cur.pinned.includes(skillId);
  const pinned = wasPinned ? cur.pinned.filter(x => x !== skillId) : [...cur.pinned, skillId];
  try { writePins(pinsFileOf(opts), pinned); }
  catch (e) { return {ok: false, error: 'Could not save pins: ' + e.message, pinned: cur.pinned}; }
  return {ok: true, id: skillId, pinnedNow: !wasPinned, pinned};
}

// Works out which folder the Open folder button may open. Returns a path strictly inside skillsDir.
function resolveFolder(req, opts = {}) {
  const skillsDir = skillsDirOf(opts);
  const kind = req && typeof req === 'object' ? req.kind : (typeof req === 'string' ? req : 'by-type');
  let target;
  if (!kind || kind === 'by-type') {
    const bt = path.join(skillsDir, '_by-type');
    target = isDir(bt) ? bt : skillsDir;
  } else if (kind === 'mini-skills') {
    target = path.join(skillsDir, '_mini-skills');
  } else if (kind === 'skill') {
    const id = req.id;
    if (typeof id !== 'string' || !ID_RE.test(id) || id.startsWith('_')) return {ok: false, error: 'Invalid skill id.'};
    const idx = loadIndex(skillsDir);
    if (!idx.skills.some(s => s.id === id)) return {ok: false, error: 'Unknown skill: ' + id};
    target = path.join(skillsDir, id);
  } else if (kind === 'root') {
    target = skillsDir;
  } else {
    return {ok: false, error: 'Unknown folder request.'};
  }
  if (!inside(skillsDir, target)) return {ok: false, error: 'Folder is outside the skills folder.'};
  if (!isDir(target)) return {ok: false, error: 'Folder not found: ' + target};
  return {ok: true, path: target};
}

module.exports = {listSkills, readSkill, readMiniSkill, togglePin, resolveFolder, STARTER_PINS, decode};
