const test=require('node:test'),assert=require('node:assert/strict');
require('../extension/sleep-timer.js');
const timer=global.MusicSleepTimer,now=1700000000000;
const saved=timer.start(3,17,'Profile 1',now);
const playing={state:'ready',playback:'playing',cap:{play:true},rev:44,localActionAt:now};
const context={profile:'Profile 1',enabled:true,tabId:17,sample:playing,now:saved.deadline,stillOpen:true};
test('sleep timer presets are bounded, explicit and session-source scoped',()=>{
  assert.deepEqual(saved,{tabId:17,profile:'Profile 1',startedAt:now,deadline:now+15*60000});
  for(const arg of [0,1,9,2.1,NaN])assert.equal(timer.start(arg,17,'Profile 1',now),null);
  assert.equal(timer.start(2,17,'../Default',now),null);
  assert.equal(timer.valid({...saved,deadline:saved.deadline+1}),false);
  assert.equal(timer.decide(saved,{...context,now:saved.deadline-1}),'pending');
  assert.equal(timer.decide(saved,context),'pause');
  assert.equal(timer.decide(saved,{...context,now:saved.deadline+timer.MAX_GRACE+1}),'cancel');
});
test('timer never pauses a replacement player or overrides a post-deadline desktop action',()=>{
  for(const change of [{enabled:false},{profile:'Default'},{stillOpen:false},{tabId:18},
    {now:now-1},{sample:{...playing,state:'multiple-sources'}},{sample:{...playing,localActionAt:saved.deadline+1}}])
    assert.equal(timer.decide(saved,{...context,...change}),'cancel');
  assert.equal(timer.decide(saved,{...context,sample:{...playing,playback:'paused'}}),'done');
  assert.equal(timer.decide(saved,{...context,sample:null,tabId:null}),'wait');
  assert.equal(timer.decide(saved,{...context,sample:{...playing,cap:{}}}),'wait');
});

const vm=require('node:vm'),fs=require('node:fs');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
async function workerFixture(session={},startingAt=now){
  let time=startingAt, rev=44,enabled=true,profile='Profile 1',port=8765,tabId=17,localActionAt=0,paused=false;
  let capture=true,connected=true,tick,alarm,command,alarmAt=null,removed,receiver;
  const applied=[],states=[];
  const chrome={
    alarms:{create:async(name,{when})=>{alarmAt=when;},clear:async()=>{alarmAt=null;},onAlarm:{addListener:f=>{alarm=f;}}},
    storage:{session:{get:async()=>session,set:async values=>Object.assign(session,values)},local:{get:async()=>({enabled,profile,port}),set:async()=>{}}},
    tabs:{query:async()=>tabId===null?[]:[{id:tabId}],onRemoved:{addListener:f=>{removed=f;}},sendMessage:async(id,m)=>{
      if(!capture||id!==tabId)throw Error('unavailable');
      const sample=()=>({schema:2,rev,state:'ready',playback:paused?'paused':'playing',cap:{play:true,refresh:true},observedAt:time,localActionAt,rows:[]});
      if(m.type==='capture')return sample();
      if(m.type==='apply'){assert.equal(m.token%16384,11*1024);rev++;return {...sample(),ack:{token:m.token,status:'ok'}};}
      if(m.type==='sleepPause'){applied.push({id,...m});paused=true;rev++;return true;}
      throw Error('unexpected command');
    }},
    runtime:{id:'test',onMessage:{addListener(){}},connectNative(){
      const link={onMessage:{addListener:f=>{command=f;}},onDisconnect:{addListener:f=>{receiver=f;}},disconnect(){},postMessage(m){
        if(m.state)states.push(m.state);
        command(connected?{ok:true,stream:true}:{ok:false,error:'Agent unreachable'});
      }};return link;
    }}
  };
  const ctx=vm.createContext({chrome,Date:class extends Date{static now(){return time;}},
    importScripts(){},setTimeout,clearTimeout,setInterval:f=>{tick=f;return 1;},clearInterval(){}});
  for(const file of ['protocol','discovery','artwork','recovery','sleep-timer','search-wire','worker'])
    vm.runInContext(fs.readFileSync(__dirname+'/../extension/'+file+'.js','utf8'),ctx);
  await settle();
  return {applied,states,session,alarmAt:()=>alarmAt,
    async send(arg){command({event:'command',token:ctx.MusicProtocol.pack(rev,11,arg),sent:time});await settle();},
    async advance(ms){time+=ms;alarm({name:'music-deck-sleep'});await settle();},
    async run(){await tick();await settle();},disconnect(){connected=false;receiver();},
    async replace(id){const old=tabId;tabId=id;removed(old);await settle();},
    async disable(){enabled=false;await tick();await settle();},
    desktopAt(t){localActionAt=t;},setCapture(value){capture=value;}
  };
}
test('worker arms, publishes and consumes sleep timer once, even without the native Agent',async()=>{
  const f=await workerFixture();
  await f.send(2);
  assert.equal(f.alarmAt(),now+300000);
  assert.equal(f.states.at(-1).sleepDeadline,now+300000);
  assert.equal(f.states.at(-1).cap.sleepTimer,true);
  assert.equal(f.states.at(-1).ack.status,'ok');
  assert.equal(f.states.at(-1).rev,45);
  assert.doesNotMatch(JSON.stringify(f.states),/Profile 1|"tabId"|"startedAt"/);
  f.disconnect();
  await f.advance(300000);
  assert.equal(f.applied.length,1);
  assert.equal(f.applied[0].id,17);
  assert.equal(f.session.sleepTimer,null);
  await f.advance(1000);
  assert.equal(f.applied.length,1);
});
test('worker cancels sleep timer on replacement source, explicit cancel, opt-out and post-deadline desktop activity',async()=>{
  for(const mode of ['replacement','cancel','opt-out','desktop']){
    const f=await workerFixture();
    await f.send(2);assert.ok(f.session.sleepTimer);
    if(mode==='replacement')await f.replace(18);
    if(mode==='cancel')await f.send(1);
    if(mode==='opt-out')await f.disable();
    if(mode==='desktop')f.desktopAt(now+300001);
    await f.advance(300002);
    assert.equal(f.applied.length,0,mode);
    assert.equal(f.session.sleepTimer,null,mode);
  }
});
test('worker restores only a session-scoped timer after suspension; late wake cannot pause',async()=>{
  const record=timer.start(2,17,'Profile 1',now);
  const f=await workerFixture({sleepTimer:record},now+1000);
  assert.equal(f.alarmAt(),record.deadline);
  await f.advance(299000);assert.equal(f.applied.length,1);
  const stale=await workerFixture({sleepTimer:record},record.deadline+31000);
  assert.equal(stale.session.sleepTimer,null);
  assert.equal(stale.applied.length,0);
});
