/*
 * T153 Join & Cardinality Debugger (absorbs T516 Fanout Finder, T525 Key Overlap,
 * T530 Duplicate Key Radar, T531 Join Cardinality Preview) — @bespoke-standalone-v3
 * Zero dependencies, zero external imports, zero network calls.
 * UMD: CommonJS in Node 20+, window.Tool in strict-CSP browsers.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Tool = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TOOL_META = {
    id: 'T153',
    slug: 'join-debugger',
    title: 'Join & Cardinality Debugger',
    version: '3.5.0',
    acceptedExtensions: ['.csv', '.tsv', '.jsonl', '.json'],
  };

  const MAX_INPUT_CHARS = 5 * 1024 * 1024;
  const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3 };
  const NULL_SENTINELS = new Set(['', 'null', 'n/a', 'na', 'nan', 'none', 'nil', 'undefined']);
  const PREFERRED_KEY_PATTERNS = [
    /^customer_id$/i,
    /^account_id$/i,
    /^user_id$/i,
    /^order_id$/i,
    /^org_id$/i,
    /^tenant_id$/i,
    /^product_id$/i,
    /^sku$/i,
    /^entity_id$/i,
    /^member_id$/i,
    /_id$/i,
    /_key$/i,
    /_code$/i,
    /^id$/i,
    /^email$/i,
  ];

  // --- Preset Fixtures (100% synthetic, zero secret prefixes) ---

  const PRESET_MN_LEFT_CSV = [
    'order_id,customer_id,plan_label,status,amount,created_at',
    'ORD-1001,CUST-101,"Enterprise, Annual",paid,420.00,2026-10-01',
    'ORD-1002,CUST-101,"Enterprise, Add-on",paid,180.00,2026-10-02',
    'ORD-1003,CUST-101,"Enterprise, Overage",pending,95.00,2026-10-03',
    'ORD-1004,CUST-102,"Growth, Annual",paid,640.00,2026-10-03',
    'ORD-1005,CUST-102,"Growth, Seats",paid,310.00,2026-10-04',
    'ORD-1006,CUST-103,"Starter, Monthly",paid,150.00,2026-10-04',
    'ORD-1007,"CUST-104 ","Growth, Monthly",paid,275.00,2026-10-05',
    'ORD-1008,cust-105,"Scale, Annual",paid,510.00,2026-10-05',
    'ORD-1009,00421,"Enterprise, Legacy",paid,890.00,2026-10-06',
    'ORD-1010,00882,"Starter, Legacy",paid,125.00,2026-10-06',
    'ORD-1011,,"Starter, Trial",pending,60.00,2026-10-07',
    'ORD-1012,NULL,"Growth, Retry",failed,215.00,2026-10-07',
    'ORD-1013,CUST-901,"Growth, New",paid,330.00,2026-10-08',
    'ORD-1014,CUST-902,"Enterprise, New",paid,445.00,2026-10-08',
  ].join('\n');

  const PRESET_MN_RIGHT_CSV = [
    'payment_id,customer_id,gateway,status,amount,created_at',
    'PAY-501,CUST-101,ach,settled,420.00,2026-10-01',
    'PAY-502,CUST-101,card,settled,180.00,2026-10-02',
    'PAY-503,CUST-101,card,partial,45.00,2026-10-03',
    'PAY-504,CUST-101,card,refunded,50.00,2026-10-03',
    'PAY-505,CUST-102,wire,settled,640.00,2026-10-03',
    'PAY-506,CUST-102,card,settled,310.00,2026-10-04',
    'PAY-507,CUST-102,card,fee_adj,12.00,2026-10-04',
    'PAY-508,CUST-103,card,settled,150.00,2026-10-04',
    'PAY-509,CUST-103,card,rebill,150.00,2026-10-05',
    'PAY-510,CUST-104,ach,settled,275.00,2026-10-05',
    'PAY-511,CUST-105,wire,settled,510.00,2026-10-05',
    'PAY-512,421,wire,settled,890.00,2026-10-06',
    'PAY-513,882,card,settled,125.00,2026-10-06',
    'PAY-514,N/A,manual,pending,88.00,2026-10-07',
    'PAY-515,CUST-999,ach,settled,770.00,2026-10-08',
  ].join('\n');

  const PRESET_CLEAN_LEFT_CSV = [
    'account_id,invoice_id,billed_usd,invoice_date',
    'ACC-001,INV-7001,1200.00,2026-10-01',
    'ACC-002,INV-7002,480.00,2026-10-02',
    'ACC-003,INV-7003,950.00,2026-10-03',
    'ACC-004,INV-7004,2100.00,2026-10-04',
    'ACC-005,INV-7005,360.00,2026-10-05',
    'ACC-006,INV-7006,790.00,2026-10-06',
  ].join('\n');

  const PRESET_CLEAN_RIGHT_CSV = [
    'account_id,company_name,tier,region',
    'ACC-001,Northstar Robotics,enterprise,us-west',
    'ACC-002,Meridian Freight,growth,us-east',
    'ACC-003,Cobalt Genomics,enterprise,eu-central',
    'ACC-004,Helios Grid,enterprise,us-east',
    'ACC-005,Quarry Bio,starter,ap-south',
    'ACC-006,Trellis Logistics,growth,eu-west',
  ].join('\n');

  const PRESET_ORPHAN_LEFT_CSV = [
    'customer_id,order_id,order_total,order_date',
    'C-201,ORD-301,240.00,2026-11-01',
    'C-202,ORD-302,380.00,2026-11-02',
    'C-203,ORD-303,120.00,2026-11-02',
    'C-204,ORD-304,540.00,2026-11-03',
    'C-205,ORD-305,190.00,2026-11-03',
    'C-206,ORD-306,810.00,2026-11-04',
    'C-207,ORD-307,95.00,2026-11-04',
    ',ORD-308,150.00,2026-11-05',
    'None,ORD-309,220.00,2026-11-05',
  ].join('\n');

  const PRESET_ORPHAN_RIGHT_CSV = [
    'customer_id,sub_id,plan_tier,renewal_date',
    'C-201,SUB-901,pro,2027-01-01',
    'C-201,SUB-902,pro_addon,2027-01-01',
    'C-202,SUB-903,team,2027-02-01',
    'C-202,SUB-904,team_legacy,2026-12-01',
    'C-203,SUB-905,starter,2027-03-01',
    'C-888,SUB-906,enterprise,2027-04-01',
    'NaN,SUB-907,trial,2026-11-15',
  ].join('\n');

  const PRESET_JSONL_LEFT = [
    '{"event_id":"EVT-001","account_id":"ACCT-10","region":"us-east","event_type":"checkout"}',
    '{"event_id":"EVT-002","account_id":"ACCT-11 ","region":"us-west","event_type":"checkout"}',
    '{"event_id":"EVT-003","account_id":"acct-12","region":"eu-west","event_type":"upgrade"}',
    '{"event_id":"EVT-004","account_id":"00142","region":"us-east","event_type":"checkout"}',
    '{"event_id":"EVT-005","account_id":"00289","region":"ap-east","event_type":"renewal"}',
    '{"event_id":"EVT-006","account_id":"ACCT-15","region":"eu-central","event_type":"checkout"}',
  ].join('\n');

  const PRESET_JSONL_RIGHT_CSV = [
    'account_id,company,region,tier',
    'ACCT-10,Arcadia Labs,us-east,enterprise',
    'ACCT-11,Vektor Systems,us-west,growth',
    'ACCT-12,Kestrel Cloud,eu-west,enterprise',
    '142,Oakhaven Retail,us-east,growth',
    '289,Sora Mobility,ap-east,starter',
    'ACCT-15,Lumen Foundry,eu-central,enterprise',
  ].join('\n');

  const SPEC = {
    id: 'T153',
    slug: 'join-debugger',
    name: 'Join Debugger',
    displayTitle: 'Join & Cardinality Debugger',
    absorbedIds: ['T516', 'T525', 'T530', 'T531'],
    category: 'data-tools',
    categoryLabel: 'Data wrangling',
    accent: '#818cf8',
    tier: 'mini',
    score: 90,
    v2Score: 93,
    stars: '4.5',
    weeks: 2,
    risk: 1,
    port: 5252,
    problem: 'Joins silently drop rows or multiply revenue metrics through hidden M:N fan-out, duplicate lookup keys, NULL sentinels, whitespace/case drift, and leading-zero coercion.',
    solution: 'Explains exact INNER, LEFT, RIGHT, and FULL join cardinality, M:N key explosion multipliers, orphan drop rates, recoverable key-hygiene collisions, and emits deduplicated pre-join SQL.',
    gap: 'SQL returns counts, not reasons',
    mode: 'compare',
    modeLabel: 'Join & cardinality analysis',
    workflow: [
      'Drop or paste Left and Right CSV, TSV, or JSONL tables.',
      'Select or auto-infer join keys and target SQL join type (INNER, LEFT, RIGHT, FULL).',
      'Inspect cardinality classification (1:1, 1:N, N:1, M:N), fan-out multipliers, and recoverable key-hygiene traps.',
      'Copy the generated pre-join deduplication SQL or export OASIS SARIF 2.1.0 / PR Markdown receipts.',
    ],
    compareLabels: ['Left table (CSV / TSV / JSONL)', 'Right table (CSV / TSV / JSONL)'],
    version: TOOL_META.version,
    sample: {
      before: PRESET_MN_LEFT_CSV,
      after: PRESET_MN_RIGHT_CSV,
      leftKey: 'customer_id',
      rightKey: 'customer_id',
      joinType: 'LEFT',
      leftName: 'orders.csv',
      rightName: 'payments.csv',
    },
    presets: [
      {
        id: 'mn-explosion',
        label: 'M:N Revenue Double-Count + Hygiene Traps',
        leftName: 'orders.csv',
        rightName: 'payments.csv',
        input: {
          before: PRESET_MN_LEFT_CSV,
          after: PRESET_MN_RIGHT_CSV,
          leftKey: 'customer_id',
          rightKey: 'customer_id',
          joinType: 'LEFT',
          leftName: 'orders.csv',
          rightName: 'payments.csv',
        },
      },
      {
        id: 'clean-1to1',
        label: 'Clean 1:1 Primary-Key Join (Ready)',
        leftName: 'invoices.csv',
        rightName: 'accounts.csv',
        input: {
          before: PRESET_CLEAN_LEFT_CSV,
          after: PRESET_CLEAN_RIGHT_CSV,
          leftKey: 'account_id',
          rightKey: 'account_id',
          joinType: 'INNER',
          leftName: 'invoices.csv',
          rightName: 'accounts.csv',
        },
      },
      {
        id: 'orphan-1ton-nulls',
        label: 'High-Orphan Customer Lookup (1:N + NULL Keys)',
        leftName: 'orders_nov.csv',
        rightName: 'subscriptions.csv',
        input: {
          before: PRESET_ORPHAN_LEFT_CSV,
          after: PRESET_ORPHAN_RIGHT_CSV,
          leftKey: 'customer_id',
          rightKey: 'customer_id',
          joinType: 'LEFT',
          leftName: 'orders_nov.csv',
          rightName: 'subscriptions.csv',
        },
      },
      {
        id: 'jsonl-vs-csv',
        label: 'JSONL Event Stream vs CSV Lookup',
        leftName: 'events.jsonl',
        rightName: 'accounts_lookup.csv',
        input: {
          before: PRESET_JSONL_LEFT,
          after: PRESET_JSONL_RIGHT_CSV,
          leftKey: 'account_id',
          rightKey: 'account_id',
          joinType: 'LEFT',
          leftName: 'events.jsonl',
          rightName: 'accounts_lookup.csv',
        },
      },
    ],
    case: {
      id: 'CASE-T153',
      name: 'Join Debugger',
      failure: 'Joins silently drop unmatched rows or inflate totals via M:N Cartesian fan-out',
      objective: 'Explains why each unmatched row failed to join and quantifies exact M:N cardinality fan-out',
      gap: 'SQL returns counts, not reasons',
      acceptance: [
        'Exact INNER/LEFT/RIGHT/FULL row counts and M:N fan-out multipliers are quantified before warehouse execution.',
        'Recoverable whitespace, case, leading-zero, and NULL/sentinel join traps are isolated with source row lines.',
        'Pre-join deduplication SQL and SARIF 2.1.0 receipts are verified locally with zero network egress.',
      ],
    },
    riskNote: 'Air-gapped client-side execution. Tables stay inside this browser tab with strict CSP (default-src none) and zero uploads.',
  };

  function fail(message) {
    throw new Error(message);
  }

  function clipText(value, max) {
    return String(value == null ? '' : value).slice(0, max || 1200);
  }

  function isNullOrSentinel(value) {
    if (value === null || value === undefined) return true;
    const str = String(value);
    const trimmed = str.trim();
    if (trimmed === '') return true;
    return NULL_SENTINELS.has(trimmed.toLowerCase());
  }

  function formatSentinelToken(value) {
    if (value === null || value === undefined || value === '') return '<empty>';
    if (String(value).trim() === '') return '<whitespace>';
    return '"' + String(value) + '"';
  }

  function canonicalNumericKey(raw) {
    if (raw == null) return null;
    const trimmed = String(raw).trim();
    if (!trimmed) return null;
    const intMatch = /^(\d+)$/.exec(trimmed);
    if (intMatch) {
      const digits = intMatch[1];
      const stripped = digits.replace(/^0+/, '') || '0';
      return {
        canonical: stripped,
        hasLeadingZero: /^0+\d+$/.test(trimmed),
        hasDecimalZero: false,
      };
    }
    const floatZeroMatch = /^(\d+)\.0+$/.exec(trimmed);
    if (floatZeroMatch) {
      const digits = floatZeroMatch[1];
      const stripped = digits.replace(/^0+/, '') || '0';
      return {
        canonical: stripped,
        hasLeadingZero: /^0+\d+/.test(trimmed),
        hasDecimalZero: true,
      };
    }
    return null;
  }

  // --- RFC-4180 CSV / TSV / Semicolon-SV / JSONL Parser ---

  function detectDelimiter(text, filename) {
    const lowerName = String(filename || '').toLowerCase();
    // Extract first logical line outside quotes to measure delimiter density
    let firstLine = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (ch === '"') {
        if (inQuotes && text[i + 1] === '"') {
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
        continue;
      }
      if (!inQuotes && (ch === '\n' || ch === '\r')) break;
      if (!inQuotes) firstLine += ch;
    }

    const counts = {
      ',': (firstLine.match(/,/g) || []).length,
      '\t': (firstLine.match(/\t/g) || []).length,
      ';': (firstLine.match(/;/g) || []).length,
    };

    if ((lowerName.endsWith('.tsv') || lowerName.endsWith('.tab')) && counts['\t'] > 0) {
      return '\t';
    }
    if (counts['\t'] > counts[','] && counts['\t'] >= counts[';']) return '\t';
    if (counts[';'] > counts[','] && counts[';'] > counts['\t']) return ';';
    return ',';
  }

  function parseRfc4180(text, delimiter) {
    const records = [];
    let currentRow = [];
    let field = '';
    let inQuotes = false;
    let fieldStart = true;
    let line = 1;
    let rowStartLine = 1;

    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          if (ch === '\n') line += 1;
          else if (ch === '\r') {
            line += 1;
            if (text[i + 1] === '\n') {
              field += '\n';
              i += 1;
              continue;
            }
          }
          field += ch;
        }
        continue;
      }

      if (fieldStart && ch === '"') {
        inQuotes = true;
        fieldStart = false;
        continue;
      }

      if (ch === delimiter) {
        currentRow.push(field);
        field = '';
        fieldStart = true;
        continue;
      }

      if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && text[i + 1] === '\n') i += 1;
        currentRow.push(field);
        records.push({ cells: currentRow, line: rowStartLine });
        currentRow = [];
        field = '';
        fieldStart = true;
        line += 1;
        rowStartLine = line;
        continue;
      }

      field += ch;
      fieldStart = false;
    }

    if (inQuotes) {
      fail('Unclosed quoted field detected in delimited table near line ' + rowStartLine + '.');
    }

    // Flush trailing row if non-empty
    if (currentRow.length > 0 || field.length > 0) {
      currentRow.push(field);
      records.push({ cells: currentRow, line: rowStartLine });
    }

    return records.filter((rec) => rec.cells.some((c) => c !== ''));
  }

  function flattenValue(val) {
    if (val === null || val === undefined) return '';
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
  }

  function parseJsonl(text, filename) {
    const rawLines = text.split(/\r?\n/);
    const objects = [];
    const lineNumbers = [];
    const headerSet = new Set();
    const headers = [];

    for (let i = 0; i < rawLines.length; i += 1) {
      const trimmed = rawLines[i].trim();
      if (!trimmed) continue;
      let obj;
      try {
        obj = JSON.parse(trimmed);
      } catch (err) {
        fail((filename || 'table.jsonl') + ' line ' + (i + 1) + ': invalid JSONL object (' + err.message + ').');
      }
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        fail((filename || 'table.jsonl') + ' line ' + (i + 1) + ': each JSONL line must be a JSON object.');
      }
      objects.push(obj);
      lineNumbers.push(i + 1);
      for (const k of Object.keys(obj)) {
        if (!headerSet.has(k)) {
          headerSet.add(k);
          headers.push(k);
        }
      }
    }

    if (!headers.length || !objects.length) {
      fail((filename || 'table.jsonl') + ': no JSONL records found.');
    }

    const rows = objects.map((obj) => {
      const rec = {};
      for (const h of headers) {
        rec[h] = Object.prototype.hasOwnProperty.call(obj, h) ? flattenValue(obj[h]) : '';
      }
      return rec;
    });

    return {
      name: filename || 'table.jsonl',
      format: 'jsonl',
      delimiter: null,
      headers,
      rows,
      lineNumbers,
      rowCount: rows.length,
    };
  }

  function parseJsonArray(text, filename) {
    let arr;
    try {
      arr = JSON.parse(text);
    } catch (err) {
      fail((filename || 'table.json') + ': invalid JSON array (' + err.message + ').');
    }
    if (!Array.isArray(arr) || !arr.length) {
      fail((filename || 'table.json') + ': expected a non-empty JSON array of objects.');
    }
    const headerSet = new Set();
    const headers = [];
    for (let i = 0; i < arr.length; i += 1) {
      const item = arr[i];
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        fail((filename || 'table.json') + ': row ' + (i + 1) + ' must be a JSON object.');
      }
      for (const k of Object.keys(item)) {
        if (!headerSet.has(k)) {
          headerSet.add(k);
          headers.push(k);
        }
      }
    }
    const rows = arr.map((obj) => {
      const rec = {};
      for (const h of headers) {
        rec[h] = Object.prototype.hasOwnProperty.call(obj, h) ? flattenValue(obj[h]) : '';
      }
      return rec;
    });
    return {
      name: filename || 'table.json',
      format: 'json-array',
      delimiter: null,
      headers,
      rows,
      lineNumbers: rows.map((_, idx) => idx + 1),
      rowCount: rows.length,
    };
  }

  function parseTabular(rawText, filename) {
    if (typeof rawText !== 'string') {
      fail('Tabular input must be a CSV, TSV, or JSONL string.');
    }
    const cleaned = rawText.replace(/^\uFEFF/, '');
    const trimmed = cleaned.trim();
    if (!trimmed) {
      fail((filename || 'Table') + ' is empty. Paste or drop CSV, TSV, or JSONL rows.');
    }
    if (cleaned.length > MAX_INPUT_CHARS) {
      fail((filename || 'Table') + ' exceeds the 5 MB client-side safety limit.');
    }

    const lowerName = String(filename || '').toLowerCase();

    // Detect JSON array of row objects
    if (trimmed.startsWith('[')) {
      return parseJsonArray(trimmed, filename);
    }

    // Detect JSONL / NDJSON
    const firstNonEmpty = trimmed.split(/\r?\n/)[0].trim();
    if (lowerName.endsWith('.jsonl') || lowerName.endsWith('.ndjson') || (firstNonEmpty.startsWith('{') && firstNonEmpty.endsWith('}'))) {
      return parseJsonl(cleaned, filename);
    }

    const delimiter = detectDelimiter(cleaned, filename);
    const records = parseRfc4180(cleaned, delimiter);
    if (records.length < 2) {
      fail((filename || 'Table') + ' must include a header row and at least one data row.');
    }

    const rawHeaders = records[0].cells;
    const seenHeaders = new Map();
    const headers = rawHeaders.map((h, idx) => {
      const base = String(h == null ? '' : h).trim() || ('column_' + (idx + 1));
      const count = seenHeaders.get(base) || 0;
      seenHeaders.set(base, count + 1);
      return count === 0 ? base : base + '_' + (count + 1);
    });

    const rows = [];
    const lineNumbers = [];
    for (let r = 1; r < records.length; r += 1) {
      const cells = records[r].cells;
      const obj = {};
      for (let c = 0; c < headers.length; c += 1) {
        obj[headers[c]] = c < cells.length ? cells[c] : '';
      }
      rows.push(obj);
      lineNumbers.push(records[r].line);
    }

    return {
      name: filename || (delimiter === '\t' ? 'table.tsv' : 'table.csv'),
      format: delimiter === '\t' ? 'tsv' : delimiter === ';' ? 'dsv' : 'csv',
      delimiter,
      headers,
      rows,
      lineNumbers,
      rowCount: rows.length,
    };
  }

  // --- Join Key Inference ---

  function inferJoinKeys(leftTable, rightTable, options) {
    const opts = options || {};
    const leftHeaders = leftTable.headers;
    const rightHeaders = rightTable.headers;

    const findHeader = (headers, wanted) => {
      if (!wanted || wanted === 'auto') return null;
      const exact = headers.find((h) => h === wanted);
      if (exact) return exact;
      const ci = headers.find((h) => h.toLowerCase() === String(wanted).toLowerCase());
      return ci || null;
    };

    let leftKey = findHeader(leftHeaders, opts.leftKey);
    let rightKey = findHeader(rightHeaders, opts.rightKey);

    if (opts.leftKey && opts.leftKey !== 'auto' && !leftKey) {
      fail('Left join key "' + opts.leftKey + '" not found in ' + leftTable.name + ' headers (' + leftHeaders.join(', ') + ').');
    }
    if (opts.rightKey && opts.rightKey !== 'auto' && !rightKey) {
      fail('Right join key "' + opts.rightKey + '" not found in ' + rightTable.name + ' headers (' + rightHeaders.join(', ') + ').');
    }

    const rightByLower = new Map();
    for (const rh of rightHeaders) {
      const low = rh.toLowerCase();
      if (!rightByLower.has(low)) rightByLower.set(low, rh);
    }

    const sharedPairs = [];
    for (const lh of leftHeaders) {
      const match = rightByLower.get(lh.toLowerCase());
      if (match) sharedPairs.push({ left: lh, right: match });
    }

    if (!leftKey && !rightKey) {
      for (const pat of PREFERRED_KEY_PATTERNS) {
        const hit = sharedPairs.find((p) => pat.test(p.left));
        if (hit) {
          leftKey = hit.left;
          rightKey = hit.right;
          break;
        }
      }
      if (!leftKey && sharedPairs.length > 0) {
        leftKey = sharedPairs[0].left;
        rightKey = sharedPairs[0].right;
      }
      if (!leftKey) {
        for (const pat of PREFERRED_KEY_PATTERNS) {
          if (!leftKey) leftKey = leftHeaders.find((h) => pat.test(h)) || null;
          if (!rightKey) rightKey = rightHeaders.find((h) => pat.test(h)) || null;
        }
      }
      if (!leftKey) leftKey = leftHeaders[0];
      if (!rightKey) rightKey = rightHeaders[0];
    } else if (leftKey && !rightKey) {
      rightKey = rightByLower.get(leftKey.toLowerCase()) || rightHeaders[0];
    } else if (!leftKey && rightKey) {
      const leftByLower = new Map(leftHeaders.map((h) => [h.toLowerCase(), h]));
      leftKey = leftByLower.get(rightKey.toLowerCase()) || leftHeaders[0];
    }

    return { leftKey, rightKey };
  }

  // --- SQL Identifier & Pre-Join Dedupe Query Generator ---

  function sqlIdent(rawName, fallback) {
    const cleaned = String(rawName || fallback || 'tbl')
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toLowerCase();
    if (!cleaned) return fallback || 'tbl';
    return /^\d/.test(cleaned) ? 't_' + cleaned : cleaned;
  }

  function sqlCol(col) {
    return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(col) ? col : '"' + String(col).replace(/"/g, '""') + '"';
  }

  function generatePreJoinSql(params) {
    const {
      leftTable,
      rightTable,
      leftKey,
      rightKey,
      joinType,
      cardinality,
      hasMnFanout,
      hasRightDuplicates,
      hasLeftDuplicates,
      hasNulls,
      hasCaseOrSpace,
      hasLeadingZero,
      columnCollisions,
    } = params;

    const lTbl = sqlIdent(leftTable.name, 'left_table');
    const rTbl = sqlIdent(rightTable.name, 'right_table');
    const lKeyCol = sqlCol(leftKey);
    const rKeyCol = sqlCol(rightKey);

    const buildKeyExpr = (colExpr) => {
      let expr = colExpr;
      if (hasCaseOrSpace && hasLeadingZero) {
        expr = "COALESCE(NULLIF(LTRIM(TRIM(LOWER(CAST(" + colExpr + " AS VARCHAR))), '0'), ''), '0')";
      } else if (hasCaseOrSpace) {
        expr = 'TRIM(LOWER(CAST(' + colExpr + ' AS VARCHAR)))';
      } else if (hasLeadingZero) {
        expr = "COALESCE(NULLIF(LTRIM(TRIM(CAST(" + colExpr + " AS VARCHAR)), '0'), ''), '0')";
      }
      return expr;
    };

    const nullFilter = (colExpr) => {
      if (!hasNulls) return '';
      return (
        '\n  WHERE ' +
        colExpr +
        ' IS NOT NULL' +
        "\n    AND TRIM(CAST(" +
        colExpr +
        " AS VARCHAR)) <> ''" +
        "\n    AND LOWER(TRIM(CAST(" +
        colExpr +
        " AS VARCHAR))) NOT IN ('null', 'n/a', 'na', 'nan', 'none', 'nil', 'undefined')"
      );
    };

    const dedupeLeft = hasMnFanout || (joinType === 'RIGHT' && hasLeftDuplicates);
    const dedupeRight = hasMnFanout || hasRightDuplicates;

    const lOrderCol = sqlCol(leftTable.headers.find((h) => /date|time|created|updated|_at$/i.test(h)) || leftTable.headers[0]);
    const rOrderCol = sqlCol(rightTable.headers.find((h) => /date|time|created|updated|_at$/i.test(h)) || rightTable.headers[0]);

    const collisionSet = new Set(columnCollisions.map((c) => c.toLowerCase()));
    const projectionLines = [];
    for (const h of leftTable.headers) {
      const c = sqlCol(h);
      if (h !== leftKey && collisionSet.has(h.toLowerCase())) {
        projectionLines.push('  l.' + c + ' AS left_' + sqlIdent(h, 'col'));
      } else {
        projectionLines.push('  l.' + c);
      }
    }
    for (const h of rightTable.headers) {
      if (h.toLowerCase() === rightKey.toLowerCase()) continue;
      const c = sqlCol(h);
      if (collisionSet.has(h.toLowerCase())) {
        projectionLines.push('  r.' + c + ' AS right_' + sqlIdent(h, 'col'));
      } else {
        projectionLines.push('  r.' + c);
      }
    }

    const sqlJoinKeyword =
      joinType === 'INNER'
        ? 'INNER JOIN'
        : joinType === 'RIGHT'
          ? 'RIGHT JOIN'
          : joinType === 'FULL'
            ? 'FULL OUTER JOIN'
            : 'LEFT JOIN';

    const lines = [
      '-- T153 Join & Cardinality Debugger — Pre-Join Sanity & Deduplication SQL',
      '-- Target: DuckDB / Snowflake / BigQuery (replace QUALIFY with nested CTE for PostgreSQL)',
      '-- Detected Cardinality: ' + cardinality + ' | Join Type: ' + sqlJoinKeyword + ' | Keys: ' + lTbl + '.' + leftKey + ' = ' + rTbl + '.' + rightKey,
      '',
      'WITH left_clean AS (',
      '  SELECT',
      '    ' + buildKeyExpr(lKeyCol) + ' AS _join_key,',
      '    *',
      '  FROM ' + lTbl + nullFilter(lKeyCol),
    ];

    if (dedupeLeft) {
      lines.push('  QUALIFY ROW_NUMBER() OVER (PARTITION BY ' + buildKeyExpr(lKeyCol) + ' ORDER BY ' + lOrderCol + ' DESC) = 1');
    }
    lines.push('),');
    lines.push('right_clean AS (');
    lines.push('  SELECT');
    lines.push('    ' + buildKeyExpr(rKeyCol) + ' AS _join_key,');
    lines.push('    *');
    lines.push('  FROM ' + rTbl + nullFilter(rKeyCol));
    if (dedupeRight) {
      lines.push('  QUALIFY ROW_NUMBER() OVER (PARTITION BY ' + buildKeyExpr(rKeyCol) + ' ORDER BY ' + rOrderCol + ' DESC) = 1');
    }
    lines.push(')');
    lines.push('SELECT');
    lines.push(projectionLines.join(',\n'));
    lines.push('FROM left_clean AS l');
    lines.push(sqlJoinKeyword + ' right_clean AS r');
    lines.push('  ON l._join_key = r._join_key;');
    lines.push('');
    lines.push('-- Pre-flight cardinality guard (expect max_fanout = 1 on lookup side):');
    lines.push(
      'SELECT ' +
        rKeyCol +
        ', COUNT(*) AS dup_count FROM ' +
        rTbl +
        ' GROUP BY 1 HAVING COUNT(*) > 1 ORDER BY dup_count DESC LIMIT 20;',
    );

    return lines.join('\n');
  }

  // --- Core Hash-Join Cardinality & Key-Hygiene Engine ---

  function analyzeJoin(leftInput, rightInput, options) {
    const opts = options || {};
    const leftTable =
      leftInput && typeof leftInput === 'object' && Array.isArray(leftInput.rows)
        ? leftInput
        : parseTabular(leftInput, opts.leftName || 'left.csv');
    const rightTable =
      rightInput && typeof rightInput === 'object' && Array.isArray(rightInput.rows)
        ? rightInput
        : parseTabular(rightInput, opts.rightName || 'right.csv');

    const { leftKey, rightKey } = inferJoinKeys(leftTable, rightTable, opts);
    const rawJoinType = String(opts.joinType || 'LEFT').trim().toUpperCase();
    const joinType = ['INNER', 'LEFT', 'RIGHT', 'FULL'].includes(rawJoinType) ? rawJoinType : 'LEFT';

    const leftRows = leftTable.rowCount;
    const rightRows = rightTable.rowCount;

    const leftMap = new Map();
    const rightMap = new Map();
    const leftNulls = [];
    const rightNulls = [];
    const sentinelTokens = new Set();

    for (let i = 0; i < leftRows; i += 1) {
      const rawVal = leftTable.rows[i][leftKey];
      const strVal = rawVal == null ? '' : String(rawVal);
      const line = leftTable.lineNumbers[i] || (i + 2);
      if (isNullOrSentinel(strVal)) {
        leftNulls.push({ rowIndex: i, line, raw: strVal });
        sentinelTokens.add(formatSentinelToken(strVal));
      } else {
        let entry = leftMap.get(strVal);
        if (!entry) {
          entry = { key: strVal, count: 0, lines: [] };
          leftMap.set(strVal, entry);
        }
        entry.count += 1;
        entry.lines.push(line);
      }
    }

    for (let j = 0; j < rightRows; j += 1) {
      const rawVal = rightTable.rows[j][rightKey];
      const strVal = rawVal == null ? '' : String(rawVal);
      const line = rightTable.lineNumbers[j] || (j + 2);
      if (isNullOrSentinel(strVal)) {
        rightNulls.push({ rowIndex: j, line, raw: strVal });
        sentinelTokens.add(formatSentinelToken(strVal));
      } else {
        let entry = rightMap.get(strVal);
        if (!entry) {
          entry = { key: strVal, count: 0, lines: [] };
          rightMap.set(strVal, entry);
        }
        entry.count += 1;
        entry.lines.push(line);
      }
    }

    // Hash-join intersection
    let matchedDistinctKeys = 0;
    let matchedLeftRows = 0;
    let matchedRightRows = 0;
    let innerRows = 0;
    let leftHasDupOnMatched = false;
    let rightHasDupOnMatched = false;

    const mnKeys = [];
    const oneToNKeys = [];
    const nToOneKeys = [];
    const leftOnlyKeys = [];
    const rightOnlyKeys = [];

    for (const [k, l] of leftMap.entries()) {
      const r = rightMap.get(k);
      if (r) {
        const product = l.count * r.count;
        matchedDistinctKeys += 1;
        matchedLeftRows += l.count;
        matchedRightRows += r.count;
        innerRows += product;
        if (l.count > 1) leftHasDupOnMatched = true;
        if (r.count > 1) rightHasDupOnMatched = true;
        if (l.count > 1 && r.count > 1) {
          mnKeys.push({
            key: k,
            leftCount: l.count,
            rightCount: r.count,
            outputRows: product,
            extraRows: product - l.count,
            pattern: 'M:N',
            leftLine: l.lines[0],
            rightLine: r.lines[0],
          });
        } else if (r.count > 1) {
          oneToNKeys.push({
            key: k,
            leftCount: l.count,
            rightCount: r.count,
            outputRows: product,
            extraRows: product - l.count,
            pattern: '1:N',
            leftLine: l.lines[0],
            rightLine: r.lines[0],
          });
        } else if (l.count > 1) {
          nToOneKeys.push({
            key: k,
            leftCount: l.count,
            rightCount: r.count,
            outputRows: product,
            extraRows: 0,
            pattern: 'N:1',
            leftLine: l.lines[0],
            rightLine: r.lines[0],
          });
        }
      } else {
        leftOnlyKeys.push(l);
      }
    }

    for (const [k, r] of rightMap.entries()) {
      if (!leftMap.has(k)) {
        rightOnlyKeys.push(r);
      }
    }

    const leftDuplicateAll = [...leftMap.values()].filter((e) => e.count > 1);
    const rightDuplicateAll = [...rightMap.values()].filter((e) => e.count > 1);

    let cardinality;
    if (matchedDistinctKeys > 0) {
      if (mnKeys.length > 0 || (leftHasDupOnMatched && rightHasDupOnMatched)) cardinality = 'M:N';
      else if (rightHasDupOnMatched) cardinality = '1:N';
      else if (leftHasDupOnMatched) cardinality = 'N:1';
      else cardinality = '1:1';
    } else if (leftDuplicateAll.length > 0 && rightDuplicateAll.length > 0) {
      cardinality = 'M:N';
    } else if (rightDuplicateAll.length > 0) {
      cardinality = '1:N';
    } else if (leftDuplicateAll.length > 0) {
      cardinality = 'N:1';
    } else {
      cardinality = '1:1';
    }

    const unmatchedLeftNonNullRows = leftOnlyKeys.reduce((acc, e) => acc + e.count, 0);
    const unmatchedLeftRows = unmatchedLeftNonNullRows + leftNulls.length;
    const unmatchedRightNonNullRows = rightOnlyKeys.reduce((acc, e) => acc + e.count, 0);
    const unmatchedRightRows = unmatchedRightNonNullRows + rightNulls.length;

    const leftJoinRows = innerRows + unmatchedLeftRows;
    const rightJoinRows = innerRows + unmatchedRightRows;
    const fullOuterRows = innerRows + unmatchedLeftRows + unmatchedRightRows;

    const innerMultiplier = Number((innerRows / Math.max(1, leftRows)).toFixed(3));
    const leftJoinMultiplier = Number((leftJoinRows / Math.max(1, leftRows)).toFixed(3));
    const rightJoinMultiplier = Number((rightJoinRows / Math.max(1, rightRows)).toFixed(3));
    const fullOuterMultiplier = Number((fullOuterRows / Math.max(1, leftRows)).toFixed(3));

    const selectedJoinRows =
      joinType === 'INNER'
        ? innerRows
        : joinType === 'RIGHT'
          ? rightJoinRows
          : joinType === 'FULL'
            ? fullOuterRows
            : leftJoinRows;
    const selectedMultiplier =
      joinType === 'INNER'
        ? innerMultiplier
        : joinType === 'RIGHT'
          ? rightJoinMultiplier
          : joinType === 'FULL'
            ? fullOuterMultiplier
            : leftJoinMultiplier;

    const unionDistinctKeys = matchedDistinctKeys + leftOnlyKeys.length + rightOnlyKeys.length;
    const jaccardOverlapPct = unionDistinctKeys > 0 ? Number(((matchedDistinctKeys / unionDistinctKeys) * 100).toFixed(1)) : 0;
    const leftOrphanPct = leftRows > 0 ? Number(((unmatchedLeftRows / leftRows) * 100).toFixed(1)) : 0;
    const rightOrphanPct = rightRows > 0 ? Number(((unmatchedRightRows / rightRows) * 100).toFixed(1)) : 0;

    // --- Case & Whitespace Collision Recovery ---
    const rightByTrimLower = new Map();
    for (const r of rightMap.values()) {
      const norm = r.key.trim().toLowerCase();
      if (!rightByTrimLower.has(norm)) rightByTrimLower.set(norm, []);
      rightByTrimLower.get(norm).push(r);
    }

    const leftByTrimLower = new Map();
    for (const l of leftMap.values()) {
      const norm = l.key.trim().toLowerCase();
      if (!leftByTrimLower.has(norm)) leftByTrimLower.set(norm, []);
      leftByTrimLower.get(norm).push(l);
    }

    const caseWhitespaceCollisions = [];
    const seenCollisionPair = new Set();
    const recoveredLeftKeys = new Set();
    const recoveredRightKeys = new Set();

    for (const l of leftOnlyKeys) {
      const norm = l.key.trim().toLowerCase();
      const candidates = rightByTrimLower.get(norm) || [];
      for (const r of candidates) {
        if (r.key === l.key) continue;
        const pairSig = l.key + '\u0000' + r.key;
        if (seenCollisionPair.has(pairSig)) continue;
        seenCollisionPair.add(pairSig);
        const sameTrim = l.key.trim() === r.key.trim();
        const sameLower = l.key.toLowerCase() === r.key.toLowerCase();
        const reason = sameTrim ? 'whitespace' : sameLower ? 'case' : 'whitespace+case';
        caseWhitespaceCollisions.push({
          leftKey: l.key,
          rightKey: r.key,
          normalized: norm,
          reason,
          leftRows: l.count,
          rightRows: r.count,
          recoverableRows: l.count * r.count,
          leftLine: l.lines[0],
          rightLine: r.lines[0],
        });
        recoveredLeftKeys.add(l.key);
        recoveredRightKeys.add(r.key);
      }
    }

    for (const r of rightOnlyKeys) {
      const norm = r.key.trim().toLowerCase();
      const candidates = leftByTrimLower.get(norm) || [];
      for (const l of candidates) {
        if (r.key === l.key) continue;
        const pairSig = l.key + '\u0000' + r.key;
        if (seenCollisionPair.has(pairSig)) continue;
        seenCollisionPair.add(pairSig);
        const sameTrim = l.key.trim() === r.key.trim();
        const sameLower = l.key.toLowerCase() === r.key.toLowerCase();
        const reason = sameTrim ? 'whitespace' : sameLower ? 'case' : 'whitespace+case';
        caseWhitespaceCollisions.push({
          leftKey: l.key,
          rightKey: r.key,
          normalized: norm,
          reason,
          leftRows: l.count,
          rightRows: r.count,
          recoverableRows: l.count * r.count,
          leftLine: l.lines[0],
          rightLine: r.lines[0],
        });
        recoveredLeftKeys.add(l.key);
        recoveredRightKeys.add(r.key);
      }
    }

    // --- Leading-Zero / Numeric Type Coercion Mismatches ---
    const rightByNumeric = new Map();
    for (const r of rightMap.values()) {
      const cn = canonicalNumericKey(r.key);
      if (!cn) continue;
      if (!rightByNumeric.has(cn.canonical)) rightByNumeric.set(cn.canonical, []);
      rightByNumeric.get(cn.canonical).push({ entry: r, meta: cn });
    }

    const leftByNumeric = new Map();
    for (const l of leftMap.values()) {
      const cn = canonicalNumericKey(l.key);
      if (!cn) continue;
      if (!leftByNumeric.has(cn.canonical)) leftByNumeric.set(cn.canonical, []);
      leftByNumeric.get(cn.canonical).push({ entry: l, meta: cn });
    }

    const leadingZeroCollisions = [];
    const seenNumPair = new Set();

    for (const l of leftOnlyKeys) {
      if (recoveredLeftKeys.has(l.key)) continue;
      const cn = canonicalNumericKey(l.key);
      if (!cn) continue;
      const candidates = rightByNumeric.get(cn.canonical) || [];
      for (const cand of candidates) {
        const r = cand.entry;
        if (r.key.trim().toLowerCase() === l.key.trim().toLowerCase()) continue;
        const pairSig = l.key + '\u0000' + r.key;
        if (seenNumPair.has(pairSig)) continue;
        seenNumPair.add(pairSig);
        const reason = cn.hasDecimalZero || cand.meta.hasDecimalZero ? 'float-coercion (.0)' : 'leading-zero';
        leadingZeroCollisions.push({
          leftKey: l.key,
          rightKey: r.key,
          canonical: cn.canonical,
          reason,
          leftRows: l.count,
          rightRows: r.count,
          recoverableRows: l.count * r.count,
          leftLine: l.lines[0],
          rightLine: r.lines[0],
        });
        recoveredLeftKeys.add(l.key);
        recoveredRightKeys.add(r.key);
      }
    }

    for (const r of rightOnlyKeys) {
      if (recoveredRightKeys.has(r.key)) continue;
      const cn = canonicalNumericKey(r.key);
      if (!cn) continue;
      const candidates = leftByNumeric.get(cn.canonical) || [];
      for (const cand of candidates) {
        const l = cand.entry;
        if (r.key.trim().toLowerCase() === l.key.trim().toLowerCase()) continue;
        const pairSig = l.key + '\u0000' + r.key;
        if (seenNumPair.has(pairSig)) continue;
        seenNumPair.add(pairSig);
        const reason = cn.hasDecimalZero || cand.meta.hasDecimalZero ? 'float-coercion (.0)' : 'leading-zero';
        leadingZeroCollisions.push({
          leftKey: l.key,
          rightKey: r.key,
          canonical: cn.canonical,
          reason,
          leftRows: l.count,
          rightRows: r.count,
          recoverableRows: l.count * r.count,
          leftLine: l.lines[0],
          rightLine: r.lines[0],
        });
        recoveredLeftKeys.add(l.key);
        recoveredRightKeys.add(r.key);
      }
    }

    const recoverableCaseWsLeftRows = leftOnlyKeys
      .filter((l) => caseWhitespaceCollisions.some((c) => c.leftKey === l.key))
      .reduce((acc, l) => acc + l.count, 0);
    const recoverableLeadZeroLeftRows = leftOnlyKeys
      .filter((l) => leadingZeroCollisions.some((c) => c.leftKey === l.key))
      .reduce((acc, l) => acc + l.count, 0);
    const totalRecoverableLeftRows = recoverableCaseWsLeftRows + recoverableLeadZeroLeftRows;

    const recoverableRightRows = rightOnlyKeys
      .filter((r) => recoveredRightKeys.has(r.key))
      .reduce((acc, r) => acc + r.count, 0);

    const trueOrphanLeftRows = Math.max(0, unmatchedLeftNonNullRows - totalRecoverableLeftRows);
    const trueOrphanRightRows = Math.max(0, unmatchedRightNonNullRows - recoverableRightRows);

    // --- Schema / Column Collisions ---
    const rightNonKeyLower = new Map();
    for (const rh of rightTable.headers) {
      if (rh === rightKey) continue;
      rightNonKeyLower.set(rh.toLowerCase(), rh);
    }
    const columnCollisions = [];
    for (const lh of leftTable.headers) {
      if (lh === leftKey) continue;
      if (rightNonKeyLower.has(lh.toLowerCase())) {
        columnCollisions.push(lh);
      }
    }

    // Sort exploding & skew keys by impact
    mnKeys.sort((a, b) => b.outputRows - a.outputRows || a.key.localeCompare(b.key));
    oneToNKeys.sort((a, b) => b.outputRows - a.outputRows || a.key.localeCompare(b.key));
    nToOneKeys.sort((a, b) => b.outputRows - a.outputRows || a.key.localeCompare(b.key));

    const explodingKeys = mnKeys.concat(oneToNKeys, nToOneKeys).slice(0, 30);
    const fanoutExtraRows = Math.max(0, leftJoinRows - leftRows);

    // --- 7 Deterministic SARIF 2.1.0 Rules (JOIN-DBG-001 .. JOIN-DBG-007) ---
    const findings = [];
    const leftUri = opts.leftUri || leftTable.name || 'left.csv';
    const rightUri = opts.rightUri || rightTable.name || 'right.csv';

    // JOIN-DBG-001 (critical — T516 / T531): M:N Cartesian Join Fan-Out Explosion
    if (mnKeys.length > 0) {
      const worst = mnKeys[0];
      const mnOutputTotal = mnKeys.reduce((acc, k) => acc + k.outputRows, 0);
      const sampleStr = mnKeys
        .slice(0, 3)
        .map((k) => k.key + ' (' + k.leftCount + '×' + k.rightCount + '=' + k.outputRows + ')')
        .join(', ');
      findings.push({
        ruleId: 'JOIN-DBG-001',
        absorbedFrom: 'T516/T531',
        severity: 'critical',
        title: 'M:N Cartesian Join Fan-Out Explosion (' + mnKeys.length + ' shared duplicate key' + (mnKeys.length === 1 ? '' : 's') + ')',
        detail:
          'Keys duplicated on BOTH ' +
          leftUri +
          ' and ' +
          rightUri +
          ' trigger a Cartesian explosion: ' +
          sampleStr +
          '. These ' +
          mnKeys.length +
          ' key(s) generate ' +
          mnOutputTotal +
          ' joined rows, pushing LEFT JOIN output to ' +
          leftJoinRows +
          ' rows (' +
          leftJoinMultiplier.toFixed(2) +
          'x left input) and double-counting revenue/metrics.',
        meta: 'M:N · ' + worst.leftCount + '×' + worst.rightCount + '=' + worst.outputRows + ' rows',
        uri: leftUri,
        startLine: worst.leftLine || 2,
        fixPatch: 'Deduplicate or pre-aggregate both tables on `' + leftKey + '` using QUALIFY ROW_NUMBER() OVER (PARTITION BY ' + leftKey + ' ...) = 1 before joining.',
      });
    }

    // JOIN-DBG-002 (high — T530): Unexpected Duplicate Keys on Lookup/Dimension Side
    const lookupMatchedDups = mnKeys.concat(oneToNKeys);
    if (lookupMatchedDups.length > 0 || (joinType === 'RIGHT' && nToOneKeys.length > 0) || (rightDuplicateAll.length > 0 && leftJoinMultiplier > 1)) {
      const targetDups =
        lookupMatchedDups.length > 0
          ? lookupMatchedDups
          : joinType === 'RIGHT' && nToOneKeys.length > 0
            ? nToOneKeys
            : rightDuplicateAll.map((e) => ({
                key: e.key,
                leftCount: 0,
                rightCount: e.count,
                outputRows: 0,
                rightLine: e.lines[0],
              }));
      const topDup = targetDups[0];
      const dupList = targetDups
        .slice(0, 3)
        .map((d) => d.key + ' (×' + (d.rightCount > 1 ? d.rightCount : d.leftCount) + ')')
        .join(', ');
      const sideLabel = joinType === 'RIGHT' && lookupMatchedDups.length === 0 ? leftUri + ' (left)' : rightUri + ' (right/lookup)';
      findings.push({
        ruleId: 'JOIN-DBG-002',
        absorbedFrom: 'T530',
        severity: 'high',
        title: 'Duplicate Keys on Lookup Side (' + targetDups.length + ' key' + (targetDups.length === 1 ? '' : 's') + ', ' + leftJoinMultiplier.toFixed(2) + 'x LEFT fan-out)',
        detail:
          'Lookup table ' +
          sideLabel +
          ' is not unique on `' +
          rightKey +
          '`: ' +
          dupList +
          '. A LEFT JOIN inflates ' +
          leftRows +
          ' left rows to ' +
          leftJoinRows +
          ' output rows (+' +
          fanoutExtraRows +
          ' duplicated rows, ' +
          leftJoinMultiplier.toFixed(2) +
          'x multiplier).',
        meta: cardinality + ' · ' + leftJoinRows + '/' + leftRows + ' rows (' + leftJoinMultiplier.toFixed(2) + 'x)',
        uri: rightUri,
        startLine: topDup.rightLine || topDup.leftLine || 2,
        fixPatch: 'Enforce uniqueness on ' + rightUri + '(`' + rightKey + '`) via GROUP BY or QUALIFY ROW_NUMBER() = 1 before lookup join.',
      });
    }

    // JOIN-DBG-003 (high — T525): High Orphan / Unmatched Key Drop Rate (> 15%)
    const highLeftOrphan = leftOrphanPct > 15;
    const highRightOrphan = joinType === 'RIGHT' && rightOrphanPct > 15;
    if (highLeftOrphan || highRightOrphan) {
      const sampleOrphans = leftOnlyKeys
        .slice(0, 4)
        .map((e) => '"' + e.key + '"')
        .join(', ');
      const firstOrphanLine =
        (leftOnlyKeys[0] && leftOnlyKeys[0].lines[0]) ||
        (leftNulls[0] && leftNulls[0].line) ||
        2;
      findings.push({
        ruleId: 'JOIN-DBG-003',
        absorbedFrom: 'T525',
        severity: 'high',
        title: 'High Orphan / Unmatched Key Drop Rate (' + leftOrphanPct.toFixed(1) + '% left unmatched)',
        detail:
          unmatchedLeftRows +
          ' of ' +
          leftRows +
          ' left rows (' +
          leftOrphanPct.toFixed(1) +
          '%) fail exact match (dropped by INNER JOIN or NULL-padded by LEFT JOIN), alongside ' +
          unmatchedRightRows +
          ' of ' +
          rightRows +
          ' right rows (' +
          rightOrphanPct.toFixed(1) +
          '%). Distinct key Jaccard overlap is ' +
          jaccardOverlapPct.toFixed(1) +
          '%. Unmatched left keys include: ' +
          (sampleOrphans || 'NULL/empty rows') +
          '.',
        meta: 'Jaccard ' + jaccardOverlapPct.toFixed(1) + '% · ' + unmatchedLeftRows + ' left / ' + unmatchedRightRows + ' right orphans',
        uri: leftUri,
        startLine: firstOrphanLine,
        fixPatch: 'Inspect recoverable formatting/NULL traps first, then audit upstream ETL freshness or switch INNER JOIN to LEFT JOIN with explicit COALESCE fallbacks.',
      });
    }

    // JOIN-DBG-004 (critical): NULL / Blank / Sentinel Join Keys
    if (leftNulls.length > 0 || rightNulls.length > 0) {
      const firstNull = leftNulls[0] || rightNulls[0];
      const nullUri = leftNulls.length > 0 ? leftUri : rightUri;
      const sentinelFanoutRisk = leftNulls.length * rightNulls.length;
      findings.push({
        ruleId: 'JOIN-DBG-004',
        absorbedFrom: 'T153',
        severity: 'critical',
        title: 'NULL / Blank / Sentinel Join Keys (' + (leftNulls.length + rightNulls.length) + ' row' + (leftNulls.length + rightNulls.length === 1 ? '' : 's') + ')',
        detail:
          'Found ' +
          leftNulls.length +
          ' left and ' +
          rightNulls.length +
          ' right NULL/sentinel join key(s): ' +
          [...sentinelTokens].join(', ') +
          '. SQL INNER JOIN silently drops NULL keys, while string-coerced merges risk a ' +
          leftNulls.length +
          '×' +
          rightNulls.length +
          ' (' +
          sentinelFanoutRisk +
          '-row) bogus sentinel Cartesian join.',
        meta: leftNulls.length + 'L / ' + rightNulls.length + 'R sentinels',
        uri: nullUri,
        startLine: firstNull ? firstNull.line : 2,
        fixPatch: 'Quarantine NULL/blank/sentinel rows before joining (`WHERE ' + leftKey + " IS NOT NULL AND TRIM(" + leftKey + ") <> ''`).",
      });
    }

    // JOIN-DBG-005 (high): Case or Whitespace Key Mismatches
    if (caseWhitespaceCollisions.length > 0) {
      const totalRec = caseWhitespaceCollisions.reduce((acc, c) => acc + c.recoverableRows, 0);
      const examples = caseWhitespaceCollisions
        .slice(0, 3)
        .map((c) => '"' + c.leftKey + '" ↔ "' + c.rightKey + '" [' + c.reason + ']')
        .join('; ');
      findings.push({
        ruleId: 'JOIN-DBG-005',
        absorbedFrom: 'T153/T525',
        severity: 'high',
        title: 'Case or Whitespace Key Mismatches (' + caseWhitespaceCollisions.length + ' key pair' + (caseWhitespaceCollisions.length === 1 ? '' : 's') + ', ' + totalRec + ' recoverable row' + (totalRec === 1 ? '' : 's') + ')',
        detail:
          'Exact string equality missed ' +
          totalRec +
          ' join row(s) strictly due to leading/trailing whitespace or letter casing: ' +
          examples +
          '. Applying TRIM(LOWER(' +
          leftKey +
          ')) recovers these matches immediately.',
        meta: totalRec + ' recoverable row(s) via TRIM(LOWER())',
        uri: leftUri,
        startLine: caseWhitespaceCollisions[0].leftLine || 2,
        fixPatch: 'Normalize both join keys with `TRIM(LOWER(CAST(' + leftKey + ' AS VARCHAR))) = TRIM(LOWER(CAST(' + rightKey + ' AS VARCHAR)))`.',
      });
    }

    // JOIN-DBG-006 (high): Leading-Zero / Numeric Type Coercion Mismatches
    if (leadingZeroCollisions.length > 0) {
      const totalRec = leadingZeroCollisions.reduce((acc, c) => acc + c.recoverableRows, 0);
      const examples = leadingZeroCollisions
        .slice(0, 3)
        .map((c) => '"' + c.leftKey + '" ↔ "' + c.rightKey + '" [' + c.reason + ']')
        .join('; ');
      findings.push({
        ruleId: 'JOIN-DBG-006',
        absorbedFrom: 'T153/T525',
        severity: 'high',
        title: 'Leading-Zero / Numeric Coercion Mismatches (' + leadingZeroCollisions.length + ' key pair' + (leadingZeroCollisions.length === 1 ? '' : 's') + ', ' + totalRec + ' recoverable row' + (totalRec === 1 ? '' : 's') + ')',
        detail:
          'String vs numeric formatting drift broke ' +
          totalRec +
          ' join match(es): ' +
          examples +
          '. Excel/CSV numeric exports strip leading zeros or append `.0`, causing silent VARCHAR join misses.',
        meta: totalRec + ' recoverable row(s) via LPAD/LTRIM',
        uri: leftUri,
        startLine: leadingZeroCollisions[0].leftLine || 2,
        fixPatch: "Standardize zero-padding on both sides (`LPAD(CAST(" + rightKey + " AS VARCHAR), 5, '0')` or `LTRIM(CAST(" + leftKey + " AS VARCHAR), '0')`).",
      });
    }

    // JOIN-DBG-007 (medium): Schema / Column Collision Warning
    if (columnCollisions.length > 0) {
      findings.push({
        ruleId: 'JOIN-DBG-007',
        absorbedFrom: 'T153',
        severity: 'medium',
        title: 'Non-Key Column Name Collisions (' + columnCollisions.length + ' overlapping column' + (columnCollisions.length === 1 ? '' : 's') + ')',
        detail:
          'Both tables define non-key column(s) ' +
          columnCollisions.map((c) => '`' + c + '`').join(', ') +
          '. Running `SELECT *` on this join causes ambiguous column errors in SQL or silent `_x`/`_y` suffix shadowing in downstream frames.',
        meta: columnCollisions.slice(0, 4).join(', '),
        uri: leftUri,
        startLine: 1,
        fixPatch: 'Replace `SELECT *` with explicit aliased columns (`l.' + columnCollisions[0] + ' AS left_' + columnCollisions[0] + ', r.' + columnCollisions[0] + ' AS right_' + columnCollisions[0] + '`).',
      });
    }

    findings.sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3) || a.ruleId.localeCompare(b.ruleId));

    const gate = findings.some((f) => f.severity === 'critical')
      ? 'Blocked'
      : findings.some((f) => f.severity === 'high')
        ? 'Review required'
        : findings.some((f) => f.severity === 'medium')
          ? 'Review'
          : 'Ready';

    const artifact = generatePreJoinSql({
      leftTable,
      rightTable,
      leftKey,
      rightKey,
      joinType,
      cardinality,
      hasMnFanout: mnKeys.length > 0,
      hasRightDuplicates: lookupMatchedDups.length > 0 || rightDuplicateAll.length > 0,
      hasLeftDuplicates: nToOneKeys.length > 0 || leftDuplicateAll.length > 0,
      hasNulls: leftNulls.length > 0 || rightNulls.length > 0,
      hasCaseOrSpace: caseWhitespaceCollisions.length > 0,
      hasLeadingZero: leadingZeroCollisions.length > 0,
      columnCollisions,
    });

    const summary = clipText(
      'Case ' +
        SPEC.case.id +
        ' · ' +
        gate +
        ': ' +
        cardinality +
        ' ' +
        joinType +
        ' JOIN on `' +
        leftKey +
        '` = `' +
        rightKey +
        '` (' +
        leftRows +
        'L × ' +
        rightRows +
        'R -> ' +
        selectedJoinRows +
        ' rows, ' +
        selectedMultiplier.toFixed(2) +
        'x; INNER=' +
        innerRows +
        ', LEFT=' +
        leftJoinRows +
        ', Jaccard=' +
        jaccardOverlapPct.toFixed(1) +
        '%, ' +
        findings.length +
        ' finding(s)).',
      1200,
    );

    const metrics = [
      {
        label: 'Cardinality',
        value: cardinality,
        tone: cardinality === 'M:N' ? 'bad' : cardinality === '1:N' ? 'warn' : 'good',
      },
      {
        label: joinType + ' output',
        value: selectedJoinRows + ' rows (' + selectedMultiplier.toFixed(2) + 'x)',
        tone: selectedMultiplier > 1.05 ? 'bad' : selectedJoinRows === 0 ? 'warn' : 'good',
      },
      {
        label: 'Key overlap',
        value: jaccardOverlapPct.toFixed(1) + '%',
        tone: jaccardOverlapPct < 50 ? 'warn' : 'good',
      },
      {
        label: 'Left orphans',
        value: unmatchedLeftRows + ' (' + leftOrphanPct.toFixed(1) + '%)',
        tone: leftOrphanPct > 15 ? 'bad' : leftOrphanPct > 0 ? 'warn' : 'good',
      },
      {
        label: 'Recoverable traps',
        value: String(totalRecoverableLeftRows + (leftNulls.length + rightNulls.length)),
        tone: totalRecoverableLeftRows + leftNulls.length + rightNulls.length > 0 ? 'warn' : 'good',
      },
      {
        label: 'Case gate',
        value: gate,
        tone: gate === 'Blocked' ? 'bad' : gate === 'Ready' ? 'good' : 'warn',
      },
    ];

    return {
      summary,
      metrics,
      findings,
      artifact,
      tags: [SPEC.categoryLabel, SPEC.mode, cardinality, joinType],
      case: Object.assign({}, SPEC.case, { gate }),
      join: {
        joinType,
        cardinality,
        leftName: leftUri,
        rightName: rightUri,
        leftFormat: leftTable.format,
        rightFormat: rightTable.format,
        leftHeaders: leftTable.headers,
        rightHeaders: rightTable.headers,
        leftKey,
        rightKey,
        counts: {
          leftRows,
          rightRows,
          leftDistinctKeys: leftMap.size,
          rightDistinctKeys: rightMap.size,
          matchedDistinctKeys,
          matchedLeftRows,
          matchedRightRows,
          innerRows,
          leftJoinRows,
          rightJoinRows,
          fullOuterRows,
          selectedJoinRows,
        },
        fanout: {
          innerMultiplier,
          leftJoinMultiplier,
          rightJoinMultiplier,
          fullOuterMultiplier,
          selectedMultiplier,
          fanoutExtraRows,
          mnKeyCount: mnKeys.length,
          oneToNKeyCount: oneToNKeys.length,
          nToOneKeyCount: nToOneKeys.length,
          explodingKeys,
        },
        overlap: {
          jaccardOverlapPct,
          leftOrphanRows: unmatchedLeftRows,
          leftOrphanPct,
          rightOrphanRows: unmatchedRightRows,
          rightOrphanPct,
          trueOrphanLeftRows,
          trueOrphanRightRows,
          leftOnlyKeys: leftOnlyKeys.slice(0, 20).map((e) => ({ key: e.key, count: e.count, line: e.lines[0] })),
          rightOnlyKeys: rightOnlyKeys.slice(0, 20).map((e) => ({ key: e.key, count: e.count, line: e.lines[0] })),
        },
        hygiene: {
          leftNullRows: leftNulls.length,
          rightNullRows: rightNulls.length,
          sentinelTokens: [...sentinelTokens],
          leftNullExamples: leftNulls.slice(0, 10),
          rightNullExamples: rightNulls.slice(0, 10),
          caseWhitespaceCollisions,
          leadingZeroCollisions,
          recoverableCaseWsLeftRows,
          recoverableLeadZeroLeftRows,
          totalRecoverableLeftRows,
          recoverableRightRows,
          columnCollisions,
        },
      },
    };
  }

  // --- External Format Unpacker & Main Entrypoint ---

  function extractPairPayload(input, options) {
    if (input == null) fail('Provide Left and Right tables (CSV, TSV, or JSONL) before running.');
    const opts = options || {};

    let payload = input;
    if (typeof input === 'string') {
      const trimmed = input.trim();
      if (!trimmed) fail('Provide non-empty Left and Right tables before running.');
      try {
        payload = JSON.parse(trimmed);
      } catch (_) {
        fail('Single-string input must be a JSON pair (`{"before":"...","after":"..."}`) or pass two tables via `{ before, after }` / `analyzeArtifact([left, right])`.');
      }
    }

    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      fail('Join input must be an object containing Left (`before`/`leftCsv`) and Right (`after`/`rightCsv`) tables.');
    }

    // Unwrap sample.json envelope `{ appId, input: { before, after } }`
    if (payload.input && typeof payload.input === 'object' && (payload.appId || payload.expectedMinFindings != null)) {
      payload = payload.input;
    }

    const leftRaw =
      payload.before !== undefined
        ? payload.before
        : payload.leftCsv !== undefined
          ? payload.leftCsv
          : payload.left;
    const rightRaw =
      payload.after !== undefined
        ? payload.after
        : payload.rightCsv !== undefined
          ? payload.rightCsv
          : payload.right;

    if (typeof leftRaw !== 'string' || !leftRaw.trim()) {
      fail('Left table (`before` or `leftCsv`) is required and must not be empty.');
    }
    if (typeof rightRaw !== 'string' || !rightRaw.trim()) {
      fail('Right table (`after` or `rightCsv`) is required and must not be empty.');
    }

    return {
      leftRaw,
      rightRaw,
      leftKey: opts.leftKey || payload.leftKey || null,
      rightKey: opts.rightKey || payload.rightKey || null,
      joinType: opts.joinType || payload.joinType || 'LEFT',
      leftName: opts.leftUri || opts.leftName || payload.leftName || 'left.csv',
      rightName: opts.rightUri || opts.rightName || payload.rightName || 'right.csv',
    };
  }

  function parseExternalFormat(raw, filename) {
    if (raw == null || (typeof raw === 'string' && !raw.trim())) {
      fail('Empty external input provided.');
    }
    if (typeof raw === 'object' && !Array.isArray(raw)) {
      const pair = extractPairPayload(raw, {});
      return {
        kind: 'join-pair-json',
        left: parseTabular(pair.leftRaw, pair.leftName),
        right: parseTabular(pair.rightRaw, pair.rightName),
        leftKey: pair.leftKey,
        rightKey: pair.rightKey,
        joinType: pair.joinType,
      };
    }

    const str = String(raw).trim();
    if (str.startsWith('{') && !String(filename || '').toLowerCase().endsWith('.jsonl')) {
      try {
        const parsed = JSON.parse(str);
        const unwrapped = parsed && parsed.input && parsed.appId ? parsed.input : parsed;
        if (
          unwrapped &&
          typeof unwrapped === 'object' &&
          (unwrapped.before !== undefined || unwrapped.leftCsv !== undefined || unwrapped.left !== undefined) &&
          (unwrapped.after !== undefined || unwrapped.rightCsv !== undefined || unwrapped.right !== undefined)
        ) {
          const pair = extractPairPayload(unwrapped, {});
          return {
            kind: 'join-pair-json',
            left: parseTabular(pair.leftRaw, pair.leftName),
            right: parseTabular(pair.rightRaw, pair.rightName),
            leftKey: pair.leftKey,
            rightKey: pair.rightKey,
            joinType: pair.joinType,
          };
        }
      } catch (_) {
        // Fall through to JSONL / tabular parser
      }
    }

    const table = parseTabular(String(raw), filename);
    return {
      kind: table.format,
      table,
    };
  }

  function runEngine(input, options) {
    const pair = extractPairPayload(input, options);
    const leftTable = parseTabular(pair.leftRaw, pair.leftName);
    const rightTable = parseTabular(pair.rightRaw, pair.rightName);
    return analyzeJoin(leftTable, rightTable, {
      leftKey: pair.leftKey,
      rightKey: pair.rightKey,
      joinType: pair.joinType,
      leftUri: pair.leftName,
      rightUri: pair.rightName,
    });
  }

  // --- SARIF 2.1.0 & Markdown Exporters ---

  function mapFindingToDiagnostic(f, idx, fallbackUri) {
    const sev = String(f.severity || 'medium').toLowerCase();
    return {
      ruleId: f.ruleId || 'JOIN-DBG-' + String(idx + 1).padStart(3, '0'),
      title: f.title || 'Join cardinality finding',
      severity: sev === 'critical' || sev === 'high' || sev === 'error' ? 'error' : sev === 'medium' || sev === 'warning' ? 'warning' : 'note',
      uri: f.uri || fallbackUri || 'left.csv',
      startLine: Number.isInteger(f.startLine) && f.startLine > 0 ? f.startLine : 1,
      message: (f.title ? f.title + ': ' : '') + (f.detail || f.message || ''),
      fixPatch: f.fixPatch || null,
    };
  }

  function toSarif(analysisOrLegacy, sourceUri) {
    const fallbackUri = sourceUri || (analysisOrLegacy && analysisOrLegacy.join && analysisOrLegacy.join.leftName) || 'orders.csv';
    const diagnostics = Array.isArray(analysisOrLegacy && analysisOrLegacy.diagnostics)
      ? analysisOrLegacy.diagnostics
      : (analysisOrLegacy && analysisOrLegacy.findings || []).map((f, idx) => mapFindingToDiagnostic(f, idx, fallbackUri));

    const rulesMap = new Map();
    for (const d of diagnostics) {
      if (!rulesMap.has(d.ruleId)) {
        rulesMap.set(d.ruleId, {
          id: d.ruleId,
          shortDescription: { text: d.title || d.ruleId },
          help: { text: d.fixPatch ? 'Suggested fix:\n' + d.fixPatch : d.message },
        });
      }
    }

    return {
      $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
      version: '2.1.0',
      runs: [
        {
          tool: {
            driver: {
              name: '@navigatorslab/' + TOOL_META.id.toLowerCase() + '-' + TOOL_META.slug,
              version: TOOL_META.version,
              informationUri: 'https://navigatorslab.com/#catalog',
              rules: [...rulesMap.values()],
            },
          },
          results: diagnostics.map((d) => ({
            ruleId: d.ruleId,
            level: d.severity === 'critical' || d.severity === 'error' ? 'error' : d.severity === 'warning' ? 'warning' : 'note',
            message: { text: d.message },
            locations: [
              {
                physicalLocation: {
                  artifactLocation: { uri: d.uri || fallbackUri },
                  region: { startLine: Math.max(1, d.startLine || 1) },
                },
              },
            ],
          })),
        },
      ],
    };
  }

  function toMarkdown(analysisOrLegacy, sourceUri) {
    const fallbackUri = sourceUri || (analysisOrLegacy && analysisOrLegacy.join && analysisOrLegacy.join.leftName) || 'orders.csv';
    const diagnostics = Array.isArray(analysisOrLegacy && analysisOrLegacy.diagnostics)
      ? analysisOrLegacy.diagnostics
      : (analysisOrLegacy && analysisOrLegacy.findings || []).map((f, idx) => mapFindingToDiagnostic(f, idx, fallbackUri));

    const status =
      analysisOrLegacy && analysisOrLegacy.summary && typeof analysisOrLegacy.summary === 'object'
        ? String(analysisOrLegacy.summary.status || 'pass').toUpperCase()
        : diagnostics.some((d) => d.severity === 'error')
          ? 'FAIL'
          : 'PASS';

    const joinMeta =
      (analysisOrLegacy && analysisOrLegacy.join) ||
      (analysisOrLegacy && analysisOrLegacy.legacyResult && analysisOrLegacy.legacyResult.join) ||
      null;

    const headerLines = ['### ' + TOOL_META.id + ' · ' + TOOL_META.title + ' (' + status + ')'];
    if (joinMeta) {
      headerLines.push(
        '- **Cardinality:** `' +
          joinMeta.cardinality +
          '` · **Keys:** `' +
          joinMeta.leftName +
          '.' +
          joinMeta.leftKey +
          '` = `' +
          joinMeta.rightName +
          '.' +
          joinMeta.rightKey +
          '`',
      );
      headerLines.push(
        '- **Predicted Rows:** `INNER ' +
          joinMeta.counts.innerRows +
          '` · `LEFT ' +
          joinMeta.counts.leftJoinRows +
          ' (' +
          joinMeta.fanout.leftJoinMultiplier.toFixed(2) +
          'x)` · `RIGHT ' +
          joinMeta.counts.rightJoinRows +
          '` · `FULL ' +
          joinMeta.counts.fullOuterRows +
          '` · **Jaccard Overlap:** `' +
          joinMeta.overlap.jaccardOverlapPct.toFixed(1) +
          '%`',
      );
    }

    const rows = diagnostics.slice(0, 30).map(
      (d) =>
        '| `' +
        String(d.severity || 'info').toUpperCase() +
        '` | `' +
        d.ruleId +
        '` | `' +
        (d.uri || fallbackUri) +
        ':' +
        (d.startLine || 1) +
        '` | ' +
        String(d.message || '').replace(/\|/g, '\\|') +
        ' |',
    );

    return headerLines
      .concat([
        '',
        '| Severity | Rule | Location | Finding |',
        '| :--- | :--- | :--- | :--- |',
        ...(rows.length ? rows : ['| `PASS` | `-` | `-` | Clean join verified — zero cardinality or key-hygiene hazards detected. |']),
      ])
      .join('\n');
  }

  // --- Dual-Runtime Async Artifact Analyzer ---

  async function readFileEntryText(item) {
    const name = (item && item.name) || 'artifact';
    if (typeof item === 'string') return { name: 'input', text: item };
    if (typeof item.text === 'string') return { name, text: item.text };
    if (item.bytes) return { name, text: new TextDecoder('utf-8').decode(item.bytes) };
    if (item.blob && typeof item.blob.text === 'function') {
      return { name, text: await item.blob.text() };
    }
    fail('Artifact `' + name + '` missing text/bytes/blob.');
  }

  async function analyzeArtifact(files, options) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const list = Array.isArray(files) ? files : [files];
    if (!list.length) fail('Provide two tabular files (.csv/.tsv/.jsonl) or one combined join fixture JSON.');

    const opts = options || {};
    let legacy;

    if (list.length >= 2) {
      const leftFile = await readFileEntryText(list[0]);
      const rightFile = await readFileEntryText(list[1]);
      legacy = runEngine(
        {
          before: leftFile.text,
          after: rightFile.text,
          leftKey: opts.leftKey || null,
          rightKey: opts.rightKey || null,
          joinType: opts.joinType || 'LEFT',
          leftName: leftFile.name,
          rightName: rightFile.name,
        },
        {
          leftUri: leftFile.name,
          rightUri: rightFile.name,
          leftKey: opts.leftKey || null,
          rightKey: opts.rightKey || null,
          joinType: opts.joinType || 'LEFT',
        },
      );
    } else {
      const single = await readFileEntryText(list[0]);
      let parsed;
      try {
        parsed = JSON.parse(single.text);
      } catch (err) {
        fail('Single-file mode requires a combined JSON pair fixture (`{"before":"...","after":"..."}`) — or pass 2 tabular files (`left.csv right.csv`).');
      }
      const unwrapped = parsed && parsed.input && parsed.appId ? parsed.input : parsed;
      legacy = runEngine(unwrapped, {
        leftUri: opts.leftUri || (unwrapped && unwrapped.leftName) || single.name,
        rightUri: opts.rightUri || (unwrapped && unwrapped.rightName) || single.name,
        leftKey: opts.leftKey || (unwrapped && unwrapped.leftKey) || null,
        rightKey: opts.rightKey || (unwrapped && unwrapped.rightKey) || null,
        joinType: opts.joinType || (unwrapped && unwrapped.joinType) || 'LEFT',
      });
    }

    const diagnostics = legacy.findings.map((f, idx) => mapFindingToDiagnostic(f, idx, legacy.join.leftName));
    const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
    const warningCount = diagnostics.filter((d) => d.severity === 'warning').length;
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;

    return {
      summary: {
        status: errorCount > 0 ? 'fail' : 'pass',
        errorCount,
        warningCount,
        noteCount: diagnostics.length - errorCount - warningCount,
        durationMs: Math.round(elapsed),
        text: legacy.summary,
      },
      diagnostics,
      visualModel: {
        filesScanned: list.length,
        cardinality: legacy.join.cardinality,
        joinType: legacy.join.joinType,
        leftKey: legacy.join.leftKey,
        rightKey: legacy.join.rightKey,
        counts: legacy.join.counts,
        fanout: legacy.join.fanout,
        overlap: legacy.join.overlap,
        hygiene: legacy.join.hygiene,
        sqlFix: legacy.artifact,
      },
      legacyResult: legacy,
    };
  }

  return {
    TOOL_META,
    SPEC,
    run: runEngine,
    parseExternalFormat,
    parseTabular,
    analyzeJoin,
    analyzeArtifact,
    toSarif,
    toMarkdown,
    version: TOOL_META.version,
  };
});
