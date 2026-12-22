/* 电子膨胀阀初始开度。仅按用户确认的公式计算。 */
(function (root) {
  'use strict';
  const INITIAL_DEFAULTS = Object.freeze({p357: 10, p358: -25, p359: 130, p360: 120, p361: 20, p362: 30});
  const MINIMUM_DEFAULTS = Object.freeze({p343: 65, p344: 70, p345: 70, p346: 70, p347: 70, p348: 70, p349: 70, p350: 8, p351: 1});
  const INITIAL_KEYS = Object.freeze(Object.keys(INITIAL_DEFAULTS));
  const MINIMUM_KEYS = Object.freeze(Object.keys(MINIMUM_DEFAULTS));
  const COOLING_DEFAULTS = Object.freeze({p352:null, p353:null, p354:null, p355:null, p356:null});
  const COOLING_KEYS = Object.freeze(Object.keys(COOLING_DEFAULTS));
  const HEATING_KEYS = Object.freeze([...INITIAL_KEYS,...MINIMUM_KEYS]);
  const DEFAULTS = Object.freeze({...INITIAL_DEFAULTS, ...MINIMUM_DEFAULTS, ...COOLING_DEFAULTS});
  const COOLING_BANDS = Object.freeze([
    {min:30,max:Infinity,parameter:'p353',label:'[30,+∞)'},
    {min:20,max:30,parameter:'p354',label:'[20,30)'},
    {min:10,max:20,parameter:'p355',label:'[10,20)'},
    {min:-Infinity,max:10,parameter:'p356',label:'(−∞,10)'}
  ].map(Object.freeze));
  const BOUNDS = Object.freeze({ambientMin: -30, ambientMax: 45, waterMin: 0, waterMax: 80, outletMin: 0, outletMax: 80, frequencyMax: 120});
  const AMBIENT_BREAKS = Object.freeze([-10, -5, 0, 5, 10]);
  const AMBIENT_EDGES = Object.freeze([BOUNDS.ambientMin, ...AMBIENT_BREAKS, BOUNDS.ambientMax]);
  const FREQUENCY_BREAKS = Object.freeze([30, 45, 60]);
  const MINIMUM_OFFSETS = Object.freeze([[0,0,1,2,3,3],[-1,-1,0,1,2,2],[-2,-2,-1,0,1,1],[-3,-3,-2,-1,0,0]]);
  const MINIMUM_PARAMETERS = Object.freeze(['p349','p348','p347','p346','p345','p344']);
  const BAND_FREQUENCIES = Object.freeze([60,45,30,0]);
  const FREQUENCY_LABELS = Object.freeze(['频率 ≥60 Hz','45≤频率<60 Hz','30≤频率<45 Hz','频率 <30 Hz']);
  function normalizeParams(input, fallback=DEFAULTS) {
    const source = input || {};
    return Object.fromEntries(Object.keys(DEFAULTS).map(key => {
      const value = Object.prototype.hasOwnProperty.call(source, key) ? source[key] : source[key.toUpperCase()];
      return [key, value === undefined && !INITIAL_KEYS.includes(key) ? (COOLING_KEYS.includes(key)?fallback[key]:DEFAULTS[key]) : value];
    }));
  }
  function floorSteps(value) {
    const nearest = Math.round(value);
    return Math.abs(value - nearest) <= Number.EPSILON * Math.max(1, Math.abs(value)) * 4 ? nearest : Math.floor(value);
  }
  function validate(p,mode='all') {
    const errors = [];
    if(mode!=='heating'){
      for(const key of COOLING_KEYS){
        if(p[key]===null)continue;
        if(!Number.isInteger(p[key])||p[key]<0)errors.push(key.toUpperCase()+' 需要非负整数');
      }
    }
    if(mode==='cooling')return errors;
    for (const key of HEATING_KEYS) if (!Number.isFinite(p[key])) errors.push(`${key.toUpperCase()} 需要填写有效数值`);
    if (Number.isFinite(p.p357) && Number.isFinite(p.p358) && p.p357 <= p.p358) errors.push('P357 必须大于 P358，才能形成环温插值区间');
    if (p.p359 < 0 || p.p360 < 0) errors.push('P359、P360 的基准开度不能小于 0');
    if (!Number.isInteger(p.p343) || p.p343 < 0) errors.push('P343 最小开度下限需要非负整数');
    if (['p344','p345','p346','p347','p348','p349'].some(k => p[k] < 0)) errors.push('P344～P349 的基础最小开度不能小于 0');
    return errors;
  }
  function coolingPoint(p, temperature) {
    if(!Number.isFinite(temperature))throw new Error('请输入有效温度');
    const band=COOLING_BANDS.find(b=>temperature>=b.min);
    const initial=p[band.parameter],minimum=p.p352;
    const ready=Number.isFinite(initial)&&Number.isFinite(minimum);
    const value=ready?Math.max(initial,minimum):null;
    return {temperature,band,initial,minimum,value,raised:ready&&minimum>initial};
  }
  function baseOpening(p, ambient) {
    if (ambient < p.p358) return p.p360;
    if (ambient < p.p357) return p.p360 + (p.p359 - p.p360) * (ambient - p.p358) / (p.p357 - p.p358);
    return p.p359;
  }
  function validWater(t) {
    return Number.isFinite(t) && t >= BOUNDS.waterMin && t <= BOUNDS.waterMax;
  }
  function shiftWater(t,delta) {
    const sum=t+delta, rounded=Number(sum.toFixed(12));
    return Math.abs(sum-rounded)<=4*Number.EPSILON*Math.max(1,Math.abs(t),Math.abs(delta))?rounded:sum;
  }
  function inletWindow(delta = 0) {
    if (!Number.isFinite(delta) || Math.abs(delta)>BOUNDS.waterMax-BOUNDS.waterMin) throw new Error('进出水温差须在 −80～80°C 之间');
    return {from:Math.max(BOUNDS.waterMin,BOUNDS.outletMin-delta),to:Math.min(BOUNDS.waterMax,shiftWater(BOUNDS.outletMax,-delta))};
  }
  function outletAt(inlet,delta) {
    if(!validWater(inlet))throw new Error('进水温度须在 0～80°C 之间');
    const {from,to}=inletWindow(delta);
    if(inlet<from||inlet>to)throw new Error('联动出水超出 0～80°C，请调整进水温度或温差');
    // 端点直接返回精确的出水边界，避免小数加减的浮点尾差。
    if(inlet===from&&delta<0)return BOUNDS.outletMin;
    if(inlet===to&&delta>0)return BOUNDS.outletMax;
    return shiftWater(inlet,delta);
  }
  function correction(p, water) {
    if(!validWater(water))throw new Error('进水温度须在 0～80°C 之间');
    if (water < 25) return p.p361;
    if (water < 45) return p.p361 * (45 - water) / 20;
    if (water < 70) return -p.p362 * (water - 45) / 25;
    return -p.p362;
  }
  function corrected(p, ambient, water) {
    const base = baseOpening(p, ambient);
    const percent = correction(p, water);
    const raw = base * (1 + percent / 100);
    // 修正浮点运算把数学整数算成 88.99999999999999 之类的微小误差。
    const value = floorSteps(raw);
    return {base, percent, raw, value};
  }
  function minimumBase(p, ambient, frequency) {
    if (!Number.isFinite(ambient)) throw new Error('请输入有效环温 TA');
    if (!Number.isFinite(frequency) || frequency < 0) throw new Error('压缩机频率需要填写非负数值');
    const index = AMBIENT_BREAKS.findIndex(edge => ambient < edge);
    const column = index === -1 ? AMBIENT_BREAKS.length : index;
    const band = BAND_FREQUENCIES.findIndex(lower => frequency >= lower);
    const parameter = MINIMUM_PARAMETERS[column];
    const offset = MINIMUM_OFFSETS[band][column];
    const base45 = p[parameter] + offset * p.p350;
    return {ambient, frequency, band, column, parameter, offset, base45};
  }
  function minimum(p, ambient, outlet, frequency) {
    const base = minimumBase(p, ambient, frequency);
    if (!validWater(outlet)) throw new Error('出水温度须在 0～80°C 之间');
    const correction = (45 - outlet) * p.p351;
    const raw = base.base45 + correction;
    const rounded = floorSteps(raw);
    const value = Math.max(p.p343, rounded);
    return {...base, outlet, correction, raw, rounded, value, limited: rounded < p.p343};
  }
  function combined(p, ambient, inlet, frequency = 45, delta = null) {
    const initial = point(p, ambient, inlet);
    if (delta === null || delta === undefined) return {...initial, initial: initial.value, minimum: null, outlet: null, linked: false, raised: false};
    if (!Number.isFinite(delta)) throw new Error('进出水温差需要有效数值，留空可取消联动');
    const outlet = outletAt(inlet, delta);
    const min = minimum(p, ambient, outlet, frequency);
    return {...initial, initial: initial.value, minimum: min.value, minimumDetail: min, outlet, value: Math.max(initial.value, min.value), linked: true, raised: min.value > initial.value};
  }
  function makeGrid(p, options = {}) {
    const errors = validate(p,'heating');
    if (errors.length) throw new Error(errors.join('；'));
    const water = sampledAxis(BOUNDS.waterMin,BOUNDS.waterMax);
    const ambient = Array.from({length: 76}, (_, i) => 45 - i);
    const linked = options.delta !== null && options.delta !== undefined;
    if (linked && (!Number.isFinite(options.delta) || !Number.isFinite(options.frequency) || options.frequency < 0)) throw new Error('温差联动需要有效温差和运行频率');
    const {from,to}=inletWindow(linked?options.delta:0);
    const valid=t=>t>=from&&t<=to;
    const rawValues = ambient.map(a => water.map(t => valid(t)?corrected(p,a,t).value:null));
    const minimumValues = linked ? ambient.map(a => water.map(t =>
      valid(t)?minimum(p,a,outletAt(t,options.delta),options.frequency).value:null
    )) : null;
    const values = linked ? rawValues.map((row,r) => row.map((v,c) => v===null?null:Math.max(v,minimumValues[r][c]))) : rawValues;
    const flat = values.flat().filter(Number.isFinite);
    const min = Math.min(...flat), max = Math.max(...flat);
    return {water, ambient, values, rawValues, minimumValues, min, max, from, to, count:flat.length, linked, delta: linked ? options.delta : null, frequency: options.frequency ?? 45};
  }
  function plotRanges(outlet = 45, frequency = 45) {
    return {outletMin:BOUNDS.outletMin,outletMax:BOUNDS.outletMax,frequencyMax:Math.max(BOUNDS.frequencyMax,Number.isFinite(frequency)?Math.ceil(frequency/15)*15:0)};
  }
  const LEFT_OFFSET = 0.000001;
  // 查表使用分界点左右各自的采样值，绘图时把两侧对齐到同一坐标。
  function stepPositions(nodes, breaks) {
    const positions = nodes.slice();
    for (const edge of breaks) {
      const i = nodes.indexOf(edge);
      if(i>0 && nodes.includes(edge-LEFT_OFFSET))positions[i-1]=edge;
    }
    return positions;
  }
  function sampledAxis(min, max, breaks = [], count = 120, extra = []) {
    const step = Math.max(1, Math.ceil((max - min) / count));
    const values = [min,max,...extra];
    for (let v = min; v <= max; v += step) values.push(v);
    for (const v of breaks) if (v > min && v < max) values.push(v - LEFT_OFFSET, v);
    return [...new Set(values.filter(v => Number.isFinite(v) && v >= min && v <= max))].sort((a,b)=>a-b);
  }
  // 每个分段内部的 P343 边界满足 base45 + (45 - 出水) × P351 = P343。
  function clampOutlet(p, ambient, frequency) {
    return 45 + (minimumBase(p, ambient, frequency).base45 - p.p343) / p.p351;
  }
  // 同一频率档内，沿 TA 分段绘制 P343 边界。出水轴用 delta=0，进水轴减去温差。
  function linkedClampSegments(p, frequency, delta, min=BOUNDS.waterMin, max=BOUNDS.waterMax) {
    if (p.p351 === 0) return [];
    const {from:lo,to:hi}=inletWindow(delta);
    min=Math.max(min,lo);max=Math.min(max,hi);
    const segments = [];
    for (let i = 0; i < AMBIENT_EDGES.length - 1; i++) {
      const from = AMBIENT_EDGES[i], to = AMBIENT_EDGES[i+1];
      const x = clampOutlet(p, from, frequency) - delta;
      if (x >= min && x <= max) segments.push({x, from, to});
    }
    return segments;
  }
  function makeMinimumSurfaces(p,range=plotRanges()){
    const errors=validate(p,'heating');
    if(errors.length)throw new Error(errors.join('；'));
    range={...range,outletMin:BOUNDS.outletMin,outletMax:BOUNDS.outletMax};
    const water=sampledAxis(range.outletMin,range.outletMax);
    const ambient=sampledAxis(BOUNDS.ambientMin,BOUNDS.ambientMax).reverse();
    const bands=BAND_FREQUENCIES.map((frequency,band)=>{
      const rows=new Map();
      // 各环温段内数值相同，只计算六行。表格保留每一度的环温坐标。
      const values=ambient.map(a=>{
        const column=minimumBase(p,a,frequency).column;
        if(!rows.has(column))rows.set(column,water.map(t=>minimum(p,a,t,frequency).value));
        return rows.get(column);
      });
      const flat=[...rows.values()].flat();
      const clamps=linkedClampSegments(p,frequency,0,range.outletMin,range.outletMax);
      return {band,frequency,label:FREQUENCY_LABELS[band],values,clamps,min:Math.min(...flat),max:Math.max(...flat)};
    });
    return {water,ambient,bands,range,min:Math.min(...bands.map(b=>b.min)),max:Math.max(...bands.map(b=>b.max))};
  }
  function minimumSurfaceCsv(grid,band){
    const surface=grid.bands[band];
    if(!surface)throw new Error('请选择有效的频率区间');
    const heading=surface.label+' · 环温 TA (°C) / 出水 Tw_outlet (°C),'+grid.water.join(',');
    return '\uFEFF'+[heading,...grid.ambient.map((a,r)=>[a,...surface.values[r]].join(','))].join('\r\n');
  }
  function makeMinimumGrid(p, ambient, range = plotRanges()) {
    const errors=validate(p,'heating');if(errors.length)throw new Error(errors.join('；'));
    range={...range,outletMin:BOUNDS.outletMin,outletMax:BOUNDS.outletMax};
    const water=sampledAxis(range.outletMin,range.outletMax);
    const frequencies=BAND_FREQUENCIES;
    const values=frequencies.map(f=>water.map(t=>minimum(p,ambient,t,f).value));
    const flat=values.flat();
    return {ambient,water,frequencies,labels:[...FREQUENCY_LABELS],values,min:Math.min(...flat),max:Math.max(...flat),range};
  }
  function point(p, ambient, water) {
    if (!Number.isFinite(ambient) || !Number.isFinite(water)) throw new Error('请输入当前环温和水温');
    if (ambient < -30 || ambient > 45 || !validWater(water)) throw new Error('定位范围：环温 −30～45°C，进水 0～80°C');
    return corrected(p, ambient, water);
  }
  function csv(grid, metric = 'final') {
    const values=metric==='raw'?grid.rawValues:metric==='minimum'?grid.minimumValues:grid.values;
    if(!values)throw new Error('请填写温差后再导出关联的最小开度');
    return '\uFEFF' + ['环温TA(°C) / 进水温度Tw_inlet(°C),' + grid.water.join(','), ...grid.ambient.map((a, i) => [a, ...values[i]].join(','))].join('\r\n');
  }
  function minimumCsv(grid) {return '\uFEFF'+['环温TA='+grid.ambient+'°C · 运行频率分段 / 出水Tw_outlet(°C),'+grid.water.join(','),...grid.labels.map((label,r)=>[label,...grid.values[r]].join(','))].join('\r\n');}
  // 区间是整数网格的无损分组，保留每个原始索引到可见行列的映射。
  function tableLayout(data,compact=true) {
    const {xValues:xs,yValues:ys,values}=data;
    function groupAxis(axis,equal,hasData,breaks=[],frequency=false) {
      const groups=[],index=[],min=Math.min(...axis),max=Math.max(...axis);
      for(let start=0,end;start<axis.length;start=end+1) {
        end=start;
        if(compact)while(end+1<axis.length&&equal(end,end+1))end++;
        // 环温、频率在表中从大到小排列。判断等号归属时仍然从低到高看。
        const low=Math.min(axis[start],axis[end]),high=Math.max(axis[start],axis[end]);
        const merged=start!==end,valid=hasData(start);
        // 非整数分界注明原值，归到右侧首个整数网格。区间内部的分界也保留。
        const knots=valid?breaks.filter(v=>v>=min&&Math.ceil(v)>=low&&v<=high):[];
        if(valid&&merged&&!frequency&&low>min&&!knots.some(v=>Math.ceil(v)===low))knots.unshift(low);
        const highEdge=merged&&!frequency&&low===min&&knots.includes(high);
        // 包含 25℃ 或 P358 的低温平台用闭上界，不能把等号挪到下一格。
        const closed=!frequency&&(high===max||knots.includes(high));
        const upper=frequency?(start===0?Infinity:axis[start-1]):closed?high:high+1;
        const representative=axis[start]===(highEdge?high:low)?start:end;
        groups.push({start,end,low,high,upper,closed,merged,representative,knots,valid});
        for(let i=start;i<=end;i++)index[i]=groups.length-1;
      }
      return {groups,index};
    }
    const rows=groupAxis(ys,(a,b)=>values[a].every((v,i)=>v===values[b][i]),
      i=>values[i].some(v=>v!==null),data.yKnots,data.categorical);
    const cols=groupAxis(xs,(a,b)=>values.every(row=>row[a]===row[b]),
      i=>values.some(row=>row[i]!==null),data.xKnots);
    // 限幅边界因工况而异，只标实际触及下限的格子。相等时归入未抬升侧。
    const boundaries=new Map(),limits=data.limits;
    if(limits){
      const {minimum,raw,floor}=limits;
      const raised=(i,j)=>minimum[i]?.[j]!=null&&raw[i][j]<minimum[i][j];
      const add=(r,c,kind)=>{
        const key=rows.index[r]*cols.groups.length+cols.index[c];
        boundaries.set(key,(boundaries.get(key)||0)|kind);
      };
      for(let r=0;r<ys.length;r++)for(let c=0;c<xs.length;c++){
        const row=minimum[r],m=row[c];
        if(m===null)continue;
        if(m===floor&&(!raw||raw[r][c]<=m)&&(row[c-1]>floor||row[c+1]>floor))add(r,c,1);
        if(raw&&raw[r][c]>=m){
          if(raised(r,c-1)||raised(r,c+1)||raised(r-1,c)||raised(r+1,c))add(r,c,2);
        }
      }
    }
    return {rows,cols,boundaries};
  }
  // 精简模式沿用区间表头。每个坐标都指向一个合并矩形，便于反查工况。
  function mergeTableCells(data,layout) {
    const rows=layout.rows.groups,cols=layout.cols.groups;
    const grid=[];
    let count=0;
    for(let r=0;r<rows.length;r++){
      const values=data.values[rows[r].representative],line=[];
      for(let c=0;c<cols.length;){
        const value=values[cols[c].representative];
        let end=c+1;
        while(end<cols.length&&values[cols[end].representative]===value)end++;
        const above=grid[r-1]?.[c];
        // 只有连续区段等宽且完全对齐时才能向下延伸，阶梯形区域分成多个矩形。
        let cell;
        if(above&&above.c===c&&above.colSpan===end-c&&above.value===value){
          cell=above;cell.rowSpan++;
        }else{
          cell={r,c,rowSpan:1,colSpan:end-c,value};count++;
        }
        for(;c<end;c++)line.push(cell);
      }
      grid.push(line);
    }
    return {grid,count};
  }
  const api = Object.freeze({tableLayout,mergeTableCells,DEFAULTS,HEATING_KEYS,COOLING_KEYS,COOLING_BANDS,coolingPoint,INITIAL_KEYS,MINIMUM_KEYS,BOUNDS,AMBIENT_BREAKS,AMBIENT_EDGES,FREQUENCY_BREAKS,BAND_FREQUENCIES,FREQUENCY_LABELS,validWater,shiftWater,inletWindow,outletAt,normalizeParams,floorSteps,validate,baseOpening,correction,corrected,minimumBase,minimum,combined,makeGrid,plotRanges,sampledAxis,stepPositions,makeMinimumSurfaces,minimumSurfaceCsv,linkedClampSegments,makeMinimumGrid,point,csv,minimumCsv});
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.EEVModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
