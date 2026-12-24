const test=require('node:test'),assert=require('node:assert/strict');
require('../extension/protocol.js');require('../extension/search-wire.js');
const wire=global.MusicSearchWire;
test('numeric catalog query transfer round trips bounded Unicode with no extra commands',()=>{
  for(const query of ['A','Radiohead','नमस्ते','你好 🎵','A'.repeat(96)]){
    const source={},r=wire.session(3839,100,source),frames=wire.frames(query,3839);
    let result;
    for(const token of frames){
      assert.ok(token>0&&token<=500000000000);
      const frame=wire.classify(token);
      result=wire.accept(r,frame,101,source);
    }
    assert.deepEqual(result,{status:'complete',query});
  }
  for(const query of ['', ' ', 'x\nfoo','a\u0000b','A'.repeat(97),'\uD800'])assert.equal(wire.frames(query,7),null);
});
test('transaction fails closed on wrong source, tag, stale, missing, repeated, or reordered data',()=>{
  const source={},frames=wire.frames('Hello',123).map(wire.classify);
  for(const [frame,time,src] of [[frames[1],101,source],[frames[0],30100,source],[frames[0],101,{}],[{...frames[0],tag:2},101,source]])
    assert.equal(wire.accept(wire.session(123,100,source),frame,time,src).status,'cancelled');
  const record=wire.session(123,100,source);
  assert.equal(wire.accept(record,frames[0],101,source).status,'received');
  assert.equal(wire.accept(record,frames[0],101,source).status,'cancelled');
  const partial=wire.session(123,100,source);
  assert.equal(wire.accept(partial,frames.at(-1),101,source).status,'cancelled');
  assert.equal(wire.accept(partial,wire.classify(wire.cancel(123)),101,source).status,'cancelled');
});

const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto').webcrypto;
async function fixture(){
  const states=[],messages=[],local={},session={};let reply,tabId=5,rev=25,action=0,time=1700000000000,tick;
  const chrome={storage:{local:{get:async()=>({enabled:true,port:8765,profile:'Default',...local}),set:async v=>Object.assign(local,v)},
    session:{get:async()=>session,set:async v=>Object.assign(session,v)}},tabs:{query:async()=>[{id:tabId}],sendMessage:async(id,msg)=>{
    if(msg.type==='searchCatalog'){messages.push(msg);rev++;}
    return {schema:2,state:'ready',rev,playback:'playing',observedAt:time,cap:{catalogSearch:true,play:true},
      localActionAt:action,rows:[],catalog:msg.type==='searchCatalog'?[{title:'Result'}]:[]};
  }},runtime:{id:'test',onMessage:{addListener(){}},connectNative(){
    return {onMessage:{addListener:f=>{reply=f;}},onDisconnect:{addListener(){}},disconnect(){},
      postMessage(m){if(m.state)states.push(m.state);reply({ok:true,stream:true});}};
  }}};
  const ctx=vm.createContext({chrome,crypto,TextEncoder,TextDecoder,Date:class extends Date{static now(){return time;}},
    importScripts(){},setTimeout,clearTimeout,setInterval(fn){tick=fn;return 1;},clearInterval(){}});
  for(const file of ['protocol','discovery','artwork','recovery','sleep-timer','search-wire','worker'])
    vm.runInContext(fs.readFileSync(__dirname+'/../extension/'+file+'.js','utf8'),ctx);
  const settle=()=>new Promise(resolve=>setImmediate(resolve));await settle();
  return {states,messages,local,session,send:async token=>{reply({event:'command',token,sent:time});await settle();},
    desktop(){action=++time;rev++;},advance(ms){time+=ms;},tick};
}
test('worker commits exact query once without sending query bytes or raw frame token to panel or local storage',async()=>{
  const f=await fixture(),query='PRIVATE test';
  await f.send(wire.start(25,7));
  const ready=f.states.at(-1).searchTransfer;
  assert.equal(ready.status,'ready');assert.equal(ready.client,7);
  const frames=wire.frames(query,ready.tag);
  for(let i=0;i<frames.length;i++){
    await f.send(frames[i]);
    const state=f.states.at(-1);assert.equal(state.searchTransfer.status,i===frames.length-1?'complete':'received');
    if(i!==frames.length-1)assert.equal(state.searchTransfer.seq,i);
    assert.equal(state.ack,null);
    assert.doesNotMatch(JSON.stringify(state),/PRIVATE/);
  }
  assert.equal(f.messages.length,1);assert.equal(f.messages[0].query,query);
  assert.deepEqual(f.states.at(-1).catalog.map(x=>x.title),['Result']);
  await f.send(frames.at(-1));assert.equal(f.messages.length,1);
  const persisted=JSON.stringify([f.local,f.session,f.states]);
  assert.doesNotMatch(persisted,/PRIVATE/);
  assert.ok(frames.every(token=>!persisted.includes(String(token))));
});
test('worker cancels incomplete transfer after desktop action and never executes plaintext',async()=>{
  const f=await fixture();
  await f.send(wire.start(25,3));const tag=f.states.at(-1).searchTransfer.tag;
  const frames=wire.frames('song',tag);
  await f.send(frames[0]);f.desktop();await f.send(frames[1]);
  assert.equal(f.states.at(-1).searchTransfer.status,'cancelled');
  await f.send(frames.at(-1));assert.equal(f.messages.length,0);
});
