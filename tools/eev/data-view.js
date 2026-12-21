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
      $(o.table).addEventListener('click',e=>{const cell=e.target.closest('td[data-row]');if(cell&&this.data)this.pick(Number(cell.dataset.row),Number(cell.dataset.col));});
      $(o.table).addEventListener('keydown',e=>{const cell=e.target.closest('td[data-row]');if(!cell||!this.data||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Enter',' '].includes(e.key))return;e.preventDefault();let row=Number(cell.dataset.row),col=Number(cell.dataset.col);if(e.key==='ArrowLeft')col--;if(e.key==='ArrowRight')col++;if(e.key==='ArrowUp')row--;if(e.key==='ArrowDown')row++;row=Math.max(0,Math.min(this.data.yValues.length-1,row));col=Math.max(0,Math.min(this.data.xValues.length-1,col));if(this.data.values[row][col]===null)return;this.pick(row,col);$(o.table).querySelector(`td[data-row="${row}"][data-col="${col}"]`)?.focus();});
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
    buildTable(){
      const table=$(this.options.table);table.replaceChildren();const d=this.data;if(!d)return;
      const head=document.createElement('thead'),tr=document.createElement('tr'),corner=document.createElement('th');corner.textContent=d.yLabel+' / '+d.xLabel;corner.scope='col';tr.append(corner);
      d.xValues.forEach((value,col)=>{const th=document.createElement('th');th.scope='col';th.dataset.col=col;th.textContent=fmt(value);tr.append(th);});head.append(tr);const body=document.createElement('tbody');
      d.yValues.forEach((y,row)=>{const line=document.createElement('tr'),th=document.createElement('th');th.scope='row';th.dataset.row=row;th.textContent=d.yLabels[row];line.append(th);d.values[row].forEach((value,col)=>{const td=document.createElement('td');td.dataset.row=row;td.dataset.col=col;td.tabIndex=-1;
        if(value===null){
          td.textContent='—';td.title='联动出水超出 0～80°C';td.setAttribute('aria-disabled','true');
          td.style.cssText='cursor:default;color:#98a9ae;background:#edf1f3';line.append(td);return;
        }
        td.textContent=value;td.title=`${d.xLabel} ${d.xValues[col]}${d.xUnit}，${d.yLabels[row]}：${value}步`;td.style.background=root.EEVChartColor(value,d.min,d.max,d.palette,.25);line.append(td);});body.append(line);});table.append(head,body);this.dirty=false;
    }
    highlight(){const table=$(this.options.table);table.querySelectorAll('.current-cell,.current-axis').forEach(el=>{el.classList.remove('current-cell','current-axis');if(el.tagName==='TD')el.tabIndex=-1;});const point=this.cellPoint();if(!point)return;const cell=table.querySelector(`td[data-row="${point.row}"][data-col="${point.col}"]`);if(cell){cell.classList.add('current-cell');cell.tabIndex=0;}table.querySelector(`thead th[data-col="${point.col}"]`)?.classList.add('current-axis');table.querySelector(`tbody th[data-row="${point.row}"]`)?.classList.add('current-axis');}
    render(){if(this.dirty)this.buildTable();this.drawHeatmap();this.highlight();for(const line of this.options.lines){const spec=this.data?.lines?.find(s=>s.container===line.container);$(line.title).textContent=spec?.title||'当前工况截线';$(line.container).innerHTML=spec?lineSvg(spec):'';}}
    scrollToPoint(){$(this.options.table).querySelector('.current-cell')?.scrollIntoView({block:'nearest',inline:'center'});}
  }
  root.EEVDataView=DataView;
})(window);
