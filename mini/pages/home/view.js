const {today,add,stock,find,pending}=require('../../core')
const {identity}=require('../../catalog')
const titles={home:'今日待办',people:'家庭成员',meds:'用药记录',alerts:'开药提醒',visits:'就诊记录',checks:'待检查项目',mine:'我的家庭'}
const labels={people:'成员',meds:'药品',visits:'就诊',checks:'检查',alerts:'提醒'}
const statuses={visits:['全部','未打印','已打印','未报销','已报销'],checks:['全部','待检查','已完成','已取消'],alerts:['全部','待处理','已推迟','已处理','已关闭'],meds:['全部','正常','临近开药','已耗尽','手动管理','已停用']}
const schema={
  people:['name 姓名','relation 与我的关系','sex 性别 select 男/女/未填写','birth 出生日期 date','allergy 过敏史?','history 基础病?'],
  meds:['brand 品牌?','name 药品名','usageText 用法用量原文?','spec 规格/剂量?','dose 每次服用数量 digit','unit 计量单位（购买与服用一致，如片、粒）','freq 每日频次 number','start 开始服用日期 date','qty 购买数量 digit','limit 提前开药天数 number'],
  visits:['hospital 医院','date 就诊或检查日期 date','printStatus 打印状态 select 未打印/已打印','reimbursement 报销状态 select 未报销/已报销','result 检查结果概括','tags 病症关键词（用空格或逗号分隔）'],
  checks:['name 病症或检查项目','date 计划检查日期 date','status 状态 select 待检查/已完成/已取消'],
  alerts:['med 药品 select','date 建议开药日期 date']
}
function fields(k,f,user,d,edit){
  const list=schema[k].concat('note 备注? area')
  if(k!=='people') list.unshift('member 成员 select')
  return list.map(line=>{
    const [key,label,type='text',opts='']=line.split(' ')
    let options=opts.split('/').map(name=>({id:name,name}))
    if(key==='member') options=f.people.filter(x=>x.owner===user.key)
    if(key==='med') options=f.meds.filter(m=>m.member===d.member&&!m.stopped).map(m=>({id:m.id,name:(m.brand||'')+' '+m.name+' '+m.spec}))
    return {key,label:label.replace('?','（选填）'),type,options,locked:edit&&key==='member',
      display:(find(options,d[key])||{}).name||d[key]||'',index:Math.max(0,options.findIndex(o=>o.id===d[key]))}
  })
}
const asc=(a,b)=>a.date.localeCompare(b.date)
function render(f,user,k,filter='',status='全部',query=''){
  const t=today()
  const pictures=new Map((f.catalog||[]).map((x,i)=>[identity(x),x.photo?i+1:0]))
  const decorate=(x,kind)=>{
    const person=kind==='people'?x:find(f.people,x.member)
    const med=kind==='alerts'?find(f.meds,x.med):kind==='meds'?x:null
    const s=med?stock(med,t):{}
    const tone=s.manualStock?'blue':med?(s.days===0?'red':s.days<=med.limit?'orange':'green'):'blue'
    return {...x,...s,kind,...(kind==='visits'?{printStatus:x.printStatus||'未打印',reimbursement:x.reimbursement||'未报销'}:{}),person:person.name,own:person.owner===user.key,
      photoIndex:med?pictures.get(identity(med))||0:0,title:med?((med.brand?med.brand+' · ':'')+med.name):x.hospital||x.name,tone,unit:med?med.unit:'',limit:med?med.limit:0,
      active:pending(x),overdue:x.date<t&&x.status==='待检查'}
  }
  const checks=f.checks.filter(x=>x.status==='待检查'&&x.date<=add(t,7)).sort(asc).map(x=>decorate(x,'checks'))
  const alerts=f.alerts.filter(x=>x.status==='待处理'&&x.date<=t).sort(asc).map(x=>decorate(x,'alerts'))
  const q=query.trim().toLowerCase()
  const rows=(f[k]||[]).filter(x=>!filter||x.member===filter).map(x=>decorate(x,k))
    .filter(x=>!q||(x.tags?x.tags.join(' '):x.title).toLowerCase().includes(q))
    .filter(x=>status==='全部'||(k==='visits'?[x.printStatus,x.reimbursement].includes(status):(k==='meds'?x.state:x.status)===status))
  if(k==='visits') rows.sort((a,b)=>asc(b,a))
  if(k==='checks'||k==='alerts') rows.sort(asc)
  return {rows,checks,alerts,memberIndex:f.people.findIndex(p=>p.id===filter)+1,statuses:statuses[k]||[],names:['全部成员',...f.people.map(x=>x.name)],
    dateText:Number(t.slice(5,7))+'月'+Number(t.slice(8))+'日  星期'+'日一二三四五六'[new Date(t).getUTCDay()]}
}
module.exports={titles,labels,fields,render}
