// Shared by the widget, content script and tests. No access to browser or Node globals.
globalThis.MusicProtocol = (() => {
  const KEY = 'music_deck_v2', SHORTCUT = 'musicdeckcmd', STRIDE = 16384, SLOT = 1024, MAX_ROWS = 30;
  const OP = Object.freeze({PLAYBACK:1,PREVIOUS:2,NEXT:3,SEEK:4,SHUFFLE:5,REPEAT:6,VOLUME:7,SELECT:8,REMOVE:9,MOVE:10,REFRESH:11,PLAYER:12,RESUME:13,PAGE:14,PLAY_NEXT:15});
  const MAX_REV = 30000000;
  function pack(rev, op, arg=0) {
    if (!Number.isInteger(rev) || rev < 1 || rev > MAX_REV || !Number.isInteger(op) || op < 1 || op > 15
        || (op===OP.PLAY_NEXT&&(arg<1||arg>=MAX_ROWS))
        || (op===OP.REFRESH&&arg>11) || (op===OP.PLAYER&&arg>=16) || (op===OP.RESUME&&arg!==0)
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
