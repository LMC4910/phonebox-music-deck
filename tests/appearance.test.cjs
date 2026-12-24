const test=require('node:test'),assert=require('node:assert/strict');
require('../widget/appearance.js');const A=global.MusicAppearance;
test('preferences allow only recognized widget choices and never retain track data',()=>{
  assert.deepEqual(A.normalize({layout:'bad',hidden:['volume','bad','volume'],swipe:1,accent:true,awake:true,title:'private'}),
    {layout:'standard',hidden:['volume'],swipe:false,accent:true,awake:true});
  for(const layout of A.layouts)assert.equal(A.normalize({layout}).layout,layout);
});
test('artwork accent is bounded and meets 4.5:1 contrast on raised controls',()=>{
  for(const color of [[8,0,64],[200,0,0],[0,40,40],[255,227,10],[0,0,0],[100,100,100]]){
    const hex=A.accent(Uint8Array.from([...color,255,...color,255]));
    assert.match(hex,/^#[a-f0-9]{6}$/i);
    const rgb=hex.slice(1).match(/../g).map(c=>parseInt(c,16));
    assert.ok(A.contrast(rgb,[33,33,33])>=4.5);
  }
});
test('swipes require decisive short horizontal movement',()=>{
  assert.equal(A.gesture(-100,15,300),'next');assert.equal(A.gesture(90,10,200),'previous');
  for(const [x,y,t] of [[30,1,100],[80,80,200],[90,5,900],[NaN,1,1]])assert.equal(A.gesture(x,y,t),null);
});
