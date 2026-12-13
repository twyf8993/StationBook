'use strict';
const Engine = (() => {
  const prompt = 'Reply with only OK.';
  const messages = [{role:'user',content:prompt}];
  const parts = (arr, type) => Array.isArray(arr) && arr.find(part => part?.type === type && part.text?.trim())?.text;
  const apis = {
    chat: {
      label:'OpenAI', version:'v1', path:()=>'chat/completions', auth:'bearer',
      body:(model,settings)=>({model,messages,[settings?.chatLimit==='max_completion_tokens'?'max_completion_tokens':'max_tokens']:64,stream:false}),
      text:r=>{
        const content=r.choices?.[0]?.message?.content;
        return Array.isArray(content)?parts(content,'text'):content;
      }
    },
    responses: {
      label:'Responses', version:'v1', path:()=>'responses', auth:'bearer',
      body:model=>({model,input:prompt,max_output_tokens:64,stream:false}),
      text:r=>r.output_text || r.output?.map(item=>parts(item.content,'output_text')).find(Boolean)
    },
    anthropic: {
      label:'Anthropic', version:'v1', path:()=>'messages', auth:'anthropic',
      body:model=>({model,messages,max_tokens:64,stream:false}),
      text:r=>parts(r.content,'text')
    },
    gemini: {
      label:'Gemini', version:'v1beta', auth:'gemini',
      path:model=>'models/'+encodeURIComponent(model.replace(/^models\//,''))+':generateContent',
      body:()=>({contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{maxOutputTokens:64}}),
      text:r=>r.candidates?.[0]?.content?.parts?.find(p=>!p.thought && p.text)?.text
    }
  };
  const protocols = Object.keys(apis);
  function cleanBase(raw) {
    const url = new URL(raw.trim());
    const local = ['127.0.0.1','localhost','[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.search || url.hash || url.username || url.password || /[?#\\]/.test(raw)) throw Error('请填写 HTTPS 根地址或本机 HTTP 地址，去掉参数和账号');
    return url.href.replace(/\/+$/,'').replace(/\/(chat\/completions|responses|messages|models)$/,'');
  }
  function endpoint(s,p) {
    const base = cleanBase(s.base);
    const custom = s.paths?.[p];
    if (custom) {
      if (!/^\/[a-zA-Z0-9_./-]*$/.test(custom) || custom.includes('..')) throw Error('协议路径需以 / 开头，如 /api/v1');
      return new URL(base).origin + custom.replace(/\/+$/,'');
    }
    const match = base.match(/\/(v\d+(?:beta\d*|alpha\d*)?)$/);
    if (match && (match[1] === apis[p].version || (s.api === p && p === 'gemini' && match[1] === 'v1'))) return base;
    return base.replace(/\/v\d+(?:beta\d*|alpha\d*)?$/,'')+'/'+apis[p].version;
  }
  function request(s,p,model,token='') {
    const a=apis[p];
    const list = model === undefined;
    const suffix = list ? 'models'+(token?'?pageToken='+encodeURIComponent(token):'') : a.path(model);
    const settings=!list && p==='chat'?s.models?.find(m=>m.id===model):null;
    return {url:endpoint(s,p)+'/'+suffix,auth:a.auth,key:s.keys[s.active]||'',body:list?'':JSON.stringify(a.body(model,settings)),seconds:s.timeout};
  }
  const reasons = {400:'请求参数或模型不兼容',401:'密钥无效或已过期',402:'余额不足',403:'无访问权限',404:'模型或接口不存在',408:'请求超时',422:'参数不兼容',429:'限流或配额不足',500:'站点内部错误',502:'网关错误',503:'渠道不可用',504:'网关超时'};
  function parse(res) {
    if (!res.code) throw Error(res.body || '网络错误');
    if (res.code<200 || res.code>=300) throw Error(`${res.code} ${reasons[res.code] || (res.code<400?'地址重定向':'请求失败')}`);
    let data;
    try { data=JSON.parse(res.body); } catch { throw Error('返回非 JSON 内容'); }
    if (!data || data.error || data.status==='failed' || data.type==='error') throw Error('接口返回错误');
    return data;
  }
  async function check(s,p,model,send) {
    const start=Date.now();
    let code=0,reason='';
    try {
      const res=await send(request(s,p,model));
      code=res.code;
      const data=parse(res);
      const text=apis[p].text(data);
      if(typeof text!=='string'||!text.trim()) reason='未返回文字';
    } catch(e) { reason=e.message; }
    return {ok:!reason,reason,code,ms:Date.now()-start,at:Date.now()};
  }
  async function discover(s,send) {
    let token='',ids=new Set();
    for(let page=0;page<20;page++) {
      const data=parse(await send(request(s,s.api,undefined,token)));
      const list=data.data||data.models||data;
      if(!Array.isArray(list)) throw Error('未识别模型列表，请手动添加');
      for(const item of list) {
        let name=typeof item==='string'?item:item?.id||item?.name;
        if(typeof name!=='string') continue;
        name=name.trim();
        if(s.api==='gemini') name=name.replace(/^models\//,'');
        if(name && name.length<=256) ids.add(name);
      }
      if(!data.nextPageToken || s.api!=='gemini') break;
      token=data.nextPageToken;
      if(page===19) throw Error('列表超过 20 页，请手动添加需要的模型');
    }
    if(!ids.size) throw Error('未发现模型，可手动添加 ID');
    return [...ids];
  }
  function model(id) {return {id,alias:'',selected:true,api:'',chatLimit:'max_tokens',checks:{}};}
  function best(m) {
    return protocols.filter(p=>m.checks[p]?.ok).sort((a,b)=>m.checks[a].ms-m.checks[b].ms)[0];
  }
  function status(m) {return best(m)?'ok':Object.keys(m.checks).length?'bad':'unknown';}
  function project(s) {
    const {name,id,base,api,paths,timeout,enabled,group}=s;
    const models=s.models.filter(m=>m.selected).map(m=>{
      const protocol=m.api||api;
      return {id:m.id,alias:m.alias||m.id,api:protocol,inherit:!m.api,chatLimit:m.chatLimit,baseURL:endpoint(s,protocol),verifiedAt:m.checks[protocol]?.ok?m.checks[protocol].at:null};
    });
    return {id,name,group,base,api,paths,timeout,enabled,models};
  }
  function restore(x) {
    if(!/^[a-zA-Z0-9_-]{1,64}$/.test(x.id) || typeof x.id!=='string' || typeof x.name!=='string' || !x.name.trim() || !protocols.includes(x.api)) throw Error('无效的站点字段');
    const s={id:x.id,name:x.name.trim(),group:String(x.group||''),base:cleanBase(x.base),api:x.api,paths:{},timeout:Math.min(120,Math.max(5,parseInt(x.timeout)||30)),enabled:x.enabled!==false,models:[],keys:[],active:0};
    for(const p of protocols) {
      s.paths[p]=String(x.paths?.[p]||'');
      endpoint(s,p);
    }
    const seen=new Set();
    for(const m of x.models) {
      if(typeof m.id!=='string' || !m.id.trim() || m.id.length>256 || seen.has(m.id)) throw Error('模型 ID 重复或无效');
      seen.add(m.id);
      s.models.push({...model(m.id),alias:m.alias===m.id?'':String(m.alias||''),api:!m.inherit&&protocols.includes(m.api)?m.api:'',chatLimit:m.chatLimit==='max_completion_tokens'?m.chatLimit:'max_tokens'});
    }
    return s;
  }
  return {apis,protocols,cleanBase,endpoint,request,check,discover,model,best,status,project,restore};
})();
if(typeof module!=='undefined') module.exports=Engine;
