// Two headless browser launches in one disposable profile. Use a regular web
// worker for the extension logic, with fake Chrome APIs and a loopback feed.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {once}=require('node:events');
const root=path.resolve(__dirname,'..');
const scripts=['worker.js','protocol.js','discovery.js','artwork.js','recovery.js','sleep-timer.js','search-wire.js'];
function fixture(){
  self.onmessage=({data})=>{
    let reply;
    self.chrome={
      storage:{local:{get:async()=>data},session:{set:async status=>postMessage(status)}},
      tabs:{query:async()=>[{id:17}],sendMessage:async(id,msg)=>{
        if(msg.type!=='capture')throw Error('Unexpected player command');
        return (await fetch('/sample',{cache:'no-store'})).json();
      }},
      runtime:{onMessage:{addListener(){}},connectNative(){
        postMessage({connected:true});
        return {onMessage:{addListener(fn){reply=fn;}},onDisconnect:{addListener(){}},
          postMessage(message){
            if(message.state)postMessage({snapshot:message.state});
            reply({ok:true,stream:true});
          }};
      }}
    };
    importScripts('worker.js');
  };
}
async function main(){
  let rev=11;
  const server=http.createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store');
    if(req.url==='/sample'){
      const title='Song '+rev;
      return res.end(JSON.stringify({schema:2,state:'ready',rev,observedAt:Date.now(),
        playback:'playing',track:{title},rows:[{title,current:true}],position:rev,duration:120,cap:{play:true}}));
    }
    if(req.url==='/'){
      res.setHeader('Content-Type','text/html');
      return res.end(fs.readFileSync(path.join(root,'widget/music-deck.html')));
    }
    res.setHeader('Content-Type','text/javascript');
    if(req.url==='/fixture.js')return res.end('('+fixture.toString()+')()');
    const file=req.url.slice(1);
    if(scripts.includes(file))return res.end(fs.readFileSync(path.join(root,'extension',file)));
    res.writeHead(404);res.end();
  });
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'deck-recovery-'));
  try{
    server.listen(0,'127.0.0.1');await once(server,'listening');
    for(const restart of [false,true]){
      const context=await chromium.launchPersistentContext(dir,{headless:true,channel:process.env.DECK_BROWSER||undefined});
      try{
        const page=context.pages()[0]||await context.newPage();
        const errors=[];
        page.on('pageerror',e=>errors.push(String(e)));
        await page.addInitScript(()=>{
          window.phonebox={on(event,fn){if(event==='push')window.push=fn;},run(){throw Error('Unexpected shortcut');}};
        });
        await page.goto('http://127.0.0.1:'+server.address().port);
        await page.evaluate(restart=>{
          if(!restart)localStorage.config=JSON.stringify({enabled:true,port:8765});
          const worker=new Worker('/fixture.js');
          window.connections=0;
          worker.onmessage=({data})=>{
            if(data.connected)window.connections++;
            if(data.snapshot)push({music_deck_v2:{data:data.snapshot}});
          };
          worker.postMessage(JSON.parse(localStorage.config));
        },restart);
        const live=()=>page.waitForFunction(title=>document.querySelector('#badge').textContent==='Playing'&&
          document.querySelector('li')?.textContent.includes(title),'Song '+rev,{timeout:10000});
        await live();
        if(!restart){
          await context.setOffline(true);
          rev++;
          assert.equal(await page.evaluate(()=>fetch('/sample').then(()=>false,()=>true)),true);
          await page.waitForFunction(()=>document.querySelector('#badge').textContent==='Standby',null,{timeout:12500});
          assert.equal(await page.textContent('#at'),'0:00');
          assert.equal(await page.locator('li').count(),0);
          await context.setOffline(false);
          await live();
          console.log('Feed loss cleared playback and reconnection restored the updated queue.');
        }
        assert.equal(await page.evaluate(()=>window.connections),1);
        assert.deepEqual(errors,[]);
        rev++;
      }finally{await context.close();}
    }
    console.log('Browser restart restored saved test configuration and discovered the new song once.');
  }finally{
    server.close();
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:4});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
