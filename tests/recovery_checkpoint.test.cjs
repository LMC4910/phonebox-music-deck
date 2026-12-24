const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx=vm.createContext({});
vm.runInContext(fs.readFileSync(__dirname+'/../extension/recovery.js','utf8'),ctx);
const policy=ctx.MusicRecovery;
const now=1700000000000,identity={video:'AbCdEfGhI01',entry:'entry-1'};
const sample={recoveryIdentity:identity,playback:'paused',clockSource:'player',position:78.23,duration:181.5,localActionAt:0,cap:{seek:true}};
const saved=policy.checkpoint(sample,'Profile 1',now-5000);
const resumed={...sample,position:0.3};
const opts={profile:'Profile 1',now,sent:now-1000,single:true,cold:true};
test('retain only bounded identity and clock, not listening history or arbitrary properties',()=>{
  assert.deepEqual({...policy.checkpoint({...sample,track:{title:'private'},url:'private',rows:[1]},'Profile 1',now)},
    {video:'AbCdEfGhI01',entry:'entry-1',position:78.2,duration:181.5,profile:'Profile 1',savedAt:now});
  for(const bad of [{position:0},{position:178},{position:-2},{duration:Infinity},{clockSource:'pending'},
    {playback:'buffering'},{signedOut:true},{recoveryIdentity:{...identity,entry:''}}]){
    assert.equal(policy.checkpoint({...sample,...bad},'Profile 1',now),null);
  }
});
test('only a cold explicit resume can seek an already restored, exact paused track at its start',()=>{
  assert.equal(policy.target(saved,resumed,opts),78.2);
  for(const bad of [{single:false},{cold:false},{profile:'Default'},{sent:now+3},{sent:now-15000}])
    assert.equal(policy.target(saved,resumed,{...opts,...bad}),null);
  for(const bad of [{playback:'playing'},{position:5},{clockSource:'pending'},{duration:183},
    {signedOut:true},{cap:{seek:false}},{localActionAt:opts.sent},
    {localActionAt:undefined},{recoveryIdentity:{...identity,entry:'entry-2'}},
    {recoveryIdentity:{...identity,video:'AbCdEfGhI02'}}])
    assert.equal(policy.target(saved,{...resumed,...bad},opts),null);
});
test('expired, future, malformed and post-request checkpoints cannot be restored',()=>{
  for(const bad of [{savedAt:now-86400001},{savedAt:now+1},{savedAt:opts.sent},
    {position:Infinity},{position:1},{duration:90,position:89},{entry:''},{video:'invalid'}])
    assert.equal(policy.target({...saved,...bad},resumed,opts),null);
});
