'use strict';
const $=selector=>document.querySelector(selector);
const {apis,protocols}=Engine;
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const icons={
  stations:'M3 6l9-4 9 4-9 4z M3 12l9 4 9-4M3 18l9 4 9-4',
  models:'M12 2l9 5v10l-9 5-9-5V7z M3 7l9 5 9-5M12 12v10',
  history:'M3 12a9 9 0 1 0 2-6L3 9m0-6v6h6m3-2v5l3 2',
  plus:'M5 12h14M12 5v14',back:'M15 5l-7 7 7 7',close:'M6 6l12 12M18 6L6 18',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  more:'M5 11v2M12 11v2M19 11v2', test:'M2 12h5l3-8 4 16 3-8h5',
  edit:'M15 4l5 5M3 21l5-1L21 7l-4-4L4 16z',copy:'M8 8h13v13H8zM16 5V3H3v13h2',
  data:'M4 7h15l-4-4M20 17H5l4 4',next:'M9 5l7 7-7 7'
};
const icon=id=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[id]}"/></svg>`;
const btn=(action,text,cls='',i='')=>`<button type="button" data-a="${action}" data-i="${esc(i)}" class="${cls}">${text}</button>`;
const square=(a,id,label,i='')=>`<button class="square" data-a="${a}" data-i="${i}" aria-label="${label}">${icon(id)}</button>`;
const pill=(label,state='')=>`<span class="pill ${state}">${esc(label)}</span>`;
const labels={ok:'可用',bad:'异常',unknown:'未测',off:'停用'};
const tabs=(a,items,current)=>`<div class="tabs">${items.map((label,i)=>btn(a,label,i===current?'active':'',i)).join('')}</div>`;
const time=at=>at?new Date(at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'未检测';
const ms=n=>n<1000?n+'ms':(n/1000).toFixed(1)+'s';
const picked=s=>s.models.filter(m=>m.selected);
const switcher=(i,s)=>`<button class="switch ${s.enabled?'on':''}" data-a="toggle" data-i="${i}" role="switch" aria-checked="${s.enabled}" aria-label="启用站点"></button>`;
const empty=(title,body,actions='',img='stations')=>`<div class="panel empty"><div class="logo">${icon(img)}</div><h2>${title}</h2><p>${body}</p>${actions}</div>`;
const find=(q,...fields)=>fields.some(v=>String(v).toLowerCase().includes(q.trim().toLowerCase()));
let db, page=0, current=-1, section=0, query='', filter=0, group='', limit=60, timer, job, seq=0;
const station=()=>db.sites[current];
const waiting=new Map();
const main=$('main');
const notice=text=>{
  clearTimeout(timer);
  $('#toast').textContent=text;
  $('#toast').hidden=false;
  timer=setTimeout(()=>$('#toast').hidden=true,3000);
};
function persist(){
  if(!Station.write(JSON.stringify(db))) {
    notice('保存失败，变更仅在本次打开期间有效');
    return false;
  }
  return true;
}
function sheet(title,body) {
  $('#dialog').innerHTML=`<div class="between sheet-title"><h2>${esc(title)}</h2>${square('close','close','关闭')}</div>${body}`;
  $('#overlay').hidden=false;
  $('#dialog').scrollTop=0;
}
function closeSheet(){ $('#overlay').hidden=true; $('#dialog').replaceChildren(); }
function goBack(){
  if(job){stop();return true;}
  if(!$('#overlay').hidden){closeSheet();return true;}
  if(current>=0){navigate(page);return true;}
  if(page!==0){navigate(0);return true;}
  return false;
}
function navigate(next,index=-1,part=0){
  page=next;current=index;section=part;query='';filter=0;group='';limit=60;
  closeSheet();render();window.scrollTo(0,0);
}
function stateOf(s){
  const models=picked(s);
  if(!s.enabled)return 'off';
  if(models.some(m=>Engine.best(m))) return 'ok';
  return models.some(m=>Engine.status(m)==='bad')?'bad':'unknown';
}
function summary(){
  const enabled=db.sites.filter(s=>s.enabled), models=enabled.flatMap(picked);
  const stats=[[enabled.length,'启用站点'],[models.length,'已选模型'],[models.filter(Engine.best).length,'可用'],[models.filter(m=>Engine.status(m)==='bad').length,'异常']];
  return `<div class="stats">${stats.map(([n,label])=>`<div><b>${n}</b><small>${label}</small></div>`).join('')}</div>`;
}
function search(hint){return `<label class="search">${icon('search')}<input type="search" id="query" value="${esc(query)}" placeholder="${hint}"></label>`;}
function render(){
  if(current>=0){detail();return;}
  const titles=['站簿','模型库','检测记录'];
  main.innerHTML=`<header><div class="row"><div class="logo">${icon(['stations','models','history'][page])}</div><h1>${titles[page]}</h1></div>
  <div class="row">${square('transfer','data','配置导入导出')}${page===0?btn('new',icon('plus')+'添加','primary'):btn('batch',icon('test')+'批量检测','primary')}</div></header>
  ${page===0?summary():''}
  ${db.sites.length?search(page===2?'搜索站点、模型、错误或协议':'搜索站点、域名、模型 ID 或别名'):''}
  <div id="filters"></div><div id="list" class="spaced"></div>
  <footer class="nav">${['站点','模型库','记录'].map((t,i)=>btn('page',icon(['stations','models','history'][i])+t,page===i?'active':'',i)).join('')}</footer>`;
  renderList();
}
function renderList(){
  if(current>=0) {renderModels();return;}
  const groups=[...new Set(db.sites.map(s=>s.group).filter(Boolean))];
  $('#filters').innerHTML=db.sites.length?`<div class="strip">${(page===2?['全部','成功','失败']:['全部','可用','异常','未测',...(page===0?['停用']:[])]).map((t,i)=>btn('filter',t,'sm '+(filter===i?'tonal':''),i)).join('')}
    ${page!==2&&groups.length?`<select id="group" aria-label="按分组过滤"><option value="">所有分组</option>${groups.map(g=>`<option ${g===group?'selected':''}>${esc(g)}</option>`).join('')}</select>`:''}</div>`:'';
  const status=['','ok','bad','unknown','off'][filter];
  const out=$('#list');
  if(page===0){
    if(!db.sites.length){out.innerHTML=empty('添加第一个中转站','填入地址和密钥，拉取模型后就能逐个检测协议。站点和密钥加密保存在本机。',btn('new',icon('plus')+'添加中转站','primary')+`<div>${btn('transfer','从配置导入','flat')}</div>`);return;}
    const sites=db.sites.map((s,i)=>({s,i})).filter(({s})=>(!group||group===s.group)&&(!status||stateOf(s)===status)&&(find(query,s.name,s.group,s.id,s.base)||s.models.some(m=>find(query,m.id,m.alias))));
    out.innerHTML=`<div class="between"><h3>中转站 · ${sites.length}</h3>${btn('batch',icon('test')+'批量检测','flat')}</div>`+sites.map(({s,i})=>{
      const models=picked(s), state=stateOf(s), n=models.filter(Engine.best).length;
      const last=models.reduce((t,m)=>Math.max(t,...Object.values(m.checks).map(x=>x.at)),0);
      return `<article class="panel"><div class="row">${btn('open',`<div class="avatar ${state}">${esc(Array.from(s.name)[0])}</div><div class="grow"><h3 class="ell">${esc(s.name)}</h3><small class="ell">${esc(new URL(s.base).host)}</small></div>`,'plain grow',i)}${switcher(i,s)}</div>
      <div class="wrap spaced">${pill(labels[state],state)}${pill(`${n} / ${models.length} 可用`)}${pill(apis[s.api].label)}${s.group?pill(s.group,'mark'):''}</div>
      <div class="divider"></div><div class="between"><small>${time(last)}</small><div class="row">${btn('edit','编辑','sm',i)}${btn('open','管理模型 '+icon('next'),'sm tonal',i)}</div></div></article>`;
    }).join('')+(sites.length?'':empty('没有匹配的站点','试试其他搜索词或筛选条件。'));
  }else if(page===1){
    const catalog=new Map();
    db.sites.forEach((s,i)=>{
      if(!s.enabled || group && s.group!==group) return;
      s.models.forEach((m,j)=>{
        if(!m.selected || status && Engine.status(m)!==status || !find(query,s.name,s.id,s.base,m.id,m.alias)) return;
        const key=m.alias||m.id;
        if(!catalog.has(key)) catalog.set(key,[]);
        catalog.get(key).push({i,j,s,m});
      });
    });
    out.innerHTML=`<p class="hint spaced">${catalog.size} 个模型 · 按别名合并，显示各站最快成功协议</p>`+[...catalog].slice(0,limit).map(([name,items])=>`<article class="panel"><h3>${esc(name)}</h3>${items.map(({s,m,i,j})=>{
      const p=Engine.best(m),state=Engine.status(m);
      return `<div class="row item">${btn('locate',`<div class="grow"><strong>${esc(s.name)}</strong><small class="ell">${esc(m.id)}</small></div>${pill(p?apis[p].label+' '+ms(m.checks[p].ms):labels[state],state)}`,'plain grow',i)}${square('profile','copy','查看接入配置',i+'-'+j)}</div>`;
    }).join('')}</article>`).join('')+more(catalog.size);
    if(!catalog.size)out.innerHTML=empty('没有匹配的模型','启用站点并勾选模型后，可以在这里比较不同站点。',btn('page','查看中转站','tonal',0),'models');
  }else{
    const logs=db.logs.filter(x=>(!filter||x.ok===(filter===1))&&find(query,x.name,x.model,x.reason,apis[x.p].label));
    out.innerHTML=`<p class="hint spaced">最近 ${logs.length} 条 · 本机保留最近 500 次检测</p>`+logs.slice(0,limit).map(x=>`<article class="panel"><div class="between"><strong>${esc(x.model)}</strong>${pill(x.ok?'可用 · '+ms(x.ms):'失败',''+(x.ok?'ok':'bad'))}</div><small>${esc(x.name)} · ${apis[x.p].label} · ${time(x.at)}</small>${x.reason?`<p class="danger">${esc(x.reason)} · ${ms(x.ms)}</p>`:''}</article>`).join('')+more(logs.length);
    if(!logs.length)out.innerHTML=empty('暂无记录','在站点内选择模型并发起检测，结果会保存在这里。','','history');
  }
}
function more(n){return n>limit?btn('more',`继续加载 · 还有 ${n-limit} 项`,'flat full'):'';}
const field=(title,id,value='',hint='',attrs='')=>`<label class="field">${esc(title)}<input autocomplete="off" id="${id}" value="${esc(value)}" placeholder="${esc(hint)}" ${attrs}></label>`;
const choose=(api,auto=false)=>`<label class="field">默认协议<select id="api">${auto?'<option value="">跟随站点</option>':''}${protocols.map(p=>`<option value="${p}" ${api===p?'selected':''}>${apis[p].label}${p==='chat'?' Chat':''}</option>`).join('')}</select></label>`;
const val=id=>$('#'+id).value.trim();
let editing=-1;
function editor(i){
  editing=i;
  const s=db.sites[i]||{keys:[],paths:{},timeout:30};
  sheet(i<0?'添加中转站':'编辑中转站',`
    ${field('站点名称','name',s.name,'如 主力站','maxlength="64"')}
    <div class="row"><div class="grow">${field('站点 ID','sid',s.id,'自动生成',i<0?'maxlength="64"':'readonly')}</div><div class="grow">${field('分组','tag',s.group,'如 公益站','maxlength="40"')}</div></div>
    ${field('Base URL','base',s.base,'https://api.example.com/v1','type="url" autocapitalize="none" spellcheck="false"')}
    ${choose(s.api)}<p class="hint">默认协议用于拉取模型。常规路径会自动补齐，特殊地址可在下方自定义。</p>
    <div class="between spaced"><h3>API 密钥</h3>${btn('addKey','＋ 另一个密钥','flat sm')}</div>
    <div id="keys" class="stack"></div>
    <p class="hint">使用圆点选中的密钥。清空后保存即可移除。地址跨域变更时需重新输入密钥。</p>
    <details><summary>协议路径与超时</summary>
    ${protocols.map(p=>field(apis[p].label,'path-'+p,s.paths[p],`自动 · /${apis[p].version}`)).join('')}
    <p class="hint">路径从域名后开始，填 / 表示根路径。</p>
    ${field('请求超时（秒）','timeout',s.timeout,'30','type="number" min="5" max="120"')}</details>
    <div class="row spaced">${i>=0?btn('remove','移除','flat danger')+btn('clone','复制','flat'):''}<div class="grow"></div>${btn('close','关闭')}${btn('save','保存','primary')}</div>`);
  (s.keys.length?s.keys:['']).forEach((key,index)=>addKey(key,index===(s.active||0)));
}
function addKey(value='',checked=false){
  const box=document.createElement('div');box.className='row';
  box.innerHTML=`<input type="radio" name="active" aria-label="使用此密钥" ${checked?'checked':''}><input type="password" autocomplete="new-password" spellcheck="false" class="apiKey grow" placeholder="sk-… 或留空">${btn('clearKey','清空','sm')}`;
  box.querySelector('.apiKey').value=value;
  $('#keys').append(box);
}
function saveSite(){
  const prev=db.sites[editing];
  const name=val('name'),id=val('sid')||'site-'+Date.now().toString(36);
  if(!name)throw Error('请输入站点名称');
  if(!/^[\w-]{1,64}$/.test(id)||db.sites.some((s,i)=>s.id===id&&i!==editing))throw Error('站点 ID 需唯一，可用英文、数字、下划线和短横线');
  const base=Engine.cleanBase(val('base')),api=val('api');
  const entries=[...document.querySelectorAll('#keys .row')].map(box=>({checked:box.firstChild.checked,key:box.querySelector('.apiKey').value.trim()})).filter(k=>k.key);
  const keys=entries.map(x=>x.key),active=Math.max(0,entries.findIndex(k=>k.checked));
  if(keys.some(k=>/[^\x21-\x7e]/.test(k)))throw Error('密钥含空格或非 ASCII 字符');
  if(prev&&new URL(prev.base).origin!==new URL(base).origin&&keys.some(k=>prev.keys.includes(k)))throw Error('域名已变化，请清空旧密钥并填写新站密钥');
  const timeout=Number(val('timeout'))||30;
  if(timeout<5||timeout>120||!Number.isInteger(timeout))throw Error('超时需为 5 至 120 秒的整数');
  const paths={};
  for(const p of protocols) paths[p]=val('path-'+p);
  const s={id,name,base,api,group:val('tag'),keys,active,paths,timeout,models:prev?.models||[],enabled:prev?.enabled??true};
  for(const p of protocols)Engine.endpoint(s,p);
  if(prev && (prev.keys[prev.active]!==keys[active] || protocols.some(p=>Engine.endpoint(prev,p)!==Engine.endpoint(s,p)))){
    for(const m of s.models)m.checks={};
  }
  if(prev)db.sites[editing]=s;else db.sites.push(s);
  const ok=persist();
  navigate(0,prev?editing:db.sites.length-1);
  if(ok)notice('已保存在本机');
}
function mergeModels(ids,selected){
  const s=station(),existing=new Map(s.models.map(m=>[m.id,m]));
  let added=0;
  for(const id of ids){
    if(existing.has(id)) {if(selected)existing.get(id).selected=true;continue;}
    const m=Engine.model(id);m.selected=selected;
    s.models.push(m);existing.set(id,m);added++;
  }
  return added;
}
let modelIndex,cellProtocol,copyData;
function modelSheet(j){
  modelIndex=j;
  const s=station(),m=s.models[j];
  sheet('模型设置',`<div class="mono result">${esc(m.id)}</div>${field('统一别名','alias',m.alias,'留空使用上游 ID','maxlength="180"')}${choose(m.api,true)}
    <p class="hint">别名用于跨站归类，发送请求时始终使用上游 ID。</p>
    <label class="field">OpenAI Chat 输出上限参数<select id="chatLimit"><option>max_tokens</option><option ${m.chatLimit==='max_completion_tokens'?'selected':''}>max_completion_tokens</option></select></label>
    <p class="hint">部分推理模型需要 max_completion_tokens。修改后请先保存再检测。</p>
    ${protocols.map(p=>{const x=m.checks[p];return btn('cell',`<div class="grow">${apis[p].label} <small>${time(x?.at)}</small></div>${pill(x?(x.ok?ms(x.ms):x.reason):'未测',x?(x.ok?'ok':'bad'):'')}`,'plain full item',j+'-'+p);}).join('')}
    <div class="row spaced">${btn('deleteModel','移除','flat danger')}${btn('one','四协议检测','tonal grow',j)}${btn('saveModel','保存','primary')}</div>`);
}
function showCell(j,p){
  modelIndex=j;cellProtocol=p;
  const m=station().models[j],x=m.checks[p];
  sheet(apis[p].label+' 检测',`<strong>${esc(m.id)}</strong><div class="result mono">${esc(Engine.request(station(),p,m.id).url)}</div>${x?`${pill(x.ok?'收到文字回复':x.reason,x.ok?'ok':'bad')}<p class="hint">${time(x.at)} · ${ms(x.ms)} · HTTP ${x.code||'无响应'}</p>`:'尚未检测'}
    <div class="row spaced">${x?.ok?btn('use','设为此模型默认','tonal'):''}${btn('retest',x?'重新检测':'检测此协议','primary grow')}</div>`);
}
function profile(i,j){
  const s=db.sites[i],m=s.models[j],p=m.api||s.api;
  const config={version:1,stationId:s.id,model:m.id,alias:m.alias||m.id,protocol:p,baseURL:Engine.endpoint(s,p),endpoint:Engine.request(s,p,m.id).url,timeoutSeconds:s.timeout};
  if(p==='chat')config.outputLimitField=m.chatLimit;
  copyData=JSON.stringify(config,null,2);
  sheet('模型接入',`${pill(s.name,'mark')} ${pill(m.checks[p]?.ok?'当前协议已测可用':'当前协议未验证成功')}<div class="result mono">${esc(copyData)}</div><p class="hint">客户端填写 baseURL、上游 model 和该站密钥。配置中不包含密钥。</p><div class="row spaced">${btn('copyModel','复制模型 ID','grow')}${btn('copyData','复制 JSON','primary grow')}</div>`);
}
function transfer(){
  sheet('配置迁移',`<p class="hint">导出站点和已勾选的模型、别名、默认协议与地址。密钥和历史记录保留在本机。导入后需要重新填写密钥。</p>
    <div class="spaced">${btn('export',icon('copy')+'复制全部站点 JSON','tonal full')}</div>
    <label class="field">导入站簿 v1 配置<textarea id="importText" placeholder="粘贴站簿导出的 JSON"></textarea></label>
    <p class="hint">同 ID 站点会跳过，已有配置保持原样。</p>${btn('import','导入新站点','primary full spaced')}`);
}
function importData(){
  let data;
  try{data=JSON.parse(val('importText'));}catch{throw Error('无法解析 JSON');}
  if(data?.version!==1||!Array.isArray(data.stations))throw Error('需要站簿 v1 的站点配置');
  const ids=new Set(db.sites.map(s=>s.id)),fresh=[];
  for(const raw of data.stations){
    if(ids.has(raw.id))continue;
    const s=Engine.restore(raw);fresh.push(s);ids.add(s.id);
  }
  db.sites.push(...fresh);navigate(0);
  if(persist())notice(`导入 ${fresh.length} 站，跳过 ${data.stations.length-fresh.length} 站`);
}
function send(req){
  if(job?.stopped)throw Error('已取消');
  return new Promise(resolve=>{
    const id=++seq;
    waiting.set(id,resolve);
    Station.request(id,req.url,req.auth,req.key,req.body,req.seconds);
  });
}
window.receive=(id,code,body)=>{
  waiting.get(id)?.({code,body});waiting.delete(id);
};
function progress(text,total,done){
  $('#running').hidden=false;
  $('#running').innerHTML=`<div class="between"><div class="grow"><strong>${esc(text)}</strong><progress max="${total}" value="${done}"></progress></div>${btn('stop','停止','danger')}</div>`;
}
function stop(){
  if(!job)return;
  job.stopped=true;Station.cancel();
  for(const finish of waiting.values())finish({code:0,body:'已取消'});
  waiting.clear();
}
function startJob(){
  closeSheet();job={stopped:false};main.setAttribute('inert','');
}
function endJob(){
  job=null;main.removeAttribute('inert');$('#running').hidden=true;
}
async function discover(){
  const s=station();
  if(!s.enabled)throw Error('请先启用站点');
  startJob();progress('正在拉取模型…',1,0);
  try {
    const ids=await Engine.discover(s,send);
    if(job.stopped)return;
    const n=mergeModels(ids,false);
    query='';filter=0;limit=60;render();
    if(persist()) notice(`发现 ${ids.length} 个，新增 ${n} 个。请勾选需要的模型`);
  }finally{endJob();}
}
let pending=[];
function plan(sites,all=false,one=null,protocol=''){
  pending=[];
  for(const s of sites){
    if(!s.enabled) continue;
    for(const m of one?[one]:picked(s)){
      for(const p of all?protocols:[protocol||m.api||s.api])pending.push({s,m,p});
    }
  }
  if(!pending.length)throw Error('请先启用站点并选择模型');
  const n=new Set(pending.map(x=>x.s)).size;
  sheet('开始检测',`<div class="result"><strong>${n} 个站点 · ${pending.length} 次请求</strong><p class="hint">${all?'每个模型分别检测四种协议。':protocol?'检测 '+apis[protocol].label+' 协议。':'使用各模型的默认协议。'}每次请求最多生成 64 个 token，可能计入站点用量。最多并发 3 次，可随时停止。</p></div>
  <div class="row spaced">${btn('close','取消','grow')}${btn('run','开始检测','primary grow')}</div>`);
}
async function run(){
  startJob();
  const tasks=pending;pending=[];
  let next=0,done=0,passed=0;
  const show=()=>progress(`检测中 ${done} / ${tasks.length}　通过 ${passed}`,tasks.length,done);
  show();
  async function worker(){
    while(!job.stopped && next<tasks.length){
      const {s,m,p}=tasks[next++];
      const x=await Engine.check(s,p,m.id,send);
      if(job.stopped)break;
      m.checks[p]=x;
      db.logs.unshift({...x,name:s.name,siteId:s.id,model:m.id,p});
      db.logs.length=Math.min(db.logs.length,500);
      if(x.ok)passed++;
      done++;show();
      if(done%10===0)persist();
      if(current>=0 && section===1) renderModels();
    }
  }
  try {
    if(current>=0 && tasks.every(t=>t.m.selected)){section=1;query='';filter=0;render();}
    await Promise.all([worker(),worker(),worker()]);
    if(persist())notice(`${job.stopped?'已停止':'检测完成'} · ${passed} 成功，${done-passed} 失败`);
  }finally{endJob();render();}
}
function copy(text){Station.copy(text);notice('已复制到剪贴板');}
function route(action,raw,el){
  const i=Number(raw),s=station();
  const [j,p]=raw.split('-');
  if(job&&action!=='stop')return;
  switch(action){
    case 'back':return goBack();
    case 'close':return closeSheet();
    case 'new':return editor(-1);
    case 'edit':return editor(i);
    case 'addKey':return addKey();
    case 'clearKey':el.parentElement.querySelector('.apiKey').value='';return;
    case 'save':return saveSite();
    case 'clone':{
      const src=db.sites[editing];
      const clone={...src,id:'site-'+Date.now().toString(36),name:src.name+' 副本',keys:[],active:0,enabled:false,models:src.models.map(m=>({...m,checks:{}}))};
      db.sites.push(clone);persist();navigate(0,db.sites.length-1);editor(current);return;
    }
    case 'remove':return sheet('移除中转站',`<p>移除 ${esc(db.sites[editing].name)}、密钥、模型和本站检测记录？</p><div class="row spaced">${btn('close','取消','grow')}${btn('destroy','确认移除','danger grow')}</div>`);
    case 'destroy':{
      const [removed]=db.sites.splice(editing,1);db.logs=db.logs.filter(x=>x.siteId!==removed.id);persist();navigate(0);return;
    }
    case 'page':return navigate(i);
    case 'open':return navigate(0,i);
    case 'locate':return navigate(1,i,1);
    case 'section':return navigate(page,current,i);
    case 'filter':filter=i;limit=60;return renderList();
    case 'more':limit+=60;return renderList();
    case 'toggle':db.sites[i].enabled=!db.sites[i].enabled;persist();return render();
    case 'transfer':return transfer();
    case 'import':return importData();
    case 'exportOne':case 'export':return copy(JSON.stringify({version:1,stations:(s?[s]:db.sites).map(Engine.project)},null,2));
    case 'copyBase':return copy(Engine.endpoint(s,raw));
    case 'profile':return profile(Number(j),Number(p));
    case 'copyData':return copy(copyData);
    case 'copyModel':return copy(JSON.parse(copyData).model);
    case 'fetch':return discover();
    case 'addModel':return sheet('手动添加模型',`<label class="field">上游模型 ID，每行一个<textarea id="modelIds" placeholder="model-id" autocapitalize="none" spellcheck="false"></textarea></label>${btn('merge','添加并勾选','primary full spaced')}`);
    case 'merge':{
      const ids=val('modelIds').split(/[\n,，]/).map(v=>v.trim()).filter(Boolean);
      if(!ids.length||ids.some(id=>id.length>256))throw Error('请输入有效模型 ID，最长 256 字符');
      mergeModels(ids,true);persist();navigate(page,current);return;
    }
    case 'select':
      s.models.forEach(m=>{if(find(query,m.id,m.alias)&&(!filter||[true,m.selected,Engine.status(m)==='ok',Engine.status(m)==='bad'][filter]))m.selected=!!i;});
      persist();return renderModels();
    case 'model':return modelSheet(i);
    case 'saveModel':{
      const m=s.models[modelIndex];m.alias=val('alias');m.api=val('api');
      if(m.chatLimit!==val('chatLimit')){m.chatLimit=val('chatLimit');delete m.checks.chat;}
      persist();closeSheet();return renderModels();
    }
    case 'deleteModel':return sheet('移除模型',`<p>移除 ${esc(s.models[modelIndex].id)} 的配置？</p>${btn('dropModel','确认移除','danger full spaced')}`);
    case 'dropModel':s.models.splice(modelIndex,1);persist();closeSheet();return renderModels();
    case 'cell':return showCell(Number(j),p);
    case 'use':s.models[modelIndex].api=cellProtocol;persist();closeSheet();return renderModels();
    case 'apply':{
      let n=0;for(const m of picked(s)){const best=Engine.best(m);if(best){m.api=best;n++;}}
      if(persist())notice(`已更新 ${n} 个模型的默认协议`);return renderModels();
    }
    case 'batch':return sheet('批量检测',`<p class="hint">覆盖所有启用站点的已选模型，不受搜索筛选影响。</p><div class="stack spaced">${btn('allSites','检测各模型默认协议','primary')}${btn('allSites','逐个检测四种协议','tonal',1)}</div>`);
    case 'allSites':return plan(db.sites,!!i);
    case 'one':return plan([s],true,s.models[i]);
    case 'testDefault':return plan([s]);
    case 'testAll':return plan([s],true);
    case 'retest':return plan([s],false,s.models[modelIndex],cellProtocol);
    case 'run':return run();
    case 'stop':return stop();
  }
}
document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-a]');
  if(!el)return;
  try {await route(el.dataset.a,el.dataset.i||'',el);}catch(err){notice(err.message);}
});
document.addEventListener('input',e=>{
  if(e.target.id==='query'){query=e.target.value;limit=60;renderList();}
});
document.addEventListener('change',e=>{
  if(e.target.id==='group'){group=e.target.value;limit=60;renderList();}
  if(e.target.dataset.j!==undefined){station().models[e.target.dataset.j].selected=e.target.checked;persist();renderModels();}
});
try {
  const stored=Station.read();
  db=stored?JSON.parse(stored):{version:1,sites:[],logs:[]};
  if(db.version!==1)throw Error('数据版本不兼容');
  render();
}catch{
  main.innerHTML=empty('无法打开本机数据','请在站簿应用中重新打开。原有数据已保留。');
}
function detail(){
  const s=station();
  main.innerHTML=`<header>${square('back','back','返回')}<div class="grow"><h2 class="ell">${esc(s.name)}</h2><small class="ell">${esc(s.id)} · ${esc(new URL(s.base).host)}</small></div>${switcher(current,s)}${square('edit','edit','编辑站点',current)}</header>
  ${tabs('section',['模型管理','协议检测','接入配置'],section)}
  ${section===0?`<div class="row spaced">${btn('fetch','拉取模型','primary grow')}${btn('addModel',icon('plus')+'手动添加','grow')}</div>`:''}
  ${section<2?search('搜索模型 ID 或别名'):''}<div id="list"></div>
  <footer>${section===2?btn('exportOne',icon('copy')+'复制站点配置','primary grow'):btn('testDefault','检测默认协议','grow')+btn('testAll',icon('test')+'四协议检测','primary grow')}</footer>`;
  renderModels();
}
function renderModels(){
  const s=station(),out=$('#list');
  const rows=s.models.map((m,j)=>({m,j})).filter(({m})=>(section===0||m.selected)&&find(query,m.id,m.alias)&&(!filter||[true,m.selected,Engine.status(m)==='ok',Engine.status(m)==='bad'][filter]));
  const shown=rows.slice(0,limit);
  if(section===0){
    out.innerHTML=`<div class="strip">${['全部','已选','可用','异常'].map((t,i)=>btn('filter',t,'sm '+(i===filter?'tonal':''),i)).join('')}</div>
    <div class="between"><small>已选 ${picked(s).length} / ${s.models.length}</small><div>${btn('select','全选匹配','flat sm',1)}${btn('select','取消匹配','flat sm',0)}</div></div>
    ${rows.length?`<div class="panel">${shown.map(({m,j})=>`<div class="item row"><input type="checkbox" data-j="${j}" aria-label="选择 ${esc(m.id)}" ${m.selected?'checked':''}>${btn('model',`<div class="grow"><strong class="${m.selected?'selected':''}">${esc(m.alias||m.id)}</strong><small class="ell">${m.alias?esc(m.id)+' · ':''}${apis[m.api||s.api].label}</small></div>${pill(labels[Engine.status(m)],Engine.status(m))}`,'plain grow',j)}${square('one','test','单模型检测',j)}</div>`).join('')}</div>`:empty('暂无匹配模型','从上方拉取供应商列表，或手动添加模型 ID。','','models')}
    ${more(rows.length)}<p class="hint">点模型名可设置别名和默认协议。批量检测覆盖本站全部已选模型。</p>`;
  }else if(section===1){
    out.innerHTML=`<div class="between"><small>点结果查看详情或重测</small>${btn('apply','采用最快成功协议','flat sm')}</div>
    ${rows.length?`<div class="panel tight"><div class="grid"><small>模型</small>${protocols.map(p=>`<small>${apis[p].label}</small>`).join('')}
      ${shown.map(({m,j})=>btn('model',`<span class="ell">${esc(m.alias||m.id)}</span><small>${apis[m.api||s.api].label}</small>`,'model plain',j)+protocols.map(p=>{
        const x=m.checks[p];
        return btn('cell',x?(x.ok?ms(x.ms):x.code>=300?x.code:'失败'):'—','cell '+(x?x.ok?'ok':'bad':''),j+'-'+p);
      }).join('')).join('')}</div></div>`:empty('暂无已选模型','先勾选要检测的模型。',btn('section','选择模型','tonal',0),'test')}
      ${more(rows.length)}<p class="hint">绿色表示收到文字，红色表示失败。耗时为完整非流式响应时间。每次测试会向站点发送真实请求。</p>`;
  }else{
    out.innerHTML=`<div class="panel spaced"><h3>${esc(s.name)}</h3><p class="hint">站点 ID · ${esc(s.id)}　密钥 · ${s.keys.length?`第 ${s.active+1} 个`:'未设置'}</p><div class="divider"></div>
    ${protocols.map(p=>`<div class="row item"><div class="grow"><strong>${apis[p].label}</strong> ${p===s.api?pill('默认','mark'):''}<div class="mono">${esc(Engine.endpoint(s,p))}</div></div>${square('copyBase','copy','复制地址',p)}</div>`).join('')}
    <p class="hint">以下为已选模型。接入配置包含上游 ID 与协议地址，密钥需在目标客户端单独填写。</p></div>
    <div class="panel"><h3>模型接入 · ${rows.length}</h3>${shown.map(({m,j})=>`<div class="between item"><div>${esc(m.alias||m.id)}<div class="hint">${apis[m.api||s.api].label}</div></div>${btn('profile','配置','tonal sm',current+'-'+j)}</div>`).join('')}${more(rows.length)}</div>`;
  }
}
