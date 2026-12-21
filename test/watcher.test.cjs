'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const w=require('../watcher.cjs');

const NOW={now:'2026-12-20T23:00:00Z'};
const codes=r=>r.failures.map(f=>f.code);
const clone=o=>JSON.parse(JSON.stringify(o));

// Shape produced by edgar_scout.py build_ticker_bundle, wrapped in the output object.
function edgarBundle(overrides){
  const bundle={
    ticker:'NVDA', entity_name:'NVIDIA CORP', cik:'0001045810', observed_at:'2026-12-20T20:00:00+00:00',
    recent_filings:[{form:'10-Q', filing_date:'2026-12-09', report_date:'2026-10-25', accession:'0001045810-26-000123', url:'https://www.sec.gov/Archives/edgar/data/1045810/x/nvda.htm'}],
    claim_ledger:[
      {claim_id:'CLM-001', subject:'NVDA', predicate:'revenue', value:57006000000, unit:'USD', period:'CY2026Q3',
        claim_text:'NVDA reported revenue of 57,006,000,000 USD for period ending 2026-10-25 (10-Q).', material:true, status:'SUPPORTED', evidence_ids:['EVD-001'], depends_on:[]},
      {claim_id:'CLM-002', subject:'NVDA', predicate:'cash_and_equivalents', value:9000000000, unit:'USD', period:'CY2026Q3I',
        claim_text:'NVDA reported cash_and_equivalents of 9,000,000,000 USD for period ending 2026-10-25 (10-Q).', material:true, status:'SUPPORTED', evidence_ids:['EVD-002'], depends_on:[]}
    ],
    evidence_objects:[
      {evidence_id:'EVD-001', evidence_type:'tool_output', evidence_grade:'A1',
        source:{title:'NVDA SEC 10-Q XBRL (Revenues)', locator:'us-gaap:Revenues, frame=CY2026Q3, accn=0001045810-26-000123', source_id:'sec:edgar:cik0001045810:0001045810-26-000123:Revenues', url:'https://data.sec.gov/api/xbrl/companyfacts/CIK0001045810.json'},
        quote_or_output:'Revenues = 57006000000 USD (form=10-Q, start=2026-07-27, end=2026-10-25, filed=2026-12-09)',
        published_at:'2026-12-09', observed_at:'2026-12-20T20:00:00+00:00', effective_at:'2026-10-25', period_start:'2026-07-27', period_end:'2026-10-25',
        freshness_status:'CURRENT', fit_notes:'Primary SEC EDGAR XBRL companyfacts record.', upgrade_path:null},
      {evidence_id:'EVD-002', evidence_type:'tool_output', evidence_grade:'A1',
        source:{title:'NVDA SEC 10-Q XBRL (CashAndCashEquivalentsAtCarryingValue)', locator:'us-gaap:CashAndCashEquivalentsAtCarryingValue, frame=CY2026Q3I, accn=0001045810-26-000123', source_id:'sec:edgar:cik0001045810:0001045810-26-000123:CashAndCashEquivalentsAtCarryingValue', url:'https://data.sec.gov/api/xbrl/companyfacts/CIK0001045810.json'},
        quote_or_output:'CashAndCashEquivalentsAtCarryingValue = 9000000000 USD (form=10-Q, start=None, end=2026-10-25, filed=2026-12-09)',
        published_at:'2026-12-09', observed_at:'2026-12-20T20:00:00+00:00', effective_at:'2026-10-25', period_start:null, period_end:'2026-10-25',
        freshness_status:'CURRENT', fit_notes:'Primary SEC EDGAR XBRL companyfacts record.', upgrade_path:null}
    ],
    citation_gate:{gate:'PASS', material_claims:2, supported_material_claims:2, evidence_coverage:1, blocking_claim_ids:[]}
  };
  Object.assign(bundle, overrides||{});
  return {generated_at:'2026-12-20T20:00:01+00:00', missing_tickers:[], bundles:{NVDA:bundle}};
}

test('valid A1/A2 skill pack proposal with a derived number passes with coverage 1',()=>{
  const r=w.validateProposal(JSON.stringify(w.samplePassProposal()),NOW);
  assert.equal(r.verdict,'PASS',JSON.stringify(r.failures));
  assert.equal(r.evidence_coverage,1);
  assert.equal(r.counts.material_claims,3);
  assert.equal(r.counts.supported_material_claims,3);
  assert.deepEqual(r.failures,[]);
  assert.ok(r.checked_at);
});
test('single skill pack evidence object from the README passes',()=>{
  const r=w.validateProposal({claim_id:'CLM-001', claim:'Revenue increased 18% year over year.', status:'SUPPORTED', evidence_type:'filing_passage',
    source:{title:'Q3 10-Q', locator:'p. 27, Revenue section', source_id:'sec:10q:2026q3'}, quote_or_output:'Revenue increased ...',
    evidence_grade:'A1', observed_at:'2026-12-20T17:43:00-08:00', effective_at:'2026-09-30T00:00:00Z', confidence:'high'},NOW);
  assert.equal(r.format,'claim_object');
  assert.equal(r.verdict,'PASS',JSON.stringify(r.failures));
});
test('unsupported claim fails with coverage below 1',()=>{
  const p=clone(w.samplePassProposal());
  p.claim_ledger[1].status='UNSUPPORTED';
  const r=w.validateProposal(p,NOW);
  assert.equal(r.verdict,'FAIL');
  assert.ok(r.evidence_coverage<1);
  assert.ok(codes(r).includes('STATUS_UNSUPPORTED'));
  assert.ok(codes(r).includes('DERIVED_UNSUPPORTED_INPUT'));
  assert.ok(r.blocking_claim_ids.includes('CLM-002'));
});
test('UNKNOWN status fails',()=>{
  const p=clone(w.samplePassProposal());
  p.claim_ledger[0].status='UNKNOWN';
  assert.equal(w.validateProposal(p,NOW).verdict,'FAIL');
});
test('built in FAIL sample fails',()=>{
  const r=w.validateProposal(w.samples().fail,NOW);
  assert.equal(r.verdict,'FAIL');
  assert.ok(r.evidence_coverage<1);
});
test('missing timestamps fail',()=>{
  const p=clone(w.samplePassProposal());
  delete p.claim_ledger[0].observed_at;
  delete p.claim_ledger[0].published_at;
  delete p.claim_ledger[0].effective_at;
  const r=w.validateProposal(p,NOW);
  assert.equal(r.verdict,'FAIL');
  assert.ok(codes(r).includes('UNDATED'));
});
test('invalid timestamps fail',()=>{
  const p=clone(w.samplePassProposal());
  p.claim_ledger[0].observed_at='yesterday';
  p.claim_ledger[1].effective_at='2026-02-30';
  const r=w.validateProposal(p,NOW);
  assert.equal(r.verdict,'FAIL');
  assert.equal(codes(r).filter(c=>c==='BAD_TIMESTAMP').length,2);
});
test('inverted timestamps fail',()=>{
  const b=edgarBundle();
  b.bundles.NVDA.evidence_objects[0].period_start='2026-11-30';
  const r=w.validateProposal(b,NOW);
  assert.equal(r.verdict,'FAIL');
  assert.ok(codes(r).includes('INVERTED_TIMESTAMPS'));
});
test('stale evidence fails',()=>{
  const b=edgarBundle();
  b.bundles.NVDA.evidence_objects[0].published_at='2026-01-05';
  const r=w.validateProposal(b,NOW);
  assert.equal(r.verdict,'FAIL');
  assert.ok(codes(r).includes('STALE_EVIDENCE'));
});
test('bad source grade D or X on a material claim fails',()=>{
  for (const g of ['D','X','C']) {
    const p=clone(w.samplePassProposal());
    p.claim_ledger[0].evidence_grade=g;
    const r=w.validateProposal(p,NOW);
    assert.equal(r.verdict,'FAIL',g);
    assert.ok(codes(r).includes('GRADE_BELOW_POLICY'),g);
  }
});
test('broken derived number missing formula or inputs fails',()=>{
  const p=clone(w.samplePassProposal());
  delete p.claim_ledger[2].formula;
  p.claim_ledger[2].inputs=[];
  const r=w.validateProposal(p,NOW);
  assert.equal(r.verdict,'FAIL');
  assert.ok(codes(r).includes('DERIVED_MISSING_FORMULA'));
  assert.ok(codes(r).includes('DERIVED_MISSING_INPUTS'));
  const q=clone(w.samplePassProposal());
  q.claim_ledger[2].inputs=['CLM-099'];
  assert.ok(codes(w.validateProposal(q,NOW)).includes('DERIVED_UNKNOWN_INPUT'));
});
test('invalid JSON fails with a clear error',()=>{
  const r=w.validateProposal('{"claim_ledger": [',NOW);
  assert.equal(r.verdict,'FAIL');
  assert.equal(r.evidence_coverage,0);
  assert.equal(r.failures[0].code,'INVALID_JSON');
  assert.equal(w.validateProposal('',NOW).failures[0].code,'EMPTY_INPUT');
});
test('Kyrona Scout proposal schema sample passes with A1/A2 policy',()=>{
  const r=w.validateProposal(JSON.stringify(w.sampleScoutProposal()),NOW);
  assert.equal(r.format,'kyrona_scout_proposal');
  assert.equal(r.verdict,'PASS',JSON.stringify(r.failures));
  assert.equal(r.evidence_coverage,1);
  assert.equal(r.proposal_id,'PRP-20261220-001');
  assert.equal(r.grade_policy,'A1/A2');
});
test('Kyrona Scout proposal with B1 grade, missing field or unknown field fails',()=>{
  const a=clone(w.sampleScoutProposal());
  a.evidence_objects[0].evidence_grade='B1';
  assert.ok(codes(w.validateProposal(a,NOW)).includes('GRADE_BELOW_POLICY'));
  const b=clone(w.sampleScoutProposal());
  delete b.limit_price;
  assert.ok(codes(w.validateProposal(b,NOW)).includes('SCHEMA_MISSING_FIELD'));
  const c=clone(w.sampleScoutProposal());
  c.market_order=true;
  assert.ok(codes(w.validateProposal(c,NOW)).includes('SCHEMA_UNKNOWN_FIELD'));
  const d=clone(w.sampleScoutProposal());
  d.proposal_gate.status='FAIL';
  assert.ok(codes(w.validateProposal(d,NOW)).includes('SELF_REPORTED_FAIL'));
});
test('Kyrona Scout derived values must reference supported claims',()=>{
  const p=clone(w.sampleScoutProposal());
  p.derived_values=[{derived_id:'DRV-001', inputs:['CLM-001'], formula:'CLM-001 / 1e9', value:57.006, unit:'USD bn', rounding:'3 decimals', computed_at:'2026-12-20T20:01:00Z'}];
  assert.equal(w.validateProposal(p,NOW).verdict,'PASS');
  p.derived_values[0].inputs=['CLM-777'];
  assert.ok(codes(w.validateProposal(p,NOW)).includes('DERIVED_UNKNOWN_INPUT'));
});
test('edgar_scout.py shaped bundle passes, and a stale bundle fails',()=>{
  const r=w.validateProposal(JSON.stringify(edgarBundle()),NOW);
  assert.equal(r.format,'edgar_bundle_set');
  assert.equal(r.verdict,'PASS',JSON.stringify(r.failures));
  assert.equal(r.evidence_coverage,1);
  assert.deepEqual(r.bundles,{NVDA:{verdict:'PASS', evidence_coverage:1}});
  const s=edgarBundle();
  s.bundles.NVDA.claim_ledger[1].status='STALE';
  s.bundles.NVDA.evidence_objects[1].freshness_status='STALE';
  s.bundles.NVDA.citation_gate={gate:'FAIL', material_claims:2, supported_material_claims:1, evidence_coverage:0.5, blocking_claim_ids:['CLM-002']};
  const f=w.validateProposal(s,NOW);
  assert.equal(f.verdict,'FAIL');
  assert.equal(f.evidence_coverage,0.5);
  assert.ok(codes(f).includes('STATUS_STALE'));
  const m=edgarBundle();
  m.missing_tickers=['ZZZZ'];
  assert.ok(codes(w.validateProposal(m,NOW)).includes('MISSING_TICKERS'));
});
test('samples are valid JSON and cover pass, fail and scout',()=>{
  const s=w.samples();
  for (const k of ['pass','fail','scout']) assert.doesNotThrow(()=>JSON.parse(s[k]));
});
test('skill pack presence check reads a temp skills folder',()=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'kyrona-watcher-'));
  try {
    const dir=path.join(home,'skills');
    fs.mkdirSync(dir);
    for (const id of w.SCOUT_SKILLS.slice(0,4)) { fs.mkdirSync(path.join(dir,id)); fs.writeFileSync(path.join(dir,id,'SKILL.md'),'# skill\n'); }
    fs.writeFileSync(path.join(dir,'index.json'),JSON.stringify({total_skills:644, skills:w.SCOUT_SKILLS.slice(0,3).map(id=>({id}))}));
    const s=w.skillPackStatus({home});
    assert.equal(s.skills.length,5);
    assert.equal(s.installedCount,4);
    assert.equal(s.indexedCount,3);
    assert.equal(s.allInstalled,false);
    assert.equal(s.totalIndexed,644);
    assert.equal(s.skills[4].installed,false);
    assert.equal(s.scout.present,false);
    fs.mkdirSync(path.join(dir,'proposal-gate'));
    fs.writeFileSync(path.join(dir,'proposal-gate','SKILL.md'),'# gate\n');
    assert.equal(w.skillPackStatus({home}).allInstalled,true);
  } finally { fs.rmSync(home,{recursive:true,force:true}); }
});
test('Watcher Gate panel is present and new files keep the dash rules',()=>{
  const root=path.join(__dirname,'..');
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  for (const id of ['data-quick="watcher"','id="watcher-panel"','id="watcher-load-pass"','id="watcher-load-fail"','id="watcher-validate"','id="watcher-clear"','id="watcher-input"','id="watcher-refresh"']) assert.ok(html.includes(id),id);
  const pre=fs.readFileSync(path.join(root,'preload.cjs'),'utf8');
  for (const ch of ['watcher:status','watcher:validate','watcher:samples']) assert.ok(pre.includes(ch),ch);
  for (const f of ['watcher.cjs','panel.js','renderer.js','main.cjs','preload.cjs','index.html','styles.css','README.md','test/watcher.test.cjs']) {
    const text=fs.readFileSync(path.join(root,f),'utf8');
    assert.ok(!/[\u2012\u2013\u2014\u2015]/.test(text),f+' has a dash character');
    assert.ok(!text.includes('-'.repeat(4)),f+' has four dashes');
  }
  const src=fs.readFileSync(path.join(root,'watcher.cjs'),'utf8');
  assert.ok(!/require\(['"](?:node:)?(?:https?|net|dgram)['"]\)|fetch\(/.test(src),'watcher.cjs must not use the network');
});

test('circular derived inputs fail instead of passing', () => {
  const p = clone(w.samplePassProposal());
  p.claim_ledger[2].inputs = ['CLM-004'];
  p.claim_ledger.push({ claim_id: 'CLM-004', claim: 'Other derived value.', material: true, status: 'SUPPORTED', evidence_type: 'derived_number',
    inputs: ['CLM-003'], formula: 'CLM-003', unit: '%', computed_at: '2026-12-20T17:44:00-08:00' });
  const r = w.validateProposal(p, NOW);
  assert.equal(r.verdict, 'FAIL');
  assert.ok(codes(r).includes('DERIVED_CYCLE'));
  assert.ok(r.evidence_coverage < 1);
});
test('effective_at after observed_at fails', () => {
  const p = clone(w.samplePassProposal());
  p.claim_ledger[0].effective_at = '2027-06-30';
  const r = w.validateProposal(p, NOW);
  assert.equal(r.verdict, 'FAIL');
  assert.ok(codes(r).includes('EFFECTIVE_AFTER_OBSERVED'));
});
test('non numeric self reported coverage fails', () => {
  const p = clone(w.sampleScoutProposal());
  p.proposal_gate.evidence_coverage = 'NaN';
  const r = w.validateProposal(p, NOW);
  assert.equal(r.verdict, 'FAIL');
  assert.ok(codes(r).includes('SCHEMA_BAD_VALUE'));
});
test('time without a time zone is accepted with a warning', () => {
  const p = clone(w.samplePassProposal());
  p.claim_ledger[0].observed_at = '2026-12-20 10:00:00';
  const r = w.validateProposal(p, NOW);
  assert.equal(r.verdict, 'PASS', JSON.stringify(r.failures));
  assert.ok(r.warnings.some(x => x.code === 'TIMEZONE_MISSING'));
});
test('UTF-16 and BOM files from PowerShell redirection validate', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kyrona-watcher-file-'));
  try {
    const text = JSON.stringify(w.samplePassProposal(), null, 2).replace(/\n/g, '\r\n');
    const utf16 = path.join(dir, 'utf16.json');
    fs.writeFileSync(utf16, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]));
    const r16 = w.validateFile(utf16);
    assert.equal(r16.verdict, 'PASS', JSON.stringify(r16.failures));
    assert.equal(r16.file, utf16);
    const bom = path.join(dir, 'bom.json');
    fs.writeFileSync(bom, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')]));
    assert.equal(w.validateFile(bom).verdict, 'PASS');
    assert.equal(w.validateProposal('\ufeff' + text, NOW).verdict, 'PASS');
    const missing = w.validateFile(path.join(dir, 'missing.json'));
    assert.equal(missing.verdict, 'FAIL');
    assert.equal(missing.failures[0].code, 'FILE_UNREADABLE');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('edge inputs fail cleanly without throwing', () => {
  for (const s of ['', '   ', 'null', '[]', '"hello"', '123', 'true', '{}', '{"claims":"bad"}', '{"claim_ledger":{}}', '{"bundles":{}}', '{"bundles":{"NVDA":null}}']) {
    const r = w.validateProposal(s, NOW);
    assert.equal(r.verdict, 'FAIL', s);
  }
  const p = clone(w.samplePassProposal());
  p.claim_ledger[0].source = null;
  assert.ok(codes(w.validateProposal(p, NOW)).includes('MISSING_SOURCE'));
  const s = w.skillPackStatus({ skillsDir: path.join(os.tmpdir(), 'kyrona-missing-' + Date.now()), scoutDir: path.join(os.tmpdir(), 'kyrona-missing-scout') });
  assert.equal(s.allInstalled, false);
  assert.equal(s.indexOk, false);
});
test('quick actions clear a half typed line, close panels, and Git Status falls back to the project repo', () => {
  const root = path.join(__dirname, '..');
  const panel = fs.readFileSync(path.join(root, 'panel.js'), 'utf8');
  assert.ok(panel.includes("'\\x15'+BASH[name]"));
  assert.ok(panel.includes('git -C ~/Projects/kyrona-terminal status --short --branch'));
  assert.ok(panel.includes('git -C \\"$HOME\\\\Projects\\\\kyrona-terminal\\" status --short --branch'));
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.includes('id="watcher-open"'));
  assert.ok(fs.readFileSync(path.join(root, 'preload.cjs'), 'utf8').includes('watcher:open'));
});
test('Build Your Agent reports local model files that are not on this PC', () => {
  const { defaults, findModelFile } = require('../agents.cjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kyrona-agents-'));
  try {
    const d = defaults(home);
    for (const m of d.models.filter(m => m.kind === 'local')) assert.equal(m.fileFound, false);
    fs.mkdirSync(path.join(home, 'models'), { recursive: true });
    fs.writeFileSync(path.join(home, 'models', 'ky-Q4_K_M.gguf'), 'x');
    assert.equal(findModelFile('ky-Q4_K_M.gguf', home), path.join(home, 'models', 'ky-Q4_K_M.gguf'));
    assert.equal(defaults(home).models.find(m => m.id === 'ky-local').fileFound, true);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
