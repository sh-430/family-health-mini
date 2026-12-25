App({
  onLaunch(){
    require('./visit-export').clean()
    // Retire only the old demo. Never touch the personal journal on launch.
    wx.removeStorageSync('health-demo-v1')
    wx.removeStorageSync('agreed-true')
  }
})
