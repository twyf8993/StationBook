const {JSDOM}=require('jsdom');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const E=require('../assets/engine.js');
const {test}=require('node:test');
const file=name=>fs.readFileSync(`${__dirname}/../assets/${name}`,'utf8');
function launch(){
  const dom=new JSDOM(file('index.html'),{runScripts:'outside-only',url:'https://stationbook.invalid/'});
  const w=dom.window;
  w.scrollTo=()=>{};
  let text='',clipboard='';
  const requests=[];
  w.Station={read:()=>text,write:x=>{text=x;return true;},copy:x=>clipboard=x,cancel:()=>{},
    request:(id,url,auth,key,body)=>{
      requests.push({url,auth,key,body});
      const data=!body?{data:[{id:'atlas'},{id:'atlas'},{id:'orion'}]}:
        url.endsWith('/chat/completions')?{choices:[{message:{content:'OK'}}]}:
        url.endsWith('/responses')?{output:[{content:[{type:'output_text',text:'OK'}]}]}:
        url.endsWith('/messages')?{content:[{type:'text',text:'OK'}]}:
        {candidates:[{content:{parts:[{text:'OK'}]}}]};
      setImmediate(()=>w.receive(id,200,JSON.stringify(data)));
    }};
  w.eval(file('engine.js')+'\n'+file('app.js'));
  const $=sel=>w.document.querySelector(sel);
  function click(action,i,area=''){
    const el=$(`${area} [data-a="${action}"]${i===undefined?'':`[data-i="${i}"]`}`);
    assert.ok(el,`Missing ${action}, ${$('#toast').textContent}`);el.click();
  }
  const field=(sel,v)=>$(sel).value=v;
  return {w,$,click,field,requests,db:()=>JSON.parse(text),copy:()=>clipboard,close:()=>w.close()};
}
async function idle(ui){
  for(let i=0;i<50&&!ui.$('#running').hidden;i++)await new Promise(setImmediate);
  assert.equal(ui.$('#running').hidden,true);
}
function setup(ui){
  ui.click('new');ui.field('#name','测试站');ui.field('#base','https://example.org/api/v1');ui.field('.apiKey','sample-key-A');
  ui.click('addKey');ui.field('#keys .row:last-child .apiKey','sample-key-B');ui.click('save');
}
test('station, discovery, alias, four protocols, export and key switch',async t=>{
  const ui=launch();t.after(ui.close);setup(ui);
  const {click,db,requests,field,$}=ui;
  click('fetch');await idle(ui);
  assert.equal(db().sites[0].models.length,2);
  assert.equal(db().sites[0].models[0].selected,false);
  click('select',1);click('model',0);field('#alias','统一别名');field('#chatLimit','max_completion_tokens');click('saveModel');
  click('testAll');click('run');await idle(ui);
  assert.equal(db().logs.length,8);assert.ok(db().logs.every(x=>x.ok));
  assert.equal(requests[0].url,'https://example.org/api/v1/models');
  assert.equal(JSON.parse(requests[1].body).max_completion_tokens,64);
  assert.equal(JSON.parse(requests[5].body).max_tokens,64);
  assert.deepEqual(requests.slice(1,5).map(x=>x.auth),['bearer','bearer','anthropic','gemini']);
  assert.ok(requests.every(x=>x.key==='sample-key-A'));
  assert.equal(requests[4].url,'https://example.org/api/v1beta/models/atlas:generateContent');
  click('cell','0-responses');click('use');click('section',2);click('exportOne');
  assert.ok(!ui.copy().includes('sample-key'));
  const exported=JSON.parse(ui.copy()).stations[0];
  assert.equal(E.restore(exported).models[1].api,'');
  assert.equal(E.restore(exported).models[0].chatLimit,'max_completion_tokens');
  assert.equal(exported.models[0].api,'responses');assert.equal(exported.models[0].alias,'统一别名');
  click('edit');$('#keys .row:last-child input[type=radio]').click();click('save');
  assert.deepEqual(db().sites[0].models[0].checks,{});
  click('testDefault');click('run');await idle(ui);
  assert.equal(requests.at(-1).key,'sample-key-B');
  click('back');click('page',1);click('profile','0-0');click('copyData');
  assert.equal(JSON.parse(ui.copy()).model,'atlas');
  assert.ok(!ui.copy().includes('sample-key'));
});
test('cancel, escaped labels, deduplicated import and disabled stations',async t=>{
  const ui=launch();t.after(ui.close);setup(ui);
  const {click,db,requests,field,$}=ui;
  click('addModel');field('#modelIds','<a onclick="x">\nA\nB');click('merge');
  assert.equal($('main a'),null);
  click('testAll');click('run');click('stop');await idle(ui);
  assert.equal(requests.length,3);assert.equal(db().logs.length,0);
  click('back');click('toggle',0);click('transfer');click('export');
  const dto=JSON.parse(ui.copy());dto.stations.push({...dto.stations[0],id:'second'});
  field('#importText',JSON.stringify(dto));click('import');
  assert.equal(db().sites.length,2);assert.deepEqual(db().sites[1].keys,[]);
  click('batch');click('allSites',1);await idle(ui);assert.equal(requests.length,3);
});
test('200 with empty output, error envelope or HTML is not a success',async()=>{
  const s={base:'https://example.org',keys:[],api:'chat'};
  for(const p of E.protocols)for(const body of ['{}','<html></html>','{"error":"failure"}']){
    const result=await E.check(s,p,'atlas',async()=>({code:200,body}));
    assert.equal(result.ok,false);
  }
  const limited=await E.check(s,'chat','atlas',async()=>({code:429,body:'private'}));
  assert.match(limited.reason,/429/);assert.doesNotMatch(limited.reason,/private/);
  assert.throws(()=>E.cleanBase('https://a.com/v1?key=123'));
  assert.throws(()=>E.cleanBase('http://example.org/'));
});
test('Gemini pages and nonstandard path',async()=>{
  const s={base:'https://example.org/v1',keys:[],api:'gemini',paths:{gemini:'/proxy/v1beta'}};
  const items=await E.discover(s,async req=>({code:200,body:JSON.stringify(req.url.endsWith('pageToken=t%2F2')?{models:[{name:'models/second'}]}:{models:[{name:'models/first'}],nextPageToken:'t/2'})}));
  assert.deepEqual(items,['first','second']);
  assert.equal(E.request(s,'gemini','first').url,'https://example.org/proxy/v1beta/models/first:generateContent');
});
