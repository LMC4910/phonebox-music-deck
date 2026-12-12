const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {spawn,spawnSync}=require('node:child_process');
require('../extension/protocol.js');
const P=globalThis.MusicProtocol;
const base=path.resolve(__dirname,'../bridge'), python=process.env.PYTHON||(process.platform==='win32'?'python':'python3');
async function bridge(t){
  const local=fs.mkdtempSync(path.join(os.tmpdir(),'music-deck-'));
  const env={...process.env,LOCALAPPDATA:local,PYTHONDONTWRITEBYTECODE:'1'};
  let last=null;
  const server=http.createServer(async(req,res)=>{
    let body='';for await(const chunk of req)body+=chunk;
    last={url:req.url,method:req.method,data:body?JSON.parse(body):null,origin:req.headers.origin};res.end('{}');
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const port=server.address().port, proc=spawn(python,['-I',path.join(base,'host.py')],{env});
  t.after(async()=>{proc.stdin.end();await new Promise(r=>proc.once('close',r));await new Promise(r=>server.close(r));fs.rmSync(local,{recursive:true,force:true});});
  let bytes=Buffer.alloc(0);const waiting=[];
  proc.stdout.on('data',chunk=>{
    bytes=Buffer.concat([bytes,chunk]);
    while(bytes.length>=4&&bytes.length>=4+bytes.readUInt32LE(0)){
      const size=bytes.readUInt32LE(0),json=JSON.parse(bytes.subarray(4,4+size));
      bytes=bytes.subarray(4+size);waiting.shift()(json);
    }
  });
  const send=value=>new Promise(r=>{
    const body=Buffer.from(JSON.stringify({port,...value})),header=Buffer.alloc(4);header.writeUInt32LE(body.length);
    waiting.push(r);proc.stdin.write(Buffer.concat([header,body]));
  });
  const submit=token=>spawnSync(python,['-I',path.join(base,'command.py'),String(token)],{env}).status;
  return {send,submit,get last(){return last;}};
}
test('native host publishes state and polls one exact PhoneBox command through the CLI',async t=>{
  const b=await bridge(t), rev=13, token=P.pack(rev,P.OP.REMOVE,2);
  assert.equal(b.submit(token),0);
  assert.equal(b.submit(P.pack(rev,P.OP.MOVE,34)),1);
  const state={schema:2,rev,state:'ready',track:{title:'Current',secret:'none'},observedAt:Date.now(),
    rows:[{title:'Next',artist:'Singer',remove:true}],art:'https://wrong.example/',cookies:'never'};
  assert.equal((await b.send({op:'exchange',active:true,state})).token,token);
  assert.equal(b.last.url,'/api/push/music_deck_v2?ttl=35');
  assert.equal(b.last.data.rows[0].title,'Next');assert.equal(b.last.data.cookies,undefined);
  assert.equal(b.last.data.track.secret,undefined);assert.equal(b.last.data.art,undefined);
  assert.equal(b.last.origin,undefined);
  assert.equal((await b.send({op:'exchange',active:true})).token,null);
  await b.send({op:'publish',state:{...state,ack:{token,status:'ok',detail:'Applied'}}});
  assert.deepEqual(b.last.data.ack,{token,status:'ok',detail:'Applied'});
  await b.send({op:'clear'});
  assert.equal(b.last.method,'DELETE');assert.equal(b.last.url,'/api/push/music_deck_v2');
});
test('refuses invalid commands and discards pending input when no unique PWA is active',async t=>{
  const b=await bridge(t), token=P.pack(50,P.OP.NEXT);
  for(const invalid of ['1','123e10','3 & calc','-1','999999999999'])assert.equal(b.submit(invalid),1);
  assert.equal(b.submit(token),0);
  assert.equal((await b.send({op:'exchange',active:false})).token,null);
  assert.equal((await b.send({op:'exchange',active:true})).token,null);
  assert.equal((await b.send({op:'other'})).ok,false);
  assert.equal((await b.send({op:'publish',state:{schema:2,state:'different'}})).ok,false);
  assert.equal(b.last,null);
});
