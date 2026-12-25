// Store each XLSX part directly. JPEGs are already compressed.
const table=new Uint32Array(256)
for(let i=0;i<256;i++){
  let c=i
  for(let j=0;j<8;j++) c=(c>>>1)^((c&1)?0xedb88320:0)
  table[i]=c
}
function utf8(s){
  if(typeof TextEncoder==='function') return new TextEncoder().encode(s)
  const chars=encodeURIComponent(s).replace(/%([0-9A-F]{2})/g,(_,v)=>String.fromCharCode(parseInt(v,16)))
  const b=new Uint8Array(chars.length)
  for(let i=0;i<b.length;i++) b[i]=chars.charCodeAt(i)
  return b
}
function header(n){
  const bytes=new Uint8Array(n),v=new DataView(bytes.buffer)
  return {bytes,u16:(i,x)=>v.setUint16(i,x,true),u32:(i,x)=>v.setUint32(i,x,true)}
}
module.exports=function archive(write){
  const directory=[]
  let offset=0
  function emit(b){write(b.buffer);offset+=b.length}
  function add(name,content){
    const data=typeof content==='string'?utf8(content):new Uint8Array(content)
    let crc=-1
    for(let i=0;i<data.length;i++) crc=table[(crc^data[i])&255]^(crc>>>8)
    const h=header(30+name.length)
    h.u32(0,0x04034b50);h.u16(4,20);h.u16(12,33)
    h.u32(14,~crc);h.u32(18,data.length);h.u32(22,data.length)
    h.u16(26,name.length);h.bytes.set(utf8(name),30)
    const d=header(46+name.length)
    d.u32(0,0x02014b50);d.u16(4,20)
    d.bytes.set(h.bytes.subarray(4,30),6);d.u32(42,offset)
    d.bytes.set(h.bytes.subarray(30),46)
    directory.push(d.bytes)
    emit(h.bytes);emit(data)
  }
  function finish(){
    const start=offset
    directory.forEach(emit)
    const e=header(22)
    e.u32(0,0x06054b50);e.u16(8,directory.length);e.u16(10,directory.length)
    e.u32(12,offset-start);e.u32(16,start)
    emit(e.bytes)
  }
  return {add,finish}
}
