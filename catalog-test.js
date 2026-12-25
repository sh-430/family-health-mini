const assert=require('assert')
const {parse,merge}=require('./mini/catalog')
const db=require('./mini/service')
const data={}
let page,accept=false
const text='药品名|规格|单位|包装及核对说明\n示例（Ⅱ）|1 mg|片|第一种包装\n示例(II)|1mg|片|其他包装\n示例（Ⅱ）|2mg|片|\n未标注||粒|待核对'
global.wx={
  getStorageSync:k=>data[k]&&JSON.parse(data[k]),
  setStorageSync:(k,v)=>{data[k]=JSON.stringify(v)},
  showModal:o=>o.success({confirm:accept}),
  showToast(){},pageScrollTo(){},
  chooseMessageFile:o=>o.success({tempFiles:[{size:200,path:'file',name:'test.txt'}]}),
  getFileSystemManager:()=>({readFileSync:()=>text})
}
global.Page=p=>{page=p;p.setData=patch=>Object.assign(p.data,patch)}
require('./mini/pages/catalog/index')
const tick=()=>new Promise(r=>setTimeout(r,0))
const tap=i=>page.toggle({currentTarget:{dataset:{i}}})
async function test(){
  const raw=parse(text)
  assert.deepStrictEqual(merge([],raw),[])
  assert.throws(()=>parse('invalid'))
  await db.call('create',{name:'测试'})
  await db.call('write',{payload:{kind:'people',op:'save',rev:0,data:{name:'甲',relation:'本人',sex:'女',birth:'1990-02-01'}}})
  page.onLoad()
  const original={...wx}
  let modal
  wx.showModal=o=>{modal=o}
  wx.chooseMessageFile=o=>o.fail({errMsg:'chooseMessageFile:fail cancel'})
  page.file()
  assert(!modal)
  wx.chooseMessageFile=o=>o.fail({errMsg:'privacy denied',errno:123})
  page.file()
  assert(!modal.showCancel&&modal.content.includes('123')&&modal.content.includes('privacy denied'))
  const denied=o=>o.fail({errMsg:'fail api scope is not declared in the privacy agreement',errno:112})
  wx.chooseMessageFile=wx.getClipboardData=denied
  page.file()
  assert(modal.content.includes('选中的文件')&&modal.content.includes('112'))
  page.clipboard()
  assert(modal.content.includes('剪切板')&&modal.content.includes('长按粘贴'))
  const manual=process.argv[2]?require('fs').readFileSync(process.argv[2],'utf8'):text
  page.input({detail:{value:manual}})
  page.preview()
  assert.deepStrictEqual(page.data.rows,parse(manual))
  assert(!page.data.count&&!db.read().f.catalog)
  page.cancel()
  wx.chooseMessageFile=o=>o.type==='file'?o.fail({errMsg:'picker unavailable'}):original.chooseMessageFile(o)
  page.file()
  assert(modal.showCancel)
  modal.success({confirm:true})
  assert.deepStrictEqual(page.data.rows,raw)
  page.cancel()
  const contents=process.argv[2]?require('fs').readFileSync(process.argv[2],'utf8'):text
  wx.getClipboardData=o=>o.success({data:contents})
  page.clipboard()
  assert.deepStrictEqual(page.data.rows,parse(contents))
  assert(!page.data.count&&!db.read().f.catalog)
  console.log('PASS picker cancel, privacy, retry and clipboard. Characters:',contents.length)
  page.cancel()
  Object.assign(wx,original)
  page.file()
  const pick=(key,n)=>page.chooseUsage({currentTarget:{dataset:{key,i:2}},detail:{value:page.data.ranges[key].indexOf(n)}})
  pick('freq',3)
  assert.throws(()=>merge([],[{...page.data.rows[2],selected:true}]))
  assert.deepStrictEqual(page.data.ranges.dose,['请选择',0.5,1,2,3,4,5,6,7,8,9,10])
  pick('dose',10)
  assert.equal(page.data.hints[2].fields.dose,10)
  assert.equal(page.data.count,0)
  raw.forEach((_,i)=>tap(i))
  assert.equal(page.data.count,3)
  assert.equal(page.data.skipped,1)
  page.revise({currentTarget:{dataset:{key:'note',i:3}},detail:{value:'已核对'}})
  assert.equal(page.data.count,2)
  page.confirm()
  await tick()
  assert(!db.read().f.catalog)
  accept=true
  page.confirm()
  await tick()
  assert.equal(db.read().f.catalog.length,2)
  assert.deepStrictEqual(db.read().f.catalog[1].usagePlan,{period:'daily',freq:3,dose:10})
  assert.equal(db.read().f.meds.length,0)
  assert.equal(db.read().f.alerts.length,0)
  page.input({detail:{value:text}})
  page.preview()
  tap(0);tap(2)
  assert.equal(page.data.count,0)
  assert.equal(page.data.skipped,2)
  const state=db.read()
  assert.deepStrictEqual(db.validate(state).f.catalog,state.f.catalog)
  require('./mini/pages/home/index')
  page.show(state)
  page.edit({currentTarget:{dataset:{kind:'meds'}}})
  page.chooseCatalog({detail:{value:1}})
  assert.equal(page.data.draft.freq,3)
  assert.equal(page.data.draft.dose,10)
  pick('freq',2)
  pick('dose',0.5)
  assert.equal(page.data.draft.freq,2)
  assert.equal(page.data.draft.dose,0.5)
  page.medInput({currentTarget:{dataset:{key:'unit',value:'瓶'}}})
  assert.equal(page.data.draft.dose,'')
  assert.equal(page.data.draft.unit,'瓶')
  page.chooseCatalog({detail:{value:0}})
  const d=page.data.draft
  assert.equal(d.name,'示例（Ⅱ）')
  assert.equal(d.spec,'1 mg')
  assert(!d.qty&&!d.dose&&!d.freq)
  assert(!db.read().f.meds.length)
  assert.equal(d.period,'unset')
  page.changePeriod({detail:{value:2}})
  for(const n of [1,4]) page.toggleDay({currentTarget:{dataset:{n}}})
  for(const [key,value] of [['dose','1'],['freq','1'],['qty','12']]){
    page.medInput({currentTarget:{dataset:{key,value}}})
  }
  await page.save()
  const saved=db.read().f.meds[0]
  assert.deepStrictEqual(saved.on,[1,4])
  assert.equal(saved.period,'weekly')
  page.open({currentTarget:{dataset:{kind:'meds',id:saved.id}}})
  assert(page.data.detail.usage.includes('周一、四'))
  console.log('PASS file, paste, deselection, cancel, merge, duplicate skip, no automatic plan')
}
test().catch(e=>{console.error(e);process.exitCode=1})
