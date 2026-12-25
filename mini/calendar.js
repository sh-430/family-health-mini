const scope='scope.addPhoneCalendar'
function timestamp(date,time){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN
  const [y,m,d]=date.split('-').map(Number)
  const [h,min]=time.split(':').map(Number)
  const day=Date.UTC(y,m-1,d)
  if(new Date(day).toISOString().slice(0,10)!==date) return NaN
  return day/1000+(h-8)*3600+min*60
}
function notice(title,content,action){
  wx.showModal({title,content,showCancel:!!action,confirmText:action?'去设置':'知道了',
    success:r=>{if(r.confirm&&action) action()}})
}
function failure(e){
  const msg=String(e&&(e.errMsg||e.message)||'微信未返回详细原因').slice(0,220)
  const code=e&&(e.errno||e.errCode)
  const info='\n'+msg+(code?' ('+code+')':'')
  if(Number(code)===112||/scope is not declared/i.test(msg))
    return notice('日历权限未声明','请在微信公众平台的用户隐私保护指引中声明「日历（仅写入）权限」，生效后重试。'+info)
  if(/privacy|隐私/i.test(msg))
    return notice('请核对隐私授权','请阅读小程序隐私保护指引，同意后再添加日历。'+info)
  if(/cancel|取消/i.test(msg)) return
  const system=()=>notice('检查手机日历权限','请在手机系统设置中允许微信添加日历事件，再返回重试。'+info,
    wx.openAppAuthorizeSetting?()=>wx.openAppAuthorizeSetting({fail:()=>notice('请打开手机设置','请在手机设置中找到微信，检查日历权限。')}):null)
  const mini=()=>notice('小程序日历未授权','请在小程序设置中允许添加日历事件，返回后再点一次添加。'+info,
    wx.openSetting?()=>wx.openSetting({fail:()=>notice('请打开小程序设置','点右上角「…」进入设置，检查日历权限。')}):null)
  function diagnose(result){
    const allowed=(result&&result.authSetting||{})[scope]
    if(allowed===false) return mini()
    if(/system permission|system auth|系统权限/i.test(msg)) return system()
    if(/auth deny|auth denied|authorize:fail|用户拒绝/i.test(msg)&&allowed!==true) return mini()
    if(/permission|denied|权限/i.test(msg)) return system()
    notice('日历添加失败','请确认手机有可写入的日历，并在手机微信中重试。'+info)
  }
  if(wx.getSetting) wx.getSetting({success:diagnose,fail:()=>diagnose()})
  else diagnose()
}
function addEvent(detail,date,time){
  if(!wx.addPhoneCalendar) return notice('当前环境不支持日历','请在手机微信中打开小程序后重试。')
  const startTime=timestamp(date,time)
  if(!Number.isFinite(startTime)||startTime*1000<=Date.now())
    return notice('请选择未来时间','请调整下方日历日期和时间（北京时间）。只影响日历事件，不会修改原记录。')
  const title=(detail.kind==='alerts'?'开药 · ':'检查 · ')+detail.title
  try{
    wx.addPhoneCalendar({title,startTime,endTime:startTime+1800,alarm:true,alarmOffset:0,
      success:()=>wx.showToast({title:'已添加到日历'}),fail:failure})
  }catch(e){failure(e)}
}
module.exports={timestamp,addEvent}
