const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/../extension/setup.js','utf8');
async function popup(worker,enabled){
  const nodes={},document={querySelector:id=>nodes[id]??={addEventListener(type,fn){this[type]=fn;}}};
  let reloads=0;
  const chrome={runtime:{id:'test',getManifest:()=>({version:'0.8.0'}),reload(){reloads++;},sendMessage:worker},
    storage:{local:{get:async()=>({enabled})},session:{get:async()=>({bridgeStatus:'30 covers prepared'})},
      onChanged:{addListener(){}}}};
  await vm.runInNewContext(source,{chrome,document});
  return {nodes,reloads:()=>reloads};
}
test('popup shows the running version and lets the worker wait for pending commands',async()=>{
  const p=await popup(async m=>{assert.equal(m.type,'reload');return {pending:true};},true);
  assert.equal(p.nodes['#version'].textContent,'v0.8.0');
  assert.equal(p.nodes['#status'].textContent,'30 covers prepared');
  await p.nodes['#reload'].click();
  assert.equal(p.reloads(),0);
});
test('older workers and disabled sessions can reload from the popup without enabling sharing',async()=>{
  for(const worker of [async()=>undefined,async()=>{throw Error('No receiver');}]){
    const p=await popup(worker,false);
    assert.equal(p.nodes['#status'].textContent,'Sharing disabled.');
    await p.nodes['#reload'].click();
    assert.equal(p.reloads(),1);
    assert.equal(p.nodes['#enable'].checked,false);
  }
});
