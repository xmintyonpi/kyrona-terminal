'use strict';
// Watcher Gate: deterministic proposal validator for the Scout citation skill pack
// and the Kyrona Scout proposal / EDGAR bundle formats. Pure local JS.
// No network calls, no model calls, no GPU use.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SCOUT_SKILLS = ['citation-discipline', 'claim-ledger', 'evidence-grading', 'timestamp-normalization', 'proposal-gate'];
const GRADES = ['A1', 'A2', 'B1', 'B2', 'C', 'D', 'X'];
const PROPOSAL_GRADES = ['A1', 'A2', 'B1', 'B2'];
const STRICT_GRADES = ['A1', 'A2'];
const STATUSES = ['SUPPORTED', 'PARTIALLY_SUPPORTED', 'CONTRADICTED', 'STALE', 'UNSUPPORTED', 'UNKNOWN'];
const EVIDENCE_TYPES = ['filing_passage', 'tool_output', 'derived_number'];
const FRESHNESS = ['CURRENT', 'STALE', 'UNKNOWN'];
const PROPOSAL_REQUIRED = ['proposal_id', 'ticker', 'side', 'qty', 'limit_price', 'one_line_claim', 'claim_ledger', 'evidence_objects', 'derived_values', 'proposal_gate', 'as_of'];
const PROPOSAL_ALLOWED = PROPOSAL_REQUIRED.concat(['order_type']);
const LEDGER_REQUIRED = ['claim_id', 'subject', 'predicate', 'value', 'unit', 'period', 'claim_text', 'material', 'status', 'evidence_ids', 'depends_on'];
const EVIDENCE_REQUIRED = ['evidence_id', 'evidence_type', 'evidence_grade', 'source', 'quote_or_output', 'observed_at', 'freshness_status', 'fit_notes'];
const DERIVED_REQUIRED = ['derived_id', 'inputs', 'formula', 'value', 'unit', 'rounding', 'computed_at'];
const MAX_INPUT_CHARS = 1000000;
const DEFAULT_MAX_FILING_AGE_DAYS = 120;
const DAY_MS = 86400000;

function skillsDir(home) { return path.join(home || os.homedir(), 'skills'); }
function scoutDir(home) { return path.join(home || os.homedir(), 'Projects', 'kyrona-scout'); }

function readJson(file) {
  try { return { ok: true, value: JSON.parse(fs.readFileSync(file, 'utf8')) }; }
  catch (e) { return { ok: false, error: e.code === 'ENOENT' ? 'not found' : e.message }; }
}

function skillPackStatus(opts) {
  const o = opts || {};
  const dir = o.skillsDir || skillsDir(o.home);
  const scout = o.scoutDir || scoutDir(o.home);
  const skills = SCOUT_SKILLS.map(id => {
    const file = path.join(dir, id, 'SKILL.md');
    let installed = false, bytes = 0;
    try { const st = fs.statSync(file); installed = st.isFile() && st.size > 0; bytes = st.size; } catch {}
    return { id, installed, bytes, path: file };
  });
  const idx = readJson(path.join(dir, 'index.json'));
  const indexedIds = idx.ok && Array.isArray(idx.value.skills) ? new Set(idx.value.skills.map(s => s && s.id)) : new Set();
  for (const s of skills) s.indexed = indexedIds.has(s.id);
  const total = idx.ok ? (Number.isFinite(idx.value.total_skills) ? idx.value.total_skills : (Array.isArray(idx.value.skills) ? idx.value.skills.length : null)) : null;
  const scoutFiles = ['edgar_scout.py', 'mandate.template.json', 'schemas/proposal.schema.json', 'schemas/verdict.schema.json', 'schemas/decision_log.schema.json'];
  const scoutPresent = scoutFiles.filter(f => fs.existsSync(path.join(scout, f)));
  return {
    skillsDir: dir,
    skills,
    installedCount: skills.filter(s => s.installed).length,
    indexedCount: skills.filter(s => s.indexed).length,
    allInstalled: skills.every(s => s.installed),
    indexOk: idx.ok,
    indexError: idx.ok ? null : idx.error,
    totalIndexed: total,
    indexGeneratedAt: idx.ok ? (idx.value.generated_at || null) : null,
    readmePresent: fs.existsSync(path.join(dir, 'SCOUT-CITATION-PACK-README.md')),
    scout: { dir: scout, present: scoutPresent.length === scoutFiles.length, filesFound: scoutPresent.length, filesExpected: scoutFiles.length }
  };
}

// ISO 8601: full date, or date and time with optional seconds, fraction and zone.
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})?)?$/;
function parseIso(v) {
  if (typeof v !== 'string') return null;
  const m = ISO_RE.exec(v.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  if (m[4] !== undefined) {
    const hh = Number(m[4]), mi = Number(m[5]), ss = m[6] === undefined ? 0 : Number(m[6]);
    if (hh > 23 || mi > 59 || ss > 60) return null;
  }
  const t = Date.parse(m[4] === undefined ? v.trim() + 'T00:00:00Z' : v.trim().replace(' ', 'T') + (m[8] ? '' : 'Z'));
  if (!Number.isFinite(t)) return null;
  return { ms: t, dateOnly: m[4] === undefined, zoneless: m[4] !== undefined && !m[8] };
}

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const nonEmpty = v => typeof v === 'string' && v.trim().length > 0;
const round4 = n => Math.round(n * 10000) / 10000;

function detectFormat(p) {
  if (Array.isArray(p)) return 'claim_list';
  if (!isObj(p)) return 'unknown';
  if (isObj(p.bundles)) return 'edgar_bundle_set';
  if (Array.isArray(p.claim_ledger) && isObj(p.citation_gate) && !p.proposal_id) return 'edgar_bundle';
  if (p.proposal_id !== undefined || p.proposal_gate !== undefined || Array.isArray(p.derived_values)) return 'kyrona_scout_proposal';
  if (Array.isArray(p.claim_ledger) || Array.isArray(p.claims) || Array.isArray(p.evidence_objects)) return 'skill_pack';
  if (p.claim_id !== undefined) return 'claim_object';
  return 'unknown';
}

// Turns file bytes into text: UTF-8, UTF-8 with BOM, or UTF-16 with BOM.
function decodeBytes(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    if (swapped.length % 2 === 0) swapped.swap16();
    return swapped.toString('utf16le');
  }
  return buf.toString('utf8');
}

const MAX_FILE_BYTES = 4 * 1024 * 1024;
// Reads a proposal file chosen by the user and validates it.
function validateFile(file) {
  const checkedAt = new Date().toISOString();
  const bad = (code, message) => ({ verdict: 'FAIL', proposal_gate: 'FAIL', format: 'unknown', evidence_coverage: 0,
    counts: { claims: 0, material_claims: 0, supported_material_claims: 0, evidence_objects: 0, derived_values: 0, failures: 1, warnings: 0 },
    failures: [{ code, claim_id: null, message }], warnings: [], checked_at: checkedAt, citation_gate_ok: false, file });
  let st;
  try { st = fs.statSync(file); } catch (e) { return bad('FILE_UNREADABLE', 'Could not open ' + file + ': ' + e.message); }
  if (!st.isFile()) return bad('FILE_UNREADABLE', file + ' is not a file.');
  if (st.size > MAX_FILE_BYTES) return bad('INPUT_TOO_LARGE', file + ' is larger than 4 MB.');
  let buf;
  try { buf = fs.readFileSync(file); } catch (e) { return bad('FILE_UNREADABLE', 'Could not read ' + file + ': ' + e.message); }
  return Object.assign(validateProposal(decodeBytes(buf)), { file });
}

function validateProposal(input, opts) {
  const o = opts || {};
  const now = o.now ? new Date(o.now) : new Date();
  const checkedAt = now.toISOString();
  const failures = [];
  const warnings = [];
  const fail = (code, claimId, message) => failures.push({ code, claim_id: claimId || null, message });
  const warn = (code, claimId, message) => warnings.push({ code, claim_id: claimId || null, message });
  const counts = { claims: 0, material_claims: 0, supported_material_claims: 0, evidence_objects: 0, derived_values: 0, failures: 0, warnings: 0 };
  const done = (format, extra) => {
    counts.failures = failures.length;
    counts.warnings = warnings.length;
    const coverage = counts.material_claims > 0 ? round4(counts.supported_material_claims / counts.material_claims) : 0;
    const verdict = failures.length === 0 && counts.material_claims > 0 && coverage === 1 ? 'PASS' : 'FAIL';
    return Object.assign({
      verdict, proposal_gate: verdict, format, evidence_coverage: coverage, counts,
      failures, warnings, checked_at: checkedAt,
      citation_gate_ok: verdict === 'PASS'
    }, extra || {});
  };

  let p = input;
  if (Buffer.isBuffer(input)) input = decodeBytes(input);
  if (typeof input === 'string') {
    if (input.charCodeAt(0) === 0xfeff) input = input.slice(1);
    if (input.length > MAX_INPUT_CHARS) { fail('INPUT_TOO_LARGE', null, 'Input is larger than 1 MB.'); return done('unknown'); }
    if (!input.trim()) { fail('EMPTY_INPUT', null, 'Nothing to validate. Paste a proposal JSON or load a sample.'); return done('unknown'); }
    try { p = JSON.parse(input); }
    catch (e) { fail('INVALID_JSON', null, 'Input is not valid JSON: ' + e.message); return done('unknown'); }
  }
  const format = detectFormat(p);
  if (format === 'unknown') { fail('UNKNOWN_FORMAT', null, 'JSON must be a claim object, a claim list, a skill pack proposal, a Kyrona Scout proposal, or an EDGAR scout bundle.'); return done(format); }

  if (format === 'edgar_bundle_set') {
    const names = Object.keys(p.bundles);
    if (!names.length) { fail('EMPTY_BUNDLES', null, 'EDGAR bundle set has no ticker bundles.'); return done(format); }
    if (Array.isArray(p.missing_tickers) && p.missing_tickers.length) fail('MISSING_TICKERS', null, 'EDGAR scout could not find: ' + p.missing_tickers.join(', '));
    const per = {};
    for (const t of names) {
      const r = validateProposal(p.bundles[t], Object.assign({}, o, { now: checkedAt }));
      per[t] = { verdict: r.verdict, evidence_coverage: r.evidence_coverage };
      counts.claims += r.counts.claims; counts.material_claims += r.counts.material_claims;
      counts.supported_material_claims += r.counts.supported_material_claims; counts.evidence_objects += r.counts.evidence_objects;
      counts.derived_values += r.counts.derived_values;
      for (const f of r.failures) failures.push(Object.assign({}, f, { message: t + ': ' + f.message }));
      for (const w of r.warnings) warnings.push(Object.assign({}, w, { message: t + ': ' + w.message }));
    }
    return done(format, { bundles: per });
  }

  // Collect claims, evidence and derived values per format.
  let claims = [];
  let evidence = null;
  let derived = Array.isArray(p.derived_values) ? p.derived_values : [];
  let strictSchema = false;
  const extra = {};

  if (format === 'claim_list') claims = p;
  else if (format === 'claim_object') claims = [p];
  else {
    claims = Array.isArray(p.claim_ledger) ? p.claim_ledger : (Array.isArray(p.claims) ? p.claims : []);
    if (Array.isArray(p.evidence_objects)) evidence = p.evidence_objects;
  }

  if (format === 'kyrona_scout_proposal') {
    strictSchema = true;
    extra.proposal_id = typeof p.proposal_id === 'string' ? p.proposal_id : null;
    for (const k of PROPOSAL_REQUIRED) if (p[k] === undefined) fail('SCHEMA_MISSING_FIELD', null, 'Proposal is missing required field ' + k + '.');
    for (const k of Object.keys(p)) if (!PROPOSAL_ALLOWED.includes(k)) fail('SCHEMA_UNKNOWN_FIELD', null, 'Proposal has field ' + k + ' which the proposal schema does not allow.');
    if (p.proposal_id !== undefined && !(typeof p.proposal_id === 'string' && /^PRP-[0-9]{8}-[0-9]{3,}$/.test(p.proposal_id))) fail('SCHEMA_BAD_VALUE', null, 'proposal_id must look like PRP-YYYYMMDD-NNN.');
    if (p.ticker !== undefined && !(typeof p.ticker === 'string' && /^[A-Z]{1,6}$/.test(p.ticker))) fail('SCHEMA_BAD_VALUE', null, 'ticker must be 1 to 6 uppercase letters.');
    if (p.side !== undefined && !['BUY', 'SELL'].includes(p.side)) fail('SCHEMA_BAD_VALUE', null, 'side must be BUY or SELL.');
    if (p.qty !== undefined && !(typeof p.qty === 'number' && p.qty > 0)) fail('SCHEMA_BAD_VALUE', null, 'qty must be a number above 0.');
    if (p.limit_price !== undefined && !(typeof p.limit_price === 'number' && p.limit_price > 0)) fail('SCHEMA_BAD_VALUE', null, 'limit_price must be a number above 0.');
    if (p.order_type !== undefined && p.order_type !== 'LIMIT') fail('MARKET_ORDER_BLOCKED', null, 'order_type must be LIMIT.');
    if (p.one_line_claim !== undefined && !(nonEmpty(p.one_line_claim) && p.one_line_claim.length >= 5 && p.one_line_claim.length <= 240)) fail('SCHEMA_BAD_VALUE', null, 'one_line_claim must be 5 to 240 characters.');
    if (p.as_of !== undefined && !parseIso(p.as_of)) fail('BAD_TIMESTAMP', null, 'as_of is not a valid ISO 8601 timestamp.');
    if (p.claim_ledger !== undefined && (!Array.isArray(p.claim_ledger) || !p.claim_ledger.length)) fail('SCHEMA_BAD_VALUE', null, 'claim_ledger must be a non-empty array.');
    if (p.evidence_objects !== undefined && (!Array.isArray(p.evidence_objects) || !p.evidence_objects.length)) fail('SCHEMA_BAD_VALUE', null, 'evidence_objects must be a non-empty array.');
    if (p.derived_values !== undefined && !Array.isArray(p.derived_values)) { fail('SCHEMA_BAD_VALUE', null, 'derived_values must be an array.'); derived = []; }
    if (p.proposal_gate !== undefined && !isObj(p.proposal_gate)) fail('SCHEMA_BAD_VALUE', null, 'proposal_gate must be an object.');
    else if (isObj(p.proposal_gate)) for (const k of ['status', 'evidence_coverage', 'material_claim_ids', 'blocking_claim_ids']) if (p.proposal_gate[k] === undefined) fail('SCHEMA_MISSING_FIELD', null, 'proposal_gate is missing ' + k + '.');
  }

  if (!claims.length) { fail('NO_CLAIMS', null, 'No claims found in the input.'); return done(format, extra); }
  counts.claims = claims.length;

  // Evidence index.
  const evById = new Map();
  if (evidence) {
    counts.evidence_objects = evidence.length;
    evidence.forEach((e, i) => {
      if (!isObj(e)) { fail('BAD_EVIDENCE', null, 'evidence_objects[' + i + '] is not an object.'); return; }
      if (!nonEmpty(e.evidence_id)) { fail('BAD_EVIDENCE', null, 'evidence_objects[' + i + '] has no evidence_id.'); return; }
      if (evById.has(e.evidence_id)) fail('DUPLICATE_EVIDENCE_ID', null, 'Duplicate evidence_id ' + e.evidence_id + '.');
      evById.set(e.evidence_id, e);
      if (strictSchema || format === 'edgar_bundle') for (const k of EVIDENCE_REQUIRED) if (e[k] === undefined) fail('SCHEMA_MISSING_FIELD', null, e.evidence_id + ' is missing ' + k + '.');
    });
  }

  const claimById = new Map();
  claims.forEach((c, i) => {
    if (!isObj(c)) { fail('BAD_CLAIM', null, 'Claim #' + (i + 1) + ' is not an object.'); return; }
    if (!nonEmpty(c.claim_id)) { fail('MISSING_CLAIM_ID', null, 'Claim #' + (i + 1) + ' has no claim_id.'); return; }
    if (claimById.has(c.claim_id)) fail('DUPLICATE_CLAIM_ID', c.claim_id, 'Duplicate claim_id ' + c.claim_id + '.');
    claimById.set(c.claim_id, c);
  });

  // Derived values (Kyrona Scout proposal schema).
  const derivedById = new Map();
  counts.derived_values = derived.length;
  derived.forEach((d, i) => {
    if (!isObj(d)) { fail('BAD_DERIVED', null, 'derived_values[' + i + '] is not an object.'); return; }
    const id = nonEmpty(d.derived_id) ? d.derived_id : 'derived_values[' + i + ']';
    for (const k of DERIVED_REQUIRED) if (d[k] === undefined || d[k] === null || d[k] === '') fail('DERIVED_MISSING_FIELD', null, id + ' is missing ' + k + '.');
    if (d.derived_id !== undefined && !/^DRV-[0-9]{3,}$/.test(String(d.derived_id))) fail('SCHEMA_BAD_VALUE', null, id + ' must look like DRV-NNN.');
    if (d.computed_at !== undefined && !parseIso(d.computed_at)) fail('BAD_TIMESTAMP', null, id + ' computed_at is not valid ISO 8601.');
    if (d.value !== undefined && typeof d.value !== 'number') fail('SCHEMA_BAD_VALUE', null, id + ' value must be a number.');
    if (!Array.isArray(d.inputs) || !d.inputs.length) fail('DERIVED_MISSING_INPUTS', null, id + ' needs at least one input claim id.');
    else for (const ref of d.inputs) {
      const src = claimById.get(ref);
      if (!src) fail('DERIVED_UNKNOWN_INPUT', null, id + ' input ' + ref + ' is not in the claim ledger.');
      else if (src.status !== 'SUPPORTED') fail('DERIVED_UNSUPPORTED_INPUT', ref, id + ' input ' + ref + ' is ' + src.status + ', not SUPPORTED.');
    }
    derivedById.set(id, d);
  });

  const linkedEvidence = new Set();
  const materialIds = [];
  const blocking = new Set();
  const before = failures.length;
  const strict = strictSchema;
  const allowedGrades = o.minGrade === 'A2' || (strict && o.minGrade !== 'B2') ? STRICT_GRADES : PROPOSAL_GRADES;
  const maxAge = Number.isFinite(o.maxFilingAgeDays) ? o.maxFilingAgeDays : DEFAULT_MAX_FILING_AGE_DAYS;

  function checkTime(owner, id, ev) {
    const parsed = {};
    for (const k of ['published_at', 'observed_at', 'effective_at', 'period_start', 'period_end', 'computed_at']) {
      const v = owner[k];
      if (v === undefined || v === null || v === '') continue;
      const t = parseIso(v);
      if (!t) fail('BAD_TIMESTAMP', id, id + ' ' + k + ' is not a valid ISO 8601 timestamp: ' + JSON.stringify(v));
      else parsed[k] = t;
    }
    const any = ['published_at', 'observed_at', 'effective_at', 'computed_at'].some(k => parsed[k]);
    if (!parsed.observed_at && ev && ev.evidence_type === 'derived_number' && parsed.computed_at) parsed.observed_at = parsed.computed_at;
    if (!parsed.observed_at) {
      if (owner.observed_at === undefined || owner.observed_at === null || owner.observed_at === '') fail(any ? 'MISSING_OBSERVED_AT' : 'UNDATED', id, id + ' has no observed_at, so it cannot be treated as current.');
    }
    if (!parsed.effective_at && (owner.effective_at === undefined || owner.effective_at === null || owner.effective_at === '') && !parsed.period_end) {
      if (ev && ev.evidence_type === 'tool_output') warn('MISSING_EFFECTIVE_AT', id, id + ' has no effective_at.');
      else fail('MISSING_EFFECTIVE_AT', id, id + ' has no effective_at, so the period the fact applies to is unknown.');
    }
    for (const k of ['published_at', 'observed_at', 'effective_at', 'computed_at']) {
      if (parsed[k] && parsed[k].zoneless) warn('TIMEZONE_MISSING', id, id + ' ' + k + ' has a time but no time zone, so it was read as UTC: ' + owner[k]);
    }
    if (parsed.period_start && parsed.period_end && parsed.period_end.ms < parsed.period_start.ms) fail('INVERTED_TIMESTAMPS', id, id + ' period_end is before period_start.');
    if (parsed.published_at && parsed.observed_at && parsed.observed_at.ms + DAY_MS <= parsed.published_at.ms) fail('INVERTED_TIMESTAMPS', id, id + ' observed_at is before published_at.');
    if (parsed.effective_at && parsed.observed_at && parsed.effective_at.ms > parsed.observed_at.ms + DAY_MS) fail('EFFECTIVE_AFTER_OBSERVED', id, id + ' effective_at is after observed_at, so the fact is dated in the future relative to when it was observed.');
    for (const k of ['observed_at', 'computed_at']) if (parsed[k] && parsed[k].ms > now.getTime() + DAY_MS) fail('FUTURE_TIMESTAMP', id, id + ' ' + k + ' is in the future.');
    if (owner.freshness_status !== undefined) {
      if (!FRESHNESS.includes(owner.freshness_status)) fail('BAD_FRESHNESS', id, id + ' freshness_status must be CURRENT, STALE or UNKNOWN.');
      else if (owner.freshness_status === 'STALE') fail('STALE_EVIDENCE', id, id + ' is marked STALE.');
      else if (owner.freshness_status === 'UNKNOWN') fail('UNKNOWN_FRESHNESS', id, id + ' freshness is UNKNOWN.');
    }
    const filed = parsed.published_at;
    if (filed && ev && ev.evidence_type !== 'derived_number') {
      const ref = parsed.observed_at ? parsed.observed_at.ms : now.getTime();
      const age = Math.floor((ref - filed.ms) / DAY_MS);
      if (age > maxAge && owner.freshness_status !== 'STALE') fail('STALE_EVIDENCE', id, id + ' source was published ' + age + ' days before it was observed (limit ' + maxAge + ').');
    }
    return parsed;
  }

  function checkSource(owner, id, type) {
    const s = owner.source;
    if (!isObj(s)) { fail('MISSING_SOURCE', id, id + ' has no source object.'); return; }
    for (const k of ['title', 'locator', 'source_id']) if (!nonEmpty(s[k])) fail('MISSING_SOURCE_FIELD', id, id + ' source is missing ' + k + '.');
    if (type === 'filing_passage' && nonEmpty(s.locator) && /^(home ?page|home)$/i.test(s.locator.trim())) fail('WEAK_LOCATOR', id, id + ' cites a homepage instead of the exact passage.');
  }

  function checkGrade(grade, id) {
    if (grade === undefined || grade === null || grade === '') { fail('MISSING_GRADE', id, id + ' has no evidence_grade.'); return false; }
    if (!GRADES.includes(grade)) { fail('BAD_GRADE', id, id + ' evidence_grade ' + JSON.stringify(grade) + ' is not one of ' + GRADES.join(', ') + '.'); return false; }
    if (!allowedGrades.includes(grade)) { fail('GRADE_BELOW_POLICY', id, id + ' evidence_grade ' + grade + ' is below the minimum (' + allowedGrades.join('/') + ').'); return false; }
    return true;
  }

  claims.forEach((c, i) => {
    if (!isObj(c)) return;
    const id = nonEmpty(c.claim_id) ? c.claim_id : 'claim #' + (i + 1);
    const startFailures = failures.length;
    const material = c.material === undefined ? true : c.material === true;
    if (c.material !== undefined && typeof c.material !== 'boolean') fail('SCHEMA_BAD_VALUE', id, id + ' material must be true or false.');
    if (strict || format === 'edgar_bundle') {
      for (const k of LEDGER_REQUIRED) if (c[k] === undefined) fail('SCHEMA_MISSING_FIELD', id, id + ' is missing ' + k + '.');
      if (nonEmpty(c.claim_id) && !/^CLM-[0-9]{3,}$/.test(c.claim_id)) fail('SCHEMA_BAD_VALUE', id, id + ' claim_id must look like CLM-NNN.');
    }
    if (!nonEmpty(c.claim) && !nonEmpty(c.claim_text)) fail('MISSING_CLAIM_TEXT', id, id + ' has no claim text.');
    const status = c.status;
    if (status === undefined) fail('MISSING_STATUS', id, id + ' has no status.');
    else if (!STATUSES.includes(status)) fail('BAD_STATUS', id, id + ' status ' + JSON.stringify(status) + ' is not recognized.');
    else if (status !== 'SUPPORTED') fail('STATUS_' + status, id, id + ' is ' + status + '. Only SUPPORTED claims may back a proposal.');

    // Gather evidence for this claim.
    let evs = [];
    if (Array.isArray(c.evidence_ids) && evidence) {
      if (!c.evidence_ids.length && !(Array.isArray(c.depends_on) && c.depends_on.length)) fail('NO_EVIDENCE', id, id + ' links no evidence.');
      for (const eid of c.evidence_ids) {
        const e = evById.get(eid);
        if (!e) fail('UNKNOWN_EVIDENCE', id, id + ' links ' + eid + ' which is not in evidence_objects.');
        else { evs.push(e); linkedEvidence.add(eid); }
      }
    } else if (evidence && !c.evidence_type) {
      fail('NO_EVIDENCE', id, id + ' has no evidence_ids.');
    } else {
      evs = [c];
    }

    const dependsOn = Array.isArray(c.depends_on) ? c.depends_on : [];
    let isDerived = c.evidence_type === 'derived_number' || evs.some(e => e.evidence_type === 'derived_number');
    if (!isDerived && dependsOn.length && !evs.length) isDerived = true;

    if (isDerived) {
      const d = evs.find(e => e.evidence_type === 'derived_number') || c;
      const inputs = Array.isArray(d.inputs) ? d.inputs : (Array.isArray(c.inputs) ? c.inputs : dependsOn);
      if (!inputs.length) fail('DERIVED_MISSING_INPUTS', id, id + ' is a derived number with no inputs.');
      for (const ref of inputs) {
        if (derivedById.has(ref)) continue;
        const src = claimById.get(ref);
        if (!src) fail('DERIVED_UNKNOWN_INPUT', id, id + ' input ' + ref + ' is not in the claim ledger.');
        else if (src === c) fail('DERIVED_SELF_INPUT', id, id + ' lists itself as an input.');
        else if (src.status !== 'SUPPORTED') fail('DERIVED_UNSUPPORTED_INPUT', id, id + ' input ' + ref + ' is ' + src.status + ', not SUPPORTED.');
      }
      const formula = d.formula !== undefined ? d.formula : c.formula;
      const unit = d.unit !== undefined ? d.unit : c.unit;
      const computed = d.computed_at !== undefined ? d.computed_at : c.computed_at;
      if (!nonEmpty(formula)) fail('DERIVED_MISSING_FORMULA', id, id + ' is a derived number with no formula.');
      if (!nonEmpty(unit)) fail('DERIVED_MISSING_UNIT', id, id + ' is a derived number with no unit.');
      if (computed === undefined || computed === null || computed === '') fail('DERIVED_MISSING_COMPUTED_AT', id, id + ' is a derived number with no computed_at.');
      else if (!parseIso(computed)) fail('BAD_TIMESTAMP', id, id + ' computed_at is not valid ISO 8601.');
      const grade = d.evidence_grade !== undefined ? d.evidence_grade : c.evidence_grade;
      if (grade !== undefined) checkGrade(grade, id);
    }

    if (!isDerived || evs.some(e => e.evidence_type !== 'derived_number')) {
      for (const e of evs) {
        if (isDerived && e.evidence_type === 'derived_number') continue;
        const eid = nonEmpty(e.evidence_id) ? e.evidence_id : id;
        const label = eid === id ? id : id + ' (' + eid + ')';
        if (e.evidence_type === undefined) fail('MISSING_EVIDENCE_TYPE', id, label + ' has no evidence_type.');
        else if (!EVIDENCE_TYPES.includes(e.evidence_type)) fail('BAD_EVIDENCE_TYPE', id, label + ' evidence_type ' + JSON.stringify(e.evidence_type) + ' is not filing_passage, tool_output or derived_number.');
        checkSource(e, label, e.evidence_type);
        if (!nonEmpty(e.quote_or_output)) fail('MISSING_QUOTE', id, label + ' has no quote_or_output.');
        const grade = e.evidence_grade !== undefined ? e.evidence_grade : c.evidence_grade;
        if (material) checkGrade(grade, label);
        else if (grade !== undefined && !GRADES.includes(grade)) fail('BAD_GRADE', id, label + ' evidence_grade is not recognized.');
        checkTime(e, label, e);
      }
    } else {
      const d = evs.find(e => e.evidence_type === 'derived_number') || c;
      if (d.effective_at !== undefined || d.observed_at !== undefined) checkTime(d, id, d);
    }
    if (!evs.length && !isDerived && !(Array.isArray(c.evidence_ids) && evidence)) fail('NO_EVIDENCE', id, id + ' has no evidence.');
    for (const ref of dependsOn) {
      const src = claimById.get(ref);
      if (!src) fail('UNKNOWN_DEPENDENCY', id, id + ' depends on ' + ref + ' which is not in the ledger.');
      else if (src.status !== 'SUPPORTED') fail('UNSUPPORTED_DEPENDENCY', id, id + ' depends on ' + ref + ' which is ' + src.status + '.');
    }

    if (material) {
      materialIds.push(id);
      if (failures.length === startFailures && status === 'SUPPORTED') counts.supported_material_claims++;
      else blocking.add(id);
    }
  });
  // Circular derived inputs: a derived claim that depends on itself through other claims.
  const graph = new Map();
  for (const c of claims) {
    if (!isObj(c) || !nonEmpty(c.claim_id)) continue;
    const refs = [];
    if (Array.isArray(c.inputs)) refs.push(...c.inputs);
    if (Array.isArray(c.depends_on)) refs.push(...c.depends_on);
    if (evidence && Array.isArray(c.evidence_ids)) for (const eid of c.evidence_ids) {
      const e = evById.get(eid);
      if (e && e.evidence_type === 'derived_number' && Array.isArray(e.inputs)) refs.push(...e.inputs);
    }
    graph.set(c.claim_id, refs.filter(r => typeof r === 'string' && claimById.has(r) && r !== c.claim_id));
  }
  const state = new Map();
  const stack = [];
  const cycles = new Set();
  const visit = id => {
    state.set(id, 1); stack.push(id);
    for (const next of graph.get(id) || []) {
      if (state.get(next) === 1) { for (const x of stack.slice(stack.indexOf(next))) cycles.add(x); }
      else if (!state.get(next)) visit(next);
    }
    stack.pop(); state.set(id, 2);
  };
  for (const id of graph.keys()) if (!state.get(id)) visit(id);
  for (const id of cycles) fail('DERIVED_CYCLE', id, id + ' is part of a circular derived input chain, so it is not grounded in source evidence.');
  if (cycles.size) for (const id of cycles) {
    const i = materialIds.indexOf(id);
    if (i >= 0 && !blocking.has(id)) { counts.supported_material_claims--; blocking.add(id); }
  }
  counts.material_claims = materialIds.length;
  if (!materialIds.length) fail('NO_MATERIAL_CLAIMS', null, 'No material claims found, so there is nothing to support a proposal.');

  // Self reported gates must agree with the deterministic result.
  const computedCoverage = materialIds.length ? round4(counts.supported_material_claims / materialIds.length) : 0;
  const cleanSoFar = failures.length === before;
  if (isObj(p.citation_gate)) {
    const g = p.citation_gate;
    if (g.gate === 'FAIL') fail('SELF_REPORTED_FAIL', null, 'The EDGAR citation_gate reports FAIL.');
    if (g.evidence_coverage !== undefined && !(typeof g.evidence_coverage === 'number' && Number.isFinite(g.evidence_coverage))) fail('SCHEMA_BAD_VALUE', null, 'citation_gate.evidence_coverage must be a number.');
    else if (typeof g.evidence_coverage === 'number' && Math.abs(g.evidence_coverage - computedCoverage) > 0.0001 && g.gate === 'PASS') fail('COVERAGE_MISMATCH', null, 'citation_gate claims coverage ' + g.evidence_coverage + ' but the Watcher computed ' + computedCoverage + '.');
  }
  if (isObj(p.proposal_gate)) {
    const g = p.proposal_gate;
    if (g.status === 'FAIL') fail('SELF_REPORTED_FAIL', null, 'The proposal_gate field reports FAIL.');
    else if (g.status !== undefined && g.status !== 'PASS') fail('SCHEMA_BAD_VALUE', null, 'proposal_gate.status must be PASS or FAIL.');
    if (g.evidence_coverage !== undefined && !(typeof g.evidence_coverage === 'number' && Number.isFinite(g.evidence_coverage) && g.evidence_coverage >= 0 && g.evidence_coverage <= 1)) fail('SCHEMA_BAD_VALUE', null, 'proposal_gate.evidence_coverage must be a number from 0 to 1.');
    else if (g.status === 'PASS' && typeof g.evidence_coverage === 'number' && g.evidence_coverage < 1) fail('COVERAGE_MISMATCH', null, 'proposal_gate says PASS but reports coverage ' + g.evidence_coverage + '.');
    if (Array.isArray(g.blocking_claim_ids) && g.blocking_claim_ids.length && g.status === 'PASS') fail('COVERAGE_MISMATCH', null, 'proposal_gate says PASS but lists blocking claims.');
    if (Array.isArray(g.material_claim_ids)) {
      const listed = new Set(g.material_claim_ids);
      const missing = materialIds.filter(x => !listed.has(x));
      if (missing.length) warn('MATERIAL_LIST_MISMATCH', null, 'proposal_gate.material_claim_ids omits ' + missing.join(', ') + '.');
    }
  }
  if (strict && nonEmpty(p.one_line_claim)) {
    const text = claims.map(c => isObj(c) && typeof c.claim_text === 'string' ? c.claim_text.toLowerCase() : '').join(' ');
    const nums = p.one_line_claim.match(/\d[\d,.]*/g) || [];
    const loose = nums.filter(n => !text.replace(/,/g, '').includes(n.replace(/,/g, '').replace(/\.$/, '')));
    if (loose.length) warn('ASSERTION_NOT_IN_LEDGER', null, 'one_line_claim mentions numbers not found in the claim ledger: ' + loose.join(', ') + '.');
  }
  void cleanSoFar;
  return done(format, Object.assign(extra, { material_claim_ids: materialIds, blocking_claim_ids: [...blocking], grade_policy: allowedGrades.join('/') }));
}

function samplePassProposal() {
  return {
    proposal: 'Example research note: revenue growth with primary filing evidence.',
    claim_ledger: [
      { claim_id: 'CLM-001', claim: 'Revenue for the quarter was $125M.', material: true, status: 'SUPPORTED', evidence_type: 'filing_passage',
        source: { title: 'Q3 10-Q', locator: 'p. 27, Revenue section', source_id: 'sec:10q:2026q3' },
        quote_or_output: 'Revenue for the quarter was $125.0 million.', evidence_grade: 'A1',
        published_at: '2026-11-07', observed_at: '2026-12-20T17:43:00-08:00', effective_at: '2026-09-30', confidence: 'high' },
      { claim_id: 'CLM-002', claim: 'Revenue for the prior year quarter was $106M.', material: true, status: 'SUPPORTED', evidence_type: 'filing_passage',
        source: { title: 'Q3 10-Q', locator: 'p. 27, Revenue section, prior year column', source_id: 'sec:10q:2026q3' },
        quote_or_output: 'Revenue for the prior year quarter was $106.0 million.', evidence_grade: 'A2',
        published_at: '2026-11-07', observed_at: '2026-12-20T17:43:00-08:00', effective_at: '2025-09-30', confidence: 'high' },
      { claim_id: 'CLM-003', claim: 'Revenue increased about 17.9% year over year.', material: true, status: 'SUPPORTED', evidence_type: 'derived_number',
        inputs: ['CLM-001', 'CLM-002'], formula: '(CLM-001 - CLM-002) / CLM-002', unit: '%',
        computed_at: '2026-12-20T17:44:00-08:00', effective_at: '2026-09-30', evidence_grade: 'A2' }
    ]
  };
}

function sampleFailProposal() {
  return {
    proposal: 'Example note with unsupported and weak evidence.',
    claim_ledger: [
      { claim_id: 'CLM-001', claim: 'Revenue for the quarter was $125M.', material: true, status: 'SUPPORTED', evidence_type: 'filing_passage',
        source: { title: 'Q3 10-Q', locator: 'p. 27, Revenue section', source_id: 'sec:10q:2026q3' },
        quote_or_output: 'Revenue for the quarter was $125.0 million.', evidence_grade: 'A1',
        published_at: '2026-11-07', observed_at: '2026-12-20T17:43:00-08:00', effective_at: '2026-09-30' },
      { claim_id: 'CLM-002', claim: 'The company is widely expected to beat next quarter.', material: true, status: 'UNSUPPORTED' },
      { claim_id: 'CLM-003', claim: 'Margins are best in class.', material: true, status: 'SUPPORTED', evidence_type: 'tool_output',
        source: { title: 'Anonymous forum post', locator: 'thread 42', source_id: 'forum:42' },
        quote_or_output: 'best margins ever', evidence_grade: 'D', observed_at: '2026-12-20T17:43:00-08:00' },
      { claim_id: 'CLM-004', claim: 'Growth was about 18%.', material: true, status: 'SUPPORTED', evidence_type: 'derived_number',
        inputs: ['CLM-002'], unit: '%' }
    ]
  };
}

function sampleScoutProposal() {
  return {
    proposal_id: 'PRP-20261220-001', ticker: 'NVDA', side: 'BUY', qty: 1, limit_price: 100, order_type: 'LIMIT',
    one_line_claim: 'NVDA reported revenue for the latest quarter from its SEC filing.',
    claim_ledger: [
      { claim_id: 'CLM-001', subject: 'NVDA', predicate: 'revenue', value: 57006000000, unit: 'USD', period: 'CY2026Q3',
        claim_text: 'NVDA reported revenue of 57,006,000,000 USD for the latest quarter.', material: true, status: 'SUPPORTED',
        evidence_ids: ['EVD-001'], depends_on: [] }
    ],
    evidence_objects: [
      { evidence_id: 'EVD-001', evidence_type: 'tool_output', evidence_grade: 'A1',
        source: { title: 'NVDA SEC 10-Q XBRL (Revenues)', locator: 'us-gaap:Revenues, frame=CY2026Q3', source_id: 'sec:edgar:example:Revenues' },
        quote_or_output: 'Revenues = 57006000000 USD (form=10-Q)', published_at: '2026-12-09',
        observed_at: '2026-12-20T20:00:00Z', effective_at: '2026-10-25', period_start: '2026-07-27', period_end: '2026-10-25',
        freshness_status: 'CURRENT', fit_notes: 'Primary SEC EDGAR XBRL companyfacts record.', upgrade_path: null }
    ],
    derived_values: [],
    proposal_gate: { status: 'PASS', evidence_coverage: 1, material_claim_ids: ['CLM-001'], blocking_claim_ids: [] },
    as_of: '2026-12-20T20:00:00Z'
  };
}

function samples() {
  return {
    pass: JSON.stringify(samplePassProposal(), null, 2),
    fail: JSON.stringify(sampleFailProposal(), null, 2),
    scout: JSON.stringify(sampleScoutProposal(), null, 2)
  };
}

module.exports = { decodeBytes, validateFile, SCOUT_SKILLS, skillPackStatus, validateProposal, parseIso, detectFormat, samplePassProposal, sampleFailProposal, sampleScoutProposal, samples };
