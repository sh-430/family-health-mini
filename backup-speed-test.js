const assert=require('assert')
const fs=require('fs')
const crypto=require('crypto')
const {seal,unseal}=require('./mini/backup')
const {fresh}=require('./mini/core')
const password='003619'
const old=Buffer.from('SktCAbGzTiFTc8+iMYsWlErayAqiJGcVSfyqGZRysgRP0rEcpkRobRcVjNza2qBTRiO8m3nkcbSNFR8aFhWQ+uPBQQoJgtvDCJb41EcanArFkaUp0KzyUyomWynZpQTjMD39BYYXCeBaxL7s7oaRulJBBBDLcBrZBn+6qaMTd3T14Iqg8pXHJATPlcD3KNPe+GzvWNVcXr2C7ZxIJ3quED8l3aBeSy6Pt/jUD9mAeJJXJPi6KIXbgA7EYTl6p2ZDT6yC0F13xKZa4y69Cz6z2LSytBiPPZxHOA9ViAGvXbChaybnq3kwRw==','base64')
const mock=(file,imports)=>WebAssembly.instantiate(fs.readFileSync(__dirname+'/mini/'+file),imports)
global.wx={getRandomValues:({length,success})=>success({randomValues:Uint8Array.from(crypto.randomBytes(length)).buffer})}
async function run(){
  global.WXWebAssembly={instantiate:mock}
  const log=[]
  const progress=s=>log.push(s)
  const legacy=await unseal(old,'旧密码-2026-test',progress)
  assert.equal(legacy.state.f.name,'旧版本🍀')
  assert(log.includes('处理密码 · 本机加速')&&!log.includes('处理密码 0%'))
  const state={f:fresh('测试 % 🍉'),user:{key:'me',calendar:true,limit:7}}
  const fast=await seal(state,password,progress)
  delete global.WXWebAssembly
  assert.deepStrictEqual((await unseal(fast,password)).state,state)
  const js=await seal(state,password)
  global.WXWebAssembly={instantiate:mock}
  const enc=global.TextEncoder,dec=global.TextDecoder
  try{
    global.TextEncoder=global.TextDecoder=undefined
    assert.deepStrictEqual((await unseal(js,password)).state,state)
    const b=await seal(state,password)
    assert.deepStrictEqual((await unseal(b,password)).state,state)
  }finally{global.TextEncoder=enc;global.TextDecoder=dec}
  assert(!log.includes('处理密码 0%'))
  global.WXWebAssembly={instantiate:async()=>{throw Error('unsupported')}}
  assert.deepStrictEqual((await unseal(fast,password,progress)).state,state)
  assert(log.includes('处理密码 0%'))
  console.log('PASS old long-password file, leading zero PIN, WASM/JS cross restore, UTF-8 fallback and missing WASM')
}
run().catch(e=>{console.error(e);process.exitCode=1})
