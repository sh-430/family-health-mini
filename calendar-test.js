const assert=require('assert')
const {addEvent,timestamp}=require('./mini/calendar')
let modal,event,opened,success=false
global.wx={
  showModal:o=>{modal=o},
  addPhoneCalendar:o=>{event=o},
  showToast:()=>{success=true},
  openSetting:()=>{opened='mini'},
  openAppAuthorizeSetting:()=>{opened='system'}
}
const item={kind:'alerts',title:'测试'}
assert.equal(timestamp('2026-01-01','09:00'),Date.UTC(2026,0,1,1)/1000)
assert(Number.isNaN(timestamp('2026-02-29','09:00')))
addEvent(item,'2020-01-01','09:00')
assert(!event&&modal.title.includes('未来'))
addEvent(item,'2099-01-01','16:45')
assert.equal(event.startTime,Date.UTC(2099,0,1,8,45)/1000)
assert.equal(event.endTime-event.startTime,1800)
assert(event.alarm&&event.title.includes('开药'))
event.success()
assert(success)
modal=null
event.fail({errMsg:'addPhoneCalendar:fail cancel'})
assert(!modal)
event.fail({errno:112,errMsg:'api scope is not declared in the privacy agreement'})
assert(modal.content.includes('112')&&!modal.showCancel)
wx.getSetting=o=>o.success({authSetting:{'scope.addPhoneCalendar':false}})
event.fail({errMsg:'auth deny'})
assert(!opened)
modal.success({confirm:true})
assert.equal(opened,'mini')
wx.getSetting=o=>o.success({authSetting:{'scope.addPhoneCalendar':true}})
event.fail({errMsg:'system permission denied'})
modal.success({confirm:true})
assert.equal(opened,'system')
event.fail({errMsg:'other error',errCode:99})
assert(modal.content.includes('99')&&modal.content.includes('other error'))
console.log('PASS calendar time, success, cancellation, privacy 112, mini and system permission, unknown failure')
