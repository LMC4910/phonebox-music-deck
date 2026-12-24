const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
require('../extension/protocol.js');require('../extension/youtube-provider.js');require('../extension/player-adapters.js');
const P=global.MusicProtocol;
test('second provider controls one actual identified YouTube video and rejects unsupported/advertising state',async()=>{
  let actual='abcdefghij0',ad=false,plays=0,pauses=0;
  const video={paused:true,readyState:4,currentTime:7,duration:100,volume:.5,muted:false,playbackRate:1,
    async play(){plays++;this.paused=false;},pause(){pauses++;this.paused=true;}};
  const root={classList:{contains:()=>ad},querySelectorAll:()=>[video]};
  const events=new EventTarget();
  events.addEventListener('music-deck-read-youtube',()=>events.dispatchEvent(new CustomEvent('music-deck-youtube-identity',{detail:actual})));
  const doc={location:{href:'https://www.youtube.com/watch?v=abcdefghij0',pathname:'/watch',search:'?v=abcdefghij0'},
    addEventListener:events.addEventListener.bind(events),dispatchEvent:events.dispatchEvent.bind(events),removeEventListener:events.removeEventListener.bind(events),
    querySelector:s=>s==='#movie_player'?root:s.includes('h1')?{textContent:'Sample video'}:s.includes('channel-name')?{textContent:'Sample channel'}:null};
  const p=global.createYouTubeWebProvider(doc,()=>null,async()=>{});
  assert.equal(global.MusicProviderAdapters.name(doc.location.href),'YouTube');
  assert.equal(global.MusicProviderAdapters.name('https://www.youtube.com.example.invalid/watch?v=abcdefghij0'),null);
  let s=p.capture();assert.equal(s.provider,'YouTube');assert.equal(s.state,'queue-unavailable');assert.equal(s.cap.play,true);
  assert.equal(s.rows.length,0);assert.equal(s.cap.shuffle,undefined);
  const doIt=(op,arg=0)=>p.perform(P.pack(p.capture().rev,op,arg));
  assert.equal((await doIt(P.OP.PLAYBACK,1)).ack.status,'ok');assert.equal(plays,1);
  assert.equal((await doIt(P.OP.SEEK,20)).ack.status,'ok');assert.equal(video.currentTime,20);
  assert.equal((await doIt(P.OP.VOLUME,75)).ack.status,'ok');assert.equal(video.volume,.75);
  assert.equal((await doIt(P.OP.REMOVE,1)).ack.status,'error');
  const stale=p.capture().rev;actual='abcdefghij1';
  assert.equal((await p.perform(P.pack(stale,P.OP.PLAYBACK,0))).ack.status,'error');assert.equal(pauses,0);
  actual='abcdefghij0';ad=true;s=p.capture();assert.equal(s.cap.play,false);
  assert.equal((await doIt(P.OP.PLAYBACK,0)).ack.status,'error');assert.equal(pauses,0);
  ad=false;assert.equal((await doIt(P.OP.PLAYBACK,0)).ack.status,'ok');assert.equal(pauses,1);
});
test('worker selects between paused YouTube and playing YouTube Music and targets only selected player',async()=>{
  let granted=true,revMusic=25,revVideo=45,receiver,removed,tick;
  const media=[{id:1,url:'https://music.youtube.com/watch?v=abcdefghij0'},{id:2,url:'https://www.youtube.com/watch?v=abcdefghij1'}];
  const state={enabled:true,port:8765,youtubeWeb:true},states=[],calls=[],captures=[],session={};
  const chrome={
    permissions:{contains:async()=>granted,onRemoved:{addListener:f=>{removed=f;}}},
    storage:{local:{get:async()=>state,set:async v=>Object.assign(state,v)},session:{get:async()=>session,set:async v=>Object.assign(session,v)}},
    tabs:{query:async({url})=>url.startsWith('https://www.youtube.com/')?[media[1]]:url.startsWith('https://music.youtube.com/')?[media[0]]:[],
      sendMessage:async(id,msg)=>{
        if(id===2&&!granted)throw Error('permission revoked');
        if(msg.type==='capture')captures.push(id);
        if(msg.type==='apply'){calls.push({id,token:msg.token});if(id===1)revMusic++;else revVideo++;}
        return {schema:2,state:id===1?'ready':'queue-unavailable',rev:id===1?revMusic:revVideo,provider:id===1?'YouTube Music':'YouTube',
          track:{title:id===1?'Music song':'Video'},playback:id===1?'playing':'paused',cap:{play:true},rows:[],observedAt:Date.now(),
          ack:msg.type==='apply'?{token:msg.token,status:'ok'}:null};
      }},
    runtime:{id:'test',onMessage:{addListener(){}},connectNative(){return {
      onMessage:{addListener:f=>{receiver=f;}},onDisconnect:{addListener(){}},disconnect(){},
      postMessage(m){if(m.state)states.push(m.state);receiver({ok:true,stream:true});}
    };}}
  };
  const ctx=vm.createContext({chrome,TextEncoder,TextDecoder,importScripts(){},setTimeout,clearTimeout,setInterval:f=>{tick=f;return 1;},clearInterval(){}});
  for(const name of ['protocol','discovery','artwork','recovery','sleep-timer','search-wire','worker'])
    vm.runInContext(fs.readFileSync(__dirname+'/../extension/'+name+'.js','utf8'),ctx);
  const settle=()=>new Promise(resolve=>setImmediate(resolve));await settle();
  const send=async(rev,op,arg)=>{receiver({event:'command',token:ctx.MusicProtocol.pack(rev,op,arg),sent:Date.now()});await settle();};
  assert.equal(states.at(-1).state,'multiple-sources');
  assert.deepEqual(Array.from(states.at(-1).players),['YouTube Music · Music song','YouTube · Video']);
  await send(states.at(-1).rev,P.OP.PLAYER,1);
  assert.equal(states.at(-1).provider,'YouTube');assert.equal(states.at(-1).canWake,false);
  assert.equal(states.at(-1).cap.switchProvider,true);
  await send(states.at(-1).rev,P.OP.PLAYBACK,1);assert.equal(calls.at(-1).id,2);
  await send(states.at(-1).rev,P.OP.PLAYER,42);assert.equal(states.at(-1).state,'multiple-sources');
  await send(states.at(-1).rev,P.OP.PLAYER,0);assert.equal(states.at(-1).provider,'YouTube Music');
  await send(states.at(-1).rev,P.OP.PLAYBACK,0);assert.equal(calls.at(-1).id,1);
  const count=captures.filter(id=>id===2).length;granted=false;removed({origins:['https://www.youtube.com/*']});await settle();await tick();await settle();
  assert.equal(captures.filter(id=>id===2).length,count);assert.equal(states.at(-1).provider,'YouTube Music');
  assert.equal(states.at(-1).cap.switchProvider,false);
});
