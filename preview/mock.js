// Standalone demo driver. This file is never included in the PhoneBox live widget.
window.IS_MUSIC_DEMO=true;
(() => {
  const {KEY,OP,unpack}=MusicProtocol;
  const seeds=[
    ['First Light','Mira Vale','Northern Rooms'],['Night Transit','Sienna Frame','After Hours'],['Sea Glass','Mira Vale','Northern Rooms'],
    ['Half Awake','Cloud Parade','Field Notes'],['Quiet Satellites','Sienna Frame','After Hours'],['Neon Bloom','Lake Avenue','Weekend Signals']
  ];
  function sleeve(i,size){
    const c=document.createElement('canvas');
    if(!c.getContext)return '';
    c.width=c.height=size;
    const g=c.getContext('2d');
    g.scale(size/180,size/180);
    // Flat print designs for the demo only. The live deck uses
    // the original player artwork and never applies a tint to it.
    const ink='#161719',paper='#f3edd9';
    function rect(color,x=0,y=0,w=180,h=180){g.fillStyle=color;g.fillRect(x,y,w,h);}
    function disc(color,x,y,r){g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();}
    function type(color,str,x,y,px){
      if(size<100)return;
      g.fillStyle=color;g.font='bold '+px+'px Arial, sans-serif';g.fillText(str,x,y);
    }
    switch(i){
      case 0:{
        const red='#ef4928';
        rect(red);
        type(ink,'MIRA VALE',10,17,10);
        type(ink,'NORTHERN ROOMS',10,34,15);
        // Receding doorways, printed with a single ink.
        for(let n=0;n<4;n++){
          const x=11+n*21,y=46+n*14;
          rect(ink,x,y,158-n*32,144);
          rect(red,x+13,y+8,138-n*32,144);
        }
        rect(ink,95,102,30,80);
        break;
      }
      case 1:
        rect('#293fc0');
        for(let n=0;n<5;n++)rect(paper,12+n*33,16,15,70+n*14);
        type(paper,'AFTER HOURS',11,168,16);break;
      case 2:
        rect('#a3d6c0');
        g.translate(90,90);g.rotate(-.55);
        for(let n=-1;n<=1;n++)rect('#144538',-68,n*42-14,136,28);
        break;
      case 3:
        rect(paper);disc(ink,65,74,56);disc('#ffa631',112,110,52);
        type(ink,'FIELD NOTES',10,166,12);break;
      case 4:
        rect(ink);disc('#c8b8f3',91,87,69);disc(ink,68,87,52);
        type(paper,'AFTER HOURS',12,168,11);break;
      case 5:
        rect('#e89fa8');g.translate(90,90);
        for(let n=0;n<8;n++){disc('#942432',0,-46,27);g.rotate(Math.PI/4);}
        disc(paper,0,0,22);break;
    }
    return c.toDataURL('image/webp',size<100 ? .64 : .94);
  }
  let entries=seeds.map(([title,artist,album],i)=>({title,artist,album,duration:180+i*19,art:sleeve(i,40),large:sleeve(i,180)}));
  if(window.location?.search==='?queue=71'){
    entries=Array.from({length:71},(_,i)=>({...entries[i%entries.length],title:entries[i%entries.length].title+' · '+(i+1)}));
  }
  if(window.location?.search==='?autoplay=1'){
    entries.push(...Array.from({length:34},(_,i)=>({...entries[i%6],title:entries[i%6].title+' · '+(i+7),autoplay:true})));
  }
  let page=0,sleepDeadline=0;
  const liked=new Set();
  let transfer=null,transferAck=null,catalog=[],lyricsOpen=false;const demoSource={};
  const collection=(title,kind,tracks)=>({title,artist:'Demo collection',kind,tracks});
  const actual=i=>pos+i+(i?page*29:0);
  let pos=0, position=44, playing=false,volume=66,repeat=0,shuffle=false,rev=87654,ack=null,last=Date.now();
  const listeners=new Set();
  const data={push:{}};
  const delay=ms=>new Promise(r=>setTimeout(r,ms));
  const track=()=>entries[pos];
  const upload=()=>{
    page=Math.max(0,Math.min(page,Math.ceil((entries.length-pos-1)/29)-1));
    const visible=[track(),...entries.slice(actual(1),actual(1)+29)];
    data.push[KEY]={data:{schema:2,rev,state:'ready',queueMode:'up-next',queuePage:page,queueOffset:pos,queueTotal:entries.length,
      track:track(),rows:visible.map((t,i)=>({...t,current:i===0,play:i>0,remove:i>0&&!t.autoplay,move:i>0&&!t.autoplay})),
      cap:{play:true,previous:pos>0,next:pos<entries.length-1,seek:true,shuffle:true,repeat:true,volume:true,refresh:true,sleepTimer:true,like:true,radio:true,catalogSearch:true,libraryHome:true,libraryLiked:true,libraryPlaylists:true,libraryAlbums:true,lyrics:true,upNext:true},
      sleepDeadline,lyricsOpen,lyricLine:lyricsOpen?['Sample lyric line','Demo playback follows the sample clock'][Math.floor(position/8)%2]:'',liked:liked.has(track()),searchTransfer:transferAck,catalog:catalog.map(t=>({title:t.title,artist:t.artist,kind:t.kind||'song',add:!t.kind,play:!t.kind,open:!!t.kind})),provider:'YouTube Music',art:track().large,playback:playing?'playing':'paused',position,duration:track().duration,volume,shuffleOn:shuffle,
      repeatMode:['Repeat off','Repeat all','Repeat one'][repeat],observedAt:Date.now(),ack}};
    listeners.forEach(fn=>fn(data.push));
  };
  upload();
  setInterval(()=>{
    const now=Date.now();
    if(playing){position=Math.min(track().duration,position+(now-last)/1000);}
    if(sleepDeadline&&now>=sleepDeadline){playing=false;sleepDeadline=0;}
    last=now;upload();
  },1000);
  window.phonebox={data,on(type,fn){if(type==='push')listeners.add(fn);},async run(id,token){
    await delay(150);
    const c=unpack(token),frame=MusicSearchWire.classify(token);
    if(frame){
      if(frame.type==='begin'&&c.rev===rev){
        const tag=1+crypto.getRandomValues(new Uint32Array(1))[0]%MusicSearchWire.MAX_TAG;
        transfer=MusicSearchWire.session(tag,Date.now(),demoSource);
        transferAck={status:'ready',tag,client:frame.client};upload();return true;
      }
      if(!transfer)return false;
      const tag=transfer.tag,result=MusicSearchWire.accept(transfer,frame,Date.now(),demoSource);
      if(result.status==='received')transferAck={status:'received',tag,seq:result.seq};
      else{
        transfer=null;transferAck={status:result.status,tag};
        if(result.status==='complete'){
          const q=result.query.toLowerCase();
          catalog=seeds.map(([title,artist,album],i)=>({title,artist,album,duration:180+i*19,art:sleeve(i,40),large:sleeve(i,180)}))
            .filter(t=>(t.title+' '+t.artist+' '+t.album).toLowerCase().includes(q));
        }
      }
      upload();return true;
    }
    let ok=true;
    if(!c||c.rev!==rev)ok=false;
    else {
      const {op,arg}=c;
      switch(op){
        case OP.PLAYBACK:playing=arg===1;break;
        case OP.PREVIOUS:pos=Math.max(0,pos-1);position=0;page=0;break;
        case OP.NEXT:pos=Math.min(entries.length-1,pos+1);position=0;page=0;break;
        case OP.SEEK:position=track().duration*arg/100;break;
        case OP.VOLUME:volume=arg;break;
        case OP.PAGE:page=arg;break;
        case OP.PLAYER:if(arg===28||arg===29)lyricsOpen=arg===28;else if(arg>=16&&catalog[arg-16]?.tracks)catalog=catalog[arg-16].tracks;else ok=false;break;
        case OP.SELECT:if(arg>=30&&arg<42){const item=catalog[arg-30];if(item&&!item.kind){entries=[{...item}];pos=0;page=0;position=0;playing=true;}else ok=false;}else if(entries[actual(arg)]&&arg>0){pos=actual(arg);page=0;position=0;playing=true;}else ok=false;break;
        case OP.REMOVE:if(entries[actual(arg)]&&arg>0)entries.splice(actual(arg),1);else ok=false;break;
        case OP.PLAY_NEXT:
        case OP.MOVE:{
          const from=actual(op===OP.PLAY_NEXT?arg:Math.floor(arg/32)),to=op===OP.PLAY_NEXT?pos+1:actual(arg%32);
          if(from>pos&&to>pos&&entries[from]&&entries[to]){
            const [entry]=entries.splice(from,1);entries.splice(to,0,entry);if(op===OP.PLAY_NEXT)page=0;
          }else ok=false;
          break;}
        case OP.SHUFFLE:{
          shuffle=!shuffle;
          const queued=entries.slice(pos+1).filter(t=>!t.autoplay);
          if(shuffle)entries.splice(pos+1,queued.length,...queued.reverse());
          break;}
        case OP.REPEAT:repeat=(repeat+1)%3;break;
        case OP.REFRESH:if(arg===1)sleepDeadline=0;else if(arg===9)liked.add(track());else if(arg===10)liked.delete(track());else if(arg>=16&&arg<=27){if(catalog[arg-16]&&!catalog[arg-16].kind)entries.push({...catalog[arg-16]});else ok=false;}else if(arg===28||arg===30||arg===31){catalog=arg===31?[collection('Sample albums','album',entries.slice(0,3))]:[collection('Weekend Mix','playlist',entries.slice(0,4))];}else if(arg===29)catalog=entries.filter(t=>liked.has(t));else if(arg===11){entries=[track(),...seeds.filter(([title])=>title!==track().title).map(([title,artist,album],i)=>({title,artist,album,duration:180+i*19,art:sleeve(i,40),large:sleeve(i,180)}))];pos=0;page=0;}else if(arg>=2&&arg<=8)sleepDeadline=Date.now()+[0,0,5,15,30,45,60,90,120][arg]*60000;break;
        default:ok=false;
      }
    }
    rev++;ack={token,status:ok?'ok':'error',detail:ok?'Applied':'Demo queue changed.'};upload();
  }};
})();
