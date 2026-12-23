// The real popup document with isolated extension storage and worker replies.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const {compareScreenshots}=require('./visual_compare.cjs');
const {version}=require('../extension/manifest.json');

(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:360,height:600}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(version=>{
      window.messages=[];
      const local={enabled:true,port:8765,launch:false,autoUpdates:false,
        deckLog:[{time:'2026-01-01T00:00:01.000Z',event:'chrome.apply'}]};
      window.chrome={
        runtime:{id:'test',getManifest:()=>({version}),sendMessage:async m=>{
          messages.push(m);
          if(m.type==='diagnostics'){
            if(window.offline)throw Error('Disconnected');
            return {entries:[{time:'2026-01-01T00:00:00.000Z',event:'bridge.start'}]};
          }
          if(m.type==='checkSetup')return window.checkResult||{missing:'page and shortcut',repairVersion:'7'};
          if(m.type==='repairSetup')return {ok:true};
          if(window.fail)return {error:'PhoneBox is unavailable.'};
          if(m.type==='reload')return {pending:true};
          return {};
        }},
        storage:{
          local:{get:async()=>local,set:async value=>Object.assign(local,value)},
          session:{get:async()=>({bridgeStatus:'Connected to PhoneBox · Live commands · 30 of 30 covers found, 30 prepared'})},
          onChanged:{addListener(fn){window.storageChange=fn;}}
        }
      };
    },version);
    await page.goto(pathToFileURL(path.resolve('extension/setup.html')).href);
    assert.equal(await page.textContent('#version'),'v'+version);
    await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Connected'));
    // Normalize transient pointer/focus and scroll state before both captures.
    // Opening the details can scroll the viewport or expose a native scrollbar.
    async function collapsedView(name){
      await page.mouse.move(0,0);
      await page.evaluate(async()=>{
        document.activeElement?.blur();window.scrollTo(0,0);
        await document.fonts.ready;
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      assert.equal(await page.locator('details.history').evaluate(el=>el.open),false);
      assert.equal(await page.evaluate(()=>window.scrollY),0);
      return page.screenshot({animations:'disabled',caret:'hide',
        style:'html { scrollbar-color: transparent transparent; }',
        ...(process.env.SCREENSHOTS?{path:'build/setup-'+name+'.png'}:{})});
    }
    const collapsed=await collapsedView('collapsed');
    await page.locator('details.history summary').click();
    assert.equal(await page.isChecked('#recentHistory'),false);
    assert.equal(await page.isChecked('#youtubeWeb'),false);
    await page.locator('details.history summary').click();
    const restored=await collapsedView('restored');
    await compareScreenshots(page,collapsed,restored,'Setup screenshot changed after closing optional controls');

    let updateRequests=0;
    await page.route('https://api.github.com/**',r=>{updateRequests++;return r.fulfill({json:[{tag_name:'v9.1.0',draft:false,prerelease:false},{tag_name:'community-v9.2.0',draft:false,prerelease:true}],headers:{'Access-Control-Allow-Origin':'*'}});});
    await page.click('#version');
    await page.click('#autoUpdates');
    await page.getByText('Update to v9.1.0').waitFor({timeout:3000});
    assert.equal(await page.isChecked('#communityUpdates'),false);
    assert.match(await page.getAttribute('#release','href'),/releases\/tag\/v9.1.0$/);
    await page.click('#communityUpdates');
    await page.getByText('Update to v9.2.0').waitFor({timeout:3000});
    assert.match(await page.textContent('#updateStatus'),/unsigned, Windows x64/);
    assert.match(await page.getAttribute('#release','href'),/releases\/tag\/community-v9.2.0$/);
    assert.equal(updateRequests,1);
    await page.click('#communityUpdates');
    await page.getByText('Update to v9.1.0').waitFor({timeout:3000});
    await page.click('#autoUpdates');
    assert.equal(await page.getAttribute('#release','href'),'https://github.com/LMC4910/phonebox-music-deck/releases');
    await page.click('#version');
    assert.equal(await page.isVisible('#updates'),false);
    async function checkBounds(width){
      await page.setViewportSize({width,height:600});
      const bounds=await page.evaluate(()=>({width:document.documentElement.scrollWidth,
        bottom:document.querySelector('#save').getBoundingClientRect().bottom}));
      assert.ok(bounds.width<=width&&bounds.bottom<=600,`Popup at ${width}px: ${JSON.stringify(bounds)}`);
    }
    for(const width of [360,320,800])await checkBounds(width);
    await page.setViewportSize({width:360,height:600});
    await page.click('#check');
    assert.equal(await page.textContent('#repair'),'Restore page and shortcut');
    assert.equal(await page.evaluate(()=>messages.length),1);
    assert.equal(await page.evaluate(()=>messages[0].type),'checkSetup');
    for(const width of [320,360])await checkBounds(width);
    await page.evaluate(()=>storageChange({bridgeStatus:{newValue:'Standby'}},'session'));
    assert.equal(await page.isVisible('#repair'),true);
    if(process.env.SCREENSHOTS)await page.screenshot({path:'build/setup-restore.png'});
    await page.click('#repair');
    assert.equal(await page.isVisible('#repair'),false);
    assert.match(await page.textContent('#diagnosis'),/Restored/);
    assert.deepEqual(await page.evaluate(()=>messages.at(-1)),{type:'repairSetup',repairVersion:'7',port:8765});
    await page.evaluate(()=>window.checkResult={error:'Close Settings and retry.'});
    await page.click('#check');
    assert.equal(await page.textContent('#diagnosis'),'Close Settings and retry.');
    assert.equal(await page.isVisible('#repair'),false);
    await page.evaluate(()=>window.checkResult={ok:true});
    await page.click('#check');
    assert.match(await page.textContent('#diagnosis'),/Desktop bridge connected/);
    await page.evaluate(()=>messages.length=0);
    const launch=page.getByRole('switch',{name:/Launch on resume/});
    await launch.focus();await page.keyboard.press('Space');
    assert.equal(await launch.isChecked(),true);
    assert.equal(await page.textContent('#diagnosis'),'');
    await page.click('#check');
    assert.match(await page.textContent('#diagnosis'),/Save changes/);
    await page.fill('#profile','Wrong');
    await page.click('#save');
    assert.equal(await page.evaluate(()=>messages.length),0);
    await page.fill('#profile','Profile 1');
    await page.fill('#port','9090');
    await page.evaluate(()=>storageChange({port:{newValue:1111}},'local'));
    await page.click('#save');
    assert.deepEqual(await page.evaluate(()=>messages[0]),{type:'configure',enabled:true,port:9090,launch:true,profile:'Profile 1',restorePosition:false,recentHistory:false,youtubeWeb:false});
    assert.equal(await page.textContent('#save'),'Saved');
    const remember=page.getByRole('switch',{name:/Remember exact position/});
    assert.equal(await remember.isChecked(),false);
    await remember.focus();await page.keyboard.press('Space');await page.click('#save');
    assert.equal(await page.evaluate(()=>messages.at(-1).restorePosition),true);
    await page.click('#enable');
    assert.equal(await page.textContent('#save'),'Save changes');
    await page.click('#save');
    assert.equal(await page.evaluate(()=>messages.at(-1).restorePosition),false);
    assert.equal(await remember.isChecked(),false);
    await page.evaluate(()=>storageChange({bridgeStatus:{newValue:'Connected'}},'session'));
    assert.equal(await page.textContent('#status'),'Sharing disabled.');
    await page.evaluate(()=>window.fail=true);
    await page.click('#enable');await page.click('#save');
    assert.equal(await page.textContent('#status'),'PhoneBox is unavailable.');
    assert.equal(await page.getAttribute('#status','data-state'),'error');
    await page.evaluate(()=>window.fail=false);
    for(const offline of [false,true]){
      await page.evaluate(value=>window.offline=value,offline);
      const pending=page.waitForEvent('download',{timeout:5000});
      await page.getByRole('button',{name:'Download logs'}).click();
      const download=await pending;
      assert.match(download.suggestedFilename(),/^music-deck-.+\.jsonl$/);
      const data=require('node:fs').readFileSync(await download.path(),'utf8');
      const events=data.trim().split('\n').map(line=>JSON.parse(line).event);
      assert.deepEqual(events,offline?['chrome.apply']:['bridge.start','chrome.apply']);
      assert.doesNotMatch(data,/8765|Profile 1/);
    }
    await page.click('#reload');
    assert.equal(await page.evaluate(()=>messages.at(-1).type),'reload');
    assert.deepEqual(errors,[]);
    console.log('Popup passed sizing, setup check, repair, keyboard, profile validation, save, disabled sharing, error and reload checks.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
