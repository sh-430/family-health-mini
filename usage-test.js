const assert=require('assert')
const {interpret,packAmount}=require('./mini/usage')
const {stock}=require('./mini/schedule')
const {today,add}=require('./mini/core')
const parse=s=>interpret(s,'片').fields
for(const [s,period,dose,freq] of [
  ['每天1片','daily',1,1],['1日1片','daily',1,1],['一天两次，每次1片','daily',1,2],
  ['早晚各1片','daily',1,2],['每天半片','daily',0.5,1],['每２天１片','interval',1,1],
  ['隔日1片','interval',1,1],['周一、四各1片','weekly',1,1],['每月1日1片','monthly',1,1]
]){
  const m=parse(s)
  assert.deepStrictEqual([m.period,m.dose,m.freq],[period,dose,freq],s)
}
assert.deepStrictEqual(parse('周一、周四各1片').on,[1,4])
assert.deepStrictEqual(parse('每月1日1片').on,[1])
assert.equal(parse('按需服用').period,'asNeeded')
for(const s of ['疑似“每周1片”，待核','2天1片（手写原文）','每天1-2片','每天1粒','每周2次，每次1片','每天0片','早1片晚2片','每月32日1片','无','每日1片或2片']){
  assert.equal(parse(s).period,'unset',s)
}
assert.equal(packAmount('30片/瓶','片'),30)
assert.equal(packAmount('30粒/瓶','片'),0)
assert.equal(packAmount('4板装、2板装','片'),0)
for(const [text,due] of [['每天1片','2026-01-24'],['每天2片','2026-01-09'],['2天1片','2026-02-23'],['每天半片','2026-02-23']]){
  const m={...parse(text),start:'2026-01-01',qty:30,limit:7,unit:'片'}
  assert.equal(stock(m,m.start).due,due)
}
let p,accept=false,saves=0
global.wx={showModal:o=>o.success({confirm:accept}),showToast(){}}
global.Page=x=>{p=x;p.setData=v=>Object.assign(p.data,v)}
require('./mini/pages/home/index')
const item={name:'测试',usageText:'每天1片',unit:'片',pack:'21片/盒',spec:''}
p.data.f={people:[{id:'a',name:'甲'}],meds:[],catalog:[item]}
p.write=()=>{saves++}
const enter=(key,value)=>p.medInput({currentTarget:{dataset:{key,value}}})
async function run(){
  p.medicineForm({name:'',member:'a',unit:'片',start:today(),limit:7})
  p.chooseCatalog({detail:{value:0}})
  assert(!p.data.draft.qty&&!p.data.dates)
  enter('qty',p.data.packQty)
  assert.equal(p.data.dates.due,add(today(),14))
  enter('usageText','每周1片')
  assert(!p.data.dates)
  await p.save()
  assert.equal(saves,0)
  p.toggleDay({currentTarget:{dataset:{n:1}}})
  assert(p.data.dates)
  enter('usageText','疑似每周1片')
  assert(!p.data.dates&&!p.data.draft.dose)
  enter('usageText','2天1片')
  assert.equal(p.data.dates.shortage,add(today(),42))
  enter('dose',2)
  assert.equal(p.data.dates.shortage,add(today(),20))
  assert.equal(p.data.draft.usageText,'2天1片')
  await p.save()
  assert.equal(saves,0)
  accept=true
  await p.save()
  assert.equal(saves,1)
  const old={...p.data.draft,id:'m',anchor:today(),balance:6}
  p.data.f.meds.push(old)
  p.medicineForm({...old})
  assert.equal(p.data.dates.shortage,add(today(),6))
  enter('limit',2)
  assert.equal(p.data.dates.due,add(today(),4))
  enter('qty',30)
  assert.equal(p.data.dates.shortage,add(today(),30))
  console.log('PASS usage rules, refill dates, manual overrides, confirmation, corrected balances')
}
run().catch(e=>{console.error(e);process.exitCode=1})
