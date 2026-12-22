/**
 * 离线 Canvas 三维曲面绘制器，无 CDN / WebGL / 第三方依赖。
 * 绘图只读取 calculations.js 的计算结果；修改业务公式请编辑 calculations.js。
 * 使用正交投影和按深度排序的网格面；曲面与定位点均使用最终整数频率。
 */
(function () {
  'use strict';
  const L = window.CompressorLogic;
  const TA_MIN = -30, TA_MAX = 45, TW_MAX = 80;
  const PALETTE = {
    boost: { label: 'Boost', upper: '#d74c35', lower: '#3275d7', initial: '#783ab9' },
    normal: { label: 'Normal', upper: '#dc7c22', lower: '#1398b0', initial: '#9a5ac7' },
    eco: { label: 'ECO', upper: '#bd9319', lower: '#168a75', initial: '#ad459e' },
    quiet: { label: 'Quiet', upper: '#c65b70', lower: '#6864bd', initial: '#795a99' }
  };
  const TYPE_LABELS = { upper: '控制上限', lower: '频率下限', initial: '初始频率' };
  const functionState = (state, functionMode) => ({ ...state, functionMode, quietLevel: functionMode === 'quiet' ? state.quietLevel : -1 });

  class FrequencySurface {
    constructor(canvas, { onPick, tooltip } = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.onPick = onPick;
      this.tooltip = tooltip;
      this.pickingEnabled = true;
      this.pickFaces = [];
      this.rotation = -0.72;
      this.elevation = 0.54;
      this.zoom = 1;
      this.visible = { upper: true, lower: true, initial: true };
      this.showBreaks = false;
      this.width = 0;
      this.height = 0;
      this.pendingFrame = 0;
      this.drag = null;
      this.bindEvents();
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(canvas.parentElement);
      this.resize();
    }

    bindEvents() {
      const canvas = this.canvas;
      canvas.addEventListener('pointerdown', event => {
        if (event.button !== 0 || this.drag) return;
        this.drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, rotation: this.rotation, elevation: this.elevation, moved: false };
        canvas.setPointerCapture(event.pointerId);
        this.hideTooltip();
      });
      canvas.addEventListener('pointermove', event => {
        if (!this.drag) { this.showTooltip(event); return; }
        if (event.pointerId !== this.drag.pointerId) return;
        const dx = event.clientX - this.drag.x, dy = event.clientY - this.drag.y;
        if (Math.hypot(dx, dy) > 3) this.drag.moved = true;
        if (this.drag.moved) {
          canvas.style.cursor = 'grabbing';
          this.rotation = this.drag.rotation + dx * 0.008;
          this.elevation = Math.min(1.48, Math.max(0.15, this.drag.elevation + dy * 0.006));
          this.schedule();
        }
      });
      canvas.addEventListener('pointerup', event => {
        if (!this.drag || event.pointerId !== this.drag.pointerId) return;
        const clicked = !this.drag.moved && Math.hypot(event.clientX - this.drag.x, event.clientY - this.drag.y) <= 3;
        this.drag = null;
        if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
        canvas.style.cursor = 'grab';
        if (clicked) {
          const point = this.pickSurface(event.clientX, event.clientY);
          if (point) this.onPick?.(point);
        }
      });
      const stop = event => {
        if (this.drag && event.pointerId !== this.drag.pointerId) return;
        this.drag = null; canvas.style.cursor = 'grab'; this.hideTooltip();
      };
      canvas.addEventListener('pointercancel', stop);
      canvas.addEventListener('lostpointercapture', stop);
      canvas.addEventListener('pointerleave', () => this.hideTooltip());
      canvas.addEventListener('wheel', event => {
        if (!event.ctrlKey) { this.hideTooltip(); return; }
        event.preventDefault();
        this.hideTooltip();
        this.zoom = Math.min(1.6, Math.max(0.6, this.zoom * Math.exp(-event.deltaY * 0.001)));
        this.schedule();
      }, { passive: false });
      canvas.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-', 'Home'].includes(event.key)) return;
        event.preventDefault();
        if (event.key === 'Home') return this.resetView();
        if (event.key === 'ArrowLeft') this.rotation -= 0.1;
        if (event.key === 'ArrowRight') this.rotation += 0.1;
        if (event.key === 'ArrowUp') this.elevation = Math.min(1.48, this.elevation + 0.08);
        if (event.key === 'ArrowDown') this.elevation = Math.max(0.15, this.elevation - 0.08);
        if (event.key === '+' || event.key === '=') this.zoom = Math.min(1.6, this.zoom + 0.08);
        if (event.key === '-') this.zoom = Math.max(0.6, this.zoom - 0.08);
        this.schedule();
      });
      canvas.addEventListener('dblclick', () => this.resetView());
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      this.width = rect.width;
      this.height = rect.height;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(rect.width * this.dpr);
      this.canvas.height = Math.round(rect.height * this.dpr);
      this.schedule();
    }

    resetView(top = false) {
      this.hideTooltip();
      this.rotation = -0.72;
      this.elevation = top ? 1.45 : 0.54;
      this.zoom = 1;
      this.schedule();
    }

    // 除均匀网格外，补入所有分段节点及其左侧邻点，保留 Normal 阈值跳变。
    setData(config, state, quietLimits) {
      this.config = config;
      this.quietLimits = quietLimits;
      this.state = { ...state };
      this.hasInitial = L.validInitialSettings(state);
      const types = this.hasInitial ? ['lower', 'upper', 'initial'] : ['lower', 'upper'];
      const p = config.parameters;
      const samples = new Set(Array.from({ length: 31 }, (_, i) => TA_MIN + i * 2.5));
      for (const value of [-15, 5, 15, 35, p.P263, p.P264, p.P265, p.P266, p.P271, p.P272, p.P278, p.P279, p.P283, p.P284, p.P293]) {
        for (const point of [value - 0.001, value]) if (point >= TA_MIN && point <= TA_MAX) samples.add(point);
      }
      this.xs = [...samples].sort((a, b) => a - b);
      const waterSamples = new Set(Array.from({ length: 33 }, (_, i) => i * 2.5));
      if (this.hasInitial) {
        // 分段在 ΔT = 2 / 4 / 6℃ 处有跳变，补齐左右邻点，避免被大网格平滑掉。
        for (const boundary of L.initialWaterBreaks(state)) for (const offset of [-0.001, 0, 0.001]) {
          const tw = boundary + offset;
          if (tw >= 0 && tw <= TW_MAX) waterSamples.add(tw);
        }
      }
      if (Number.isFinite(state.waterAxisOffset)) for (const tw of [-state.waterAxisOffset, 80-state.waterAxisOffset]) if(tw>0 && tw<80) waterSamples.add(tw);
      this.ys = [...waterSamples].sort((a, b) => a - b);
      this.series = [];
      this.groups = [];
      this.pickFaces = [];
      let maximum = 0;
      for (const functionMode of state.functionModes || [state.functionMode]) {
        const selected = functionState(state, functionMode);
        const grids = { upper: [], lower: [], initial: [] };
        for (const y of this.ys) {
          const upper = [], lower = [], initial = [];
          for (const x of this.xs) {
            const result = this.evaluate({ ...selected, ta: x, tw: y });
            upper.push(result.upper); lower.push(result.lower);
            if (this.hasInitial) initial.push(result.initial);
            maximum = Math.max(maximum, result.upper, result.lower);
          }
          grids.upper.push(upper); grids.lower.push(lower);
          if (this.hasInitial) grids.initial.push(initial);
        }
        this.series.push({ functionMode, grids });
      }
      // 同类且相同的曲面合并成一张网格，用分色条带表示重合的多个模式。
      const grouped = new Map();
      for (const item of this.series) for (const type of types) {
        const grid = item.grids[type];
        const key = `${type}:${grid.map(row => row.join(',')).join(';')}`;
        if (grouped.has(key)) grouped.get(key).modes.push(item.functionMode);
        else grouped.set(key, { type, grid, modes: [item.functionMode] });
      }
      this.groups = [...grouped.values()];
      const breakGroups = new Map();
      for (const item of this.series) {
        const rawLines = window.SurfaceFeatures.buildBreakLines(config, functionState(state, item.functionMode), this.quietLimits);
        const fittedLines = window.SurfaceFeatures.fitBreakLines(rawLines, { xs:this.xs, ys:this.ys, grids:item.grids });
        for (const feature of fittedLines) {
          const key = `${feature.kind}:${feature.points.map(point => point.map(x => x.toFixed(8)).join(',')).join(';')}`;
          if (breakGroups.has(key)) breakGroups.get(key).modes.push(item.functionMode);
          else breakGroups.set(key, { ...feature, modes: [item.functionMode] });
        }
      }
      this.breakLines = [...breakGroups.values()];
      this.canvas.dataset.surfaceCount = this.series.length * types.length;
      this.canvas.dataset.initialSurfaceCount = this.hasInitial ? this.series.length : 0;
      this.canvas.dataset.initialTargetTw = this.hasInitial ? state.targetTw : '';
      this.canvas.dataset.waterAxisOffset = state.waterAxisOffset || 0;
      this.canvas.dataset.initialHpOff = this.hasInitial ? (state.deltaTwHpOff === undefined ? 0 : state.deltaTwHpOff) : '';
      this.canvas.dataset.distinctSurfaceCount = this.groups.length;
      this.canvas.dataset.breakLineCount = this.breakLines.length;
      this.canvas.dataset.stepEdgeLineCount = this.breakLines.filter(line => line.edge !== 'single').length;
      this.zMax = Math.max(10, Math.ceil(maximum * 1.08 / 10) * 10);
      this.setPoint(state);
    }

    setPoint(state) {
      this.state = { ...state };
      this.point = { ta: state.ta, tw: state.tw, results: this.series.map(item => ({ functionMode: item.functionMode, result: this.evaluate(functionState(state, item.functionMode)) })) };
      this.hideTooltip();
      this.schedule();
    }

    evaluate(state) {
      const result = L.calculate(this.config, state, this.quietLimits);
      if (this.hasInitial) result.initial = L.calculateInitialFrequency(this.config, state, this.quietLimits).frequency;
      return result;
    }

    setVisibility(upper, lower, initial = this.visible.initial) {
      this.visible = { upper, lower, initial };
      this.hideTooltip();
      this.schedule();
    }

    setBreakVisibility(visible) { this.showBreaks = visible; this.schedule(); }

    setPickingEnabled(enabled) {
      this.pickingEnabled = enabled;
      if (!enabled) { this.hideTooltip(); this.canvas.style.cursor = 'grab'; }
    }

    /**
     * 将最后一次绘制的可见网格三角形反投影回 TA / Tw。
     * 按绘制顺序倒查，选择屏幕最前方的曲面；不将空白处投影到曲面上。
     * 重心插值适用于当前正交投影，旋转、缩放或隐藏曲面后同样有效。
     */
    pickSurface(clientX, clientY) {
      if (!this.pickingEnabled || !this.pickFaces.length) return null;
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const x = (clientX - rect.left) * this.width / rect.width;
      const y = (clientY - rect.top) * this.height / rect.height;
      for (let i = this.pickFaces.length - 1; i >= 0; i--) {
        const face = this.pickFaces[i];
        if (x < face.minX || x > face.maxX || y < face.minY || y > face.maxY) continue;
        for (const triangle of [[0, 1, 2], [0, 2, 3]]) {
          const [a, b, c] = triangle.map(index => face.points[index]);
          const denominator = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
          if (Math.abs(denominator) < 1e-9) continue;
          const wa = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / denominator;
          const wb = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / denominator;
          const wc = 1 - wa - wb;
          if (Math.min(wa, wb, wc) < -1e-8) continue;
          const ta = Math.max(TA_MIN, Math.min(TA_MAX, Math.round((wa * a.ta + wb * b.ta + wc * c.ta) * 10) / 10));
          const tw = Math.max(0, Math.min(TW_MAX, Math.round((wa * a.tw + wb * b.tw + wc * c.tw) * 10) / 10));
          const functionMode = face.modes.includes(this.state.functionMode) ? this.state.functionMode : face.modes[0];
          const result = this.evaluate({ ...functionState(this.state, functionMode), ta, tw });
          return { ta, tw, functionMode, modes: face.modes, type: face.type, result };
        }
      }
      return null;
    }

    showTooltip(event) {
      const point = this.pickSurface(event.clientX, event.clientY);
      this.canvas.style.cursor = point ? 'crosshair' : 'grab';
      if (!point || !this.tooltip) { this.hideTooltip(); return; }
      const names = point.modes.map(mode => PALETTE[mode].label).join(' / ');
      this.tooltip.textContent = `${names} · ${TYPE_LABELS[point.type]} ${point.result[point.type]} Hz\n环温 TA ${point.ta}℃ · 板换出水 ${point.tw}℃ · 一次侧总供水 ${Number((point.tw+(this.state.waterAxisOffset||0)).toFixed(1))}℃${point.type === 'initial' ? `\n目标水温 ${this.state.targetTw}℃ · ΔTW_HP_OFF ${this.state.deltaTwHpOff === undefined ? 0 : this.state.deltaTwHpOff}℃` : ''}\n单击同步到查询输入`;
      this.tooltip.hidden = false;
      const rect = this.canvas.getBoundingClientRect();
      this.tooltip.style.left = `${Math.max(5, Math.min(this.width - this.tooltip.offsetWidth - 5, event.clientX - rect.left + 14))}px`;
      this.tooltip.style.top = `${Math.max(5, Math.min(this.height - this.tooltip.offsetHeight - 5, event.clientY - rect.top + 14))}px`;
    }

    hideTooltip() { if (this.tooltip) this.tooltip.hidden = true; }

    schedule() {
      if (this.pendingFrame) return;
      this.pendingFrame = requestAnimationFrame(() => { this.pendingFrame = 0; this.draw(); });
    }

    project(ta, tw, hz) {
      const x = (ta - TA_MIN) / (TA_MAX - TA_MIN) * 2 - 1;
      const y = tw / TW_MAX * 2 - 1;
      const z = hz / this.zMax * 1.55 - 0.7;
      const rx = x * this.cosR - y * this.sinR;
      const ry = x * this.sinR + y * this.cosR;
      return {
        x: this.width / 2 + rx * this.scaleX,
        y: this.height / 2 + 8 + (-ry * this.sinE - z * this.cosE) * this.scale,
        depth: ry * this.cosE - z * this.sinE
      };
    }

    line(a, b, color, width = 1, dashed = false, dashOffset = 0) {
      const ctx = this.ctx;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dashed ? [4, 4] : []);
      ctx.lineDashOffset = -dashOffset;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
    }

    text(text, point, dx = 0, dy = 0, align = 'center', color = '#8b9bad', size = 9) {
      const ctx = this.ctx;
      ctx.font = `${size}px "Segoe UI", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      ctx.fillText(text, point.x + dx, point.y + dy);
    }

    drawGround() {
      const ctx = this.ctx;
      const corners = [[-30, 0], [45, 0], [45, 80], [-30, 80]].map(([ta, tw]) => this.project(ta, tw, 0));
      ctx.beginPath();
      corners.forEach((point, i) => i ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
      ctx.closePath(); ctx.fillStyle = '#f6f9fd'; ctx.fill();
      for (const ta of [-30, -15, 0, 15, 30, 45]) this.line(this.project(ta, 0, 0), this.project(ta, 80, 0), '#e4ebf3', 0.8);
      for (const tw of [0, 20, 40, 60, 80]) this.line(this.project(-30, tw, 0), this.project(45, tw, 0), '#e4ebf3', 0.8);
      for (let i = 0; i <= 5; i++) {
        const hz = this.zMax * i / 5;
        this.line(this.project(-30, 0, hz), this.project(-30, 80, hz), '#e9eef5', 0.8);
        this.line(this.project(-30, 80, hz), this.project(45, 80, hz), '#edf1f7', 0.7);
      }
    }

    drawAxes() {
      const origin = this.project(-30, 0, 0);
      this.line(origin, this.project(45, 0, 0), '#b9c7d6');
      this.line(this.project(45, 0, 0), this.project(45, 80, 0), '#b9c7d6');
      this.line(origin, this.project(-30, 0, this.zMax), '#b9c7d6');
      for (const ta of [-30, -15, 0, 15, 30, 45]) this.text(String(ta), this.project(ta, 0, 0), 0, 13);
      for (const tw of [0, 20, 40, 60, 80]) this.text(String(tw), this.project(45, tw, 0), 15, 5, 'left');
      for (let i = 0; i <= 5; i++) {
        const hz = this.zMax * i / 5;
        this.text(String(Math.round(hz * 10) / 10), this.project(-30, 0, hz), -9, 0, 'right');
      }
      this.text('环温 TA / ℃', this.project(7.5, 0, 0), -5, 34, 'center', '#74869b', 10);
      this.text('板换出水 Tw_outlet / ℃', this.project(45, 43, 0), 0, 26, 'center', '#74869b', 10);
      if(this.hasInitial) {
        const offset = this.state.waterAxisOffset || 0;
        const lo = Math.max(0,-offset), hi = Math.min(80,80-offset);
        this.line(this.project(-30,lo,0),this.project(-30,hi,0),'#b9a1d8');
        for(const water of [0,20,40,60,80]) if(water-offset>=0 && water-offset<=80) this.text(String(water),this.project(-30,water-offset,0),-12,-4,'right','#9166b1');
        this.text('一次侧总供水 Tw / ℃',this.project(-30,(lo+hi)/2,0),-12,-22,'center','#9166b1',10);
      }
      this.text('频率 / Hz', this.project(-30, 0, this.zMax), -5, -18, 'center', '#74869b', 10);
    }

    drawSurfaces() {
      const faces = [];
      for (const group of this.groups) {
        const { type, grid, modes } = group;
        if (!this.visible[type]) continue;
        const vertices = grid.map((row, j) => row.map((hz, i) => ({ ...this.project(this.xs[i], this.ys[j], hz), ta: this.xs[i], tw: this.ys[j] })));
        for (let j = 0; j < this.ys.length - 1; j++) {
          for (let i = 0; i < this.xs.length - 1; i++) {
            if(type === 'initial' && (this.ys[j] + (this.state.waterAxisOffset || 0) < -1e-8 || this.ys[j+1] + (this.state.waterAxisOffset || 0) > 80+1e-8)) continue;
            const points = [vertices[j][i], vertices[j][i + 1], vertices[j + 1][i + 1], vertices[j + 1][i]];
            const hz = (grid[j][i] + grid[j][i + 1] + grid[j + 1][i + 1] + grid[j + 1][i]) / 4;
            const functionMode = modes[Math.floor((this.ys[j] + this.ys[j + 1]) / 15) % modes.length];
            faces.push({ points, type, modes, minX: Math.min(...points.map(point => point.x)), maxX: Math.max(...points.map(point => point.x)), minY: Math.min(...points.map(point => point.y)), maxY: Math.max(...points.map(point => point.y)), color: PALETTE[functionMode][type], height: hz / this.zMax, depth: points.reduce((sum, point) => sum + point.depth, 0) / 4 });
          }
        }
      }
      const priority = { lower:0, upper:1, initial:2 };
      faces.sort((a, b) => b.depth - a.depth || priority[a.type] - priority[b.type]);
      this.pickFaces = faces;
      this.canvas.dataset.visibleSurfaceTypes = [...new Set(faces.map(face => face.type))].sort().join(',');
      const ctx = this.ctx;
      for (const face of faces) {
        ctx.beginPath();
        face.points.forEach((point, i) => i ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
        ctx.closePath();
        const rgb = [1, 3, 5].map(offset => parseInt(face.color.slice(offset, offset + 2), 16));
        const blend = 0.3 + face.height * 0.25;
        ctx.fillStyle = `rgba(${rgb.map(value => Math.round(value + (255 - value) * blend)).join(',')},${face.type === 'initial' ? 0.7 : this.series.length > 1 ? 0.72 : 0.88})`;
        ctx.fill();
        ctx.strokeStyle = `${face.color}30`;
        ctx.lineWidth = 0.45;
        ctx.stroke();
      }
    }

    drawBreakLines() {
      if (!this.showBreaks) return;
      for (const feature of this.breakLines) {
        if (!this.visible[feature.kind]) continue;
        let distance = 0;
        for (let i = 0; i < feature.points.length - 1; i++) {
          const a = feature.points[i], b = feature.points[i + 1];
          const mode = feature.modes[Math.floor((a[1] + b[1]) / 15) % feature.modes.length];
          if(feature.kind === 'initial' && [a,b].some(p=>p[1]+(this.state.waterAxisOffset||0)<-1e-8 || p[1]+(this.state.waterAxisOffset||0)>80+1e-8)) continue;
          const start = this.project(a[0], a[1], a[2]);
          const end = this.project(b[0], b[1], b[2]);
          this.line(start, end, '#ffffffa0', 2.7);
          this.line(start, end, PALETTE[mode][feature.kind], 1.35, feature.kind === 'initial', distance);
          distance += Math.hypot(end.x - start.x, end.y - start.y);
        }
      }
    }

    pointLabel(text, point, side, color, labelY) {
      const ctx = this.ctx;
      ctx.font = '600 10px "Segoe UI", "Microsoft YaHei", sans-serif';
      const width = ctx.measureText(text).width + 14;
      const x = Math.max(5, Math.min(this.width - width - 5, side === 'left' ? point.x - width - 9 : point.x + 9));
      const y = Math.max(5, Math.min(this.height - 25, labelY === undefined ? point.y - 23 : labelY));
      this.line(point, { x: side === 'left' ? x + width : x, y: y + 12 }, `${color}90`, 0.7);
      ctx.shadowColor = '#23395416'; ctx.shadowBlur = 7; ctx.shadowOffsetY = 2;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.roundRect(x, y, width, 23, 5); ctx.fill();
      ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      this.text(text, { x: x + width / 2, y: y + 12 }, 0, 0, 'center', color, 10);
    }

    drawPoint() {
      const { ta, tw, results } = this.point;
      const ground = this.project(ta, tw, 0);
      this.line(ground, this.project(ta, 0, 0), '#8c9fb9', 1, true);
      this.line(ground, this.project(45, tw, 0), '#8c9fb9', 1, true);
      const top = this.project(ta, tw, Math.max(...results.map(item => item.result.upper)));
      this.line(ground, top, '#596d8d', 1.1, true);
      const callouts = [];
      for (const type of ['upper', 'initial', 'lower']) {
        if (!this.visible[type]) continue;
        const grouped = new Map();
        for (const item of results) {
          const value = item.result[type];
          if (!Number.isFinite(value)) continue;
          if (grouped.has(value)) grouped.get(value).modes.push(item.functionMode);
          else grouped.set(value, { value, modes: [item.functionMode] });
        }
        for (const item of grouped.values()) callouts.push({ ...item, type, side:type === 'lower' ? 'left' : 'right', point:this.project(ta, tw, item.value) });
      }
      // 上限与初始频率共用右侧标签区域，统一避让，防止重合曲面标签相互覆盖。
      for (const side of ['left', 'right']) {
        const points = callouts.filter(item => item.side === side).sort((a, b) => a.point.y - b.point.y);
        let lastY = -25;
        for (const item of points) { item.labelY = Math.max(lastY + 26, item.point.y - 23); lastY = item.labelY; }
        const shift = Math.max(0, lastY - (this.height - 28));
        for (const item of points) {
          const type = item.type;
          const color = PALETTE[item.modes[0]][type];
          const point = item.point, ctx = this.ctx;
          ctx.beginPath(); ctx.arc(point.x, point.y, 7, 0, Math.PI * 2); ctx.fillStyle = `${color}22`; ctx.fill();
          for (let i = 0; i < item.modes.length; i++) {
            ctx.beginPath(); ctx.moveTo(point.x, point.y); ctx.arc(point.x, point.y, 4, i / item.modes.length * Math.PI * 2, (i + 1) / item.modes.length * Math.PI * 2); ctx.closePath();
            ctx.fillStyle = PALETTE[item.modes[i]][type]; ctx.fill();
          }
          ctx.beginPath(); ctx.arc(point.x, point.y, 4, 0, Math.PI * 2); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.3; ctx.stroke();
          let name = item.modes.map(mode => PALETTE[mode].label).join('/');
          if (this.width < 500 && name.length > 12) name = `${PALETTE[item.modes[0]].label}等${item.modes.length}模式`;
          const label = type === 'lower' && results.length > 1 ? '共用下限' : `${results.length > 1 ? `${name} ` : ''}${type === 'upper' ? '上限' : type === 'initial' ? '初始' : '下限'}`;
          this.pointLabel(`${label} ${item.value} Hz`, point, side, color, item.labelY - shift);
        }
      }
    }

    draw() {
      const ctx = this.ctx;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, this.width, this.height);
      if (!this.groups || !this.width || !this.height) return;
      this.canvas.dataset.rotation=this.rotation;this.canvas.dataset.elevation=this.elevation;this.canvas.dataset.zoom=this.zoom;
      this.cosR = Math.cos(this.rotation); this.sinR = Math.sin(this.rotation);
      this.cosE = Math.cos(this.elevation); this.sinE = Math.sin(this.elevation);
      // 分别适配横向与竖向显示比例，使宽屏图表充分利用空间；坐标数值不变。
      const horizontalSpan = 2 * (Math.abs(this.sinR) + Math.abs(this.cosR));
      const verticalSpan = horizontalSpan * this.sinE + 1.55 * this.cosE;
      this.scale = (this.height - 85) / verticalSpan * this.zoom;
      this.scaleX = Math.min((this.width - 125) / horizontalSpan, this.scale / this.zoom * 2.3) * this.zoom;
      this.drawGround();
      this.drawSurfaces();
      this.drawBreakLines();
      this.drawAxes();
      this.drawPoint();
    }
  }
  FrequencySurface.palette = PALETTE;
  window.FrequencySurface = FrequencySurface;
})();
