const assert=require('assert')
const {fresh,add,stock,mutate,settle}=require('./mini/core')
const {parse,merge}=require('./mini/catalog')
const db=require('./mini/service')
const {seal,unseal}=require('./mini/backup')
const {render}=require('./mini/pages/home/view')
const fs=require('fs')
const start='2024-01-01'
const m={name:'测试',brand:'甲',spec:'包装',dose:1,freq:1,unit:'片',qty:3,limit:2,start}
for(const pattern of [
  {period:'daily'}, {period:'interval',interval:2},{period:'interval',interval:5},
  {period:'weekly',on:[1,4]},{period:'weekly',on:[7]},
  {period:'monthly',on:[29,30,31]},{period:'monthly',on:[31]},
  {period:'monthly',on:[1,15,28]}
]){
  for(const base of [start,'2024-01-31','2024-02-28','2025-02-01']){
    const med={...m,...pattern,anchor:base,balance:8}
    const days=[]
    for(let i=0;days.length<=8;i++){
      const d=new Date(add(base,i))
      if(pattern.period==='daily'||pattern.period==='weekly'&&pattern.on.includes(d.getUTCDay()||7)||
        pattern.period==='interval'&&((+d-Date.parse(start))/86400000)%pattern.interval===0||
        pattern.period==='monthly'&&pattern.on.includes(d.getUTCDate())) days.push(i)
    }
    for(let i=0;i<days[8]+3;i++){
      const s=stock(med,add(base,i))
      assert.equal(s.days,Math.max(0,days[8]-i))
      assert.equal(s.left,Math.max(0,8-days.filter(n=>n<i).length))
      assert.equal(s.due,add(base,Math.max(0,days[8]-2)))
    }
  }
}
let n=0
const id=()=>String(++n)
const f=fresh('测试')
function write(kind,op,key,data,date=start){
  mutate(f,'me',{kind,op,id:key,data,rev:f.rev},date,id)
}
write('people','save','',{name:'甲',birth:'1990-08-01',sex:'未填写',relation:'本人'})
const member=f.people[0].id
write('meds','save','',{...m,member,period:'interval',interval:2})
assert.equal(f.alerts.length,0)
settle(f,add(start,4),id)
assert.equal(f.alerts.length,1)
write('meds','restock',f.meds[0].id,{qty:10},add(start,5))
assert.equal(stock(f.meds[0],add(start,6)).left,10)
assert.equal(stock(f.meds[0],add(start,7)).left,9)
assert.equal(f.alerts[0].status,'已处理')
for(const period of ['unset','asNeeded']){
  write('meds','save','',{...m,period,member,dose:'',freq:'',qty:1})
  const s=stock(f.meds[0],add(start,365))
  assert.equal(s.days,null)
  assert.equal(s.left,1)
  assert(!f.alerts.some(a=>a.med===f.meds[0].id))
}
const data={f,user:{key:'me',limit:7,calendar:true}}
const names=['甲','乙','甲'].map(brand=>({...m,brand,selected:true}))
assert.equal(merge([],names).length,2)
const photoFile=process.argv[2]
if(photoFile){
  const rows=parse(fs.readFileSync(photoFile,'utf8'))
  assert.equal(rows.length,11)
  assert(rows.every(x=>x.photo&&!x.selected))
  f.catalog=merge([],rows.map(x=>({...x,selected:true})))
  assert.equal(f.catalog.length,11)
  f.catalog[0].usagePlan={period:'daily',freq:2,dose:1.5}
  const a=f.catalog[0]
  write('meds','save','',{...m,member,name:a.name,brand:a.brand,spec:a.spec,period:'weekly',on:[1,4]})
  assert.equal(render(f,data.user,'meds','','全部',a.brand).rows[0].photoIndex,1)
}
global.wx={getRandomValues:({length,success})=>success({randomValues:Uint8Array.from(require('crypto').randomBytes(length)).buffer})}
async function run(){
  db.validate(data)
  const file=await seal(data,'035817')
  const result=await unseal(file,'035817')
  assert.deepStrictEqual(result.state,data)
  if(photoFile) assert.deepStrictEqual(db.validate(result.state).f.catalog[0].usagePlan,{period:'daily',freq:2,dose:1.5})
  console.log('PASS calendar projection, interval phase, manual, brand dedup, encrypted restore. Images:',(f.catalog||[]).length)
}
run().catch(e=>{console.error(e);process.exitCode=1})
