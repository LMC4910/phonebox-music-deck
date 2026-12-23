// Local-only checkpoint policy. Never use this data as a source selector:
// it can confirm a player the site has already restored, never load a song.
globalThis.MusicRecovery=(()=>{
  const MAX_AGE=24*60*60*1000, MAX_DURATION=86400;
  const exact=(value)=>value&&typeof value.video==='string'&&/^[A-Za-z0-9_-]{11}$/.test(value.video)&&
    typeof value.entry==='string'&&/^[A-Za-z0-9_=%.-]{1,160}$/.test(value.entry);
  const clock=(p,d)=>Number.isFinite(p)&&Number.isFinite(d)&&d>=10&&d<=MAX_DURATION&&p>=0&&p<=d;
  const profileKey=p=>typeof p==='string'&&(p===''||/^(Default|Profile [1-9][0-9]{0,3})$/.test(p));
  function checkpoint(sample,profile,now){
    const id=sample?.recoveryIdentity;
    if(!exact(id)||!profileKey(profile)||!Number.isSafeInteger(now)||now<=0||
       !['playing','paused'].includes(sample.playback)||sample.signedOut||
       !['player','bar','media'].includes(sample.clockSource)||
       !clock(sample.position,sample.duration)||sample.position<5||sample.duration-sample.position<5)return null;
    return {video:id.video,entry:id.entry,position:Math.round(sample.position*10)/10,
      duration:Math.round(sample.duration*10)/10,profile,savedAt:now};
  }
  function valid(saved,profile,now){
    return exact(saved)&&profileKey(profile)&&saved.profile===profile&&Number.isSafeInteger(saved.savedAt)&&
      Number.isSafeInteger(now)&&saved.savedAt>0&&now>=saved.savedAt&&now-saved.savedAt<=MAX_AGE&&
      clock(saved.position,saved.duration)&&saved.position>=5&&saved.duration-saved.position>=5;
  }
  function target(saved,sample,{profile,now,sent,single,cold}){
    if(!single||!cold||!valid(saved,profile,now)||!Number.isSafeInteger(sent)||sent>now||
       now-sent>=15000||saved.savedAt>=sent||!exact(sample?.recoveryIdentity)||
       saved.video!==sample.recoveryIdentity.video||saved.entry!==sample.recoveryIdentity.entry||
       sample.signedOut||sample.playback!=='paused'||sample.cap?.seek!==true||
       !['player','bar','media'].includes(sample.clockSource)||!clock(sample.position,sample.duration)||
       !Number.isFinite(sample.localActionAt)||sample.localActionAt>saved.savedAt||
       sample.position>2||Math.abs(saved.duration-sample.duration)>1.0)return null;
    return saved.position;
  }
  return {checkpoint,valid,target};
})();
