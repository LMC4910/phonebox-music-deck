// PhoneBox v0.13.0 Custom HTML accepts numbers, not text. The wire
// uses a bounded, ephemeral transaction on the existing numeric shortcut.
// It is not an authentication or encryption mechanism.
globalThis.MusicSearchWire=(()=>{
  const {OP,pack,unpack}=MusicProtocol;
  const BEGIN=32,COMMIT=13,CANCEL=14,DATA=64,MAX_BYTES=96,MAX_TAG=3839,LEASE=30000;
  function isTransfer(cmd){return cmd?.op===OP.REFRESH&&(cmd.arg>=BEGIN||[COMMIT,CANCEL].includes(cmd.arg));}
  function validTag(tag){return Number.isInteger(tag)&&tag>=1&&tag<=MAX_TAG;}
  function start(rev,client){return Number.isInteger(client)&&client>=0&&client<32?pack(rev,OP.REFRESH,BEGIN+client):null;}
  function queryBytes(query){
    if(typeof query!=='string')return null;
    const value=query.trim();
    // A search is plain visible text. No control or formatting controls.
    if(!value||/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value))return null;
    const bytes=new TextEncoder().encode(value);
    return bytes.length<=MAX_BYTES?bytes:null;
  }
  function frames(query,tag){
    if(!validTag(tag))return null;
    const bytes=queryBytes(query);
    if(!bytes)return null;
    const tokens=[];
    for(let i=0;i<bytes.length;i+=2){
      const word=bytes[i]*256+(bytes[i+1]??0),rev=1+(tag%256)*65536+word;
      tokens.push(pack(rev,OP.REFRESH,DATA+Math.floor(tag/256)*64+i/2));
    }
    tokens.push(pack(tag*128+bytes.length,OP.REFRESH,COMMIT));
    return tokens.every(Number.isSafeInteger)?tokens:null;
  }
  function cancel(tag){return validTag(tag)?pack(tag,OP.REFRESH,CANCEL):null;}
  function classify(token){
    const c=unpack(token);
    if(!isTransfer(c))return null;
    if(c.arg>=BEGIN&&c.arg<DATA)return {type:'begin',rev:c.rev,client:c.arg-BEGIN};
    if(c.arg===CANCEL)return validTag(c.rev)?{type:'cancel',tag:c.rev}:null;
    if(c.arg===COMMIT){
      const tag=Math.floor(c.rev/128),length=c.rev%128;
      return validTag(tag)&&length>=1&&length<=MAX_BYTES?{type:'commit',tag,length}:null;
    }
    const rev=c.rev-1;
    if(rev>=16777216)return null;
    const tag=Math.floor((c.arg-DATA)/64)*256+Math.floor(rev/65536),seq=(c.arg-DATA)%64;
    return validTag(tag)&&seq<MAX_BYTES/2?{type:'data',tag,seq,bytes:[(rev%65536)>>8,rev%256]}:null;
  }
  function session(tag,now,source){
    if(!validTag(tag)||!Number.isSafeInteger(now)||!source)return null;
    return {tag,expires:now+LEASE,startedAt:now,source,bytes:[]};
  }
  function accept(record,frame,now,source){
    if(!record||!frame||!Number.isSafeInteger(now)||now<record.startedAt||now>=record.expires||source!==record.source||
      frame.tag!==record.tag)return {status:'cancelled'};
    if(frame.type==='cancel')return {status:'cancelled'};
    if(frame.type==='data'){
      if(frame.seq!==record.bytes.length/2||record.bytes.length>=MAX_BYTES)return {status:'cancelled'};
      record.bytes.push(...frame.bytes);return {status:'received',seq:frame.seq};
    }
    if(frame.type!=='commit'||Math.ceil(frame.length/2)!==record.bytes.length/2||
      (frame.length%2===1&&record.bytes.at(-1)!==0))return {status:'cancelled'};
    try{
      const query=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(record.bytes.slice(0,frame.length)));
      if(!queryBytes(query)||query!==query.trim())return {status:'cancelled'};
      return {status:'complete',query};
    }catch{return {status:'cancelled'};}
  }
  return {BEGIN,COMMIT,CANCEL,DATA,MAX_BYTES,MAX_TAG,LEASE,start,frames,cancel,classify,session,accept,isTransfer};
})();
