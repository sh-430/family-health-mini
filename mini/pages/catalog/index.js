const db=require('../../service')
const {parse,merge}=require('../../catalog')
const {menu,fromCatalog,ranges,picked,catalogChange}=require('../../usage')
const hints=rows=>rows.map(row=>{const {fields,hint}=fromCatalog(row);return {fields,hint,menu:menu(fields)}})
const warn=content=>wx.showModal({title:'药品库',content,showCancel:false})
function importError(err,source,retry){
  const message=String(err && (err.errMsg||err.message)||'微信未返回详细原因')
  if(/cancel|取消/i.test(message)) return
  const code=err && (err.errno||err.errCode)
  if(Number(code)===112||/scope is not declared/i.test(message)){
    const scope=source==='选择文件'?'选中的文件':'剪切板'
    return warn('微信隐私指引尚未声明「'+scope+'」（112）。请复制 TXT 全文，在页面顶部输入框长按粘贴，再点「预览并核对」。')
  }
  const privacy=/privacy|隐私|scope is not declared/i.test(message)
  const canRetry=retry&&!privacy
  const tip=privacy?'请检查小程序隐私保护指引是否声明了该接口，并确认已同意授权。':
    canRetry?'可以切换到全部类型，重新选择聊天里的 TXT。':'可复制 TXT 全文，在下方输入框长按粘贴。'
  wx.showModal({title:source+'失败',content:tip+'\n'+message.slice(0,240)+(code?' ('+code+')':''),
    showCancel:!!canRetry,confirmText:canRetry?'换方式选':'知道了',
    success:r=>{if(canRetry&&r.confirm) retry()}})
}
Page({
  data:{ranges,rows:[],saved:[],text:'',count:0,skipped:0},
  onLoad(){this.reload()},
  reload(){
    const {f}=db.read()
    const saved=f.catalog||[]
    this.setData({editing:-1,saved,savedUsage:saved.map(x=>fromCatalog(x).hint),rev:f.rev,rows:[],text:'',count:0,skipped:0})
  },
  edit(e){
    const index=e.currentTarget.dataset.i
    const rows=[{...this.data.saved[index],selected:false}]
    this.setData({editing:index,rows,hints:hints(rows),saved:[]})
    wx.pageScrollTo({scrollTop:0,duration:0})
  },
  zoom(e){
    const {list,i}=e.currentTarget.dataset
    this.setData({zoomPhoto:this.data[list][i].photo||''})
  },
  dismiss(){this.setData({zoomPhoto:''})},
  async photo(e){
    const i=e.currentTarget.dataset.i
    if(!wx.chooseMedia||!wx.compressImage) return warn('请升级手机微信后再试')
    try{
      const r=await wx.chooseMedia({count:1,mediaType:['image'],sourceType:['album','camera'],sizeType:['compressed']})
      const src=r.tempFiles[0].tempFilePath
      const info=await wx.getImageInfo({src})
      const scale=Math.min(1,320/Math.max(info.width,info.height))
      const {tempFilePath}=await wx.compressImage({src,quality:68,compressedWidth:Math.max(1,Math.round(info.width*scale)),compressedHeight:Math.max(1,Math.round(info.height*scale))})
      const raw=wx.getFileSystemManager().readFileSync(tempFilePath,'base64')
      if(!raw.startsWith('/9j/')||raw.length>63970) return warn('请改用较小的 JPEG 药盒照片')
      this.revise({currentTarget:{dataset:{i,key:'photo'}},detail:{value:'data:image/jpeg;base64,'+raw}})
    }catch(err){if(!/cancel/.test(err.errMsg||'')) warn('无法处理图片，请检查相机或相册权限')}
  },
  clearPhoto(e){this.revise({currentTarget:{dataset:{i:e.currentTarget.dataset.i,key:'photo'}},detail:{value:''}})},
  input(e){this.setData({text:e.detail.value})},
  preview(){this.review(this.data.text,true)},
  review(text,keepText=false){
    try{
      const rows=parse(text)
      this.setData({text:keepText?text:'',rows,hints:hints(rows),count:0,skipped:0})
      wx.pageScrollTo({scrollTop:0,duration:0})
    }
    catch(e){warn(e.publicMessage||'清单格式有误或内容不完整，请确认已复制整个 TXT 文件的内容')}
  },
  clipboard(){
    if(!wx.getClipboardData) return warn('请在下方输入框长按粘贴清单')
    const fail=e=>importError(e,'读取剪贴板')
    try{
      wx.getClipboardData({success:r=>{
        if(!r.data||!r.data.trim()) return warn('请先复制 TXT 文件的全部内容')
        this.review(r.data)
      },fail})
    }catch(e){fail(e)}
  },
  file(){this.pick('file')},
  pick(type){
    if(!wx.chooseMessageFile) return warn('当前微信不支持选文件，请粘贴清单')
    const fail=e=>importError(e,'选择文件',type==='file'?()=>this.pick('all'):null)
    const success=r=>{
      const file=r.tempFiles&&r.tempFiles[0]
      const path=file&&(file.path||file.tempFilePath)
      if(!path) return fail({errMsg:'微信未返回文件路径'})
      if(!/\.txt$/i.test(file.name||path)||file.size>450000) return warn('请选择不超过 450000 字节的 UTF-8 TXT 文件')
      try{
        this.review(wx.getFileSystemManager().readFileSync(path,'utf8'))
      }catch(e){warn('无法读取文件，请在微信聊天中下载完整的 TXT 后重新选择，或复制全文导入')}
    }
    try{wx.chooseMessageFile({count:1,type,success,fail})}catch(e){fail(e)}
  },
  chooseUsage(e){
    const {i,key,n}=e.currentTarget.dataset
    const value=key==='day'?+n:picked(key,+e.detail.value)
    const plan=catalogChange(this.data.rows[i],key,value)
    this.revise({currentTarget:{dataset:{i,key:'usagePlan'}},detail:{value:plan}})
  },
  revise(e){
    const {i,key}=e.currentTarget.dataset
    const rows=this.data.rows.slice()
    rows[i]={...rows[i],[key]:e.detail.value,selected:false}
    if(key==='unit') rows[i].usagePlan={period:'unset'}
    this.calculate(rows)
  },
  selectAll(){
    const yes=this.data.rows.some(row=>!row.selected)
    this.calculate(this.data.rows.map(row=>({...row,selected:yes})))
  },
  toggle(e){
    const i=e.currentTarget.dataset.i
    const rows=this.data.rows.slice()
    rows[i]={...rows[i],selected:!rows[i].selected}
    this.calculate(rows)
  },
  calculate(rows){
    try{
      const {saved}=this.data
      const count=merge(saved,rows).length-saved.length
      this.setData({rows,hints:hints(rows),count,skipped:rows.filter(x=>x.selected).length-count})
    }catch(e){this.setData({rows,hints:hints(rows),count:0,skipped:0});warn(e.publicMessage||'请检查药名、规格和单位')}
  },
  cancel(){if(this.data.editing>=0)this.reload();else this.setData({rows:[]})},
  confirm(){
    const {rows,count,skipped}=this.data
    if(this.data.editing>=0) return this.commit({index:this.data.editing,edit:rows[0]})
    if(!count) return
    wx.showModal({title:'确认导入 '+count+' 种药品？',content:'仅添加到本机药品库。跳过 '+skipped+' 条重复项，不会覆盖原记录或生成用药提醒。',confirmText:'确认导入',
      success:r=>{if(r.confirm) this.commit({rows})}})
  },
  remove(e){
    const index=e.currentTarget.dataset.i
    wx.showModal({title:'从药品库移除？',content:this.data.saved[index].name+' 的已有用药记录会保留。',success:r=>{if(r.confirm)this.commit({index})}})
  },
  async commit(args){
    try{
      await db.call('catalog',{...args,rev:this.data.rev})
      this.reload()
      wx.pageScrollTo({scrollTop:0,duration:0})
      wx.showToast({title:args.edit?'已保存':args.rows?'已导入药品库':'已移除'})
    }catch(e){warn(e.publicMessage||'保存失败，请重试')}
  }
})
