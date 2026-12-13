# Join & Cardinality Debugger (`T153`)

> **Live on NavigatorsLab:** [https://navigatorslab.com/Join-Cardinality-Debugger](https://navigatorslab.com/Join-Cardinality-Debugger) · **GitHub Pages:** [https://kayforkind.github.io/NavigatorsLab-Join-Cardinality-Debugger/](https://kayforkind.github.io/NavigatorsLab-Join-Cardinality-Debugger/) · **Catalog:** [navigatorslab.com/#catalog](https://navigatorslab.com/#catalog)

![Join & Cardinality Debugger](./shot.png)

Air-gapped CSV, TSV & JSONL relational join debugger — maps exact 1:1/1:N/N:1/M:N fan-out multipliers, orphan drop rates, NULL/whitespace/leading-zero traps & generates pre-join deduplication SQL (+4 merged) + SARIF 2.1.0.

---

# T153 · Join & Cardinality Debugger (v3.5.0)

> Wave 2 Elite #6 — Absorbs **+4** catalog tools: `T516` Fanout Finder, `T525` Key Overlap, `T530` Duplicate Key Radar, and `T531` Join Cardinality Preview.

Air-gapped, zero-dependency, strict-CSP (`default-src 'none'`) relational cartography studio that audits CSV, TSV, and JSONL joins locally before warehouse execution silently drops rows or double-counts revenue via M:N Cartesian fan-out.

## Run it

```bash
npm test
npm start
# http://127.0.0.1:5252
```

CLI / CI dual-runtime adapter (from the `500/` root):

```bash
node scripts/run-tool-cli.mjs T153 --sample --sarif --no-fail
node scripts/run-tool-cli.mjs T153 orders.csv payments.csv --md
```

## Capabilities

- **Zero-Dependency Tabular Parser:** RFC-4180 CSV/TSV/semicolon-SV state machine (quoted commas, escaped `""`, embedded newlines, preserved trailing spaces) plus newline-delimited JSONL.
- **Exact 4-Join Cardinality Engine:** Classifies `1:1`, `1:N`, `N:1`, and `M:N`, computes exact `INNER`, `LEFT`, `RIGHT`, and `FULL OUTER` row counts, fan-out multipliers, and Jaccard key overlap %.
- **Key-Hygiene Recovery:** Isolates `NULL`/blank/sentinel keys (`""`, `NULL`, `N/A`, `NaN`, `None`), trailing/leading whitespace (`"CUST-104 "` vs `"CUST-104"`), case drift (`"cust-105"` vs `"CUST-105"`), leading-zero / float coercion (`"00421"` vs `"421"`), and non-key column shadowing.
- **7 Deterministic SARIF 2.1.0 Rules:** `JOIN-DBG-001` through `JOIN-DBG-007`.
- **Pre-Join Dedupe SQL Generator:** Emits ready-to-run DuckDB / Snowflake / PostgreSQL `QUALIFY ROW_NUMBER()`, key normalization, NULL filtering, and explicit column aliasing SQL.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Strict-CSP Relational Cartography Studio shell |
| `styles.css` | Deep Indigo Drafting theme with responsive 0px-overflow layout |
| `app.js` | Zero-`innerHTML` DOM + SVG cardinality flow workbench |
| `logic.js` | UMD v3.5.0 parser, hash-join engine, SQL generator, SARIF 2.1.0 & Markdown exporters |
| `sample.json` | Defective `orders.csv` × `payments.csv` M:N & key-hygiene fixture |
| `test.cjs` | Comprehensive Node `node:test` verification suite |
| `server.cjs` | Zero-dependency local HTTP server (`127.0.0.1:5252`) |
| `package.json` | Package metadata and test/start scripts |


## License

MIT © NavigatorsLab
