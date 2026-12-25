const assert=require('assert')
const crypto=require('crypto')
const store={'health-demo-v1':{old:true},unrelated:true}
const copy=v=>v&&JSON.parse(JSON.stringify(v))
global.wx={
  getStorageSync:key=>copy(store[key]),
  setStorageSync:(key,v)=>{store[key]=copy(v)},
  removeStorageSync:key=>delete store[key],
  getRandomValues:({length,success})=>success({randomValues:Uint8Array.from(crypto.randomBytes(length)).buffer})
}
let startup
global.App=app=>{startup=app.onLaunch}
require('./mini/app')
const db=require('./mini/service')
const {today,add}=require('./mini/core')
const {seal,unseal}=require('./mini/backup')
async function test(){
  startup()
  assert(!store['health-demo-v1']&&store.unrelated)
  await db.call('create',{name:'新家🍀'})
  const put=(kind,data)=>db.call('write',{payload:{kind,data,op:'save',rev:db.read().f.rev}})
  await put('people',{name:'小张',relation:'家人',birth:'2000-02-04',sex:'未填写'})
  const member=db.read().f.people[0].id
  await put('meds',{member,name:'测试',unit:'粒',dose:1,freq:2,qty:10,start:today(),limit:7})
  await put('checks',{member,name:'体检',date:today(),status:'待检查'})
  await put('visits',{member,hospital:'测试医院',tags:'复查,体检',result:'记录甲 % & 🤗',date:today()})
  await db.call('settings',{calendar:false,limit:12})
  startup()
  await db.call('catalog',{rev:db.read().f.rev,rows:[{name:'备份测试',unit:'粒',spec:'',note:'',selected:true}]})
  const state=db.read()
  assert.equal(state.f.alerts.length,1)
  db.setPrefs({since:add(today(),-30)})
  assert(db.due(state.f))
  db.setPrefs({days:0})
  assert(!db.due(state.f))
  const password='036815'
  for(const invalid of ['short','12345','1234567','12345a','123 45','家人和朋友-2026🍀']) await assert.rejects(seal(state,invalid),/6 位数字/)
  const file=await seal(state,password)
  assert(!Buffer.from(file).includes('测试医院'))
  const roundtrip=await unseal(file,password)
  assert.deepStrictEqual(roundtrip.state,state)
  await assert.rejects(unseal(file,'different password'),/密码/)
  const broken=file.slice(0)
  new Uint8Array(broken)[66]^=1
  await assert.rejects(unseal(broken,password),/损坏/)
  await assert.rejects(unseal(file.slice(0,7),password),/请选择/)
  assert.deepStrictEqual(db.read(),state)
  await put('checks',{member,name:'新增检查',date:today(),status:'待检查'})
  db.replace(roundtrip.state)
  assert.equal(db.read().f.checks.length,1)
  db.undo()
  assert.equal(db.read().f.checks.length,2)
  assert(!db.hasUndo())
  delete store['journal-local-v1']
  db.replace((await unseal(file,password)).state)
  assert.equal(db.read().f.catalog[0].name,'备份测试')
  assert.equal(db.read().f.name,'新家🍀')
  assert.equal(db.read().user.limit,12)
  assert.equal(db.read().user.calendar,false)
  let page,shared,preview=false
  global.Page=p=>{page=p;p.setData=patch=>Object.assign(p.data,patch)}
  const files={}
  wx.env={USER_DATA_PATH:'private'}
  wx.getFileSystemManager=()=>({
    writeFileSync:(path,bytes)=>{files[path]=bytes},
    readFileSync:path=>files[path],
    unlinkSync:path=>{delete files[path]}
  })
  wx.showLoading=wx.hideLoading=()=>{}
  wx.showModal=o=>{if(o.success)o.success({confirm:preview})}
  wx.shareFileMessage=o=>{shared=files[o.filePath];o.success({})}
  wx.chooseMessageFile=o=>{files.chat=shared;o.success({tempFiles:[{name:'test.jkb',size:shared.byteLength,path:'chat'}]})}
  wx.reLaunch=()=>{}
  require('./mini/pages/backup/index')
  page.onLoad({})
  page.start()
  const form={detail:{value:{password,repeat:password}}}
  const rng=wx.getRandomValues
  const timer=global.setTimeout
  const clock=Date.now
  let elapsed=0
  wx.getRandomValues=o=>timer(()=>{
    assert(page.data.busy&&page.data.stage.includes('仍在等待'))
    rng(o)
  },10)
  const update=page.setData
  page.setData=patch=>{
    if(patch.stage==='处理密码 50%') elapsed=300000
    update(patch)
  }
  try{
    Date.now=()=>clock()+elapsed
    global.setTimeout=(fn,ms)=>timer(fn,ms===15000?1:ms)
    await page.submit(form)
  }finally{global.setTimeout=timer;Date.now=clock;page.setData=update;wx.getRandomValues=rng}
  assert.equal(elapsed,300000)
  assert.equal(page.data.mode,'send')
  await page.send()
  assert(!db.prefs().last)
  preview=true
  await page.send()
  assert.equal(db.prefs().last,today())
  assert(!Object.keys(files).length)
  await put('checks',{member,name:'新记录',date:today(),status:'待检查'})
  await page.choose()
  preview=false
  await page.submit(form)
  assert.equal(db.read().f.checks.length,2)
  preview=true
  await page.submit(form)
  assert.equal(db.read().f.checks.length,1)
  console.log('PASS export confirmation, cancel restore, file import, cleanup')
  console.log('PASS demo cleanup, reminders, encrypted backup, wrong password, corruption, undo and migration')
}
test().catch(e=>{console.error(e);process.exitCode=1})
