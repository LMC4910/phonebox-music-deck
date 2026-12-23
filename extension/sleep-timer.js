// Session-only timer policy. Never uses a saved record to find a new player.
// The worker must discover and validate the current source before each action.
globalThis.MusicSleepTimer=(()=>{
  const MINUTES=Object.freeze([0,5,15,30,45,60,90,120]);
  const MAX_GRACE=30000;
  const validProfile=p=>typeof p==='string'&&(p===''||/^(Default|Profile [1-9][0-9]{0,3})$/.test(p));
  const validTab=id=>Number.isSafeInteger(id)&&id>=0;
  const validClock=t=>Number.isSafeInteger(t)&&t>=0;
  function start(arg,tabId,profile,now){
    if(!Number.isInteger(arg)||arg<2||arg>MINUTES.length||!validTab(tabId)||!validProfile(profile)||!validClock(now))return null;
    const duration=MINUTES[arg-1]*60000;
    return {tabId,profile,startedAt:now,deadline:now+duration};
  }
  function valid(record){
    return validTab(record?.tabId)&&validProfile(record?.profile)&&validClock(record?.startedAt)&&validClock(record?.deadline)&&
      MINUTES.slice(1).some(m=>m*60000===record.deadline-record.startedAt);
  }
  function decide(record,{profile,enabled,tabId,sample,now,stillOpen}){
    if(!valid(record)||!enabled||record.profile!==profile||!validClock(now)||now<record.startedAt||!stillOpen)
      return 'cancel';
    // No source means loading, not permission to target another tab. A
    // known different or ambiguous player cancels rather than pauses it.
    if(tabId!==undefined&&tabId!==null&&tabId!==record.tabId)return 'cancel';
    if(sample?.signedOut||sample?.state==='multiple-sources')return 'cancel';
    if(now<record.deadline)return 'pending';
    if(now-record.deadline>MAX_GRACE)return 'cancel';
    if(!sample||tabId!==record.tabId||sample.state==='waiting')return 'wait';
    if(sample.signedOut||sample.state==='multiple-sources'||sample.localActionAt>record.deadline)return 'cancel';
    if(sample.playback==='paused')return 'done';
    if(sample.cap?.play!==true||!['playing','buffering'].includes(sample.playback)||!Number.isInteger(sample.rev))return 'wait';
    return 'pause';
  }
  return {MINUTES,MAX_GRACE,start,valid,decide};
})();
