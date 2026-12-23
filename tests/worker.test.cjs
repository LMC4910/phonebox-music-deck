const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const drain=()=>new Promise(resolve=>setImmediate(resolve));
async function fixture(initial=true,session={},initialTabs=[{id:17}]){
  const calls=[],writes=[],ports=[];
  let tick,removed,tabs=[...initialTabs],enabled=initial===null?undefined:initial,port=8765,reloads=0;
  let unavailable=false,offset=0,frozenClock=null,onMessage,deckLog=[];
  const timing={};
  const chrome={storage:{
    local:{get:async()=>({enabled,port,deckLog}),set:async config=>{
      if(config.deckLog)deckLog=config.deckLog;
      else {enabled=config.enabled;port=config.port;}
    }},session:{get:async()=>session,set:async values=>Object.assign(session,values)}
  },tabs:{onRemoved:{addListener(fn){removed=fn;}},query:async()=>tabs,sendMessage:async(id,m)=>{
    if(unavailable)throw Error('Page is navigating');
    if(m.type==='apply')calls.push(m.token);
    return {rev:33,schema:2,state:'ready',playback:'playing',...timing};
  }},runtime:{
    id:'test',getURL:file=>'chrome-extension://test/'+file,
    onMessage:{addListener(fn){onMessage=fn;}},reload(){reloads++;},
    connectNative(){
      const p={onMessage:{addListener(f){p.receive=f;}},onDisconnect:{addListener(f){p.lost=f;}},
        disconnect(){},postMessage(m){writes.push(m);}};
      ports.push(p);return p;
    }
  }};
  const ctx=vm.createContext({chrome,Date:class extends Date {static now(){return (frozenClock??Date.now())+offset;}},
    importScripts(){},setTimeout,clearTimeout,setInterval(fn){tick=fn;return 1;},clearInterval(){}});
  for(const file of ['protocol','discovery','artwork','recovery','sleep-timer','search-wire','worker'])vm.runInContext(fs.readFileSync(__dirname+'/../extension/'+file+'.js','utf8'),ctx);
  await drain();
  const event={event:'command',token:ctx.MusicProtocol.pack(33,11),sent:Date.now()};
  return {writes,calls,ports,event,tick,timing,logs:()=>deckLog,reloads:()=>reloads,send:ports[0]?.receive,extra(){tabs.push({id:22});},
    media(code){onMessage({type:'mediaError',code},{id:'test',url:'https://music.youtube.com/',frameId:0,tab:{id:17}},()=>{});},
    setup(message,url=chrome.runtime.getURL('setup.html')){
      return new Promise(resolve=>{
        if(!onMessage({port:8765,...message},{id:'test',url},resolve))resolve(false);
      });
    },
    close(id){tabs=tabs.filter(t=>t.id!==id);removed(id);},disable(){enabled=false;},
    disconnect(value){unavailable=value;},advance(ms){offset+=ms;},freeze(){frozenClock=Date.now();}};
}
test('each failed Play and each spontaneous media error has its own redacted trace',async()=>{
  const f=await fixture();
  f.send({ok:true,stream:true});await drain();
  const token=33*16384+1024+1, start=Date.now();
  f.timing.ack={token,status:'error',detail:'The play() request was interrupted by PRIVATE'};
  for(const sent of [start,start+1]){
    f.send({event:'command',token,sent});await drain();
    assert.equal(f.writes.at(-1).commandSent,sent);
    f.send({ok:true});await drain();
    const entries=f.logs().filter(e=>e.traceId==='33-'+sent);
    assert.deepEqual(entries.map(e=>e.event),['chrome.request','chrome.attempt','chrome.apply','chrome.result']);
    assert.ok(entries.every(e=>e.command==='play'&&e.elapsedMs>=0));
    assert.equal(entries.at(-1).reason,'play_interrupted');
    assert.equal(entries.at(-1).step,'publish');
  }
  f.media(3);f.media(3);await drain();
  const errors=f.logs().filter(e=>e.reason==='media_decode');
  assert.equal(new Set(errors.map(e=>e.traceId)).size,2);
  assert.doesNotMatch(JSON.stringify(f.logs()),/PRIVATE/);
});
test('diagnostics use the live connection, restrict export and keep redacted failures offline',async()=>{
  const f=await fixture();
  f.send({ok:true,stream:true});await drain();
  assert.equal(await f.setup({type:'diagnostics'},'https://music.youtube.com/'),false);
  const result=f.setup({type:'diagnostics'});await drain();
  assert.equal(f.writes.at(-1).op,'diagnostics');
  f.send({ok:true,entries:[{event:'bridge.start'}]});
  assert.equal((await result).entries[0].event,'bridge.start');
  assert.equal(f.ports.length,1);
  const pending=f.tick();await drain();
  f.send({ok:false,error:'start PhoneBox on port 9000, secret=do-not-store'});
  await pending;await drain();
  assert.ok(f.logs().some(e=>e.reason==='agent_unreachable'));
  assert.doesNotMatch(JSON.stringify(f.logs()),/secret|9000|do-not-store/);
  f.ports[0].lost();
  assert.equal((await f.setup({type:'diagnostics'})).partial,true);
  assert.equal(f.ports.length,1);
  assert.equal((await fixture(false)).ports.length,0);
});
test('setup checks use the active host, preserve commands and restrict repair to the popup and saved port',async()=>{
  const f=await fixture();
  f.send({ok:true,stream:true});await drain();
  assert.equal(await f.setup({type:'repairSetup',repairVersion:'4'},'https://music.youtube.com/'),false);
  assert.ok((await f.setup({type:'repairSetup'})).error);
  assert.ok((await f.setup({type:'checkSetup',port:9999})).error);
  assert.equal(f.writes.length,1);
  const check=f.setup({type:'checkSetup'});await drain();
  assert.equal(f.writes[1].op,'checkSetup');
  await f.tick();
  f.send(f.event);await drain();
  assert.equal(f.writes.length,2);
  f.send({missing:'page',repairVersion:'4'});
  assert.equal((await check).missing,'page');await drain();
  assert.deepEqual(f.calls,[f.event.token]);
  assert.equal(f.writes[2].op,'publish');
  f.send({ok:true});await drain();
  const repair=f.setup({type:'repairSetup',repairVersion:'4',cmd:'untrusted'});await drain();
  assert.deepEqual({...f.writes[3]},{op:'repairSetup',port:8765,repairVersion:'4'});
  f.send({ok:true});assert.equal((await repair).ok,true);
  assert.equal(f.ports.length,1);
  const disabled=await fixture(false);
  assert.match((await disabled.setup({type:'checkSetup'})).error,/Enable PhoneBox/);
  assert.equal(disabled.ports.length,0);
});
test('a sleep gap expires a queued command and the worker accepts a fresh one after wake',async()=>{
  const f=await fixture(),gap=15*60*1000;
  f.send(f.event);
  f.advance(gap);
  f.send({ok:true,stream:true});await drain();
  assert.deepEqual(f.calls,[]);
  f.ports[0].lost();
  const recovery=f.tick();await drain();
  assert.equal(f.ports.length,2);
  const reply=f.ports[1].receive;
  reply({ok:true,stream:true});await recovery;
  assert.deepEqual(f.calls,[]);
  reply({...f.event,sent:Date.now()+gap});await drain();
  assert.deepEqual(f.calls,[f.event.token]);
  reply({ok:true});await drain();
});
test('the worker publishes a repeated track reset and desktop seek before the next heartbeat',async()=>{
  const f=await fixture();
  f.send({ok:true,stream:true});await drain();
  async function sample(position,at){
    Object.assign(f.timing,{trackSerial:1,position,observedAt:at,duration:180});
    const done=f.tick();await drain();f.send({ok:true,stream:true});await done;
    return f.writes.at(-1).state;
  }
  assert.equal((await sample(179,1000)).position,179);
  assert.equal((await sample(.2,2200)).position,.2);
  assert.equal((await sample(77,2400)).position,77);
});
test('a transient capture failure on the same tab does not publish a false standby frame',async()=>{
  const f=await fixture();
  f.send({ok:true,stream:true});await drain();
  f.disconnect(true);await f.tick();
  assert.equal(f.writes.length,1);
  f.disconnect(false);const ready=f.tick();await drain();
  f.send({ok:true,stream:true});await ready;
  assert.equal(f.writes.length,2);assert.equal(f.writes[1].active,true);
  assert.equal(f.writes.some(m=>m.state?.state==='offline'),false);
});
test('closing the player during publish cancels queued commands and pushes standby without polling',async()=>{
  const f=await fixture();
  assert.equal(f.writes[0].state.playback,'playing');
  f.send(f.event);f.close(17);
  f.send({ok:true,stream:true});await drain();
  assert.deepEqual(f.calls,[]);
  assert.equal(f.writes.length,2);
  assert.equal(f.writes[1].active,false);
  assert.equal(f.writes[1].state.state,'offline');
  assert.equal(f.writes[1].state.canWake,true);
  f.send({ok:true,stream:true});await drain();
});
test('unrelated tabs do not trigger a change and a surviving player stays connected',async()=>{
  const f=await fixture();
  f.send({ok:true,stream:true});await drain();
  f.close(50);await drain();assert.equal(f.writes.length,1);
  f.extra();f.close(17);await drain();
  assert.equal(f.writes[1].state.playback,'playing');
  assert.equal(f.writes[1].active,true);
  f.send({ok:true,stream:true});await drain();
});
test('an upgrade waits for an in-flight command and its confirmation before reloading',async()=>{
  const f=await fixture();
  f.send(f.event);
  f.send({event:'installed',version:'0.9.0'});
  assert.equal(f.reloads(),0);
  f.send({ok:true,stream:true});await drain();
  assert.deepEqual(f.calls,[f.event.token]);
  assert.equal(f.reloads(),0);
  f.send({ok:true});await drain();
  assert.equal(f.reloads(),1);
});
test('only a valid installation event can request reload on an idle native link',async()=>{
  const f=await fixture();
  f.send({ok:true,stream:true});await drain();
  f.send({event:'installed',version:'malformed'});
  assert.equal(f.reloads(),0);
  f.send({event:'installed',version:'0.8.1'});
  assert.equal(f.reloads(),1);
});
test('Chrome approval starts an installed bundle on its configured port, respecting opt-out',async()=>{
  const fresh=await fixture(null);
  assert.equal(fresh.writes[0].op,'setup');
  fresh.send({ok:true,installed:true,port:9134});await drain();
  assert.equal(fresh.writes[1].op,'exchange');assert.equal(fresh.writes[1].port,9134);
  fresh.send({ok:true,stream:true});await drain();
  assert.equal((await fixture(false)).ports.length,0);
  const missing=await fixture(null);
  missing.send({ok:false});await drain();assert.equal(missing.writes.length,1);
});
test('stream command during exchange is separate from response and dispatched without polling',async()=>{
  const f=await fixture();
  assert.equal(f.writes[0].stream,true);
  f.send(f.event);await drain();assert.deepEqual(f.calls,[]);
  f.send({ok:true,stream:true});await drain();
  assert.deepEqual(f.calls,[f.event.token]);assert.equal(f.writes[1].op,'publish');
  f.send({ok:true});await drain();
  f.ports[0].lost();void f.tick();await drain();
  assert.equal(f.ports.length,2);
  f.send(f.event);f.ports[1].receive({ok:true});await drain();
  assert.equal(f.calls.length,1);
});
test('stream discards invalid, stale, disabled and ambiguous-source commands',async()=>{
  for(const change of [f=>f.extra(),f=>f.disable(),f=>f.event.sent-=7100,f=>f.event.sent+=2000,f=>f.event.token=1]){
    const f=await fixture();
    f.send({ok:true});await drain();change(f);f.send(f.event);await drain();
    assert.deepEqual(f.calls,[]);
  }
});
test('one Windows clock tick of skew does not drop a fresh command',async()=>{
  const f=await fixture();
  f.send({ok:true,stream:true});await drain();
  f.send({...f.event,sent:Date.now()+16});await drain();
  assert.deepEqual(f.calls,[f.event.token]);f.send({ok:true});await drain();
});
test('legacy exchange still accepts the numeric response',async()=>{
  const f=await fixture();
  f.send({ok:true,token:f.event.token});await drain();
  assert.deepEqual(f.calls,[f.event.token]);f.send({ok:true});await drain();
});

test('failed background exchanges back off, cap retry delays, and reset after recovery',async()=>{
  const f=await fixture();f.freeze();
  f.send({ok:false,error:'start PhoneBox on port 8765'});await drain();
  const fail=async(delay)=>{
    const count=f.writes.length;
    await f.tick();assert.equal(f.writes.length,count);
    f.advance(delay-1);await f.tick();assert.equal(f.writes.length,count);
    f.advance(1);const next=f.tick();await drain();assert.equal(f.writes.length,count+1);
    f.send({ok:false,error:'start PhoneBox on port 8765'});await next;
  };
  await fail(2000);await fail(4000);await fail(8000);await fail(8000);
  f.advance(8100);const recovered=f.tick();await drain();
  assert.equal(f.writes.at(-1).state.playback,'playing');
  f.send({ok:true,stream:true});await recovered;
  const immediate=f.tick();await drain();f.send({ok:false,error:'start PhoneBox on port 8765'});await immediate;
  await fail(2000);
  f.advance(8100);const cleanup=f.tick();await drain();f.send({ok:true});await cleanup;
});
test('manual setup check bypasses retry delay and successful check refreshes live state',async()=>{
  const f=await fixture();f.send({ok:false,error:'start PhoneBox on port 8765'});await drain();
  await f.tick();assert.equal(f.writes.length,1);
  const check=f.setup({type:'checkSetup'});await drain();
  assert.equal(f.writes.at(-1).op,'checkSetup');f.send({ok:true});assert.equal((await check).ok,true);await drain();
  assert.equal(f.writes.at(-1).op,'exchange');assert.equal(f.writes.at(-1).state.playback,'playing');
  f.send({ok:true,stream:true});await drain();
});
test('a backwards clock jump does not postpone recovery indefinitely',async()=>{
  const f=await fixture();f.send({ok:false,error:'start PhoneBox on port 8765'});await drain();
  f.advance(-60000);const next=f.tick();await drain();assert.equal(f.writes.length,2);
  f.send({ok:true});await next;
});

test('worker suspension preserves explicit player selection only for the same session group',async()=>{
  const session={},tabs=[{id:17},{id:22}];
  const first=await fixture(true,session,tabs);
  const selection=first.writes[0].state;assert.equal(selection.state,'multiple-sources');
  first.send({ok:true,stream:true});await drain();
  first.send({event:'command',token:selection.rev*16384+12*1024+1,sent:Date.now()});await drain();
  assert.equal(first.writes.at(-1).op,'publish');first.send({ok:true});await drain();
  assert.equal(session.playerAffinity.previous,22);assert.equal(session.playerAffinity.pinned.group,'17,22');
  const restarted=await fixture(true,session,tabs);
  assert.equal(restarted.writes[0].state.state,'ready');restarted.send({ok:true});await drain();
  const changed=await fixture(true,session,[{id:17},{id:33}]);
  assert.equal(changed.writes[0].state.state,'multiple-sources');changed.send({ok:true});await drain();
  assert.equal(session.playerAffinity.previous,null);assert.equal(session.playerAffinity.pinned,null);
  session.playerAffinity={previous:17,pinned:{id:17,group:'17,33'}};
  const disabled=await fixture(false,session,tabs);
  assert.equal(disabled.ports.length,0);assert.equal(session.playerAffinity.previous,null);assert.equal(session.playerAffinity.pinned,null);
});

test('session affinity prefers a surviving paused player without overriding a currently playing one',()=>{
  const source=fs.readFileSync(__dirname+'/../extension/discovery.js','utf8');
  const instance=()=>{const context=vm.createContext({});vm.runInContext(source,context);return context.MusicPlayers;};
  const paused=id=>({id,lastAccessed:id,sample:{playback:'paused',track:{title:'PRIVATE'},rows:[{current:true}]}});
  const first=instance();first.remember(17);
  const saved=first.snapshot();assert.doesNotMatch(JSON.stringify(saved),/PRIVATE|title/);
  const recovered=instance();recovered.restore(saved);
  assert.equal(recovered.choose([paused(17),paused(22)]).id,17);
  const playing=paused(22);playing.sample.playback='playing';
  assert.equal(recovered.choose([paused(17),playing]).id,22);
  recovered.choose([paused(22)]);assert.equal(recovered.snapshot().previous,null);
});
