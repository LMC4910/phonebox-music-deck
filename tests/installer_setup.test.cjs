const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/../installer/setup.js','utf8');
const connected={os:'Windows',cpu:'x64',chrome:true,apps:['Default'],profiles:['Default'],version:'1.1.0',port:8765};
async function fixture(reply){
  const nodes={},calls=[];
  const el=id=>nodes[id]??={classList:{toggle(){}},querySelector(){return {focus(){}}}};
  const document={getElementById:el,querySelectorAll(){return []}};
  const fetch=async(url,options)=>{
    assert.equal(url,'/setup');assert.equal(options.headers['X-Music-Deck'],'fixture');
    const body=JSON.parse(options.body);calls.push(body);
    const result=await reply(body);
    return {ok:true,json:async()=>result};
  };
  const ctx=vm.createContext({document,location:{hash:'#fixture'},fetch});
  await vm.runInContext(source,ctx);
  const call=(action,port)=>vm.runInContext(`perform(${JSON.stringify(action)},${JSON.stringify(port)})`,ctx);
  return {el,call,calls};
}
test('a failed refresh or invalid response invalidates the previously successful installation check',async()=>{
  let result=connected;
  const f=await fixture(async()=>{if(result instanceof Error)throw result;return result;});
  assert.equal(f.el('install').disabled,false);
  result=new Error('connection lost');await f.call('inspect',8765);
  assert.equal(f.el('install').disabled,true);assert.match(f.el('status').textContent,/Run Install again/);
  let count=f.calls.length;await f.call('install',8765);assert.equal(f.calls.length,count);
  result={error:'Agent is busy'};await f.call('inspect',8765);assert.equal(f.el('install').disabled,true);
  result={port:8765};await f.call('inspect',8765);assert.equal(f.el('install').disabled,true);
  result=connected;await f.call('inspect',8765);assert.equal(f.el('install').disabled,false);
  count=f.calls.length;await f.call('inspect',0);assert.equal(f.calls.length,count);assert.equal(f.el('install').disabled,true);
});
test('installation failure requires a fresh compatibility check and verification instructions say Save changes',async()=>{
  let installation={error:'Agent changed during setup'};
  const f=await fixture(async({action})=>action==='install'?installation:connected);
  await f.call('install',8765);assert.equal(f.el('install').disabled,true);assert.match(f.el('status').textContent,/Check again before retrying/);
  const count=f.calls.length;await f.call('install',8765);assert.equal(f.calls.length,count);
  await f.call('inspect',8765);assert.equal(f.el('install').disabled,false);
  installation={folder:'/example/extension',port:8765};await f.call('install',8765);
  assert.equal(f.el('chromeStep').hidden,false);assert.equal(f.el('install').disabled,true);
  assert.match(f.el('verifyHelp').textContent,/8765 and select Save changes/);
});
