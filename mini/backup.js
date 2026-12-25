// Binary format v1: magic, salt (16), nonce (24), ciphertext with Poly1305 tag.
const {scryptAsync,xchacha20poly1305}=require('./vendor/noble')
const {today,check}=require('./core')
const {validate}=require('./service')
const magic=[74,75,66,1]
const sheets=require('./sheets')
const maxBytes=60000000
function encode(s){
  if(typeof TextEncoder==='function') return new TextEncoder().encode(s)
  const text=encodeURIComponent(s)
  const bytes=new Uint8Array(text.length)
  let j=0
  for(let i=0;i<text.length;i++){
    if(text[i]==='%'){bytes[j++]=parseInt(text.slice(i+1,i+3),16);i+=2}
    else bytes[j++]=text.charCodeAt(i)
  }
  return bytes.subarray(0,j)
}
function decode(bytes){
  if(typeof TextDecoder==='function') return new TextDecoder('utf-8',{fatal:true}).decode(bytes)
  // Images are already ASCII. Only convert non-ASCII runs to UTF-8 escapes.
  const parts=[]
  for(let i=0;i<bytes.length;i+=4096){
    parts.push(String.fromCharCode.apply(null,bytes.subarray(i,i+4096)))
  }
  return parts.join('').replace(/[\x80-\xff]+/g,run=>
    decodeURIComponent(run.replace(/./g,b=>'%'+b.charCodeAt(0).toString(16))))
}
function randomBytes(progress){
  return new Promise((resolve,reject)=>{
    const fail=msg=>reject(Object.assign(Error(msg),{publicMessage:msg}))
    const timer=setTimeout(()=>progress('仍在等待微信返回安全随机数'),15000)
    try{
      wx.getRandomValues({length:40,success:r=>{
        clearTimeout(timer)
        try{resolve(new Uint8Array(r.randomValues))}catch(e){fail('微信返回的随机数据无效，请重试')}
      },fail:()=>{clearTimeout(timer);fail('微信获取安全随机数失败，请重新打开小程序后重试')}})
    }catch(e){clearTimeout(timer);fail('无法调用微信安全随机数接口，请升级微信后重试')}
  })
}
const params={N:16384,r:8,p:2,dkLen:32}
let wasmReady
async function derive(password,salt,progress){
  if(wasmReady!==false&&typeof WXWebAssembly!=='undefined'&&WXWebAssembly.instantiate){
    try{
      progress('处理密码 · 本机加速')
      const {scrypt}=require('./vendor/hash-scrypt')
      if(!wasmReady){
        // Known-answer test for the platform adapter. No user data is involved.
        const result=await scrypt({password:encode('health-test'),salt:encode('local-test'),costFactor:16,blockSize:1,parallelism:1,hashLength:32})
        if(result!=='23f6f176d011a0994ceb0b4f178afb2816157de7254d7fa3d2c6177a64f60eaf') throw Error('WASM self-test')
        wasmReady=true
      }
      const key=await scrypt({password,salt,costFactor:params.N,blockSize:params.r,parallelism:params.p,hashLength:params.dkLen,outputType:'binary'})
      if(key.length!==params.dkLen) throw Error('WASM key length')
      return key
    }catch(e){wasmReady=false}
  }
  let last=-1
  return scryptAsync(password,salt,{...params,onProgress:f=>{
    const pct=Math.floor(f*20)*5
    if(pct===last) return
    last=pct
    progress('处理密码 '+pct+'%')
  }})
}
async function transform(header,password,input,decrypt,progress){
  const pass=encode(password)
  let key
  try{
    key=await derive(pass,header.subarray(4,20),progress)
    progress(decrypt?'正在解密数据':'正在加密数据')
    const cipher=xchacha20poly1305(key,header.slice(20),header)
    return decrypt?cipher.decrypt(input):cipher.encrypt(input)
  }finally{if(key)key.fill(0);pass.fill(0)}
}
async function seal(state,password,progress=()=>{}){
  check(typeof password==='string'&&/^[0-9]{6}$/.test(password),'请设置 6 位数字备份密码')
  check(wx.getRandomValues,'请升级微信后再备份')
  progress('获取安全随机数')
  const random=await randomBytes(progress)
  check(random.length===40,'安全随机数不可用，请重试')
  const header=new Uint8Array(44)
  header.set(magic);header.set(random,4)
  progress('整理记录和图片')
  const plain=encode(JSON.stringify({date:today(),state:sheets.snapshot(validate(state))}))
  check(plain.length+60<=maxBytes,'数据超出备份大小限制')
  const encrypted=await transform(header,password,plain,false,progress)
  const file=new Uint8Array(44+encrypted.length)
  file.set(header);file.set(encrypted,44)
  return file.buffer
}
async function unseal(buffer,password,progress=()=>{}){
  const bytes=new Uint8Array(buffer)
  check(bytes.length>60&&bytes.length<=maxBytes&&magic.every((v,i)=>bytes[i]===v),'请选择家人健康簿生成的 .jkb 备份')
  try{
    const plain=await transform(bytes.subarray(0,44),password,bytes.subarray(44),true,progress)
    progress('校验记录和图片')
    const payload=JSON.parse(decode(plain))
    validate(payload.state)
    sheets.verify(payload.state)
    check(typeof payload.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(payload.date))
    return payload
  }catch(e){check(false,'密码错误或文件已损坏，本机记录未改变')}
}
module.exports={seal,unseal,maxBytes}
