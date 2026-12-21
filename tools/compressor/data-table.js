/** 1℃ 二维频率数据表。计算复用 calculations.js，拐点复用曲面分段信息。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./calculations.js'), require('./surface-features.js'));
  else root.FrequencyTables = factory(root.CompressorLogic, root.SurfaceFeatures);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (L, F) {
  'use strict';
  const ROWS = Array.from({ length:76 }, (_, i) => i - 30);
  const COLUMNS = Array.from({ length:81 }, (_, i) => i);
  const NAMES = { upper:'控制上限', lower:'频率下限', initial:'初始频率' };
  const MODES = { heating:'制热', cooling:'制冷', dhw:'热水' };
  const FUNCTIONS = { boost:'Boost', normal:'Normal', eco:'ECO', quiet:'Quiet' };
  const snap = value => Math.abs(value - Math.round(value)) < 1e-6 ? Math.round(value) : value;

  function breakMarks(lines, kind) {
    const rows = new Set(), columns = new Set();
    const mark = (set, value, min, max) => {
      const number = snap(value);
      for (const v of [Math.floor(number), Math.ceil(number)]) if (v >= min && v <= max) set.add(v);
    };
    const span = (set, a, b, min, max) => {
      for (let value = Math.max(min, Math.floor(snap(Math.min(a,b)))); value <= Math.min(max, Math.ceil(snap(Math.max(a,b)))); value++) set.add(value);
    };
    for (const line of lines) {
      if (line.kind !== kind) continue;
      for (let i = 0; i < line.points.length - 1; i++) {
        const a = line.points[i], b = line.points[i + 1];
        if (Math.abs(a[0] - b[0]) < 1e-6) mark(rows, a[0], -30, 45);
        else if (Math.abs(a[1] - b[1]) < 1e-6) mark(columns, a[1], 0, 80);
        else { span(rows, a[0], b[0], -30, 45); span(columns, a[1], b[1], 0, 80); }
      }
    }
    return { rows, columns };
  }

  function buildFrequencyGrid(config, state, quietLimits) {
    const available = { upper:true, lower:true, initial:L.validInitialSettings(state) };
    const tables = { upper:[], lower:[], initial:[] };
    for (const ta of ROWS) {
      const row = { upper:[], lower:[], initial:[] };
      for (const tw of COLUMNS) {
        const current = { ...state, ta, tw };
        const bounds = L.calculate(config, current, quietLimits);
        row.upper.push(bounds.upper); row.lower.push(bounds.lower);
        row.initial.push(available.initial ? L.calculateInitialFrequency(config, current, quietLimits).frequency : null);
      }
      for (const kind of Object.keys(tables)) tables[kind].push(row[kind]);
    }
    const features = F.buildBreakLines(config, state, quietLimits);
    const marks = Object.fromEntries(Object.keys(tables).map(kind => [kind, breakMarks(features, kind)]));
    // 图形折痕只检测域内；表格也标记恰好位于 -30 / 45℃ 边界且仍在变化的分段点。
    const p = config.parameters;
    const candidates = state.mode === 'cooling' ? [p.P278,p.P279,p.P283,p.P284,p.P293,15,35,45] : [p.P263,p.P264,p.P265,p.P266,p.P271,p.P272,-15,5];
    const raw = (kind, ta, tw) => {
      const current = { ...state, ta, tw }, bounds = L.calculate(config, current, quietLimits);
      return kind === 'initial' ? L.calculateInitialFrequency(config, current, quietLimits).rawFrequency : kind === 'lower' ? bounds.rawLower : Math.max(bounds.rawUpper, bounds.rawLower);
    };
    for (const kind of Object.keys(tables)) {
      if (!available[kind]) continue;
      for (const ta of candidates) if (ta === -30 || ta === 45) {
        const inner = ta === -30 ? ta + 0.001 : ta - 0.001;
        if ([0,20,40,60,80].some(tw => Math.abs(raw(kind, ta, tw) - raw(kind, inner, tw)) > 1e-6)) marks[kind].rows.add(ta);
      }
    }
    if (available.initial) for (const tw of L.initialWaterBreaks(state)) if (tw === 0 || tw === 80) marks.initial.columns.add(tw);
    return { rows:[...ROWS], columns:[...COLUMNS], tables, marks, available };
  }

  function csv(grid, kind) {
    return '\uFEFF' + [['TA(℃) / Tw_outlet(℃)', ...grid.columns].join(','), ...grid.rows.map((ta, row) => [ta, ...grid.tables[kind][row].map(value => value === null ? '' : value)].join(','))].join('\r\n');
  }

  class FrequencyDataTable {
    constructor({ onPick, onFunctionChange }) {
      this.onPick = onPick; this.onFunctionChange = onFunctionChange;
      this.kind = 'upper'; this.cells = new Map(); this.invalid = ''; this.point = null;
      this.$ = id => document.getElementById(id);
      for (const button of this.$('data-kind-tabs').querySelectorAll('[data-kind]')) button.addEventListener('click', () => { this.kind = button.dataset.kind; this.render(); });
      this.$('table-function-select').addEventListener('change', event => this.onFunctionChange(event.target.value));
      this.$('locate-table-point').addEventListener('click', () => this.locate());
      this.$('frequency-table-body').addEventListener('click', event => {
        const cell = event.target.closest('td[data-ta]');
        if (cell) this.pick(Number(cell.dataset.ta), Number(cell.dataset.tw));
      });
      this.$('frequency-table-body').addEventListener('keydown', event => {
        const cell = event.target.closest('td[data-ta]');
        if (!cell || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        const ta = Math.max(-30, Math.min(45, Number(cell.dataset.ta) + (event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0)));
        const tw = Math.max(0, Math.min(80, Number(cell.dataset.tw) + (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0)));
        this.pick(ta, tw); this.selectedCell?.focus({ preventScroll:true }); this.locate();
      });
      this.$('export-frequency-table').addEventListener('click', () => {
        if (!this.data || this.invalid || !this.data.available[this.kind]) return;
        const url = URL.createObjectURL(new Blob([csv(this.data, this.kind)], { type:'text/csv;charset=utf-8' }));
        const link = document.createElement('a'); link.href = url; link.download = `${MODES[this.state.mode]}_${FUNCTIONS[this.state.functionMode]}_${NAMES[this.kind]}_1℃.csv`; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
    }

    setData(config, state, quietLimits) {
      this.state = { ...state };
      const selected = state.functionModes || [state.functionMode];
      const select = this.$('table-function-select');
      if ([...select.options].map(option => option.value).join(',') !== selected.join(',')) {
        select.replaceChildren();
        for (const mode of selected) { const option = document.createElement('option'); option.value = mode; option.textContent = FUNCTIONS[mode]; select.append(option); }
      }
      select.value = state.functionMode; select.disabled = selected.length === 1;
      const key = JSON.stringify([state.mode,state.functionMode,state.quietLevel,state.targetTw,state.deltaTwHpOff,config.parameters,quietLimits]);
      const changed = key !== this.key || !this.data;
      const wasInvalid = !!this.invalid;
      if (changed) { this.data = buildFrequencyGrid(config, state, quietLimits); this.key = key; }
      this.invalid = '';
      if (changed || wasInvalid) this.render();
    }

    invalidate(message) { this.invalid = message; this.render(); }

    render() {
      for (const button of this.$('data-kind-tabs').querySelectorAll('[data-kind]')) {
        const selected = button.dataset.kind === this.kind;
        button.classList.toggle('selected', selected); button.setAttribute('aria-selected', String(selected));
      }
      const available = !!this.data && !this.invalid && this.data.available[this.kind];
      this.$('frequency-table-scroll').hidden = !available;
      this.$('table-status').hidden = available;
      this.$('table-status').textContent = this.invalid || '请填写有效目标水温与 ΔTW_HP_OFF 后查看初始频率表。';
      this.$('export-frequency-table').disabled = !available;
      if (!available) { this.cells.clear(); this.selectedCell = null; return; }
      const { rows, columns, tables, marks } = this.data;
      const marking = marks[this.kind], scroll = this.$('frequency-table-scroll');
      const left = scroll.scrollLeft, top = scroll.scrollTop;
      const heading = document.createElement('tr');
      const corner = document.createElement('th'); corner.textContent = 'TA＼出水℃'; corner.scope = 'col'; heading.append(corner);
      for (const tw of columns) {
        const th = document.createElement('th'); th.textContent = tw; th.scope = 'col';
        if (marking.columns.has(tw)) { th.className = 'break-column'; th.title = `${tw}℃：拐点所在或相邻水温列`; }
        heading.append(th);
      }
      this.$('frequency-table-head').replaceChildren(heading);
      const body = document.createDocumentFragment(); this.cells.clear();
      rows.forEach((ta, row) => {
        const tr = document.createElement('tr'); if (marking.rows.has(ta)) tr.className = 'break-row';
        const header = document.createElement('th'); header.textContent = ta; header.scope = 'row'; if (marking.rows.has(ta)) header.title = `${ta}℃：拐点所在或相邻环温行`; tr.append(header);
        columns.forEach((tw, column) => {
          const cell = document.createElement('td'); const value = tables[this.kind][row][column];
          cell.textContent = value === null ? '—' : value; cell.dataset.ta = ta; cell.dataset.tw = tw; cell.tabIndex = -1;
          cell.setAttribute('aria-label', `环温 ${ta}℃，出水 ${tw}℃，${NAMES[this.kind]} ${value} Hz`);
          if (marking.columns.has(tw)) cell.className = 'break-column';
          this.cells.set(`${ta},${tw}`, cell); tr.append(cell);
        });
        body.append(tr);
      });
      this.$('frequency-table-body').replaceChildren(body);
      scroll.scrollLeft = left; scroll.scrollTop = top;
      this.$('frequency-table').setAttribute('aria-label', `${MODES[this.state.mode]} ${FUNCTIONS[this.state.functionMode]} ${NAMES[this.kind]}，行是环温，列是出水温度，间隔 1℃，单位 Hz`);
      this.$('frequency-table').dataset.kind = this.kind;
      this.$('table-context').textContent = `${MODES[this.state.mode]} · ${FUNCTIONS[this.state.functionMode]} · 行：TA −30～45℃ / 列：出水 0～80℃${this.kind === 'initial' ? ` · 目标 ${this.state.targetTw}℃ / 停机温差 ${this.state.deltaTwHpOff ?? 0}℃` : ''}`;
      this.setPoint(this.point);
    }

    setPoint(point) {
      this.point = point;
      if (this.selectedCell) { this.selectedCell.classList.remove('current-cell'); this.selectedCell.tabIndex = -1; }
      this.selectedCell = point ? this.cells.get(`${Math.round(point.ta)},${Math.round(point.tw)}`) : null;
      if (this.selectedCell) { this.selectedCell.classList.add('current-cell'); this.selectedCell.tabIndex = 0; }
      this.$('table-point-label').textContent = point ? `当前查询 TA ${point.ta}℃ / 出水 ${point.tw}℃，表中定位到 ${Math.round(point.ta)}℃ / ${Math.round(point.tw)}℃` : '输入有效环温与水温后可定位当前工况。';
      this.$('locate-table-point').disabled = !this.selectedCell;
      if (this.selectedCell && !this.hasLocated) { this.locate(); this.hasLocated = true; }
    }

    locate() {
      if (!this.selectedCell) return;
      const scroll = this.$('frequency-table-scroll'), cell = this.selectedCell.getBoundingClientRect(), box = scroll.getBoundingClientRect();
      scroll.scrollLeft += cell.left - box.left - (scroll.clientWidth - cell.width) / 2;
      scroll.scrollTop += cell.top - box.top - (scroll.clientHeight - cell.height) / 2;
    }

    pick(ta, tw) { this.onPick({ ta, tw, functionMode:this.state.functionMode }); }
  }
  return { buildFrequencyGrid, breakMarks, csv, FrequencyDataTable };
});
