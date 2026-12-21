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
      if(number>=min && number<=max) set.add(number);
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
    const features = F.buildBreakLines(config, state, quietLimits).map(line => ({...line, points:line.points.map(p => [p[0],p[1]+(line.kind==='initial' ? (state.waterAxisOffset||0):0)])}));
    const rowNodes=new Set(ROWS), columnNodes=new Set(COLUMNS);
    for(const line of features) {
      if(line.points.every(p=>Math.abs(p[0]-line.points[0][0])<1e-6)) rowNodes.add(snap(line.points[0][0]));
      if(line.points.every(p=>Math.abs(p[1]-line.points[0][1])<1e-6) && line.points[0][1]>=0 && line.points[0][1]<=80) columnNodes.add(snap(line.points[0][1]));
    }
    const rows=[...rowNodes].sort((a,b)=>a-b), columns=[...columnNodes].sort((a,b)=>a-b);
    const tables = { upper:[], lower:[], initial:[] };
    for (const ta of rows) {
      const row = { upper:[], lower:[], initial:[] };
      for (const tw of columns) {
        const current = { ...state, ta, tw };
        const bounds = L.calculate(config, current, quietLimits);
        row.upper.push(bounds.upper); row.lower.push(bounds.lower);
        const outlet = tw-(state.waterAxisOffset||0);
        row.initial.push(available.initial && outlet>=0 && outlet<=80 ? L.calculateInitialFrequency(config, {...current,tw:outlet}, quietLimits).frequency : null);
      }
      for (const kind of Object.keys(tables)) tables[kind].push(row[kind]);
    }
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
    return { rows, columns, tables, marks, available };
  }

  function csv(grid, kind) {
    return '\uFEFF' + [[`TA(℃) / ${kind==='initial'?'Tw':'Tw_outlet'}(℃)`, ...grid.columns].join(','), ...grid.rows.map((ta, row) => [ta, ...grid.tables[kind][row].map(value => value === null ? '' : value)].join(','))].join('\r\n');
  }

  /** 只合并逐项相同的相邻温度，拐点必须作为新区间的起点保留。 */
  function compressGrid(grid, kind) {
    const values=grid.tables[kind], marks=grid.marks[kind];
    const group=(nodes, equal, boundaries)=>{
      const groups=[];
      nodes.forEach((v,i)=>{
        const previous=groups.at(-1);
        if(previous && !boundaries.has(v) && equal(i-1,i)) previous.indices.push(i);
        else groups.push({start:v,indices:[i]});
      });
      groups.forEach((g,i)=>{g.end=nodes[g.indices.at(-1)];g.next=groups[i+1]?.start;});
      return groups;
    };
    return {
      rows:group(grid.rows,(a,b)=>values[a].every((v,i)=>v===values[b][i]),marks.rows),
      columns:group(grid.columns,(a,b)=>values.every(row=>row[a]===row[b]),marks.columns)
    };
  }
  const number = v => Number(v.toFixed(4));
  function intervalLabel(g, axis) {
    if(g.indices.length===1) return String(number(g.start));
    return g.next===undefined ? `[${number(g.start)},${number(g.end)}]` : `[${number(g.start)},${number(g.next)})`;
  }

  // 四邻域连通分区：相同数值即使形成 L 形也归并为一个色块，不局限于矩形。
  function mergeRegions(grid,kind) {
    const {rows,columns}=compressGrid(grid,kind), labels=rows.map(()=>columns.map(()=>-1)),regions=[];
    const valueAt=(r,c)=>grid.tables[kind][rows[r].indices[0]][columns[c].indices[0]];
    for(let r=0;r<rows.length;r++)for(let c=0;c<columns.length;c++) {
      if(labels[r][c]>=0)continue;
      const region={value:valueAt(r,c),cells:[]},id=regions.length,queue=[[r,c]];
      labels[r][c]=id;
      for(let i=0;i<queue.length;i++){
        const [y,x]=queue[i];region.cells.push([y,x]);
        for(const [dy,dx] of [[-1,0],[1,0],[0,-1],[0,1]]){
          const ny=y+dy,nx=x+dx;
          if(ny<0||ny>=rows.length||nx<0||nx>=columns.length||labels[ny][nx]>=0||valueAt(ny,nx)!==region.value)continue;
          labels[ny][nx]=id;queue.push([ny,nx]);
        }
      }
      regions.push(region);
    }
    return {rows,columns,labels,regions};
  }

  class FrequencyDataTable {
    constructor({onPick,onFunctionChange}) {
      this.onPick=onPick;this.onFunctionChange=onFunctionChange;this.panels=new Map();this.point=null;
      this.$=id=>document.getElementById(id);
      this.$('table-function-select').addEventListener('change',e=>onFunctionChange(e.target.value));
      for(const kind of ['upper','lower','initial']) {
        const panel=document.createElement('details');panel.className='frequency-kind';panel.dataset.kind=kind;
        const summary=document.createElement('summary');summary.textContent=kind==='upper'?'频率上限':NAMES[kind];
        const status=document.createElement('p');status.className='table-status';
        const actions=document.createElement('div');actions.className='data-footer';
        const axis=document.createElement('span');
        const locate=document.createElement('button');locate.type='button';locate.className='text-button';locate.textContent='定位当前工况';
        const download=document.createElement('button');download.type='button';download.className='icon-button';download.textContent='导出 CSV';
        actions.append(axis,locate,download);
        const scroll=document.createElement('div');scroll.className='frequency-table-scroll';
        const table=document.createElement('table');table.className='frequency-table';scroll.append(table);
        const tabs=document.createElement('div');tabs.className='compact-tabs';tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label',NAMES[kind]+'显示格式');
        for(const [mode,name]of [['standard','区间格式'],['compact','极致精简']]){
          const button=document.createElement('button');button.type='button';button.dataset.view=mode;button.textContent=name;button.setAttribute('role','tab');
          button.onclick=()=>{info.mode=mode;this.render();if(info.panel.open)this.locate(info);};tabs.append(button);
        }
        const compact=document.createElement('div');compact.className='compact-view';scroll.append(compact);
        panel.append(summary,tabs,status,actions,scroll);this.$('frequency-panels').append(panel);
        const info={panel,status,scroll,table,axis,download,tabs,compact,mode:'standard',cells:new Map()};this.panels.set(kind,info);
        locate.onclick=()=>this.locate(info);
        scroll.addEventListener('scroll',()=>this.updateCompactHeaders(info),{passive:true});
        panel.addEventListener('toggle',()=>{if(panel.open){if(info.mode==='compact'&&this.data&&!this.invalid&&this.data.available[kind]){this.renderCompact(kind,info);this.setPoint(this.point);}this.locate(info);}});
        download.onclick=()=>{
          if(!this.data || this.invalid || !this.data.available[kind]) return;
          const url=URL.createObjectURL(new Blob([csv(this.data,kind)],{type:'text/csv;charset=utf-8'}));
          const a=document.createElement('a');a.href=url;a.download=`${MODES[this.state.mode]}_${FUNCTIONS[this.state.functionMode]}_${NAMES[kind]}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
        };
        table.addEventListener('keydown',e=>{
          const cell=e.target.closest('td[data-ta]');if(!cell)return;
          if(e.key==='Enter'||e.key===' '){e.preventDefault();cell.click();return;}
          if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)||!this.point)return;
          e.preventDefault();
          const ta=Math.max(-30,Math.min(45,this.point.ta+(e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0)));
          const tw=this.point.tw+(e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0);
          if(tw<0||tw>80 || (kind==='initial' && (tw+(this.state.waterAxisOffset||0)<0 || tw+(this.state.waterAxisOffset||0)>80)))return;
          this.onPick({ta,tw,functionMode:this.state.functionMode});info.selected?.focus({preventScroll:true});this.locate(info);
        });
        table.onclick=e=>{
          const cell=e.target.closest('td[data-ta]');if(!cell) return;
          const water=Number(cell.dataset.tw),offset=this.state.waterAxisOffset||0;
          const outlet=kind==='initial'?water-offset:water;
          if(outlet>=0 && outlet<=80) this.onPick({ta:Number(cell.dataset.ta),tw:outlet,functionMode:this.state.functionMode});
        };
      }
    }
    setData(config,state,quietLimits) {
      this.state={...state};
      const select=this.$('table-function-select'), modes=state.functionModes||[state.functionMode];
      if([...select.options].map(o=>o.value).join()!==modes.join()) {
        select.replaceChildren();for(const mode of modes){const o=document.createElement('option');o.value=mode;o.textContent=FUNCTIONS[mode];select.append(o);}
      }
      select.value=state.functionMode;select.disabled=modes.length===1;
      const key=JSON.stringify([state.mode,state.functionMode,state.quietLevel,state.targetTw,state.deltaTwHpOff,state.waterAxisOffset,config.parameters,quietLimits]);
      if(key!==this.key || this.invalid){this.data=buildFrequencyGrid(config,state,quietLimits);this.key=key;this.invalid='';this.render();}
    }
    invalidate(message){this.invalid=message;this.render();}
    render() {
      if(this.state) this.$('table-context').textContent=`${MODES[this.state.mode]} · ${FUNCTIONS[this.state.functionMode]} · 温度间隔1℃，插入精确拐点；合并相同相邻行列 · Hz`;
      for(const [kind,info] of this.panels) {
        for(const button of info.tabs.children){const active=button.dataset.view===info.mode;button.classList.toggle('selected',active);button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;}
        info.table.hidden=info.mode!=='standard';info.compact.hidden=info.mode!=='compact';
        const valid=this.data && !this.invalid && this.data.available[kind];
        info.status.hidden=!!valid;info.scroll.hidden=!valid;info.download.disabled=!valid;
        info.status.textContent=this.invalid || '请填写有效的初始频率查询参数。';info.cells.clear();
        if(!valid) continue;
        const {rows,columns}=compressGrid(this.data,kind),marks=this.data.marks[kind];
        const waterName=kind==='initial'?'Tw':'Tw_outlet';
        info.axis.textContent=`行：室外环温TA；列：${kind==='initial'?'一次侧总供水Tw':'板换出水Tw_outlet'}（℃）`;
        info.table.dataset.kind=kind;
        const head=document.createElement('thead'),tr=document.createElement('tr'),corner=document.createElement('th');corner.textContent='TA＼'+waterName;tr.append(corner);
        for(const col of columns){const th=document.createElement('th');th.textContent=intervalLabel(col,waterName);if(marks.columns.has(col.start))th.className='break-column';tr.append(th);}
        head.append(tr);const body=document.createElement('tbody');
        for(const row of rows){
          const tr=document.createElement('tr');if(marks.rows.has(row.start))tr.className='break-row';
          const th=document.createElement('th');th.textContent=intervalLabel(row,'TA');tr.append(th);
          for(const col of columns){
            const td=document.createElement('td'),value=this.data.tables[kind][row.indices[0]][col.indices[0]];
            td.textContent=value===null?'—':value;td.dataset.ta=row.start;td.dataset.tw=col.start;td.dataset.taValues=row.indices.map(i=>this.data.rows[i]).join(' ');td.dataset.twValues=col.indices.map(i=>this.data.columns[i]).join(' ');
            if(marks.columns.has(col.start))td.className='break-column';
            if(marks.rows.has(row.start)||marks.columns.has(col.start))td.title='等于区间起点的温度为拐点';
            td.tabIndex=0;
            for(const ri of row.indices)for(const ci of col.indices)info.cells.set(`${this.data.rows[ri]},${this.data.columns[ci]}`,td);
            tr.append(td);
          }
          body.append(tr);
        }
        info.table.replaceChildren(head,body);
        if(info.mode==='compact')this.renderCompact(kind,info);
      }
      this.setPoint(this.point);
    }
    renderCompact(kind,info) {
      const merged=mergeRegions(this.data,kind);info.merged=merged;
      const {rows,columns,regions,labels}=merged;
      const ns='http://www.w3.org/2000/svg';
      const add=(tag,attrs,parent)=>{const e=document.createElementNS(ns,tag);for(const [key,v]of Object.entries(attrs))e.setAttribute(key,v);parent.append(e);return e;};
      const left=Math.max(74,...rows.map(r=>intervalLabel(r,'TA').length*5.3+12));
      const measure=document.createElement('canvas').getContext('2d');
      const fontFamily=getComputedStyle(info.compact).fontFamily;
      measure.font=`11px ${fontFamily}`;
      const widths=columns.map(c=>Math.max(18,Math.ceil(measure.measureText(intervalLabel(c,'Tw')).width)+10));
      const xs=[left];for(const w of widths)xs.push(xs.at(-1)+w);
      const rh=26,top=30;
      info.geometry={left,widths,xs,rh,top};
      const svg=document.createElementNS(ns,'svg');svg.classList.add('compact-map');
      svg.dataset.columnWidths=JSON.stringify(widths);
      const width=xs.at(-1)+1,height=top+rows.length*rh+1;
      svg.setAttribute('width',width);svg.setAttribute('height',height);svg.setAttribute('viewBox',`0 0 ${width} ${height}`);
      svg.setAttribute('role','img');svg.setAttribute('aria-label',NAMES[kind]+'极致精简，四方向相邻的相同频率合并为一个色块');
      const values=regions.map(r=>r.value).filter(v=>v!==null),min=Math.min(...values),max=Math.max(...values);
      const hue=kind==='upper'?28:kind==='lower'?194:274;
      const text=(content,x,y,size=11,color='#697f99',anchor='middle',parent=svg)=>{const e=add('text',{x,y,'font-size':size,fill:color,'text-anchor':anchor,'dominant-baseline':'middle'},parent);e.textContent=content;return e;};
      add('rect',{width,height,fill:'#fff'},svg);
      regions.forEach((region,id)=>{
        const g=add('g',{'data-region':id,'data-merged-count':region.cells.length},svg);
        const light=region.value===null?96:95-(max===min ? 0.5 :(region.value-min)/(max-min))*30;
        const fill=region.value===null?'#f2f4f7':`hsl(${hue} 68% ${light}%)`;
        let path='',edge='';
        for(const [r,c]of region.cells){
          const x=xs[c],cw=widths[c],y=top+r*rh;path+=`M${x},${y}h${cw}v${rh}h${-cw}Z`;
          if(r===0||labels[r-1][c]!==id)edge+=`M${x},${y}h${cw}`;
          if(r===rows.length-1||labels[r+1][c]!==id)edge+=`M${x},${y+rh}h${cw}`;
          if(c===0||labels[r][c-1]!==id)edge+=`M${x},${y}v${rh}`;
          if(c===columns.length-1||labels[r][c+1]!==id)edge+=`M${x+cw},${y}v${rh}`;
        }
        add('path',{d:path,fill,'shape-rendering':'crispEdges'},g);
        add('path',{d:edge,fill:'none',stroke:'#fff','stroke-width':1.2,'pointer-events':'none'},g);
        // 将数字放在最长水平段中间；同长时优先靠近区域的中心，避免落在凹形外侧。
        const center=region.cells.reduce((sum,p)=>sum+p[0],0)/region.cells.length;
        let best=null;
        for(const [r,c]of region.cells){
          if(c>0&&labels[r][c-1]===id)continue;
          let end=c;while(end+1<columns.length&&labels[r][end+1]===id)end++;
          let bottom=r;while(bottom+1<rows.length && labels[bottom+1].slice(c,end+1).every(v=>v===id))bottom++;
          const score=(xs[end+1]-xs[c])*(bottom-r+1)*rh-Math.abs((r+bottom)/2-center);
          if(!best||score>best.score)best={r,c,end,bottom,score};
        }
        const content=region.value===null?'—':String(region.value),available=xs[best.end+1]-xs[best.c]-6;
        // 小块使用普通字号，合并较多的区域逐档加大；仍按可用宽度防止文字溢出。
        const count=region.cells.length;
        const preferred=region.value===null||count<=3?11:count<8?12:count<16?14:count<32?16:18;
        measure.font=`650 ${preferred}px ${fontFamily}`;
        const fontSize=Math.max(10,Math.min(preferred,preferred*available/Math.max(1,measure.measureText(content).width)));
        const label=text(content,(xs[best.c]+xs[best.end+1])/2,top+(best.r+best.bottom+1)*rh/2,fontSize,`hsl(${hue} 65% 27%)`,'middle',g);label.setAttribute('font-weight',preferred<=12?'500':'650');label.setAttribute('pointer-events','none');
        const title=add('title',{},g);title.textContent=`${NAMES[kind]} ${region.value===null?'无有效工况':region.value+' Hz'}；${region.cells.length}个相邻区间合并`;
      });
      info.compactPoint=add('rect',{width:0,height:rh,fill:'none',stroke:'#4263eb','stroke-width':3,'pointer-events':'none',visibility:'hidden'},svg);
      // SVG 内独立三层随滚动平移，顶行只锁纵向、首列只锁横向、左上角双向锁定。
      const header=add('g',{'data-frozen':'header'},svg);
      add('rect',{x:0,y:0,width,height:top,fill:'#f2f5fa'},header);
      columns.forEach((col,c)=>text(intervalLabel(col,'Tw'),xs[c]+widths[c]/2,top/2,11,'#697f99','middle',header));
      const column=add('g',{'data-frozen':'column'},svg);
      add('rect',{x:0,y:0,width:left,height,fill:'#f2f5fa'},column);
      rows.forEach((row,r)=>text(intervalLabel(row,'TA'),left-8,top+(r+.5)*rh,11,'#697f99','end',column));
      const corner=add('g',{'data-frozen':'corner'},svg);
      add('rect',{width:left,height:top,fill:'#eaf0f9'},corner);
      text('TA / '+(kind==='initial'?'Tw':'Tw_outlet'),left/2,top/2,11,'#697f99','middle',corner);
      info.frozen={header,column,corner};
      svg.addEventListener('click',event=>{
        if(event.target.closest('[data-frozen]'))return;
        const rect=svg.getBoundingClientRect(),x=(event.clientX-rect.left)*width/rect.width,y=(event.clientY-rect.top)*height/rect.height;
        const c=xs.findIndex((start,i)=>i<columns.length&&x>=start&&x<xs[i+1]),r=Math.floor((y-top)/rh);if(c<0||c>=columns.length||r<0||r>=rows.length)return;
        const water=columns[c].start,outlet=water-(kind==='initial'?(this.state.waterAxisOffset||0):0);
        if(outlet>=0&&outlet<=80)this.onPick({ta:rows[r].start,tw:outlet,functionMode:this.state.functionMode});
      });
      info.compact.replaceChildren(svg);
      this.updateCompactHeaders(info);
    }
    updateCompactHeaders(info){
      if(info.mode!=='compact'||!info.frozen)return;
      const x=info.scroll.scrollLeft,y=info.scroll.scrollTop;
      info.frozen.header.setAttribute('transform',`translate(0 ${y})`);
      info.frozen.column.setAttribute('transform',`translate(${x} 0)`);
      info.frozen.corner.setAttribute('transform',`translate(${x} ${y})`);
    }
    setPoint(point){
      this.point=point;
      for(const [kind,info]of this.panels){
        info.selected?.classList.remove('current-cell');
        const tw=point?point.tw+(kind==='initial'?(this.state?.waterAxisOffset||0):0):0;
        if(info.mode==='compact'&&info.merged&&info.compactPoint){
          const {rows,columns}=info.merged,g=info.geometry;
          const r=rows.findIndex(v=>v.indices.some(i=>this.data.rows[i]===Math.round(point?.ta)));
          const c=columns.findIndex(v=>v.indices.some(i=>this.data.columns[i]===Math.round(tw)));
          const visible=!!point&&r>=0&&c>=0;info.compactPoint.setAttribute('visibility',visible?'visible':'hidden');
          if(visible){info.compactPoint.setAttribute('x',g.xs[c]);info.compactPoint.setAttribute('width',g.widths[c]);info.compactPoint.setAttribute('y',g.top+r*g.rh);}
          info.selected=visible?info.compactPoint:null;continue;
        }
        info.selected=point?info.cells.get(`${Math.round(point.ta)},${Math.round(tw)}`):null;
        info.selected?.classList.add('current-cell');
      }
    }
    locate(info){if(!info.selected)return;const cell=info.selected.getBoundingClientRect(),box=info.scroll.getBoundingClientRect();info.scroll.scrollLeft+=cell.left-box.left-(info.scroll.clientWidth-cell.width)/2;info.scroll.scrollTop+=cell.top-box.top-(info.scroll.clientHeight-cell.height)/2;}
  }
  return { buildFrequencyGrid, breakMarks, csv, compressGrid, intervalLabel, mergeRegions, FrequencyDataTable };
});
