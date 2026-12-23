importScripts('protocol.js','discovery.js','artwork.js','recovery.js','sleep-timer.js','search-wire.js');
const HOST='com.phoneboxcommunity.musicdeck';
const MUSIC='https://music.youtube.com/',YOUTUBE='https://www.youtube.com/';
let switchAvailable=false;
const providerKind=sample=>sample?.provider==='YouTube'?'YouTube':'YouTube Music';
const tabKind=tab=>tab.url?.startsWith(YOUTUBE)?'YouTube':'YouTube Music';
async function youtubeAllowed(){
  try{const c=await chrome.storage.local.get(['enabled','youtubeWeb']);return c.enabled===true&&c.youtubeWeb===true&&!!chrome.permissions&&await chrome.permissions.contains({origins:[YOUTUBE+'*']});}
  catch{return false;}
}
let link=null, request=null,tickBusy=false,timer=null,lastSent=0,lastCore='',lastStatus='';
let queued=null, source=null, resume=null, starting=false, lastWake=0, controllerAck=null;
let reloadPending=false, rescan=false, tabGeneration=0;
let desktopVersion='';
let musicTabs=new Set(),searchSession=null,searchAck=null;
// Preserve only tab affinity across MV3 worker suspension in the same Chrome
// session. Never store track titles, history, URLs, player commands or cookies.
let lastAffinity='',affinityWrites=Promise.resolve();
function saveAffinity(){
  const value=MusicPlayers.snapshot(),key=JSON.stringify(value);
  if(key===lastAffinity)return affinityWrites;
  lastAffinity=key;
  affinityWrites=affinityWrites.then(()=>chrome.storage.session.set({playerAffinity:value}))
    .catch(()=>{if(lastAffinity===key)lastAffinity='';});
  return affinityWrites;
}
async function restoreAffinity(){
  try{const {playerAffinity}=await chrome.storage.session.get('playerAffinity');MusicPlayers.restore(playerAffinity);lastAffinity=JSON.stringify(MusicPlayers.snapshot());}catch{}
}
async function clearAffinity(){MusicPlayers.forget();lastAffinity='';await saveAffinity();}
// Explicitly opted-in, one local record. Storage writes are serialized with
// configuration changes; a saved record is never a way to select a source.
let checkpointGeneration=0,checkpointWrites=Promise.resolve();
const workerStarted=Date.now();
const checkpointEnabled=c=>c.enabled===true&&c.launch!==false&&c.restorePosition===true;
async function rememberCheckpoint(sample,onePlayer,config,generation,epoch){
  if(!config.resumeCheckpoint&&!checkpointEnabled(config))return;
  const profile=config.profile||'',now=Date.now(),old=config.resumeCheckpoint;
  let next=null;
  if(checkpointEnabled(config)){
    if(onePlayer)next=MusicRecovery.checkpoint(sample,profile,now);
    if(next){
      if(MusicRecovery.valid(old,profile,now)&&old.video===next.video&&old.entry===next.entry&&
         ((now-old.savedAt<5000&&Math.abs(old.position-next.position)<5)||
          (now-old.savedAt<60000&&Math.abs(old.position-next.position)<0.1)))return;
    }else if(MusicRecovery.valid(old,profile,now)){
      // Preserve a closed player, a transient loading capture, or the
      // site's newly restored paused start while the native cold Resume
      // exchange is pending. Never preserve across a known new identity.
      if(!sample||sample.state==='offline'||(onePlayer&&sample.state==='waiting'&&!sample.signedOut))return;
      const id=sample.recoveryIdentity;
      if(onePlayer&&!id&&now-workerStarted<30000&&!sample.signedOut)return;
      if(onePlayer&&id?.video===old.video&&id?.entry===old.entry&&
         sample.playback==='paused'&&sample.position<=2&&
         sample.localActionAt<=old.savedAt&&now-workerStarted<30000)return;
    }
  }
  if(!next&&!old)return;
  checkpointWrites=checkpointWrites.catch(()=>{}).then(async()=>{
    const latest=await chrome.storage.local.get(['enabled','launch','restorePosition','profile','resumeCheckpoint']);
    if(resume||queued||epoch!==checkpointGeneration||generation!==tabGeneration||
       (latest.profile||'')!==profile||latest.resumeCheckpoint?.savedAt!==old?.savedAt)return;
    if(next&&!checkpointEnabled(latest))return;
    await chrome.storage.local.set({resumeCheckpoint:next});
  }).catch(()=>{});
  await checkpointWrites;
}
// Sleep timer data is scoped to this Chrome session, not persisted on disk.
const SLEEP_ALARM='music-deck-sleep';
let sleepRecord=null,sleepLoaded=false,sleepEpoch=0;
async function loadSleep(){
  if(sleepLoaded)return;
  sleepLoaded=true;
  if(!chrome.alarms||!chrome.storage.session.get)return;
  try{
    const {sleepTimer}=await chrome.storage.session.get('sleepTimer');
    if(MusicSleepTimer.valid(sleepTimer)){
      sleepRecord=sleepTimer;
      await chrome.alarms.create(SLEEP_ALARM,{when:sleepRecord.deadline});
    }
  }catch{sleepRecord=null;}
}
async function setSleep(record){
  sleepEpoch++;
  sleepRecord=null;
  // Remove existing state before arming; failure must not preserve an old timer.
  await chrome.storage.session.set({sleepTimer:null});
  await chrome.alarms.clear(SLEEP_ALARM);
  if(record){
    await chrome.storage.session.set({sleepTimer:record});
    try{await chrome.alarms.create(SLEEP_ALARM,{when:record.deadline});}
    catch(e){await chrome.storage.session.set({sleepTimer:null});throw e;}
    sleepRecord=record;
  }
  lastSent=0;
}
function timerState(sample,tabId){
  return {...sample,cap:{...sample.cap,switchProvider:switchAvailable&&Number.isInteger(tabId),sleepTimer:!!chrome.alarms&&Number.isInteger(tabId)&&sample.cap?.play===true},
    sleepDeadline:sleepRecord&&sleepRecord.tabId===tabId?sleepRecord.deadline:0};
}
async function checkSleep(config,tabs,tab){
  if(!sleepRecord)return;
  const record=sleepRecord, now=Date.now(), generation=tabGeneration;
  const decision=MusicSleepTimer.decide(record,{profile:config.profile||'',enabled:config.enabled===true,
    tabId:tab?.id,sample:tab?.sample,now,stillOpen:tabs.some(t=>t.id===record.tabId)});
  if(decision==='pending'||decision==='wait')return;
  // Consume before performing an operation. A suspended or disconnected
  // worker must never retry a potentially completed pause.
  await setSleep(null);
  if(decision!=='pause'||generation!==tabGeneration||queued||resume)return;
  const epoch=sleepEpoch;
  const current=await chrome.storage.local.get(['enabled','port','profile']);
  if(current.enabled!==true||(current.profile||'')!==record.profile||
    checkedPort(current.port)!==checkedPort(config.port)||epoch!==sleepEpoch)return;
  const live=await tabsNow();
  if(tabKey(live)!==tabKey(tabs)||generation!==tabGeneration||queued||resume)return;
  const selected=await discover(live);
  if(epoch!==sleepEpoch||generation!==tabGeneration||queued||resume||
    MusicSleepTimer.decide(record,{profile:current.profile||'',enabled:true,tabId:selected?.id,
      sample:selected?.sample,now:Date.now(),stillOpen:true})!=='pause')return;
  // The content listener rechecks the actual capture and pauses only the
  // current video. No toggle and no retry on loss of confirmation.
  await Promise.race([chrome.tabs.sendMessage(record.tabId,{type:'sleepPause',rev:selected.sample.rev,
    deadline:record.deadline,profile:record.profile,port:checkedPort(config.port)},{frameId:0}).catch(()=>false),sleep(3000)]);
  lastSent=0;
}
chrome.alarms?.onAlarm.addListener(alarm=>{if(alarm.name===SLEEP_ALARM){rescan=true;void tick();}});
// Default-off recent songs are session-only, scoped to one configured
// profile. Persist no timestamps or background listening data.
let recentLoaded=false,recentEnabled=false,recentProfile='',recent=[],recentRev=MusicProtocol.version();
let recentWrites=Promise.resolve(),recentEpoch=0;
const videoId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{11}$/.test(value);
async function configureRecent(config){
  const enabled=config.enabled===true&&config.recentHistory===true,profile=config.profile||'';
  if(recentLoaded&&enabled===recentEnabled&&profile===recentProfile)return;
  const first=!recentLoaded,generation=++recentEpoch;recentLoaded=true;recentEnabled=enabled;recentProfile=profile;
  recent=[];recentRev=MusicProtocol.version();
  if(!chrome.storage.session.get||!chrome.storage.session.set)return;
  if(first&&enabled){
    try{
      const {recentSongs}=await chrome.storage.session.get('recentSongs');
      if(generation!==recentEpoch)return;
      if(recentSongs?.profile===profile&&Array.isArray(recentSongs.rows))
        recent=recentSongs.rows.filter(r=>videoId(r?.video)&&typeof r.title==='string'&&typeof r.artist==='string').slice(0,12)
          .map(r=>({video:r.video,title:MusicProtocol.clean(r.title),artist:MusicProtocol.clean(r.artist)})).filter(r=>r.title);
    }catch{}
  }
  await saveRecent();
}
function saveRecent(){
  const value=recentEnabled?{profile:recentProfile,rows:recent.map(r=>({...r}))}:null;
  recentWrites=recentWrites.catch(()=>{}).then(()=>chrome.storage.session.set({recentSongs:value})).catch(()=>{});
  return recentWrites;
}
async function rememberRecent(sample,tab){
  if(!recentEnabled||providerKind(sample)!=='YouTube Music'||!Number.isInteger(tab)||musicTabs.size!==1||sample.playback!=='playing'||sample.clockSource==='pending'||
     !Number.isFinite(sample.position)||sample.position<2||!videoId(sample.currentVideo)||!sample.track?.title)return;
  if(recent[0]?.video===sample.currentVideo)return;
  const row={video:sample.currentVideo,title:MusicProtocol.clean(sample.track.title),artist:MusicProtocol.clean(sample.track.artist)};
  if(!row.title)return;
  recent=[row,...recent.filter(r=>r.video!==row.video)].slice(0,12);
  recentRev=MusicProtocol.version();await saveRecent();
}
function recentView(sample,tab){
  const supported=recentEnabled&&providerKind(sample)==='YouTube Music'&&Number.isInteger(tab)&&musicTabs.size===1;
  return {...sample,cap:{...sample.cap,recent:supported},
    recentRev:supported?recentRev:0,recentTracks:supported?recent.map(({title,artist})=>({title,artist})):[]};
}
let missingSince=null;
let lastClock=null;
// Slow failed background exchanges, not live commands or manual setup checks.
// Use a short capped delay so restarting the Agent recovers without user action.
let retryAt=0,retryFailures=0;
const MAX_RETRY_DELAY=8000;
function resetRetry(){retryAt=0;retryFailures=0;}
function scheduleRetry(){
  const delay=Math.min(MAX_RETRY_DELAY,2000*2**Math.min(retryFailures++,2));
  retryAt=Date.now()+delay;
  return delay;
}
function retryWaiting(){
  const remaining=retryAt-Date.now();
  // A backwards wall-clock adjustment must not strand the player indefinitely.
  return remaining>0&&remaining<=MAX_RETRY_DELAY;
}
let launchUntil=0;
// The bridge may be the part that failed. Keep a short independent history
// across extension reloads, without player data or raw exception messages.
let logWrites=Promise.resolve(),lastFailure='',lastFailureAt=0,activeTrace=null,mediaSequence=0;
function trace(event,reason,token,context=activeTrace){
  if(MusicSearchWire.isTransfer(MusicProtocol.unpack(context?.token??token)))return;
  if(!chrome.storage.local.set)return;
  const now=Date.now();
  if(reason&&!token&&!context){
    if(lastFailure===reason&&now-lastFailureAt<30000)return;
    lastFailure=reason;lastFailureAt=now;
  }
  const entry={time:new Date(now).toISOString(),version:chrome.runtime.getManifest?.().version,event:'chrome.'+event};
  if(reason)entry.reason=reason;
  const cmd=MusicProtocol.unpack(context?.token??token);
  if(cmd){
    entry.command=Object.keys(MusicProtocol.OP).find(name=>MusicProtocol.OP[name]===cmd.op)?.toLowerCase();
    if(cmd.op===MusicProtocol.OP.PLAYBACK)entry.command=cmd.arg?'play':'pause';
    entry.revision=cmd.rev;
  }
  if(context){
    entry.traceId=context.id;
    entry.elapsedMs=Math.max(0,now-context.sent);
    if(context.attempt)entry.attempt=context.attempt;
    if(context.step)entry.step=context.step;
    if(['discard','resume.end','result'].includes(event))context.finished=true;
  }
  logWrites=logWrites.then(async()=>{
    const {deckLog}=await chrome.storage.local.get('deckLog');
    const next=Array.isArray(deckLog)?deckLog.slice(-299):[];
    next.push(entry);
    await chrome.storage.local.set({deckLog:next});
  }).catch(()=>{}); // Logging must never prevent a player command.
}
function commandTrace({token,sent}){
  return {token,sent,id:MusicProtocol.unpack(token)?.rev+'-'+sent,attempt:0,step:'receive'};
}
function discard(event,reason){
  if(event)trace('discard',reason,event.token,commandTrace(event));
}
// tick serializes command execution. Capture the original request even when
// Resume creates new internal play commands against a different revision.
async function execute(event,run){
  if(MusicSearchWire.isTransfer(MusicProtocol.unpack(event.token)))return run();
  const context=commandTrace(event);
  activeTrace=context;
  trace('request',null,event.token);
  try{await run();}
  catch(error){
    trace('result',failureCode(error?.message),event.token);
    throw error;
  }finally{
    if(!context.finished)trace('result','cancelled',event.token);
    activeTrace=null;
  }
}
function failureCode(message){
  const text=String(message||'');
  if(/native messaging host not found|host.*not registered/i.test(text))return 'bridge_missing';
  if(/start PhoneBox|unreachable/i.test(text))return 'agent_unreachable';
  if(/bridge did not respond/i.test(text))return 'bridge_timeout';
  if(/unable to start YouTube Music|Chrome installation/i.test(text))return 'launch_failed';
  if(/not started yet|playback did not start/i.test(text))return 'playback_not_started';
  if(/cannot be selected|cannot be removed|cannot be reordered/i.test(text))return 'queue_action_unavailable';
  if(/identical player IDs/i.test(text))return 'duplicate_tracks';
  if(/did not accept remote drag/i.test(text))return 'reorder_failed';
  if(/disconnect|native host|bridge/i.test(text))return 'bridge_disconnected';
  if(/sign in/i.test(text))return 'signed_out';
  if(/interrupted|aborterror/i.test(text))return 'play_interrupted';
  if(/not supported|notsupported|no supported source/i.test(text))return 'unsupported_media';
  if(/user didn.t interact|user gesture|not allowed/i.test(text))return 'autoplay_blocked';
  if(/no track change/i.test(text))return 'track_unchanged';
  if(/waiting for the player/i.test(text))return 'player_loading';
  if(/control unavailable/i.test(text))return 'control_missing';
  if(/controlled on the computer/i.test(text))return 'desktop_interaction';
  if(/another Chrome profile/i.test(text))return 'profile_conflict';
  if(/choose which player/i.test(text))return 'multiple_players';
  if(/player changed|queue changed|refresh and try/i.test(text))return 'stale_command';
  if(/could not resume|notallowed/i.test(text))return 'autoplay_blocked';
  if(/not start|not confirm|timeout/i.test(text))return 'unconfirmed';
  if(/resumable|start a track/i.test(text))return 'no_track';
  if(/queue|menu/i.test(text))return 'queue_unavailable';
  if(/unavailable|closed/i.test(text))return 'player_unavailable';
  return 'failed';
}
function reloadWhenIdle(){
  if(!reloadPending||tickBusy||request||starting||queued||resume)return;
  reloadPending=false;
  chrome.runtime.reload();
}
function forgetSource(){searchSession=null;searchAck=null;discard(queued,'source_lost');discard(resume,'source_lost');queued=null;source=null;resume=null;lastSent=0;controllerAck=null;missingSince=null;}
function drop() {
  forgetSource();
  if (link){const old=link;link=null;old.disconnect();}
  if(request){request.reject(Error('Bridge disconnected.'));request=null;}
}
function native(value,timeoutMs=6500) {
  if(request)return Promise.reject(Error('Bridge busy.'));
  if(!link){
    link=chrome.runtime.connectNative(HOST);
    const active=link;
    active.onMessage.addListener(result=>{
      if(link!==active)return;
      // An unsolicited command must never resolve a concurrent publish/exchange.
      if(result?.event){
        if(result.event==='installed'){
          if(typeof result.version==='string'&&/^\d{1,5}(?:\.\d{1,5}){1,3}$/.test(result.version)){
            reloadPending=true;
            reloadWhenIdle();
          }
          return;
        }
        if(result.event==='command'&&MusicProtocol.unpack(result.token)?.op===MusicProtocol.OP.RESUME){
          if(!starting&&!resume&&result.token!==lastWake&&Number.isSafeInteger(result.sent)){
            resume=result;
            void tick();
          }else discard(result,'duplicate');
          return;
        }
        if(result.event==='command' && source && MusicProtocol.unpack(result.token) &&
           Number.isSafeInteger(result.sent) && !queued){
          queued={...result,source};
          void tick();
        }else if(result.event==='command'&&MusicProtocol.unpack(result.token))discard(result,queued?'busy':'no_player');
        return;
      }
      if(request){const q=request;request=null;q.resolve(result);}
    });
    active.onDisconnect.addListener(()=>{
      const error=chrome.runtime.lastError?.message || 'Local bridge disconnected.';
      if(link!==active)return;link=null;forgetSource();
      trace('disconnect',failureCode(error));
      if(request){const q=request;request=null;q.reject(Error(error));}
    });
  }
  return new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>{if(request){trace('bridge','timeout');drop();reject(Error('The local bridge did not respond.'));}},timeoutMs);
    request={resolve(v){clearTimeout(timeout);resolve(v);},reject(e){clearTimeout(timeout);reject(e);}};
    try{link.postMessage(value);}catch(e){const q=request;request=null;q.reject(e);drop();}
  });
}
function checkedPort(port){return Number.isInteger(port)&&port>=1024&&port<=65535?port:8765;}
async function report(text){
  if(lastStatus===text)return;lastStatus=text;
  await chrome.storage.session.set({bridgeStatus:text,desktopVersion});
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function tabsNow(onlyMusic=false){
  const music=await chrome.tabs.query({url:MUSIC+'*'});
  if(music.length)launchUntil=0;
  if(onlyMusic)return music;
  const videos=await youtubeAllowed()?await chrome.tabs.query({url:YOUTUBE+'watch*'}):[];
  const tabs=[...music,...videos.filter(t=>!music.some(m=>m.id===t.id))];
  musicTabs=new Set(tabs.map(tab=>tab.id));
  return tabs;
}
chrome.permissions?.onRemoved?.addListener(({origins})=>{
  if(origins?.includes(YOUTUBE+'*')){
    tabGeneration++;switchAvailable=false;forgetSource();rescan=true;
    void chrome.storage.local.set({youtubeWeb:false}).then(()=>tick());
  }
});
// During navigation Chrome can expose a pending URL before a music URL
// matches the regular query. Only check loading tabs immediately before launch.
async function openingMusic(){
  const loading=await chrome.tabs.query({status:'loading'});
  return loading.some(t=>t.pendingUrl?.startsWith(MUSIC)||t.url?.startsWith(MUSIC));
}
// A PWA close is also a tab removal. Invalidate any capture still in flight
// and rescan immediately, including when another music window survives.
chrome.tabs.onRemoved?.addListener(id=>{
  if(!timer||!musicTabs.delete(id))return;
  tabGeneration++;
  MusicPlayers.forget(id);void saveAffinity();
  forgetSource();
  rescan=true;
  void tick();
});
const tabKey=tabs=>tabs.map(t=>t.id).sort((a,b)=>a-b).join(',');
const reconnecting=new Set();
function reconnect(tab){
  // Reloading an unpacked extension invalidates listeners in already open pages.
  // Reattach the packaged top-frame listener without reloading the user's queue.
  if(!chrome.scripting||tab.status!=='complete'||tab.discarded||!(tab.url?.startsWith(MUSIC)||tab.url?.startsWith(YOUTUBE+'watch?'))||
     reconnecting.has(tab.id))return;
  reconnecting.add(tab.id);
  const target={tabId:tab.id,frameIds:[0]};
  const external=tabKind(tab)==='YouTube';
  void chrome.scripting.executeScript({target,world:'MAIN',files:[external?'youtube-page.js':'queue-page.js']})
    .catch(()=>{}).then(()=>chrome.scripting.executeScript({
    target,
    files:external?['protocol.js','youtube-provider.js','player-adapters.js','content.js']:['protocol.js','recovery.js','provider.js','player-adapters.js','content.js']
  })).catch(()=>{}).finally(()=>setTimeout(()=>reconnecting.delete(tab.id),15000));
}
async function discover(tabs){
  const players=await Promise.all(tabs.map(async tab=>{
    const sample=await chrome.tabs.sendMessage(tab.id,{type:'capture'},{frameId:0}).catch(()=>null);
    if(!sample)reconnect(tab);
    return {id:tab.id,lastAccessed:tab.lastAccessed,
      sample:sample?.schema===2&&MusicProtocol.pack(sample.rev,1)!==null&&providerKind(sample)===tabKind(tab)?sample:null};
  }));
  const selected=MusicPlayers.choose(players);
  switchAvailable=new Set(players.filter(t=>t.sample?.track?.title).map(t=>providerKind(t.sample))).size>1;
  await saveAffinity();return selected;
}
async function publish(sample,port,tabId){
  if(providerKind(sample)==='YouTube')sample={...sample,canWake:false};
  const op=MusicProtocol.unpack(sample.ack?.token)?.op;
  if(op===MusicProtocol.OP.PLAYER&&(MusicProtocol.unpack(sample.ack?.token).arg<16||MusicProtocol.unpack(sample.ack?.token).arg>=30)||op===MusicProtocol.OP.RESUME||(op===MusicProtocol.OP.REFRESH&&MusicProtocol.unpack(sample.ack?.token).arg>0&&MusicProtocol.unpack(sample.ack?.token).arg<=8))
    controllerAck={ack:sample.ack,until:Date.now()+17000};
  MusicArtwork.fillMissing(tabId,sample);
  if(activeTrace)activeTrace.step='publish';
  const reply=await native({op:'publish',port,state:MusicArtwork.project(recentView(timerState(sample,tabId),tabId)),commandSent:activeTrace?.sent,commandToken:activeTrace?.token});
  if(!reply?.ok)throw Error(reply?.error||'Could not return command result.');
  if(activeTrace&&sample.ack?.token===activeTrace.token)
    trace('result',sample.ack.status==='ok'?null:failureCode(sample.ack.detail),activeTrace.token);
  lastSent=0;
}
async function applyTo(tabId,token,resume=false){
  const context=activeTrace;
  if(context){
    context.step='player';
    context.attempt++;
    trace('attempt',null,token,context);
  }
  const result=await chrome.tabs.sendMessage(tabId,{type:'apply',token,resume},{frameId:0}).catch(()=>null);
  if(!context?.finished)trace('apply',result?.ack?.token!==token?'no_reply':result.ack.status==='ok'?null:failureCode(result.ack.detail),token,context);
  if(result?.ack?.status==='ok'){MusicPlayers.remember(tabId);await saveAffinity();}
  return result;
}
async function dispatchSearch(token,target,sent){
  const frame=MusicSearchWire.classify(token);
  if(!frame||!target||!Number.isInteger(target.tabId))return;
  const age=Date.now()-sent;
  const live=await tabsNow(),current=await discover(live);
  const config=await chrome.storage.local.get(['enabled','port','profile']);
  if(config.enabled!==true||age< -50||age>=7000||!link||source!==target||
     tabKey(live)!==target.key||current?.id!==target.tabId||checkedPort(config.port)!==target.port)return;
  const sample=current.sample;
  const acknowledge=async(status,tag,seq,updated=sample,client)=>{
    searchAck={value:{status,tag,...(Number.isInteger(seq)?{seq}:{}),...(Number.isInteger(client)?{client}:{})},until:Date.now()+30000};
    await publish({...updated,ack:null,searchTransfer:searchAck.value},target.port,target.tabId);
  };
  if(frame.type==='begin'){
    if(frame.rev!==sample.rev||sample.cap?.catalogSearch!==true)return;
    // A begin from another panel cannot take over a still-live transaction.
    if(searchSession&&Date.now()<searchSession.expires)return;
    const tag=1+crypto.getRandomValues(new Uint32Array(1))[0]%MusicSearchWire.MAX_TAG;
    searchSession={...MusicSearchWire.session(tag,Date.now(),target),rev:sample.rev,desktopActionAt:sample.localActionAt??0,
      profile:config.profile||''};
    await acknowledge('ready',tag,undefined,sample,frame.client);return;
  }
  const r=searchSession;
  if(!r||frame.tag!==r.tag)return;
  if(sample.rev!==r.rev||(sample.localActionAt??0)!==r.desktopActionAt||(config.profile||'')!==r.profile){
    searchSession=null;await acknowledge('cancelled',r.tag);return;
  }
  const result=MusicSearchWire.accept(r,frame,Date.now(),target);
  if(result.status==='received'){await acknowledge('received',r.tag,result.seq);return;}
  searchSession=null;
  if(result.status!=='complete'){await acknowledge('cancelled',r.tag);return;}
  const epoch=tabGeneration;
  const options=await chrome.storage.local.get(['enabled','port','profile']);
  if(source!==target||epoch!==tabGeneration||options.enabled!==true||checkedPort(options.port)!==target.port||(options.profile||'')!==r.profile||Date.now()>=r.expires)return;
  // The plaintext exists only in this invocation and the selected content
  // script. Do not include it in a native message, diagnostics or storage.
  const updated=await Promise.race([chrome.tabs.sendMessage(target.tabId,{type:'searchCatalog',query:result.query,
    rev:r.rev,desktopActionAt:r.desktopActionAt},{frameId:0}).catch(()=>null),sleep(5000)]);
  if(source!==target||epoch!==tabGeneration)return;
  await acknowledge(updated?.schema===2?'complete':'error',r.tag,undefined,updated?.schema===2?updated:sample);
}
async function replayRecent(token,target,sent,cmd,live,config){
  const index=cmd.arg-30,record=recent[index],identity=target.tabId;
  if(target.provider==='YouTube'||!recentEnabled||config.recentHistory!==true||cmd.rev!==recentRev||!record||!videoId(record.video)||
     live.length!==1||live[0].id!==identity||!chrome.tabs.update)return;
  const current=await discover(live);
  if(current?.id!==identity||current.sample.localActionAt>sent)return;
  const original=link,deadline=sent+15000;
  const allowed=async()=>{
    const c=await chrome.storage.local.get(['enabled','port','profile','recentHistory']);
    return link===original&&source===target&&recentEnabled&&c.enabled===true&&c.recentHistory===true&&
      checkedPort(c.port)===target.port&&(c.profile||'')===recentProfile&&Date.now()<deadline;
  };
  let sample=current.sample,attempted=false,previous=null;
  try{
    if(!await allowed())return;
    // Explicit phone confirmation opens the exact locally recorded video in
    // the current tab only. No URL or identifier from the panel is trusted.
    await chrome.tabs.update(identity,{url:MUSIC+'watch?v='+record.video});
    while(await allowed()){
      const tabs=await tabsNow();
      if(tabs.length!==1||tabs[0].id!==identity)return;
      const found=await discover(tabs);sample=found?.sample||sample;
      if(sample.localActionAt>sent)return;
      if(found?.sample.currentVideo===record.video&&sample.clockSource!=='pending'&&
        (current.sample.currentVideo!==record.video||sample.trackSerial!==current.sample.trackSerial||sample.rev!==current.sample.rev&&sample.position<=2)){
        if(sample.playback==='playing'&&Number.isFinite(sample.position)){
          if(previous!==null&&sample.position>previous+.1){
            await publish({...sample,ack:{token,status:'ok',detail:'Playing'}},target.port,identity);return;
          }
          previous=sample.position;
        }else if(sample.playback==='paused'&&!attempted&&sample.cap?.play===true){
          attempted=true;
          await Promise.race([applyTo(identity,MusicProtocol.pack(sample.rev,MusicProtocol.OP.PLAYBACK,1)),sleep(3000)]);
        }
      }
      await sleep(300);
    }
  }catch{}
  const latest=await chrome.storage.local.get(['enabled','port','profile','recentHistory']);
  if(link===original&&source===target&&recentEnabled&&latest.enabled===true&&latest.recentHistory===true&&checkedPort(latest.port)===target.port&&(latest.profile||'')===recentProfile)await publish({...sample,ack:{token,status:'error',detail:'Playback not confirmed. Check YouTube Music on your PC.'}},target.port,identity);
}
async function dispatch(token,target,sent=Date.now()){
  const cmd=MusicProtocol.unpack(token);
  if(!cmd||!target)return;
  if(MusicSearchWire.isTransfer(cmd))return dispatchSearch(token,target,sent);
  searchSession=null;searchAck=null;
  controllerAck=null;
  const live=await tabsNow();
  if(tabKey(live)!==target.key)return trace('discard','players_changed',token);
  const current=live.length>1?await discover(live):null;
  const config=await chrome.storage.local.get(['enabled','port','profile','recentHistory']);
  const age=Date.now()-sent;
  if(config.enabled!==true||checkedPort(config.port)!==target.port||age< -50||age>=7000||!link)
    return trace('discard',age< -50||age>=7000?'expired':'connection_changed',token);
  if(cmd.op===MusicProtocol.OP.PLAYER&&cmd.arg===42){
    const fresh=current||await discover(live);
    if(!switchAvailable||fresh?.sample.rev!==cmd.rev||fresh.id!==target.tabId)return;
    MusicPlayers.clearSelection();await saveAffinity();
    const choice=await discover(live);
    if(!choice?.choices)return;
    source={tabId:undefined,port:target.port,key:target.key,provider:null};
    await publish({...choice.sample,ack:{token,status:'ok'}},target.port);return;
  }
  if(cmd.op===MusicProtocol.OP.PLAYER&&cmd.arg>=30)return replayRecent(token,target,sent,cmd,live,config);
  if(cmd.op===MusicProtocol.OP.PLAYER&&cmd.arg<16){
    if(!current?.choices||cmd.rev!==current.sample.rev)return trace('discard','stale_player',token);
    const player=MusicPlayers.select(current,cmd.arg);
    if(player){await saveAffinity();source={tabId:player.id,port:target.port,key:target.key,provider:providerKind(player.sample)};await publish({...player.sample,ack:{token,status:'ok'}},target.port,player.id);}
    return;
  }
  if(!Number.isInteger(target.tabId)||(live.length>1&&current?.id!==target.tabId)||tabKind(live.find(t=>t.id===target.tabId)||{})!==target.provider)return trace('discard','ambiguous_player',token);
  if(cmd.op===MusicProtocol.OP.REFRESH&&cmd.arg>0&&cmd.arg<=8){
    const fresh=current||await discover(live),sample=fresh?.sample;
    if(!chrome.alarms||fresh?.id!==target.tabId||sample?.rev!==cmd.rev||sample.cap?.play!==true)
      return trace('discard','stale_player',token);
    const record=cmd.arg===1?null:MusicSleepTimer.start(cmd.arg,target.tabId,config.profile||'',Date.now());
    if(cmd.arg!==1&&!record)return;
    const epoch=sleepEpoch,generation=tabGeneration;
    const latest=await chrome.storage.local.get(['enabled','port','profile']);
    if(epoch!==sleepEpoch||generation!==tabGeneration||source!==target||latest.enabled!==true||
      checkedPort(latest.port)!==target.port||(latest.profile||'')!==(config.profile||''))return;
    const rotated=await applyTo(target.tabId,MusicProtocol.pack(cmd.rev,MusicProtocol.OP.REFRESH,0));
    if(rotated?.ack?.status!=='ok'||rotated.rev===cmd.rev||epoch!==sleepEpoch||generation!==tabGeneration||source!==target)return;
    let detail='';
    try{await setSleep(record);}catch{detail='Sleep timer could not be saved.';}
    await publish({...rotated,ack:{token,status:detail?'error':'ok',detail}},target.port,target.tabId);
    return;
  }
  if(target.provider==='YouTube'&&!await youtubeAllowed())return;
  const updated=await applyTo(target.tabId,token);
  if(updated?.schema===2&&source===target)await publish(updated,target.port,target.tabId);
  else trace('discard',updated?'source_changed':'no_reply',token);
}

async function resumePlayer(event){
  const {token,sent,cold}=event;
  const deadline=sent+15000;
  if(token===lastWake||Date.now()>=deadline||sent>Date.now()+50)return trace('discard',token===lastWake?'duplicate':'expired',token);
  trace(cold?'resume.cold':'resume.start',null,token);
  starting=true;lastWake=token;controllerAck=null;
  const original=link;
  let port=8765;
  const pending=notice=>({schema:2,state:'starting',observedAt:Date.now(),rows:[],notice});
  const allowed=async()=>{
    const now=await chrome.storage.local.get(['enabled','port','launch']);
    return link===original&&!!link&&now.enabled===true&&now.launch!==false&&checkedPort(now.port)===port;
  };
  let last=null,previousWindows=null,restore=null,attempted=null,baseline=null,createdTab=null;
  let pausedKey='',pausedSince=0,attempts=0,retryAt=0,attemptKey='',blocked=false,tryVideo=false;
  let resumedIdentity=null;
  function rememberSize(win,tabId){
    if(!win||!['normal','maximized'].includes(win.state))return;
    restore={windowId:win.id,tabId,state:win.state,width:win.width,height:win.height};
  }
  async function prepareWindow(tab,sample,show){
    if(!tab||restore||!chrome.windows||!await allowed())return;
    const id=tab.windowId;
    // Don't activate an unrelated tab or change the user's normal browsing window.
    if(show&&createdTab===tab.id && !tab.active && sample.hidden){
      const win=await chrome.windows.create({tabId:tab.id,type:'popup',focused:false}).catch(()=>null);
      rememberSize(win,tab.id);
      return;
    }
    if(!tab.active||!Number.isInteger(id))return;
    const win=await chrome.windows.get(id,{populate:true}).catch(()=>null);
    if(!win||win.tabs?.length!==1||win.tabs[0].id!==tab.id)return;
    const launched=cold||createdTab===tab.id||(previousWindows&&!previousWindows.has(id));
    if(!sample.standalone&&win.type!=='app'&&!(launched&&win.type==='popup'))return;
    if(win.state==='minimized'){
      if(!show)return;
      const shown=await chrome.windows.update(id,{state:'normal',focused:false}).catch(()=>null);
      if(!shown)return;
      // Windows may restore the app to its previous maximized bounds.
      rememberSize(await chrome.windows.get(id).catch(()=>shown),tab.id);
    }else if(launched)rememberSize(win,tab.id);
  }
  async function putBack(){
    if(!restore)return;
    const {windowId,tabId}=restore;
    const win=await chrome.windows.get(windowId,{populate:true}).catch(()=>null);
    if(!win||win.focused||win.state!==restore.state||win.width!==restore.width||win.height!==restore.height||
       win.tabs?.length!==1||win.tabs[0].id!==tabId)return;
    if((await tabsNow(true)).some(t=>t.id===tabId&&t.windowId===windowId))
      await chrome.windows.update(windowId,{state:'minimized'}).catch(()=>{});
  }
  async function finish(detail,sample=last?.sample){
    if(!await allowed())return;
    activeTrace.step='confirm';
    trace('resume.end',detail?failureCode(detail):null,token);
    await publish({...(sample||{schema:2,state:'offline',rows:[]}),observedAt:Date.now(),canWake:true,
      ack:{token,status:detail?'error':'ok',detail:detail||'Playing'}},port,last?.id);
  }
  try{
    port=checkedPort((await chrome.storage.local.get('port')).port);
    if(!await allowed())return;
    let tabs=await tabsNow(true);
    if(cold&&!tabs.length)launchUntil=sent+45000;
    if(tabs.length===1&&tabs[0].discarded&&await allowed())
      await chrome.tabs.reload(tabs[0].id);
    if(!tabs.length&&!cold&&Date.now()>=launchUntil){
      await publish(pending('Starting YouTube Music…'),port);
      const windows=await chrome.windows?.getAll?.({populate:false});
      tabs=await tabsNow(true);
      if(!tabs.length&&await allowed()&&!await openingMusic()){
        launchUntil=Date.now()+45000;
        activeTrace.step='launch';
        trace('launch',null,token);
        const result=await native({op:'launch',port,commandSent:sent,commandToken:token});
        if(result?.ok===false){
          launchUntil=0;
          return await finish(result.error||'Unable to start YouTube Music.');
        }
        if(result?.launched&&windows)previousWindows=new Set(windows.map(w=>w.id));
        if(result?.launched===false&&await allowed()&&!(await tabsNow(true)).length&&!await openingMusic()){
          try{createdTab=(await chrome.tabs.create({url:MUSIC,active:false}))?.id;}
          catch{
            if(!(await tabsNow(true)).length&&await allowed())
              createdTab=(await chrome.windows.create({url:MUSIC,focused:false,type:'popup'})).tabs?.[0]?.id;
          }
        }
      }
    }
    let lastPhase='';
    while(Date.now()<deadline&&await allowed()){
      tabs=await tabsNow(true);
      if(last?.id!=null&&!tabs.some(t=>t.id===last.id)){
        last=null;
        return await finish('YouTube Music was closed.');
      }
      last=await discover(tabs);
      if(last?.choices)return await finish('Choose which player to control.');
      const s=last?.sample;
      if(resumedIdentity&&(tabs.length!==1||!s||last.id!==resumedIdentity.id||s.recoveryIdentity?.video!==resumedIdentity.video||
          s.recoveryIdentity?.entry!==resumedIdentity.entry))return await finish('The restored player changed. Try Resume again.');
      if(s?.localActionAt>=sent){
        restore=null;
        return await finish('Playback is being controlled on the computer.');
      }
      if(s){
        // A hidden Chrome player can report paused=false for minutes at 0:00.
        // Only confirm when the same track's media clock actually advances.
        // trackSerial changes on a video or queue-entry transition, even
        // when two tracks have identical display metadata. Treat transient
        // player clocks as unconfirmed; a restored position is not playback.
        const serial=Number.isSafeInteger(s.trackSerial)&&s.trackSerial>0?s.trackSerial:null;
        const key=JSON.stringify([last.id,serial,s.track?.title,s.track?.artist]);
        const playing=s.playback==='playing'&&!!s.track?.title&&s.clockSource!=='pending'&&Number.isFinite(s.position);
        if(playing&&baseline?.key===key&&s.position>baseline.position+0.1){
          MusicPlayers.remember(last.id);await saveAffinity();return await finish('');
        }
        if(playing||s.playback==='buffering')retryAt=0;
        if(!playing)baseline=null;
        else if(baseline?.key!==key||s.position<baseline.position)
          baseline={key,position:s.position};
        if(s.playback!=='paused'||!s.track?.title)pausedKey='';
        else if(pausedKey!==key){pausedKey=key;pausedSince=Date.now();}
        // A freshly opened app can have a duration before its controller is
        // ready. Expose only a dedicated music window during that transition.
        const loadedPause=s.playback==='paused'&&s.duration>0&&s.cap?.play&&attempted===null&&
          !cold&&!previousWindows&&createdTab===null&&(!s.hidden||s.position>0);
        const show=(!playing&&!loadedPause)||Date.now()-sent>1000;
        if(show||cold||previousWindows||createdTab!==null)
          await prepareWindow(tabs.find(t=>t.id===last.id),s,show);
      }else {baseline=null;pausedKey='';}
      if(s?.signedOut&&!s.track?.title)return await finish('Sign in to YouTube Music on your computer.');
      const settled=pausedKey&&Date.now()-pausedSince>=((cold||previousWindows||createdTab!==null||s?.hidden)?600:300);
      const retry=attempts===1&&retryAt>0&&Date.now()>=retryAt&&attempted===last?.id&&attemptKey===pausedKey;
      if(settled&&s?.cap?.play&&s.playback==='paused'&&(!attempts||retry)){
        if(Date.now()>=deadline||!await allowed())return;
        const check=await tabsNow(true);
        if(tabKey(check)!==tabKey(tabs))continue;
        if(check.length>1&&(await discover(check))?.id!==last.id)continue;
        // Recovery only on an explicit native cold Resume, in the one
        // exact paused player already restored by YouTube Music itself.
        if(!attempts&&!resumedIdentity&&cold&&check.length===1){
          const generation=tabGeneration,epoch=checkpointGeneration;
          const cfg=await chrome.storage.local.get(['enabled','launch','restorePosition','profile','resumeCheckpoint']);
          const saved=cfg.resumeCheckpoint;
          const target=checkpointEnabled(cfg)?MusicRecovery.target(saved,s,{profile:cfg.profile||'',
            now:Date.now(),sent,single:true,cold:true}):null;
          if(target!==null){
            const fresh=await discover(check);
            if(fresh?.id!==last.id||fresh.sample.rev!==s.rev||
              MusicRecovery.target(saved,fresh.sample,{profile:cfg.profile||'',now:Date.now(),sent,single:true,cold:true})!==target)
              continue;
            if(!await allowed()||epoch!==checkpointGeneration||generation!==tabGeneration||Date.now()>=deadline)return;
            const match=await tabsNow(true);
            if(match.length!==1||match[0].id!==last.id||generation!==tabGeneration||epoch!==checkpointGeneration)return;
            const restored=await Promise.race([chrome.tabs.sendMessage(last.id,{type:'restorePosition',rev:s.rev,
              sent,savedAt:saved.savedAt},{frameId:0}).catch(()=>false),sleep(3000)]);
            if(restored!==true)return await finish('Saved position could not be confirmed. Check your player and try again.');
            if(epoch!==checkpointGeneration||generation!==tabGeneration||!await allowed())return;
            resumedIdentity={id:last.id,video:saved.video,entry:saved.entry};
            baseline=null;pausedKey='';
            continue; // Re-capture the exact player and fresh command revision.
          }
        }
        const play=MusicProtocol.pack(s.rev,MusicProtocol.OP.PLAYBACK,1);
        attempted=last.id;attemptKey=pausedKey;attempts++;retryAt=0;
        // Content timers may be throttled while the window is hidden.
        const result=await Promise.race([applyTo(last.id,play,!tryVideo),sleep(3000)]);
        if(result===undefined)trace('timeout','player_timeout',token);
        if(attempts===1&&result?.ack?.status==='ok'&&result.playback==='paused'){
          // If the app control had no effect, allow one non-toggling play()
          // on the same still-paused track after the player has settled.
          retryAt=Date.now()+1500;tryVideo=true;
        }else if(result?.ack?.status==='error'&&result.playback==='paused'){
          const detail=result.ack.detail||'';
          if(attempts===1&&/interrupted|player changed|waiting for the player|not started yet/i.test(detail))
            retryAt=Date.now()+600;
          else blocked=true;
        }
      }
      const phase=s?'Loading your music…':'Connecting to YouTube Music…';
      if(phase!==lastPhase){await publish(pending(phase),port);lastPhase=phase;}
      await sleep(300);
    }
    await finish(blocked?'Chrome could not resume playback. Press Play once on your computer.':
      last?.sample?.track?.title?'Playback did not start. Open YouTube Music and check the player.':
      last?.sample?'No resumable track. Choose a song in YouTube Music.':'Player unavailable. Check Chrome and your Music Deck profile.');
  }catch(error){
    trace('resume.error',failureCode(error?.message),token);
    if(link===original)await finish('Unable to start YouTube Music. Check Chrome on your computer.');
  }finally{
    try{await putBack();}finally{starting=false;lastSent=0;}
  }
}
async function tick(){
  if(tickBusy)return;tickBusy=true;
  rescan=false;
  try {
    await loadSleep();
    if(searchSession&&Date.now()>=searchSession.expires)searchSession=null;
    if(searchAck&&Date.now()>=searchAck.until)searchAck=null;
    if(resume){searchSession=null;searchAck=null;}
    if(sleepRecord&&(resume||queued)&&Date.now()>=sleepRecord.deadline)
      await setSleep(null);
    if(resume){
      const event=resume;resume=null;
      await execute(event,()=>resumePlayer(event));
    }
    if(queued){
      const event=queued;queued=null;
      if(event.source===source)await execute(event,()=>dispatch(event.token,source,event.sent));
      else discard(event,'source_changed');
      return;
    }
    const epoch=checkpointGeneration;
    const config=await chrome.storage.local.get(['enabled','port','launch','profile','restorePosition','resumeCheckpoint','recentHistory']);
    if(epoch!==checkpointGeneration)return;
    await configureRecent(config);
    if(epoch!==checkpointGeneration)return;
    if(config.enabled!==true){if(sleepRecord)await setSleep(null);return;}
    if(retryWaiting()&&!sleepRecord)return;
    const port=checkedPort(config.port);
    const generation=tabGeneration;
    const tabs=await tabsNow(),key=tabKey(tabs);
    const tab=await discover(tabs);
    if(generation!==tabGeneration)return;
    const previousSleep=sleepRecord;
    if(previousSleep){await checkSleep(config,tabs,tab);if(previousSleep!==sleepRecord){rescan=true;return;}}
    if(config.enabled!==true||generation!==tabGeneration||retryWaiting())return;
    // A navigation can temporarily detach the content script or empty the
    // player bar. Retry briefly while this exact tab is still open. Do not
    // extend the last heartbeat or delay a genuine tab close.
    if(source?.key===key&&Number.isInteger(source.tabId)&&tabs.some(t=>t.id===source.tabId)&&
       (!tab||tab.id===source.tabId&&tab.sample.state==='waiting')){
      missingSince??=Date.now();
      if(Date.now()-missingSince<1600)return;
    }else missingSince=null;
    const valid=!!tab,wake=config.launch!==false;
    const sample=tab?.sample||{schema:2,rev:0,state:'offline',observedAt:Date.now(),rows:[]};
    sample.canWake=wake&&providerKind(sample)!=='YouTube';
    if(searchAck&&source?.tabId===tab?.id)sample.searchTransfer=searchAck.value;
    if(controllerAck?.until>Date.now())sample.ack=controllerAck.ack;
    if(sample.signedOut&&!sample.track?.title)sample.notice='Sign in to YouTube Music on your computer.';
    if(epoch!==checkpointGeneration)return;
    await rememberRecent(sample,tab?.id);
    if(epoch!==checkpointGeneration)return;
    MusicArtwork.fillMissing(tab?.id,sample);
    const rendered=MusicArtwork.project(recentView(timerState(sample,tab?.id),tab?.id));
    const core=JSON.stringify([key,tab?.id,wake,sample.rev,sample.state,sample.trackSerial,sample.clockSource,sample.playbackRate,sample.playback,sample.playback==='paused'?sample.position:null,sample.duration,sample.volume,sample.shuffleOn,sample.repeatMode,sample.ack,sample.art,sample.partial,MusicArtwork.version,rendered.sleepDeadline,sample.searchTransfer,sample.catalog,sample.lyricsOpen,sample.lyricLine,rendered.recentRev]);
    const moving=sample.playback==='playing'||sample.playback==='buffering';
    // Send seeks and restarts promptly even if the same song repeats.
    const jumped=moving&&lastClock&&Math.abs(sample.position-lastClock.position-
      (sample.observedAt-lastClock.at)/1000*lastClock.rate)>1.5;
    const shouldPost=Date.now()-lastSent>=(moving?2000:12000) || core!==lastCore || !!jumped;
    if(!valid || source?.tabId!==tab?.id || source?.port!==port || source?.key!==key||source?.provider!==providerKind(sample)){
      searchSession=null;searchAck=null;delete rendered.searchTransfer;
      source=valid?{tabId:tab.id,port,key,provider:providerKind(sample)}:null;
      discard(queued,'source_changed');queued=null;
    }
    const res=await native({op:'exchange',port,stream:true,active:valid,wake,profile:config.profile||'',state:shouldPost?rendered:null});
    if(!res?.ok)throw Error(res?.error || 'The bridge returned an error.');
    resetRetry();
    if(lastFailure){trace('reconnected');lastFailure='';}
    if((res.desktopVersion||'')!==desktopVersion){
      desktopVersion=res.desktopVersion||'';
      lastStatus='';
    }
    if(shouldPost){
      lastCore=core;lastSent=Date.now();
      lastClock=moving?{position:sample.position,at:sample.observedAt,rate:sample.playback==='playing'?sample.playbackRate||1:0}:null;
    }
    if(wake&&MusicProtocol.unpack(res.resume?.token)?.op===MusicProtocol.OP.RESUME&&Number.isSafeInteger(res.resume.sent))
      resume={...res.resume,cold:true};
    if(!resume&&!queued&&!MusicProtocol.unpack(res.token)&&providerKind(sample)==='YouTube Music'&&sample.state!=='multiple-sources')await rememberCheckpoint(sample,tabs.filter(t=>tabKind(t)==='YouTube Music').length===1,config,generation,epoch);
    if(valid&&MusicProtocol.unpack(res.token)){
      const event={token:res.token,sent:Date.now()};
      await execute(event,()=>dispatch(event.token,source,event.sent));
    }
    const total=rendered.rows.length;
    const supplied=(sample.rows||[]).filter(row=>row.art||(row.current&&sample.art)).length;
    const ready=rendered.rows.filter(row=>row.art||(row.current&&rendered.art)).length;
    const covers=total?' · '+supplied+' of '+total+' covers found, '+ready+' prepared':'';
    await report(sample.state==='multiple-sources'?'Choose your player in Music Deck.':valid?
      (res.stream?'Connected to PhoneBox · Live commands'+covers:'Connected · Compatibility mode. Reload the updated extension.') :
      (wake?'Standby · Tap Resume music on your phone.':'Open YouTube Music in this profile.'));
  } catch(e){
    lastSent=0;
    const delay=scheduleRetry();
    trace('exchange',failureCode(e.message));
    await report((MusicProtocol.clean(e.message,125)||'Bridge unavailable.')+' Retrying in '+delay/1000+'s.');
  }
  finally{tickBusy=false;if(rescan||resume||queued)void tick();else reloadWhenIdle();}
}
function start(){if(!timer)timer=setInterval(tick,1100);void tick();}
async function stop(oldPort){
  if(timer){clearInterval(timer);timer=null;}
  // Do not interrupt an already confirmed write mid-flight.
  for(let i=0;tickBusy&&i<85;i++)await new Promise(r=>setTimeout(r,100));
  try{await native({op:'clear',port:checkedPort(oldPort)});}catch{}
  drop();lastSent=0;lastCore='';resetRetry();MusicArtwork.clear();await clearAffinity();
}
async function configure(message) {
  const old=await chrome.storage.local.get(['enabled','port','profile','restorePosition','resumeCheckpoint','youtubeWeb']);
  const profile=message.profile||'';
  if(profile&&!/^(Default|Profile [1-9][0-9]{0,3})$/.test(profile))return {error:'Use Default or Profile 1, Profile 2, etc.'};
  if(!Number.isInteger(message.port)||message.port<1024||message.port>65535)return {error:'Invalid local port.'};
  if(message.youtubeWeb===true&&(!chrome.permissions||!await chrome.permissions.contains({origins:[YOUTUBE+'*']})))return {error:'Approve YouTube website access first.'};
  checkpointGeneration++;searchSession=null;searchAck=null;
  if((old.youtubeWeb===true)!==(message.enabled===true&&message.youtubeWeb===true)){tabGeneration++;switchAvailable=false;forgetSource();rescan=true;}
  await checkpointWrites;
  if(old.enabled&&(!message.enabled||checkedPort(old.port)!==message.port||(old.profile||'')!==profile)){
    await configureRecent({enabled:false,profile});
    await chrome.storage.local.set({enabled:false});await stop(old.port);
    if(chrome.alarms)await setSleep(null);
  }
  if(!message.enabled||(old.profile||'')!==profile)await clearAffinity();
  const recover=message.enabled===true&&message.launch!==false&&message.restorePosition===true;
  const settings={enabled:message.enabled===true,port:message.port,launch:message.launch!==false,profile,restorePosition:recover,recentHistory:message.enabled===true&&message.recentHistory===true,youtubeWeb:message.enabled===true&&message.youtubeWeb===true};
  if(!recover||(old.profile||'')!==profile||old.restorePosition!==true)settings.resumeCheckpoint=null;
  await chrome.storage.local.set(settings);await configureRecent(settings);
  trace(message.enabled===true?'controls.enabled':'controls.disabled');
  if(message.enabled===true){resetRetry();start();}
  return {};
}
async function readDiagnostics(){
  // Do not start another host, interrupt a command or enable sharing for export.
  for(let i=0;link&&(tickBusy||request)&&i<40;i++)await sleep(50);
  await logWrites;
  if(!link||tickBusy||request||reloadPending)return {partial:true};
  tickBusy=true;
  try{
    const result=await native({op:'diagnostics'});
    return result?.ok&&Array.isArray(result.entries)?{entries:result.entries}:{partial:true};
  }catch{return {partial:true};}
  finally{
    tickBusy=false;
    if(rescan||resume||queued)void tick();else reloadWhenIdle();
  }
}
async function checkSetup(message){
  const config=await chrome.storage.local.get(['enabled','port']);
  if(config.enabled!==true)return {error:'Enable PhoneBox controls and save changes before checking setup.'};
  const port=checkedPort(config.port);
  if(message.port!==port)return {error:'The saved port changed. Reopen Music Deck and check again.'};
  const repair=message.type==='repairSetup';
  if(repair&&!/^[0-9]{1,19}$/.test(message.repairVersion))return {error:'Check setup again before restoring.'};
  // Use the worker's existing connection. A second host would take ownership
  // of the live command socket and strand the current player.
  for(let i=0;(tickBusy||request)&&i<40;i++)await sleep(50);
  if(tickBusy||request||reloadPending)return {error:'Music Deck is busy. Try again in a moment.'};
  tickBusy=true;
  try{
    const op=repair?'repairSetup':'checkSetup';
    const result=await native({op,port,repairVersion:repair?message.repairVersion:undefined},repair?14000:6500);
    if(result?.error==='invalid bridge message')return {error:'Run the latest desktop installer, then reload Music Deck.'};
    if(retryFailures&&(result?.ok===true||result?.missing)){resetRetry();rescan=true;}
    return result;
  }catch{
    return {error:'Chrome could not reach the desktop bridge. Run Install, then reload Music Deck.'};
  }finally{
    tickBusy=false;
    if(rescan||resume||queued)void tick();else reloadWhenIdle();
  }
}
let settings=Promise.resolve();
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(sender.id!==chrome.runtime.id)return false;
  if(message?.type==='mediaError'&&sender.frameId===0&&sender.tab&&(sender.url?.startsWith(MUSIC)||sender.url?.startsWith(YOUTUBE+'watch?'))){
    const context=activeTrace&&source?.tabId===sender.tab.id?{...activeTrace}:
      {sent:Date.now(),id:'media-'+Date.now()+'-'+(++mediaSequence),step:'media'};
    const codes=['media_unknown','media_aborted','media_network','media_decode','media_unsupported'];
    const reason=Number.isInteger(message.code)&&codes[message.code]||codes[0];
    chrome.storage.local.get(['enabled','youtubeWeb']).then(({enabled,youtubeWeb})=>{
      if(enabled&&(sender.url?.startsWith(MUSIC)||youtubeWeb===true))trace('media.error',reason,null,context);
    });
    return false;
  }
  if(message?.type==='reload'&&sender.url===chrome.runtime.getURL('setup.html')){
    reloadPending=true;reply({pending:true});reloadWhenIdle();return false;
  }
  if(['configure','checkSetup','repairSetup','diagnostics'].includes(message?.type)&&sender.url===chrome.runtime.getURL('setup.html')){
    const p=settings.then(()=>{
      if(message.type==='diagnostics')return readDiagnostics();
      return message.type==='configure'?configure(message):checkSetup(message);
    });
    settings=p.catch(()=>{});p.then(reply,e=>reply({error:e.message}));return true;
  }
  if(message?.type==='wake'&&sender.frameId===0&&sender.tab&&(sender.url?.startsWith(MUSIC)||sender.url?.startsWith(YOUTUBE+'watch?'))){
    chrome.storage.local.get(['enabled','youtubeWeb']).then(({enabled,youtubeWeb})=>{if(enabled&&(sender.url?.startsWith(MUSIC)||youtubeWeb===true)) start();});
  }
  return false;
});
// The bundled installer registers precisely this extension. Chrome approval
// completes first-run setup. Never override a previously saved opt-out.
async function initialize(){
  trace('worker.start');
  const config=await chrome.storage.local.get(['enabled','launch','restorePosition','profile','resumeCheckpoint']);
  const {enabled}=config;
  if(config.resumeCheckpoint&&(!checkpointEnabled(config)||!MusicRecovery.valid(config.resumeCheckpoint,config.profile||'',Date.now())))
    await chrome.storage.local.set({resumeCheckpoint:null});
  if(enabled===true){await restoreAffinity();start();return;}
  if(chrome.alarms)await setSleep(null).catch(()=>{});
  if(enabled!==undefined){await clearAffinity();await configureRecent(config);return;}
  try{
    const setup=await native({op:'setup'});
    if(setup?.installed===true&&setup.ok&&checkedPort(setup.port)===setup.port){
      settings=settings.then(async()=>{
        if((await chrome.storage.local.get('enabled')).enabled===undefined){
          await configure({enabled:true,port:setup.port});
        }
      }).catch(()=>report('Open Music Deck options to finish setup.'));
      return;
    }
  }catch(e){trace('initialize',failureCode(e.message));}
  drop();
  await report('Run the Music Deck desktop bundle first, then reload this extension.');
}
void initialize();
chrome.runtime.onStartup?.addListener(()=>{
  chrome.storage.local.get('enabled').then(({enabled})=>{if(enabled)start();});
});
