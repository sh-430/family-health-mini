// Local journal logic. All dates use China standard time.
const DAY=86400000
const today=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10)
const add=(date,n)=>new Date(Date.parse(date)+n*DAY).toISOString().slice(0,10)
const kinds=['people','meds','visits','checks','alerts']
const fresh=name=>({name,people:[],meds:[],visits:[],checks:[],alerts:[],rev:0})
function check(ok,msg='请检查输入内容'){
  if(!ok) throw Object.assign(new Error(msg),{publicMessage:msg})
}
function str(value,max=100,required=true){
  check(typeof value==='string'&&value.trim().length<=max&&(!required||value.trim()),'请填写必填项并检查文字长度')
  return value.trim()
}
function date(v){
  check(/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&add(v,0)===v,'日期无效')
  return v
}
function num(v,min=0,max=1000000,integer=false){
  check(/^[0-9]+(\.\d{1,3})?$/.test(String(v))&&+v>=min&&+v<=max&&(!integer||Number.isInteger(+v)),'数量或天数无效，请检查范围和小数位')
  return +v
}
const find=(list,id)=>list.find(x=>x.id===id)
const {stock,plan,manual,sameStock}=require('./schedule')
function settle(f,t,id){
  for(const a of f.alerts){
    if(a.status==='已推迟'&&a.date<=t) a.status='待处理'
  }
  for(const m of f.meds){
    const s=stock(m,t)
    if(!m.stopped&&!s.manualStock&&s.days<=m.limit&&!f.alerts.some(a=>a.med===m.id&&a.cycle===m.cycle&&(!a.manual||pending(a)&&a.date<=t))){
      f.alerts.unshift({id:id(),member:m.member,med:m.id,date:s.due,cycle:m.cycle,status:'待处理',note:m.note})
    }
  }
}
const pending=a=>['已推迟','待处理'].includes(a.status)
function close(f,m){
  for(const a of f.alerts) if(a.med===m.id&&pending(a)) a.status='已关闭'
}
function refill(f,m,value,t,id){
  check(m&&!m.stopped,'请先恢复使用该药品')
  const qty=num(value,0.001)
  if(m.period==='interval') m.phase=m.phase||m.start
  check(stock({...m,qty,start:t,anchor:''},t).total<=365000,'库存天数过大，请检查单位')
  close(f,m)
  Object.assign(m,{qty,start:t,anchor:'',balance:0,cycle:id()})
}
function mutate(f,user,p,t,id){
  const {kind,op,data:d={}}=p
  check(kinds.includes(kind)&&p.rev===f.rev,'记录已更新，请下拉刷新后重试')
  const rows=f[kind], old=find(rows,p.id)
  check(old||(!p.id&&op==='save'),'记录不存在')
  const member=kind==='people'?old:find(f.people,old?old.member:d.member)
  check(kind==='people'&&!old||member&&member.owner===user,'仅成员创建者可修改')
  if(op==='remove'){
    check(kind!=='alerts')
    f[kind]=rows.filter(x=>x!==old)
    if(kind==='people') for(const k of kinds.slice(1)) f[k]=f[k].filter(x=>x.member!==old.id)
    if(kind==='meds') f.alerts=f.alerts.filter(x=>x.med!==old.id)
  }else if(kind==='visits'&&op==='toggleFlag'){
    check(d.key==='printStatus'||d.key==='reimbursement','无效的就诊标记')
    const [off,on]=d.key==='printStatus'?['未打印','已打印']:['未报销','已报销']
    old[d.key]=old[d.key]===on?off:on
  }else if(kind==='meds'&&op==='restock'){
    const alert=f.alerts.find(a=>a.med===old.id&&pending(a))
    refill(f,old,d.qty,t,id)
    if(alert) alert.status='已处理'
  }else if(kind==='meds'&&op==='toggle'){
    old.stopped=!old.stopped
    close(f,old)
    old.cycle=id()
  }else if(kind==='meds'&&op==='adjust'){
    check(d.mode!=='天'||(old.period||'daily')==='daily','请按实际剩余数量校正')
    const balance=d.mode==='天'?num(d.value,0,36500,true)*stock(old,t).daily:num(d.value)
    old.balance=num(Math.round(balance*1000)/1000)
    old.anchor=t
    check(stock(old,t).total<=365000,'库存天数过大，请检查单位')
    close(f,old)
    old.cycle=id()
  }else if(kind==='alerts'&&old){
    check(pending(old),'提醒已结束')
    if(op==='snooze'){
      check([1,3,7].includes(d.days))
      old.date=add(t,d.days)
      old.status='已推迟'
    }else if(op==='refill'){
      const m=find(f.meds,old.med)
      refill(f,m,d.qty,t,id)
      old.status='已处理'
    }else{
      check(op==='close')
      old.status='已关闭'
    }
  }else{
    check(op==='save')
    const x={id:old?old.id:id(),note:str(d.note||'',500,false)}
    if(kind!=='people') x.member=member.id
    if(kind==='people'){
      Object.assign(x,{owner:user,name:str(d.name,30),relation:str(d.relation,20),sex:str(d.sex,8),
        birth:date(d.birth),allergy:str(d.allergy||'',200,false),history:str(d.history||'',200,false)})
      check(x.birth<=t,'出生日期不能晚于今天')
    }
    if(kind==='meds'){
      Object.assign(x,plan(d),{brand:str(d.brand||'',50,false),usageText:str(d.usageText||'',120,false),name:str(d.name),spec:str(d.spec||'',100,false),dose:manual(d)?0:num(d.dose,0.001,10000),
        unit:str(d.unit,10),freq:manual(d)?0:num(d.freq,1,100,true),start:date(d.start),qty:num(d.qty,0.001),
        limit:num(d.limit,0,3650,true),stopped:old?old.stopped:false})
      check(x.start<=t,'开始日期不能晚于今天')
      if(x.period==='interval') x.phase=old&&old.period===x.period&&old.start===x.start&&old.interval===x.interval?old.phase||old.start:x.start
      check(stock(x,t).total<=365000,'库存天数过大，请检查单位')
      const reset=!sameStock(old,x)
      if(old&&(reset||x.limit!==old.limit)) close(f,old)
      x.cycle=reset||x.limit!==old.limit?id():old.cycle
      if(!reset&&old.anchor) Object.assign(x,{anchor:old.anchor,balance:old.balance})
    }
    if(kind==='visits'){
      const tags=str(d.tags,200).split(/[，,、；;\s]+/).filter(Boolean)
      check(tags.length,'请填写病症关键词')
      Object.assign(x,{hospital:str(d.hospital),date:date(d.date),result:str(d.result,300),tags:[...new Set(tags)]})
      x.printStatus=d.printStatus||(old&&old.printStatus)||'未打印'
      x.reimbursement=d.reimbursement||(old&&old.reimbursement)||'未报销'
      check(['未打印','已打印'].includes(x.printStatus),'请选择打印状态')
      check(['已报销','未报销'].includes(x.reimbursement),'请选择报销状态')
      if(d.sheetIds&&d.sheetIds.length){
        check(Array.isArray(d.sheetIds)&&d.sheetIds.length<=3&&new Set(d.sheetIds).size===d.sheetIds.length,'每次就诊最多三张药品单')
        x.sheetIds=d.sheetIds
      }
      check(x.date<=t,'就诊日期不能晚于今天')
    }
    if(kind==='checks'){
      check(['待检查','已完成','已取消'].includes(d.status))
      Object.assign(x,{name:str(d.name),date:date(d.date),status:d.status})
    }
    if(kind==='alerts'){
      const m=find(f.meds,d.med)
      check(m&&!m.stopped&&m.member===member.id,'请选择本成员正在使用的药品')
      Object.assign(x,{date:date(d.date),med:m.id,cycle:m.cycle,status:'待处理',manual:true})
    }
    if(old) rows[rows.indexOf(old)]=x
    else rows.unshift(x)
  }
  settle(f,t,id)
  f.rev++
}
module.exports={today,add,fresh,stock,settle,mutate,find,check,str,num,pending,kinds}
