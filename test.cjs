const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  TOOL_META,
  SPEC,
  run,
  parseExternalFormat,
  parseTabular,
  analyzeJoin,
  analyzeArtifact,
  toSarif,
  toMarkdown,
} = require('./logic.js');
const sample = require('./sample.json');

test(`${SPEC.id} sample workflow completes`, () => {
  const result = run(sample.input);
  assert.equal(typeof result.summary, 'string');
  assert.ok(result.summary.length > 10);
  assert.ok(Array.isArray(result.metrics));
  assert.ok(result.metrics.length >= 3);
  assert.ok(Array.isArray(result.findings));
  assert.ok(result.findings.length >= sample.expectedMinFindings, 'sample should exercise at least one review path');
  assert.equal(typeof result.artifact, 'string');
  assert.ok(result.artifact.length > 100);
});

test(`${SPEC.id} rejects empty evidence`, () => {
  assert.throws(() => run(null));
  assert.throws(() => run(''));
  assert.throws(() => run('   \n  '));
  assert.throws(() => run({ before: '', after: '' }));
  assert.throws(() => run('not a valid join payload'));
});

test(`${SPEC.id} metadata, TOOL_META, and sample agree`, () => {
  assert.equal(SPEC.id, sample.appId);
  assert.equal(SPEC.name, sample.name);
  assert.equal(SPEC.mode, sample.mode);
  assert.equal(SPEC.categoryLabel, 'Data wrangling');
  assert.equal(TOOL_META.id, 'T153');
  assert.equal(TOOL_META.slug, 'join-debugger');
  assert.equal(TOOL_META.version, '3.5.0');
  assert.ok(SPEC.problem.length > 10);
  assert.ok(SPEC.solution.length > 10);
  assert.ok(SPEC.workflow.length >= 3);
  assert.equal(SPEC.presets.length, 4);
});

test('T153 exposes its catalog case gate', () => {
  const result = run(sample.input);
  assert.equal(result.case.id, SPEC.case.id);
  assert.equal(SPEC.case.id, 'CASE-T153');
  assert.equal(result.case.gate, result.metrics.find((metric) => metric.label === 'Case gate').value);
  assert.ok(['Blocked', 'Review required', 'Review', 'Ready'].includes(result.case.gate));
  assert.ok(result.case.failure.length > 10);
  assert.ok(result.case.objective.length > 10);
  assert.ok(Array.isArray(result.case.acceptance) && result.case.acceptance.length === 3);
});

test('T153 M:N fan-out math, exact INNER/LEFT/RIGHT/FULL counts, hygiene recovery, and all 7 rules (JOIN-DBG-001..007)', () => {
  const result = run(sample.input);
  assert.equal(result.case.gate, 'Blocked');
  assert.equal(result.join.cardinality, 'M:N');
  assert.equal(result.join.leftKey, 'customer_id');
  assert.equal(result.join.rightKey, 'customer_id');

  // Exact row math: CUST-101 (3x4=12) + CUST-102 (2x3=6) + CUST-103 (1x2=2) = 20 INNER rows
  assert.equal(result.join.counts.leftRows, 14);
  assert.equal(result.join.counts.rightRows, 15);
  assert.equal(result.join.counts.matchedDistinctKeys, 3);
  assert.equal(result.join.counts.innerRows, 20);
  assert.equal(result.join.counts.leftJoinRows, 28);
  assert.equal(result.join.counts.rightJoinRows, 26);
  assert.equal(result.join.counts.fullOuterRows, 34);
  assert.equal(result.join.fanout.leftJoinMultiplier, 2);

  // Exploding key verification
  const cust101 = result.join.fanout.explodingKeys.find((k) => k.key === 'CUST-101');
  assert.ok(cust101);
  assert.equal(cust101.leftCount, 3);
  assert.equal(cust101.rightCount, 4);
  assert.equal(cust101.outputRows, 12);
  assert.equal(cust101.pattern, 'M:N');

  const cust102 = result.join.fanout.explodingKeys.find((k) => k.key === 'CUST-102');
  assert.ok(cust102);
  assert.equal(cust102.leftCount, 2);
  assert.equal(cust102.rightCount, 3);
  assert.equal(cust102.outputRows, 6);

  // Whitespace & case collision recovery
  assert.equal(result.join.hygiene.caseWhitespaceCollisions.length, 2);
  assert.ok(result.join.hygiene.caseWhitespaceCollisions.some((c) => c.leftKey === 'CUST-104 ' && c.rightKey === 'CUST-104' && c.reason === 'whitespace'));
  assert.ok(result.join.hygiene.caseWhitespaceCollisions.some((c) => c.leftKey === 'cust-105' && c.rightKey === 'CUST-105' && c.reason === 'case'));

  // Leading-zero mismatch detection
  assert.equal(result.join.hygiene.leadingZeroCollisions.length, 2);
  assert.ok(result.join.hygiene.leadingZeroCollisions.some((c) => c.leftKey === '00421' && c.rightKey === '421'));
  assert.ok(result.join.hygiene.leadingZeroCollisions.some((c) => c.leftKey === '00882' && c.rightKey === '882'));

  // NULL / Sentinel detection
  assert.equal(result.join.hygiene.leftNullRows, 2);
  assert.equal(result.join.hygiene.rightNullRows, 1);

  // Non-key column collisions
  assert.deepEqual(result.join.hygiene.columnCollisions, ['status', 'amount', 'created_at']);

  // All 7 rules triggered
  const rules = new Set(result.findings.map((f) => f.ruleId));
  for (const ruleId of [
    'JOIN-DBG-001',
    'JOIN-DBG-002',
    'JOIN-DBG-003',
    'JOIN-DBG-004',
    'JOIN-DBG-005',
    'JOIN-DBG-006',
    'JOIN-DBG-007',
  ]) {
    assert.ok(rules.has(ruleId), `Expected rule ${ruleId} to trigger on sample input`);
  }

  // Generated pre-join SQL includes dedupe, normalization, NULL guard, and column aliasing
  assert.ok(result.artifact.includes('QUALIFY ROW_NUMBER()'));
  assert.ok(result.artifact.includes('TRIM(LOWER('));
  assert.ok(result.artifact.includes('LTRIM('));
  assert.ok(result.artifact.includes('IS NOT NULL'));
  assert.ok(result.artifact.includes('AS left_status'));
  assert.ok(result.artifact.includes('AS right_status'));
});

test('T153 clean 1:1 primary-key join reaches Ready with 0 findings', () => {
  const clean = SPEC.presets[1];
  const result = run(clean.input);
  assert.equal(result.case.gate, 'Ready');
  assert.equal(result.findings.length, 0);
  assert.equal(result.join.cardinality, '1:1');
  assert.equal(result.join.counts.innerRows, 6);
  assert.equal(result.join.counts.leftJoinRows, 6);
  assert.equal(result.join.overlap.jaccardOverlapPct, 100);
  assert.ok(result.artifact.includes('INNER JOIN'));
});

test('T153 high-orphan 1:N lookup with NULL keys classifies 1:N without false M:N alert', () => {
  const res = run(SPEC.presets[2].input);
  assert.equal(res.case.gate, 'Blocked');
  assert.equal(res.join.cardinality, '1:N');
  const rules = new Set(res.findings.map((f) => f.ruleId));
  assert.ok(!rules.has('JOIN-DBG-001'), '1:N lookup should not fire M:N explosion rule');
  assert.ok(rules.has('JOIN-DBG-002'), 'Expected lookup duplicate rule JOIN-DBG-002');
  assert.ok(rules.has('JOIN-DBG-003'), 'Expected high orphan rule JOIN-DBG-003');
  assert.ok(rules.has('JOIN-DBG-004'), 'Expected NULL/sentinel rule JOIN-DBG-004');
});

test('T153 parses RFC-4180 CSV, TSV, and JSONL + auto-infers join keys', () => {
  // Preset 4: JSONL vs CSV with auto-inferred account_id key
  const jsonlPreset = SPEC.presets[3].input;
  const res = run({ leftCsv: jsonlPreset.before, rightCsv: jsonlPreset.after });
  assert.equal(res.join.leftFormat, 'jsonl');
  assert.equal(res.join.rightFormat, 'csv');
  assert.equal(res.join.leftKey, 'account_id');
  assert.equal(res.join.rightKey, 'account_id');
  const rules = new Set(res.findings.map((f) => f.ruleId));
  assert.ok(rules.has('JOIN-DBG-005'));
  assert.ok(rules.has('JOIN-DBG-006'));
  assert.ok(rules.has('JOIN-DBG-007'));

  // TSV + RFC-4180 quoted commas/escaped quotes
  const tsvLeft = [
    'sku\tnote\tqty',
    'SKU-01\t"Widget ""Pro"", blue"\t5',
    'SKU-02\t"Adapter\nMulti-line"\t2',
  ].join('\n');
  const tsvRight = [
    'sku\tprice',
    'SKU-01\t19.99',
    'SKU-02\t9.50',
  ].join('\n');
  const parsedLeft = parseTabular(tsvLeft, 'inventory.tsv');
  assert.equal(parsedLeft.format, 'tsv');
  assert.equal(parsedLeft.rows[0].note, 'Widget "Pro", blue');
  assert.equal(parsedLeft.rows[1].note, 'Adapter\nMulti-line');

  const joinRes = analyzeJoin(parsedLeft, parseTabular(tsvRight, 'prices.tsv'), { joinType: 'INNER' });
  assert.equal(joinRes.case.gate, 'Ready');
  assert.equal(joinRes.join.counts.innerRows, 2);

  const ext = parseExternalFormat(tsvLeft, 'inventory.tsv');
  assert.equal(ext.kind, 'tsv');
  assert.equal(ext.table.rowCount, 2);
});

test('T153 two-file analyzeArtifact([left.csv, right.csv]), toSarif() 2.1.0, and toMarkdown() work end-to-end', async () => {
  const analysis = await analyzeArtifact([
    { name: 'exports/orders.csv', bytes: new TextEncoder().encode(sample.input.before) },
    { name: 'exports/payments.csv', bytes: new TextEncoder().encode(sample.input.after) },
  ]);

  assert.equal(analysis.summary.status, 'fail');
  assert.equal(analysis.visualModel.filesScanned, 2);
  assert.equal(analysis.visualModel.cardinality, 'M:N');
  assert.equal(analysis.visualModel.counts.innerRows, 20);
  assert.equal(analysis.visualModel.counts.leftJoinRows, 28);
  assert.equal(analysis.diagnostics.length, 7);

  const uris = new Set(analysis.diagnostics.map((d) => d.uri));
  assert.ok(uris.has('exports/orders.csv'));
  assert.ok(uris.has('exports/payments.csv'));

  const sarif = toSarif(analysis);
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.$schema, 'https://json.schemastore.org/sarif-2.1.0.json');
  assert.equal(sarif.runs[0].tool.driver.name, '@navigatorslab/t153-join-debugger');
  assert.equal(sarif.runs[0].tool.driver.version, '3.5.0');
  assert.equal(sarif.runs[0].tool.driver.rules.length, 7);
  assert.equal(sarif.runs[0].results.length, 7);

  const md = toMarkdown(analysis);
  assert.ok(md.includes('### T153 · Join & Cardinality Debugger (FAIL)'));
  assert.ok(md.includes('JOIN-DBG-001'));
  assert.ok(md.includes('M:N'));

  // Single combined JSON fixture (e.g. sample.json via CLI --sample)
  const sampleRaw = fs.readFileSync(path.join(__dirname, 'sample.json'), 'utf8');
  const singleAnalysis = await analyzeArtifact([
    { name: 'T153-join-debugger/sample.json', bytes: new TextEncoder().encode(sampleRaw) },
  ]);
  assert.equal(singleAnalysis.summary.status, 'fail');
  assert.equal(singleAnalysis.diagnostics.length, 7);
});

test('T153 strict CSP, zero inline scripts/styles, zero innerHTML, zero .style., and zero literal secret prefixes', () => {
  const htmlPath = fs.existsSync(path.join(__dirname, 'demo.html'))
    ? path.join(__dirname, 'demo.html')
    : path.join(__dirname, 'index.html');
  const appPath = fs.existsSync(path.join(__dirname, 'assets', 'app.js'))
    ? path.join(__dirname, 'assets', 'app.js')
    : path.join(__dirname, 'app.js');

  const html = fs.readFileSync(htmlPath, 'utf8');
  const appJs = fs.readFileSync(appPath, 'utf8');
  const logicJs = fs.readFileSync(path.join(__dirname, 'logic.js'), 'utf8');
  const sampleRaw = fs.readFileSync(path.join(__dirname, 'sample.json'), 'utf8');

  assert.ok(
    html.includes("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'"),
    'HTML must enforce exact strict CSP header',
  );
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), 'HTML must not contain inline <script> blocks');
  assert.ok(!/\bstyle\s*=\s*["']/i.test(html), 'HTML must not contain inline style="..." attributes');
  assert.ok(!/\binnerHTML\b/.test(appJs), 'app.js must never use innerHTML');
  assert.ok(!/\.style\./.test(appJs), 'app.js must not mutate inline styles under strict CSP');
  assert.ok(!/\bsk_live_|\bxoxb-/.test(sampleRaw + logicJs), 'Fixtures must never embed literal live secret prefixes');
});
