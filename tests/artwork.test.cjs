const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({detailed=false}={}){
  const requests=[];
  const ctx=vm.createContext({
    URL,Blob,AbortSignal,btoa,
    fetch:async(url,options)=>{
      requests.push({url,options});
      return new Response(new Uint8Array([1]),{headers:{'Content-Type':'image/webp'}});
    },
    createImageBitmap:async()=>({width:100,height:50,close(){}}),
    OffscreenCanvas:class {
      constructor(size){this.size=size;}
      getContext(){return {drawImage(){}};}
      async convertToBlob(){
        const length=detailed?(this.size>128?18000:this.size>40?8000:this.size>24?1400:580):2;
        const bytes=new Uint8Array(length).fill(this.size);bytes[1]=requests.length;
        return new Blob([bytes],{type:'image/webp'});
      }
    }
  });
  for(const name of ['protocol','artwork'])
    vm.runInContext(fs.readFileSync(__dirname+'/../extension/'+name+'.js','utf8'),ctx);
  return {art:ctx.MusicArtwork,requests,ctx};
}
test('busy images shrink to fit a main cover and all 30 rows within budget',async()=>{
  const {art,requests}=fixture({detailed:true});
  const sample={art:'https://i.ytimg.com/main',rows:Array.from({length:30},(_,i)=>({art:'https://i.ytimg.com/'+i}))};
  for(let i=0;i<11;i++){art.project(sample);await flush();}
  const state=art.project(sample);
  assert.ok(state.art&&state.art.length<=16100);
  assert.ok(state.rows.every(r=>r.art&&r.art.length<=800));
  assert.equal(requests.length,31);
});
test('lazy artwork uses only matching queue metadata and ignores stale replies',async()=>{
  const {art,ctx}=fixture();
  const row={title:'Track',artist:'Artist',art:''};
  const sample={queueOffset:1,rows:[row]};
  const el={querySelector:s=>({textContent:s.startsWith('.song-title')?'Track':'Artist'}),data:{videoId:'abcdefghijk'}};
  ctx.location={origin:'https://music.youtube.com'};
  ctx.document={querySelector:()=>({querySelectorAll:()=>[el,el]})};
  let calls=0;
  ctx.chrome={scripting:{executeScript:async opts=>{
    calls++;
    assert.equal(opts.world,'MAIN');assert.equal(opts.target.tabId,7);assert.equal(opts.args[0][0],1);
    return [{result:opts.func(...opts.args)}];
  }}};
  art.fillMissing(7,sample);await flush();art.fillMissing(7,sample);
  assert.equal(calls,1);assert.equal(row.art,'https://i.ytimg.com/vi/abcdefghijk/default.jpg');
  const other={queueOffset:1,rows:[{...row,art:'',title:'Changed'}]};
  art.fillMissing(7,other);await flush();art.fillMissing(7,other);
  assert.equal(other.rows[0].art,'');
  row.art='';art.fillMissing(7,sample);art.clear();await flush();art.fillMissing(7,sample);
  assert.equal(row.art,'');
});
test('the active video supplies the main cover without using duplicate titles to authorize edits',async()=>{
  const {art,ctx}=fixture();
  const sample={queueOffset:0,track:{title:'Track'},rows:['a','b'].map(key=>({title:'Track',artist:'Artist',art:'https://i.ytimg.com/'+key}))};
  ctx.location={origin:'https://music.youtube.com'};
  ctx.document={querySelector:s=>s.includes('movie_player')?{getVideoData:()=>({video_id:'abcdefghijk'})}:
    s==='ytmusic-player-bar'?{querySelector:()=>({textContent:'Track'})}:null};
  ctx.chrome={scripting:{executeScript:async opts=>[{result:opts.func(...opts.args)}]}};
  art.fillMissing(7,sample);await flush();art.fillMissing(7,sample);
  assert.equal(sample.art,'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg');
  assert.ok(!sample.rows.some(r=>r.current||r.remove||r.move));
  const changed={...sample,art:'',track:{title:'Changed'}};
  art.fillMissing(7,changed);await flush();art.fillMissing(7,changed);
  assert.equal(changed.art,'');
});
test('covers are cached without credentials, stripped before delivery and keyed independently of row order',async()=>{
  const {art,requests}=fixture();
  const sample={art:'https://lh3.googleusercontent.com/album',rows:[{art:'https://i.ytimg.com/a'}]};
  assert.ok(!JSON.stringify(art.project(sample)).includes('https'));
  await flush();
  const first=art.project(sample);
  assert.match(first.art,/^data:image\/webp;base64,/);
  assert.notEqual(first.art,first.rows[0].art);
  sample.rows.unshift({art:'https://i.ytimg.com/b'});
  const second=art.project(sample);
  assert.equal(second.rows[0].art,'');assert.equal(second.rows[1].art,first.rows[0].art);
  await flush();
  assert.notEqual(art.project(sample).rows[0].art,first.rows[0].art);
  assert.equal(requests.length,3);
  assert.ok(requests.every(({options:o})=>o.credentials==='omit'&&o.redirect==='error'&&o.referrerPolicy==='no-referrer'));
  art.clear();assert.equal(art.project(sample).art,'');
});
test('untrusted sources never cause a network request and in-flight downloads are capped',async()=>{
  const {art,requests}=fixture();
  const rows=['https://i.ytimg.com.example.com/a','https://username@i.ytimg.com/a','http://i.ytimg.com/a',
    'file:///a','https://lh3.googleusercontent.com:1234/a','data:image/webp;base64,AAAA'].map(art=>({art}));
  art.project({rows});await flush();art.project({rows});await flush();
  assert.equal(requests.length,0);
  const queue={rows:Array.from({length:30},(_,i)=>({art:'https://i.ytimg.com/'+i}))};
  art.project(queue);art.project(queue);
  assert.equal(requests.length,3);
});
