const {fresh,mutate,today,add,settle,num,check,str,kinds}=require('./core')
const catalog=require('./catalog')
const sheets=require('./sheets')
const id=()=>Date.now().toString(36)+Math.random().toString(36).slice(2)
const key='journal-local-v1'
const previous='journal-before-restore-v1'
const read=()=>wx.getStorageSync(key)||null
const prefs=()=>wx.getStorageSync('journal-backup-prefs')||{days:30,last:'',since:today()}
function setPrefs(patch){
  wx.setStorageSync('journal-backup-prefs',{...prefs(),...patch})
}
function due(f){
  const p=prefs()
  return !!(p.days&&f.people.length&&today()>=add(p.last||p.since,p.days))
}
function persist(state){
  check(JSON.stringify(state.f.catalog||[]).length<=420000,'药品库容量不足，请减少图片或分批导入')
  try{wx.setStorageSync(key,state)}
  catch(e){check(false,'未能写入，请检查手机空间并备份已有记录')}
  return state
}
function validate(state){
  const {f,user}=state
  check(user.key==='me'&&typeof user.calendar==='boolean')
  num(user.limit,0,3650,true)
  str(f.name,30)
  if(f.catalog!==undefined){
    check(Array.isArray(f.catalog)&&f.catalog.length<=500,'药品库格式错误')
    f.catalog=f.catalog.map(catalog.clean)
  }
  check(Number.isSafeInteger(f.rev)&&f.rev>=0)
  const people=new Set(),meds=new Map(),ids=new Set()
  const validDate=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&add(d,0)===d
  for(const kind of kinds){
    check(Array.isArray(f[kind]))
    for(const x of f[kind]){
      str(x.id,80)
      check(!ids.has(x.id))
      ids.add(x.id)
      if(kind==='people'){
        check(x.owner==='me'&&validDate(x.birth))
        people.add(x.id)
      }else check(people.has(x.member))
      if(kind==='meds'){
        check(validDate(x.start)&&(!x.anchor||validDate(x.anchor)))
        const schedule=require('./schedule')
        schedule.plan(x)
        if(x.phase) check(validDate(x.phase))
        if(!schedule.manual(x)){num(x.dose,0.001,10000);num(x.freq,1,100,true)}
        num(x.qty,0.001); num(x.limit,0,3650,true)
        if(x.anchor) num(x.balance)
        meds.set(x.id,x.member)
      }
      if(['checks','visits','alerts'].includes(kind)) check(validDate(x.date))
      if(kind==='visits'){
        check(Array.isArray(x.tags)&&x.tags.every(tag=>typeof tag==='string'))
        check(x.printStatus===undefined||['未打印','已打印'].includes(x.printStatus))
        check(x.reimbursement===undefined||['已报销','未报销'].includes(x.reimbursement))
        check(x.sheetIds===undefined||Array.isArray(x.sheetIds)&&x.sheetIds.length<=3&&x.sheetIds.every(sheets.validId))
      }
      if(kind==='alerts') check(meds.get(x.med)===x.member)
      if(kind!=='alerts') str(kind==='visits'?x.hospital:x.name)
    }
  }
  return state
}
function replace(state){
  validate(state)
  sheets.verify(state)
  const current=read(),prior=wx.getStorageSync(previous)
  const images={}
  const visits=state.f.visits.map(v=>{
    if(!v.sheetIds) return v
    const sheetIds=v.sheetIds.map(source=>{
      const next=id()
      images[next]=state.sheets[source]
      return next
    })
    return {...v,sheetIds}
  })
  state={f:{...state.f,visits},user:state.user}
  settle(state.f,today(),id)
  state.f.rev=Math.max(state.f.rev,current?current.f.rev:0)+1
  const result=sheets.stage(state,images,()=>{
    if(current) wx.setStorageSync(previous,current)
    try{return persist(state)}catch(e){
      if(prior) wx.setStorageSync(previous,prior)
      else wx.removeStorageSync(previous)
      throw e
    }
  })
  sheets.cleanup(sheets.ids(prior),state,current)
  return result
}
function undo(){
  const old=wx.getStorageSync(previous)
  check(old,'没有可撤销的恢复')
  const current=read()
  validate(old)
  sheets.verify(sheets.snapshot(old))
  settle(old.f,today(),id)
  old.f.rev=Math.max(old.f.rev,current?current.f.rev:0)+1
  const result=persist(old)
  wx.removeStorageSync(previous)
  sheets.cleanup(sheets.ids(current),result)
  return result
}
async function call(action,args={}){
  const state=read()
  if(action==='create'){
    check(!state,'本机已有家庭，请重新打开')
    const f=fresh(str(args.name||'我的家',30))
    setPrefs({since:today(),last:''})
    return persist({f,user:{key:'me',limit:7,calendar:true}})
  }
  if(!state){check(action==='read','请先创建家庭');return {}}
  if(action==='catalog'){
    const f=state.f
    check(f.rev===args.rev,'数据已更改，请返回后重新核对')
    if(args.edit){
      check(f.catalog&&f.catalog[args.index])
      const item=catalog.clean(args.edit)
      check(!f.catalog.some((x,i)=>i!==args.index&&catalog.identity(x)===catalog.identity(item)),'已有相同品牌、药名和规格')
      f.catalog[args.index]=item
    }else if(args.rows){
      const saved=f.catalog||[]
      const next=catalog.merge(saved,args.rows)
      check(next.length>saved.length,'没有选中的新药品')
      f.catalog=next
    }else{
      check(Number.isInteger(args.index)&&args.index>=0&&f.catalog&&args.index<f.catalog.length)
      f.catalog.splice(args.index,1)
    }
    f.rev++
  }
  if(action==='settings') Object.assign(state.user,{limit:num(args.limit,0,3650,true),calendar:args.calendar})
  if(action==='write'){
    const p=args.payload,before=sheets.ids(state),images={}
    if(p.kind==='visits'&&p.op==='save'){
      const old=state.f.visits.find(v=>v.id===p.id)
      const existing=old&&old.sheetIds||[]
      const data={...p.data,sheetIds:existing}
      if(data.sheetPhotos!==undefined){
        check(Array.isArray(data.sheetPhotos)&&data.sheetPhotos.length<=3,'每次就诊最多三张药品单')
        data.sheetIds=data.sheetPhotos.map(photo=>{
          if(photo.id){
            check(existing.includes(photo.id),'药品单不属于这条记录')
            return photo.id
          }
          const next=id()
          images[next]=photo.raw
          return next
        })
      }
      mutate(state.f,'me',{...p,data},today(),id)
    }else mutate(state.f,'me',p,today(),id)
    if(Object.keys(images).length||before.length!==sheets.ids(state).length){
      const prior=wx.getStorageSync(previous)
      const result=Object.keys(images).length?sheets.stage(state,images,()=>persist(state)):persist(state)
      sheets.cleanup(before,state,prior)
      return result
    }
  }
  if(action==='read'){
    if(wx.getStorageInfoSync&&wx.getStorageInfoSync().keys.some(k=>k.startsWith('journal-sheet-'))){
      sheets.migrate(state,wx.getStorageSync(previous))
    }
    const before=JSON.stringify(state.f.alerts)
    settle(state.f,today(),id)
    if(before===JSON.stringify(state.f.alerts)) return state
    state.f.rev++
  }
  return persist(state)
}
module.exports={call,read,prefs,setPrefs,due,validate,replace,undo,hasUndo:()=>!!wx.getStorageSync(previous)}
