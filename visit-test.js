const assert=require('assert')
const db=require('./mini/service')
const sheets=require('./mini/sheets')
const {seal,unseal}=require('./mini/backup')
const store={},disk={}
const fs={
  readdirSync:()=>Object.keys(disk).map(p=>p.split('/').pop()),
  statSync:p=>({size:disk[p].length}),
  writeFileSync:(p,s,enc)=>{disk[p]=Buffer.from(s,enc)},
  readFileSync:(p,enc)=>p.startsWith('/9j/')?p:disk[p].toString(enc),
  unlinkSync:p=>delete disk[p]
}
let page,files=['/9j/AAAA','/9j/BBBB','/9j/CCCC']
const copy=x=>x&&JSON.parse(JSON.stringify(x))
global.wx={
  getStorageInfoSync:()=>({keys:Object.keys(store)}),
  getStorageSync:k=>copy(store[k]),setStorageSync:(k,v)=>{store[k]=copy(v)},removeStorageSync:k=>delete store[k],
  getRandomValues:({length,success})=>success({randomValues:Uint8Array.from(require('crypto').randomBytes(length)).buffer}),
  chooseMedia:async o=>({tempFiles:files.slice(0,o.count).map(tempFilePath=>({tempFilePath}))}),
  getImageInfo:async()=>({width:1200,height:1900}),compressImage:async o=>({tempFilePath:o.src}),
  env:{USER_DATA_PATH:'wxfile://usr'},getFileSystemManager:()=>fs,pageScrollTo(){},showToast(){},showModal(o){throw Error(o.content)}
}
global.Page=p=>{page=p;p.setData=data=>Object.assign(p.data,data)}
require('./mini/pages/home/index')
const ev=(dataset={},value)=>({currentTarget:{dataset},detail:{value}})
const visit=()=>db.read().f.visits[0]
const images=()=>visit().sheetIds.map(sheets.read)
const change=(key,v)=>page.change(ev({i:page.data.form.findIndex(x=>x.key===key)},v))
const open=()=>page.open(ev({kind:'visits',id:visit().id}))
const edit=()=>{open();page.edit(ev({edit:true}))}
const sheetKeys=()=>Object.keys(disk)
async function run(){
  await db.call('create',{name:'测试'})
  await db.call('write',{payload:{kind:'people',op:'save',rev:0,data:{name:'甲',birth:'2000-01-01',sex:'未填写',relation:'本人'}}})
  page.show(db.read())
  page.nav('visits')
  page.edit(ev())
  change('hospital','医院');change('tags','测试');change('result','复查')
  const normal={...wx}
  let modal
  wx.showModal=o=>{modal=o}
  wx.chooseMedia=async o=>{
    assert.deepStrictEqual(o.sourceType,['camera'])
    assert.equal(o.count,1)
    throw {errMsg:'chooseMedia:fail'}
  }
  wx.chooseImage=async o=>{
    assert.equal(o.count,1)
    assert.deepStrictEqual(o.sourceType,['camera'])
    return {tempFilePaths:[files[0]]}
  }
  await page.chooseSheet(ev({source:'camera'}))
  assert.equal(modal.confirmText,'单张重试')
  modal.success({confirm:true})
  await new Promise(resolve=>setTimeout(resolve,0))
  assert.equal(page.data.sheetImages.length,1)
  wx.chooseMedia=async()=>{throw {errMsg:'chooseMedia:fail',errno:112}}
  await page.chooseSheet(ev({source:'album'}))
  assert(modal.content.includes('112')&&!modal.showCancel)
  wx.chooseMedia=normal.chooseMedia
  wx.compressImage=async()=>{throw {errMsg:'compressImage:fail'}}
  await page.chooseSheet(ev({source:'album'}))
  assert(modal.content.includes('压缩图片失败'))
  assert.equal(page.data.sheetImages.length,1)
  page.removeSheet(ev({i:0}))
  Object.assign(wx,normal)
  wx.showActionSheet=o=>{
    assert.deepStrictEqual(o.itemList,['拍照','从相册选择'])
    return o.success({tapIndex:1})
  }
  await page.chooseSheet(ev())
  await page.save()
  assert.equal(visit().printStatus,'未打印')
  assert.equal(visit().reimbursement,'未报销')
  assert.deepStrictEqual(images(),files)
  assert.equal(sheetKeys().length,3)
  const first=visit().sheetIds[0],legacy='journal-sheet-'+first
  store[legacy]=files[0]
  fs.unlinkSync(sheets.src(first))
  const write=fs.writeFileSync
  fs.writeFileSync=(p,s)=>{disk[p]=Buffer.from('bad')}
  await db.call('read')
  assert.equal(store[legacy],files[0])
  assert.deepStrictEqual(images(),files)
  assert(sheets.src(first).startsWith('data:'))
  fs.writeFileSync=write
  await db.call('read')
  assert(!store[legacy])
  assert(sheets.src(first).endsWith('.jpg'))
  assert.deepStrictEqual(images(),files)
  const old=db.read()
  delete old.f.visits[0].printStatus
  delete old.f.visits[0].reimbursement
  page.show(old)
  assert.equal(page.data.rows[0].printStatus,'未打印')
  assert.equal(page.data.rows[0].reimbursement,'未报销')
  const original=visit()
  const toggle=key=>page.toggleVisitFlag(ev({id:original.id,key}))
  page.show({filter:original.member,query:'测试',status:'未打印'})
  await toggle('printStatus')
  assert.equal(page.data.mode,'list')
  assert.equal(page.data.status,'未打印')
  assert.equal(page.data.filter,original.member)
  assert.equal(page.data.query,'测试')
  assert.equal(page.data.rows.length,0)
  assert.deepStrictEqual(visit(),{...original,printStatus:'已打印'})
  page.status(ev({value:'已打印'}))
  await toggle('reimbursement')
  assert.equal(page.data.rows[0].reimbursement,'已报销')
  await toggle('reimbursement')
  await toggle('printStatus')
  assert.deepStrictEqual(visit(),original)
  assert.deepStrictEqual(images(),files)
  page.nav('visits')
  edit()
  assert.equal(page.data.sheetImages.length,3)
  page.removeSheet(ev({i:1}))
  page.back()
  assert.deepStrictEqual(images(),files)
  edit()
  change('printStatus',1)
  await page.save()
  for(const [value,n] of [['已打印',1],['未打印',0],['已报销',0],['未报销',1]]){
    page.status(ev({value}));assert.equal(page.data.rows.length,n)
  }
  const pw='027814'
  const buf=await seal(db.read(),pw)
  edit()
  change('reimbursement',1)
  files=['/9j/DDDD']
  await page.chooseSheet(ev({i:1}))
  page.removeSheet(ev({i:0}))
  await page.save()
  assert.deepStrictEqual(images(),['/9j/DDDD','/9j/CCCC'])
  assert.equal(sheetKeys().length,2)
  assert.equal(visit().reimbursement,'已报销')
  const state=(await unseal(buf,pw)).state
  db.replace(state)
  assert.deepStrictEqual(images(),['/9j/AAAA','/9j/BBBB','/9j/CCCC'])
  assert.equal(visit().printStatus,'已打印')
  assert.equal(visit().reimbursement,'未报销')
  db.undo()
  assert.deepStrictEqual(images(),['/9j/DDDD','/9j/CCCC'])
  assert.equal(sheetKeys().length,2)
  const save=sheetPhotos=>db.call('write',{payload:{id:visit().id,kind:'visits',rev:db.read().f.rev,op:'save',data:{...visit(),tags:'复查',sheetPhotos}}})
  await assert.rejects(save(Array(4).fill({raw:'/9j/AAAA'})))
  await assert.rejects(save([{raw:'/9j/AAAA'},{raw:'bad'}]))
  assert.equal(sheetKeys().length,2)
  await db.call('write',{payload:{id:visit().member,kind:'people',op:'remove',rev:db.read().f.rev}})
  assert.equal(sheetKeys().length,0)
  // A backup beyond the old 4.5 MB ceiling must survive restore and undo.
  const large=copy(old),raw='/9j/'+'A'.repeat(299996)
  large.sheets={}
  large.f.visits=Array.from({length:6},(_,i)=>{
    const sheetIds=[0,1,2].map(j=>'img'+i+j)
    for(const id of sheetIds) large.sheets[id]=raw
    return {...old.f.visits[0],id:'visit'+i,sheetIds}
  })
  db.replace(large)
  const big=await seal(db.read(),pw)
  assert(big.byteLength>4500000)
  db.replace((await unseal(big,pw)).state)
  assert.equal(sheetKeys().length,36)
  db.undo()
  assert.equal(sheetKeys().length,18)
  assert(sheets.ids(db.read()).every(id=>sheets.read(id)===raw))
  console.log('PASS expanded encrypted backup',big.byteLength)
  console.log('PASS three sheets, defaults, filters, cancel, replace, remove, encrypted backup, restore, undo, rollback and cascade')
}
run().catch(e=>{console.error(e);process.exitCode=1})
