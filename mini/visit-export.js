const build=require('./visit-xlsx')
const sheets=require('./sheets')
const {today,check}=require('./core')
const invoke=(name,args)=>new Promise((resolve,reject)=>wx[name]({...args,success:resolve,fail:reject}))
const temp=()=>wx.env.USER_DATA_PATH+'/journal-visits-export.xlsx'
let busy=false
function clean(){
  try{wx.getFileSystemManager().unlinkSync(temp())}catch(e){}
}
async function photo(id){
  try{
    const src=sheets.src(id)
    const {width,height}=await invoke('getImageInfo',{src})
    const data=src.startsWith('data:')?wx.base64ToArrayBuffer(sheets.read(id)):wx.getFileSystemManager().readFileSync(src)
    check(data.byteLength&&width&&height)
    return {width,height,data}
  }catch(e){check(false,'药品单图片读取失败，请检查图片或选择仅导出文字。')}
}
async function send(rows){
  if(busy||!rows.length) return
  busy=true
  let loading=false
  try{
    check(wx.shareFileMessage,'请使用支持文件转发的手机微信导出')
    const count=rows.reduce((n,v)=>n+(v.sheetIds||[]).length,0)
    const include=count&&(await invoke('showActionSheet',{itemList:['仅导出文字','包含药品单图片（'+count+' 张）']})).tapIndex===1
    const choice=await invoke('showModal',{title:'导出未加密的 Excel',content:'将导出当前列表的 '+rows.length+' 条就诊记录'+(include?'及 '+count+' 张药品单图片':'（不含图片）')+'。文件含个人健康信息，请核对接收人并妥善保管。',confirmText:'继续导出'})
    if(!choice.confirm) return
    wx.showLoading({title:'正在生成表格',mask:true})
    loading=true
    const fs=wx.getFileSystemManager(),filePath=temp()
    let first=true
    await build(rows,include?photo:null,buf=>{
      if(first) fs.writeFileSync(filePath,buf)
      else fs.appendFileSync(filePath,buf)
      first=false
    })
    wx.hideLoading()
    loading=false
    await invoke('shareFileMessage',{filePath,fileName:'就诊记录-'+today()+'.xlsx'})
  }catch(e){
    if(loading) wx.hideLoading()
    if(!/cancel|取消/i.test(e.errMsg||'')) wx.showModal({title:'导出未完成',content:e.publicMessage||'请检查本机剩余空间，或减少筛选范围后重试。',showCancel:false})
  }finally{
    clean()
    busy=false
  }
}
module.exports={send,clean}
