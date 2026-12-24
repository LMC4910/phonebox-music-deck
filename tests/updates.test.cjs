const test=require('node:test'),assert=require('node:assert/strict');
const {newerVersion,releaseVersions,selectRelease,latestVersions}=require('../extension/updates.js');
const stable=tag_name=>({tag_name,draft:false,prerelease:false});
const preview=tag_name=>({tag_name,draft:false,prerelease:true});
test('desktop releases use numeric version order and skip invalid tags',()=>{
  assert.equal(newerVersion('1.10.0','1.9.9'),true);
  for(const tag of ['1.0.0','1.1.0','1.1.1-beta','2.0','2.0.0/other','01.2.0'])
    assert.equal(newerVersion(tag,'1.1.0'),false,tag);
});
test('community previews are opt-in and only exact public tags are candidates',()=>{
  const releases=[stable('v1.0.0'),preview('community-v1.1.1'),preview('v9.0.0'),stable('community-v9.0.0'),
    {...stable('v8.0.0'),draft:true},preview('community-v2.0.0/other'),preview('community-v01.2.0'),
    preview('community-v1.1.10'),preview('community-v1.1.2'),null,{tag_name:'v9.0.0'}];
  const versions=releaseVersions(releases);
  assert.deepEqual(versions,{stable:'1.0.0',community:'1.1.10'});
  assert.deepEqual(selectRelease(versions,false),{version:'1.0.0',community:false});
  assert.deepEqual(selectRelease(versions,true),{version:'1.1.10',community:true});
  assert.deepEqual(selectRelease(releaseVersions([stable('v1.1.10'),preview('community-v1.1.10')]),true),{version:'1.1.10',community:false});
  assert.equal(selectRelease(releaseVersions([preview('community-v1.1.1')]),false),null);
  assert.equal(releaseVersions({tag_name:'v1.2.0'}),null);
});
test('a single daily public request caches both channels and caches failures',async()=>{
  const cache={},storage={get:async()=>cache,set:async value=>Object.assign(cache,value)};
  let calls=0,releases=[stable('v1.0.0'),preview('community-v1.1.1')];
  const request=async(url,options)=>{
    calls++;
    assert.equal(url,'https://api.github.com/repos/LMC4910/phonebox-music-deck/releases?per_page=30');
    assert.equal(options.credentials,'omit');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.redirect,'error');
    return {ok:true,json:async()=>releases};
  };
  const day=86400000;
  const expected={stable:'1.0.0',community:'1.1.1'};
  assert.deepEqual(await latestVersions(storage,request,0),expected);
  assert.deepEqual(await latestVersions(storage,request,day-1),expected);
  assert.equal(calls,1);
  releases=[{...stable('v1.2.0'),draft:true}];
  assert.deepEqual(await latestVersions(storage,request,day),{stable:null,community:null});
  releases={tag_name:'v1.2.0'};
  assert.equal(await latestVersions(storage,request,day*2),null);
  assert.equal(await latestVersions(storage,async()=>{throw Error('offline');},day*3),null);
  assert.equal(await latestVersions(storage,request,day*3+1),null);
  assert.equal(calls,3);
});
test('old cache does not trigger a second request on upgrade before its day expires',async()=>{
  const cache={releaseCheck:{at:100,version:'1.0.0'}},storage={get:async()=>cache,set:async value=>Object.assign(cache,value)};
  assert.deepEqual(await latestVersions(storage,()=>{throw Error('should not check');},101),{stable:'1.0.0',community:null});
});

test('version panel links to all downloads and opts into community updates without another request',async()=>{
  const fs=require('node:fs'),vm=require('node:vm');
  const source=fs.readFileSync(__dirname+'/../extension/updates.js','utf8');
  const html=fs.readFileSync(__dirname+'/../extension/setup.html','utf8');
  assert.match(html,/id="release" href="https:\/\/github\.com\/LMC4910\/phonebox-music-deck\/releases"/);
  assert.match(html,/id="communityUpdates"/);
  const nodes={},cache={autoUpdates:false};
  const document={querySelector:id=>nodes[id]??={classList:{add(){},remove(){}},setAttribute(){},hidden:true}};
  let requests=0;
  const chrome={runtime:{getManifest:()=>({version:'1.1.0'})},storage:{
    local:{get:async()=>cache,set:async v=>Object.assign(cache,v)},session:{get:async()=>({desktopVersion:'1.1.0'})}
  }};
  const fetch=async()=>{requests++;return {ok:true,json:async()=>[stable('v1.0.0'),preview('community-v1.1.1')]};};
  const context=vm.createContext({chrome,document,fetch,AbortSignal,URL});
  await vm.runInContext(source.replace('else void desktopUpdates();','else desktopUpdates();'),context);
  // Script starts synchronously and awaits extension storage.
  await new Promise(resolve=>setImmediate(resolve));
  const auto=nodes['#autoUpdates'],community=nodes['#communityUpdates'],button=nodes['#version'],link=nodes['#release'];
  assert.equal(community.checked,false);assert.equal(community.disabled,true);
  assert.equal(button.textContent,'v1.1.0');assert.equal(requests,0);
  assert.equal(link.href,'https://github.com/LMC4910/phonebox-music-deck/releases');
  auto.checked=true;await auto.onchange();
  assert.equal(requests,1);assert.equal(button.textContent,'v1.1.0');
  community.checked=true;await community.onchange();
  assert.equal(requests,1);assert.equal(button.textContent,'Update to v1.1.1');
  assert.equal(link.href,'https://github.com/LMC4910/phonebox-music-deck/releases/tag/community-v1.1.1');
  assert.match(nodes['#updateStatus'].textContent,/unsigned, Windows x64/);
  community.checked=false;await community.onchange();
  assert.equal(requests,1);assert.equal(button.textContent,'v1.1.0');
  auto.checked=false;await auto.onchange();
  assert.equal(requests,1);assert.equal(community.disabled,true);
  assert.equal(link.href,'https://github.com/LMC4910/phonebox-music-deck/releases');
});
