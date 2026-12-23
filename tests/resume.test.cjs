const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function tab(id,playback='paused'){
  return {id,lastAccessed:id,windowId:id,active:true,sample:{schema:2,state:'ready',rev:100+id,position:0,
    track:{title:'Song '+id},playback,rows:[{current:true}],cap:{play:true}}};
}
async function browser(tabs,{pwa=true,cold=false,disabled=false,block=false,stalled=false,minimized=false,focused=false,initialPosition=0,backgroundTab=false,
  interrupted=false,ignored=false,slowLaunch=false,navigating=false,duplicateAfterAttempt=false,duplicateJump=false,remember=false,checkpoint=null,restoreFails=false}={}){
  const commands=[],requests=[],published=[],created=[];
  const updates=[],injections=[],restores=[],savedWrites=[];
  let receive,now=Date.now(),first=true,tick,deckLog=[],waking=false,wakeCaptures=0;
  const port={
    onMessage:{addListener(f){receive=f;}},onDisconnect:{addListener(){}},
    postMessage(r){
      requests.push(r);
      if(r.state)published.push(r.state);
      const result={ok:true,stream:true};
      if(r.op==='launch'){
        result.launched=pwa;
        if(pwa&&!slowLaunch)tabs.push(tab(7));
      }
      if(r.op==='exchange'&&first&&cold){
        result.resume={token:13*1024+16384,sent:now};
        first=false;
      }
      queueMicrotask(()=>receive(result));
    }
  };
  const local={enabled:true,launch:!disabled,port:8765,restorePosition:remember,resumeCheckpoint:checkpoint?{...checkpoint,savedAt:now-5000}:null};
  const chrome={runtime:{connectNative:()=>port,onMessage:{addListener(){}}},
    scripting:{executeScript:async opts=>{
      injections.push(JSON.parse(JSON.stringify(opts)));
      tabs.find(t=>t.id===opts.target.tabId).detached=false;
    }},
    windows:{
      getAll:async()=>tabs.map(t=>({id:t.windowId})),
      create:async opts=>{
        const t=tabs.find(t=>t.id===opts.tabId);
        updates.push({...opts});
        t.active=true;t.windowId=17;t.sample.hidden=false;
        return {id:17,state:'normal',width:800};
      },
      get:async id=>{
        const group=tabs.filter(t=>t.windowId===id),player=group[0];
        return {id,focused,state:minimized?'minimized':player?.restoredState||'normal',
          width:player?.resize&&player.sample.position>0?900:800,type:'normal',tabs:group};
      },
      update:async(id,opts)=>{
        const t=tabs.find(t=>t.windowId===id);
        updates.push({id,...opts,at:t.sample.position});
        minimized=opts.state==='minimized';
        if(!minimized&&!stalled)t.sample.playback='playing';
        return {id,state:opts.state};
      }
    },
    storage:{local:{get:async()=>({...local,deckLog}),
      set:async data=>{if(data.deckLog)deckLog=data.deckLog;else {Object.assign(local,data);savedWrites.push(structuredClone(data));}}},session:{set:async()=>{}}},
    tabs:{query:async query=>navigating&&query.status==='loading'?[{pendingUrl:'https://music.youtube.com/'}]:tabs,create:async opts=>{
      created.push(opts);
      const t=tab(10);
      if(backgroundTab){t.active=false;t.sample.hidden=true;}
      tabs.push(t);return t;
    },
      sendMessage:async(id,m)=>{
        const target=tabs.find(t=>t.id===id);
        if(target.detached)throw Error('Receiving end does not exist.');
        if((!minimized||target.backgroundAudio)&&!stalled&&target.sample.playback==='playing')target.sample.position+=0.3;
        if(duplicateJump&&waking&&m.type==='capture'){
          const first=++wakeCaptures===1;
          target.sample.trackSerial=first?400:401;
          target.sample.position=first?3:70;
        }
        if(m.type==='restorePosition'){
          restores.push(structuredClone(m));
          if(restoreFails)return false;
          target.sample.position=local.resumeCheckpoint.position;target.sample.rev++;
          return true;
        }
        const sample=structuredClone(target.sample);
        if(m.type==='apply'){
          commands.push({id,token:m.token,resume:m.resume});
          if(commands.length===1&&(interrupted||ignored)){
            sample.ack={token:m.token,status:ignored?'ok':'error',
              detail:ignored?'':'The play() request was interrupted by a call to pause().'};
            if(duplicateAfterAttempt)target.sample.trackSerial=(target.sample.trackSerial||1)+1;
            return sample;
          }
          if(!block){
            target.sample.playback=sample.playback='playing';
            if(!restores.length)target.sample.position=initialPosition;
          }
          sample.ack={token:m.token,status:block?'error':'ok'};
        }
        return sample;
      }}};
  const ctx=vm.createContext({chrome,importScripts(){},Date:class extends Date{static now(){return now;}},setInterval(fn){tick=fn;return 1;},
    clearInterval(){},setTimeout(fn,ms){if(ms===300){now+=ms;queueMicrotask(fn);}},clearTimeout(){}});
  for(const file of ['protocol','discovery','artwork','recovery','sleep-timer','search-wire','worker'])vm.runInContext(fs.readFileSync(__dirname+'/../extension/'+file+'.js','utf8'),ctx);
  await flush();
  const send=token=>receive({event:'command',token,sent:now});
  const wake=()=>{waking=true;send(13*1024+16384);};
  return {tabs,commands,created,requests,published,updates,injections,restores,savedWrites,local,send,wake,tick,p:ctx.MusicProtocol,
    logs:()=>deckLog,latest:()=>published.at(-1),launches:()=>requests.filter(r=>r.op==='launch').length};
}
test('extension reload reattaches a previously open player without launching or navigating',async()=>{
  const player=Object.assign(tab(11),{detached:true,status:'complete',url:'https://music.youtube.com/watch?v=sample'});
  const b=await browser([player]);
  assert.deepEqual(b.injections,[
    {target:{tabId:11,frameIds:[0]},world:'MAIN',files:['queue-page.js']},
    {target:{tabId:11,frameIds:[0]},files:['protocol.js','recovery.js','provider.js','player-adapters.js','content.js']}
  ]);
  await b.tick();
  assert.equal(b.latest().state,'ready');
  b.wake();await flush();
  assert.equal(b.latest().ack.status,'ok');
  assert.equal(b.launches(),0);assert.equal(b.created.length,0);
  for(const change of [{discarded:true},{url:'https://music.youtube.com.example.org/'},{status:'loading'}]){
    const other=await browser([{...player,...change,detached:true}]);
    assert.equal(other.injections.length,0);
  }
});
test('duplicate content script loads install a single listener only at the music origin',()=>{
  const src=fs.readFileSync(__dirname+'/../extension/content.js','utf8');
  let listeners=0;
  const location={origin:'https://i.ytimg.com',href:'https://i.ytimg.com/'},document={location};
  const ctx=vm.createContext({document,location,URL,createMusicProvider:()=>({}),
    chrome:{runtime:{onMessage:{addListener(){listeners++;}},sendMessage:async()=>{}}}});
  vm.runInContext(fs.readFileSync(__dirname+'/../extension/player-adapters.js','utf8'),ctx);
  vm.runInContext(src,ctx);assert.equal(listeners,0);
  ctx.location.origin='https://music.youtube.com';ctx.location.href='https://music.youtube.com/';
  vm.runInContext(src,ctx);vm.runInContext(src,ctx);assert.equal(listeners,1);
});
test('an interrupted startup or ignored Play is retried once on the existing player',async()=>{
  for(const options of [{interrupted:true},{ignored:true}]){
    const b=await browser([],options);
    b.wake();b.send(b.p.pack(2,13));await flush();
    assert.equal(b.launches(),1);
    assert.equal(b.latest().ack.status,'ok');
    assert.ok(b.latest().position>0);
    assert.deepEqual(b.commands.map(c=>[c.id,c.resume]),[[7,true],[7,!options.ignored]]);
  }
});
test('resume keeps the original trace through interrupted playback and recovery',async()=>{
  const b=await browser([],{interrupted:true});
  b.wake();await flush();
  const entries=b.logs().filter(e=>e.traceId);
  assert.equal(new Set(entries.map(e=>e.traceId)).size,1);
  const attempts=entries.filter(e=>e.event==='chrome.apply');
  assert.deepEqual(attempts.map(e=>e.attempt),[1,2]);
  assert.equal(attempts[0].reason,'play_interrupted');
  assert.ok(entries.every(e=>e.command==='resume'));
  assert.ok(entries.some(e=>e.event==='chrome.resume.end'&&!e.reason));
});
test('a slow PWA remains the only launch across new tokens, including after timeout',async()=>{
  const b=await browser([],{slowLaunch:true});
  b.wake();b.send(b.p.pack(2,13));await flush();
  assert.equal(b.latest().ack.status,'error');
  b.send(b.p.pack(3,13));await flush();
  assert.equal(b.launches(),1);assert.equal(b.created.length,0);
  b.tabs.push(tab(43));b.send(b.p.pack(4,13));await flush();
  assert.equal(b.commands[0].id,43);assert.equal(b.launches(),1);
  const loading=await browser([],{navigating:true});
  loading.wake();await flush();
  assert.equal(loading.launches(),0);assert.equal(loading.created.length,0);
});
test('standby issues one PWA launch, plays once and retains resume confirmation',async()=>{
  const b=await browser([]);
  assert.equal(b.latest().state,'offline');
  b.wake();b.wake();await flush();
  assert.equal(b.launches(),1);assert.equal(b.commands.length,1);
  assert.equal(b.commands[0].id,7);assert.equal(b.created.length,0);
  assert.equal(b.latest().ack.token,13*1024+16384);
  b.wake();await flush();assert.equal(b.commands.length,1);
});
test('a hidden buffering PWA is restored without focus and minimized only after progress',async()=>{
  const player=tab(9,'buffering');
  Object.assign(player.sample,{hidden:true,standalone:true});
  const b=await browser([player],{minimized:true});
  b.wake();await flush();
  assert.deepEqual(b.updates[0],{id:9,state:'normal',focused:false,at:0});
  assert.equal(b.updates[1].state,'minimized');
  assert.ok(b.updates[1].at>0.1);
  assert.equal(b.latest().ack.status,'ok');assert.equal(b.commands.length,0);
});
test('a frozen clock cannot acknowledge Resume or disturb regular Chrome windows',async()=>{
  for(const playback of ['playing','buffering']){
    const b=await browser([tab(9,playback)],{minimized:true,stalled:true});
    b.wake();await flush();assert.equal(b.latest().ack.status,'error');assert.equal(b.updates.length,0);
  }
});
test('a window taken over by the user is not minimized again',async()=>{
  const player=tab(8,'buffering');player.sample.standalone=true;
  const b=await browser([player],{minimized:true,focused:true});
  b.wake();await flush();assert.equal(b.updates.length,1);
});
test('restore accounts for a maximized PWA and leaves a manually resized one visible',async()=>{
  for(const resize of [false,true]){
    const player=Object.assign(tab(8,'buffering'),{restoredState:resize?'normal':'maximized',resize});
    player.sample.standalone=true;
    const b=await browser([player],{minimized:true});
    b.wake();await flush();
    assert.equal(b.latest().ack.status,'ok');
    assert.deepEqual(b.updates.map(u=>u.state),resize?['normal']:['normal','minimized']);
  }
});
test('a jump to the saved position is not progress and timeout restores the minimized state',async()=>{
  const player=tab(7);player.sample.standalone=true;
  const b=await browser([player],{stalled:true,minimized:true,initialPosition:60});
  b.wake();await flush();
  assert.equal(b.latest().ack.status,'error');
  assert.equal(b.commands.length,1);
  assert.deepEqual(b.updates.map(u=>u.state),['normal','minimized']);
});
test('an already advancing minimized app stays hidden',async()=>{
  const player=tab(7,'playing');player.sample.standalone=true;player.backgroundAudio=true;
  const b=await browser([player],{minimized:true});
  b.wake();await flush();
  assert.equal(b.latest().ack.status,'ok');assert.equal(b.updates.length,0);
  assert.equal(b.commands.length,0);
});
test('only the newly created hidden fallback tab can move to a separate popup',async()=>{
  const b=await browser([],{pwa:false,backgroundTab:true});
  b.wake();await flush();
  assert.deepEqual(b.updates[0],{tabId:10,type:'popup',focused:false});
  assert.equal(b.updates[1].id,17);assert.equal(b.updates[1].state,'minimized');
  assert.equal(b.latest().ack.status,'ok');
  const existing=tab(4);existing.active=false;existing.sample.hidden=true;
  const other=await browser([existing],{pwa:false,stalled:true});
  other.wake();await flush();
  assert.equal(other.updates.length,0);assert.equal(other.created.length,0);
});
test('uses inactive tab fallback and respects background launch opt-out',async()=>{
  const b=await browser([],{pwa:false});b.wake();await flush();
  assert.equal(b.created.length,1);assert.equal(b.created[0].active,false);
  assert.equal(b.created[0].url,'https://music.youtube.com/');
  const off=await browser([],{disabled:true});off.wake();await flush();
  assert.equal(off.launches(),0);
});
test('cold launch waits for the existing OS launch and never creates a duplicate',async()=>{
  const b=await browser([tab(4)],{cold:true});
  assert.equal(b.launches(),0);assert.equal(b.commands[0].id,4);
  const timeout=await browser([],{cold:true});assert.equal(timeout.launches(),0);
  assert.equal(timeout.latest().ack.status,'error');
});
test('reuses active player, otherwise prefers controlled instance or paused queue',async()=>{
  const a=tab(1,'playing'),other=tab(3),b=await browser([a,other]);
  b.wake();await flush();
  assert.equal(b.latest().track.title,'Song 1');assert.equal(b.commands.length,0);
  a.sample.playback='paused';await b.tick();
  assert.equal(b.latest().track.title,'Song 1');
  b.send(b.p.pack(2,13));await flush();
  assert.equal(b.commands[0].id,1);assert.equal(b.launches(),0);
  other.sample.rows=[];
  const c=await browser([tab(2),other]);
  assert.equal(c.latest().track.title,'Song 2');
});
test('two active players require a revision-checked choice',async()=>{
  const b=await browser([tab(5,'playing'),tab(2,'playing')]);
  const first=b.latest();
  assert.equal(first.players.length,2);
  b.tabs[0].sample.rev++;await b.tick();
  b.send(b.p.pack(first.rev,12,1));await flush();
  assert.equal(b.latest().state,'multiple-sources');
  b.send(b.p.pack(b.latest().rev,12,1));await flush();
  assert.equal(b.latest().track.title,'Song 5');
  assert.equal(b.commands.length,0);
});
test('sign-in and blocked autoplay return actionable errors without repeated attempts',async()=>{
  const player=tab(7);player.sample.signedOut=true;player.sample.track={};
  const b=await browser([player]);b.wake();await flush();
  assert.match(b.latest().ack.detail,/Sign in/);
  const blocked=await browser([tab(5)],{block:true});blocked.wake();await flush();
  assert.match(blocked.latest().ack.detail,/Press Play/);assert.equal(blocked.commands.length,1);
});

test('Resume does not treat a position jump to a different duplicate-title queue entry as playback progress',async()=>{
  const player=tab(7,'playing');player.sample.trackSerial=400;
  const b=await browser([player],{stalled:true,duplicateJump:true});
  b.wake();await flush();
  assert.equal(b.latest().ack.status,'error');assert.equal(b.commands.length,0);
});
test('a paused duplicate-title replacement is never the target of the automatic Play retry',async()=>{
  const player=tab(7);player.sample.trackSerial=400;
  const b=await browser([player],{ignored:true,duplicateAfterAttempt:true});
  b.wake();await flush();
  assert.equal(b.latest().ack.status,'error');assert.equal(b.commands.length,1);
});
test('pending or unidentified track clock cannot confirm Resume',async()=>{
  for(const extra of [{clockSource:'pending'},{track:{}}]){
    const player=tab(7,'playing');Object.assign(player.sample,extra);
    const b=await browser([player]);b.wake();await flush();
    assert.equal(b.latest().ack.status,'error');assert.equal(b.commands.length,0);
  }
});

const checkpointIdentity={video:'AbCdEfGhI01',entry:'confirmed-entry'};
const checkpointRecord={...checkpointIdentity,position:47.3,duration:180,profile:''};
function checkpointPlayer(id=7,overrides={}){
  const p=tab(id);
  Object.assign(p.sample,{recoveryIdentity:checkpointIdentity,position:0.4,duration:180,
    clockSource:'player',localActionAt:0,cap:{play:true,seek:true},...overrides});
  return p;
}
test('opted-in cold Resume restores the exact paused position before playing a newly captured revision',async()=>{
  const b=await browser([checkpointPlayer()],{cold:true,remember:true,checkpoint:checkpointRecord});
  await flush();
  assert.equal(b.restores.length,1);
  assert.equal(b.commands.length,1);
  assert.equal(b.p.unpack(b.commands[0].token).rev,b.restores[0].rev+1);
  assert.equal(b.latest().ack.status,'ok');assert.ok(b.latest().position>47);
  const outbound=JSON.stringify(b.requests);
  assert.doesNotMatch(outbound,/recoveryIdentity|resumeCheckpoint|confirmed-entry|AbCdEfGhI01/);
  assert.equal(b.launches(),0);
});
test('ordinary resume and unmatched, ambiguous or already restored players do not seek',async()=>{
  for(const [players,opts] of [
    [[checkpointPlayer()],{cold:false,remember:true}],
    [[checkpointPlayer()],{cold:true,remember:false}],
    [[checkpointPlayer(7,{recoveryIdentity:{...checkpointIdentity,entry:'other'}})],{cold:true,remember:true}],
    [[checkpointPlayer(7,{position:33})],{cold:true,remember:true}],
    [[checkpointPlayer(7,{playback:'playing'})],{cold:true,remember:true}],
    [[checkpointPlayer(),checkpointPlayer(8)],{cold:true,remember:true}],
    [[checkpointPlayer(7,{localActionAt:Date.now()})],{cold:true,remember:true}]
  ]){
    const b=await browser(players,{checkpoint:checkpointRecord,...opts});
    if(!opts.cold){b.wake();await flush();}
    assert.equal(b.restores.length,0);
    if(!opts.remember)assert.equal(b.local.resumeCheckpoint,null);
  }
});
test('a failed exact seek never claims recovery or applies Play afterwards',async()=>{
  const b=await browser([checkpointPlayer()],{cold:true,remember:true,checkpoint:checkpointRecord,restoreFails:true});
  await flush();
  assert.equal(b.restores.length,1);assert.equal(b.commands.length,0);
  assert.equal(b.latest().ack.status,'error');
  assert.match(b.latest().ack.detail,/Saved position could not be confirmed/);
});
test('an ordinary opted-in capture saves only the current checkpoint and replaces old entries',async()=>{
  const p=checkpointPlayer(7,{position:78.2});
  const b=await browser([p],{remember:true});
  await flush();
  assert.deepEqual(Object.keys(b.local.resumeCheckpoint).sort(),['duration','entry','position','profile','savedAt','video']);
  assert.equal(b.local.resumeCheckpoint.position,78.2);
  p.sample.recoveryIdentity={...checkpointIdentity,entry:'new-entry'};p.sample.position=20;
  await b.tick();await flush();
  assert.equal(b.local.resumeCheckpoint.entry,'new-entry');
  assert.doesNotMatch(JSON.stringify(b.requests),/new-entry|confirmed-entry/);
  p.sample.position=0;p.sample.playback='playing';
  await b.tick();await flush();
  assert.equal(b.local.resumeCheckpoint,null);
});
