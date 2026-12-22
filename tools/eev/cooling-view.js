/* 制冷开度仅与分段温度及 P352～P356 相关。 */
(function(root){
  'use strict';
  const M=root.EEVModel,$=id=>document.getElementById(id);
  const show=v=>Number.isFinite(v)?String(v):'—';
  const steps=v=>Number.isFinite(v)?v+' 步':'—';
  const temp=v=>Number.isFinite(v)?v+'°C':'—';
  const name=band=>band.parameter.toUpperCase();
  const initialColor='#087d87',minColor='#8051b3',rawColor='#b36429';
  const columns=['环温 TA (℃)','参数','分段值 (步)','主阀最小开度 P352 (步)','初始开度 (步)'];

  class CoolingView {
    constructor({onPick,onEdit,download,downloadText}){
      this.canvas=$('coolingChart');
      this.onPick=onPick;
      const details=$('coolingDetails');
      details.addEventListener('toggle',()=>{
        details.querySelector('.expand-label').innerHTML=(details.open?'收起':'展开')+' <i>⌄</i>';
      });
      $('editCooling').addEventListener('click',()=>onEdit(this.missing[0]||'p352'));
      this.rows=M.COOLING_BANDS.map(band=>{
        const tr=$('coolingTable').tBodies[0].insertRow();
        const th=document.createElement('th'),button=document.createElement('button');
        button.type='button';button.textContent=band.label;
        th.scope='row';th.append(button);tr.append(th);
        tr.insertCell().textContent=name(band);
        tr.insertCell();tr.insertCell();tr.insertCell();
        const target=Number.isFinite(band.min)?band.min:band.max-1;
        tr.title='定位至 '+temp(target);
        tr.addEventListener('click',()=>onPick(target));
        return tr;
      });
      this.canvas.addEventListener('pointermove',e=>this.hover(e));
      this.canvas.addEventListener('pointerleave',()=>$('coolingTooltip').hidden=true);
      this.canvas.addEventListener('click',e=>{if(this.axis)onPick(this.temperatureAt(e));});
      this.canvas.addEventListener('keydown',e=>{
        if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
        e.preventDefault();
        onPick(Number(((this.current?.temperature??0)+(e.key==='ArrowRight'?1:-1)).toFixed(6)));
      });
      $('exportCoolingCsv').addEventListener('click',()=>{
        const lines=[columns,...this.points.map(p=>[p.band.label,name(p.band),p.initial,p.minimum,p.value])];
        const csv=lines.map(row=>row.map(v=>'"'+(v??'')+'"').join(',')).join('\r\n');
        downloadText('\uFEFF'+csv,'制冷开度_环温分段.csv');
      });
      $('exportCoolingPng').addEventListener('click',()=>{
        const output=document.createElement('canvas');
        output.width=2000;output.height=1040;
        const ctx=output.getContext('2d');ctx.scale(2,2);ctx.fillStyle='white';ctx.fillRect(0,0,1000,520);
        ctx.font='600 20px "Microsoft YaHei",sans-serif';ctx.fillStyle='#19333b';
        ctx.fillText('制冷初始开度 · 环温 TA',36,37);
        ctx.font='14px "Microsoft YaHei",sans-serif';ctx.fillStyle=minColor;
        ctx.fillText('主阀最小开度 P352  '+steps(this.params.p352),740,36);
        ctx.save();ctx.translate(12,50);this.paint(ctx,976,396);ctx.restore();
        ctx.fillStyle='#284b55';ctx.fillText($('coolingCaption').textContent,36,470);
        ctx.fillText(this.points.map(p=>name(p.band)+' = '+show(p.initial)).join('        '),36,498);
        download(output.toDataURL('image/png'),'制冷初始开度_环温分段.png');
      });
      new ResizeObserver(()=>this.draw()).observe(this.canvas);
    }
    update(params,temperature,valid){
      const p=this.params=valid?params:{};
      this.points=M.COOLING_BANDS.map(b=>M.coolingPoint(p,Number.isFinite(b.min)?b.min:b.max-1));
      const point=this.current=Number.isFinite(temperature)?M.coolingPoint(p,temperature):null;
      this.missing=M.COOLING_KEYS.filter(k=>!Number.isFinite(p[k]));
      const key=point?name(point.band):'—';
      $('coolingAmbient').textContent=temp(temperature);
      $('coolingBand').textContent=point?key+' · '+point.band.label+'°C':'—';
      $('openingValue').textContent=show(point?.value);
      $('resultKind').textContent=key+(point?.raised?' · 已上调':'');
      $('rawOpeningValue').textContent=show(point?.initial);
      $('linkedMinimumValue').textContent=$('minimumValue').textContent=show(p.p352);
      $('minimumStatus').textContent='主阀 · P352';
      $('coolingOpening').textContent=steps(point?.value);
      $('coolingMinimum').textContent=steps(p.p352);
      $('coolingCaption').textContent=!valid?'请检查制冷参数':!point?'请输入环温 TA':
        '环温 '+temp(temperature)+'，'+key+' 分段值 '+steps(point.initial)+'，初始开度 '+steps(point.value)
        +(point.raised?'（已按 P352 上调）':'');
      $('coolingAlert').hidden=!this.missing.length;
      $('coolingMessage').textContent=valid?'待填写 '+this.missing.map(k=>k.toUpperCase()).join('、')+'，未配置的开度以 — 显示。':'制冷参数有误，请填写非负整数。';
      $('editCooling').textContent=valid?'填写参数':'检查参数';
      $('rawCoolingKey').hidden=!this.points.some(p=>p.raised);
      $('exportCoolingPng').disabled=$('exportCoolingCsv').disabled=!valid||this.missing.length===5;
      $('coolingTooltip').hidden=true;
      this.points.forEach((v,i)=>{
        const row=this.rows[i],active=point?.band===v.band;
        row.classList.toggle('selected',active);
        row.querySelector('button').setAttribute('aria-pressed',String(active));
        row.cells[2].textContent=show(v.initial);
        row.cells[3].textContent=show(v.minimum);
        row.cells[4].textContent=show(v.value);
      });
      this.draw();
    }
    temperatureAt(event){
      const {left,right,min,max}=this.axis,x=event.clientX-this.canvas.getBoundingClientRect().left;
      return Math.round((min+Math.min(1,Math.max(0,(x-left)/(right-left)))*(max-min))*10)/10;
    }
    hover(e){
      if(!this.axis)return;
      const box=this.canvas.getBoundingClientRect(),tip=$('coolingTooltip');
      const p=M.coolingPoint(this.params,this.temperatureAt(e));
      tip.textContent='环温 '+temp(p.temperature)+' · '+name(p.band)+' '+p.band.label+'°C\n分段值 '+steps(p.initial)+'\n最小开度 '+steps(p.minimum)+'\n初始开度 '+steps(p.value);
      tip.hidden=false;
      tip.style.left=Math.max(2,Math.min(e.clientX-box.left+12,box.width-tip.offsetWidth-4))+'px';
      tip.style.top=Math.max(2,Math.min(e.clientY-box.top+10,box.height-tip.offsetHeight-4))+'px';
    }
    draw(){
      const canvas=this.canvas,w=canvas.clientWidth,h=canvas.clientHeight;
      if(!w||!h||!this.points)return;
      const scale=window.devicePixelRatio||1;
      canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
      const ctx=canvas.getContext('2d');ctx.scale(scale,scale);
      this.axis=this.paint(ctx,w,h);
    }
    paint(ctx,w,h){
      const compact=w<500;
      const left=compact?36:56,right=w-(compact?14:30),top=52,bottom=h-44;
      const query=this.current?.temperature??0;
      const min=Math.min(-30,Math.floor(query/5)*5),max=Math.max(45,Math.ceil(query/5)*5);
      const x=t=>left+(t-min)*(right-left)/(max-min);
      const values=this.points.flatMap(p=>[p.value,p.initial,p.minimum]).filter(Number.isFinite);
      const lo=values.length?Math.min(...values):0,hi=values.length?Math.max(...values):1;
      const ideal=Math.max(1,(hi-lo)/5),scale=10**Math.floor(Math.log10(ideal));
      const step=scale*[1,2,5,10].find(i=>i*scale>=ideal);
      const base=Math.max(0,Math.floor(lo/step)-1)*step,limit=Math.ceil(hi/step+1)*step;
      const y=v=>bottom-(v-base)*(bottom-top)/(limit-base);
      function line(x1,y1,x2,y2,color,width=1,dash=[]){
        ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);
        ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
      }
      function text(value,px,py,color='#617e86',align='center',bold=false){
        ctx.font=(bold?'600 ':'')+(compact?10:12)+'px "Segoe UI","Microsoft YaHei",sans-serif';
        ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillStyle=color;ctx.fillText(value,px,py);
      }
      const parts=this.points.slice().reverse().map(p=>({...p,l:x(Math.max(min,p.band.min)),r:x(Math.min(max,p.band.max))}));
      for(const part of parts){
        const active=this.current?.band===part.band;
        ctx.fillStyle=active?'#fff5e9':'#f2f7f8';ctx.fillRect(part.l+1,12,part.r-part.l-2,23);
        text(name(part.band),(part.l+part.r)/2,24,active?'#a34d12':'#54747d','center',true);
        if(active){ctx.fillStyle='#fffaf3';ctx.fillRect(part.l,top,part.r-part.l,bottom-top);}
      }
      text('步',left-9,24,'#56737d','right');
      for(let i=0;i<=Math.round((limit-base)/step);i++){
        const v=base+i*step;
        line(left,y(v),right,y(v),'#e0eaed');
        if(values.length)text(v,left-8,y(v),'#617e86','right');
      }
      const ticks=compact?[min,10,20,30,max]:[min,-20,-10,0,10,20,30,max];
      for(const t of ticks){
        const boundary=t===10||t===20||t===30;
        line(x(t),top-10,x(t),bottom,boundary?'#acc5cc':'#e4edef',1,boundary?[3,4]:[]);
        text(t,x(t),bottom+14,boundary?'#315c66':'#617e86','center',boundary);
      }
      text('环温 TA / °C',(left+right)/2,h-10);
      for(const [i,part] of parts.entries()){
        const {l,r,value,initial,raised}=part,prev=parts[i-1];
        if(raised)line(l,y(initial),r,y(initial),rawColor,1.8,[3,4]);
        if(!Number.isFinite(value)){
          text(Number.isFinite(initial)?initial:'—',(l+r)/2,top+18);
          continue;
        }
        if(Number.isFinite(prev?.value))line(l,y(prev.value),l,y(value),initialColor,2);
        line(l,y(value),r,y(value),initialColor,3);
        text(value,(l+r)/2,y(value)-13,'#055962','center',true);
      }
      if(Number.isFinite(this.params.p352)){
        const py=y(this.params.p352);
        line(left,py,right,py,minColor,2.2,[7,4]);
      }
      if(this.current){
        const px=x(query),value=this.current.value;
        line(px,top-8,px,bottom,'#e5833d',1.3,[4,4]);
        if(Number.isFinite(value)){
          ctx.setLineDash([]);ctx.beginPath();ctx.arc(px,y(value),5,0,2*Math.PI);
          ctx.fillStyle='#ed802d';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke();
        }
      }
      return {left,right,min,max};
    }
  }
  root.EEVCoolingView=CoolingView;
})(window);
