(function(root){
  'use strict';
  const $=id=>document.getElementById(id),fmt=n=>Number.isInteger(n)?String(n):Number(n.toFixed(2)).toString();
  function closest(values,value){let best=0;for(let i=1;i<values.length;i++)if(Math.abs(values[i]-value)<Math.abs(values[best]-value))best=i;return best;}
  function domain(values){const min=Math.min(...values),max=Math.max(...values),raw=(max-min||10)/4,mag=10**Math.floor(Math.log10(Math.max(raw,.00001))),n=raw/mag,step=(n<=1?1:n<=2?2:n<=5?5:10)*mag;return{min:Math.floor(min/step)*step,max:Math.ceil(max/step)*step===Math.floor(min/step)*step?Math.ceil(max/step)*step+step:Math.ceil(max/step)*step,step};}
  function lineSvg(spec){
    const w=390,h=205,l=45,r=15,t=20,b=34,d=domain(spec.ys),x=v=>l+(v-spec.xMin)/(spec.xMax-spec.xMin)*(w-l-r),y=v=>t+(d.max-v)/(d.max-d.min)*(h-t-b);
    let out=`<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${spec.label}与开度截线"><title>${spec.label}与开度；橙点为当前工况</title>`;
    for(let z=d.min;z<=d.max+d.step*.01;z+=d.step)out+=`<line x1="${l}" y1="${y(z)}" x2="${w-r}" y2="${y(z)}" stroke="#e6edef"/><text x="${l-7}" y="${y(z)+3}" text-anchor="end" fill="#7b929a" font-size="10">${fmt(z)}</text>`;
    for(let i=0;i<=4;i++){const value=spec.xMin+(spec.xMax-spec.xMin)*i/4;out+=`<text x="${x(value)}" y="${h-16}" text-anchor="middle" fill="#7b929a" font-size="10">${fmt(value)}</text>`;}
    const path=spec.xs.map((v,i)=>`${!i?'M':'L'}${x(v).toFixed(2)},${y(spec.ys[i]).toFixed(2)}`).join(' ');
    out+=`<path d="${path}" fill="none" stroke="${spec.color||'#167c8d'}" stroke-width="2"/>`;
    if(Number.isFinite(spec.currentX)&&Number.isFinite(spec.currentY)){out+=`<line x1="${x(spec.currentX)}" x2="${x(spec.currentX)}" y1="${t}" y2="${h-b}" stroke="#dda271" stroke-dasharray="3 4"/><circle cx="${x(spec.currentX)}" cy="${y(spec.currentY)}" r="4.5" fill="#ea853c" stroke="white" stroke-width="2"><title>${fmt(spec.currentX)}${spec.unit}，${spec.currentY}步</title></circle>`;}
    return out+`<text x="${l}" y="12" fill="#83969d" font-size="9">开度 / 步</text><text x="${w-r}" y="${h-2}" text-anchor="end" fill="#83969d" font-size="9">${spec.label} / ${spec.unit}</text></svg>`;
  }
  class DataView{
    constructor(options){this.options=options;this.data=null;this.dirty=true;const o=options;
      $(o.details).addEventListener('toggle',()=>{$(o.details).querySelector('.expand-label').innerHTML=($(o.details).open?'收起':'展开')+' <i>⌄</i>';if($(o.details).open)requestAnimationFrame(()=>this.render());});
      $(o.tableDetails).addEventListener('toggle',()=>{$(o.tableHint).textContent=($(o.tableDetails).open?'点击收起':'点击展开');});
      this.mode='interval';this.cells=[];this.marks=[];this.selected=null;
      new ResizeObserver(()=>this.positionMarks()).observe($(o.table));
      this.tools=$(o.tableDetails).querySelector('.table-tools');
      this.tools.querySelector('.table-mode').addEventListener('click',e=>{
        const button=e.target.closest('[data-table-mode]');
        if(!button||button.dataset.tableMode===this.mode)return;
        this.mode=button.dataset.tableMode;
        for(const b of this.tools.querySelectorAll('button')){
          b.classList.toggle('active',b===button);b.setAttribute('aria-pressed',String(b===button));
        }
        this.buildTable();this.highlight();
        this.revealPoint();
      });
      $(o.table).addEventListener('pointermove',e=>{
        const cell=e.target.closest('td.merged:not([aria-disabled])');
        if(!cell)return;
        const {r,c}=this.tablePosition(cell,e);
        const title=this.cellTitle(r,c);
        if(cell.title!==title)cell.title=title;
      });
      $(o.table).addEventListener('click',e=>{
        const cell=e.target.closest('td[data-row]:not([aria-disabled])');
        if(!cell||!this.layout)return;
        const {r,c}=this.tablePosition(cell,e.detail?e:null);
        this.pickGroup(r,c);
      });
      $(o.table).addEventListener('keydown',e=>{
        const cell=e.target.closest('td[data-row]');
        if(!cell||!this.layout||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Enter',' '].includes(e.key))return;
        e.preventDefault();
        const {rows,cols}=this.layout;
        let {r,c}=this.tablePosition(cell);
        if(e.key==='ArrowLeft')c=cols.index[cell.dataset.col]-1;
        if(e.key==='ArrowRight')c=cols.index[cell.dataset.col]+cell.colSpan;
        if(e.key==='ArrowUp')r=rows.index[cell.dataset.row]-1;
        if(e.key==='ArrowDown')r=rows.index[cell.dataset.row]+cell.rowSpan;
        if(!rows.groups[r]||!cols.groups[c])return;
        this.pickGroup(r,c);
        $(o.table).querySelector('.current-cell')?.focus({preventScroll:true});this.revealPoint();
      });
      $(o.heatmap).addEventListener('pointermove',e=>{const point=this.heatPoint(e);if(!point||!this.data){$(o.tooltip).hidden=true;return;}const d=this.data;$(o.tooltip).textContent=`${d.xLabel} ${fmt(d.xValues[point.col])}${d.xUnit}\n${d.yLabels[point.row]}\n${d.values[point.row][point.col]===null?'联动出水超出 0～80°C':d.values[point.row][point.col]+' 步'}`;$(o.tooltip).hidden=false;const parent=$(o.heatmap).parentElement;$(o.tooltip).style.left=Math.max(4,Math.min(point.x+14,parent.clientWidth-$(o.tooltip).offsetWidth-8))+'px';$(o.tooltip).style.top=Math.max(4,Math.min(point.y+12,parent.clientHeight-$(o.tooltip).offsetHeight-8))+'px';});
      $(o.heatmap).addEventListener('pointerleave',()=>$(o.tooltip).hidden=true);$(o.heatmap).addEventListener('click',e=>{const point=this.heatPoint(e);if(point&&this.data)this.pick(point.row,point.col);});
      new ResizeObserver(()=>{if($(o.details).open)this.drawHeatmap();}).observe($(o.heatmap).parentElement);
    }
    setData(data){if(!data||!this.data||data.key!==this.data.key)this.dirty=true;this.data=data;if($(this.options.details).open)this.render();}
    pick(row,col){if(this.data.values[row][col]===null)return;this.options.onPick?.(this.data.xValues[col],this.data.yValues[row]);}
    cellPoint(){const d=this.data;if(!d||!d.current)return null;const row=d.current.row??closest(d.yValues,d.current.y);
      let col=closest(d.xValues,d.current.x);
      if(d.values[row][col]===null){
        const valid=d.xValues.filter((_,i)=>d.values[row][i]!==null);
        if(!valid.length)return null;
        col=d.xValues.indexOf(valid[closest(valid,d.current.x)]);
      }
      return{row,col};}
    heatRect(){const box=$(this.options.heatmap).getBoundingClientRect(),left=this.data?.categorical?108:49;return{w:box.width,h:box.height,x:left,y:20,pw:box.width-left-16,ph:box.height-62};}
    heatPoint(e){if(!this.data)return null;const rect=$(this.options.heatmap).getBoundingClientRect(),r=this.heatRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;if(x<r.x||x>r.x+r.pw||y<r.y||y>r.y+r.ph)return null;return{x,y,col:Math.min(this.data.xValues.length-1,Math.floor((x-r.x)/r.pw*this.data.xValues.length)),row:Math.min(this.data.yValues.length-1,Math.floor((y-r.y)/r.ph*this.data.yValues.length))};}
    drawHeatmap(){
      const canvas=$(this.options.heatmap),r=this.heatRect(),ratio=Math.min(devicePixelRatio||1,2);canvas.width=Math.max(1,Math.round(r.w*ratio));canvas.height=Math.max(1,Math.round(r.h*ratio));const ctx=canvas.getContext('2d');ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,r.w,r.h);const d=this.data;if(!d)return;
      const cw=r.pw/d.xValues.length,ch=r.ph/d.yValues.length;
      for(let row=0;row<d.yValues.length;row++)for(let col=0;col<d.xValues.length;col++){ctx.fillStyle=d.values[row][col]===null?'#edf1f3':root.EEVChartColor(d.values[row][col],d.min,d.max,d.palette);ctx.fillRect(r.x+col*cw,r.y+row*ch,cw+.3,ch+.3);}
      ctx.font='10px "Segoe UI","Microsoft YaHei",sans-serif';ctx.fillStyle='#69818b';ctx.textAlign='center';
      for(const value of d.xTicks){const col=closest(d.xValues,value),x=r.x+(col+.5)*cw;ctx.fillText(fmt(value),x,r.y+r.ph+18);}ctx.fillText(d.xLabel+' / '+d.xUnit,r.x+r.pw/2,r.h-4);
      ctx.textAlign='right';if(d.categorical)d.yLabels.forEach((label,row)=>ctx.fillText(label,r.x-9,r.y+(row+.5)*ch+3));else for(const value of d.yTicks){const row=closest(d.yValues,value);ctx.fillText(fmt(value),r.x-9,r.y+(row+.5)*ch+3);}
      if(!d.categorical){ctx.save();ctx.translate(10,r.y+r.ph/2);ctx.rotate(-Math.PI/2);ctx.textAlign='center';ctx.fillText(d.yLabel,0,0);ctx.restore();}
      const point=this.cellPoint();if(point){const x=r.x+(point.col+.5)*cw,y=r.y+(point.row+.5)*ch;ctx.setLineDash([4,4]);ctx.beginPath();ctx.moveTo(r.x,y);ctx.lineTo(r.x+r.pw,y);ctx.moveTo(x,r.y);ctx.lineTo(x,r.y+r.ph);ctx.strokeStyle='#ffffffe0';ctx.lineWidth=1.3;ctx.stroke();ctx.setLineDash([]);ctx.beginPath();ctx.arc(x,y,5,0,Math.PI*2);ctx.fillStyle='#ef883b';ctx.fill();ctx.strokeStyle='white';ctx.lineWidth=2;ctx.stroke();}
    }
    axisHeader(group,isRow){
      const d=this.data,th=document.createElement('th'),frequency=isRow&&d.categorical;
      const {low,high,merged,upper,closed,representative}=group;
      const marks=group.knots,unit=frequency?' Hz':'℃';
      const coords=isRow?d.yValues:d.xValues,key=isRow?'row':'col';
      th.scope=key;th.dataset[key]=representative;
      th.dataset.low=low;th.dataset.high=high;
      if(marks.length){
        th.classList.add('knot-'+key);th.dataset.knots=marks.join(',');
      }
      const part=(text,marked=false)=>{
        if(!marked){th.append(text);return;}
        const strong=document.createElement('strong');strong.textContent=text;th.append(strong);
      };
      if(!frequency&&!merged){
        part(fmt(low),marks.includes(low));
      }else{
        part('[');part(fmt(low),marks.includes(low));part(',');
        part(upper===Infinity?'+∞':fmt(upper),closed&&marks.includes(upper));
        part(closed?']':')');
      }
      const label=th.textContent;
      const inside=marks.filter(v=>v!==low&&(!closed||v!==upper));
      if(inside.length){
        const note=document.createElement('small');note.textContent=(inside.some(v=>v<low)?'分界 ':'含拐点 ')+inside.join('、');
        th.append(note);
      }
      th.title=(isRow?d.yLabel:d.xLabel)+' '+label+unit;
      if(merged&&group.valid)th.title+='，点击数值定位至 '+fmt(coords[representative])+unit;
      return th;
    }
    pickGroup(r,c){
      this.pick(this.layout.rows.groups[r].representative,this.layout.cols.groups[c].representative);
    }
    // 合并后仍按指针下方的区间定位，各列宽度由表头决定。
    tablePosition(cell,event){
      const table=$(this.options.table),{rows,cols}=this.layout;
      let r=rows.index[cell.dataset.row],c=cols.index[cell.dataset.col];
      if(!event)return cell.classList.contains('current-cell')&&this.selected?this.selected:{r,c};
      const lastR=r+cell.rowSpan-1,lastC=c+cell.colSpan-1;
      while(r<lastR&&event.clientY>=table.rows[r+1].cells[0].getBoundingClientRect().bottom)r++;
      while(c<lastC&&event.clientX>=table.rows[0].cells[c+1].getBoundingClientRect().right)c++;
      return {r,c};
    }
    cellTitle(r,c){
      const table=$(this.options.table),{rows,cols,boundaries}=this.layout;
      const value=this.data.values[rows.groups[r].representative][cols.groups[c].representative];
      const lines=[table.rows[r+1].cells[0].title,table.rows[0].cells[c+1].title,value+' 步'];
      const edge=boundaries.get(r*cols.groups.length+c);
      if(edge&1)lines.push('P343 下限边界');
      if(edge&2)lines.push('初始开度与最小开度的约束边界');
      return lines.join('\n');
    }
    positionMarks(){
      const table=$(this.options.table);
      if(!this.marks.length||!table.offsetWidth)return;
      const xs=Array.from(table.rows[0].cells).slice(1).map(th=>th.getBoundingClientRect());
      const ys=Array.from(table.tBodies[0].rows,tr=>tr.cells[0].getBoundingClientRect());
      table.style.setProperty('--row-head',table.rows[0].cells[0].offsetWidth+'px');
      table.style.setProperty('--col-head',table.rows[0].offsetHeight+'px');
      for(const {mark,block,r,c} of this.marks){
        const x=xs[c],y=ys[r];
        mark.style.left=(x.left-xs[block.c].left)+'px';mark.style.top=(y.top-ys[block.r].top)+'px';
        mark.style.width=(x.width-(c===block.c+block.colSpan-1?1:0))+'px';
        mark.style.height=(y.height-(r===block.r+block.rowSpan-1?1:0))+'px';
      }
    }
    buildTable(){
      const table=$(this.options.table),d=this.data;
      table.replaceChildren();this.dirty=false;this.layout=null;
      this.cells=[];this.marks=[];this.selected=null;
      const count=this.tools.querySelector('.table-size');
      count.textContent='';
      if(!d)return;
      const layout=this.layout=root.EEVModel.tableLayout(d,this.mode!=='degree');
      const regions=this.mode==='simple'?root.EEVModel.mergeTableCells(d,layout):null;
      const rows=layout.rows.groups,cols=layout.cols.groups;
      count.textContent=rows.length+' 行 × '+cols.length+' 列'+(regions?' · '+regions.count.toLocaleString()+' 格':'');
      this.tools.querySelector('.limit-key').hidden=!layout.boundaries.size;
      const head=table.createTHead().insertRow(),body=table.createTBody();
      const corner=document.createElement('th');corner.scope='col';
      corner.textContent=d.xLabel.replace('温度','')+' (℃) →\n↓ '+(d.categorical?'频率 (Hz)':'TA (℃)');head.append(corner);
      const headers=cols.map(group=>this.axisHeader(group,false));head.append(...headers);
      rows.forEach((rg,ri)=>{
        const line=body.insertRow(),th=this.axisHeader(rg,true),row=rg.representative;
        const rowKnot=th.classList.contains('knot-row');
        line.append(th);
        this.cells[ri]=[];
        cols.forEach((cg,ci)=>{
          const col=cg.representative,value=d.values[row][col],block=regions?.grid[ri][ci];
          const merged=block&&(block.rowSpan>1||block.colSpan>1);
          const anchor=!merged||(ri===block.r&&ci===block.c);
          const td=anchor?line.insertCell():this.cells[block.r][block.c];
          this.cells[ri][ci]=td;
          const colKnot=headers[ci].classList.contains('knot-col');
          if(anchor){
            td.dataset.row=row;td.dataset.col=col;td.tabIndex=-1;
            if(merged){
              td.classList.add('merged');
              if(block.rowSpan>1)td.rowSpan=block.rowSpan;
              if(block.colSpan>1)td.colSpan=block.colSpan;
            }
            if(value===null){
              td.textContent='—';td.title='联动出水超出 0～80°C';td.setAttribute('aria-disabled','true');return;
            }
            if(merged){
              const label=document.createElement('span');label.className='merged-value';
              label.textContent=value;td.append(label);
            }else td.textContent=value;
            td.title=this.cellTitle(ri,ci);
            if(merged||(!rowKnot&&!colKnot))td.style.backgroundColor=root.EEVChartColor(value,d.min,d.max,d.palette,.22);
          }
          const edge=layout.boundaries.get(ri*cols.length+ci);
          if(value===null||(!rowKnot&&!colKnot&&!edge))return;
          // 拐点和下限标识只覆盖原区间，不将整个合并格标作拐点。
          let target=td;
          if(merged){
            target=document.createElement('i');target.className='merge-mark';target.setAttribute('aria-hidden','true');
            td.prepend(target);this.marks.push({mark:target,block,r:ri,c:ci});
          }
          if(rowKnot)target.classList.add('knot-row');
          if(colKnot)target.classList.add('knot-col');
          if(rowKnot&&colKnot)target.classList.add('knot-cross');
          if(edge)target.classList.add('limit-knot');
        });
      });
      this.positionMarks();
    }
    highlight(){
      const table=$(this.options.table);
      table.querySelectorAll('.current-cell,.current-axis').forEach(el=>{
        el.classList.remove('current-cell','current-axis');if(el.tagName==='TD')el.tabIndex=-1;
      });
      this.selected=null;
      const point=this.cellPoint();if(!point||!this.layout)return;
      const r=this.layout.rows.index[point.row],c=this.layout.cols.index[point.col];
      const cell=this.cells[r][c];cell.classList.add('current-cell');cell.tabIndex=0;
      this.selected={r,c};
      // 定位仍使用点击处的区间，选中样式覆盖整个合并格对应的行与列。
      const top=this.layout.rows.index[cell.dataset.row],left=this.layout.cols.index[cell.dataset.col];
      for(let i=top;i<top+cell.rowSpan;i++)table.rows[i+1].cells[0].classList.add('current-axis');
      for(let j=left;j<left+cell.colSpan;j++)table.rows[0].cells[j+1].classList.add('current-axis');
    }
    revealPoint(){
      if(!this.selected)return;
      const table=$(this.options.table),scroller=table.parentElement,{r,c}=this.selected;
      const x=table.rows[0].cells[c+1].getBoundingClientRect(),y=table.rows[r+1].cells[0].getBoundingClientRect();
      const box=scroller.getBoundingClientRect(),corner=table.rows[0].cells[0];
      if(x.left<box.left+corner.offsetWidth||x.right>box.right)
        scroller.scrollLeft+=x.left-box.left-(scroller.clientWidth+corner.offsetWidth-x.width)/2;
      if(y.top<box.top+corner.offsetHeight||y.bottom>box.bottom)
        scroller.scrollTop+=y.top-box.top-(scroller.clientHeight+corner.offsetHeight-y.height)/2;
    }
    render(){if(this.dirty)this.buildTable();this.drawHeatmap();this.highlight();for(const line of this.options.lines){const spec=this.data?.lines?.find(s=>s.container===line.container);$(line.title).textContent=spec?.title||'当前工况截线';$(line.container).innerHTML=spec?lineSvg(spec):'';}}
    scrollToPoint(){$(this.options.table).querySelector('.current-cell')?.scrollIntoView({block:'nearest',inline:'nearest'});this.revealPoint();}
  }
  root.EEVDataView=DataView;
})(window);
