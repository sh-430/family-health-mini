const {call,due}=require('../../service')
const {today,find}=require('../../core')
const visit=require('./visit')
const medicine=require('./medicine')
const {titles,labels,render,fields}=require('./view')
const toast=title=>wx.showToast({title,icon:'none',duration:2600})
const ask=options=>new Promise(resolve=>wx.showModal({...options,success:r=>resolve(r.confirm?r.content||true:false),fail:()=>resolve(false)}))
const choose=itemList=>new Promise(resolve=>wx.showActionSheet({itemList,success:r=>resolve(r.tapIndex),fail:()=>resolve(-1)}))
Page({
  ...medicine.methods,
  ...visit.methods,
  exportVisits(){return require('../../visit-export').send(this.data.rows)},
  showPhoto(e){this.setData({zoomPhoto:this.data[e.currentTarget.dataset.source]||''})},
  dismissPhoto(){this.setData({zoomPhoto:''})},
  catalog(){wx.navigateTo({url:'/pages/catalog/index'})},
  data:{titles,labels,tabs:['home','meds','visits','checks','mine'],tabNames:['首页','用药','就诊','检查','我的'],
    k:'home',mode:'list',agreed:false,filter:'',status:'全部',query:'',today:today(),draft:{},busy:false},
  onLoad(){this.refresh()},
  onShow(){
    if(this.data.f&&this.data.mode==='list') this.refresh()
    this.timer=setInterval(()=>{if(this.data.f&&this.data.mode==='list'&&!this.data.busy&&this.data.today!==today()) this.refresh()},60000)
  },
  onHide(){clearInterval(this.timer)},
  onUnload(){clearInterval(this.timer)},
  async onPullDownRefresh(){
    if(this.data.mode==='list'&&this.data.f) await this.refresh()
    wx.stopPullDownRefresh()
  },
  agree(){this.setData({agreed:!this.data.agreed})},
  privacy(){
    wx.showModal({title:'本机隐私说明',showCancel:false,content:'家庭健康记录保存在本机微信小程序存储中，不上传到开发者服务器。导入药品时，仅在你选择清单文件或点击读取剪贴板后，读取相应内容用于本机预览。药盒缩略图和压缩后的就诊药品单仅在本机保存，随加密备份导出。本机记录未另设密码，请保护设备并经家人同意后录入。备份文件使用密码加密。就诊 Excel 未加密，可按需包含药品单图片，发送到聊天时由微信传输。日历事件会写入系统日历。换机或清理数据前请备份。'})
  },
  backup(){
    if(!this.data.f&&!this.data.agreed) return toast('请先阅读并同意隐私说明')
    wx.navigateTo({url:'/pages/backup/index'+(this.data.f?'':'?restore=1')})
  },
  async request(action,args){
    if(this.data.busy) return toast('正在处理，请稍后重试')
    this.setData({busy:true})
    try{return await call(action,args)}
    catch(e){toast(e.publicMessage||'本机读写失败，请检查存储空间')}
    finally{this.setData({busy:false})}
  },
  async create(){
    if(!this.data.agreed) return toast('请先阅读并同意隐私说明')
    const result=await this.request('create',{name:this.data.familyName||'我的家'})
    if(result) this.show(result)
  },
  async refresh(){
    const result=await this.request('read')
    if(result&&result.f&&this.data.mode==='list') this.show(result)
  },
  show(patch={}){
    const state={...this.data,...patch}
    const {f,user,k,filter,status,query}=state
    this.setData({...patch,backupDue:due(f),...render(f,user,k,filter,status,query),today:today()})
  },
  nav(e){
    if(this.data.sheetBusy) return
    const k=typeof e==='string'?e:e.currentTarget.dataset.k
    this.show({k,sheetImages:[],sheetZoom:false,mode:'list',query:'',filter:'',status:'全部',detail:null})
    wx.pageScrollTo({scrollTop:0,duration:0})
  },
  back(){
    if(this.data.sheetBusy) return
    if(this.data.sheetZoom) return this.zoomSheet()
    if(this.data.mode!=='list') this.show({mode:'list',detail:null,sheetImages:[],draft:{}})
    else this.nav(this.data.k==='people'?'mine':'home')
  },
  filter(e){this.show({filter:(this.data.f.people[+e.detail.value-1]||{}).id||''})},
  status(e){this.show({status:e.currentTarget.dataset.value})},
  search(e){this.show({query:e.detail.value})},
  input(e){this.setData({[e.currentTarget.dataset.key]:e.detail.value})},
  open(e){
    const {kind,id}=e.currentTarget.dataset
    const {f,user}=this.data
    const detail=find(render(f,user,kind).rows,id)
    const d={...detail,tags:detail.tags?detail.tags.join('、'):''}
    this.setData({mode:'detail',detail,sheetImages:kind==='visits'?visit.load(detail):[],sheetZoom:false,calendarDate:detail.date||'',calendarTime:'09:00',detailPhoto:detail.photoIndex?f.catalog[detail.photoIndex-1].photo:'',info:fields(kind,f,user,d,true).filter(field=>kind!=='meds'||!['dose','freq'].includes(field.key)).map(field=>({
      label:field.label.replace('（选填）',''),value:field.key==='member'?d.person:field.key==='med'?d.title:d[field.key]||d[field.key]===0?d[field.key]:'未填写'
    }))})
    wx.pageScrollTo({scrollTop:0,duration:0})
  },
  edit(e){
    const {f,user,filter,detail}=this.data
    const old=e.currentTarget.dataset.edit?detail:null
    const kind=old?old.kind:e.currentTarget.dataset.kind||this.data.k
    const mine=f.people.filter(p=>p.owner===user.key)
    if(kind!=='people'&&!mine.length){this.nav('people');return toast('请先添加自己管理的成员')}
    const meds=f.meds.filter(m=>!m.stopped&&find(mine,m.member))
    if(kind==='alerts'&&!meds.length){this.nav('meds');return toast('请先添加在用药品')}
    const d=old?{...find(f[kind],old.id)}:{member:kind==='alerts'?meds[0].member:(find(mine,filter)||mine[0]||{}).id||'',
      date:today(),start:today(),limit:user.limit,unit:'片',freq:1,status:'待检查',sex:'未填写'}
    if(kind==='visits'){d.reimbursement=d.reimbursement||'未报销';d.printStatus=d.printStatus||'未打印'}
    if(old&&old.tags) d.tags=old.tags.join(' ')
    if(kind==='meds'){
      if(!old) Object.assign(d,{dose:'',freq:'',name:'',qty:''})
      this.medicineForm(d)
    }else this.setData({mode:'form',kind,sheetImages:old&&kind==='visits'?this.data.sheetImages:[],sheetChanged:false,sheetZoom:false,draft:d,form:fields(kind,f,user,d,!!old),restocking:false})
    wx.pageScrollTo({scrollTop:0,duration:0})
  },
  change(e){
    const field=this.data.form[e.currentTarget.dataset.i]
    const d={...this.data.draft}
    d[field.key]=field.type==='select'?field.options[+e.detail.value].id:e.detail.value
    if(field.key==='member') d.med=''
    const {kind,f,user}=this.data
    this.setData({draft:d,form:fields(kind,f,user,d,!!d.id)})
  },
  async write(kind,id,op,data={}){
    const result=await this.request('write',{payload:{kind,id:id||'',op,data,rev:this.data.f.rev}})
    if(!result) return
    this.show({...result,mode:'list',sheetImages:[],sheetChanged:false,sheetZoom:false,detail:null,status:'全部',query:'',filter:'',draft:{}})
    wx.pageScrollTo({scrollTop:0,duration:0})
    toast('已更新')
  },
  async save(){
    const {draft,kind,restocking,matches}=this.data
    if(kind==='meds'){
      if(!draft.name.trim()) return toast('请填写药品名')
      if(!draft.unit.trim()||(!require('../../schedule').manual(draft)&&(!+draft.dose||!+draft.freq))) return toast('请确认药品单位并选齐两个数字')
      if(!+draft.qty) return toast('请填写有效的购买数量')
      if(restocking) return this.write(kind,draft.id,'restock',{qty:draft.qty})
      if(['weekly','monthly'].includes(draft.period)&&!draft.on.length) return toast('请先点选服用日期')
      if(this.data.pickedUsage||(draft.usageText&&this.data.usageHint)){
        const {dates,memberName}=this.data
        if(!dates&&!require('../../schedule').manual(draft)) return toast(this.data.preview||'请检查用量、库存及提前天数')
        const summary=dates?dates.usage+'\n预计库存不足 '+dates.shortage+(draft.stopped?'\n已停用，暂停提醒':'\n开药提醒 '+dates.due):'手动管理，不自动扣减库存或生成开药提醒'
        const source=draft.usageText&&draft.usageText!=='无'?'原文 '+draft.usageText+'\n':''
        if(!await ask({title:'核对用药与库存',content:memberName+' · '+draft.name+'\n'+source+summary+'\n起始库存 '+draft.qty+draft.unit+' · '+draft.start+' 起',confirmText:'确认保存',cancelText:'返回修改'})) return
      }
      if(!draft.id&&matches.some(m=>require('../../catalog').identity(m)===require('../../catalog').identity(draft))){
        if(!await ask({title:'已有相同药品',content:'继续会创建另一条独立记录。若只是补充库存，请返回点选「再次购药」。',confirmText:'另建记录',cancelText:'返回'})) return
      }
    }
    if(kind==='visits'&&this.data.sheetBusy) return toast('图片处理中，请稍候')
    return this.write(kind,draft.id,'save',kind==='visits'?visit.withPhoto(this,draft):draft)
  },
  async act(e){
    const {kind,id,unit}=this.data.detail
    const op=e.currentTarget.dataset.op
    const data={}
    if(op==='remove'&&!await ask({title:'确认删除？',content:kind==='people'?'该成员的全部用药、提醒、就诊与检查记录将一并删除，无法恢复。':'删除后无法恢复，关联提醒也会移除。',confirmText:'删除',confirmColor:'#c74f3f'})) return
    if(op==='close'&&!await ask({title:'关闭本次提醒？',content:'本轮库存将不再自动提醒。'})) return
    if(op==='adjust'){
      const i=(this.data.detail.period||'daily')!=='daily'?0:await choose(['按剩余数量校正','按剩余天数校正'])
      if(i<0) return
      data.mode=i?'天':'数量'
      data.value=await ask({title:'今天剩余多少'+(i?'天':unit)+'？',editable:true,placeholderText:'输入非负数'})
      if(typeof data.value!=='string') return
    }
    if(op==='refill'){
      data.qty=await ask({title:'录入新购数量（'+unit+'）',editable:true,placeholderText:'从今天起重置库存'})
      if(typeof data.qty!=='string') return
    }
    if(op==='snooze'){
      const i=await choose(['推迟 1 天','推迟 3 天','推迟 7 天'])
      if(i<0) return
      data.days=[1,3,7][i]
    }
    if(op==='save') Object.assign(data,find(this.data.f.checks,id),{status:e.currentTarget.dataset.status})
    return this.write(kind,id,op,data)
  },
  async settings(e){
    const {user}=this.data
    const key=e.currentTarget.dataset.key
    const args={limit:user.limit,calendar:user.calendar}
    if(key==='limit'){
      const v=await ask({title:'新增药品默认提前天数',editable:true,content:String(user.limit)})
      if(typeof v!=='string') return
      args.limit=v
    }
    if(key==='calendar') args.calendar=!user.calendar
    const result=await this.request('settings',args)
    if(result){this.show(result);toast('设置已更新')}
  },
  calendar(){
    const {detail,calendarDate,calendarTime}=this.data
    require('../../calendar').addEvent(detail,calendarDate,calendarTime)
  }
})
