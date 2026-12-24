const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function open(file){
  const nodes={},listeners={},timers=[];
  class El {
    constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.handlers={};this.dataset={};this.scrollTop=0;
      this.classList={add(){},remove(){}};this.textContent='';this.value='';}
    append(...x){this.children.push(...x);}
    replaceChildren(...x){this.children=x;}
    getAttribute(k){return this.attrs[k]??null;}
    setAttribute(k,v){this.attrs[k]=v;}
    hasAttribute(k){return k in this.attrs;}
    removeAttribute(k){delete this.attrs[k];}
    addEventListener(k,f){this.handlers[k]=f;}
    click(){if(!this.disabled){const e={currentTarget:this};this.onclick?.(e);this.handlers.click?.(e);}}
    querySelectorAll(){return [];}
  }
  const document={activeElement:null,getElementById:id=>nodes[id]??=new El(id),createElement:tag=>new El(tag)};
  const calls=[],window={phonebox:{data:{push:{}},on(type,fn){listeners[type]=fn;},run(...args){calls.push(args);}}};
  const ctx=vm.createContext({document,window,TextEncoder,TextDecoder,crypto:require('node:crypto').webcrypto,setInterval(fn){listeners.tick=fn;},setTimeout(fn){timers.push(fn);return timers.length;}});
  let source=fs.readFileSync(__dirname+'/../'+file,'utf8');
  vm.runInContext(source.match(/<script>([\s\S]*)<\/script>/)[1],ctx);
  return {nodes,ctx,window,listeners,timers,calls};
}
test('refused shortcuts stay visible on the phone even without local storage',async()=>{
  const w=open('widget/music-deck.html');
  const dialog=w.ctx.document.getElementById('errorDialog');
  dialog.showModal=()=>{};dialog.close=()=>{};
  w.window.phonebox.run=()=>false;
  for(let i=0;i<2;i++){
    w.nodes.play.click();await new Promise(resolve=>setImmediate(resolve));
  }
  w.nodes.errorHistory.click();
  assert.equal(w.nodes.errorText.textContent.match(/shortcut_refused/g)?.length,2);
  w.nodes.clearHistory.click();w.nodes.errorHistory.click();
  assert.match(w.nodes.errorText.textContent,/No recent/);
});
test('a closed player clears progress and controls, even if the last push is replayed',()=>{
  for(const playback of ['playing','buffering']){
    const w=open('widget/music-deck.html'),{KEY}=w.ctx.MusicProtocol;
    let now=Date.now();w.ctx.Date={now:()=>now};
    const playing={schema:2,state:'ready',observedAt:now+30000,rev:7,track:{title:'Song'},playback,
      transport:'stream',position:41,duration:123,cap:{play:true,next:true},rows:[{title:'Song',current:true}]};
    const push=data=>w.listeners.push({[KEY]:{data}});
    push(playing);assert.equal(w.nodes.play.textContent,'Pause');
    now+=4500;push(playing);assert.equal(w.nodes.next.disabled,false);
    now+=2500;w.listeners.tick();
    assert.equal(w.nodes.play.textContent,'Resume music');
    assert.equal(w.nodes.badge.textContent,'Standby');
    assert.equal(w.nodes.at.textContent,'0:00');
    assert.equal(w.nodes.next.disabled,true);
    assert.equal(w.nodes.items.children.length,0);
    assert.equal(w.calls.length,0);
    push({...playing,observedAt:now+30000});assert.equal(w.nodes.play.textContent,'Pause');
    push({schema:2,state:'offline',canWake:true,observedAt:now+30001});
    push(playing);assert.equal(w.nodes.play.textContent,'Resume music');
    assert.equal(w.nodes.connection.textContent,'Offline');
  }
});
test('empty updates, reordered pushes and a slow desktop clock do not flash Standby or retarget taps',()=>{
  const w=open('widget/music-deck.html'),{KEY}=w.ctx.MusicProtocol;
  let now=Date.now();w.ctx.Date={now:()=>now};
  const playing={schema:2,state:'ready',observedAt:now-6100,rev:9,track:{title:'Song'},playback:'playing',
    duration:150,position:12,cap:{play:true},rows:[{title:'Song',current:true},{title:'First',play:true}]};
  const push=data=>w.listeners.push({[KEY]:{data}});
  push(playing);
  const old=w.nodes.items.children[1].children[1];
  now+=700;
  push({...playing,observedAt:now-6100});
  for(let i=0;i<3;i++){
    now+=750;w.listeners.push({});w.listeners.tick();
    assert.equal(w.nodes.badge.textContent,'Playing');
    assert.equal(w.nodes.items.children[1].children[1],old);
  }
  push({schema:2,state:'offline',observedAt:playing.observedAt});
  assert.equal(w.nodes.badge.textContent,'Playing');
  push({...playing,observedAt:now-6100,rev:10,rows:[playing.rows[0],{title:'Second',play:true}]});
  old.click();assert.equal(w.calls.length,0);
  w.nodes.items.children[1].children[1].click();assert.equal(w.calls.length,1);
  assert.equal(w.ctx.MusicProtocol.unpack(w.calls[0][1]).rev,10);
  now+=7100;w.listeners.tick();assert.equal(w.nodes.badge.textContent,'Standby');
});
test('a song change resets the clock and any open seek even for identical titles and durations',()=>{
  const w=open('widget/music-deck.html'),{KEY}=w.ctx.MusicProtocol;
  let now=Date.now();w.ctx.Date={now:()=>now};
  const push=(trackSerial,position,playback='playing')=>w.listeners.push({[KEY]:{data:{
    schema:2,state:'ready',observedAt:now,track:{title:'Repeat'},trackSerial,position,duration:180,
    playback,playbackRate:1.5,rev:trackSerial,cap:{seek:true}}}});
  push(1,179);assert.equal(w.nodes.at.textContent,'2:59');
  w.nodes.seek.value='90';w.nodes.seek.oninput();
  now+=1000;push(2,.2);
  assert.equal(w.nodes.at.textContent,'0:00');assert.equal(w.nodes.seek.value,'0');
  w.nodes.seek.onchange();assert.equal(w.calls.length,0);
  now+=2000;w.listeners.tick();assert.equal(w.nodes.at.textContent,'0:03');
  push(2,3.2,'paused');now+=2500;w.listeners.tick();assert.equal(w.nodes.at.textContent,'0:03');
  push(2,48,'buffering');now+=1000;w.listeners.tick();assert.equal(w.nodes.at.textContent,'0:48');
});
test('a missing song clock freezes elapsed time and releases an old seek on recovery',()=>{
  const w=open('widget/music-deck.html'),{KEY}=w.ctx.MusicProtocol;
  let now=Date.now();w.ctx.Date={now:()=>now};
  const push=(trackSerial,position,clockSource)=>w.listeners.push({[KEY]:{data:{
    schema:2,state:'ready',observedAt:now,trackSerial,position,duration:180,clockSource,
    playback:'playing',rev:trackSerial,cap:{seek:clockSource!=='pending',play:true}}}});
  push(1,133,'player');
  w.nodes.seek.value='80';w.nodes.seek.oninput();w.nodes.seek.onchange();
  assert.equal(w.calls.length,1);
  now+=100;push(1,133,'pending');
  now+=2400;w.listeners.tick();
  assert.equal(w.nodes.at.textContent,'2:13');assert.equal(w.nodes.seek.disabled,true);
  push(2,0,'pending');
  now+=1400;w.listeners.tick();
  assert.equal(w.nodes.at.textContent,'0:00');assert.equal(w.nodes.seek.value,'0');
  push(2,1.4,'player');
  assert.equal(w.nodes.at.textContent,'0:01');assert.equal(w.nodes.seek.disabled,false);
  assert.equal(w.calls.length,1);
});
test('live widget uses a numeric shortcut, blocks while pending and matches acknowledged token',()=>{
  const w=open('widget/music-deck.html'), proto=w.ctx.MusicProtocol, {KEY,OP}=proto;
  assert.equal(w.nodes.play.textContent,'Resume music');assert.equal(w.nodes.demoLabel.hidden,true);
  const p={schema:2,rev:19,state:'ready',queueMode:'up-next',observedAt:Date.now(),track:{title:'Current'},cap:{play:true,refresh:true},
    rows:[{title:'Current',current:true},{title:'<b>Next</b>',play:true,remove:true,move:true}]};
  w.listeners.push({[KEY]:{data:p}});
  assert.equal(w.nodes.title.textContent,'Current');assert.equal(w.nodes.items.children[1].children[1].textContent,'<b>Next</b>');
  w.nodes.play.click();const token=proto.pack(19,OP.PLAYBACK,1);
  assert.deepEqual(w.calls,[['musicdeckcmd',token]]);assert.equal(w.nodes.play.disabled,true);
  w.listeners.push({[KEY]:{data:{...p,ack:{token:token+1,status:'ok'}}}});
  assert.equal(w.nodes.play.disabled,true);
  w.listeners.push({[KEY]:{data:{...p,rev:20,ack:{token,status:'ok'}}}});
  assert.equal(w.nodes.play.disabled,false);assert.equal(w.nodes.status.textContent,'Updated on PC.');
  const remove=w.nodes.items.children[1].children[2].children.at(-1);
  remove.click();assert.equal(w.calls.length,1);remove.click();
  assert.deepEqual(w.calls[1],['musicdeckcmd',proto.pack(20,OP.REMOVE,1)]);
});
test('later pages show the actual position, keep the marker and can promote the first visible song',()=>{
  const w=open('widget/music-deck.html'),{KEY,OP,pack}=w.ctx.MusicProtocol;
  const state={schema:2,rev:81,state:'ready',queueMode:'up-next',queuePage:0,queueOffset:0,queueTotal:71,
    observedAt:Date.now(),rows:[{title:'Current',current:true},...Array.from({length:29},()=>({title:'Song',move:true}))]};
  const push=()=>w.listeners.push({[KEY]:{data:state}});
  push();assert.equal(w.nodes.pager.hidden,false);
  assert.equal(w.nodes.earlier.disabled,true);
  assert.equal(w.nodes.qCaption.textContent,'Tracks 2–30 of 71');
  w.nodes.later.click();assert.equal(w.calls[0][1],pack(81,OP.PAGE,1));
  state.queuePage=1;state.rev++;state.ack={token:w.calls[0][1],status:'ok'};push();
  assert.equal(w.nodes.qCaption.textContent,'Tracks 31–59 of 71');
  assert.equal(w.nodes.items.children[0].attrs['aria-current'],'true');
  w.nodes.items.children[1].children[2].children[0].click();
  assert.equal(w.calls[1][1],pack(82,OP.PLAY_NEXT,1));
});
test('autoplay tracks are labeled, selectable and have no edit controls',()=>{
  const w=open('widget/music-deck.html'),{KEY,OP,pack}=w.ctx.MusicProtocol;
  w.listeners.push({[KEY]:{data:{schema:2,state:'ready',rev:29,observedAt:Date.now(),queueMode:'up-next',
    rows:[{title:'Current',current:true},{title:'Next',artist:'Singer',autoplay:true,play:true,move:true,remove:true}]}}});
  const row=w.nodes.items.children[1],label=row.children[1];
  assert.equal(label.children.at(-1).textContent,'Autoplay · Singer');
  assert.equal(row.children[2].children.length,0);
  label.click();assert.equal(w.calls[0][1],pack(29,OP.SELECT,1));
});
test('demo build is clearly labeled and renders without a PhoneBox connection',()=>{
  const w=open('preview/music-deck-demo.html');
  assert.equal(w.window.IS_MUSIC_DEMO,true);assert.equal(w.nodes.demoLabel.hidden,false);
  assert.equal(w.nodes.title.textContent,'First Light');
  assert.equal(w.nodes.items.children.length,6);
});
test('queue search retains real row offsets and Play next targets the first upcoming row',()=>{
  const w=open('widget/music-deck.html'), {KEY,OP,pack}=w.ctx.MusicProtocol;
  const state={schema:2,rev:39,state:'ready',queueMode:'up-next',provider:'YouTube Music',transport:'stream',
    observedAt:Date.now(),rows:[{title:'A',current:true},{title:'B',move:true},{title:'C',move:true},
      {title:'D',artist:'Beyoncé',play:true,move:true,remove:true}]};
  const push=()=>w.listeners.push({[KEY]:{data:state}});
  push();
  assert.equal(w.nodes.source.textContent,'YouTube Music');
  assert.equal(w.nodes.connection.textContent,'Live');
  const search=q=>{w.nodes.search.value=q;w.nodes.search.oninput();};
  search('other');assert.equal(w.nodes.matches.textContent,'No matching tracks');
  search('BEYONCE');assert.equal(w.nodes.matches.textContent,'1 of 4 loaded');
  const row=()=>w.nodes.items.children[0];
  assert.equal(row().dataset.index,3);
  const next=row().children[2].children[0];assert.equal(next.textContent,'Play next');
  next.click();assert.deepEqual(w.calls[0],['musicdeckcmd',pack(39,OP.MOVE,3*32+1)]);
  state.rev++;state.ack={token:w.calls[0][1],status:'ok'};push();
  row().children[1].click();assert.equal(w.calls[1][1],pack(40,OP.SELECT,3));
});
test('late thumbnails preserve an armed removal, reject remote URLs and clear on stale state',()=>{
  const w=open('widget/music-deck.html'),{KEY}=w.ctx.MusicProtocol;
  const state={schema:2,rev:8,state:'ready',queueMode:'up-next',observedAt:Date.now(),
    rows:[{title:'Now',current:true},{title:'Next',art:'https://example.org',remove:true}]};
  const push=()=>w.listeners.push({[KEY]:{data:state}});
  push();
  const li=w.nodes.items.children[1],img=li.children[1].children[0];
  assert.equal(img.hidden,true);
  li.children[2].children.at(-1).click();
  state.rows[1].art='data:image/webp;base64,AAAA';push();
  assert.equal(img.src,state.rows[1].art);assert.equal(img.hidden,false);
  assert.equal(w.nodes.items.children[1],li);
  assert.equal(li.children[2].children.at(-1).dataset.confirm,'yes');
  w.ctx.Date={now:()=>state.observedAt+36000};w.listeners.tick();
  assert.equal(w.nodes.items.children.length,0);
});
test('standby remains actionable across expired snapshots and only sends one resume command',()=>{
  const w=open('widget/music-deck.html'), {KEY,OP,unpack}=w.ctx.MusicProtocol;
  const push=s=>w.listeners.push({[KEY]:{data:{schema:2,observedAt:Date.now(),...s}}});
  push({state:'offline',canWake:true});
  w.nodes.play.click();w.nodes.play.click();
  assert.equal(w.calls.length,1);
  const token=w.calls[0][1];
  assert.equal(unpack(token).op,OP.RESUME);
  push({state:'starting',notice:'Connecting…'});
  assert.equal(w.nodes.play.disabled,true);
  assert.equal(w.nodes.status.textContent,'Connecting…');
  push({state:'ready',rev:42,playback:'playing',cap:{play:true},ack:{token,status:'ok'}});
  assert.equal(w.nodes.play.textContent,'Pause');
  push({state:'offline',canWake:false});
  assert.equal(w.nodes.play.disabled,true);
  w.ctx.Date={now:()=>Date.now()+36000};w.listeners.tick();
  assert.equal(w.nodes.play.textContent,'Resume music');
});
test('buffering at startup offers a single Resume retry and ordinary buffering keeps Pause',()=>{
  const w=open('widget/music-deck.html'), {KEY,OP,unpack}=w.ctx.MusicProtocol;
  const push=s=>w.listeners.push({[KEY]:{data:{schema:2,observedAt:Date.now(),rev:42,state:'ready',
    canWake:true,playback:'buffering',duration:0,position:0,cap:{play:true},...s}}});
  push({duration:180,position:10});
  assert.equal(w.nodes.play.textContent,'Pause');
  push({canWake:false});
  assert.equal(w.nodes.play.textContent,'Pause');
  push({});
  assert.equal(w.nodes.play.textContent,'Retry playback');
  w.nodes.play.click();w.nodes.play.click();
  assert.equal(w.calls.length,1);
  const token=w.calls[0][1];
  assert.equal(unpack(token).op,OP.RESUME);
  push({duration:180,ack:{token,status:'error',detail:'Check the player.'}});
  assert.equal(w.nodes.play.textContent,'Retry playback');
  assert.equal(w.nodes.play.disabled,false);
});
test('choosing a player sends an index bound to the displayed player list',()=>{
  const w=open('widget/music-deck.html'), {KEY,OP,pack}=w.ctx.MusicProtocol;
  w.listeners.push({[KEY]:{data:{schema:2,observedAt:Date.now(),rev:56,state:'multiple-sources',players:['One','Two']}}});
  w.nodes.players.children[1].click();
  assert.deepEqual(w.calls,[['musicdeckcmd',pack(56,OP.PLAYER,1)]]);
});
test('sliders coalesce while an unrelated command awaits its new revision',()=>{
  const w=open('widget/music-deck.html'), {KEY,OP,pack}=w.ctx.MusicProtocol;
  const state={schema:2,rev:19,state:'ready',observedAt:Date.now(),cap:{play:true,volume:true,seek:true},track:{title:'A'}};
  const push=()=>w.listeners.push({[KEY]:{data:state}});
  push();w.nodes.play.click();
  assert.equal(w.nodes.volume.disabled,false);
  for(const v of [14,25,39]){w.nodes.volume.value=String(v);w.nodes.volume.onchange();}
  assert.equal(w.calls.length,1);
  state.rev++;state.ack={token:w.calls[0][1],status:'ok'};push();
  assert.deepEqual(w.calls[1],['musicdeckcmd',pack(20,OP.VOLUME,39)]);
  w.nodes.seek.value='45';w.nodes.seek.oninput();w.nodes.seek.onchange();
  state.track.title='B';state.rev++;state.ack.token=w.calls[1][1];push();
  assert.equal(w.calls.length,2);
});
test('legacy feeds cannot remove an unknown current row or reuse a confirmation after a revision change',()=>{
  const w=open('widget/music-deck.html'), key=w.ctx.MusicProtocol.KEY;
  const state={schema:2,rev:11,state:'ready',queueMode:'loaded',observedAt:Date.now(),
    rows:[{title:'A'},{title:'B',remove:true}]};
  const push=()=>w.listeners.push({[key]:{data:state}});
  const actions=()=>w.nodes.items.children[1].children[2].children;
  push();assert.equal(actions().length,0);
  state.queueMode='up-next';state.rows[0].current=true;
  push();actions()[0].click();
  state.rev++;push();actions()[0].click();
  assert.equal(w.calls.length,0);
});
test('sleep timer is capability-gated, displays desktop deadline and sends only revision-bound presets',()=>{
  const w=open('widget/music-deck.html'),{KEY,OP,pack}=w.ctx.MusicProtocol;
  let now=Date.now();w.ctx.Date={now:()=>now};
  let sample={schema:2,state:'ready',observedAt:now,rev:19,playback:'paused',cap:{play:true},rows:[]};
  const push=()=>w.listeners.push({[KEY]:{data:sample}});
  push();assert.equal(w.nodes.sleepTimer.hidden,true);
  sample.cap.sleepTimer=true;push();assert.equal(w.nodes.sleepTimer.hidden,false);
  w.nodes.sleepPreset.value='4';w.nodes.sleepSet.click();
  const token=pack(19,OP.REFRESH,4);assert.deepEqual(w.calls,[['musicdeckcmd',token]]);
  assert.equal(w.nodes.sleepSet.disabled,true);
  sample={...sample,rev:20,ack:{token,status:'ok'},sleepDeadline:now+1800000};push();
  assert.equal(w.nodes.sleepRemaining.textContent,'30:00');
  now+=5000;w.listeners.tick();assert.equal(w.nodes.sleepRemaining.textContent,'29:55');
  w.nodes.sleepCancel.click();assert.equal(w.calls.at(-1)[1],pack(20,OP.REFRESH,1));
  assert.equal(pack(20,OP.REFRESH,12),null);
  now+=36000;w.listeners.tick();assert.equal(w.nodes.sleepTimer.hidden,true);
});
test('current-track like button is capability-gated and sends explicit desired state',()=>{
  const w=open('widget/music-deck.html'),{KEY,OP,pack}=w.ctx.MusicProtocol;
  let s={schema:2,state:'ready',rev:11,observedAt:Date.now(),cap:{play:true},rows:[]};
  const push=()=>w.listeners.push({[KEY]:{data:s}});
  push();assert.equal(w.nodes.likeTrack.hidden,true);
  s.cap.like=true;s.liked=false;push();assert.equal(w.nodes.likeTrack.hidden,false);
  w.nodes.likeTrack.click();assert.equal(w.calls.at(-1)[1],pack(11,OP.REFRESH,9));
  assert.equal(w.nodes.likeTrack.disabled,true);
  s={...s,rev:12,liked:true,ack:{token:pack(11,OP.REFRESH,9),status:'ok'}};push();
  assert.equal(w.nodes.likeTrack.textContent,'Unlike song');
  w.nodes.likeTrack.click();assert.equal(w.calls.at(-1)[1],pack(12,OP.REFRESH,10));
});
test('starting radio requires confirmation tied to the displayed revision',()=>{
  const w=open('widget/music-deck.html'),{KEY,OP,pack}=w.ctx.MusicProtocol;
  const dialog=w.ctx.document.getElementById("radioDialog");dialog.showModal=()=>{};dialog.close=()=>{};
  let s={schema:2,state:'ready',rev:11,observedAt:Date.now(),cap:{radio:true},rows:[]};
  const push=()=>w.listeners.push({[KEY]:{data:s}});push();
  w.nodes.radioTrack.click();assert.equal(w.calls.length,0);
  s.rev++;push();w.nodes.radioConfirm.click();assert.equal(w.calls.length,0);
  w.nodes.radioTrack.click();w.nodes.radioCancel.click();w.nodes.radioConfirm.click();assert.equal(w.calls.length,0);
  w.nodes.radioTrack.click();w.nodes.radioConfirm.click();
  assert.deepEqual(w.calls,[['musicdeckcmd',pack(12,OP.REFRESH,11)]]);
});
test('catalog query is an explicit bounded transaction, not an encoded acknowledgment or stale queued command',()=>{
  const w=open('widget/music-deck.html'),{KEY,OP,pack}=w.ctx.MusicProtocol,wire=w.ctx.MusicSearchWire;
  let now=Date.now(),s={schema:2,state:'ready',rev:33,observedAt:now,cap:{catalogSearch:true},catalog:[],rows:[]};
  w.ctx.Date={now:()=>now};
  const push=()=>w.listeners.push({[KEY]:{data:s}});
  push();w.nodes.catalogToggle.click();
  w.nodes.catalogQuery.value='hello';w.nodes.catalogForm.onsubmit({preventDefault(){}});
  const begin=wire.classify(w.calls.at(-1)[1]);assert.equal(begin.type,'begin');assert.equal(begin.rev,33);
  assert.equal(w.nodes.catalogQuery.value,'');
  s={...s,searchTransfer:{status:'ready',tag:123,client:begin.client}};push();
  const frames=wire.frames('hello',123);
  assert.equal(w.calls.at(-1)[1],frames[0]);
  for(let i=0;i<frames.length-1;i++){
    s={...s,searchTransfer:{status:'received',tag:123,seq:i}};push();
    assert.equal(w.calls.at(-1)[1],frames[i+1]);
    const count=w.calls.length;push();assert.equal(w.calls.length,count); // replayed push
  }
  s={...s,rev:34,catalog:[{title:'Actual result',artist:'Artist',add:true,play:true}],searchTransfer:{status:'complete',tag:123}};push();
  assert.match(w.nodes.catalogMessage.textContent,/Results loaded/);
  w.nodes.catalogResults.children[0].children[1].click();
  assert.equal(w.calls.at(-1)[1],pack(34,OP.REFRESH,16));
  s={...s,rev:35,ack:{token:w.calls.at(-1)[1],status:'ok'}};push();
  w.nodes.catalogResults.children[0].children[2].click();
  assert.equal(w.calls.at(-1)[1],pack(35,OP.SELECT,30));
  s={...s,rev:36,ack:{token:w.calls.at(-1)[1],status:'ok'},catalog:[{title:'Result',add:false,play:true,addUnavailable:'queue'}]};push();
  const row=w.nodes.catalogResults.children[0];
  assert.equal(row.children[1].disabled,true);
  assert.match(row.children[0].children[2].textContent,/Queue not verified/);
  assert.equal(row.children[2].disabled,false);
});
test('library buttons and collection opens are capability and revision gated',()=>{
  const w=open('widget/music-deck.html'),{KEY,OP,pack}=w.ctx.MusicProtocol;
  let s={schema:2,state:'ready',rev:7,observedAt:Date.now(),cap:{libraryHome:true,libraryAlbums:true},catalog:[],rows:[]};
  const push=()=>w.listeners.push({[KEY]:{data:s}});
  push();w.nodes.catalogToggle.click();
  assert.equal(w.nodes.libraryHome.hidden,false);assert.equal(w.nodes.libraryPlaylists.hidden,true);
  w.nodes.libraryHome.click();const token=pack(7,OP.REFRESH,28);assert.equal(w.calls.at(-1)[1],token);
  s={...s,rev:8,ack:{token,status:'ok'},catalog:[{title:'Collection',kind:'album',open:true}]};push();
  const old=w.nodes.catalogResults.children[0].children[1];
  s={...s,rev:9,catalog:[{title:'Different collection',kind:'playlist',open:true}]};push();
  old.click();assert.equal(w.calls.length,1);
  w.nodes.catalogResults.children[0].children[1].click();
  assert.equal(w.calls.at(-1)[1],pack(9,OP.PLAYER,16));
});
test('lyrics control selects actual player view and does not display lyrics when disconnected',()=>{
  const w=open('widget/music-deck.html'),{KEY,OP,pack}=w.ctx.MusicProtocol;
  let s={schema:2,state:'ready',observedAt:Date.now(),rev:6,cap:{lyrics:true,upNext:true},rows:[]};
  const push=()=>w.listeners.push({[KEY]:{data:s}});push();
  w.nodes.lyricsTrack.click();const token=pack(6,OP.PLAYER,28);assert.equal(w.calls.at(-1)[1],token);
  s={...s,rev:7,lyricsOpen:true,lyricLine:'Sample active line',ack:{token,status:'ok'}};push();
  assert.equal(w.nodes.lyricLine.textContent,'Sample active line');
  assert.equal(w.nodes.lyricLine.hidden,false);
  w.nodes.lyricsTrack.click();assert.equal(w.calls.at(-1)[1],pack(7,OP.PLAYER,29));
  s={schema:2,state:'offline',observedAt:Date.now()+1};push();
  assert.equal(w.nodes.lyricLine.hidden,true);
  assert.doesNotMatch(w.nodes.lyricLine.textContent,/Sample active/);
});
test('recent replay requires explicit confirmation and its own current list revision',()=>{
  const w=open('widget/music-deck.html'),{KEY,OP,pack}=w.ctx.MusicProtocol;
  const dialog=w.ctx.document.getElementById('recentDialog');dialog.showModal=()=>{};dialog.close=()=>{};
  let s={schema:2,state:'ready',rev:45,recentRev:80,observedAt:Date.now(),cap:{recent:true},recentTracks:[{title:'Song A',artist:'Artist'}],rows:[]};
  const push=()=>w.listeners.push({[KEY]:{data:s}});push();
  w.nodes.recentToggle.click();w.nodes.recentResults.children[0].children[1].click();
  assert.equal(w.calls.length,0);
  s={...s,recentRev:81,recentTracks:[{title:'Replacement'}]};push();
  w.nodes.recentConfirm.click();assert.equal(w.calls.length,0);
  w.nodes.recentResults.children[0].children[1].click();w.nodes.recentConfirm.click();
  assert.equal(w.calls.at(-1)[1],pack(81,OP.PLAYER,30));
});
test('appearance controls stay local and swipe is opt-in, capability and revision checked',()=>{
  const w=open('widget/music-deck.html'),{KEY,OP,pack}=w.ctx.MusicProtocol;
  const dialog=w.ctx.document.getElementById('appearanceDialog');dialog.showModal=()=>{};dialog.close=()=>{};
  let state={schema:2,state:'ready',rev:18,observedAt:Date.now(),trackSerial:3,playback:'paused',cap:{next:true,previous:true},rows:[]};
  const push=()=>w.listeners.push({[KEY]:{data:state}});push();
  const down={pointerId:1,isPrimary:true,pointerType:'touch',clientX:150,clientY:10},up={...down,clientX:30};
  w.nodes.gestureArt.handlers.pointerdown(down);w.nodes.gestureArt.handlers.pointerup(up);assert.equal(w.calls.length,0);
  w.nodes.appearance.click();w.nodes.layoutSelect.value='compact';w.nodes['show-volume'].checked=false;
  w.nodes.swipeOpt.checked=true;w.nodes.appearanceForm.onsubmit({preventDefault(){}});
  assert.equal(w.nodes.deckRoot.dataset.layout,'compact');assert.equal(w.nodes.deckRoot.dataset.hide,'volume');assert.equal(w.nodes.deckRoot.dataset.swipe,'true');
  assert.equal(w.calls.length,0);
  w.nodes.gestureArt.handlers.pointerdown(down);state.rev++;push();w.nodes.gestureArt.handlers.pointerup(up);assert.equal(w.calls.length,0);
  w.nodes.gestureArt.handlers.pointerdown(down);w.nodes.gestureArt.handlers.pointerup(up);
  assert.equal(w.calls.at(-1)[1],pack(19,OP.NEXT,0));
});
test('YouTube video uses explicit playback instead of Music Resume, and provider switch is revision bound',()=>{
  const w=open('widget/music-deck.html'),{KEY,OP,pack}=w.ctx.MusicProtocol;
  let state={schema:2,state:'queue-unavailable',provider:'YouTube',rev:31,observedAt:Date.now(),playback:'paused',canWake:false,
    cap:{play:true,seek:true,volume:true,switchProvider:true},rows:[]};
  const push=()=>w.listeners.push({[KEY]:{data:state}});push();
  assert.equal(w.nodes.shuffle.hidden,true);assert.equal(w.nodes.next.hidden,true);
  assert.equal(w.nodes.switchProvider.hidden,false);
  w.nodes.play.click();assert.equal(w.calls.at(-1)[1],pack(31,OP.PLAYBACK,1));
  state={...state,rev:32,ack:{token:pack(31,OP.PLAYBACK,1),status:'ok'},playback:'playing'};push();
  w.nodes.switchProvider.click();assert.equal(w.calls.at(-1)[1],pack(32,OP.PLAYER,42));
});

test('discovery navigation keeps explicit sections and compact playback controls without sending commands',()=>{
  const w=open('widget/music-deck.html'),{KEY}=w.ctx.MusicProtocol;
  const push=()=>w.listeners.push({[KEY]:{data:{schema:2,state:'ready',rev:15,observedAt:Date.now(),
    cap:{play:true,catalogSearch:true,sleepTimer:true,recent:true},recentRev:15,rows:[]}}});
  push();assert.equal(w.nodes.queueToggle.getAttribute('aria-pressed'),'true');
  w.nodes.catalogToggle.click();assert.equal(w.nodes.deckRoot.dataset.view,'catalog');
  assert.equal(w.nodes.catalogToggle.textContent,'Catalog');assert.equal(w.nodes.deckRoot.dataset.browseExpanded,'false');
  w.nodes.browseExpand.click();assert.equal(w.nodes.deckRoot.dataset.browseExpanded,'true');push();
  assert.equal(w.nodes.deckRoot.dataset.browseExpanded,'true');
  w.nodes.recentToggle.click();assert.equal(w.nodes.deckRoot.dataset.view,'recent');
  assert.equal(w.nodes.deckRoot.dataset.browseExpanded,'false');
  w.nodes.queueToggle.click();assert.equal(w.nodes.deckRoot.dataset.view,'queue');
  assert.equal(w.nodes.browseExpand.hidden,true);assert.equal(w.calls.length,0);
  const dialog=w.nodes.optionsDialog;dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
  w.nodes.trackOptions.click();assert.equal(dialog.open,true);w.nodes.optionsClose.click();assert.equal(dialog.open,false);
});
