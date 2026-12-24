// Shared by the widget, content script and tests. No access to browser or Node globals.
globalThis.MusicProtocol = (() => {
  const KEY = 'music_deck_v2', SHORTCUT = 'musicdeckcmd', STRIDE = 16384, SLOT = 1024, MAX_ROWS = 30;
  const OP = Object.freeze({PLAYBACK:1,PREVIOUS:2,NEXT:3,SEEK:4,SHUFFLE:5,REPEAT:6,VOLUME:7,SELECT:8,REMOVE:9,MOVE:10,REFRESH:11,PLAYER:12,RESUME:13,PAGE:14,PLAY_NEXT:15});
  const MAX_REV = 30000000;
  function searchFrame(rev,arg){
    if(arg<=11)return true;
    if(arg===13){const tag=Math.floor(rev/128),length=rev%128;return tag>=1&&tag<=3839&&length>=1&&length<=96;}
    if(arg===14)return rev>=1&&rev<=3839;
    if(arg>=16&&arg<=31||arg>=32&&arg<=63)return true;
    if(arg<64||rev>16777216)return false;
    const tag=Math.floor((arg-64)/64)*256+Math.floor((rev-1)/65536);
    return tag>=1&&tag<=3839&&(arg-64)%64<48;
  }
  function pack(rev, op, arg=0) {
    if (!Number.isInteger(rev) || rev < 1 || rev > MAX_REV || !Number.isInteger(op) || op < 1 || op > 15
        || (op===OP.PLAY_NEXT&&(arg<1||arg>=MAX_ROWS))
        || (op===OP.REFRESH&&!searchFrame(rev,arg)) || (op===OP.PLAYER&&arg>=30) || (op===OP.RESUME&&arg!==0)
        || !Number.isInteger(arg) || arg < 0 || arg >= SLOT) return null;
    return rev*STRIDE + op*SLOT + arg;
  }
  function unpack(value) {
    if (!Number.isSafeInteger(value) || value < 1) return null;
    const rev = Math.floor(value/STRIDE), op = Math.floor(value%STRIDE/SLOT), arg = value%SLOT;
    return pack(rev,op,arg) === value ? {rev,op,arg} : null;
  }
  function version() { return 1 + Math.floor(Math.random()*MAX_REV); }
  const clean = (s,n=130) => typeof s==='string' ? s.replace(/\s+/g,' ').trim().slice(0,n) : '';
  return {KEY,SHORTCUT,MAX_ROWS,MAX_REV,OP,pack,unpack,version,clean};
})();
