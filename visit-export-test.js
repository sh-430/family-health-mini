const assert=require('assert')
const {send}=require('./mini/visit-export')
const rows=[
  {date:'2026-03-20',person:'甲',hospital:'医院 & <分院>',result:'测试',tags:['甲','乙'],note:'=1+2',sheetIds:['a','b','c']},
  {date:'2025-02-01',person:'乙',hospital:'医院',result:'复查',tags:[],printStatus:'已打印',reimbursement:'已报销'}
]
let parts=[],out,confirm=true,index=0,shares=0,missing=false,warning=''
const jpeg=Buffer.from(process.env.TEST_JPEG||'/9j/AAAA','base64')
const fs={
  statSync:()=>({size:jpeg.length}),
  readFileSync:()=>jpeg,
  writeFileSync:(p,b)=>{parts=[Buffer.from(b)]},
  appendFileSync:(p,b)=>parts.push(Buffer.from(b)),
  unlinkSync:()=>{parts=[]}
}
global.wx={
  env:{USER_DATA_PATH:'wxfile://usr'},getStorageSync:()=>'',getFileSystemManager:()=>fs,
  showActionSheet:o=>o.success({tapIndex:index}),
  showModal:o=>{if(o.showCancel===false) warning=o.content;else o.success({confirm})},
  getImageInfo:o=>missing?o.fail({}):o.success({width:80,height:120}),
  showLoading(){},hideLoading(){},
  shareFileMessage:o=>{
    shares++
    out=Buffer.concat(parts)
    o.fail({errMsg:'cancel'})
  }
}
async function run(){
  await send([])
  confirm=false
  await send(rows)
  assert.equal(shares,0)
  confirm=true
  await send(rows)
  assert.equal(shares,1)
  assert.equal(parts.length,0)
  assert(!out.includes('xl/media'))
  assert(out.includes('医院 &amp; &lt;分院&gt;'))
  assert(!out.includes('<f>'))
  index=1
  missing=true
  await send(rows)
  assert.equal(parts.length,0)
  assert.equal(shares,1)
  assert(warning.includes('图片读取失败'))
  missing=false
  await send(rows)
  assert.equal(shares,2)
  assert(out.includes('xl/media/image3.jpg'))
  assert.equal(parts.length,0)
  console.log(process.env.TEST_JPEG?out.toString('base64'):'PASS Excel text, images, missing file, confirmation, cancel and cleanup')
}
run().catch(e=>{console.error(e);process.exitCode=1})
