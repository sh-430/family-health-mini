const {find,stock,today,num}=require('../../core')
const {interpret,packAmount,fromCatalog,menu,ranges,picked}=require('../../usage')

const schedule=require('../../schedule')
function packTotal(size,count){
  if(!/^\d+(\.\d{1,3})?$/.test(size)||!/^\d+$/.test(count)||+size<=0||+count<=0) return ''
  const total=Math.round(+size*1000)*Number(count)/1000
  return total<=1000000?total:''
}

function update(page,patch){
  const {draft:d,f,boxes,size,count,restocking}={...page.data,...patch}
  if(boxes) d.qty=packTotal(size,count)
  const query=(d.name||'').trim().toLowerCase()
  const matches=d.id?[]:f.meds.filter(m=>!m.stopped&&m.member===d.member&&(m.name+(m.brand||'')).toLowerCase().includes(query))
  const member=find(f.people,d.member)
  let preview='',dates=null
  const manualStock=schedule.manual(d)
  if(+d.qty>0&&+d.qty<=1000000&&+d.dose>=0.001&&+d.dose<=10000&&Number.isInteger(+d.freq)&&+d.freq>=1&&+d.freq<=100&&d.unit.trim()&&!manualStock){
    try{
      const old=d.id&&find(f.meds,d.id)
      const m={...d,...schedule.plan(d),unit:d.unit.trim(),dose:num(d.dose,0.001,10000),freq:num(d.freq,1,100,true),
        qty:num(d.qty,0.001),limit:num(d.limit,0,3650,true)}
      if(restocking||!schedule.sameStock(old,m)) m.anchor=''
      if(m.period==='interval') m.phase=old&&old.period===m.period&&old.interval===m.interval&&(restocking||old.start===m.start)?old.phase||old.start:m.start
      const s=stock(m,today())
      if(s.total>365000) throw {publicMessage:'库存天数过大，请检查单位'}
      dates={shortage:s.shortage,due:s.due,usage:s.usage,corrected:!!m.anchor}
      preview=d.period==='daily'?'每日消耗 '+s.daily+d.unit+' · '+d.qty+d.unit+' 可用 '+s.total+' 天':s.usage+' · 预计还可覆盖 '+s.days+' 天'
      if(m.anchor) preview='按校正库存估算 · 预计还可覆盖 '+s.days+' 天'
    }catch(err){preview=err.publicMessage||''}
  }
  page.setData({...patch,draft:d,usageMenu:menu(d),preview,dates,
    usage:restocking?schedule.describe(d):'',
    matches:matches.map(m=>({...m,usage:schedule.describe(m)})),memberName:member.name,
    memberIndex:f.people.indexOf(member),restocking:!!restocking})
}

const methods={
  chooseUsage(e){
    const key=e.currentTarget.dataset.key
    if(key==='period') return this.changePeriod(e)
    if(key==='day') return this.toggleDay(e)
    const value=picked(key,+e.detail.value)
    this.medInput({currentTarget:{dataset:{key,value}},detail:{value}})
  },
  changePeriod(e){
    const period=schedule.types[+e.detail.value]
    if(this.data.draft.period===period) return
    update(this,{usageHint:'已手动调整，请核对当前设置',draft:{...this.data.draft,period,on:[],interval:2,phase:'',freq:'',dose:''}})
  },
  toggleDay(e){
    const n=+e.currentTarget.dataset.n
    const d={...this.data.draft}
    const on=d.on||[]
    d.on=on.includes(n)?on.filter(v=>v!==n):on.concat(n).sort((a,b)=>a-b)
    update(this,{draft:d,usageHint:'已手动调整，请核对当前设置'})
  },
  chooseCatalog(e){
    const {draft,f}=this.data
    const item=f.catalog[+e.detail.value]
    if(!item||draft.id) return
    const d={...draft,brand:item.brand||'',usageText:item.usageText||'',period:'unset',on:[],interval:2,name:item.name,spec:item.spec==='无'?'':item.spec,unit:item.unit,dose:'',freq:'',qty:'',note:''}
    const result=fromCatalog(item)
    Object.assign(d,result.fields)
    update(this,{draft:d,pickedUsage:!!item.usagePlan,usageHint:result.hint,packQty:packAmount(item.pack,item.unit),boxes:false,size:'',count:1,packageHint:[item.pack,item.note].filter(Boolean).join(' · '),selectedPhoto:item.photo||'',expanded:true})
  },
  medicineForm(d,restocking=false){
    d.period=d.period||'daily'
    update(this,{selectedPhoto:'',usageHint:'',ranges,pickedUsage:false,packQty:0,draft:d,mode:'form',kind:'meds',restocking,boxes:false,size:'',count:1,
      packageHint:'',catalogLabels:(this.data.f.catalog||[]).map(x=>(x.brand||'')+' '+x.name+' · '+(x.spec||'规格未填')),
      expanded:!!d.id&&!restocking})
  },
  medInput(e){
    const {key,value}=e.currentTarget.dataset
    const v=value===undefined?e.detail.value:value
    const d={...this.data.draft}
    if(key==='size'||key==='count') return update(this,{draft:d,[key]:v})
    if(key==='member'){
      const person=this.data.f.people[+v]
      if(person.id===d.member) return
      d.member=person.id
      d.period='unset';d.on=[];d.usageText=''
      d.dose=''
      d.freq=''
    }else d[key]=v
    if(['dose','freq'].includes(key)&&schedule.manual(d)) d.period='daily'
    if(key==='start'||key==='interval') d.phase=''
    const patch={draft:d}
    if(['name','spec','brand','unit'].includes(key)&&v!==this.data.draft[key]) Object.assign(patch,{packageHint:'',selectedPhoto:'',packQty:0})
    if(key==='member') Object.assign(patch,{usageHint:'',pickedUsage:false})
    if(['interval','dose','freq'].includes(key)) Object.assign(patch,{pickedUsage:true,usageHint:''})
    if(key==='unit'&&v!==this.data.draft.unit&&(d.usageText||d.dose||d.qty||this.data.boxes||this.data.pickedUsage)){
      d.dose=''
      d.qty=''
      Object.assign(patch,{boxes:false,size:'',count:1})
      Object.assign(patch,{usageHint:'单位已变更，请重新选择用法用量',pickedUsage:false})
    }
    if(key==='usageText'){
      const result=interpret(d.usageText,d.unit)
      Object.assign(d,result.fields)
      patch.usageHint=result.hint
    }
    update(this,patch)
  },
  medBoxes(){
    const {draft,boxes}=this.data
    update(this,{draft:{...draft},boxes:!boxes,size:'',count:1})
  },
  medMore(){this.setData({expanded:!this.data.expanded})},
  restock(e){
    const med=find(this.data.f.meds,e.currentTarget.dataset.id)
    if(!med||med.stopped) return
    this.medicineForm({...med,start:today(),anchor:'',balance:0},true)
    wx.pageScrollTo({scrollTop:0,duration:0})
  }
}
module.exports={methods,packTotal}
