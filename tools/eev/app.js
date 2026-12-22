(function(){
  'use strict';
  const M=window.EEVModel,S=window.EEVStorage,VERSION='v1.6.0',$=id=>document.getElementById(id),keys=Object.keys(M.DEFAULTS);
  const fmt=n=>Number.isFinite(n)?(Number.isInteger(n)?String(n):Number(n.toFixed(2)).toString()):'—',signed=n=>(n>0?'+':'')+fmt(n),num=id=>$(id).value.trim()===''?NaN:Number($(id).value);
  const state={mode:'heating',params:{...M.DEFAULTS},name:'默认参数',profiles:[],history:[],saved:null,ready:false,saving:false,storageAvailable:false,valid:true,revision:0,grid:null,minGrid:null,current:null,minCurrent:null,frequency:45,outlet:45,delta:null,water:45,ambient:7,range:M.plotRanges(),geometryKey:''};
  let previewTimer=0;
  const bandColors=['#136cbd','#008679','#8851bc','#c66820'];
  const bandLabels=['≥ 60 Hz','45 ≤ f < 60 Hz','30 ≤ f < 45 Hz','< 30 Hz'];
  let soloBand=null;
  function bandAtFrequency(){
    return state.frequencyValid?M.BAND_FREQUENCIES.findIndex(f=>state.frequency>=f):null;
  }
  function initSidebar(){
    const button=$('sidebarToggle'),sidebar=$('sidebar'),shell=sidebar.closest('.shell');
    const preference='eev-opening.sidebarCollapsed',visual=shell.querySelector('.visual-area');
    let sidebarScroll=0;
    function setCollapsed(collapsed){
      sidebar.hidden=collapsed;
      shell.classList.toggle('sidebar-collapsed',collapsed);
      button.setAttribute('aria-expanded',String(!collapsed));
      button.querySelector('span').textContent=collapsed?'展开侧栏':'收起侧栏';
    }
    let collapsed=false;
    try{collapsed=localStorage.getItem(preference)==='1';}catch{/* 禁用本地存储时默认展开。 */}
    setCollapsed(collapsed);
    button.addEventListener('click',()=>{
      const split=window.matchMedia('(min-width:761px)').matches;
      // 切换宽度会改变曲面高度，按当前可见卡片保持右栏的阅读位置。
      const top=visual.getBoundingClientRect().top;
      const anchor=split&&visual.scrollTop>0
        ?Array.from(visual.children).find(el=>el.getBoundingClientRect().bottom>top):null;
      const previousTop=anchor?.getBoundingClientRect().top;
      if(split&&!sidebar.hidden)sidebarScroll=sidebar.scrollTop;
      setCollapsed(!sidebar.hidden);
      if(split&&!sidebar.hidden)sidebar.scrollTop=sidebarScroll;
      if(anchor)visual.scrollTop+=anchor.getBoundingClientRect().top-previousTop;
      try{localStorage.setItem(preference,sidebar.hidden?'1':'0');}catch{/* 当前页面仍可切换。 */}
    });
  }
  function initBandControls(){
    bandLabels.forEach((label,i)=>{
      const button=document.createElement('button');
      button.type='button';button.className='band-key';button.dataset.band=i;
      button.style.setProperty('--tone',bandColors[i]);button.setAttribute('aria-pressed','false');
      const name=document.createElement('span');name.className='band-name';name.textContent=label;
      const reading=document.createElement('span');reading.className='band-reading';
      const value=document.createElement('strong'),unit=document.createElement('small');
      value.textContent='—';unit.textContent='步';reading.append(value,unit);button.append(name,reading);
      button.addEventListener('click',()=>{soloBand=soloBand===i?null:i;drawMinimum();});
      $('bandLegend').append(button);
      $('minimumMetric').append(option(String(i),label+' · 环温 × 出水'));
    });
    $('showAllBands').addEventListener('click',()=>{soloBand=null;drawMinimum();});
    $('minimumMetric').addEventListener('change',updateDataViews);
  }
  function renderBandLegend(){
    const current=bandAtFrequency();
    $('bandLegend').classList.toggle('solo',soloBand!==null);
    [...$('bandLegend').children].forEach((btn,i)=>{
      const value=state.valid&&state.ambientValid&&M.validWater(state.outlet)
        ?M.minimum(state.params,state.ambient,state.outlet,M.BAND_FREQUENCIES[i]).value:'—';
      btn.querySelector('strong').textContent=value;
      btn.classList.toggle('current',current===i);
      btn.setAttribute('aria-pressed',String(soloBand===i));
      btn.title=soloBand===i?'恢复四档对比':'单独查看 '+bandLabels[i]+' 曲面，保持实际频率';
      btn.setAttribute('aria-label',bandLabels[i]+'，'+value+' 步'+(current===i?'，当前频率档':'')+'，'+btn.title);
    });
    $('showAllBands').disabled=soloBand===null;
    $('minimumBandHint').textContent=soloBand===null?'点击频率区间单独查看':'单档查看 · 再次点击恢复四档';
    $('minimumChartOutlet').textContent=M.validWater(state.outlet)?fmt(state.outlet)+'°C':'—';
    $('minimumFrequencyRange').textContent=state.frequencyValid?state.frequency+' Hz':'—';
    const focused=soloBand??current;
    $('minimumFocusNote').textContent=focused===null?'':(soloBand===null?'当前频率档  ':'单独查看  ')+bandLabels[focused];
    $('minimumFocusNote').style.color=bandColors[focused]||'';
    $('minimumFocusNote').parentElement.querySelector('.line-swatch').style.borderColor=bandColors[focused]||'';
    $('minimumDot').style.background=bandColors[current]||'';
    if(state.valid&&state.minCurrent){
      const m=state.minCurrent;
      const actual=`环温 ${ambientText(state.ambient)}，出水 ${fmt(state.outlet)}°C，实际 ${state.frequency} Hz，最小开度 ${m.value} 步`;
      $('minimumCaption').textContent=actual+(soloBand!==null&&soloBand!==current?' · 所选档 '+M.minimum(state.params,state.ambient,state.outlet,M.BAND_FREQUENCIES[soloBand]).value+' 步':'');
    }
    const shown=soloBand===null?state.layers:state.layers?.bands[soloBand];
    $('minimumRangeValue').textContent=state.valid&&shown?shown.min+'～'+shown.max:'—';
  }
  const ambientText=a=>Number.isFinite(a)&&a>=M.BOUNDS.ambientMin&&a<=M.BOUNDS.ambientMax?a+'°C':'—';
  function baseSource(base){
    const n=base.offset;
    return base.parameter.toUpperCase()+(n===0?'':(n<0?' − ':' + ')+(Math.abs(n)===1?'':Math.abs(n)+'×')+'P350');
  }
  function revealBaseCell(){
    const table=$('baseLookupTable'),scroller=table.parentElement;
    const cell=table.querySelector('td.current-cell');
    if(!cell||!scroller.clientWidth||scroller.scrollWidth<=scroller.clientWidth)return;
    const rect=cell.getBoundingClientRect(),left=table.rows[0].cells[0].getBoundingClientRect().right;
    const right=scroller.getBoundingClientRect().right-2;
    if(rect.left<left||rect.right>right)scroller.scrollLeft+=(rect.left+rect.right-left-right)/2;
  }
  new ResizeObserver(revealBaseCell).observe($('baseLookupTable').parentElement);
  function updateBaseTable(){
    const table=$('baseLookupTable');
    table.replaceChildren();
    if(!state.valid){$('baseLookupNote').textContent='请先修正参数';return;}
    const p=state.params,columns=M.AMBIENT_EDGES.slice(0,-1),frequencies=M.BAND_FREQUENCIES;
    const active=state.ambientValid&&state.frequencyValid?M.minimumBase(p,state.ambient,state.frequency):null;
    const head=table.createTHead().insertRow(),body=table.createTBody();
    function header(row,text,scope,highlight=false){
      const th=document.createElement('th');th.scope=scope;th.textContent=text;
      if(highlight)th.className='current-axis';
      row.append(th);return th;
    }
    header(head,'TA (℃) →\n↓ 频率 (Hz)','col');
    columns.forEach((a,c)=>{
      const label=(c===0?'(-∞':'['+a)+','+(M.AMBIENT_BREAKS[c]??'+∞')+')';
      const th=header(head,label,'col',c===active?.column);
      const name=document.createElement('small');name.textContent=M.minimumBase(p,a,0).parameter.toUpperCase();th.append(name);
    });
    frequencies.forEach((f,r)=>{
      const row=body.insertRow();
      header(row,'['+f+','+(frequencies[r-1]??'+∞')+')','row',r===active?.band);
      columns.forEach((a,c)=>{
        const base=M.minimumBase(p,a,f),cell=row.insertCell();
        cell.textContent=fmt(base.base45);cell.title=baseSource(base)+' = '+base.base45;
        if(active?.band===r&&active.column===c)cell.className='current-cell';
      });
    });
    if($('minimumDataDetails').open)revealBaseCell();
    $('baseLookupNote').textContent=active?`当前环温 ${ambientText(state.ambient)}，频率 ${state.frequency} Hz。EEV_min-45 = ${baseSource(active)} = ${fmt(active.base45)}，尚未计入出水修正和 P343 下限。`:'填写有效的环温和频率后，会标出对应的基础开度。';
  }
  const setError=(id,message)=>{$(id).textContent=message;$(id).hidden=!message;};
  function storageError(error){state.storageAvailable=false;setError('storageError','本地记录保存不可用：'+error.message+'。当前会话仍可计算。');}
  function storageHealthy(){state.storageAvailable=true;setError('storageError','');}
  function normalizeProfile(raw){const params=M.normalizeParams(raw?.params,state.defaultProfile.params);if(M.validate(params).length)return null;return{...raw,params,name:typeof raw.name==='string'&&raw.name.trim()?raw.name.trim():'自定义参数'};}
  function fileProfiles(){
    try{const config=window.EEV_PARAMETER_CONFIGS;if(!config||!Array.isArray(config.profiles)||!config.profiles.length)throw new Error('未读取到有效的 p-configs.js');const ids=new Set();state.profiles=config.profiles.map((p,i)=>{const id=String(p.id||'').trim(),name=String(p.name||'').trim().slice(0,80),params=M.normalizeParams(p.params);if(!id||ids.has(id)||!name)throw new Error(`第${i+1}项需要名称和唯一id`);ids.add(id);const errors=M.validate(params);if(errors.length)throw new Error(name+'：'+errors.join('；'));return{id,name,params};});return state.profiles.find(p=>p.id===config.defaultId)||state.profiles[0];}
    catch(error){state.profiles=[{id:'default',name:'默认参数',params:{...M.DEFAULTS}}];setError('configError',error.message+'。当前使用内置默认参数，检查配置后刷新。');return state.profiles[0];}
  }
  function option(value,text){const el=document.createElement('option');el.value=value;el.textContent=text;return el;}
  function date(value){return new Date(value).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});}
  function profileOptions(selected=$('profileSelect').value){const select=$('profileSelect');select.replaceChildren();const files=document.createElement('optgroup');files.label='配置文件';state.profiles.forEach(p=>files.append(option('config:'+p.id,p.name)));select.append(files,option('custom','自定义参数'));if(state.history.length){const group=document.createElement('optgroup');group.label='已保存历史';state.history.forEach(r=>group.append(option('history:'+r.id,r.name+' · '+date(r.createdAt))));select.append(group);}select.value=[...select.options].some(o=>o.value===selected)?selected:'custom';}
  function renderHistory(){const list=$('historyList');list.replaceChildren();$('historyCount').textContent=state.history.length+' 条';if(!state.history.length){const empty=document.createElement('p');empty.className='history-empty';empty.textContent='尚无记录，点击保存后会显示在这里。';list.append(empty);return;}
    for(const record of state.history){const item=document.createElement('div');item.className='history-item';item.classList.toggle('selected',$('profileSelect').value==='history:'+record.id);const load=document.createElement('button');load.type='button';load.className='history-load';load.dataset.historyLoad=record.id;load.disabled=state.saving;const title=document.createElement('b');title.textContent=record.name;const time=document.createElement('time');time.textContent=date(record.createdAt);time.dateTime=new Date(record.createdAt).toISOString();const values=document.createElement('span');values.className='history-values';for(const key of (state.mode==='cooling'?M.COOLING_KEYS:M.HEATING_KEYS)){const value=document.createElement('span');value.textContent=key.toUpperCase()+' '+fmt(record.params[key]);values.append(value);}load.append(title,time,values);const remove=document.createElement('button');remove.type='button';remove.className='history-delete';remove.dataset.historyDelete=record.id;remove.textContent='删除';remove.disabled=state.saving;remove.setAttribute('aria-label','删除历史记录：'+record.name);item.append(load,remove);list.append(item);}
  }
  function snapshot(){return{params:Object.fromEntries(keys.map(k=>[k,M.COOLING_KEYS.includes(k)&&$(k).value===''&&!$(k).validity.badInput?null:num(k)])),name:$('profileName').value.trim()||'自定义参数'};}
  function previewStatus(message){const draft=snapshot(),selection=$('profileSelect').value,saved=!!(state.saved&&keys.every(k=>draft.params[k]===state.saved.params[k])&&draft.name===state.saved.name)||selection.startsWith('history:')&&state.history.some(r=>r.id===selection.slice(8)),file=selection.startsWith('config:');$('draftBadge').textContent=saved?'已保存':file?'已应用':'未保存';$('draftBadge').classList.toggle('pending',!saved&&!file);$('updateStatus').textContent=message||(file?'已应用文件配置，无需保存。':saved?'当前参数已保存，可直接查询。':'图表已自动更新，点击保存可保存当前参数。');$('updateStatus').classList.toggle('saved',saved||file);}
  function lock(locked){$('profileSelect').disabled=locked;document.querySelectorAll('.mode-switch button').forEach(b=>b.disabled=locked);$('parameterForm').querySelectorAll('input,select,button').forEach(el=>el.disabled=locked);$('historyList').querySelectorAll('button').forEach(el=>el.disabled=locked);$('updateParams').textContent=state.saving?'正在保存…':'保存';}
  function fill(profile,source,message){keys.forEach(k=>$(k).value=profile.params[k]);$('profileName').value=profile.name;$('profileSelect').value=[...$('profileSelect').options].some(o=>o.value===source)?source:'custom';if(state.ready)preview(message);renderHistory();}
  function preview(message){clearTimeout(previewTimer);if(!state.ready||state.saving)return false;const draft=snapshot(),errors=M.validate(draft.params,state.mode);setError('paramError',errors.join('；'));keys.forEach(k=>$(k).setAttribute('aria-invalid',String(M.COOLING_KEYS.includes(k)?draft.params[k]!==null&&(!Number.isInteger(draft.params[k])||draft.params[k]<0):!Number.isFinite(draft.params[k])||(k==='p343'&&(!Number.isInteger(draft.params[k])||draft.params[k]<0))||((k==='p357'||k==='p358')&&draft.params.p357<=draft.params.p358))));
    if(errors.length){state.valid=false;state.grid=state.minGrid=null;state.current=state.minCurrent=null;clearResults();if(state.mode==='cooling')coolingView.update(draft.params,num('ambient'),false);setChartErrors(true);initialChart.setData(null);minimumChart.setData(null);initialData.setData(null);minimumData.setData(null);$('draftBadge').textContent='参数无效';$('draftBadge').classList.add('pending');$('updateStatus').textContent='请填写有效参数，图表会自动更新。';return false;}
    state.valid=true;state.params={...draft.params};state.name=draft.name;state.revision++;$('profileSelect').title='使用配置：'+state.name;refresh();previewStatus(message);return true;
  }
  function custom(){if($('profileSelect').value!=='custom'){$('profileSelect').value='custom';$('profileName').value='自定义参数';}clearTimeout(previewTimer);previewTimer=setTimeout(()=>preview(),90);renderHistory();}
  async function save(){if(!state.ready||state.saving)return;if(!preview()){$('parameterEditor').open=true;$('updateStatus').textContent='请修正参数后再保存。';return;}const draft=snapshot();
    const allErrors=M.validate(draft.params);
    if(allErrors.length){
      const other=state.mode==='heating'?'制冷':'制热';
      setError('paramError','请切换到'+other+'模式并修正后保存。'+allErrors.join('；'));
      $('updateStatus').textContent='两种模式的参数会一起保存。';return;
    }
    const record={id:crypto.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),createdAt:Date.now(),...draft,appVersion:VERSION};state.saving=true;$('draftBadge').textContent='保存中';$('updateStatus').textContent='正在保存…';lock(true);let saved=false;try{await S.commit(record,{...draft,lastRecordId:record.id});storageHealthy();state.saved={...draft,lastRecordId:record.id};state.history.unshift(record);profileOptions('history:'+record.id);saved=true;}catch(error){storageError(error);}state.saving=false;$('draftBadge').textContent=saved?'已保存':'未保存';$('draftBadge').classList.toggle('pending',!saved);$('updateStatus').textContent=saved?'已保存制热和制冷的 20 个 P 参数。':'本次保存失败，当前参数仍可计算；请点击保存重试。';$('updateStatus').classList.toggle('saved',saved);renderHistory();lock(false);}
  function loadHistory(id){if(state.saving)return;const record=state.history.find(r=>r.id===id);if(record){fill(record,'history:'+id,'已应用历史参数，无需重复保存。');$('parameterEditor').open=true;}}
  async function removeHistory(id){if(state.saving)return;try{await S.deleteHistory(id);storageHealthy();state.history=state.history.filter(r=>r.id!==id);profileOptions();renderHistory();$('updateStatus').textContent='历史记录已删除。';}catch(error){storageError(error);}}
  async function initialize(){lock(true);const fallback=state.defaultProfile=fileProfiles();let active=null,position=null,legacy=null;try{await S.open();storageHealthy();const [saved,location,history]=await Promise.all([S.read('state','active'),S.read('state','location'),S.listHistory()]);active=normalizeProfile(saved);position=location;state.history=history.map(normalizeProfile).filter(r=>r&&typeof r.id==='string'&&Number.isFinite(r.createdAt)&&!Number.isNaN(new Date(r.createdAt).getTime()));if(!active){try{const old=JSON.parse(localStorage.getItem('eev-opening-v2')||localStorage.getItem('eev-opening-v1'));if(old)legacy=normalizeProfile({...old,name:'上次使用参数'});}catch(_){}}}catch(error){storageError(error);}state.saved=active;const chosen=active||legacy||fallback,selected=active?.lastRecordId&&state.history.some(r=>r.id===active.lastRecordId)?'history:'+active.lastRecordId:chosen===fallback?'config:'+fallback.id:'custom';profileOptions(selected);fill(chosen,selected);const pos=position||legacy;
    if(Number.isFinite(pos?.ambient)&&pos.ambient>=-30&&pos.ambient<=45)$('ambient').value=pos.ambient;
    if(M.validWater(pos?.water))$('water').value=pos.water;
    if(Number.isFinite(pos?.frequency)&&pos.frequency>=0)$('frequency').value=pos.frequency;
    if(M.validWater(pos?.outlet))$('outlet').value=pos.outlet;
    if(Number.isFinite(pos?.delta)&&M.validWater(pos?.water)&&Math.abs(pos.delta)<=80&&M.validWater(M.shiftWater(pos.water,pos.delta)))$('delta').value=pos.delta;
    try{
      const last=localStorage.getItem('eev-opening.coolingTA');
      if(last!==null&&Number.isFinite(Number(last)))state.coolingTA=last;
      if(localStorage.getItem('eev-opening.mode')==='cooling')setMode('cooling');
    }catch{/* 关闭本地存储时仍可切换模式。 */}
    state.ready=true;lock(false);preview();renderHistory();document.body.dataset.ready='true';
  }

  function clearResults(){$('overlaySlicesKey').hidden=true;state.layers=null;renderBandLegend();updateBaseTable();$('minimumBand').textContent='';$('minimumLimited').textContent='—';$('minimumFloor').textContent='—';$('minimumPlotError').textContent=$('plotError').textContent='请先修正参数';for(const id of ['openingValue','rawOpeningValue','linkedMinimumValue','baseValue','correctionValue','minimumValue','minimumBase','outletCorrection'])$(id).textContent='—';$('pointCaption').textContent=$('minimumCaption').textContent='请填写有效参数和工况';}
  function setChartErrors(bad){$('plotError').hidden=$('minimumPlotError').hidden=!bad;for(const id of ['exportPng','exportMinimumPng','exportCsv','exportMinimumCsv'])$(id).disabled=bad;}
  const coolingView=new EEVCoolingView({
    download,downloadText,
    onPick:ta=>{$('ambient').value=ta;refresh();},
    onEdit:key=>{
      const sidebar=$('sidebar');
      if(sidebar.hidden)$('sidebarToggle').click();
      $('parameterEditor').open=true;
      $(key).focus({preventScroll:true});$(key).scrollIntoView({block:'center'});
    }
  });
  function setMode(mode){
    if(mode===state.mode||state.saving)return;
    const cooling=mode==='cooling',ambient=$('ambient');
    // 两种模式仅共享参数方案，保留各自最后输入的工况。
    if(cooling){
      state.heatingTA=ambient.value;
      ambient.removeAttribute('min');ambient.removeAttribute('max');
      ambient.value=state.coolingTA??ambient.value;
    }else{
      state.coolingTA=ambient.value;
      ambient.min=M.BOUNDS.ambientMin;ambient.max=M.BOUNDS.ambientMax;
      ambient.value=state.heatingTA;
    }
    state.mode=document.body.dataset.mode=mode;
    $('modeTitle').textContent=cooling?'制冷开度计算':'制热开度计算';
    for(const button of document.querySelectorAll('.mode-switch button')){
      const active=button.dataset.mode===mode;
      button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));
    }
    $('pointError').hidden=true;
    document.querySelector('.visual-area').scrollTop=0;
    if(!state.ready)return;
    try{localStorage.setItem('eev-opening.mode',mode);}catch{}
    preview();renderHistory();
  }
  for(const button of document.querySelectorAll('.mode-switch button')){
    button.addEventListener('click',()=>setMode(button.dataset.mode));
  }
  function query(){const deltaInput=$('delta'),blank=deltaInput.value.trim()===''&&!deltaInput.validity.badInput,delta=blank?null:num('delta'),water=num('water'),frequency=num('frequency'),ambient=num('ambient');const linked=!blank;
    $('outlet').readOnly=linked;$('outlet').classList.toggle('derived-value',linked);
    const deltaValid=blank||(Number.isFinite(delta)&&Math.abs(delta)<=80);
    let outlet=num('outlet'),linkError='';
    if(linked){
      try{outlet=M.outletAt(water,delta);}
      catch(error){outlet=NaN;linkError=error.message;}
      $('outlet').value=M.validWater(outlet)?String(outlet):'';
    }
    return{delta,water,ambient,frequency,outlet,linked,linkError,ambientValid:Number.isFinite(ambient)&&ambient>=M.BOUNDS.ambientMin&&ambient<=M.BOUNDS.ambientMax,deltaValid,frequencyValid:Number.isFinite(frequency)&&frequency>=0};
  }
  function refresh(){
    if(!state.ready||!state.valid)return;
    if(state.mode==='cooling'){
      const ta=num('ambient');
      setError('pointError',Number.isFinite(ta)?'':'请输入环温 TA');
      $('ambient').setAttribute('aria-invalid',String(!Number.isFinite(ta)));
      coolingView.update(state.params,ta,true);
      if(Number.isFinite(ta))try{localStorage.setItem('eev-opening.coolingTA',String(ta));}catch{}
      return;
    }
    const q=query();Object.assign(state,q);let initialError='',minimumError='';state.current=state.minCurrent=null;
    try{if(q.linkError)throw new Error(q.linkError);if(!q.ambientValid)throw new Error('请在上方输入 −30～45°C 范围内的环温 TA');state.minCurrent=M.minimum(state.params,q.ambient,q.outlet,q.frequency);}catch(error){minimumError=error.message;}
    try{if(!q.deltaValid)throw new Error('温差须在 −80～80°C 之间，留空可取消联动');state.current=M.combined(state.params,q.ambient,q.water,q.frequency,q.delta);}catch(error){initialError=error.message;}
    setError('minimumPickError','');setError('pointError',initialError);setError('minimumError',minimumError);$('ambient').setAttribute('aria-invalid',String(!q.ambientValid));$('water').setAttribute('aria-invalid',String(!M.validWater(q.water)));$('frequency').setAttribute('aria-invalid',String(!q.frequencyValid));$('delta').setAttribute('aria-invalid',String(!q.deltaValid));
    $('outlet').setAttribute('aria-invalid',String(!M.validWater(q.outlet)));
    $('outletMode').textContent=q.linked?'出水＝进水＋温差，范围 0～80°C。清空温差可独立输入。':'出水温度范围为 0～80°C。';
    const canLink=q.linked&&q.deltaValid&&q.frequencyValid,initialGeometryValid=!q.linked||canLink;
    const dataKey=[state.revision,q.linked?q.delta:'none',q.linked?q.frequency:'none'].join('|');
    if(!initialGeometryValid){state.grid=null;}else if(!state.grid||state.geometryKey!==dataKey){state.grid=M.makeGrid(state.params,canLink?{delta:q.delta,frequency:q.frequency}:{});state.geometryKey=dataKey;}
    const range=M.plotRanges(q.outlet,q.frequency),rangeKey=[state.revision,q.ambient,range.outletMin,range.outletMax,range.frequencyMax].join('|');state.range=range;
    const layerKey=[state.revision,range.outletMin,range.outletMax].join('|');
    if(!state.layers||layerKey!==state.layerKey){
      state.layers=M.makeMinimumSurfaces(state.params,range);state.layerKey=layerKey;
    }
    if(!q.ambientValid){state.minGrid=null;}else if(!state.minGrid||state.minimumGeometryKey!==rangeKey){state.minGrid=M.makeMinimumGrid(state.params,q.ambient,range);state.minimumGeometryKey=rangeKey;}
    $('showMinimumOverlay').disabled=!canLink;$('constraintLegend').hidden=!canLink;$('overlayAxisHint').textContent=canLink?`出水＝进水 ${signed(q.delta)}°C`:'需填写有效温差';
    $('linkStatus').classList.toggle('linked',canLink);$('linkStatus').textContent=canLink?`已联动：出水＝进水 ${signed(q.delta)}°C，频率 ${q.frequency} Hz。有效进水 ${fmt(state.grid.from)}～${fmt(state.grid.to)}°C，出水超出 0～80°C 的区域留空。`:q.linked?'温差或频率无效，请修正后联动。':'温差未填写：独立显示初始开度。填写温差后叠加最小开度，并执行下限修正。';
    updateReadouts();updateBaseTable();setChartErrors(false);
    $('plotError').textContent='请检查温差和运行频率';$('plotError').hidden=!!state.grid;$('exportPng').disabled=$('exportCsv').disabled=!state.grid;
    const grid=state.grid;if(grid){$('rangeValue').textContent=fmt(grid.min)+'～'+fmt(grid.max);$('legendMin').textContent=grid.min;$('legendMax').textContent=grid.max;$('gridCount').textContent=grid.count.toLocaleString('en-US')+' 点';}else{$('gridCount').textContent=$('legendMin').textContent=$('legendMax').textContent=$('rangeValue').textContent='—';}
    $('minimumOutletRange').textContent=fmt(range.outletMin)+'～'+fmt(range.outletMax)+'°C';
    const minOption=$('tableMetric').querySelector('[value="minimum"]');minOption.disabled=!canLink;if(!canLink&&$('tableMetric').value==='minimum')$('tableMetric').value='final';
    drawCharts();updateDataViews();
    if(state.current&&state.minCurrent&&state.storageAvailable)S.saveLocation(q.ambient,q.water,{frequency:q.frequency,outlet:q.outlet,delta:q.delta}).catch(storageError);
  }
  function updateReadouts(){const p=state.current,m=state.minCurrent;$('openingValue').textContent=p?fmt(p.value):'—';$('rawOpeningValue').textContent=p?fmt(p.initial):'—';$('linkedMinimumValue').textContent=p?.linked?fmt(p.minimum):'—';$('baseValue').textContent=p?fmt(p.base):'—';$('baseValue').title=p?String(p.base):'';$('correctionValue').textContent=p?signed(p.percent)+'%':'—';$('resultKind').textContent=p?.linked?(p.raised?'已按最小开度上调':'已联动最小开度'):'未关联出水温度';$('pointCaption').textContent=p?`环温 ${ambientText(state.ambient)}，进水 ${fmt(state.water)}°C${p.linked?`，出水 ${fmt(p.outlet)}°C，最小开度 ${p.minimum} 步`:''}，初始开度 ${p.value} 步`:'请填写有效的环温、进水及联动条件';
    $('minimumAmbient').textContent=$('minimumChartAmbient').textContent=ambientText(state.ambient);
    $('minimumBand').textContent=state.ambientValid&&state.frequencyValid?baseSource(M.minimumBase(state.params,state.ambient,state.frequency)):'';
    $('minimumValue').textContent=m?m.value:'—';$('minimumBase').textContent=m?fmt(m.base45):'—';$('outletCorrection').textContent=m?signed(m.correction):'—';$('minimumFloor').textContent=state.params.p343;$('minimumStatus').textContent=state.frequencyValid?'频率 '+state.frequency+' Hz':'';$('minimumLimited').textContent=m?(m.limited?'已执行 P343 下限':'未触及下限'):'—';if(!m)$('minimumCaption').textContent='请填写有效环温、出水温度和频率';}

  function pickInitial(inlet,ambient){$('water').value=String(inlet);$('ambient').value=String(ambient);refresh();}
  function pickMinimum(outlet,ambient,frequency){
    if(state.linked){
      if(!state.deltaValid)return;
      const inlet=M.shiftWater(outlet,-state.delta);
      if(!M.validWater(inlet)){
        const message=`此点对应进水 ${fmt(inlet)}°C，超出初始图 0～80°C。可调整或清空温差后再查询。`;
        setError('minimumError',message);setError('minimumPickError',message);return;
      }
      $('water').value=String(inlet);
    }else $('outlet').value=String(outlet);
    if(Number.isFinite(ambient))$('ambient').value=String(ambient);
    if(Number.isFinite(frequency))$('frequency').value=String(frequency);
    refresh();
  }
  function pickMinimumTable(outlet,rowValue){
    if($('minimumMetric').value==='comparison'){
      const index=M.BAND_FREQUENCIES.indexOf(rowValue);
      pickMinimum(outlet,null,index===bandAtFrequency()?state.frequency:rowValue);
    }else pickMinimum(outlet,rowValue);
  }
  function viewButtons(chart,view){document.querySelectorAll(`[data-chart="${chart}"][data-view]`).forEach(button=>{button.classList.toggle('active',button.dataset.view===view);button.setAttribute('aria-pressed',String(button.dataset.view===view));});}
  const initialChart=new EEVSurfaceChart($('surface'),{tooltip:$('surfaceTooltip'),onPick:pickInitial,onViewChange:view=>viewButtons('initial',view)});
  const minimumChart=new EEVSurfaceChart($('minimumSurface'),{perspective:[-.38,.62],tooltip:$('minimumTooltip'),onPick:pickMinimum,onViewChange:view=>viewButtons('minimum',view)});
  function fixedX(x,nodes,fn,style){
    const positions=M.stepPositions(nodes,M.AMBIENT_BREAKS);
    return [{...style,points:nodes.map((y,i)=>({x,y:positions[i],z:fn(x,y)}))}];
  }
  function fixedY(y,nodes,fn,style){
    return [{...style,points:nodes.map(x=>({x,y,z:fn(x,y)}))}];
  }
  function clampLine({x,from,to},floor){
    return {color:'#d68c36',width:2.2,dashed:true,halo:true,points:[{x,y:from,z:floor},{x,y:to,z:floor}]};
  }
  // 在环温分段的两侧分别采样，避免跨一整个温度网格插值。
  function constraintLines(xs,ys,minimum,evaluate){
    const out=[],diff=ys.map(a=>xs.map(t=>M.corrected(state.params,a,t).value-minimum(t,a)+.5));
    for(let r=0;r<ys.length-1;r++)for(let c=0;c<xs.length-1;c++){
      const values=[diff[r][c],diff[r][c+1],diff[r+1][c+1],diff[r+1][c]];
      if(values.every(v=>v>0)||values.every(v=>v<0))continue;
      const x=[xs[c],xs[c+1],xs[c+1],xs[c]],y=[ys[r],ys[r],ys[r+1],ys[r+1]],cross=[];
      for(let e=0;e<4;e++){
        const n=(e+1)%4;
        if((values[e]<0)===(values[n]<0))continue;
        const t=values[e]/(values[e]-values[n]),px=x[e]+(x[n]-x[e])*t;
        const py=y[e]!==y[n]&&Math.abs(y[e]-y[n])<.00001?y[values[e]<0?e:n]:y[e]+(y[n]-y[e])*t;
        cross.push({x:px,y:py,z:evaluate(px,py)});
      }
      for(let i=0;i+1<cross.length;i+=2)out.push({color:'#d68631',width:2,halo:true,dashed:true,points:cross.slice(i,i+2)});
    }
    return out;
  }
  function drawCharts(){if(!state.valid){initialChart.setData(null);minimumChart.setData(null);return;}const p=state.params,g=state.grid;
    if(g){
      const clamps=g.linked?M.linkedClampSegments(p,state.frequency,state.delta):[];
      const xNodes=M.sampledAxis(g.from,g.to,[],80,[...g.water,25,45,70,...clamps.map(s=>s.x)]);
      const yNodes=M.sampledAxis(-30,45,g.linked?M.AMBIENT_BREAKS:[],75,[p.p357,p.p358]);
      const evaluate=(x,y)=>M.combined(p,y,x,state.frequency,g.linked?state.delta:null).value;
      const surfaces=[{name:g.linked?'修正后初始开度':'初始开度',xNodes,yNodes,evaluate,palette:'initial',colorMin:g.min,colorMax:g.max}],lines=[];
      if($('showKnots').checked){for(const x of [25,45,70])if(x>=g.from&&x<=g.to)lines.push(...fixedX(x,yNodes,evaluate,{color:'#176f81',width:1.8,halo:true}));for(const y of [p.p357,p.p358])if(y>=-30&&y<=45)lines.push(...fixedY(y,xNodes,evaluate,{color:'#176f81',width:1.8,halo:true}));}
      const overlay=g.linked&&$('showMinimumOverlay').checked;
      const minimum=(x,y)=>M.minimum(p,y,M.outletAt(x,g.delta),g.frequency).value;
      if(g.linked){
        if(overlay){
          surfaces.push({name:'关联最小开度',xNodes,yNodes,evaluate:minimum,color:'#a28ac9',alpha:.48});
          if($('showKnots').checked){
            for(const y of M.AMBIENT_BREAKS){
              lines.push(...fixedY(y,xNodes,minimum,{color:'#8d69bb',width:1.6,halo:true}));
            }
            for(const segment of clamps)lines.push({...clampLine(segment,p.p343),color:'#8052a8'});
          }
        }
        if($('showKnots').checked)lines.push(...constraintLines(xNodes,yNodes,minimum,evaluate));
      }
      if(g.from===g.to)for(const s of surfaces)lines.push(...fixedX(g.from,yNodes,s.evaluate,{color:s.color||'#176f81',width:2.5,halo:true}));
      const points=[];
      if(state.current){
        const x=state.water,y=state.ambient,{value,minimum:minValue}=state.current;
        if($('showSlices').checked){
          // 两条截线都经过精确输入点，小数工况也不吸附到整数网格。
          const xs=xNodes.includes(x)?xNodes:[...xNodes,x].sort((a,b)=>a-b);
          const ys=yNodes.includes(y)?yNodes:[...yNodes,y].sort((a,b)=>a-b);
          lines.push(...fixedY(y,xs,evaluate,{color:'#195b6d',width:1.7,halo:true}),
                     ...fixedX(x,ys,evaluate,{color:'#cf7e39',width:1.7,halo:true}));
          if(overlay){
            // 横轴仍用进水坐标，minimum 内部按温差转换为出水温度。
            const style={color:'#7139a6',width:2.2,dashed:[8,5],halo:true};
            lines.push(...fixedY(y,xs,minimum,style),...fixedX(x,ys,minimum,style));
          }
        }
        points.push({x,y,z:value,label:overlay?'初始 '+value+' 步':String(value),color:'#dc8038'});
        if(overlay)points.push({x,y,z:minValue,label:'最小 '+minValue+' 步',color:'#7139a6'});
      }
      initialChart.setData({yPositions:M.stepPositions(yNodes,g.linked?M.AMBIENT_BREAKS:[]),geometryKey:state.geometryKey+'|overlay:'+overlay,xMin:M.BOUNDS.waterMin,xMax:M.BOUNDS.waterMax,yMin:-30,yMax:45,xTicks:axisTicks(M.BOUNDS.waterMin,M.BOUNDS.waterMax,10),yTicks:[-30,-15,0,15,30,45],xLabel:'进水 / °C',yLabel:'环温 TA / °C',zLabel:'开度 / 步',surfaces,lines,points,secondaryAxis:g.linked?{label:'出水 Tw_outlet / °C',from:g.from,to:g.to,map:x=>M.outletAt(x,g.delta)}:null,tooltip:(x,y)=>{const v=M.combined(state.params,y,x,state.frequency,g.linked?state.delta:null);return`环温 ${fmt(y)}°C · 进水 ${fmt(x)}°C\n修正前 ${v.initial} 步${v.linked?` · 最小开度 ${v.minimum} 步\n出水 ${fmt(v.outlet)}°C · ${state.frequency}Hz`:''}\n当前初始开度 ${v.value} 步\n点击定位此工况`;}});
    }else initialChart.setData(null);
    $('overlayLegend').hidden=!(g?.linked&&$('showMinimumOverlay').checked);
    $('overlaySlicesKey').hidden=!(g?.linked&&state.current&&$('showMinimumOverlay').checked&&$('showSlices').checked);
    drawMinimum();
  }
  function drawMinimum(){
    renderBandLegend();
    if(!state.valid||!state.layers){minimumChart.setData(null);return;}
    const p=state.params,grid=state.layers,{range}=grid,active=bandAtFrequency(),focus=soloBand??active;
    const visible=grid.bands.filter(b=>soloBand===null||b.band===soloBand);
    const surfaces=[],outlines=[],knots=[],slices=[],points=[];
    const ordered=visible.slice().sort((a,b)=>Number(a.band===focus)-Number(b.band===focus));
    const hasPoint=state.ambientValid&&M.validWater(state.outlet);
    const yNodes=M.sampledAxis(-30,45,M.AMBIENT_BREAKS,15);
    for(const {band,frequency,clamps} of ordered){
      const selected=band===focus,color=bandColors[band];
      const evaluate=(x,y)=>M.minimum(p,y,x,frequency).value;
      const xNodes=M.sampledAxis(range.outletMin,range.outletMax,[],120,clamps.map(s=>s.x));
      surfaces.push({name:bandLabels[band],band,xNodes,yNodes,evaluate,color,alpha:soloBand!==null ? .64 : selected ? .48 : .21});
      const edge={color,width:selected?2.2:1.6};
      for(const y of [-30,45])outlines.push(...fixedY(y,xNodes,evaluate,edge));
      for(const x of [range.outletMin,range.outletMax])outlines.push(...fixedX(x,yNodes,evaluate,edge));
      if($('minimumShowKnots').checked){
        for(const y of M.AMBIENT_BREAKS)knots.push(...fixedY(y,xNodes,evaluate,{color:selected?color:color+'80',width:selected?1.45:.8,halo:selected}));
        for(const s of clamps)knots.push({...clampLine(s,p.p343),color:selected?'#d98924':color+'99',width:selected?2:1,halo:selected});
      }
      if(selected&&hasPoint){
        if($('minimumShowSlices').checked){
          slices.push(...fixedY(state.ambient,xNodes,evaluate,{color,width:2.2,halo:true}),
                      ...fixedX(state.outlet,yNodes,evaluate,{color,width:2.2,halo:true}));
        }
        const z=evaluate(state.outlet,state.ambient);
        points.push({x:state.outlet,y:state.ambient,z,label:String(z),color});
      }
    }
    const pickLayers=ordered.slice().reverse();
    minimumChart.setData({
      yPositions:M.stepPositions(yNodes,M.AMBIENT_BREAKS),
      geometryKey:[state.layerKey,soloBand,focus].join('|'),
      xMin:range.outletMin,xMax:range.outletMax,yMin:-30,yMax:45,
      xTicks:axisTicks(range.outletMin,range.outletMax,10),
      yTicks:[-30,-15,0,15,30,45],xLabel:'出水 Tw_outlet / °C',yLabel:'环温 TA / °C',zLabel:'最小开度 / 步',
      commonFloor:visible.length>1?p.p343:null,
      surfaces,lines:[...outlines,...knots,...slices],points,
      pickGrid:{x:grid.water,y:grid.ambient,layers:pickLayers},
      legend:visible.map(({band})=>({color:bandColors[band],label:bandLabels[band]})),
      tooltip:(x,y)=>{
        const rows=grid.bands.map(b=>{
          const m=M.minimum(p,y,x,b.frequency);
          return (b.band===focus?'● ':'  ')+bandLabels[b.band]+'    '+m.value+' 步'+(m.limited?'（P343）':'');
        });
        return ['环温 '+ambientText(y)+' · 出水 '+fmt(x)+'°C',...rows,'点击定位，保留运行频率'].join('\n');
      }
    });
  }
  function axisTicks(min,max,step){const out=[min];for(let v=Math.ceil(min/step)*step;v<max;v+=step)if(v>min)out.push(v);if(max>min)out.push(max);return out;}

  const initialData=new EEVDataView({details:'dataDetails',tableDetails:'tableDetails',tableHint:'tableToggleHint',table:'dataTable',heatmap:'heatmap',tooltip:'heatTooltip',onPick:pickInitial,lines:[{title:'waterSliceTitle',container:'waterSlice'},{title:'ambientSliceTitle',container:'ambientSlice'}]});
  const minimumData=new EEVDataView({details:'minimumDataDetails',tableDetails:'minimumTableDetails',tableHint:'minimumTableToggleHint',table:'minimumDataTable',heatmap:'minimumHeatmap',tooltip:'minimumHeatTooltip',onPick:pickMinimumTable,lines:[{title:'minimumWaterSliceTitle',container:'minimumWaterSlice'},{title:'frequencySliceTitle',container:'frequencySlice'}]});
  function metricPoint(a,t){const value=M.combined(state.params,a,t,state.frequency,state.grid.linked?state.delta:null);return $('tableMetric').value==='raw'?value.initial:$('tableMetric').value==='minimum'?value.minimum:value.value;}
  function updateDataViews(){const g=state.grid;if(!g){initialData.setData(null);}else{const metric=$('tableMetric').value,values=metric==='raw'?g.rawValues:metric==='minimum'?g.minimumValues:g.values,flat=values.flat().filter(Number.isFinite),xs=M.sampledAxis(g.from,g.to,[],80,[...g.water,25,45,70]),ys=M.sampledAxis(-30,45,g.linked&&metric!=='raw'?M.AMBIENT_BREAKS:[],75,[state.params.p357,state.params.p358]),lines=[];if(state.current){lines.push({container:'waterSlice',title:`环温 ${ambientText(state.ambient)} · 进水截线`,xs,ys:xs.map(t=>metricPoint(state.ambient,t)),currentX:state.water,currentY:metricPoint(state.ambient,state.water),xMin:M.BOUNDS.waterMin,xMax:M.BOUNDS.waterMax,label:'进水',unit:'°C'},{container:'ambientSlice',title:`进水 ${fmt(state.water)}°C · 环温截线`,xs:M.stepPositions(ys,g.linked&&metric!=='raw'?M.AMBIENT_BREAKS:[]),ys:ys.map(a=>metricPoint(a,state.water)),currentX:state.ambient,currentY:metricPoint(state.ambient,state.water),xMin:-30,xMax:45,label:'环温TA',unit:'°C'});}
      const usesInitial=metric!=='minimum',usesMinimum=g.linked&&metric!=='raw';
      const yKnots=[...new Set([...(usesInitial?[state.params.p358,state.params.p357]:[]),...(usesMinimum?M.AMBIENT_BREAKS:[])])].sort((a,b)=>a-b);
      const limits=usesMinimum?{minimum:g.minimumValues,raw:usesInitial?g.rawValues:null,floor:state.params.p343}:null;
      initialData.setData({xKnots:usesInitial?[25,45,70]:[],yKnots,limits,key:state.geometryKey+'|'+metric,xValues:g.water,yValues:g.ambient,yLabels:g.ambient.map(a=>a+'°C'),values,min:Math.min(...flat),max:Math.max(...flat),xLabel:'进水温度',xUnit:'°C',yLabel:'环温TA',xTicks:axisTicks(M.BOUNDS.waterMin,M.BOUNDS.waterMax,10),yTicks:[-30,-15,0,15,30,45],palette:'initial',current:state.current?{x:state.water,y:state.ambient}:null,lines});$('tablePointNote').textContent=g.linked?`已按出水＝进水${signed(state.delta)}°C、频率${state.frequency}Hz联动；当前显示${$('tableMetric').selectedOptions[0].textContent}，“—”表示联动出水超出 0～80°C。`:'温差留空，橙框定位到最接近当前工况的整数温度所在行列。';}
    const metric=$('minimumMetric').value,comparison=metric==='comparison';
    $('minimumHeatmap').parentElement.classList.toggle('full-grid',!comparison);
    $('exportMinimumCsv').disabled=comparison?!state.minGrid:!state.layers;
    if(!comparison){renderBandData(Number(metric));return;}
    $('minimumGridAmbient').textContent='环温 TA '+ambientText(state.ambient);
    $('minimumTableNote').textContent='当前环温下的四档对比。点击单元格可选择出水温度和频率档。';
    const mg=state.minGrid;if(!mg){minimumData.setData(null);return;}const r=mg.range,xs=M.sampledAxis(r.outletMin,r.outletMax,[],120),fs=M.sampledAxis(0,r.frequencyMax,M.FREQUENCY_BREAKS,24),lines=[];if(state.minCurrent)lines.push({container:'minimumWaterSlice',title:`频率 ${state.frequency}Hz · 出水截线`,xs,ys:xs.map(t=>M.minimum(state.params,mg.ambient,t,state.frequency).value),currentX:state.outlet,currentY:state.minCurrent.value,xMin:r.outletMin,xMax:r.outletMax,label:'出水',unit:'°C',color:'#8260aa'},{container:'frequencySlice',title:`出水 ${fmt(state.outlet)}°C · 频率截线`,xs:M.stepPositions(fs,M.FREQUENCY_BREAKS),ys:fs.map(f=>M.minimum(state.params,mg.ambient,state.outlet,f).value),currentX:state.frequency,currentY:state.minCurrent.value,xMin:0,xMax:r.frequencyMax,label:'运行频率',unit:'Hz',color:'#8260aa'});
    minimumData.setData({yKnots:M.FREQUENCY_BREAKS,limits:{minimum:mg.values,floor:state.params.p343},key:state.minimumGeometryKey,xValues:mg.water,yValues:mg.frequencies,yLabels:mg.labels,values:mg.values,min:mg.min,max:mg.max,xLabel:'出水温度',xUnit:'°C',yLabel:'运行频率',xTicks:axisTicks(r.outletMin,r.outletMax,10),yTicks:[],categorical:true,palette:'minimum',current:state.minCurrent?{x:state.outlet,y:state.frequency,row:state.minCurrent.band}:null,lines});
  }
  function renderBandData(band){
    const grid=state.layers;
    if(!grid){minimumData.setData(null);return;}
    const {range,ambient,water}=grid,b=grid.bands[band],color=bandColors[band],lines=[];
    const at=(a,t)=>M.minimum(state.params,a,t,b.frequency).value;
    const hasPoint=state.ambientValid&&M.validWater(state.outlet);
    $('minimumGridAmbient').textContent=(ambient.length*water.length).toLocaleString('en-US')+' 点';
    $('minimumTableNote').textContent=bandLabels[band]+'，每格为该频率档的最小开度。点击定位环温和出水，运行频率保持不变。';
    if(hasPoint){
      const xs=M.sampledAxis(range.outletMin,range.outletMax,[],180,b.clamps.map(s=>s.x));
      const ys=M.sampledAxis(-30,45,M.AMBIENT_BREAKS,75),currentY=at(state.ambient,state.outlet);
      lines.push({container:'minimumWaterSlice',title:`环温 ${ambientText(state.ambient)} · 出水截线`,xs,ys:xs.map(x=>at(state.ambient,x)),currentX:state.outlet,currentY,xMin:range.outletMin,xMax:range.outletMax,label:'出水',unit:'°C',color},
                 {container:'frequencySlice',title:`出水 ${fmt(state.outlet)}°C · 环温截线`,xs:M.stepPositions(ys,M.AMBIENT_BREAKS),ys:ys.map(y=>at(y,state.outlet)),currentX:state.ambient,currentY,xMin:-30,xMax:45,label:'环温 TA',unit:'°C',color});
    }
    minimumData.setData({yKnots:M.AMBIENT_BREAKS,limits:{minimum:b.values,floor:state.params.p343},key:state.layerKey+'|band='+band,xValues:water,yValues:ambient,yLabels:ambient.map(a=>a+'°C'),
      values:b.values,min:b.min,max:b.max,xLabel:'出水温度',xUnit:'°C',yLabel:'环温 TA',
      xTicks:axisTicks(range.outletMin,range.outletMax,10),
      yTicks:[-30,-15,0,15,30,45],palette:'minimum',current:hasPoint?{x:state.outlet,y:state.ambient}:null,lines});
  }
  function download(url,name){const link=document.createElement('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();}
  function downloadText(text,name){const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));download(url,name);setTimeout(()=>URL.revokeObjectURL(url),1000);}
  $('exportCsv').addEventListener('click',()=>{if(state.grid)downloadText(M.csv(state.grid,$('tableMetric').value),`初始开度_${state.grid.linked?'温差'+fmt(state.delta)+'_'+fmt(state.frequency)+'Hz':'独立查询'}_${$('tableMetric').value}.csv`);});
  $('exportMinimumCsv').addEventListener('click',()=>{
    const metric=$('minimumMetric').value;
    if(metric!=='comparison'&&state.layers){
      const index=Number(metric),name=['60及以上','45至不足60','30至不足45','低于30'][index];
      downloadText(M.minimumSurfaceCsv(state.layers,index),'最小开度_'+name+'Hz_环温与出水.csv');return;
    }
    if(state.minGrid)downloadText(M.minimumCsv(state.minGrid),`最小开度_TA${state.minGrid.ambient}℃_出水与频率分段.csv`);});
  $('exportPng').addEventListener('click',()=>{if(state.grid)download(initialChart.exportPng('初始开度 · '+VERSION,[$('pointCaption').textContent,$('linkStatus').textContent,M.INITIAL_KEYS.map(k=>k.toUpperCase()+'='+state.params[k]).join(' '),state.grid.linked?M.MINIMUM_KEYS.map(k=>k.toUpperCase()+'='+state.params[k]).join(' '):'']), '初始开度曲面.png');});
  $('exportMinimumPng').addEventListener('click',()=>{
    if(!state.layers)return;
    const label=soloBand===null?'四档对比':bandLabels[soloBand];
    const notes=['环温 TA × 出水 Tw_outlet · '+label,'实际工况  '+$('minimumCaption').textContent];
    if(state.ambientValid&&M.validWater(state.outlet))notes.push(state.layers.bands.map(b=>bandLabels[b.band]+'  '+M.minimum(state.params,state.ambient,state.outlet,b.frequency).value+' 步').join('     '));
    notes.push(M.MINIMUM_KEYS.map(k=>k.toUpperCase()+'='+state.params[k]).join(' '));
    download(minimumChart.exportPng('最小开度 · '+VERSION,notes),'最小开度曲面_环温与出水_'+label.replaceAll('<','＜')+'.png');
  });
  keys.forEach(k=>$(k).addEventListener('input',custom));$('profileName').addEventListener('input',()=>{$('profileSelect').value='custom';preview();renderHistory();});$('parameterForm').addEventListener('submit',e=>{e.preventDefault();void save();});
  $('profileSelect').addEventListener('change',()=>{const value=$('profileSelect').value;if(value.startsWith('config:')){const p=state.profiles.find(r=>r.id===value.slice(7));if(p)fill(p,value,'已应用文件配置，无需保存。');}else if(value.startsWith('history:'))loadHistory(value.slice(8));else{$('profileName').value='自定义参数';$('parameterEditor').open=true;preview('修改参数后图表自动更新，点击保存可保存参数。');renderHistory();}});
  $('historyList').addEventListener('click',e=>{const remove=e.target.closest('[data-history-delete]');if(remove){void removeHistory(remove.dataset.historyDelete);return;}const load=e.target.closest('[data-history-load]');if(load)loadHistory(load.dataset.historyLoad);});
  $('resetParams').addEventListener('click',()=>{const match=state.profiles.find(p=>keys.every(k=>p.params[k]===M.DEFAULTS[k]));fill({name:'默认参数',params:{...M.DEFAULTS}},match?'config:'+match.id:'custom','已应用全部默认参数。');});
  ['ambient','water','delta','frequency','outlet'].forEach(id=>$(id).addEventListener('input',refresh));
  ['showKnots','showSlices','showMinimumOverlay','minimumShowKnots','minimumShowSlices'].forEach(id=>$(id).addEventListener('change',drawCharts));
  document.querySelectorAll('[data-chart][data-view]').forEach(button=>button.addEventListener('click',()=>(button.dataset.chart==='initial'?initialChart:minimumChart).setView(button.dataset.view)));
  $('resetView').addEventListener('click',()=>initialChart.setView('perspective'));$('resetMinimumView').addEventListener('click',()=>minimumChart.setView('perspective'));
  $('tableMetric').addEventListener('change',updateDataViews);$('scrollToCell').addEventListener('click',()=>initialData.scrollToPoint());
  $('scrollToMinimumCell').addEventListener('click',()=>minimumData.scrollToPoint());
  initSidebar();initBandControls();$('modeBadge').textContent=$('coolingVersion').textContent=VERSION;viewButtons('initial','perspective');viewButtons('minimum','perspective');void initialize();
})();
