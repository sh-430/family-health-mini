const db=require('../../service')
const {seal,unseal,maxBytes}=require('../../backup')
const {today,check}=require('../../core')
const periods=[7,30,90,0]
const confirm=(title,content,confirmText)=>new Promise(resolve=>wx.showModal({
  title,content,confirmText,success:r=>resolve(r.confirm),fail:()=>resolve(false)
}))
const message=content=>wx.showModal({title:'备份与恢复',content,showCancel:false})
const invoke=(name,args)=>new Promise((resolve,reject)=>wx[name]({...args,success:resolve,fail:reject}))
Page({
  data:{periods:['每 7 天','每 30 天','每 90 天','关闭'],mode:'',busy:false,path:'',fileName:''},
  onLoad(options){
    this.update()
    if(options.restore) this.choose()
  },
  update(){
    const current=db.read(),p=db.prefs()
    this.setData({sheetUsage:require('../../sheets').usage(current),exists:!!current,undoable:db.hasUndo(),index:periods.indexOf(p.days),last:p.last||'尚未备份'})
  },
  period(e){
    db.setPrefs({days:periods[+e.detail.value]})
    this.update()
  },
  start(){this.setData({mode:'export'})},
  close(){
    this.source=null
    this.setData({mode:'',fileName:''})
  },
  async choose(){
    if(!wx.chooseMessageFile) return message('请在支持文件选择的手机微信中恢复')
    try{
      const r=await invoke('chooseMessageFile',{count:1,type:'file'})
      const file=r.tempFiles[0]
      check(file&&file.size>60&&file.size<=maxBytes,'文件大小异常，请选择 .jkb 备份')
      this.source=file.path
      this.setData({mode:'restore',fileName:file.name})
    }catch(e){if(!/cancel/.test(e.errMsg||'')) message(e.publicMessage||'无法选择文件，请先将备份发送到文件传输助手')}
  },
  async submit(e){
    if(this.data.busy) return
    const {password,repeat}=e.detail.value
    const exporting=this.data.mode==='export'
    if(!password) return message('请输入备份密码')
    if(exporting&&!/^[0-9]{6}$/.test(password)) return message('请输入 6 位数字密码')
    if(exporting&&password!==repeat) return message('两次输入的密码不一致')
    const started=Date.now()
    let engine='兼容模式'
    const timing=()=>engine+' · '+((Date.now()-started)/1000).toFixed(1)+' 秒'
    let stage=exporting?'读取本机记录':'读取备份文件'
    this.setData({busy:true,stage})
    const progress=value=>{
      if(value==='处理密码 · 本机加速') engine='本机加速'
      if(value==='处理密码 0%') engine='兼容模式'
      stage=value
      if(!this.unloaded) this.setData({stage})
    }
    try{
      await new Promise(resolve=>setTimeout(resolve,20))
      if(this.unloaded) return
      const io=wx.getFileSystemManager()
      if(exporting){
        const bytes=await seal(db.read(),password,progress)
        if(this.unloaded) return
        progress('写入加密文件')
        const name='Health-'+today()+'-'+Date.now()+'.jkb'
        const path=wx.env.USER_DATA_PATH+'/'+name
        io.writeFileSync(path,bytes)
        this.clean()
        this.setData({path,name,mode:'send',timing:timing()})
      }else{
        const payload=await unseal(io.readFileSync(this.source),password,progress)
        if(this.unloaded) return
        progress('请核对恢复内容')
        const f=payload.state.f
        const summary=payload.date+' · '+f.name+'\n'+f.people.length+' 位成员，'+(f.catalog||[]).length+' 种药品库条目，'+f.meds.length+' 项用药，'+f.visits.length+' 次就诊，'+f.checks.length+' 项检查，'+f.alerts.length+' 条提醒。'
        const caution='\n解密校验耗时 · '+timing()+(db.read()?'\n将替换全部本机记录，不合并。保留上次恢复前的副本，可在本页撤销。':'\n将这些记录导入此设备。')
        if(!await confirm('确认恢复备份？',summary+caution,'确认恢复')||this.unloaded) return
        progress('恢复本机记录')
        db.replace(payload.state)
        db.setPrefs({last:payload.date,since:today()})
        this.finish('已恢复备份')
      }
    }catch(e){if(!this.unloaded) message(e.publicMessage||stage+'失败，请检查可用空间和微信版本')}
    finally{if(!this.unloaded) this.setData({busy:false,stage:''})}
  },
  async send(){
    if(!wx.shareFileMessage) return message('请使用支持文件转发的手机微信进行备份')
    if(this.data.busy) return
    this.setData({busy:true})
    try{
      await invoke('shareFileMessage',{filePath:this.data.path,fileName:this.data.name})
      if(this.unloaded) return
      if(await confirm('确认已保存？','请核对文件已成功发送并另存到安全位置。聊天文件可能过期，密码请分开保存。','已保存')){
        db.setPrefs({last:today()})
        this.clean()
        this.close()
        this.update()
      }
    }catch(e){message('尚未确认保存，备份日期未更新，可以重新发送')}
    finally{this.setData({busy:false})}
  },
  clean(){
    if(this.data.path){
      try{wx.getFileSystemManager().unlinkSync(this.data.path)}catch(e){}
      this.setData({path:''})
    }
  },
  cancel(){this.clean();this.close()},
  onUnload(){this.unloaded=true;this.clean()},
  async undo(){
    if(!await confirm('撤销上次恢复？','恢复之后新增或更改的记录也会被替换。请先备份需要保留的内容。','撤销恢复')) return
    try{db.undo();db.setPrefs({last:'',since:today()});this.finish('已撤销恢复')}
    catch(e){message(e.publicMessage||'撤销失败，请检查手机可用空间')}
  },
  finish(title){
    this.clean()
    wx.reLaunch({url:'/pages/home/index',success:()=>wx.showToast({title,icon:'none'})})
  }
})
