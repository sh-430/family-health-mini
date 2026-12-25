const {check,str}=require('./core')
const normalize=s=>(s||'').replace(/\s/g,'').replace(/（/g,'(').replace(/）/g,')')
  .replace(/Ⅱ/g,'II').replace(/Ⅰ/g,'I').replace(/µ/g,'μ').replace(/₃/g,'3').toLowerCase()
const identity=x=>JSON.stringify([normalize(x.brand),normalize(x.name),x.spec==='无'?'':normalize(x.spec)])
function clean(row){
  const x={}
  for(const [field,max] of Object.entries({name:100,brand:50,spec:100,unit:10,pack:80,usageText:120,note:200})){
    x[field]=str(row[field]||'',max,field==='name'||field==='unit')
    check(!/[\r\n|]/.test(x[field]),'字段里不能有换行或竖线')
  }
  if(row.photo){
    check(typeof row.photo==='string'&&row.photo.length<=64000&&/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(row.photo),'缩略图无效或过大')
    x.photo=row.photo
  }
  if(row.usagePlan){
    const p=row.usagePlan
    const {plan,manual}=require('./schedule')
    check(p&&typeof p.period==='string','请选择周期')
    x.usagePlan=plan(p)
    if(!manual(p)){
      check(Number.isInteger(p.freq)&&p.freq>=1&&p.freq<=100&&p.dose>0&&p.dose<=10000&&Number.isFinite(p.dose)&&/^\d+(?:\.\d{1,3})?$/.test(String(p.dose)),'请补全次数和每次用量')
      Object.assign(x.usagePlan,{freq:p.freq,dose:p.dose})
    }
  }
  return x
}
function parse(text){
  check(typeof text==='string'&&text.length<=450000,'清单过大，请分批导入')
  text=text.replace(/^\uFEFF/,'').trim()
  let items
  if(text.startsWith('{')){
    const doc=JSON.parse(text)
    check(doc.format==='JKB-CATALOG-2'&&Array.isArray(doc.items),'图文清单格式无效')
    items=doc.items
  }else{
    const lines=text.split(/\r\n?|\n/).map(x=>x.trim()).filter(Boolean)
    if(lines[0]&&/^(品牌\|)?药品名\|规格\|单位/.test(lines[0])) lines.shift()
    items=lines.map((line,i)=>{
      const parts=line.split('|')
      if(parts.length===6||parts.length===7){
        const [brand,name,spec,unit,pack,usageText,note='']=parts
        return {brand,name,spec,unit,pack,usageText,note}
      }
      check(parts.length===3||parts.length===4,'第 '+(i+1)+' 条格式不符，请用 | 分隔各列')
      const [name,spec,unit,note='']=parts
      return {name,spec,unit,note}
    })
  }
  check(items.length>0&&items.length<=100,'每次可核对 1 至 100 项')
  return items.map(x=>({...clean(x),selected:false}))
}
function merge(existing,rows){
  const next=existing.slice()
  const keys=new Set(next.map(identity))
  for(const row of rows){
    if(row.selected!==true) continue
    const x=clean(row),key=identity(x)
    if(keys.has(key)) continue
    keys.add(key)
    next.push(x)
  }
  check(next.length<=500,'药品库最多保存 500 种药品')
  return next
}
module.exports={clean,parse,merge,identity}
