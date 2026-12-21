'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {listSkills, readSkill, readMiniSkill, togglePin, resolveFolder} = require('../skills.cjs');

function tmp(name) { return fs.mkdtempSync(path.join(os.tmpdir(), 'kyrona-skills-' + name + '-')); }

function fixture() {
  const root = tmp('fx');
  const skillsDir = path.join(root, 'skills');
  const homeDir = path.join(root, 'home');
  fs.mkdirSync(skillsDir); fs.mkdirSync(homeDir);
  const skills = [
    {id: 'proposal-gate', name: 'Proposal Gate', category: 'Trading & Research', tags: ['proposal'], description: 'Final gate'},
    {id: 'citation-discipline', name: 'Citation Discipline', category: 'Trading & Research', tags: ['sec'], description: 'Citations'},
    {id: 'systematic-debugging', name: 'Systematic Debugging', category: 'Testing & Debugging', tags: ['debug'], description: 'Debug'},
    {id: 'shell', name: 'Shell', category: 'Systems, OS & Terminal', tags: [], description: 'Shell'},
    {id: 'agent-browser', name: 'agent-browser', category: 'AI & Agents', tags: ['browser'], description: 'Browser'}
  ];
  for (const s of skills) { fs.mkdirSync(path.join(skillsDir, s.id)); fs.writeFileSync(path.join(skillsDir, s.id, 'SKILL.md'), '# ' + s.name + '\n\nBody of ' + s.id + '\n'); }
  fs.writeFileSync(path.join(skillsDir, 'index.json'), JSON.stringify({total_skills: skills.length, categories: {'Trading & Research': 2, 'Testing & Debugging': 1, 'Systems, OS & Terminal': 1, 'AI & Agents': 1}, skills}));
  fs.writeFileSync(path.join(skillsDir, 'category-guides.json'), JSON.stringify({categories: {'Trading & Research': {preferred_languages: ['Python', 'Go'], automations: ['Fetch EDGAR facts in Python'], token_rule: 'Validate in code first.'}}}));
  fs.mkdirSync(path.join(skillsDir, '_mini-skills'));
  fs.writeFileSync(path.join(skillsDir, '_mini-skills', 'sec-edgar-xbrl-pitfalls.md'), '# SEC EDGAR XBRL Pitfalls\n\nNiche sheet.\n');
  fs.writeFileSync(path.join(skillsDir, '_mini-skills', 'README.md'), '# Mini-Skills\n');
  fs.mkdirSync(path.join(skillsDir, '_by-type'));
  fs.writeFileSync(path.join(root, 'outside.md'), 'secret outside');
  return {root, skillsDir, homeDir};
}

test('listSkills reads the real schema, counts categories, seeds pins only from existing ids', () => {
  const f = fixture();
  const d = listSkills(f);
  assert.equal(d.ok, true);
  assert.equal(d.total, 5);
  assert.deepEqual(d.categories.map(c => c.name + ':' + c.count), ['Trading & Research:2', 'Testing & Debugging:1', 'Systems, OS & Terminal:1', 'AI & Agents:1']);
  assert.equal(d.categoryCount, 4);
  assert.deepEqual(d.pinned, ['citation-discipline', 'proposal-gate', 'systematic-debugging', 'shell']);
  assert.equal(d.pinsSeeded, true);
  assert.ok(fs.existsSync(path.join(f.homeDir, '.kyrona', 'pinned-skills.json')));
  assert.equal(d.byTypeExists, true);
  const tr = d.categories.find(c => c.name === 'Trading & Research');
  assert.deepEqual(tr.guide.preferred_languages, ['Python', 'Go']);
  assert.equal(d.categories.find(c => c.name === 'AI & Agents').guide, null);
  assert.deepEqual(d.miniSkills.map(m => m.id), ['sec-edgar-xbrl-pitfalls']);
  assert.equal(d.miniSkills[0].name, 'SEC EDGAR XBRL Pitfalls');
  const again = listSkills(f);
  assert.equal(again.pinsSeeded, false);
  assert.deepEqual(again.pinned, d.pinned);
});

test('listSkills handles a missing or corrupt index.json gracefully', () => {
  const f = fixture();
  fs.unlinkSync(path.join(f.skillsDir, 'index.json'));
  let d = listSkills(f);
  assert.equal(d.ok, false);
  assert.match(d.error, /not found/);
  assert.deepEqual(d.skills, []);
  fs.writeFileSync(path.join(f.skillsDir, 'index.json'), '{not json');
  d = listSkills(f);
  assert.equal(d.ok, false);
  assert.match(d.error, /could not be read/);
  fs.writeFileSync(path.join(f.skillsDir, 'index.json'), JSON.stringify({skills: 'nope'}));
  d = listSkills(f);
  assert.equal(d.ok, false);
  const none = listSkills({skillsDir: path.join(f.root, 'does-not-exist'), homeDir: f.homeDir});
  assert.equal(none.ok, false);
});

test('listSkills reads a UTF-16 index.json written by PowerShell redirection', () => {
  const f = fixture();
  const raw = fs.readFileSync(path.join(f.skillsDir, 'index.json'), 'utf8');
  fs.writeFileSync(path.join(f.skillsDir, 'index.json'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(raw, 'utf16le')]));
  const d = listSkills(f);
  assert.equal(d.ok, true);
  assert.equal(d.total, 5);
});

test('readSkill returns SKILL.md and blocks traversal, absolute paths and unknown ids', () => {
  const f = fixture();
  const r = readSkill('proposal-gate', f);
  assert.equal(r.ok, true);
  assert.match(r.text, /Body of proposal-gate/);
  assert.equal(r.skill.category, 'Trading & Research');
  for (const bad of ['../outside', '..\\outside', '..', '.', '/etc/passwd', 'C:\\Windows\\win.ini', 'proposal-gate/../shell', 'proposal-gate\\SKILL.md', '_mini-skills', '_by-type', '', null, 42, 'unknown-skill']) {
    const x = readSkill(bad, f);
    assert.equal(x.ok, false, 'should reject ' + String(bad));
    assert.equal(x.text, undefined);
  }
});

test('readSkill refuses a SKILL.md that is a link pointing outside the skills folder', (t) => {
  const f = fixture();
  const dir = path.join(f.skillsDir, 'agent-browser');
  fs.unlinkSync(path.join(dir, 'SKILL.md'));
  try { fs.symlinkSync(path.join(f.root, 'outside.md'), path.join(dir, 'SKILL.md'), 'file'); }
  catch { t.skip('symlinks need extra rights on this machine'); return; }
  const r = readSkill('agent-browser', f);
  assert.equal(r.ok, false);
  assert.match(r.error, /outside/);
});

test('readMiniSkill reads a mini-skill and blocks traversal', () => {
  const f = fixture();
  const r = readMiniSkill('sec-edgar-xbrl-pitfalls', f);
  assert.equal(r.ok, true);
  assert.match(r.text, /Niche sheet/);
  for (const bad of ['../index.json', '..\\proposal-gate\\SKILL.md', 'README', 'nope', 'C:\\x.md', '']) assert.equal(readMiniSkill(bad, f).ok, false, String(bad));
});

test('togglePin persists pin and unpin in a temp home dir', () => {
  const f = fixture();
  listSkills(f);
  let r = togglePin('agent-browser', f);
  assert.equal(r.ok, true);
  assert.equal(r.pinnedNow, true);
  assert.ok(r.pinned.includes('agent-browser'));
  let saved = JSON.parse(fs.readFileSync(path.join(f.homeDir, '.kyrona', 'pinned-skills.json'), 'utf8'));
  assert.ok(saved.pinned.includes('agent-browser'));
  assert.deepEqual(listSkills(f).pinned, r.pinned);
  r = togglePin('agent-browser', f);
  assert.equal(r.pinnedNow, false);
  saved = JSON.parse(fs.readFileSync(path.join(f.homeDir, '.kyrona', 'pinned-skills.json'), 'utf8'));
  assert.ok(!saved.pinned.includes('agent-browser'));
  r = togglePin('proposal-gate', f);
  assert.equal(r.pinnedNow, false);
  assert.ok(!listSkills(f).pinned.includes('proposal-gate'));
  assert.equal(togglePin('../x', f).ok, false);
  assert.equal(togglePin('unknown-skill', f).ok, false);
  const leftovers = fs.readdirSync(path.join(f.homeDir, '.kyrona')).filter(n => n.endsWith('.tmp'));
  assert.deepEqual(leftovers, []);
});

test('resolveFolder only returns folders inside the skills folder', () => {
  const f = fixture();
  assert.equal(resolveFolder({kind: 'by-type'}, f).path, path.join(f.skillsDir, '_by-type'));
  assert.equal(resolveFolder(undefined, f).path, path.join(f.skillsDir, '_by-type'));
  assert.equal(resolveFolder({kind: 'mini-skills'}, f).path, path.join(f.skillsDir, '_mini-skills'));
  assert.equal(resolveFolder({kind: 'skill', id: 'shell'}, f).path, path.join(f.skillsDir, 'shell'));
  for (const bad of [{kind: 'skill', id: '..'}, {kind: 'skill', id: '../home'}, {kind: 'skill', id: '_mini-skills'}, {kind: 'skill', id: 'nope'}, {kind: 'other'}, {kind: 'skill', id: 'C:\\'}]) {
    assert.equal(resolveFolder(bad, f).ok, false, JSON.stringify(bad));
  }
  fs.rmdirSync(path.join(f.skillsDir, '_by-type'));
  assert.equal(resolveFolder({kind: 'by-type'}, f).path, f.skillsDir);
});

const realSkills = path.join(os.homedir(), 'skills');
test('real skills library: 645 skills, 13 categories, Trading and Research, guides for every category', {skip: !fs.existsSync(path.join(realSkills, 'index.json'))}, () => {
  const home = tmp('realhome');
  const d = listSkills({skillsDir: realSkills, homeDir: home});
  assert.equal(d.ok, true);
  assert.equal(d.total, 645);
  assert.equal(d.categoryCount, 13);
  assert.equal(d.categories.reduce((a, c) => a + c.count, 0), 645);
  const tr = d.categories.find(c => c.name === 'Trading & Research');
  assert.ok(tr && tr.count >= 5);
  for (const id of ['citation-discipline', 'claim-ledger', 'evidence-grading', 'timestamp-normalization', 'proposal-gate']) {
    assert.equal(d.skills.find(s => s.id === id).category, 'Trading & Research');
    assert.ok(d.pinned.includes(id));
  }
  assert.deepEqual(d.categories.filter(c => !c.guide).map(c => c.name), []);
  assert.ok(d.miniSkills.length >= 5);
  assert.equal(d.byTypeExists, true);
  assert.equal(readSkill('proposal-gate', {skillsDir: realSkills}).ok, true);
});
