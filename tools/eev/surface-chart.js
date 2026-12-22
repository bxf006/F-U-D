(function (root) {
  'use strict';
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const format=v=>Number.isInteger(v)?String(v):Number(v.toFixed(2)).toString();
  const palettes={initial:[[64,89,173],[55,134,182],[56,179,189],[166,206,138],[243,187,90]],minimum:[[77,65,145],[111,91,172],[151,118,190],[189,151,198],[224,188,204]]};
  function color(value,min,max,palette='initial',alpha=1,shade=1){const stops=palettes[palette]||palettes.initial,t=clamp((value-min)/(max-min||1),0,1)*4,i=Math.min(3,Math.floor(t)),f=t-i,c=stops[i].map((v,k)=>Math.round((v*(1-f)+stops[i+1][k]*f)*shade));return `rgba(${c.join(',')},${alpha})`;}
  function niceStep(value){const mag=10**Math.floor(Math.log10(Math.max(value,.00001))),n=value/mag;return(n<=1?1:n<=2?2:n<=5?5:10)*mag;}
  function line(ctx,points,stroke,width=1,dashed=false){if(points.length<2)return;ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.setLineDash(Array.isArray(dashed)?dashed:dashed?[4,4]:[]);ctx.stroke();ctx.setLineDash([]);}
  function drawMarkers(ctx,points,project,floor,w,h){
    if(!points.length)return;
    ctx.save();
    const paired=points.length===2;
    const markers=points.map(point=>({...point,at:project(point.x,point.y,point.z)}));
    const close=paired&&Math.abs(markers[0].at.y-markers[1].at.y)<12;
    // 同一工况只画一条垂线。初始开度和最小开度重合时，保留双色同心标记。
    markers.forEach((m,i)=>{
      const end=markers[i+1]?.at||floor(m.x,m.y);
      line(ctx,[m.at,end],m.color,1,true);
    });
    for(const [i,m] of markers.entries()){
      const r=close?(i===0?7.5:3.7):5.5;
      ctx.beginPath();ctx.arc(m.at.x,m.at.y,r,0,Math.PI*2);ctx.fillStyle=m.color;ctx.fill();
      ctx.strokeStyle='white';ctx.lineWidth=close?1.6:2.5;ctx.stroke();
    }
    ctx.font='600 '+(paired?12:11)+'px "Segoe UI","Microsoft YaHei",sans-serif';
    const widths=markers.map(m=>Math.ceil(ctx.measureText(m.label).width)+16);
    const right=markers[0].at.x+12+Math.max(...widths)<=w-5;
    const bh=paired?24:22,gap=4;
    let prevBottom=0;
    markers.forEach((m,i)=>{
      const bw=widths[i],v=m.at;
      const bx=clamp(right?v.x+12:v.x-12-bw,5,w-bw-5);
      // 俯视时两个投影点可能只相隔几像素，读数分别放在上下两侧。
      const by=clamp(i?v.y+9:v.y-bh-9,prevBottom+gap, h-5-bh-(paired&&!i?bh+gap:0));
      prevBottom=by+bh;
      if(paired){
        const edge={x:right?bx:bx+bw,y:by+(i?5:bh-5)};
        line(ctx,[v,edge],m.color,1.2);
      }
      ctx.beginPath();ctx.roundRect(bx,by,bw,bh,5);ctx.fillStyle='#fffffffa';ctx.fill();
      ctx.strokeStyle=paired?m.color:'#dbe6eb';ctx.lineWidth=paired?1.1:.7;ctx.stroke();
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=paired&&!i?'#af4e10':m.color;
      ctx.fillText(m.label,bx+bw/2,by+bh/2+.5);
    });
    ctx.restore();
  }
  class SurfaceChart {
    constructor(canvas,{tooltip,onPick,onViewChange,perspective=[-.62,.62]}={}){
      this.canvas=canvas;this.tooltip=tooltip;this.onPick=onPick;this.onViewChange=onViewChange;this.perspective=perspective;[this.yaw,this.pitch]=perspective;this.zoom=1;this.view='perspective';this.data=null;this.meshes=[];this.projected=[];this.drag=null;this.scheduled=0;
      canvas.addEventListener('pointerdown',e=>{if(e.button!==0)return;this.drag={x:e.clientX,y:e.clientY,yaw:this.yaw,pitch:this.pitch,moved:false};canvas.setPointerCapture(e.pointerId);this.hideTooltip();});
      canvas.addEventListener('pointermove',e=>this.pointerMove(e));
      canvas.addEventListener('pointerup',e=>{if(this.drag&&!this.drag.moved){const p=this.nearest(e);if(p)this.onPick?.(p.dataX,p.dataY);}this.drag=null;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);});
      canvas.addEventListener('pointercancel',()=>{this.drag=null;});canvas.addEventListener('lostpointercapture',()=>{this.drag=null;});canvas.addEventListener('pointerleave',()=>this.hideTooltip());
      canvas.addEventListener('wheel',e=>{
        this.hideTooltip();
        if(!e.ctrlKey)return;
        e.preventDefault();
        this.zoom=clamp(this.zoom*Math.exp(-e.deltaY*.001),.6,1.65);
        this.requestDraw();
      },{passive:false});
      canvas.addEventListener('keydown',e=>this.key(e));
      new ResizeObserver(()=>this.requestDraw()).observe(canvas.parentElement);
    }
    setData(data){
      const same=data&&this.data&&data.geometryKey===this.data.geometryKey;
      this.data=data;this.hideTooltip();
      if(!same){
        this.meshes=[];
        if(data)for(const surface of data.surfaces){
          const rows=surface.yNodes.map((y,r)=>surface.xNodes.map(x=>({
            dataX:x,dataY:y,drawY:data.yPositions?.[r]??y,value:surface.evaluate(x,y)
          })));
          const flat=rows.flat().map(p=>p.value).filter(Number.isFinite);
          this.meshes.push({surface,rows,min:Math.min(...flat),max:Math.max(...flat)});
        }
      }
      if(!data)this.canvas.dataset.risers='';
      this.canvas.dataset.axes=data?[data.xLabel,data.yLabel].join(' × '):'';
      this.canvas.dataset.surfaces=String(data?.surfaces.length||0);
      this.canvas.dataset.secondaryAxis=String(!!data?.secondaryAxis);
      this.canvas.dataset.knots=String(data?.lines?.length||0);
      this.requestDraw();
    }
    setView(view){this.view=view;this.zoom=1;if(view==='top'){this.yaw=0;this.pitch=1.5;}else if(view==='front'){this.yaw=0;this.pitch=.2;}else{[this.yaw,this.pitch]=this.perspective;}this.onViewChange?.(this.view);this.requestDraw();}
    key(e){if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-','Home'].includes(e.key))return;e.preventDefault();if(e.key==='Home'){this.setView('perspective');return;}if(e.key==='ArrowLeft')this.yaw-=.08;if(e.key==='ArrowRight')this.yaw+=.08;if(e.key==='ArrowUp')this.pitch=clamp(this.pitch+.06,.12,1.5);if(e.key==='ArrowDown')this.pitch=clamp(this.pitch-.06,.12,1.5);if(e.key==='+'||e.key==='=')this.zoom=clamp(this.zoom*1.08,.6,1.65);if(e.key==='-')this.zoom=clamp(this.zoom/1.08,.6,1.65);this.view='free';this.onViewChange?.(this.view);this.requestDraw();}
    requestDraw(){if(!this.scheduled)this.scheduled=requestAnimationFrame(()=>{this.scheduled=0;this.draw();});}
    size(){const rect=this.canvas.getBoundingClientRect(),ratio=Math.min(devicePixelRatio||1,2),w=Math.max(1,Math.round(rect.width)),h=Math.max(1,Math.round(rect.height));if(this.canvas.width!==Math.round(w*ratio)||this.canvas.height!==Math.round(h*ratio)){this.canvas.width=Math.round(w*ratio);this.canvas.height=Math.round(h*ratio);}const ctx=this.canvas.getContext('2d');ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);return {ctx,w,h,ratio};}
    draw(){
      const {ctx,w,h}=this.size(),d=this.data;this.projected=[];if(!d||!this.meshes.length)return;
      const values=this.meshes.flatMap(m=>[m.min,m.max]);if(d.points)values.push(...d.points.map(p=>p.z));
      const step=niceStep((Math.max(...values)-Math.min(...values)||10)/(d.legend?6:4)),zMin=Math.floor(Math.min(...values)/step)*step;let zMax=Math.ceil(Math.max(...values)/step)*step;if(zMax===zMin)zMax+=step;
      const scale=Math.min(w/3.7,h/2.9)*this.zoom,cy=Math.cos(this.yaw),sy=Math.sin(this.yaw),cp=Math.cos(this.pitch),sp=Math.sin(this.pitch);
      const project=(x,y,z)=>{const nx=(x-(d.xMin+d.xMax)/2)/(d.xMax-d.xMin)*2.46,ny=(y-(d.yMin+d.yMax)/2)/(d.yMax-d.yMin)*2,nz=(z-zMin)/(zMax-zMin)*1.38,rx=nx*cy-ny*sy,ry=nx*sy+ny*cy;return{x:w*.52+rx*scale,y:h*.48+(ry*sp-nz*cp)*scale,depth:ry*cp+nz*sp};};
      const p=(x,y)=>project(x,y,zMin),floor=[p(d.xMin,d.yMin),p(d.xMax,d.yMin),p(d.xMax,d.yMax),p(d.xMin,d.yMax)];ctx.beginPath();floor.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));ctx.closePath();ctx.fillStyle='#f0f5f7';ctx.fill();
      for(const x of d.xTicks)line(ctx,[p(x,d.yMin),p(x,d.yMax)],'#dce7eb',.8);
      for(const y of d.yTicks)line(ctx,[p(d.xMin,y),p(d.xMax,y)],'#dce7eb',.8);
      // 可见档位均能定位。曲面相叠时优先使用高亮档位，避免轻移鼠标就跳到另一档。
      if(d.pickGrid){
        const grid=d.pickGrid;
        grid.layers.forEach(({values},index)=>{
          grid.y.forEach((dataY,r)=>grid.x.forEach((dataX,c)=>{
            const value=values[r][c];
            const q=project(dataX,dataY,value);
            this.projected.push({x:q.x,y:q.y,dataX,dataY,value,penalty:index===0?0:9});
          }));
        });
      }
      const quads=[],risers=[];
      this.meshes.forEach((mesh,si)=>{
        let walls=0;
        const points=mesh.rows.map(row=>row.map(q=>({...project(q.dataX,q.drawY,q.value),...q})));
        // 叠加图的两层都能悬停读数和点击定位。
        if(!d.pickGrid)for(const row of points)for(const q of row){
          if(q.drawY===q.dataY){
            if(si>0)q.penalty=9; // 上下层投影重叠时优先定位初始开度。
            this.projected.push(q);
          }
        }
        for(let r=0;r<points.length-1;r++)for(let c=0;c<points[r].length-1;c++){
          // 相邻两排位于同一环温时，用上下沿构成竖面。开度相等的部分不重复着色。
          const wall=points[r][c].drawY===points[r+1][c].drawY;
          if(wall){
            if(points[r][c].value===points[r+1][c].value&&points[r][c+1].value===points[r+1][c+1].value)continue;
            walls++;
          }
          const poly=[points[r][c],points[r][c+1],points[r+1][c+1],points[r+1][c]],value=poly.reduce((v,q)=>v+q.value,0)/4;
          const onFloor=value===d.commonFloor;
          const fill=onFloor?'#bed1de':mesh.surface.color||color(value,mesh.surface.colorMin??mesh.min,mesh.surface.colorMax??mesh.max,mesh.surface.palette,1,wall ? .72 : 1);
          const alpha=onFloor ? .34 : Math.min(1,(mesh.surface.alpha??1)+(wall ? .24 : 0));
          quads.push({poly,depth:poly.reduce((v,q)=>v+q.depth,0)/4,fill,alpha,wire:!wall&&!d.legend&&(r%5===0||c%5===0)});
        }
        risers.push(walls);
      });
      this.canvas.dataset.risers=risers.join(',');
      quads.sort((a,b)=>a.depth-b.depth);
      for(const q of quads){ctx.globalAlpha=q.alpha;ctx.beginPath();q.poly.forEach((v,i)=>i?ctx.lineTo(v.x,v.y):ctx.moveTo(v.x,v.y));ctx.closePath();ctx.fillStyle=q.fill;ctx.fill();ctx.strokeStyle=q.wire?'rgba(29,67,96,.16)':q.fill;ctx.lineWidth=q.wire?.5:.4;ctx.stroke();}ctx.globalAlpha=1;
      for(const desc of d.lines||[]){const pts=desc.points.filter(v=>Number.isFinite(v.z)).map(v=>project(v.x,v.y,v.z));if(desc.halo)line(ctx,pts,'#ffffffce',(desc.width||1.5)+1.8,desc.dashed);line(ctx,pts,desc.color||'#de8b3f',desc.width||1.5,desc.dashed);}
      const axis='#849fa9';line(ctx,[p(d.xMin,d.yMax),p(d.xMax,d.yMax)],axis,1);line(ctx,[p(d.xMin,d.yMin),p(d.xMin,d.yMax)],axis,1);line(ctx,[project(d.xMin,d.yMax,zMin),project(d.xMin,d.yMax,zMax)],axis,1);
      ctx.font='10px "Segoe UI","Microsoft YaHei",sans-serif';ctx.fillStyle='#78919b';
      for(const x of d.xTicks){const q=p(x,d.yMax);line(ctx,[q,{x:q.x,y:q.y+4}],axis,.8);ctx.textAlign='center';ctx.fillText(format(x),q.x,q.y+17);}
      for(const y of d.yTicks){const q=p(d.xMin,y);ctx.textAlign='right';ctx.fillText(format(y),Math.max(24,q.x-10),q.y+(y===d.yMax?11:3));}
      const axisText=(text,x,y)=>{
        ctx.save();ctx.lineJoin='round';ctx.strokeStyle='rgba(255,255,255,.96)';ctx.lineWidth=3.5;
        ctx.strokeText(text,x,y);ctx.fillText(text,x,y);ctx.restore();
      };
      for(let z=zMin;z<=zMax+step*.01;z+=step){const q=project(d.xMin,d.yMax,z);ctx.textAlign='right';axisText(format(z),q.x-8,q.y-(z===zMin?10:4));}
      ctx.font='11px "Segoe UI","Microsoft YaHei",sans-serif';ctx.fillStyle='#476c7b';let q=p(d.xMin+(d.xMax-d.xMin)*.8,d.yMax);ctx.textAlign='center';ctx.fillText(d.xLabel,clamp(q.x+8,60,w-60),q.y+(d.legend?50:39));q=p(d.xMin,d.yMin);ctx.textAlign='left';ctx.fillText(d.yLabel,Math.max(10,q.x-70),q.y-(d.secondaryAxis?35:17));q=project(d.xMin,d.yMax,zMax);axisText(d.zLabel||'开度 / 步',q.x-6,q.y-19);
      if(d.secondaryAxis){const {from,to}=d.secondaryAxis;line(ctx,[p(from,d.yMin),p(to,d.yMin)],'#8b67b0',1.5);const label=(text,x,y,size=10)=>{ctx.font=`${size}px "Segoe UI","Microsoft YaHei",sans-serif`;const bw=ctx.measureText(text).width+8,bx=clamp(x-bw/2,3,w-bw-3);ctx.fillStyle='#ffffffed';ctx.fillRect(bx,y-size,bw,size+4);ctx.fillStyle='#754b9a';ctx.textAlign='center';ctx.fillText(text,bx+bw/2,y);};const ticks=[from,...d.xTicks.filter(x=>x>=from+6&&x<=to-6)];if(to-from>=6)ticks.push(to);for(const x of ticks){const v=p(x,d.yMin);line(ctx,[v,{x:v.x,y:v.y-4}],'#8b67b0',.8);label(format(d.secondaryAxis.map(x)),v.x,v.y-10);}const v=p((from+to)/2,d.yMin);label(d.secondaryAxis.label,v.x,v.y-54,11);}
      drawMarkers(ctx,d.points||[],project,p,w,h);
    }
    nearest(e){const rect=this.canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;let best=null,dist=256;for(const p of this.projected){const d=(p.x-x)**2+(p.y-y)**2+(p.penalty||0);if(d<dist){dist=d;best=p;}}return best;}
    pointerMove(e){if(this.drag){const dx=e.clientX-this.drag.x,dy=e.clientY-this.drag.y;if(Math.hypot(dx,dy)>3)this.drag.moved=true;if(this.drag.moved){this.yaw=this.drag.yaw+dx*.008;this.pitch=clamp(this.drag.pitch+dy*.006,.12,1.5);this.view='free';this.onViewChange?.(this.view);this.requestDraw();}return;}const point=this.nearest(e);if(!point||!this.tooltip){this.hideTooltip();return;}const rect=this.canvas.getBoundingClientRect();this.tooltip.textContent=this.data.tooltip?.(point.dataX,point.dataY,point.value)||`${format(point.dataX)} / ${format(point.dataY)}\n${format(point.value)}`;this.tooltip.hidden=false;this.tooltip.style.left=clamp(e.clientX-rect.left+14,4,this.canvas.parentElement.clientWidth-this.tooltip.offsetWidth-8)+'px';this.tooltip.style.top=clamp(e.clientY-rect.top+12,4,this.canvas.parentElement.clientHeight-this.tooltip.offsetHeight-8)+'px';}
    hideTooltip(){if(this.tooltip)this.tooltip.hidden=true;}
    exportPng(title,notes=[]){this.draw();const canvas=document.createElement('canvas'),ratio=Math.min(devicePixelRatio||1,2),width=this.canvas.width/ratio,ctx=canvas.getContext('2d'),lines=[];ctx.font='11px "Microsoft YaHei",sans-serif';for(const note of notes){let text='';for(const char of String(note)){if(text&&ctx.measureText(text+char).width>width-36){lines.push(text);text='';}text+=char;}if(text)lines.push(text);}canvas.width=this.canvas.width;canvas.height=this.canvas.height+Math.round((56+lines.length*20+Math.ceil((this.data?.legend?.length||0)/(width<500?2:4))*22)*ratio);ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(this.canvas,0,0);ctx.scale(ratio,ratio);let y=this.canvas.height/ratio;
      if(this.data?.legend){
        const count=width<500?2:4,items=this.data.legend;
        ctx.font='12px "Segoe UI","Microsoft YaHei",sans-serif';
        items.forEach((item,i)=>{
          const x=18+(i%count)*(width-36)/count,top=y+8+Math.floor(i/count)*22;
          ctx.fillStyle=item.color;ctx.fillRect(x,top,13,10);
          ctx.fillStyle='#304958';ctx.fillText(item.label,x+19,top+10);
        });
        y+=Math.ceil(items.length/count)*22;
      }
      ctx.fillStyle='#244954';ctx.font='bold 14px "Microsoft YaHei",sans-serif';ctx.fillText(title,18,y+25);ctx.font='11px "Microsoft YaHei",sans-serif';lines.forEach((text,i)=>ctx.fillText(text,18,y+49+i*20));return canvas.toDataURL('image/png');}
  }
  root.EEVSurfaceChart=SurfaceChart;
  root.EEVChartColor=color;
})(window);
