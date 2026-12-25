const archive=require('./xlsx-zip')
const ns='http://schemas.openxmlformats.org/'
const main=ns+'spreadsheetml/2006/main',rel=ns+'officeDocument/2006/relationships'
const drawing=ns+'drawingml/2006/'
const escape=s=>String(s||'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'')
  .replace(/_x[0-9a-f]{4}_/gi,t=>'_x005F_'+t.slice(1))
  .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
const letter=i=>String.fromCharCode(65+i)
const relationships=items=>`<Relationships xmlns="${ns}package/2006/relationships">${
  items.map(([kind,target],i)=>`<Relationship Id="rId${i+1}" Type="${rel}/${kind}" Target="${target}"/>`).join('')
}</Relationships>`
const styles=`<styleSheet xmlns="${main}">
<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts>
<fonts count="2"><font><sz val="10"/><color rgb="FF193935"/><name val="Microsoft YaHei"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${['086556','EDF7F4'].map(c=>`<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`).join('')}</fills>
<borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="6">${[0,2,0,3,0,3].map((fill,i)=>`<xf xfId="0" fontId="${i===1?1:0}" fillId="${fill}" borderId="0" numFmtId="${i>=4?164:0}" applyNumberFormat="1" applyFill="1" applyFont="1" applyAlignment="1"><alignment vertical="center" horizontal="${i===1?'center':'left'}" wrapText="1"/></xf>`).join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

function anchor(row,col,id,w,h){
  const scale=Math.min(128/w,112/h)
  return `<xdr:oneCellAnchor><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>47625</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>47625</xdr:rowOff></xdr:from>
<xdr:ext cx="${Math.round(w*scale*9525)}" cy="${Math.round(h*scale*9525)}"/>
<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${id}" name="药品单 ${id}"/><xdr:cNvPicPr/></xdr:nvPicPr>
<xdr:blipFill><a:blip r:embed="rId${id}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
<xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`
}
module.exports=async function build(rows,photo,write){
  const zip=archive(write)
  const heads=['就诊日期','家庭成员','医院','打印状态','报销状态','检查结果概括','病症关键词','备注','药品单张数']
  const widths=[17,16,30,16,16,40,24,40,17]
  if(photo) for(let i=1;i<=3;i++){heads.push('药品单 '+i);widths.push(22)}
  const types=[['workbook.xml','spreadsheetml.sheet.main'],['styles.xml','spreadsheetml.styles'],['worksheets/sheet1.xml','spreadsheetml.worksheet']]
  if(photo) types.push(['drawings/drawing1.xml','drawing'])
  zip.add('[Content_Types].xml',`<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/>${types.map(([part,type])=>`<Override PartName="/xl/${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join('')}</Types>`)
  zip.add('_rels/.rels',relationships([['officeDocument','xl/workbook.xml']]))
  zip.add('xl/workbook.xml',`<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="就诊记录" sheetId="1" r:id="rId1"/></sheets></workbook>`)
  zip.add('xl/_rels/workbook.xml.rels',relationships([['worksheet','worksheets/sheet1.xml'],['styles','styles.xml']]))
  zip.add('xl/styles.xml',styles)
  const refs=[],pics=[],lines=[]
  function row(n,values,height){
    const cells=values.map((s,i)=>{
      const pos=letter(i)+n,style=n===1?1:2+n%2
      if(typeof s==='number') return `<c r="${pos}" s="${style+(i===0?2:0)}"><v>${s}</v></c>`
      return `<c r="${pos}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escape(s)}</t></is></c>`
    })
    lines.push(`<row r="${n}" ht="${height}" customHeight="1">${cells.join('')}</row>`)
  }
  row(1,heads,30)
  for(let i=0;i<rows.length;i++){
    const v=rows[i],ids=v.sheetIds||[]
    const date=Date.parse(v.date+'T00:00:00Z')/86400000+25569
    const values=[date>=61?date:v.date,v.person,v.hospital,v.printStatus||'未打印',v.reimbursement||'未报销',v.result,v.tags.join('、'),v.note,ids.length]
    const count=values.map((v,j)=>String(v||'').split('\n').reduce((n,t)=>n+Math.max(1,Math.ceil(t.length*2/(widths[j]-2))),0))
    row(i+2,values,Math.min(409,Math.max(32,Math.max(...count)*16+8,photo&&ids.length?96:0)))
    if(photo) for(let j=0;j<ids.length;j++){
      const {data,width,height}=await photo(ids[j])
      const id=refs.length+1,name='media/image'+id+'.jpg'
      zip.add('xl/'+name,data)
      refs.push(['image','../'+name])
      pics.push(anchor(i+1,j+9,id,width,height))
    }
  }
  if(photo){
    zip.add('xl/worksheets/_rels/sheet1.xml.rels',relationships([['drawing','../drawings/drawing1.xml']]))
    zip.add('xl/drawings/_rels/drawing1.xml.rels',relationships(refs))
    zip.add('xl/drawings/drawing1.xml',`<xdr:wsDr xmlns:xdr="${drawing}spreadsheetDrawing" xmlns:a="${drawing}main" xmlns:r="${rel}">${pics.join('')}</xdr:wsDr>`)
  }
  const cols=widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')
  zip.add('xl/worksheets/sheet1.xml',`<worksheet xmlns="${main}" xmlns:r="${rel}"><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${lines.join('')}</sheetData><autoFilter ref="A1:I${rows.length+1}"/>${photo?'<drawing r:id="rId1"/>':''}</worksheet>`)
  zip.finish()
}
