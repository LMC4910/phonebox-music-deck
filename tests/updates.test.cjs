const test=require('node:test'),assert=require('node:assert/strict');
const {newerVersion,latestVersion}=require('../extension/updates.js');
test('desktop releases use numeric version order and skip invalid tags',()=>{
  assert.equal(newerVersion('1.10.0','1.9.9'),true);
  for(const tag of ['1.0.0','1.1.0','1.1.1-beta','2.0','2.0.0/other','01.2.0'])
    assert.equal(newerVersion(tag,'1.1.0'),false,tag);
});
test('checks are cached for a day, omit credentials and ignore drafts and prereleases',async()=>{
  const cache={},storage={get:async()=>cache,set:async value=>Object.assign(cache,value)};
  let calls=0,release={tag_name:'v1.2.0'};
  const request=async(url,options)=>{
    calls++;
    assert.equal(url,'https://api.github.com/repos/LMC4910/phonebox-music-deck/releases/latest');
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    return {ok:true,json:async()=>release};
  };
  const day=86400000;
  assert.equal(await latestVersion(storage,request,0),'1.2.0');
  assert.equal(await latestVersion(storage,request,day-1),'1.2.0');
  assert.equal(calls,1);
  release.draft=true;
  assert.equal(await latestVersion(storage,request,day),null);
  release={tag_name:'v1.2.0',prerelease:true};
  assert.equal(await latestVersion(storage,request,day*2),null);
  assert.equal(await latestVersion(storage,async()=>{throw Error('offline');},day*3),null);
  assert.equal(await latestVersion(storage,request,day*3+1),null);
  assert.equal(calls,3);
});
