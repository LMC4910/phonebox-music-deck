const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
(async()=>{
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1100,height:850}});
    const errors=[],actions=[];
    let store=false,verified=false,failCheck=false,failInstall=false;
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('http://127.0.0.1:9876/**',async route=>{
      const r=route.request(),file=new URL(r.url()).pathname.slice(1)||'index.html';
      if(file!=='setup')return route.fulfill({path:path.join('installer',file)});
      assert.equal(r.headers()['x-music-deck'],'fixture');
      const {action,port}=r.postDataJSON();
      actions.push(action);
      let json={};
      if(action==='inspect')json={os:'Windows',cpu:'x64',chrome:true,apps:['Profile 1'],profiles:['Default','Profile 1'],
        version:'1.1.0',upgrade:store,previous:'1.0.0',port:port||8765,agentError:port===9876?'':'PhoneBox unavailable'};
      if(action==='inspect'&&failCheck)json={error:'Agent check interrupted.'};
      if(action==='install')json=failInstall?{error:'Agent version changed.'}:{folder:'/example/Music Deck/extension',port,store:store?'a'.repeat(32):''};
      if(action==='verify'&&!verified)json={error:'Open a player and try again.'};
      await route.fulfill({json});
    });
    for(store of [false,true]){
      await page.goto('about:blank');
      await page.goto('http://127.0.0.1:9876/#fixture');
      await page.getByText('Unavailable',{exact:true}).waitFor();
      assert.ok(await page.isDisabled('#install'));
      await page.fill('#port','9876');
      await page.getByRole('button',{name:'Check again',exact:true}).click();
      await page.getByText('Connected',{exact:true}).waitFor();
      assert.equal(await page.textContent('#install'),store?'Update Music Deck':'Install Music Deck');
      failCheck=true;await page.getByRole('button',{name:'Check again',exact:true}).click();
      await page.getByText('Agent check interrupted.').waitFor();
      assert.ok(await page.isDisabled('#install'));
      failCheck=false;await page.getByRole('button',{name:'Check again',exact:true}).click();
      await page.getByText('Connected',{exact:true}).waitFor();
      failInstall=true;await page.click('#install');
      await page.getByText('Agent version changed. Check again before retrying installation.').waitFor();
      assert.ok(await page.isDisabled('#install'));
      failInstall=false;await page.getByRole('button',{name:'Check again',exact:true}).click();
      await page.getByText('Connected',{exact:true}).waitFor();
      if(process.env.SCREENSHOTS&&!store)await page.screenshot({path:'build/installer.png'});
      await page.click('#install');
      await page.waitForSelector('#chromeStep');
      assert.match(await page.textContent('#profile'),/Profile 1/);
      assert.equal(await page.isVisible('#store'),store);
      assert.equal(await page.isVisible('#unpacked'),!store);
      await page.setViewportSize({width:320,height:700});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.click('#continue');
      assert.match(await page.textContent('#verifyHelp'),/select Save changes/);
      verified=false;
      await page.click('#verify');
      await page.getByText('Open a player and try again.').waitFor();
      verified=true;
      await page.click('#verify');
      await page.click('#finish');
      await page.getByText('Setup closed.',{exact:false}).waitFor();
      assert.deepEqual(actions.splice(0),['inspect','inspect','inspect','inspect','install','inspect','install','verify','verify','finish']);
    }
    assert.deepEqual(errors,[]);
    console.log('Desktop setup, custom port, upgrade, both approval paths and verification passed.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
