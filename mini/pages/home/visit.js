const sheets=require('../../sheets')
const prefix='data:image/jpeg;base64,'
const warn=content=>wx.showModal({title:'就诊药品单',content,showCancel:false})
function load(visit){
  return (visit.sheetIds||[]).map(id=>{
    try{return {id,src:sheets.src(id)}}
    catch(e){return {id,src:''}}
  })
}
async function pick(source,count,single){
  const options={count:single?1:count,sourceType:[source]}
  if((single||!wx.chooseMedia)&&wx.chooseImage){
    const result=await wx.chooseImage({...options,sizeType:['compressed']})
    return result.tempFilePaths||[]
  }
  const result=await wx.chooseMedia({...options,mediaType:['image'],sizeType:['compressed']})
  return (result.tempFiles||[]).map(file=>file.tempFilePath)
}
function failed(error,stage,source,retry){
  const msg=String(error.errMsg||error.message||'无详细信息')
  const code=error.errno||error.errCode
  if(/cancel|取消/i.test(msg)) return
  if(error.publicMessage) return warn(error.publicMessage)
  const detail='\n'+msg.slice(0,160)+(code?' ('+code+')':'')
  if(Number(code)===112||/scope is not declared/i.test(msg)) return warn('请在微信公众平台的隐私指引中核对「选中的照片或视频信息」及「摄像头」声明和用途。'+detail)
  if(/privacy|隐私/i.test(msg)) return warn('请先查看并同意小程序隐私保护指引。'+detail)
  if(stage==='压缩图片'||stage==='读取图片') return warn(stage+'失败，请换一张本机已下载的照片重试。'+detail)
  const camera=source==='camera'
  let settings={}
  try{if(wx.getAppAuthorizeSetting) settings=wx.getAppAuthorizeSetting()}catch(e){}
  const denied=settings[camera?'cameraAuthorized':'albumAuthorized']==='denied'
  if(denied||/permission|auth deny|denied|授权|权限/i.test(msg)){
    const open=denied?wx.openAppAuthorizeSetting:wx.openSetting
    const tip='请检查'+(denied?'手机设置中的微信':'小程序及手机微信的')+(camera?'相机':'照片')+'权限，返回后重试。'
    return wx.showModal({title:stage+'失败',content:tip+detail,showCancel:!!open,confirmText:open?'去设置':'知道了',
      success:r=>{if(r.confirm&&open) open({fail:()=>warn(tip)})}})
  }
  if(!retry) return warn(stage+'失败。请退出真机调试，用开发者工具「预览」扫码再试，或换另一种方式添加。'+detail)
  wx.showModal({title:stage+'失败',content:'微信没有返回图片。可切换为单张模式重试，已添加的图片会保留。'+detail,
    confirmText:'单张重试',success:r=>{if(r.confirm) retry()}})
}
async function compress(src,progress){
  progress('读取图片')
  const info=await wx.getImageInfo({src})
  for(const [side,quality] of [[1600,82],[1280,72],[1024,64],[850,55]]){
    const scale=Math.min(1,side/Math.max(info.width,info.height))
    progress('压缩图片')
    const {tempFilePath}=await wx.compressImage({src,quality,compressedWidth:Math.round(info.width*scale),compressedHeight:Math.round(info.height*scale)})
    progress('读取图片')
    const raw=wx.getFileSystemManager().readFileSync(tempFilePath,'base64')
    if(raw.startsWith('/9j/')&&raw.length<=300000) return {src:prefix+raw}
  }
  throw {publicMessage:'无法生成合适的 JPEG 图片，请裁去单据外的背景后重试。'}
}
const methods={
  async toggleVisitFlag(e){
    const {id,key}=e.currentTarget.dataset
    const {busy,f,mode,k,user}=this.data
    if(busy||mode!=='list'||k!=='visits') return
    const record=f.visits.find(v=>v.id===id)
    if(!record||!f.people.some(p=>p.id===record.member&&p.owner===user.key)) return
    const result=await this.request('write',{payload:{kind:'visits',id,op:'toggleFlag',data:{key},rev:f.rev}})
    if(!result) return
    this.show(result)
    wx.showToast({title:'已更新为「'+result.f.visits.find(v=>v.id===id)[key]+'」',icon:'none',duration:1100})
  },
  chooseSheet(e){
    if(this.data.sheetBusy||this.data.busy) return
    const {i,source}=e.currentTarget.dataset
    if(!source&&wx.showActionSheet){
      return wx.showActionSheet({itemList:['拍照','从相册选择'],success:r=>this.pickSheet(i,r.tapIndex===0?'camera':'album')})
    }
    return this.pickSheet(i,source||'album')
  },
  async pickSheet(index,source,single=false){
    if(this.data.sheetBusy||this.data.busy||this.data.mode!=='form'||this.data.kind!=='visits') return
    const photos=this.data.sheetImages.slice()
    const count=index===undefined?3-photos.length:1
    if(count<1) return warn('每次就诊最多三张药品单')
    if((!wx.chooseMedia&&!wx.chooseImage)||!wx.compressImage) return warn('请使用支持拍照和图片压缩的手机微信')
    let stage=source==='camera'?'拍照':'相册选图'
    this.setData({sheetBusy:true})
    try{
      const paths=await pick(source,source==='camera'?1:count,single)
      if(!paths.length||paths.some(path=>!path)) throw Error('微信未返回图片路径')
      for(const path of paths.slice(0,count)){
        const item=await compress(path,value=>{stage=value})
        if(index===undefined) photos.push(item)
        else photos[index]=item
      }
      this.setData({sheetImages:photos,sheetChanged:true})
    }catch(e){
      const retry=!single&&wx.chooseMedia?()=>this.pickSheet(index,source,true):null
      failed(e,stage,source,retry)
    }finally{this.setData({sheetBusy:false})}
  },
  removeSheet(e){
    if(this.data.sheetBusy||this.data.busy) return
    const photos=this.data.sheetImages.slice()
    photos.splice(+e.currentTarget.dataset.i,1)
    this.setData({sheetImages:photos,sheetChanged:true,sheetZoom:false})
  },
  zoomSheet(e){
    if(this.data.sheetZoom) return this.setData({sheetZoom:false})
    if(!this.data.sheetBusy) this.setData({sheetZoom:true,sheetIndex:+e.currentTarget.dataset.i})
  }
}
function withPhoto(page,draft){
  if(!page.data.sheetChanged) return draft
  const sheetPhotos=page.data.sheetImages.map(item=>item.id?{id:item.id}:{raw:item.src.slice(prefix.length)})
  return {...draft,sheetPhotos}
}
module.exports={load,methods,withPhoto}
