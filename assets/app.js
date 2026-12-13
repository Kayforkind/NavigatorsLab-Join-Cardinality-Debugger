/* T153 Join & Cardinality Debugger — Strict-CSP Pure DOM + SVG UI (zero HTML injection, zero inline style mutations, zero network calls) */
(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const Tool = window.Tool;
  const spec = Tool.SPEC;

  const deck = document.getElementById('input-deck');
  const presetBar = document.getElementById('preset-bar');
  const leftDropzone = document.getElementById('left-dropzone');
  const rightDropzone = document.getElementById('right-dropzone');
  const leftInput = document.getElementById('left-input');
  const rightInput = document.getElementById('right-input');
  const leftNamePill = document.getElementById('left-name-pill');
  const rightNamePill = document.getElementById('right-name-pill');
  const leftMetaPill = document.getElementById('left-meta-pill');
  const rightMetaPill = document.getElementById('right-meta-pill');
  const leftFileInput = document.getElementById('left-file-input');
  const rightFileInput = document.getElementById('right-file-input');
  const leftUploadBtn = document.getElementById('left-upload-btn');
  const rightUploadBtn = document.getElementById('right-upload-btn');
  const leftKeySelect = document.getElementById('left-key-select');
  const rightKeySelect = document.getElementById('right-key-select');
  const joinTypeSelect = document.getElementById('join-type-select');
  const runBtn = document.getElementById('run-btn');
  const loadSampleBtn = document.getElementById('load-sample');
  const downloadFixtureBtn = document.getElementById('download-fixture');
  const clearBtn = document.getElementById('clear-btn');
  const statusEl = document.getElementById('status');
  const resultStage = document.getElementById('result-stage');

  let activePresetId = spec.presets[0].id;
  let leftFileName = spec.presets[0].leftName;
  let rightFileName = spec.presets[0].rightName;
  let lastResult = null;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function svgEl(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const key of Object.keys(attrs)) {
        node.setAttribute(key, String(attrs[key]));
      }
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function emitTelemetry(ev, sz, sev, dur) {
    try {
      window.dispatchEvent(
        new CustomEvent('nl:telemetry', {
          detail: {
            v: 1,
            tool: 'T153',
            ev,
            sz: sz || 'na',
            sev: sev || 'na',
            dur: dur || 'na',
          },
        }),
      );
    } catch (_) {
      // Ignore if CustomEvent is unavailable
    }
  }

  function sizeBucket(bytes) {
    if (bytes < 100 * 1024) return 'xs';
    if (bytes < 1024 * 1024) return 'sm';
    if (bytes < 10 * 1024 * 1024) return 'md';
    return 'lg';
  }

  function durBucket(ms) {
    if (ms < 50) return 'fast';
    if (ms <= 250) return 'ok';
    return 'slow';
  }

  function setStatus(msg, tone) {
    statusEl.textContent = msg;
    statusEl.dataset.tone = tone || 'neutral';
  }

  function downloadBlob(filename, content, mime) {
    const blob = new Blob([content], { type: mime || 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.className = 'sr-copy-buffer';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch (_) {
      // ignore
    }
    ta.remove();
  }

  function copyText(text, btn, doneLabel) {
    const original = btn.textContent;
    const finish = () => {
      btn.textContent = doneLabel || 'Copied ✓';
      setTimeout(() => {
        btn.textContent = original;
      }, 1400);
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(finish, () => {
        fallbackCopy(text);
        finish();
      });
    } else {
      fallbackCopy(text);
      finish();
    }
  }

  function populateSelect(selectEl, headers, preferred) {
    const previous = selectEl.value;
    selectEl.replaceChildren();
    const autoOpt = el('option', null, 'Auto-detect key');
    autoOpt.value = 'auto';
    selectEl.appendChild(autoOpt);

    for (const h of headers) {
      const opt = el('option', null, h);
      opt.value = h;
      selectEl.appendChild(opt);
    }

    if (preferred && headers.includes(preferred)) {
      selectEl.value = preferred;
    } else if (previous && headers.includes(previous)) {
      selectEl.value = previous;
    } else {
      selectEl.value = 'auto';
    }
  }

  function syncTableMetadata(preferredLeftKey, preferredRightKey) {
    leftNamePill.textContent = leftFileName;
    rightNamePill.textContent = rightFileName;

    let leftHeaders = [];
    let rightHeaders = [];

    try {
      const parsedL = Tool.parseTabular(leftInput.value, leftFileName);
      leftHeaders = parsedL.headers;
      leftMetaPill.textContent =
        parsedL.format.toUpperCase() + ' · ' + parsedL.rowCount + ' rows · ' + parsedL.headers.length + ' cols';
    } catch (_) {
      const linesL = leftInput.value.trim() ? leftInput.value.trim().split(/\r?\n/).length : 0;
      leftMetaPill.textContent = linesL ? linesL + ' raw lines' : 'Empty';
    }

    try {
      const parsedR = Tool.parseTabular(rightInput.value, rightFileName);
      rightHeaders = parsedR.headers;
      rightMetaPill.textContent =
        parsedR.format.toUpperCase() + ' · ' + parsedR.rowCount + ' rows · ' + parsedR.headers.length + ' cols';
    } catch (_) {
      const linesR = rightInput.value.trim() ? rightInput.value.trim().split(/\r?\n/).length : 0;
      rightMetaPill.textContent = linesR ? linesR + ' raw lines' : 'Empty';
    }

    populateSelect(leftKeySelect, leftHeaders, preferredLeftKey);
    populateSelect(rightKeySelect, rightHeaders, preferredRightKey);
  }

  function renderPresetBar() {
    presetBar.replaceChildren();
    for (const preset of spec.presets) {
      const btn = el(
        'button',
        'preset-btn' + (activePresetId === preset.id ? ' is-active' : ''),
        preset.label,
      );
      btn.type = 'button';
      btn.addEventListener('click', () => loadPreset(preset, 'sample_run'));
      presetBar.appendChild(btn);
    }
  }

  function loadPreset(preset, telemetryEv) {
    activePresetId = preset.id;
    leftFileName = preset.leftName || 'left.csv';
    rightFileName = preset.rightName || 'right.csv';
    leftInput.value = preset.input.before;
    rightInput.value = preset.input.after;
    joinTypeSelect.value = preset.input.joinType || 'LEFT';
    syncTableMetadata(preset.input.leftKey, preset.input.rightKey);
    renderPresetBar();
    runAnalysis(telemetryEv || 'sample_run');
  }

  // --- Interactive SVG Cardinality Flow / Fan-Out Diagram ---

  function buildCardinalitySvg(join) {
    const counts = join.counts;
    const fanout = join.fanout;
    const overlap = join.overlap;
    const hygiene = join.hygiene;

    const svg = svgEl('svg', {
      class: 'cardinality-svg',
      viewBox: '0 0 920 292',
      role: 'img',
      'aria-label':
        'Join cardinality flow diagram: ' +
        join.cardinality +
        ' ' +
        join.joinType +
        ' JOIN producing ' +
        counts.selectedJoinRows +
        ' output rows',
    });

    // Subtle blueprint frame & crosshairs
    svg.appendChild(
      svgEl('rect', {
        x: 2,
        y: 2,
        width: 916,
        height: 288,
        rx: 12,
        fill: '#080e1f',
        stroke: '#1e2c52',
        'stroke-width': 1.2,
      }),
    );

    const barTop = 54;
    const barHeight = 178;
    const leftX = 24;
    const leftW = 194;
    const rightX = 702;
    const rightW = 194;
    const midX = 316;
    const midW = 288;

    const lTotal = Math.max(1, counts.leftRows);
    const rTotal = Math.max(1, counts.rightRows);

    const lSegs = [
      { label: 'Matched', count: counts.matchedLeftRows, fill: '#2dd4bf', stroke: '#14b8a6' },
      { label: 'Recoverable', count: hygiene.totalRecoverableLeftRows, fill: '#fbbf24', stroke: '#d97706' },
      { label: 'NULL/Sentinel', count: hygiene.leftNullRows, fill: '#fb7185', stroke: '#e11d48' },
      { label: 'Orphans', count: overlap.trueOrphanLeftRows, fill: '#475569', stroke: '#64748b' },
    ];

    const rSegs = [
      { label: 'Matched', count: counts.matchedRightRows, fill: '#2dd4bf', stroke: '#14b8a6' },
      { label: 'Recoverable', count: hygiene.recoverableRightRows, fill: '#fbbf24', stroke: '#d97706' },
      { label: 'NULL/Sentinel', count: hygiene.rightNullRows, fill: '#fb7185', stroke: '#e11d48' },
      { label: 'Orphans', count: overlap.trueOrphanRightRows, fill: '#475569', stroke: '#64748b' },
    ];

    function layoutSegments(segs, total, top, height) {
      const active = segs.filter((s) => s.count > 0);
      if (!active.length) return [];
      const minH = 22;
      const rawHeights = active.map((s) => Math.max(minH, (s.count / total) * height));
      const sumRaw = rawHeights.reduce((a, b) => a + b, 0);
      const scale = height / sumRaw;
      let cursor = top;
      return active.map((s, idx) => {
        const h = rawHeights[idx] * scale;
        const box = {
          label: s.label,
          count: s.count,
          fill: s.fill,
          stroke: s.stroke,
          y: cursor,
          h,
          cy: cursor + h / 2,
        };
        cursor += h;
        return box;
      });
    }

    const laidLeft = layoutSegments(lSegs, lTotal, barTop, barHeight);
    const laidRight = layoutSegments(rSegs, rTotal, barTop, barHeight);

    const leftMatchedBox = laidLeft.find((s) => s.label === 'Matched');
    const rightMatchedBox = laidRight.find((s) => s.label === 'Matched');

    // Column titles
    svg.appendChild(svgEl('text', { x: leftX, y: 26, class: 'svg-label-bright' }, 'LEFT · ' + join.leftName.slice(0, 22)));
    svg.appendChild(
      svgEl(
        'text',
        { x: leftX, y: 42, class: 'svg-label-muted' },
        counts.leftRows + ' rows · key: ' + join.leftKey,
      ),
    );

    svg.appendChild(svgEl('text', { x: rightX, y: 26, class: 'svg-label-bright' }, 'RIGHT · ' + join.rightName.slice(0, 22)));
    svg.appendChild(
      svgEl(
        'text',
        { x: rightX, y: 42, class: 'svg-label-muted' },
        counts.rightRows + ' rows · key: ' + join.rightKey,
      ),
    );

    // Connecting Sankey Flow Ribbons (drawn underneath boxes)
    const isFanout = join.cardinality === 'M:N' || fanout.fanoutExtraRows > 0;
    const kernelAccent = join.cardinality === 'M:N' ? '#e879f9' : join.cardinality === '1:N' ? '#fbbf24' : '#2dd4bf';

    if (leftMatchedBox) {
      const y1 = leftMatchedBox.y + 4;
      const y2 = leftMatchedBox.y + leftMatchedBox.h - 4;
      const kTop = 86;
      const kBot = 160;
      const d =
        'M ' +
        (leftX + leftW) +
        ' ' +
        y1 +
        ' C ' +
        (leftX + leftW + 58) +
        ' ' +
        y1 +
        ', ' +
        (midX - 58) +
        ' ' +
        kTop +
        ', ' +
        midX +
        ' ' +
        kTop +
        ' L ' +
        midX +
        ' ' +
        kBot +
        ' C ' +
        (midX - 58) +
        ' ' +
        kBot +
        ', ' +
        (leftX + leftW + 58) +
        ' ' +
        y2 +
        ', ' +
        (leftX + leftW) +
        ' ' +
        y2 +
        ' Z';
      svg.appendChild(
        svgEl('path', {
          d,
          fill: isFanout ? '#e879f9' : '#2dd4bf',
          'fill-opacity': isFanout ? '0.22' : '0.24',
          stroke: isFanout ? '#e879f9' : '#2dd4bf',
          'stroke-width': 1.4,
        }),
      );
    }

    if (rightMatchedBox) {
      const y1 = rightMatchedBox.y + 4;
      const y2 = rightMatchedBox.y + rightMatchedBox.h - 4;
      const kTop = 86;
      const kBot = 160;
      const d =
        'M ' +
        (midX + midW) +
        ' ' +
        kTop +
        ' C ' +
        (midX + midW + 58) +
        ' ' +
        kTop +
        ', ' +
        (rightX - 58) +
        ' ' +
        y1 +
        ', ' +
        rightX +
        ' ' +
        y1 +
        ' L ' +
        rightX +
        ' ' +
        y2 +
        ' C ' +
        (rightX - 58) +
        ' ' +
        y2 +
        ', ' +
        (midX + midW + 58) +
        ' ' +
        kBot +
        ', ' +
        (midX + midW) +
        ' ' +
        kBot +
        ' Z';
      svg.appendChild(
        svgEl('path', {
          d,
          fill: isFanout ? '#e879f9' : '#2dd4bf',
          'fill-opacity': isFanout ? '0.22' : '0.24',
          stroke: isFanout ? '#e879f9' : '#2dd4bf',
          'stroke-width': 1.4,
        }),
      );
    }

    // Diverging magenta fan-out filaments when M:N or lookup duplication occurs
    if (isFanout && leftMatchedBox && rightMatchedBox) {
      const offsets = [-22, 0, 22];
      for (const dy of offsets) {
        svg.appendChild(
          svgEl('path', {
            d:
              'M ' +
              (leftX + leftW) +
              ' ' +
              leftMatchedBox.cy +
              ' C ' +
              (leftX + leftW + 46) +
              ' ' +
              leftMatchedBox.cy +
              ', ' +
              (midX - 42) +
              ' ' +
              (123 + dy) +
              ', ' +
              midX +
              ' ' +
              (123 + dy),
            fill: 'none',
            stroke: '#e879f9',
            'stroke-width': 1.5,
            'stroke-dasharray': '5 3',
          }),
        );
        svg.appendChild(
          svgEl('path', {
            d:
              'M ' +
              (midX + midW) +
              ' ' +
              (123 + dy) +
              ' C ' +
              (midX + midW + 42) +
              ' ' +
              (123 + dy) +
              ', ' +
              (rightX - 46) +
              ' ' +
              rightMatchedBox.cy +
              ', ' +
              rightX +
              ' ' +
              rightMatchedBox.cy,
            fill: 'none',
            stroke: '#e879f9',
            'stroke-width': 1.5,
            'stroke-dasharray': '5 3',
          }),
        );
      }
    }

    // Dashed paths for Recoverable / NULL / Orphan left rows
    for (const seg of laidLeft) {
      if (seg.label === 'Matched') continue;
      const targetY = Math.min(252, seg.cy + 14);
      svg.appendChild(
        svgEl('path', {
          d:
            'M ' +
            (leftX + leftW) +
            ' ' +
            seg.cy +
            ' C ' +
            (leftX + leftW + 48) +
            ' ' +
            seg.cy +
            ', ' +
            (midX - 44) +
            ' ' +
            targetY +
            ', ' +
            (midX - 10) +
            ' ' +
            targetY,
          fill: 'none',
          stroke: seg.fill,
          'stroke-width': 1.4,
          'stroke-dasharray': '4 3',
        }),
      );
    }

    // Draw Left stacked bar container & segments
    svg.appendChild(
      svgEl('rect', {
        x: leftX,
        y: barTop,
        width: leftW,
        height: barHeight,
        rx: 8,
        fill: '#0f172e',
        stroke: '#33487d',
        'stroke-width': 1.4,
      }),
    );
    for (const seg of laidLeft) {
      svg.appendChild(
        svgEl('rect', {
          x: leftX + 2,
          y: seg.y + 1,
          width: leftW - 4,
          height: Math.max(4, seg.h - 2),
          rx: 5,
          fill: seg.fill,
          'fill-opacity': '0.24',
          stroke: seg.stroke,
          'stroke-width': 1.2,
        }),
      );
      svg.appendChild(
        svgEl(
          'text',
          { x: leftX + 10, y: seg.cy + 4, class: 'svg-label-small' },
          seg.label + ': ' + seg.count,
        ),
      );
    }

    // Draw Right stacked bar container & segments
    svg.appendChild(
      svgEl('rect', {
        x: rightX,
        y: barTop,
        width: rightW,
        height: barHeight,
        rx: 8,
        fill: '#0f172e',
        stroke: '#2b5863',
        'stroke-width': 1.4,
      }),
    );
    for (const seg of laidRight) {
      svg.appendChild(
        svgEl('rect', {
          x: rightX + 2,
          y: seg.y + 1,
          width: rightW - 4,
          height: Math.max(4, seg.h - 2),
          rx: 5,
          fill: seg.fill,
          'fill-opacity': '0.24',
          stroke: seg.stroke,
          'stroke-width': 1.2,
        }),
      );
      svg.appendChild(
        svgEl(
          'text',
          { x: rightX + 10, y: seg.cy + 4, class: 'svg-label-small' },
          seg.label + ': ' + seg.count,
        ),
      );
    }

    // Center Join Kernel Box
    svg.appendChild(
      svgEl('rect', {
        x: midX,
        y: 54,
        width: midW,
        height: 178,
        rx: 12,
        fill: '#111b36',
        stroke: kernelAccent,
        'stroke-width': 2,
      }),
    );

    const cardTitleClass =
      join.cardinality === 'M:N'
        ? 'svg-badge-magenta'
        : join.cardinality === '1:N'
          ? 'svg-badge-gold'
          : 'svg-badge-mint';
    const cardLabel =
      join.cardinality === 'M:N'
        ? 'M:N FAN-OUT EXPLOSION'
        : join.cardinality === '1:N'
          ? '1:N LOOKUP DUPLICATION'
          : join.cardinality === 'N:1'
            ? 'N:1 MANY-TO-ONE JOIN'
            : '1:1 CLEAN PRIMARY JOIN';

    svg.appendChild(svgEl('text', { x: midX + midW / 2, y: 82, 'text-anchor': 'middle', class: cardTitleClass }, cardLabel));
    svg.appendChild(
      svgEl(
        'text',
        { x: midX + midW / 2, y: 103, 'text-anchor': 'middle', class: 'svg-label-muted' },
        join.joinType + ' JOIN · ' + counts.matchedDistinctKeys + ' matched distinct keys',
      ),
    );

    // Output Row Count Badge inside center kernel
    svg.appendChild(
      svgEl('rect', {
        x: midX + 14,
        y: 118,
        width: midW - 28,
        height: 46,
        rx: 9,
        fill: '#080e1f',
        stroke: kernelAccent,
        'stroke-width': 1.4,
      }),
    );
    svg.appendChild(
      svgEl(
        'text',
        { x: midX + midW / 2, y: 138, 'text-anchor': 'middle', class: 'svg-label-bright' },
        counts.selectedJoinRows + ' OUTPUT ROWS',
      ),
    );
    svg.appendChild(
      svgEl(
        'text',
        { x: midX + midW / 2, y: 155, 'text-anchor': 'middle', class: 'svg-label-muted' },
        fanout.selectedMultiplier.toFixed(2) + 'x mult · ' + overlap.jaccardOverlapPct.toFixed(1) + '% Jaccard',
      ),
    );

    svg.appendChild(
      svgEl(
        'text',
        { x: midX + midW / 2, y: 187, 'text-anchor': 'middle', class: 'svg-label-small' },
        'INNER ' + counts.innerRows + ' · LEFT ' + counts.leftJoinRows + ' · RIGHT ' + counts.rightJoinRows,
      ),
    );
    svg.appendChild(
      svgEl(
        'text',
        { x: midX + midW / 2, y: 205, 'text-anchor': 'middle', class: 'svg-label-small' },
        'FULL ' + counts.fullOuterRows + ' · Extra Fan-Out: +' + fanout.fanoutExtraRows + ' rows',
      ),
    );

    // Footer status strip inside SVG
    svg.appendChild(
      svgEl(
        'text',
        { x: 460, y: 266, 'text-anchor': 'middle', class: 'svg-label-muted' },
        'Unmatched Left: ' +
          overlap.leftOrphanRows +
          ' (' +
          overlap.leftOrphanPct.toFixed(1) +
          '%) · Unmatched Right: ' +
          overlap.rightOrphanRows +
          ' (' +
          overlap.rightOrphanPct.toFixed(1) +
          '%) · Recoverable Hygiene Matches: ' +
          hygiene.totalRecoverableLeftRows +
          ' left rows',
      ),
    );

    return svg;
  }

  // --- Result Rendering ---

  function renderResults(res) {
    resultStage.replaceChildren();
    const join = res.join;
    const counts = join.counts;
    const fanout = join.fanout;
    const hygiene = join.hygiene;

    // 1. KPI Strip
    const kpiGrid = el('div', 'kpi-grid');
    const kpis = [
      {
        label: 'Cardinality',
        value: join.cardinality,
        tone: join.cardinality === 'M:N' ? 'magenta' : join.cardinality === '1:N' ? 'warn' : 'good',
      },
      {
        label: join.joinType + ' Output',
        value: counts.selectedJoinRows + ' (' + fanout.selectedMultiplier.toFixed(2) + '×)',
        tone: fanout.selectedMultiplier > 1.05 ? 'magenta' : 'good',
      },
      {
        label: 'INNER Rows',
        value: counts.innerRows + ' (' + fanout.innerMultiplier.toFixed(2) + '×)',
        tone: fanout.innerMultiplier > 1.05 ? 'warn' : counts.innerRows === 0 ? 'bad' : 'good',
      },
      {
        label: 'Jaccard Overlap',
        value: join.overlap.jaccardOverlapPct.toFixed(1) + '%',
        tone: join.overlap.jaccardOverlapPct < 50 ? 'warn' : 'good',
      },
      {
        label: 'Recoverable Traps',
        value: String(hygiene.totalRecoverableLeftRows) + ' rows',
        tone: hygiene.totalRecoverableLeftRows > 0 ? 'warn' : 'good',
      },
      {
        label: 'Case Gate',
        value: res.case.gate,
        tone: res.case.gate === 'Blocked' ? 'bad' : res.case.gate === 'Ready' ? 'good' : 'warn',
      },
    ];

    for (const k of kpis) {
      const card = el('div', 'kpi-card');
      card.dataset.tone = k.tone;
      card.append(el('span', 'kpi-label', k.label), el('strong', 'kpi-value', k.value));
      kpiGrid.appendChild(card);
    }
    resultStage.appendChild(kpiGrid);

    // 2. Interactive 4-Join Mode Forecast Bar
    const modeBar = el('div', 'join-matrix-bar');
    const modes = [
      { id: 'INNER', label: 'INNER JOIN', rows: counts.innerRows, mult: fanout.innerMultiplier },
      { id: 'LEFT', label: 'LEFT JOIN', rows: counts.leftJoinRows, mult: fanout.leftJoinMultiplier },
      { id: 'RIGHT', label: 'RIGHT JOIN', rows: counts.rightJoinRows, mult: fanout.rightJoinMultiplier },
      { id: 'FULL', label: 'FULL OUTER JOIN', rows: counts.fullOuterRows, mult: fanout.fullOuterMultiplier },
    ];
    for (const m of modes) {
      const btn = el('button', 'join-mode-card' + (join.joinType === m.id ? ' is-selected' : ''));
      btn.type = 'button';
      const multEl = el(
        'span',
        'join-mode-mult' + (m.mult > 1.05 ? ' is-fanout' : ''),
        m.mult.toFixed(2) + '× baseline' + (m.mult > 1.05 ? ' · FAN-OUT' : ''),
      );
      btn.append(el('span', 'join-mode-name', m.label), el('strong', 'join-mode-rows', m.rows + ' rows'), multEl);
      btn.addEventListener('click', () => {
        joinTypeSelect.value = m.id;
        runAnalysis('real_drop');
      });
      modeBar.appendChild(btn);
    }
    resultStage.appendChild(modeBar);

    // 3. Interactive SVG Cardinality Flow / Fan-Out Diagram Panel
    const flowPanel = el('section', 'stage-panel');
    const flowHead = el('div', 'stage-head');
    flowHead.append(
      el('div', null, ''),
      el('span', 'pill ' + (join.cardinality === 'M:N' ? 'pill-mn' : join.cardinality === '1:N' ? 'pill-high' : 'pill-good'), join.cardinality + ' · ' + join.leftKey + ' = ' + join.rightKey),
    );
    flowHead.firstChild.append(
      el('p', 'eyebrow', 'T531 Join Cardinality Preview & T516 Fanout Flow'),
      el('h3', null, 'Cardinality Flow & Row Explosion Diagram'),
    );

    const svgWrap = el('div', 'flow-svg-wrap');
    svgWrap.appendChild(buildCardinalitySvg(join));

    const legend = el('div', 'flow-legend');
    const legendEntries = [
      ['swatch-mint', 'Exact Matched Rows'],
      ['swatch-magenta', 'M:N Fan-Out Multiplication'],
      ['swatch-gold', 'Recoverable Whitespace / Case / Leading-Zero Traps'],
      ['swatch-crimson', 'NULL / Blank / Sentinel Keys'],
      ['swatch-indigo', 'True Unmatched Orphans'],
    ];
    for (const [sw, txt] of legendEntries) {
      const item = el('span', 'legend-item');
      item.append(el('span', 'legend-swatch ' + sw), document.createTextNode(txt));
      legend.appendChild(item);
    }

    flowPanel.append(flowHead, svgWrap, legend);
    resultStage.appendChild(flowPanel);

    // 4. Two-Column Diagnostics Tables: Exploding Keys & Key-Hygiene Collisions
    const tablesGrid = el('div', 'tables-grid');

    // Table A: Exploding & Duplicate Keys
    const expPanel = el('section', 'stage-panel');
    const expHead = el('div', 'stage-head');
    const expHeadLeft = el('div');
    expHeadLeft.append(
      el('p', 'eyebrow', 'T516 Fanout Finder · T530 Duplicate Key Radar'),
      el('h3', null, 'Top Exploding & Duplicate Keys'),
    );
    expHead.append(
      expHeadLeft,
      el('span', 'pill ' + (fanout.mnKeyCount > 0 ? 'pill-mn' : fanout.oneToNKeyCount > 0 ? 'pill-high' : 'pill-good'), fanout.explodingKeys.length + ' key(s)'),
    );

    const expScroll = el('div', 'table-scroll');
    if (fanout.explodingKeys.length === 0) {
      expScroll.appendChild(el('div', 'empty-table-note', '✓ Zero duplicate or exploding join keys detected (strict 1:1 uniqueness).'));
    } else {
      const tbl = el('table', 'data-table');
      const thead = el('thead');
      const hr = el('tr');
      for (const col of ['Join Key', 'Pattern', 'Left × Right', 'Output', 'Inflation', 'Line']) {
        hr.appendChild(el('th', null, col));
      }
      thead.appendChild(hr);
      const tbody = el('tbody');
      for (const k of fanout.explodingKeys) {
        const tr = el('tr');
        const patClass = k.pattern === 'M:N' ? 'pill-mn' : k.pattern === '1:N' ? 'pill-high' : 'pill-indigo';
        const patCell = el('td');
        patCell.appendChild(el('span', 'pill ' + patClass, k.pattern));
        tr.append(
          el('td', null, k.key),
          patCell,
          el('td', null, k.leftCount + ' × ' + k.rightCount),
          el('td', null, k.outputRows + ' rows'),
          el('td', null, k.extraRows > 0 ? '+' + k.extraRows + ' rows' : '0'),
          el('td', null, 'L' + k.leftLine + ' / R' + k.rightLine),
        );
        tbody.appendChild(tr);
      }
      tbl.append(thead, tbody);
      expScroll.appendChild(tbl);
    }
    expPanel.append(expHead, expScroll);

    // Table B: Key-Hygiene Collisions & Traps
    const hygPanel = el('section', 'stage-panel');
    const hygHead = el('div', 'stage-head');
    const hygHeadLeft = el('div');
    hygHeadLeft.append(
      el('p', 'eyebrow', 'T525 Key Overlap & Key-Hygiene Recovery'),
      el('h3', null, 'Recoverable Key Traps & Schema Collisions'),
    );

    const trapRows = [];
    for (const c of hygiene.caseWhitespaceCollisions) {
      trapRows.push({
        type: c.reason === 'whitespace' ? 'Whitespace' : c.reason === 'case' ? 'Case Drift' : 'Space+Case',
        pillClass: 'pill-high',
        leftVal: JSON.stringify(c.leftKey),
        rightVal: JSON.stringify(c.rightKey),
        impact: '+' + c.recoverableRows + ' row(s)',
        fix: 'TRIM(LOWER())',
      });
    }
    for (const c of hygiene.leadingZeroCollisions) {
      trapRows.push({
        type: c.reason === 'leading-zero' ? 'Leading-Zero' : 'Float (.0)',
        pillClass: 'pill-high',
        leftVal: JSON.stringify(c.leftKey),
        rightVal: JSON.stringify(c.rightKey),
        impact: '+' + c.recoverableRows + ' row(s)',
        fix: 'LPAD / LTRIM(0)',
      });
    }
    if (hygiene.leftNullRows > 0 || hygiene.rightNullRows > 0) {
      trapRows.push({
        type: 'NULL / Sentinel',
        pillClass: 'pill-crimson',
        leftVal: hygiene.leftNullRows + ' left row(s)',
        rightVal: hygiene.rightNullRows + ' right row(s)',
        impact: hygiene.sentinelTokens.slice(0, 3).join(', '),
        fix: 'WHERE IS NOT NULL',
      });
    }
    for (const col of hygiene.columnCollisions) {
      trapRows.push({
        type: 'Col Shadow',
        pillClass: 'pill-indigo',
        leftVal: 'l.' + col,
        rightVal: 'r.' + col,
        impact: 'Ambiguous SELECT *',
        fix: 'Explicit AS alias',
      });
    }

    hygHead.append(
      hygHeadLeft,
      el('span', 'pill ' + (trapRows.length > 0 ? 'pill-high' : 'pill-good'), trapRows.length + ' trap(s)'),
    );

    const hygScroll = el('div', 'table-scroll');
    if (trapRows.length === 0) {
      hygScroll.appendChild(el('div', 'empty-table-note', '✓ Zero whitespace, case, leading-zero, NULL sentinel, or column shadowing traps detected.'));
    } else {
      const tbl = el('table', 'data-table');
      const thead = el('thead');
      const hr = el('tr');
      for (const col of ['Trap Type', 'Left Value', 'Right Value', 'Impact', 'SQL Fix']) {
        hr.appendChild(el('th', null, col));
      }
      thead.appendChild(hr);
      const tbody = el('tbody');
      for (const t of trapRows) {
        const tr = el('tr');
        const typeTd = el('td');
        typeTd.appendChild(el('span', 'pill ' + t.pillClass, t.type));
        tr.append(
          typeTd,
          el('td', null, t.leftVal),
          el('td', null, t.rightVal),
          el('td', null, t.impact),
          el('td', null, t.fix),
        );
        tbody.appendChild(tr);
      }
      tbl.append(thead, tbody);
      hygScroll.appendChild(tbl);
    }
    hygPanel.append(hygHead, hygScroll);

    tablesGrid.append(expPanel, hygPanel);
    resultStage.appendChild(tablesGrid);

    // 5. Pre-Join SQL Sanity & Dedupe Query Panel
    const sqlPanel = el('section', 'stage-panel');
    const sqlHead = el('div', 'stage-head');
    const sqlHeadLeft = el('div');
    sqlHeadLeft.append(
      el('p', 'eyebrow', 'PostgreSQL / DuckDB / Snowflake Remediation'),
      el('h3', null, 'Pre-Join SQL Sanity & Dedupe Query'),
    );
    const sqlActions = el('div', 'stage-actions');
    const copySqlBtn = el('button', 'btn btn-primary', 'Copy SQL Fix');
    copySqlBtn.type = 'button';
    copySqlBtn.addEventListener('click', () => {
      copyText(res.artifact, copySqlBtn, 'SQL Copied ✓');
      emitTelemetry('copy_sql', sizeBucket(res.artifact.length), 'na', 'fast');
    });
    const dlSqlBtn = el('button', 'btn btn-quiet', 'Download .sql ↓');
    dlSqlBtn.type = 'button';
    dlSqlBtn.addEventListener('click', () => {
      downloadBlob('t153-prejoin-dedupe.sql', res.artifact, 'text/plain');
      emitTelemetry('export_sql', sizeBucket(res.artifact.length), 'na', 'fast');
    });
    sqlActions.append(copySqlBtn, dlSqlBtn);
    sqlHead.append(sqlHeadLeft, sqlActions);
    sqlPanel.append(sqlHead, el('pre', 'code-block', res.artifact));
    resultStage.appendChild(sqlPanel);

    // 6. Findings Ledger + SARIF / PR Markdown / JSON Receipt Exports
    const ledgerPanel = el('section', 'stage-panel');
    const ledgerHead = el('div', 'stage-head');
    const ledgerHeadLeft = el('div');
    ledgerHeadLeft.append(
      el('p', 'eyebrow', '7 Deterministic SARIF 2.1.0 Rules (JOIN-DBG-001 .. 007)'),
      el('h3', null, 'Findings Ledger (' + res.findings.length + ')'),
    );

    const exportActions = el('div', 'stage-actions');
    const sarifBtn = el('button', 'btn btn-quiet', 'Export SARIF 2.1.0 ↓');
    sarifBtn.type = 'button';
    sarifBtn.addEventListener('click', () => {
      const sarif = Tool.toSarif(res, join.leftName);
      downloadBlob('t153-join-debugger.sarif.json', JSON.stringify(sarif, null, 2), 'application/sarif+json');
      emitTelemetry('export_sarif', 'xs', res.findings.length ? 'findings' : 'clean', 'fast');
    });

    const mdBtn = el('button', 'btn btn-quiet', 'Copy PR Markdown');
    mdBtn.type = 'button';
    mdBtn.addEventListener('click', () => {
      const md = Tool.toMarkdown(res, join.leftName);
      copyText(md, mdBtn, 'Markdown Copied ✓');
      emitTelemetry('copy_md', 'xs', res.findings.length ? 'findings' : 'clean', 'fast');
    });

    const receiptBtn = el('button', 'btn btn-quiet', 'Export JSON Receipt ↓');
    receiptBtn.type = 'button';
    receiptBtn.addEventListener('click', () => {
      const receipt = {
        tool: Tool.TOOL_META,
        generatedAt: new Date().toISOString(),
        case: res.case,
        summary: res.summary,
        metrics: res.metrics,
        join: res.join,
        findings: res.findings,
        sqlRemediation: res.artifact,
      };
      downloadBlob('t153-join-debugger-receipt.json', JSON.stringify(receipt, null, 2), 'application/json');
      emitTelemetry('export_json', 'xs', res.findings.length ? 'findings' : 'clean', 'fast');
    });

    exportActions.append(sarifBtn, mdBtn, receiptBtn);
    ledgerHead.append(ledgerHeadLeft, exportActions);

    const findingsList = el('div', 'findings-list');
    if (res.findings.length === 0) {
      findingsList.appendChild(
        el(
          'div',
          'clean-banner',
          '✓ Case CASE-T153 · Ready — Strict 1:1 join verified with zero M:N fan-out, zero orphan drop risk, zero NULL sentinels, zero whitespace/leading-zero traps, and zero column collisions.',
        ),
      );
    } else {
      for (const f of res.findings) {
        const card = el('article', 'finding-card');
        card.dataset.severity = f.severity;
        const top = el('div', 'finding-top');
        const sevPillClass =
          f.severity === 'critical'
            ? 'pill-crimson'
            : f.severity === 'high'
              ? 'pill-high'
              : f.severity === 'medium'
                ? 'pill-indigo'
                : 'pill-low';
        top.append(
          el('span', 'pill ' + sevPillClass, f.severity.toUpperCase()),
          el('span', 'pill pill-mn', f.ruleId),
        );
        if (f.absorbedFrom) {
          top.appendChild(el('span', 'pill pill-indigo', f.absorbedFrom));
        }
        top.appendChild(el('span', 'finding-loc', (f.uri || join.leftName) + ':' + (f.startLine || 1)));
        card.append(
          top,
          el('h4', 'finding-title', f.title),
          el('p', 'finding-detail', f.detail),
        );
        if (f.fixPatch) {
          card.appendChild(el('p', 'finding-fix', 'Fix: ' + f.fixPatch));
        }
        findingsList.appendChild(card);
      }
    }

    ledgerPanel.append(ledgerHead, findingsList);
    resultStage.appendChild(ledgerPanel);

    // 7. CI & Coding Agents Snippet Drawer
    const ciDrawer = el('details', 'ci-drawer');
    const ciSummary = el('summary', 'ci-summary');
    ciSummary.append(
      el('span', null, 'CI & Coding Agents Integration Snippets (SARIF 2.1.0 · Local CLI · PR Gate)'),
      el('span', 'pill pill-indigo', 'Expand ▾'),
    );
    const ciGrid = el('div', 'ci-grid');
    const snippets = [
      {
        title: 'Local Two-File CLI (SARIF)',
        code: [
          'node scripts/run-tool-cli.mjs T153 \\',
          '  exports/orders.csv exports/payments.csv \\',
          '  --sarif > t153-join-debugger.sarif.json',
        ].join('\n'),
      },
      {
        title: 'GitHub Actions Join Gate',
        code: [
          '- name: Pre-Merge Join Cardinality Audit',
          '  run: |',
          '    node scripts/run-tool-cli.mjs T153 \\',
          '      data/orders.csv data/payments.csv --sarif > join.sarif',
          '- uses: github/codeql-action/upload-sarif@v3',
          '  with:',
          '    sarif_file: join.sarif',
        ].join('\n'),
      },
      {
        title: 'Coding Agent PR Markdown Check',
        code: [
          '# Emit Markdown table for PR / dbt review',
          'node scripts/run-tool-cli.mjs T153 \\',
          '  --sample --md --no-fail',
        ].join('\n'),
      },
    ];

    for (const s of snippets) {
      const card = el('div', 'ci-card');
      const head = el('div', 'ci-card-head');
      const cBtn = el('button', 'btn-mini', 'Copy');
      cBtn.type = 'button';
      cBtn.addEventListener('click', () => copyText(s.code, cBtn, 'Copied ✓'));
      head.append(el('strong', null, s.title), cBtn);
      card.append(head, el('pre', null, s.code));
      ciGrid.appendChild(card);
    }

    ciDrawer.append(ciSummary, ciGrid);
    resultStage.appendChild(ciDrawer);
  }

  // --- Run Engine ---

  function runAnalysis(eventType, rawByteSize) {
    const t0 = performance.now();
    try {
      const leftKey = leftKeySelect.value && leftKeySelect.value !== 'auto' ? leftKeySelect.value : null;
      const rightKey = rightKeySelect.value && rightKeySelect.value !== 'auto' ? rightKeySelect.value : null;
      const joinType = joinTypeSelect.value || 'LEFT';

      const res = Tool.run(
        {
          before: leftInput.value,
          after: rightInput.value,
          leftKey,
          rightKey,
          joinType,
          leftName: leftFileName,
          rightName: rightFileName,
        },
        {
          leftKey,
          rightKey,
          joinType,
          leftUri: leftFileName,
          rightUri: rightFileName,
        },
      );

      const elapsed = performance.now() - t0;
      lastResult = res;

      // Sync selects to the resolved keys so user sees auto-inferred keys live
      syncTableMetadata(res.join.leftKey, res.join.rightKey);
      renderResults(res);

      const tone = res.case.gate === 'Blocked' ? 'bad' : res.case.gate === 'Ready' ? 'good' : 'warn';
      setStatus(
        res.case.gate +
          ' · ' +
          res.join.cardinality +
          ' ' +
          res.join.joinType +
          ' JOIN (' +
          res.join.counts.selectedJoinRows +
          ' rows, ' +
          res.join.fanout.selectedMultiplier.toFixed(2) +
          'x) · ' +
          res.findings.length +
          ' finding(s) in ' +
          Math.max(1, Math.round(elapsed)) +
          'ms · 0 B uploaded',
        tone,
      );

      const bytes = rawByteSize || leftInput.value.length + rightInput.value.length;
      emitTelemetry(
        eventType || 'sample_run',
        sizeBucket(bytes),
        res.findings.length ? 'findings' : 'clean',
        durBucket(elapsed),
      );
    } catch (err) {
      const elapsed = performance.now() - t0;
      setStatus('Parse error: ' + (err && err.message ? err.message : String(err)), 'bad');
      emitTelemetry(
        eventType || 'sample_run',
        sizeBucket(rawByteSize || leftInput.value.length + rightInput.value.length),
        'parse_err',
        durBucket(elapsed),
      );
    }
  }

  // --- File Ingestion (Single side, Combined JSON pair, or 2-file Simultaneous Drop) ---

  function tryUnpackCombinedJson(rawText) {
    const trimmed = rawText.trim();
    if (!trimmed.startsWith('{')) return null;
    try {
      const parsed = JSON.parse(trimmed);
      const inner = parsed && parsed.input && parsed.appId ? parsed.input : parsed;
      if (
        inner &&
        typeof inner === 'object' &&
        (typeof inner.before === 'string' || typeof inner.leftCsv === 'string') &&
        (typeof inner.after === 'string' || typeof inner.rightCsv === 'string')
      ) {
        return {
          before: inner.before !== undefined ? inner.before : inner.leftCsv,
          after: inner.after !== undefined ? inner.after : inner.rightCsv,
          leftKey: inner.leftKey || null,
          rightKey: inner.rightKey || null,
          joinType: inner.joinType || 'LEFT',
          leftName: inner.leftName || 'left.csv',
          rightName: inner.rightName || 'right.csv',
        };
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  function readFileAsText(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read local file ' + file.name));
      reader.readAsText(file);
    });
  }

  async function ingestFiles(fileList, targetSide) {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    activePresetId = null;
    renderPresetBar();

    try {
      if (files.length >= 2) {
        const [textL, textR] = await Promise.all([readFileAsText(files[0]), readFileAsText(files[1])]);
        leftFileName = files[0].name;
        rightFileName = files[1].name;
        leftInput.value = textL;
        rightInput.value = textR;
        syncTableMetadata('auto', 'auto');
        runAnalysis('real_drop', files[0].size + files[1].size);
        return;
      }

      const file = files[0];
      const text = await readFileAsText(file);
      const combined = tryUnpackCombinedJson(text);
      if (combined) {
        leftFileName = combined.leftName;
        rightFileName = combined.rightName;
        leftInput.value = combined.before;
        rightInput.value = combined.after;
        joinTypeSelect.value = combined.joinType;
        syncTableMetadata(combined.leftKey, combined.rightKey);
        runAnalysis('real_drop', file.size);
        return;
      }

      if (targetSide === 'right') {
        rightFileName = file.name;
        rightInput.value = text;
      } else {
        leftFileName = file.name;
        leftInput.value = text;
      }
      syncTableMetadata('auto', 'auto');
      runAnalysis('real_drop', file.size);
    } catch (err) {
      setStatus('File read error: ' + (err && err.message ? err.message : String(err)), 'bad');
    }
  }

  function bindDropzone(zone, side) {
    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.classList.add('is-dragover');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('is-dragover'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.classList.remove('is-dragover');
      deck.classList.remove('is-dragover');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        ingestFiles(e.dataTransfer.files, side);
      }
    });
  }

  bindDropzone(leftDropzone, 'left');
  bindDropzone(rightDropzone, 'right');

  deck.addEventListener('dragover', (e) => {
    e.preventDefault();
    deck.classList.add('is-dragover');
  });
  deck.addEventListener('dragleave', () => deck.classList.remove('is-dragover'));
  deck.addEventListener('drop', (e) => {
    e.preventDefault();
    deck.classList.remove('is-dragover');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
      ingestFiles(e.dataTransfer.files, 'left');
    }
  });

  leftUploadBtn.addEventListener('click', () => leftFileInput.click());
  rightUploadBtn.addEventListener('click', () => rightFileInput.click());

  leftFileInput.addEventListener('change', () => {
    if (leftFileInput.files && leftFileInput.files.length) ingestFiles(leftFileInput.files, 'left');
    leftFileInput.value = '';
  });
  rightFileInput.addEventListener('change', () => {
    if (rightFileInput.files && rightFileInput.files.length) ingestFiles(rightFileInput.files, 'right');
    rightFileInput.value = '';
  });

  leftInput.addEventListener('input', () => {
    activePresetId = null;
    syncTableMetadata();
    renderPresetBar();
  });
  rightInput.addEventListener('input', () => {
    activePresetId = null;
    syncTableMetadata();
    renderPresetBar();
  });

  const handleShortcut = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      runAnalysis('real_drop');
    }
  };
  leftInput.addEventListener('keydown', handleShortcut);
  rightInput.addEventListener('keydown', handleShortcut);

  leftKeySelect.addEventListener('change', () => runAnalysis('real_drop'));
  rightKeySelect.addEventListener('change', () => runAnalysis('real_drop'));
  joinTypeSelect.addEventListener('change', () => runAnalysis('real_drop'));

  runBtn.addEventListener('click', () => runAnalysis(activePresetId ? 'sample_run' : 'real_drop'));

  loadSampleBtn.addEventListener('click', () => loadPreset(spec.presets[0], 'sample_run'));

  downloadFixtureBtn.addEventListener('click', () => {
    const samplePreset = spec.presets[0];
    downloadBlob('t153-orders-left.csv', samplePreset.input.before, 'text/csv;charset=utf-8');
    setTimeout(() => {
      downloadBlob('t153-payments-right.csv', samplePreset.input.after, 'text/csv;charset=utf-8');
    }, 150);
    setStatus('Downloaded raw CSV pair fixture: t153-orders-left.csv & t153-payments-right.csv', 'good');
    emitTelemetry('fixture_dl', 'xs', 'na', 'fast');
  });

  clearBtn.addEventListener('click', () => {
    activePresetId = null;
    leftFileName = 'left.csv';
    rightFileName = 'right.csv';
    leftInput.value = '';
    rightInput.value = '';
    syncTableMetadata('auto', 'auto');
    renderPresetBar();
    resultStage.replaceChildren();
    setStatus('Cleared. Drop or paste Left & Right CSV, TSV, or JSONL tables to inspect join cardinality.', 'neutral');
  });

  // Initial seed
  emitTelemetry('view', 'na', 'na', 'fast');
  loadPreset(spec.presets[0], 'sample_run');
})();
