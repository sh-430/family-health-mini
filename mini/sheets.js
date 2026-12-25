const {check}=require('./core')
const prefix='journal-sheet-'
const maxTotal=40000000
const fs=()=>wx.getFileSystemManager()
function path(id){
  check(validId(id),'药品单标识无效')
  return wx.env.USER_DATA_PATH+'/'+prefix+id+'.jpg'
}
const bytes=raw=>Math.floor(validPhoto(raw).replace(/=+$/,'').length*3/4)
function size(id){
  try{return fs().statSync(path(id)).size}
  catch(e){return bytes(wx.getStorageSync(prefix+id))}
}
function src(id){
  const file=path(id)
  if(!wx.getStorageSync(prefix+id)){
    try{if(fs().statSync(file).size>0) return file}catch(e){}
  }
  return 'data:image/jpeg;base64,'+read(id)
}
function usage(state){
  const keys=ids(state)
  try{
    const n=keys.reduce((sum,id)=>sum+size(id),0)
    return '药品单 '+keys.length+' 张 · '+(n/1000000).toFixed(2)+' / 40 MB'
  }catch(e){return '部分药品单无法读取，请检查原件'}
}
function save(id,raw){
  const file=path(id)
  fs().writeFileSync(file,validPhoto(raw),'base64')
  check(fs().readFileSync(file,'base64')===raw,'药品单写入校验失败，请检查手机空间')
}
// A legacy key remains authoritative until its JPEG has been verified.
function migrate(current,previous){
  for(const id of new Set([...ids(current),...ids(previous)])){
    if(!validId(id)) continue
    try{
      const raw=wx.getStorageSync(prefix+id)
      if(!raw) continue
      save(id,raw)
      wx.removeStorageSync(prefix+id)
    }catch(e){/* Retry on the next launch. */}
  }
}
const validId=id=>typeof id==='string'&&/^[a-z0-9]{1,64}$/.test(id)
function validPhoto(raw){
  check(typeof raw==='string'&&raw.length<=320000&&/^\/9j\/[a-zA-Z0-9+/]+=*$/.test(raw),'药品单图片无效或过大，请重新选择')
  return raw
}
function ids(state){
  const keys=[]
  if(state) for(const v of state.f.visits) if(v.sheetIds) keys.push(...v.sheetIds)
  return keys
}
function read(id){
  check(validId(id),'药品单标识无效')
  const old=wx.getStorageSync(prefix+id)
  if(old) return validPhoto(old)
  try{return validPhoto(fs().readFileSync(path(id),'base64'))}
  catch(e){check(false,'药品单图片无法读取，请检查原件或从备份恢复')}
}
function snapshot(state){
  const keys=ids(state)
  if(!keys.length) return state
  const sheets={}
  for(const id of keys) sheets[id]=read(id)
  return {...state,sheets}
}
function verify(state){
  let total=0
  const keys=ids(state)
  check(new Set(keys).size===keys.length,'药品单记录重复')
  for(const id of keys){
    check(validId(id)&&state.sheets,'备份缺少药品单')
    total+=bytes(state.sheets[id])
  }
  check(total<=maxTotal,'药品单图片超出本机容量')
}
function remove(keys){
  for(const id of keys) if(validId(id)){
    try{fs().unlinkSync(path(id))}catch(e){}
    try{wx.removeStorageSync(prefix+id)}catch(e){}
  }
}
function cleanup(obsolete,current,previous){
  const keep=new Set([...ids(current),...ids(previous)])
  remove(obsolete.filter(id=>!keep.has(id)))
}
// Write new images before committing the journal. The previous photos remain valid on failure.
function stage(state,images,commit){
  const added=[]
  try{
    let total=0
    const keys=ids(state)
    const occupied=keys.length?new Set(fs().readdirSync(wx.env.USER_DATA_PATH)):new Set()
    for(const id of keys){
      if(Object.prototype.hasOwnProperty.call(images,id)){
        const name=prefix+id+'.jpg'
        check(validId(id)&&!occupied.has(name)&&!wx.getStorageSync(prefix+id),'药品单标识冲突，请重试')
        occupied.add(name)
        const raw=validPhoto(images[id])
        added.push(id)
        total+=bytes(raw)
        check(total<=maxTotal,'药品单容量已满，请先备份并整理旧图片')
        save(id,raw)
      }else total+=size(id)
    }
    check(total<=maxTotal,'药品单容量已满，请先备份并整理旧图片')
    return commit()
  }catch(e){
    remove(added)
    if(e.publicMessage) throw e
    check(false,'药品单未保存，请检查手机存储空间')
  }
}
module.exports={ids,read,src,usage,migrate,snapshot,verify,stage,cleanup,validId}
