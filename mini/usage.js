const {describe}=require('./schedule')

// Only accept a complete, unambiguous expression. Never infer a dose from strength.
function number(s){
  if(s==='半') return 0.5
  if(/^\d+(?:\.\d{1,3})?$/.test(s)) return Number(s)
  const digit=c=>'零一二三四五六七八九'.indexOf(c==='两'?'二':c)
  if(s.length===1&&digit(s)>0) return digit(s)
  const m=s.match(/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/)
  return m?(m[1]?digit(m[1]):1)*10+(m[2]?digit(m[2]):0):NaN
}
function interpret(raw,unit){
  const empty={period:'unset',on:[],interval:2,phase:'',dose:'',freq:''}
  const reject=hint=>({fields:empty,hint})
  const text=(raw||'').trim().replace(/[０-９]/g,c=>String(c.charCodeAt(0)-65296))
    .replace(/[，、]/g,',').replace(/星期|礼拜/g,'周').replace(/。$/,'')
  if(!text||text==='无') return reject('未提供用法，请手动设置周期')
  if(/待核|疑似|不详|遮挡|手写|待确认/.test(text)) return reject('原文有待核信息，请核实后手动设置')
  if(/^(按需|必要时)(服用|使用)?$/.test(text)) return {fields:{...empty,period:'asNeeded'},hint:'按需服用，手动管理库存'}
  const invalid=()=>reject('无法完整识别，请按原文核对并手动设置')
  const tail=text.match(/(半|[零一二两三四五六七八九十]+|\d+(?:\.\d{1,3})?)(片|粒|袋|支|毫升|毫克|克|包|滴|丸|瓶|喷|揿|ml|mg|g)$/i)
  if(!tail) return invalid()
  const canonical=u=>({ml:'毫升',mg:'毫克',g:'克'}[u]||u)
  if(canonical(tail[2].toLowerCase())!==canonical((unit||'').trim().toLowerCase())) return reject('用量单位与库存单位不一致，请核对，不自动换算')
  const dose=number(tail[1])
  if(!(dose>=0.001&&dose<=10000)) return invalid()
  let prefix=text.slice(0,tail.index).trim().replace(/\s*[,，]\s*/g,',')
  let freq=1,period='daily',on=[],interval=2
  const times=prefix.match(/([一二两三四五六七八九十]+|\d+)次[,\s]*(?:每次)?$/)
  if(times){
    freq=number(times[1])
    if(!(freq>=1&&freq<=100)) return invalid()
    prefix=prefix.slice(0,times.index).replace(/[,\s]+$/,'')
  }
  let m
  if(!times&&/^(?:每[日天])?(早晚|早中晚|早,中,晚|早上和晚上)各$/.test(prefix)){
    freq=prefix.includes('中')?3:2
  }else if(/^(?:每天|每日|一天|一日|1日|1天)$/.test(prefix)){
    period='daily'
  }else if(/^(?:隔天|隔日)$/.test(prefix)){
    period='interval'
  }else if((m=prefix.match(/^每?([一二两三四五六七八九十]+|\d+)[日天]$/))){
    interval=number(m[1])
    if(!(interval>=2&&interval<=365)) return invalid()
    period='interval'
  }else if(/^(每|1|一)周$/.test(prefix)){
    if(freq!==1) return reject('每周总次数无法确定具体服用日，请手动选择星期和每日次数')
    period='weekly'
  }else if((m=prefix.match(/^每?周([一二三四五六日天1-7](?:,周?[一二三四五六日天1-7])*)各?$/))){
    period='weekly'
    on=m[1].split(',').map(v=>v.replace('周','')).map(v=>/[日天]/.test(v)?7:number(v))
  }else if((m=prefix.match(/^每月([一二三四五六七八九十\d]+(?:,[一二三四五六七八九十\d]+)*)[日号]各?$/))){
    period='monthly'
    on=m[1].split(',').map(number)
    if(!on.every(n=>n>=1&&n<=31)) return invalid()
  }else return invalid()
  if(new Set(on).size!==on.length) return invalid()
  on.sort((a,b)=>a-b)
  const fields={...empty,period,on,interval,dose,freq}
  const hint=period==='weekly'&&!on.length?'每周 · '+freq+'次，每次'+dose+unit+'，请指定星期':describe({...fields,unit})
  return {fields,hint}
}
function packAmount(pack,unit){
  const m=(pack||'').trim().match(/^(\d+(?:\.\d{1,3})?)([^\d\s/]+)(?:\/(?:盒|瓶|袋|板|包))?$/)
  return m&&m[2]===unit&&+m[1]>0&&+m[1]<=1000000?+m[1]:0
}

const schedule=require('./schedule')
const frequencies=Array.from({length:100},(_,i)=>i+1)
const amounts=[0.5,1,2,3,4,5,6,7,8,9,10]
const intervals=Array.from({length:364},(_,i)=>i+2)
function fromCatalog(row){
  if(!row.usagePlan) return interpret(row.usageText,row.unit)
  const fields={on:[],interval:2,phase:'',dose:'',freq:'',...row.usagePlan}
  const hint=schedule.manual(fields)||fields.freq&&fields.dose&&(!['weekly','monthly'].includes(fields.period)||fields.on.length)
    ?schedule.describe({...fields,unit:row.unit}):'请补全周期、次数和用量'
  return {fields,hint}
}
function menu(d){
  const days=d.period==='weekly'?schedule.weekdays:d.period==='monthly'?Array.from({length:31},(_,i)=>i+1):[]
  return {period:schedule.types.indexOf(d.period),freq:+d.freq||0,dose:Math.max(0,ranges.dose.indexOf(+d.dose)),interval:(+d.interval||2)-2,
    days:days.map((label,i)=>({label,n:i+1,selected:(d.on||[]).includes(i+1)}))}
}
const ranges={period:schedule.labels,freq:['请选择',...frequencies],dose:['请选择',...amounts],interval:intervals}
function picked(key,index){
  if(key==='period') return schedule.types[index]
  return index===0&&key!=='interval'?'':ranges[key][index]
}
function catalogChange(row,key,value){
  const old=fromCatalog(row).fields
  const next={period:old.period,dose:old.dose,freq:old.freq,on:old.on||[],interval:old.interval||2}
  if(key==='period'){
    if(value!==old.period) Object.assign(next,{period:value,on:[],interval:2})
    if(schedule.manual(next)) Object.assign(next,{dose:'',freq:''})
  }else if(key==='day'){
    next.on=next.on.includes(value)?next.on.filter(n=>n!==value):next.on.concat(value).sort((a,b)=>a-b)
  }else{
    if(schedule.manual(next)) next.period='daily'
    next[key]=value
  }
  return next
}
module.exports={interpret,packAmount,fromCatalog,menu,ranges,picked,catalogChange}
