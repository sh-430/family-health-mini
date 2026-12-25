const types=['daily','interval','weekly','monthly','asNeeded','unset']
const labels=['每天','每 N 天','每周指定日','每月指定日','按需服用','未设置']
const weekdays=['一','二','三','四','五','六','日']
const day=86400000
const stamp=s=>Date.parse(s)/day
const manual=m=>['asNeeded','unset'].includes(m.period)
function plan(m){
  const period=m.period||'daily'
  const assert=(ok,msg)=>{if(!ok)throw Object.assign(Error(msg),{publicMessage:msg})}
  assert(types.includes(period),'请选择服用周期')
  if(period==='interval'){
    assert(Number.isInteger(+m.interval)&&+m.interval>=2&&+m.interval<=365,'请输入 2 至 365 天的间隔')
    return {period,interval:+m.interval}
  }
  if(period==='weekly'||period==='monthly'){
    const max=period==='weekly'?7:31
    assert(Array.isArray(m.on)&&m.on.length&&m.on.every(v=>Number.isInteger(v)&&v>=1&&v<=max),'请点选服用日期')
    return {period,on:[...new Set(m.on)].sort((a,b)=>a-b)}
  }
  return {period}
}
function describe(m){
  const p=m.period||'daily'
  if(manual(m)) return labels[types.indexOf(p)]
  const when=p==='weekly'?'周'+m.on.map(v=>weekdays[v-1]).join('、'):p==='monthly'?'每月'+m.on.join('、')+'日':p==='interval'?'每'+m.interval+'天':'每天'
  return when+' · '+m.freq+'次，每次'+m.dose+m.unit
}
// Count scheduled dates in [base, base+n). Preserve interval phase across corrections.
function counter(m,base){
  const s=stamp(base)
  if(m.period==='interval'){
    const delta=((stamp(m.phase||m.start)-s)%m.interval+m.interval)%m.interval
    return n=>Math.max(0,Math.ceil((n-delta)/m.interval))
  }
  if(m.period==='weekly'){
    const first=(new Date(base).getUTCDay()+6)%7+1
    const offsets=m.on.map(v=>(v-first+7)%7)
    return n=>Math.floor(n/7)*offsets.length+offsets.filter(v=>v<n%7).length
  }
  if(m.period==='monthly'){
    // Count valid occurrences before a date, skipping non-existent month days.
    const before=n=>{
      const date=new Date((s+n)*day)
      const y=date.getUTCFullYear(),month=date.getUTCMonth(),years=y-1
      const leaps=Math.floor(years/4)-Math.floor(years/100)+Math.floor(years/400)
      let count=0
      for(const v of m.on){
        count+=v<=28?years*12:v===29?years*11+leaps:v===30?years*11:years*7
        for(let i=0;i<month;i++) if(new Date(Date.UTC(y,i+1,0)).getUTCDate()>=v) count++
        if(date.getUTCDate()>v) count++
      }
      return count
    }
    const initial=before(0)
    return n=>before(n)-initial
  }
  return n=>n
}
function sameStock(old,m){
  return !!old&&JSON.stringify(plan(old))===JSON.stringify(plan(m))&&
    ['qty','start','dose','freq','unit'].every(k=>old[k]===m[k])
}
function stock(m,t){
  const base=m.anchor||m.start
  const qty=Math.round((m.anchor?m.balance:m.qty)*1000)
  const usage=describe(m)
  if(manual(m)) return {usage,manualStock:true,days:null,total:0,daily:0,left:qty/1000,due:'',state:m.stopped?'已停用':qty?'手动管理':'已耗尽'}
  const cost=Math.round(m.dose*1000)*m.freq
  const elapsed=Math.max(0,stamp(t)-stamp(base))
  const count=counter(m,base)
  const available=Math.floor(qty/cost)
  // First scheduled date without a full day's supply.
  let lo=0,hi=365001
  while(lo<hi){
    const mid=Math.floor((lo+hi)/2)
    if(count(mid+1)>available) hi=mid
    else lo=mid+1
  }
  const days=Math.max(0,lo-elapsed)
  return {usage,manualStock:false,daily:cost/1000,total:lo,days,left:Math.max(0,qty-cost*count(elapsed))/1000,
    shortage:new Date((stamp(base)+lo)*day).toISOString().slice(0,10),
    due:new Date((stamp(base)+Math.max(0,lo-m.limit))*day).toISOString().slice(0,10),
    state:m.stopped?'已停用':!days?'已耗尽':days<=m.limit?'临近开药':'正常'}
}
module.exports={types,labels,weekdays,plan,describe,manual,stock,sameStock}
