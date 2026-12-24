const test=require('node:test'), assert=require('node:assert/strict');
require('../extension/protocol.js');require('../extension/recovery.js');require('../extension/provider.js');
const vm=require('node:vm'),fs=require('node:fs');
const P=globalThis.MusicProtocol, {OP}=P;
function fixture(){
  const fx={names:['A','B','C','D'],current:0,art:'https://i.ytimg.com/no.jpg',menu:null,sw:false,re:'Off',drop:true};
  const attrs=(v={})=>({getAttribute:k=>v[k]??null,hasAttribute:k=>k in v,click(){},isConnected:true});
  const node=t=>({textContent:t});
  const video={paused:true,volume:.5,muted:false,currentTime:12,duration:180,readyState:4,
    play(){this.paused=false;return Promise.resolve();},pause(){this.paused=true;}};
  const buttons={};
  for(const [n,fn] of Object.entries({playback:()=>video.paused=!video.paused,previous:()=>fx.current=Math.max(fx.current-1,0),
    next:()=>fx.current=Math.min(fx.current+1,fx.rows.length-1),shuffle:()=>fx.sw=!fx.sw,repeat:()=>fx.re=fx.re==='Off'?'All':'One'}))
    buttons[n]={...attrs(),click:fn,getAttribute:k=>n==='shuffle'&&k==='aria-pressed'?String(fx.sw):n==='repeat'&&k==='aria-label'?fx.re:null};
  let source=null;
  fx.rows=fx.names.map(name=>{
    const el={...attrs(),name,getAttribute:k=>k==='aria-current'&&fx.rows[fx.current]===el?'true':null,scrollIntoView(){}};
    const handle={...attrs(),getBoundingClientRect:()=>({left:0,top:0,width:20,height:20}),dispatchEvent:e=>{
      if(e.type==='dragstart')source=el;
      if(e.type==='drop'&&fx.drop&&source){
        const from=fx.rows.indexOf(source),to=fx.rows.indexOf(el);
        fx.rows.splice(from,1);fx.rows.splice(to,0,source);source=null;
      }
    }};
    el.querySelector=s=>s.startsWith('ytmusic-thumbnail')?{currentSrc:fx.queueArt}:s.startsWith('.song-title')?node(name):s.startsWith('ytmusic-play')?
      {...attrs(),click(){fx.current=fx.rows.indexOf(el);video.paused=false;}}:s.startsWith('.byline')?node('Artist'):
      s.startsWith('ytmusic-menu')?{...attrs(),click(){fx.menu=el;}}:s.startsWith('#drag-handle')?handle:null;
    return el;
  });
  const queue={querySelectorAll:s=>s==='ytmusic-player-queue-item'?fx.rows:[],querySelector:()=>null};
  const player={querySelector:s=>s.startsWith('.title')?node(fx.rows[fx.current].name):s.startsWith('.byline')?node('Artist'):
    s.startsWith('img')?{src:fx.art}:s.startsWith('#play')?buttons.playback:s.startsWith('.previous')?buttons.previous:
    s.startsWith('.next')?buttons.next:s.startsWith('.shuffle')?buttons.shuffle:s.startsWith('.repeat')?buttons.repeat:null};
  const doc={location:{pathname:'/watch',search:''},defaultView:{DragEvent:class {constructor(type){this.type=type;}},DataTransfer:class {}},
    querySelector:s=>s==='ytmusic-player-bar'?player:s.startsWith('video')?video:s==='ytmusic-player-queue'?queue:null,
    querySelectorAll:s=>fx.menu?[{...attrs(),textContent:'Remove from queue',getClientRects:()=>[1],click(){
      fx.rows.splice(fx.rows.indexOf(fx.menu),1);fx.menu=null;}}]:[]};
  const p=globalThis.createMusicProvider(doc,()=>({album:'Album'}),async()=>{});
  return {fx,video,p,queue,doc,doit:(op,arg)=>p.perform(P.pack(p.capture().rev,op,arg))};
}
function duplicates(){
  const f=fixture(),{doc,queue,fx}=f;
  const page=new EventTarget(),events=new EventTarget();
  queue.addEventListener=events.addEventListener.bind(events);
  queue.removeEventListener=events.removeEventListener.bind(events);
  queue.dispatchEvent=e=>{
    if(e.type==='music-deck-read-queue'||e.type==='music-deck-move-item'||e.type==='music-deck-seek-track')page.read({type:e.type,target:queue,detail:e.detail});
    else events.dispatchEvent(e);
  };
  fx.rows.forEach((row,i)=>{
    row.data={videoId:'abcdefghij'+i};
    row.getAttribute=()=>null;
    const old=row.querySelector;
    row.querySelector=s=>s.startsWith('.song-title')?{textContent:row.name}:old(s);
  });
  fx.rows[1].name='A';
  const playback={video_id:'abcdefghij1'};
  const player={getVideoData:()=>playback,getPlaylistIndex:()=>fx.index,getPlaylist:()=>fx.playlist};
  page.querySelector=s=>s.includes('movie_player')?player:doc.querySelector(s);
  page.addEventListener=(name,fn)=>{page.read=fn;};
  vm.runInNewContext(fs.readFileSync(__dirname+'/../extension/queue-page.js','utf8'),
    {window:{},location:{origin:'https://music.youtube.com'},document:page,CustomEvent});
  return {...f,playback,player};
}
test('gapless transition uses the new song clock and seeks inside that song',async()=>{
  const {p,player,playback,fx,video,doit}=duplicates();
  let seconds=209.7,duration=210;
  Object.assign(player,{getCurrentTime:()=>seconds,getDuration:()=>duration,seekTo:t=>{seconds=t;}});
  Object.assign(video,{currentTime:849.7,duration:861.4,paused:false});
  const ending=p.capture();
  assert.equal(ending.position,209.7);assert.equal(ending.duration,210);
  seconds=.5;duration=190;video.currentTime=850.5;video.duration=914.8;
  fx.current=2;playback.video_id=fx.rows[2].data.videoId;
  const next=p.capture();
  assert.notEqual(next.trackSerial,ending.trackSerial);assert.equal(next.clockSource,'player');
  assert.equal(next.position,.5);assert.equal(next.duration,190);
  assert.equal((await p.perform(P.pack(ending.rev,OP.SEEK,25))).ack.status,'error');
  const seek=await doit(OP.SEEK,50);
  assert.equal(seek.ack.status,'ok');assert.equal(seek.position,95);
  assert.equal(video.currentTime,850.5);assert.equal(seek.trackSerial,next.trackSerial);
});
test('a late player bar cannot overwrite the new track clock or a desktop seek',()=>{
  const {p,doc,player,video,fx,playback}=duplicates();
  const bar=doc.querySelector('ytmusic-player-bar'),old=bar.querySelector;
  bar.querySelector=s=>s==='.time-info'?{textContent:'3:25 / 3:26'}:old(s);
  Object.assign(player,{getCurrentTime:()=>video.currentTime,getDuration:()=>video.duration});
  Object.assign(video,{currentTime:205.7,duration:206,paused:false});
  const first=p.capture();
  fx.current=2;playback.video_id=fx.rows[2].data.videoId;
  Object.assign(video,{currentTime:.2,duration:192});
  const second=p.capture();
  assert.notEqual(second.trackSerial,first.trackSerial);
  assert.equal(second.position,.2);assert.equal(second.duration,192);
  video.currentTime=47;
  assert.equal(p.capture().position,47);
});
test('a missing song clock never leaks the cumulative gapless position at a boundary',()=>{
  const {p,doc,player,video,fx,playback}=duplicates();
  const bar=doc.querySelector('ytmusic-player-bar'),old=bar.querySelector;
  let label='3:25 / 3:26',position=205.8,duration=206;
  bar.querySelector=s=>s==='.time-info'?{textContent:label}:old(s);
  Object.assign(player,{getCurrentTime:()=>position,getDuration:()=>duration});
  Object.assign(video,{currentTime:840,duration:890,paused:false});
  const first=p.capture();
  fx.current=2;playback.video_id=fx.rows[2].data.videoId;
  const stale=p.capture();
  assert.equal(stale.position,0);
  assert.equal(stale.cap.seek,false);
  label='';position=NaN;duration=0;video.currentTime=841;
  const pending=p.capture();
  assert.equal(pending.position,0);assert.equal(pending.cap.seek,false);
  assert.notEqual(pending.trackSerial,first.trackSerial);
  position=1.2;duration=171;
  const ready=p.capture();
  assert.equal(ready.trackSerial,pending.trackSerial);
  assert.equal(ready.position,1.2);assert.equal(ready.duration,171);
  position=NaN;duration=0;
  assert.equal(p.capture().position,1.2);
});
test('bar clock provides a track-relative fallback when the media timer spans songs',()=>{
  const {p,doc,video}=fixture();
  const bar=doc.querySelector('ytmusic-player-bar'),old=bar.querySelector;
  bar.querySelector=s=>s==='.time-info'?{textContent:' 0:08 / 3:46 '}:old(s);
  Object.assign(video,{currentTime:871.3,duration:914.8});
  const sample=p.capture();
  assert.equal(sample.clockSource,'bar');assert.equal(sample.position,8);assert.equal(sample.duration,226);
});
test('an unready player on initial attachment never shows the raw stream clock',()=>{
  const {player,p,video}=duplicates();
  Object.assign(video,{currentTime:867,duration:950});
  Object.assign(player,{getCurrentTime:()=>NaN,getDuration:()=>0});
  assert.equal(p.capture().clockSource,'pending');
  assert.equal(p.capture().position,0);
  Object.assign(player,{getCurrentTime:()=>7,getDuration:()=>210});
  assert.equal(p.capture().position,7);
});
test('the player video ID resolves duplicate titles and stale commands cannot edit the new row',async()=>{
  const {p,fx,playback,doit}=duplicates();
  const a=p.capture();
  assert.equal(a.queueSource,'video');assert.equal(a.queueOffset,1);assert.equal(a.queueTotal,4);
  assert.deepEqual(a.rows.map(r=>r.current),[true,false,false]);
  assert.ok(a.rows[1].move&&a.rows[1].remove);
  assert.equal(a.currentVideo,playback.video_id);
  assert.ok(!JSON.stringify(a.rows).includes(playback.video_id));
  playback.video_id='abcdefghij0';
  const b=p.capture();
  assert.notEqual(a.rev,b.rev);assert.equal(b.queueOffset,0);
  assert.equal((await p.perform(P.pack(a.rev,OP.REMOVE,1))).ack.status,'error');
  assert.equal(fx.menu,null);
  assert.equal((await doit(OP.REMOVE,0)).ack.status,'error');
  assert.equal((await doit(OP.REMOVE,1)).ack.status,'ok');
  assert.equal(fx.rows[0].data.videoId,'abcdefghij0');
});
test('identical video IDs require a selected occurrence, entry ID or aligned playlist index',()=>{
  const {p,fx,playback}=duplicates();
  fx.rows[0].data.videoId=playback.video_id;
  assert.equal(p.capture().queueMode,'loaded');
  fx.rows[1].data.selected=true;
  assert.equal(p.capture().queueOffset,1);assert.equal(p.capture().queueSource,'selection');
  fx.rows[1].data.selected=false;
  fx.rows[1].data.playlistSetVideoId='two';playback.playlist_set_video_id='two';
  assert.equal(p.capture().queueSource,'entry');
  delete playback.playlist_set_video_id;
  fx.index=1;fx.playlist=fx.rows.map(r=>r.data.videoId);
  assert.equal(p.capture().queueSource,'playlist');
  fx.rows[0].data.selected=true;
  assert.equal(p.capture().queueMode,'loaded');
  fx.rows[0].data.selected=false;
  fx.playlist[2]='other';
  assert.equal(p.capture().queueMode,'loaded');
});
test('recycled elements invalidate identical-looking rows even while a menu is open',async()=>{
  const {p,fx,doit}=duplicates();
  const revision=p.capture().rev;
  fx.rows[2].data.videoId='zyxwvutsrqp';
  assert.notEqual(p.capture().rev,revision);
  const row=fx.rows[2],original=row.querySelector;
  row.querySelector=s=>s.startsWith('ytmusic-menu')?{getAttribute:()=>null,click(){
    fx.menu=row;row.data.videoId='01234567890';
  }}:original(s);
  assert.equal((await doit(OP.REMOVE,1)).ack.status,'error');
  assert.equal(fx.rows.length,4);
});
test('all 71 tracks stay addressable with the current row pinned and model moves use absolute indices',async()=>{
  const {p,fx,playback,queue,doit}=duplicates();
  playback.video_id=fx.rows[0].data.videoId;
  while(fx.rows.length<71){
    const id=String(fx.rows.length).padStart(11,'0');
    fx.rows.push({...fx.rows[2],name:id,data:{videoId:id},querySelector:s=>s.startsWith('.song-title')?{textContent:id}:null});
  }
  queue.queue={getItems:()=>fx.rows.map(r=>({playlistPanelVideoRenderer:r.data}))};
  const moves=[];
  queue.dispatch=({type,payload:{fromIndex,toIndex}})=>{
    assert.equal(type,'MOVE_ITEM');moves.push([fromIndex,toIndex]);
    fx.rows.splice(toIndex,0,...fx.rows.splice(fromIndex,1));
  };
  const a=p.capture(),b=await doit(OP.PAGE,1),c=await doit(OP.PAGE,2);
  assert.equal(c.queueOffset,0);assert.equal(c.queuePage,2);
  assert.equal(c.rows.length,13);assert.equal(c.rows[0].current,true);
  assert.deepEqual([a,b,c].flatMap(s=>s.rows.slice(1).map(r=>r.title)),fx.rows.slice(1).map(r=>r.name));
  assert.equal((await p.perform(P.pack(b.rev,OP.MOVE,34))).ack.status,'error');
  assert.equal((await doit(OP.PAGE,3)).ack.status,'error');
  assert.equal((await doit(OP.MOVE,34)).ack.status,'ok');
  const promoted=await doit(OP.PLAY_NEXT,3);
  assert.equal(promoted.ack.status,'ok');assert.equal(promoted.queuePage,0);
  assert.deepEqual(moves,[[59,60],[61,1]]);
  assert.equal(promoted.rows[1].title,'00000000061');
  await doit(OP.PAGE,1);
  fx.current=1;playback.video_id=fx.rows[1].data.videoId;
  assert.equal(p.capture().queuePage,0);assert.equal(p.capture().queueOffset,1);
});
test('a mismatched queue model or a rejected move never reports success',async()=>{
  const {fx,queue,doit}=duplicates();
  let calls=0;
  queue.queue={getItems:()=>fx.rows.map(r=>r.data)};
  queue.dispatch=()=>calls++;
  assert.equal((await doit(OP.MOVE,34)).ack.status,'error');
  assert.equal(calls,1);
  queue.queue.getItems=()=>fx.rows.map(r=>r.data).reverse();
  fx.drop=false;
  assert.equal((await doit(OP.MOVE,34)).ack.status,'error');assert.equal(calls,1);
});
test('moving a track accounts for previous tracks in the model and excludes unmatched suggestions',async()=>{
  const {fx,p,queue,doit}=duplicates();
  const previous={videoId:'previous001'};
  queue.queue={getItems:()=>[previous,...fx.rows.map(r=>({playlistPanelVideoWrapperRenderer:{
    primaryRenderer:{playlistPanelVideoRenderer:r.data}}}))]};
  let actual;
  queue.dispatch=({payload})=>{
    actual=[payload.fromIndex,payload.toIndex];
    fx.rows.splice(payload.toIndex-1,0,...fx.rows.splice(payload.fromIndex-1,1));
  };
  assert.equal(p.capture().queueOrder,'matched');
  assert.equal((await doit(OP.MOVE,34)).ack.status,'ok');
  assert.deepEqual(actual,[3,4]);
  queue.queue.getItems=()=>fx.rows.slice(0,3).map(r=>r.data);
  const sample=p.capture();
  assert.equal(sample.queueMatched,2);
});
test('the player queue controls order despite extra, missing and recycled DOM rows',async()=>{
  const {p,fx,queue,doit}=duplicates();
  const [extra,active,song,last]=fx.rows;
  const item=row=>({...row.data,title:{runs:[{text:row.name}]},longBylineText:{simpleText:'Artist'}});
  const items=[item(last),item(active),item(song),{videoId:'unmounted01',title:{simpleText:'Hidden'}}];
  queue.queue={store:{store:{getState:()=>({queue:{items}})}}};
  queue.dispatch=({payload:{fromIndex,toIndex}})=>items.splice(toIndex,0,...items.splice(fromIndex,1));
  const first=p.capture();
  assert.equal(first.queueOrder,'player');assert.equal(first.queueMatched,3);
  assert.equal(first.queueOffset,1);assert.equal(first.queueTotal,4);
  assert.deepEqual(first.rows.map(r=>r.title),['A','C','Hidden']);
  assert.ok(first.rows[0].current&&first.rows[1].remove&&!first.rows[2].remove&&!first.rows[2].play);
  assert.equal((await doit(OP.MOVE,34)).ack.status,'ok');
  assert.deepEqual(p.capture().rows.map(r=>r.title),['A','Hidden','C']);
  assert.equal(fx.rows[0],extra);
  song.name='recycled';
  assert.equal(p.capture().rows[2].remove,false);
  assert.equal((await p.perform(P.pack(first.rev,OP.REMOVE,1))).ack.status,'error');
  assert.equal(fx.menu,null);
});
test('autoplay fills the remaining slots after the main queue, preserving the marker and real indices',async()=>{
  const {p,fx,queue,doit,playback}=duplicates();
  const item=r=>({playlistPanelVideoRenderer:{...r.data,title:{simpleText:r.name}}});
  const state={items:fx.rows.slice(0,3).map(item),selectedItemIndex:1,autoplay:true,
    automixItems:[item(fx.rows[3]),...Array.from({length:40},(_,i)=>({
      content:{playlistPanelVideoRenderer:{videoId:String(i).padStart(11,'0'),title:{runs:[{text:'Auto '+i}]}}}
    }))]};
  queue.queue={store:{store:{getState:()=>({queue:state})}}};
  const first=p.capture();
  assert.equal(first.queueModelTotal,3);assert.equal(first.autoplayTotal,41);
  assert.equal(first.queueTotal,44);assert.equal(first.queueOffset,1);
  assert.equal(first.rows.length,30);assert.equal(first.rows.filter(r=>r.current).length,1);
  assert.equal(first.rows[1].title,'C');assert.ok(first.rows[1].remove);
  assert.equal(first.rows[2].title,'D');assert.ok(first.rows[2].autoplay&&first.rows[2].play);
  assert.ok(first.rows.slice(2).every(r=>r.autoplay&&!r.remove&&!r.move));
  assert.equal((await doit(OP.REMOVE,2)).ack.status,'error');assert.equal(fx.menu,null);
  assert.equal((await doit(OP.PLAY_NEXT,2)).ack.status,'error');
  const next=await doit(OP.PAGE,1);
  assert.equal(next.rows[0].current,true);assert.equal(next.rows[1].title,'Auto 27');
  assert.equal(next.rows.at(-1).title,'Auto 39');
  state.automixItems.reverse();
  assert.equal((await p.perform(P.pack(next.rev,OP.SELECT,1))).ack.status,'error');
  state.automixItems.reverse();
  playback.video_id=fx.rows[3].data.videoId;fx.current=3;state.selectedItemIndex=3;
  const active=p.capture();
  assert.equal(active.queuePage,0);assert.equal(active.queueOffset,3);
  assert.equal(active.rows.length,30);assert.equal(active.rows[0].current,true);
  assert.equal(active.rows[1].title,'Auto 0');
  state.items.push(state.automixItems.shift());
  const promoted=p.capture();
  assert.equal(promoted.queueTotal,44);assert.equal(promoted.rows[0].autoplay,false);
  assert.notEqual(active.rev,promoted.rev);
  state.autoplay=false;
  const off=p.capture();
  assert.equal(off.autoplayTotal,0);assert.equal(off.rows.length,1);
});
test('autoplay ignores placeholders and overlapping entries while retaining distinct repeats',()=>{
  const {p,fx,queue}=duplicates();
  const main=fx.rows.slice(0,2).map((r,i)=>({...r.data,title:{simpleText:r.name},playlistSetVideoId:'entry'+i}));
  const state={items:main,autoplay:true,selectedItemIndex:1,
    automixItems:[main[1],{}, {...main[1],playlistSetVideoId:'repeat'}]};
  queue.queue={store:{store:{getState:()=>({queue:state})}}};
  const result=p.capture();
  assert.equal(result.queueTotal,3);assert.equal(result.queueOffset,1);
  assert.equal(result.rows[0].current,true);assert.equal(result.rows[1].autoplay,true);
  assert.equal(result.rows[1].current,false);
});
test('a desktop action invalidates an old phone selection before the PWA updates the queue',async()=>{
  const {fx,p}=duplicates();
  const token=P.pack(p.capture().rev,OP.SELECT,1);
  p.localAction();
  assert.equal((await p.perform(token)).ack.status,'error');
  assert.equal(fx.current,0);
});
test('a recycled control pointing to a different video cannot be clicked',async()=>{
  const {fx,p,doit}=duplicates();
  fx.rows[2].data.navigationEndpoint={watchEndpoint:{videoId:fx.rows[3].data.videoId}};
  assert.equal(p.capture().rows[1].play,false);
  assert.equal((await doit(OP.SELECT,1)).ack.status,'error');
  assert.equal(fx.current,0);
});
test('matching titles cannot confirm a different video after a queue click',async()=>{
  const {fx,playback,doit}=duplicates();
  const row=fx.rows[2],original=row.querySelector;
  fx.rows[3].name=row.name;
  row.querySelector=s=>s.startsWith('ytmusic-play')?{click(){
    fx.current=3;playback.video_id=fx.rows[3].data.videoId;
  }}:original(s);
  const result=await doit(OP.SELECT,1);
  assert.equal(fx.current,3);assert.equal(result.ack.status,'error');
});
test('autoplay promotion can replace the DOM row but must retain the video identity',async()=>{
  const {fx,queue,p,playback,doit}=duplicates();
  const items=fx.rows.map(row=>({...row.data,title:{simpleText:row.name}}));
  const state={items:items.slice(0,2),automixItems:items.slice(2),autoplay:true};
  queue.queue={store:{store:{getState:()=>({queue:state})}}};
  const row=fx.rows[3],original=row.querySelector;
  row.querySelector=s=>s.startsWith('ytmusic-play')?{click(){
    state.items.push(state.automixItems.pop());
    fx.rows[3]={...row};fx.current=3;playback.video_id=row.data.videoId;
  }}:original(s);
  assert.equal(p.capture().rows[2].autoplay,true);
  const result=await doit(OP.SELECT,2);
  assert.equal(result.ack.status,'ok');assert.equal(result.rows[0].title,'D');
});
test('token round trip at maximum and invalid op bounds',()=>{
  const v=P.pack(P.MAX_REV,OP.MOVE,29*32+28);assert.ok(v<500000000000);
  assert.deepEqual(P.unpack(v),{rev:P.MAX_REV,op:OP.MOVE,arg:956});
  assert.equal(P.unpack(1),null);assert.equal(P.pack(7,16),null);
});
test('Resume uses the player control and never toggles a song already playing',async()=>{
  const {video,p}=fixture();
  let rawCalls=0;
  video.play=()=>{rawCalls++;throw Error('interrupted by pause');};
  for(let i=0;i<2;i++){
    const result=await p.perform(P.pack(p.capture().rev,OP.PLAYBACK,1),true);
    assert.equal(result.playback,'playing');assert.equal(result.ack.status,'ok');
  }
  assert.equal(rawCalls,0);
});
test('an unpaused media element with a pending play promise is not successful playback',async()=>{
  const {video,doit}=fixture();
  video.readyState=0;video.duration=NaN;video.currentTime=0;
  video.play=()=>{video.paused=false;return new Promise(()=>{});};
  const result=await doit(OP.PLAYBACK,1);
  assert.equal(result.playback,'buffering');
  assert.equal(result.ack.status,'error');
});
test('late queue artwork preserves the command revision and ignores inline placeholders',()=>{
  const {fx,p}=fixture();
  const before=p.capture();
  assert.equal(before.provider,'YouTube Music');
  fx.queueArt='data:image/png;base64,AAA';
  assert.equal(p.capture().rows[1].art,'');
  fx.queueArt='https://i.ytimg.com/cover';
  assert.equal(p.capture().rows[1].art,fx.queueArt);
  assert.equal(p.capture().rev,before.rev);
});
test('capture and two-way playback controls',async()=>{
  const {p,video,doit}=fixture();
  assert.equal(p.capture().track.album,'Album');assert.equal(p.capture().rows.length,4);
  assert.equal((await doit(OP.PLAYBACK,1)).playback,'playing');
  assert.equal((await doit(OP.SEEK,50)).position,90);
  assert.equal((await doit(OP.VOLUME,41)).volume,41);
  assert.equal(video.muted,false);
  assert.equal((await doit(OP.SHUFFLE)).shuffleOn,true);
  assert.equal((await doit(OP.REPEAT)).repeatMode,'All');
  assert.equal((await doit(OP.NEXT)).track.title,'B');
  assert.equal((await doit(OP.PREVIOUS)).track.title,'A');
});
test('move, remove and select modify only intended rows and confirm',async()=>{
  const {p,doit}=fixture();
  assert.deepEqual((await doit(OP.MOVE,32+3)).rows.map(r=>r.title),['A','C','D','B']);
  assert.deepEqual((await doit(OP.REMOVE,2)).rows.map(r=>r.title),['A','C','B']);
  const selected=await doit(OP.SELECT,2);assert.equal(selected.track.title,'B');assert.equal(selected.ack.status,'ok');
  const invalid=await doit(OP.REMOVE,0);assert.equal(invalid.ack.status,'error');assert.equal(p.capture().track.title,'B');
});
test('localized queue removal skips other actions and removes only the requested row',async()=>{
  for(const label of [
    'Remove from queue','Aus der Warteschlange entfernen','Quitar de la cola','Eliminar de la cola',
    "Retirer de la file d'attente",'Supprimer de la file d’attente','Rimuovi dalla coda',
    'Remover da fila','Uit de wachtrij verwijderen','Usun\u0301 z kolejki','Удалить из очереди',
    'Вилучити з черги','Sıradan kaldır','कतार से हटाएँ','\u200fإزالة من قائمة الانتظار\u200f',
    'キューから削除','대기열에서 삭제','从队列中移除','從佇列中移除'
  ]){
    const {doc,doit}=fixture(),items=doc.querySelectorAll;
    const clicks=[];
    doc.querySelectorAll=s=>items(s).flatMap(item=>[
      {...item,textContent:'Remove from library',click(){clicks.push('wrong');}},
      {...item,textContent:'  '+label.replaceAll(' ','\u00a0\n')+' ',click(){clicks.push('queue');item.click();}},
      {...item,textContent:label,getClientRects:()=>[],click(){clicks.push('hidden');}}
    ]);
    const result=await doit(OP.REMOVE,2);
    assert.equal(result.ack.status,'ok',label);
    assert.deepEqual(clicks,['queue'],label);
    assert.deepEqual(result.rows.map(row=>row.title),['A','B','D'],label);
    assert.equal(result.rows[0].current,true);
  }
});
test('queue removal refuses ambiguous, disabled, conflicting or changed actions',async()=>{
  for(const setup of [
    item=>[item,{...item,textContent:'Quitar de la cola'}],
    item=>[{...item,disabled:true}],
    item=>[{...item,checkVisibility:()=>false}],
    item=>[{...item,isSameNode:()=>false}],
    item=>[{...item,getAttribute:k=>k==='aria-label'?'Remove from library':null}],
    item=>[{...item,textContent:'Remove from queue and playlist'}],
    item=>[{...item,textContent:'Remove from queue'+' '.repeat(150)+'and library'}],
    (item,n)=>n===1?[item]:[{...item,textContent:'Aus Mediathek entfernen'}],
    (item,n,p)=>{if(n===1)p.localAction();return [item];}
  ]){
    const {doc,doit,p,fx}=fixture(),items=doc.querySelectorAll;
    let count=0;
    doc.querySelectorAll=s=>items(s).flatMap(item=>setup(item,++count,p));
    assert.equal((await doit(OP.REMOVE,1)).ack.status,'error');
    assert.deepEqual(fx.rows.map(row=>row.name),['A','B','C','D']);
  }
});
test('unrecognized localized menu actions cannot remove a queue item',async()=>{
  const {doc,p,doit}=fixture(),items=doc.querySelectorAll;
  const before=p.capture().rows.map(row=>row.title);
  doc.querySelectorAll=s=>items(s).map(item=>({...item,textContent:'Aus Mediathek entfernen'}));
  assert.equal((await doit(OP.REMOVE,1)).ack.status,'error');
  assert.deepEqual(p.capture().rows.map(row=>row.title),before);
});
test('stale revision and replay cannot remove a new row',async()=>{
  const {fx,p}=fixture();const old=P.pack(p.capture().rev,OP.REMOVE,2);
  fx.rows.splice(1,1);
  assert.equal((await p.perform(old)).ack.status,'error');
  assert.deepEqual(p.capture().rows.map(r=>r.title),['A','C','D']);
  const v=P.pack(p.capture().rev,OP.REMOVE,1);
  assert.equal((await p.perform(v)).ack.status,'ok');
  assert.equal((await p.perform(v)).ack.status,'error');
  assert.deepEqual(p.capture().rows.map(r=>r.title),['A','D']);
});
test('a drag rejected by the site is never reported as success',async()=>{
  const {fx,p,doit}=fixture();fx.drop=false;
  const result=await doit(OP.MOVE,32+2);
  assert.equal(result.ack.status,'error');assert.deepEqual(p.capture().rows.map(r=>r.title),['A','B','C','D']);
});
test('missing or ambiguous current row blocks queue edits even for direct commands',async()=>{
  for(const marker of [null,'true']){
    const {fx,p,doit}=fixture();
    for(const row of fx.rows)row.getAttribute=k=>k==='aria-current'?marker:null;
    const sample=p.capture();
    assert.equal(sample.queueMode,'loaded');
    assert.ok(sample.rows.every(r=>!r.remove&&!r.move));
    assert.equal((await doit(OP.REMOVE,1)).ack.status,'error');
    assert.equal((await doit(OP.MOVE,34)).ack.status,'error');
    assert.equal(fx.menu,null);
    assert.deepEqual(fx.rows.map(r=>r.name),fx.names);
  }
});

test('exact restore seeks seconds in the already paused queue entry, never a substitute',async()=>{
  const {p,fx,playback,player,queue,video}=duplicates();
  fx.current=1;
  for(const [i,row] of fx.rows.entries()){
    row.data.playlistSetVideoId='entry'+i;row.data.title={simpleText:row.name};
  }
  playback.playlist_set_video_id='entry1';
  queue.queue={getItems:()=>fx.rows.map(r=>r.data)};
  let seconds=.3;
  Object.assign(player,{getCurrentTime:()=>seconds,getDuration:()=>180,seekTo:t=>{seconds=t;}});
  video.paused=true;
  const s=p.capture();
  assert.deepEqual(s.recoveryIdentity,{video:playback.video_id,entry:'entry1'});
  const sent=Date.now(),saved={...s.recoveryIdentity,position:47.3,duration:180,profile:'',savedAt:sent-5000};
  assert.equal(await p.restorePosition({rev:s.rev,savedAt:saved.savedAt,sent},{...saved,entry:'wrong'},''),false);
  assert.equal(seconds,.3);
  assert.equal(await p.restorePosition({rev:p.capture().rev,savedAt:saved.savedAt,sent},saved,''),true);
  assert.equal(seconds,47.3);assert.equal(video.paused,true);
  assert.equal(await p.restorePosition({rev:p.capture().rev,savedAt:saved.savedAt,sent},saved,''),false);
  seconds=.3;p.localAction();
  assert.equal(await p.restorePosition({rev:p.capture().rev,savedAt:saved.savedAt,sent},saved,''),false);
  assert.equal(seconds,.3);
  fx.rows[0].data.playlistSetVideoId='entry1';
  assert.equal(p.capture().recoveryIdentity,null);
});
test('like and unlike are explicit idempotent changes only for the identified current video',async()=>{
  const {p,doc,fx,playback,doit}=duplicates();
  let likeStatus='INDIFFERENT',clicks=0,ambiguous=false,deny=false;
  const button={isConnected:true,getClientRects:()=>[1],getAttribute:k=>k==='aria-pressed'?String(likeStatus==='LIKE'):k==='aria-label'?(likeStatus==='LIKE'?'Unlike':'Like'):null,
    click(){clicks++;if(!deny)likeStatus=likeStatus==='LIKE'?'INDIFFERENT':'LIKE';}};
  const root={getAttribute:k=>k==='like-status'?likeStatus:null,querySelectorAll:()=>ambiguous?[button,{...button}]:[button]};
  const bar=doc.querySelector('ytmusic-player-bar'),previous=bar.querySelector;
  bar.querySelector=s=>s==='ytmusic-like-button-renderer'?root:previous(s);
  const first=p.capture();assert.equal(first.cap.like,true);assert.equal(first.liked,false);
  assert.equal((await doit(OP.REFRESH,9)).ack.status,'ok');assert.equal(p.capture().liked,true);
  assert.equal((await doit(OP.REFRESH,9)).ack.status,'ok');assert.equal(clicks,1);
  assert.equal((await doit(OP.REFRESH,10)).ack.status,'ok');assert.equal(p.capture().liked,false);
  assert.equal((await doit(OP.REFRESH,10)).ack.status,'ok');assert.equal(clicks,2);
  const stale=p.capture().rev;
  playback.video_id=fx.rows[0].data.videoId;
  assert.equal((await p.perform(P.pack(stale,OP.REFRESH,9))).ack.status,'error');assert.equal(clicks,2);
  ambiguous=true;assert.equal(p.capture().cap.like,false);
  assert.equal((await doit(OP.REFRESH,9)).ack.status,'error');assert.equal(clicks,2);
  ambiguous=false;deny=true;
  assert.equal((await doit(OP.REFRESH,9)).ack.status,'error');assert.equal(clicks,3);
  assert.equal(p.capture().liked,false);
});
test('radio starts only an explicit same-video destination and confirms a changed queue',async()=>{
  const {p,doc,fx,playback,doit}=duplicates(),video=playback.video_id;
  let opened=false,target=video,clicks=0,changes=true;
  const visible={isConnected:true,getClientRects:()=>[1],getAttribute:()=>null};
  const menu={...visible,click(){opened=true;}};
  const link={...visible,getAttribute:key=>key==='href'?'/watch?v='+target+'&list=RDAMVM'+target:null,click(){
    clicks++;
    if(changes){doc.location.search='?v='+target+'&list=RDAMVM'+target;fx.rows.pop();}
    opened=false;
  }};
  const item={...visible,textContent:'Start radio',querySelector:()=>link};
  const bar=doc.querySelector('ytmusic-player-bar');
  bar.querySelectorAll=s=>s==='ytmusic-menu-renderer button'?[menu]:[];
  doc.querySelectorAll=s=>opened&&s.includes('navigation-item-renderer')?[item]:[];
  assert.equal(p.capture().cap.radio,true);
  target='abcdefghij0';
  assert.equal((await doit(OP.REFRESH,11)).ack.status,'error');assert.equal(clicks,0);
  opened=false;target=video;changes=false;
  assert.equal((await doit(OP.REFRESH,11)).ack.status,'error');assert.equal(clicks,1);
  opened=false;changes=true;
  assert.equal((await doit(OP.REFRESH,11)).ack.status,'ok');assert.equal(clicks,2);
  assert.equal(fx.rows.length,3);
});
test('catalog search waits for real new result nodes and adds only by video identity',async()=>{
  const {p,doc,fx,queue,doit,playback,video}=duplicates();
  const items=fx.rows.map(row=>({...row.data,title:{simpleText:row.name}}));
  queue.queue={store:{store:{getState:()=>({queue:{items}})}}};
  let openMenu=false,target='catalog0001',submitted=0;
  const visible={isConnected:true,getClientRects:()=>[1],getAttribute:()=>null};
  const input={...visible,type:'text',value:'',dispatchEvent(){return true;}};
  const submit={...visible,click(){submitted++;doc.location.pathname='/search';doc.location.search='?q='+encodeURIComponent(input.value);}};
  const searchbox={querySelectorAll:s=>s==='input'?[input]:s==='button[aria-label="Search"]'?[submit]:[]};
  function result(id,title){
    const a={...visible,textContent:title,getAttribute:k=>k==='href'?'/watch?v='+id:null,click(){
      playback.video_id=id;video.paused=false;doc.location.pathname='/watch';doc.location.search='?v='+id;
      items.splice(0,items.length,{videoId:id,title:{simpleText:title},selected:true});
    }};
    const menu={...visible,checkVisibility:()=>false,getClientRects:()=>[],click(){openMenu=true;target=id;}}; // opacity:0 until row hover
    return {...visible,querySelectorAll:s=>s==='a[href]'?[a]:s.startsWith('ytmusic-menu-renderer button')?[menu]:[],querySelector:s=>s.includes('subtitle')?{textContent:'Artist'}:null};
  }
  const old=result('catalog0000','Old result'),fresh=result('catalog0001','Actual result');
  let results=[old];
  const searchpage={querySelectorAll:()=>openMenu?[]:results}; // popup can temporarily hide the result list
  const prior=doc.querySelector;
  doc.querySelector=s=>s==='ytmusic-search-box'?searchbox:s==='ytmusic-search-page'?searchpage:prior(s);
  doc.querySelectorAll=s=>openMenu&&s.includes('menu-service-item-renderer')?[action]:[];
  const action={...visible,textContent:'Add to queue',click(){items.push({videoId:target,title:{simpleText:'Added'}});openMenu=false;}};
  // Native setter and keyboard constructors in the local fixture.
  doc.defaultView.Event=class {constructor(type){this.type=type;}};
  doc.defaultView.KeyboardEvent=doc.defaultView.Event;
  doc.location.pathname='/search';doc.location.search='?q=before';
  const beginning=p.capture();
  assert.equal(beginning.cap.catalogSearch,true);assert.equal(beginning.catalog[0].title,'Old result');
  const done=await p.searchCatalog('new query',beginning.rev,0);
  assert.equal(submitted,1);assert.deepEqual(done.catalog,[]); // old DOM is still mounted
  results=[fresh];
  const live=p.capture();assert.equal(live.catalog[0].title,'Actual result');assert.equal(live.catalog[0].add,true);
  assert.doesNotMatch(JSON.stringify(live.catalog),/catalog0001/);
  assert.equal((await p.perform(P.pack(beginning.rev,OP.REFRESH,16))).ack.status,'error');
  assert.equal(items.length,4);
  const added=await doit(OP.REFRESH,16);assert.equal(added.ack.status,'ok');assert.equal(items.length,5);
  assert.equal(items.at(-1).videoId,'catalog0001');
  const play=p.capture();
  assert.equal(play.catalog[0].play,true);
  assert.equal((await p.perform(P.pack(beginning.rev,OP.SELECT,30))).ack.status,'error');
  assert.equal(video.paused,true);
  assert.equal((await doit(OP.SELECT,30)).ack.status,'ok');
  assert.equal(playback.video_id,'catalog0001');assert.equal(video.paused,false);
});
test('library links and collection entries are exact same-origin navigation, not arbitrary URLs',async()=>{
  const {p,doc,doit}=duplicates();
  let clicks=[];
  const visible={isConnected:true,getClientRects:()=>[1],getAttribute:()=>null};
  const link=(href,title)=>({...visible,textContent:title,getAttribute:k=>k==='href'?href:null,click(){
    clicks.push(href);const u=new URL(href,'https://music.youtube.com/');doc.location.pathname=u.pathname;doc.location.search=u.search;
  }});
  const home=link('/library','Library'),playlists=link('/library/playlists','Playlists'),liked=link('/playlist?list=LM','Liked songs'),
    unsafe=link('https://example.invalid/library/albums','Albums'),playlist=link('/playlist?list=PLtest123','A playlist'),
    other=link('/playlist?list=PLtest456','Other playlist');
  doc.querySelectorAll=s=>s.includes('ytmusic-guide-entry-renderer')?[home,playlists,liked,unsafe]:[];
  let card={...visible,querySelectorAll:s=>s==='a[href]'?[playlist]:[],querySelector:()=>null};
  const library={querySelectorAll:s=>s==='ytmusic-two-row-item-renderer'?[card]:[]};
  const prior=doc.querySelector;
  doc.querySelector=s=>s==='ytmusic-browse-response'?library:prior(s);
  const initial=p.capture();assert.equal(initial.cap.libraryHome,true);assert.equal(initial.cap.libraryAlbums,false);
  assert.equal((await doit(OP.REFRESH,31)).ack.status,'error');assert.deepEqual(clicks,[]);
  const result=await doit(OP.REFRESH,28);assert.equal(result.ack.status,'ok');assert.deepEqual(clicks,['/library']);
  assert.equal(result.catalog[0].kind,'playlist');assert.equal(result.catalog[0].open,true);
  assert.doesNotMatch(JSON.stringify(result.catalog),/PLtest123/);
  const stale=p.capture().rev;
  card={...card,querySelectorAll:s=>s==='a[href]'?[other]:[]};
  assert.equal((await p.perform(P.pack(stale,OP.PLAYER,16))).ack.status,'error');
  assert.deepEqual(clicks,['/library']);
  assert.equal((await doit(OP.PLAYER,16)).ack.status,'ok');
  assert.deepEqual(clicks,['/library','/playlist?list=PLtest456']);
  assert.equal((await doit(OP.REFRESH,29)).ack.status,'ok');
  assert.equal(doc.location.search,'?list=LM');
});
test('lyrics mirror only one actual active line and clear old lines on track transition',async()=>{
  const {p,doc,fx,playback,doit}=duplicates();
  let active='up next',nodes=[];
  const visible={isConnected:true,getClientRects:()=>[1],getAttribute:()=>null};
  const tab=name=>({...visible,textContent:name,getAttribute:k=>k==='aria-selected'?String(active===name.toLowerCase()):null,click(){active=name.toLowerCase();}});
  const lyricsTab=tab('Lyrics'),nextTab=tab('Up next');
  const line=(title,on=true)=>({...visible,textContent:title,getAttribute:k=>k==='aria-current'?String(on):null});
  const first=line('Sample first line'),second=line('Sample other line',false);
  nodes=[first,second];
  const root={querySelectorAll:()=>nodes,getAttribute:()=>null};
  const prior=doc.querySelector;
  doc.querySelector=s=>s.includes('ytmusic-player-lyrics-renderer')?root:prior(s);
  doc.querySelectorAll=s=>s.includes('ytmusic-player-page')?[lyricsTab,nextTab]:[];
  let sample=p.capture();assert.equal(sample.cap.lyrics,true);assert.equal(sample.lyricLine,'');
  sample=await doit(OP.PLAYER,28);assert.equal(sample.ack.status,'ok');assert.equal(sample.lyricLine,'Sample first line');
  playback.video_id=fx.rows[0].data.videoId;
  sample=p.capture();assert.equal(sample.lyricLine,'');
  nodes=[line('Sample new line')];assert.equal(p.capture().lyricLine,'Sample new line');
  nodes.push(line('Ambiguous active line'));assert.equal(p.capture().lyricLine,'');
  sample=await doit(OP.PLAYER,29);assert.equal(sample.ack.status,'ok');assert.equal(sample.lyricsOpen,false);
});
