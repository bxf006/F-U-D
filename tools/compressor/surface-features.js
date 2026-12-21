/**
 * 曲面拐点线：使用未取整的频率识别分段折痕，避免把每个整数台阶当作拐点。
 * 覆盖温度分界点、环温/水温下限取最大值的交界、静音限幅和下限优先交界。
 * fitBreakLines 将折痕贴到绘图网格，并为跳变前、后的台阶边缘分别描线。
 * 标记线与曲面共享高度和分段节点，不改动实际计算公式。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./calculations.js'));
  else root.SurfaceFeatures = factory(root.CompressorLogic);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (L) {
  'use strict';
  function buildBreakLines(config, state, quietLimits) {
    const p = config.parameters;
    const cache = new Map();
    const initialCache = new Map();
    const hasInitial = L.validInitialSettings(state);
    const resultAt = (ta, tw) => {
      const key = `${ta},${tw}`;
      if (!cache.has(key)) cache.set(key, L.calculate(config, { ...state, ta, tw }, quietLimits));
      return cache.get(key);
    };
    const initialAt = (ta, tw) => {
      const key = `${ta},${tw}`;
      if (!initialCache.has(key)) initialCache.set(key, L.calculateInitialFrequency(config, { ...state, ta, tw }, quietLimits));
      return initialCache.get(key);
    };
    const height = (kind, ta, tw) => {
      if (kind === 'initial') return initialAt(ta, tw).rawFrequency;
      const r = resultAt(ta, tw);
      return kind === 'lower' ? r.rawLower : Math.max(r.rawUpper, r.rawLower);
    };
    const taBreaks = state.mode === 'cooling'
      ? [p.P278, p.P279, p.P283, p.P284, p.P293, 15, 35]
      : [p.P263, p.P264, p.P265, p.P266, p.P271, p.P272, -15, 5];
    const xs = [...new Set([...Array.from({ length: 31 }, (_, i) => -30 + i * 2.5), ...taBreaks.filter(x => x >= -30 && x <= 45)])].sort((a, b) => a - b);
    const initialWaterBreaks = L.initialWaterBreaks(state).filter(tw => tw > 0 && tw < 80);
    const ys = [...new Set([...Array.from({ length: 33 }, (_, i) => i * 2.5), ...initialWaterBreaks])].sort((a, b) => a - b);
    const lines = [];

    function isCrease(kind, a, b) {
      const ta = (a[0] + b[0]) / 2, tw = (a[1] + b[1]) / 2;
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 1e-8) return false;
      const nx = -(b[1] - a[1]) / length, ny = (b[0] - a[0]) / length;
      const eps = 0.008;
      if (ta - Math.abs(nx * eps) <= -30 || ta + Math.abs(nx * eps) >= 45 || tw - Math.abs(ny * eps) <= 0 || tw + Math.abs(ny * eps) >= 80) return false;
      const mid = height(kind, ta, tw);
      const left = height(kind, ta - nx * eps, tw - ny * eps);
      const right = height(kind, ta + nx * eps, tw + ny * eps);
      return Math.abs(left + right - 2 * mid) > eps * 0.0005;
    }

    function addLine(kind, points) {
      let part = [];
      for (let i = 0; i < points.length - 1; i++) {
        if (isCrease(kind, points[i], points[i + 1])) {
          if (!part.length) part.push(points[i]);
          part.push(points[i + 1]);
        } else if (part.length) { lines.push({ kind, points: part }); part = []; }
      }
      if (part.length) lines.push({ kind, points: part });
    }

    for (const kind of hasInitial ? ['upper', 'lower', 'initial'] : ['upper', 'lower']) {
      for (const ta of new Set(taBreaks)) if (ta > -30 && ta < 45) addLine(kind, ys.map(tw => [ta, tw]));
      if (state.mode !== 'cooling') for (const tw of [30, 50]) addLine(kind, xs.map(ta => [ta, tw]));
      if (kind === 'initial') for (const tw of initialWaterBreaks) addLine(kind, xs.map(ta => [ta, tw]));
    }

    const contours = [
      // 下限优先带来的上限折痕。
      { kinds: hasInitial ? ['upper', 'initial'] : ['upper'], value: (ta, tw) => { const r = resultAt(ta, tw); return r.rawUpper - r.rawLower; } }
    ];
    if (state.mode !== 'cooling') contours.push({
      kinds: hasInitial ? ['upper', 'lower', 'initial'] : ['upper', 'lower'], value: (ta, tw) => { const r = resultAt(ta, tw); return r.lowerAmbient - r.lowerWater; }
    });
    if (state.functionMode === 'quiet') {
      const cap = L.quietLimit(config, state.mode, state.quietLevel, quietLimits);
      contours.push({ kinds: hasInitial ? ['upper', 'initial'] : ['upper'], value: (ta, tw) => L.calculate(config, { ...state, functionMode: 'eco', quietLevel: -1, ta, tw }, quietLimits).rawUpper - cap });
    }
    if (hasInitial) {
      contours.push({ kinds:['initial'], value:(ta, tw) => {
        const bounds = resultAt(ta, tw);
        return initialAt(ta, tw).rawFormula - Math.max(bounds.rawUpper, bounds.rawLower);
      } });
      contours.push({ kinds:['initial'], value:(ta, tw) => initialAt(ta, tw).rawFormula - resultAt(ta, tw).rawLower });
    }

    // 对各交界函数做等值线提取。分段节点已加入网格，线性段的根用二分定位。
    for (const contour of contours) {
      const values = ys.map(tw => xs.map(ta => contour.value(ta, tw)));
      for (let j = 0; j < ys.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) {
        const corners = [[xs[i], ys[j]], [xs[i + 1], ys[j]], [xs[i + 1], ys[j + 1]], [xs[i], ys[j + 1]]];
        const fs = [values[j][i], values[j][i + 1], values[j + 1][i + 1], values[j + 1][i]];
        const intersections = [];
        const push = point => { if (!intersections.some(other => Math.hypot(other[0] - point[0], other[1] - point[1]) < 1e-7)) intersections.push(point); };
        for (let edge = 0; edge < 4; edge++) {
          const next = (edge + 1) % 4;
          let fa = fs[edge], fb = fs[next];
          if (Math.abs(fa) < 1e-9 && Math.abs(fb) < 1e-9) continue;
          if (Math.abs(fa) < 1e-9) { push(corners[edge]); continue; }
          if (Math.abs(fb) < 1e-9) { push(corners[next]); continue; }
          if (fa * fb >= 0) continue;
          let a = corners[edge], b = corners[next];
          for (let k = 0; k < 28; k++) {
            const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            const fm = contour.value(mid[0], mid[1]);
            if (fa * fm <= 0) { b = mid; fb = fm; } else { a = mid; fa = fm; }
          }
          push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        }
        if (intersections.length === 2) for (const kind of contour.kinds) addLine(kind, intersections);
      }
    }
    return lines;
  }
  function interval(nodes, value) {
    let lo = 0, hi = nodes.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (nodes[mid] <= value) lo = mid; else hi = mid;
    }
    return Math.min(nodes.length - 2, Math.max(0, lo));
  }

  /** 与 drawSurfaces / pickSurface 相同的四边形对角线划分，返回实际网格高度。 */
  function meshHeight(mesh, kind, ta, tw) {
    const { xs, ys, grids } = mesh;
    const i = interval(xs, ta), j = interval(ys, tw);
    const u = Math.max(0, Math.min(1, (ta - xs[i]) / (xs[i + 1] - xs[i])));
    const v = Math.max(0, Math.min(1, (tw - ys[j]) / (ys[j + 1] - ys[j])));
    const grid = grids[kind];
    const a = grid[j][i], b = grid[j][i + 1], c = grid[j + 1][i + 1], d = grid[j + 1][i];
    return u >= v ? a + u * (b - a) + v * (c - b) : a + u * (c - d) + v * (d - a);
  }

  /** 在网格行、列和三角形边处插入顶点，禁止直接跨格连一条斜线。 */
  function traceOnMesh(points, mesh, kind) {
    const output = [];
    const append = point => {
      const previous = output[output.length - 1];
      if (!previous || Math.hypot(point[0] - previous[0], point[1] - previous[1], point[2] - previous[2]) > 1e-9) output.push(point);
    };
    for (let index = 0; index < points.length - 1; index++) {
      const a = points[index], b = points[index + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      if (Math.hypot(dx, dy) < 1e-10) continue;
      const cuts = [0, 1];
      const add = t => { if (t > 1e-10 && t < 1 - 1e-10) cuts.push(t); };
      if (Math.abs(dx) > 1e-12) for (const x of mesh.xs) add((x - a[0]) / dx);
      if (Math.abs(dy) > 1e-12) for (const y of mesh.ys) add((y - a[1]) / dy);
      const ordered = [...new Set(cuts)].sort((x, y) => x - y);
      const finalCuts = [...ordered];
      for (let k = 0; k < ordered.length - 1; k++) {
        const t0 = ordered[k], t1 = ordered[k + 1], mid = (t0 + t1) / 2;
        const i = interval(mesh.xs, a[0] + dx * mid), j = interval(mesh.ys, a[1] + dy * mid);
        const width = mesh.xs[i + 1] - mesh.xs[i], depth = mesh.ys[j + 1] - mesh.ys[j];
        const side = t => (a[0] + dx * t - mesh.xs[i]) / width - (a[1] + dy * t - mesh.ys[j]) / depth;
        const f0 = side(t0), f1 = side(t1);
        if (f0 * f1 < -1e-16) finalCuts.push(t0 + (t1 - t0) * f0 / (f0 - f1));
      }
      for (const t of [...new Set(finalCuts)].sort((x, y) => x - y)) {
        const ta = a[0] + dx * t, tw = a[1] + dy * t;
        append([ta, tw, meshHeight(mesh, kind, ta, tw)]);
      }
    }
    return output;
  }

  /**
   * 输出带高度的标记路径。窄网格带是绘图器为跳变保留的台阶立面：
   * 在其两侧各画一条边线，使相邻阶梯平面各自具有进入和离开边线。
   */
  function fitBreakLines(lines, mesh) {
    const fitted = [], seen = new Set();
    const emit = (feature, path, edge = 'single', boundary = null) => {
      const points = traceOnMesh(path, mesh, feature.kind);
      if (points.length < 2) return;
      const key = `${feature.kind}:${points.map(point => point.map(value => value.toFixed(8)).join(',')).join(';')}`;
      if (seen.has(key)) return;
      seen.add(key); fitted.push({ kind:feature.kind, points, edge, boundary });
    };
    for (const feature of lines) {
      if (!mesh.grids[feature.kind]?.length || feature.points.length < 2) continue;
      const fixedAxis = feature.points.every(point => Math.abs(point[0] - feature.points[0][0]) < 1e-7) ? 0 : feature.points.every(point => Math.abs(point[1] - feature.points[0][1]) < 1e-7) ? 1 : -1;
      if (fixedAxis < 0) { emit(feature, feature.points); continue; }
      const nodes = fixedAxis === 0 ? mesh.xs : mesh.ys;
      const value = feature.points[0][fixedAxis];
      const index = nodes.findIndex(node => Math.abs(node - value) < 1e-7);
      const pairs = [];
      if (index > 0 && nodes[index] - nodes[index - 1] <= 0.00201) pairs.push([nodes[index - 1], nodes[index]]);
      if (index >= 0 && index < nodes.length - 1 && nodes[index + 1] - nodes[index] <= 0.00201) pairs.push([nodes[index], nodes[index + 1]]);
      if (!pairs.length) { emit(feature, feature.points); continue; }

      // 原路径先按网格切开；每个小段只在实际存在高度差时生成双边线。
      const base = traceOnMesh(feature.points, mesh, feature.kind);
      const segments = [];
      const shifted = (point, coordinate) => { const result = point.slice(0, 2); result[fixedAxis] = coordinate; return result; };
      for (let k = 0; k < base.length - 1; k++) {
        const a = base[k], b = base[k + 1];
        const pair = pairs.find(([before, after]) => [a, b].some(point => {
          const left = shifted(point, before), right = shifted(point, after);
          return Math.abs(meshHeight(mesh, feature.kind, ...left) - meshHeight(mesh, feature.kind, ...right)) > 0.5;
        }));
        segments.push({ a, b, pair });
      }
      let group = null;
      const flush = () => {
        if (!group) return;
        if (!group.pair) emit(feature, group.points);
        else {
          const boundary = { axis:fixedAxis === 0 ? 'ta' : 'tw', value:nodes[index] };
          emit(feature, group.points.map(point => shifted(point, group.pair[0])), 'before', boundary);
          emit(feature, group.points.map(point => shifted(point, group.pair[1])), 'after', boundary);
        }
        group = null;
      };
      for (const segment of segments) {
        const key = segment.pair ? segment.pair.join(',') : 'single';
        if (!group || group.key !== key) { flush(); group = { key, pair:segment.pair, points:[segment.a, segment.b] }; }
        else group.points.push(segment.b);
      }
      flush();
    }
    return fitted;
  }

  return { buildBreakLines, meshHeight, traceOnMesh, fitBreakLines };
});
