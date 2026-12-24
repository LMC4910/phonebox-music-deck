const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto').webcrypto;
async function fixture(optIn){
  let enabled=true,history=optIn,video='abcdefghij0',title='Song A',rev=25,time=1700000000000,position=3,tick,receiver;
  const states=[],navigation=[],session={},local={};
  const chrome={storage:{local:{get:async()=>({enabled,port:8765,recentHistory:history,profile:'Default',...local}),set:async v=>Object.assign(local,v)},
    session:{get:async()=>session,set:async v=>Object.assign(session,v)}},tabs:{query:async()=>[{id:5}],sendMessage:async()=>{
    position+=.3;
    return {schema:2,state:'ready',rev,trackSerial:rev,playback:'playing',clockSource:'player',position,observedAt:time,currentVideo:video,
      track:{title,artist:'Artist'},cap:{play:true},localActionAt:0,rows:[]};
  },update:async(id,{url})=>{navigation.push({id,url});video=new URL(url).searchParams.get('v');rev++;position=0;title='Song A';return {id};}},
  runtime:{id:'test',onMessage:{addListener(){}},connectNative(){return {
    onMessage:{addListener:f=>{receiver=f;}},onDisconnect:{addListener(){}},disconnect(){},
    postMessage(m){if(m.state)states.push(m.state);receiver({ok:true,stream:true});}
  };}}};
  const ctx=vm.createContext({chrome,crypto,TextEncoder,TextDecoder,Date:class extends Date{static now(){return time;}},importScripts(){},setTimeout,clearTimeout,
    setInterval:f=>{tick=f;return 1;},clearInterval(){}});
  for(const name of ['protocol','discovery','artwork','recovery','sleep-timer','search-wire','worker'])
    vm.runInContext(fs.readFileSync(__dirname+'/../extension/'+name+'.js','utf8'),ctx);
  const settle=()=>new Promise(resolve=>setImmediate(resolve));await settle();
  return {ctx,states,navigation,session,async song(){video='abcdefghij1';title='Song B';rev++;time+=2000;await tick();await settle();},
    async send(revision,index){receiver({event:'command',token:ctx.MusicProtocol.pack(revision,12,30+index),sent:time});await settle();},
    async disable(){history=false;time+=2000;await tick();await settle();}};
}
test('recent history defaults off and does not expose private video identity',async()=>{
  const f=await fixture(false);
  assert.equal(f.states.at(-1).cap.recent,false);
  assert.deepEqual(Array.from(f.states.at(-1).recentTracks),[]);
  assert.equal(f.session.recentSongs,null);
  assert.doesNotMatch(JSON.stringify(f.states),/abcdefghij0|currentVideo/);
});
test('opt-in history is session scoped, revision bound, and explicit replay targets only local recorded video',async()=>{
  const f=await fixture(true),oldRev=f.states.at(-1).recentRev;
  assert.equal(f.session.recentSongs.rows[0].video,'abcdefghij0');
  assert.doesNotMatch(JSON.stringify(f.states),/abcdefghij0|currentVideo/);
  await f.song();
  const sample=f.states.at(-1);assert.deepEqual(Array.from(sample.recentTracks,t=>t.title),['Song B','Song A']);
  assert.notEqual(oldRev,sample.recentRev);
  await f.send(oldRev,0);assert.equal(f.navigation.length,0);
  await f.send(sample.recentRev,1);
  for(let i=0;i<30&&!f.states.at(-1).ack;i++)await new Promise(r=>setTimeout(r,50));
  assert.deepEqual(f.navigation,[{id:5,url:'https://music.youtube.com/watch?v=abcdefghij0'}]);
  assert.equal(f.states.at(-1).ack.status,'ok');
  assert.doesNotMatch(JSON.stringify(f.states),/abcdefghij[01]|currentVideo/);
  await f.disable();assert.equal(f.session.recentSongs,null);assert.equal(f.states.at(-1).cap.recent,false);
});
