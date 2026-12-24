// Real Windows sender, packaged host and extension worker. Only the PhoneBox
// HTTP endpoint and Chrome tab APIs are fixtures. Never touch the live profile.
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const http=require('node:http'), crypto=require('node:crypto'), os=require('node:os');
const {spawn,execFileSync}=require('node:child_process'), {once}=require('node:events');
const assert=require('node:assert/strict'), {setTimeout:delay}=require('node:timers/promises');
const bundle=process.argv.includes('--bundle');
const root=path.resolve(__dirname,'..'), exe=bundle?path.join(root,'build','bundles','windows-MusicDeck-amd64.exe'):path.join(root,'dist','MusicDeckSetup.exe');
const folder=path.join(path.dirname(exe),'extension').replace(/^[a-z]:/,s=>s.toUpperCase());
const id=crypto.createHash('sha256').update(folder,'utf16le').digest('hex').slice(0,32)
  .replace(/./g,x=>String.fromCharCode(97+parseInt(x,16)));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'deck-worker-')),env={...process.env,LOCALAPPDATA:tmp};
const home=path.join(tmp,'Programs','PhoneBoxMusicDeck');
let rev=100,ack,received,tabTime,status,host,tick,lastEvent,attempt;
const children=[];
const server=http.createServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk;
  received=JSON.parse(body);
  const moving=['playing','buffering'].includes(received.playback);
  assert.equal(req.url,'/api/push/music_deck_v2?ttl='+(bundle&&moving?7:35));
  res.end('{}');
});
function connectNative(){
  const child=spawn(exe,['chrome-extension://'+id+'/', '--parent-window=0'],{env,windowsHide:true});
  host=child;
  children.push(once(child,'close'));
  let onMessage,onDisconnect,buf=Buffer.alloc(0);
  child.stdout.on('data',bytes=>{
    buf=Buffer.concat([buf,bytes]);
    while(buf.length>=4 && buf.length>=4+buf.readUInt32LE()){
      const n=4+buf.readUInt32LE();
      const message=JSON.parse(buf.subarray(4,n));buf=buf.subarray(n);
      if(message.event)lastEvent={token:message.token,age:Date.now()-message.sent};
      onMessage(message);
    }
  });
  child.once('close',()=>onDisconnect());
  return {onMessage:{addListener(f){onMessage=f;}},onDisconnect:{addListener(f){onDisconnect=f;}},
    postMessage(obj){
      const json=Buffer.from(JSON.stringify(obj)),len=Buffer.alloc(4);
      len.writeUInt32LE(json.length);
      child.stdin.write(Buffer.concat([len,json]));
    },disconnect(){child.stdin.end();}};
}
let agentPort,enabled=bundle?undefined:true;
let online=true, resuming=false, launched=0, playing=false, rejectPlay=false, deckLog=[];
const chrome={runtime:{connectNative,onMessage:{addListener(){}}},
  storage:{local:{get:async()=>({enabled,port:agentPort,deckLog}),set:async config=>{
    if(config.deckLog){deckLog=config.deckLog;return;}
    assert.equal(config.port,agentPort);enabled=config.enabled;
  }},
           session:{set:async o=>{status=o.bridgeStatus;}}},
  tabs:{query:async()=>online?[{id:123}]:[],create:async opts=>{
    assert.equal(opts.active,false);assert.equal(opts.url,'https://music.youtube.com/');
    launched++;online=true;
  },sendMessage:async(id,m)=>{
    if(m.type==='apply'){
      tabTime=performance.now();
      assert.equal(m.token,rev*16384+(resuming||rejectPlay?1025:11264));
      if(resuming)playing=true;
      ack=rejectPlay?{token:m.token,status:'error',detail:'play() interrupted PRIVATE_TRACK'}:
        {token:m.token,status:'ok',detail:'refreshed'};rev++;
    }
    return {schema:2,state:'ready',rev,observedAt:Date.now(),ack,track:{title:'Fixture'},
      playback:playing?'playing':'paused',position:playing?(performance.now()-tabTime)/1000:0,cap:{play:true}};
  }}};
async function wait(check){
  const start=performance.now();
  while(!check()){
    if(performance.now()-start>8000)throw Error('Timed out: '+JSON.stringify({status,attempt,rev,lastEvent,ack,received}));
    await delay(5);
  }
}
function hostUsage(){
  const query='Get-Process -Id '+host.pid+' | Select-Object CPU,WorkingSet64,PrivateMemorySize64,HandleCount | ConvertTo-Json -Compress';
  return JSON.parse(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',query],{windowsHide:true}));
}
async function main(){
  server.listen(0,'127.0.0.1');await once(server,'listening');
  agentPort=server.address().port;
  if(bundle){
    fs.mkdirSync(home,{recursive:true});
    fs.writeFileSync(path.join(home,'installation.json'),JSON.stringify({Origin:'chrome-extension://'+id+'/',Port:server.address().port}));
  }
  const ctx=vm.createContext({chrome,importScripts(){},setTimeout,clearTimeout,setInterval(fn){tick=fn;return 1;},clearInterval(){}});
  for(const file of ['protocol','discovery','artwork','recovery','sleep-timer','search-wire','worker'])vm.runInContext(fs.readFileSync(path.join(root,'extension',file+'.js'),'utf8'),ctx);
  await wait(()=>status?.includes('Live commands'));
  if(process.argv.includes('--resources')){
    const before=hostUsage(),start=performance.now();
    for(let i=0;i<10;i++){await delay(1100);await tick();}
    const after=hostUsage(),seconds=(performance.now()-start)/1000;
    console.log('Paused host, '+seconds.toFixed(1)+' seconds, one-core CPU '+((after.CPU-before.CPU)*100/seconds).toFixed(2)+'%',{before,after});
  }
  const samples=[];
  for(let i=0;i<100;i++){
    if(i===50){
      host.stdin.end();await children[0];await tick();
      assert.equal(children.length,2);
    }
    const token=rev*16384+11264,start=performance.now();
    attempt=token;
    const client=spawn(bundle?exe:path.join(root,'build','DeckSend.exe'),['--command',String(token)],{env,windowsHide:true});
    const [code]=await once(client,'close');assert.equal(code,0);
    await wait(()=>received?.ack?.token===token);
    assert.equal(received.transport,'stream');
    samples.push(tabTime-start);
  }
  samples.sort((a,b)=>a-b);
  console.log('100 refreshes including native host restart. Sender to simulated tab: median '+samples[49].toFixed(1)+' ms, p95 '+samples[94].toFixed(1)+' ms');
  if(bundle){
    rejectPlay=true;
    const failures=new Set();
    for(let i=0;i<2;i++){
      await wait(()=>!vm.runInContext('tickBusy',ctx));
      const token=rev*16384+1025;
      const [code]=await once(spawn(exe,['--command',String(token)],{env,windowsHide:true}),'close');
      assert.equal(code,0);
      await wait(()=>received?.ack?.token===token&&!vm.runInContext('tickBusy',ctx));
      assert.equal(received.ack.status,'error');
      assert.ok(Number.isSafeInteger(received.ack.sent));
      failures.add(Math.floor(token/16384)+'-'+received.ack.sent);
    }
    rejectPlay=false;
    const report=await vm.runInContext('readDiagnostics()',ctx);
    assert.equal(failures.size,2);
    assert.doesNotMatch(JSON.stringify([report,deckLog]),/PRIVATE_TRACK|Fixture/);
    for(const traceId of failures){
      const desktop=report.entries.filter(e=>e.traceId===traceId);
      assert.deepEqual(desktop.map(e=>e.event).sort(),['command.result','command.sent']);
      assert.equal(desktop.find(e=>e.event==='command.result').reason,'play_interrupted');
      const browser=deckLog.filter(e=>e.traceId===traceId);
      assert.equal(browser.at(-1).reason,'play_interrupted');
      assert.equal(browser.at(-1).event,'chrome.result');
    }
    console.log('Both failed Play commands matched the phone acknowledgement, desktop records and Chrome trace.');
    // Keep the configured port through an Agent outage. The first retry must
    // carry the missed snapshot even though the player did not change again.
    await wait(()=>!vm.runInContext('tickBusy',ctx));
    const liveHost=host,offlineRevision=++rev;
    const stopped=once(server,'close');
    server.close();server.closeAllConnections();await stopped;
    await tick();
    assert.match(status,/start PhoneBox on port/i);
    assert.notEqual(received.rev,offlineRevision);
    server.listen(agentPort,'127.0.0.1');await once(server,'listening');
    // The worker intentionally skips background exchange attempts during its
    // retry backoff. This fixture drives the interval manually; allow the
    // capped retry window, then assert the actual recovered state and host.
    const recoveryDeadline=performance.now()+11000;
    while(!/Live commands/.test(status||'')&&performance.now()<recoveryDeadline){
      await tick();
      if(!/Live commands/.test(status||''))await delay(100);
    }
    assert.match(status,/Live commands/);
    assert.equal(received.rev,offlineRevision);
    assert.equal(rev,offlineRevision);
    assert.equal(host,liveHost);
    console.log('Agent outage and restart restored the latest snapshot on the same host.');
    // Keep a live host but remove the tab. The temporary profile has no PWA.
    online=false;resuming=true;
    await wait(()=>!vm.runInContext('tickBusy',ctx));
    await tick();
    assert.equal(received.state,'offline');assert.equal(received.canWake,true);
    const wake=456*16384+13*1024;
    const [code]=await once(spawn(exe,['--command',String(wake)],{env,windowsHide:true}),'close');
    assert.equal(code,0);
    await wait(()=>received?.ack?.token===wake);
    assert.equal(launched,1);assert.equal(received.playback,'playing');
    assert.equal(received.ack.status,'ok');
    // The fixture sees the HTTP acknowledgement before the worker receives
    // the native reply and publishes its final snapshot. Keep stdin open.
    await wait(()=>!vm.runInContext('tickBusy',ctx));
    console.log('Standby -> inactive tab -> resumed playback passed.');
    // Close mid-play and send a burst from separate shortcut processes.
    online=false;playing=false;ack=null;
    await tick();
    assert.equal(received.state,'offline');
    const burst=Array.from({length:8},(_,i)=>wake+(i+1)*16384);
    const before=rev;
    await Promise.all(burst.map(async token=>{
      const [code]=await once(spawn(exe,['--command',String(token)],{env,windowsHide:true}),'close');
      assert.equal(code,0);
    }));
    await wait(()=>burst.includes(received?.ack?.token)&&!vm.runInContext('tickBusy',ctx));
    assert.equal(launched,2);assert.equal(rev,before+1);
    assert.equal(received.playback,'playing');assert.equal(received.ack.status,'ok');
    console.log('Eight simultaneous Resume processes after closure opened one replacement player and played once.');
    host.stdin.end();await children.at(-1);
    assert.equal(received.state,'offline');
    assert.equal(received.playback,'unknown');
    assert.equal(received.canWake,true);
    assert.equal(received.track.title,'');
    assert.deepEqual(received.rows,[]);
    console.log('Closing the native stream during playback returned PhoneBox to standby.');
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  host?.stdin.end();await Promise.all(children);server.close();
  fs.rmSync(tmp,{recursive:true,force:true});
});
