const ExcelJS = require('exceljs');
const crypto = require('crypto');
function workMode(cell,fallback){
 const fill=cell.fill;const color=fill&&fill.fgColor;const rgb=color&&color.argb;
 if(rgb){const h=rgb.slice(-6);const r=parseInt(h.slice(0,2),16),g=parseInt(h.slice(2,4),16),b=parseInt(h.slice(4),16);
 if(r>180&&g>65&&g<225&&b<130&&r>g*1.08)return 'Office';
 if(r>235&&g>235&&b>235)return 'Home';}
 if(fallback&&fallback!=='Auto')return fallback;
 if(!fill||fill.pattern==='none'||!color)return 'Home';
 return 'Unspecified';
}
const OFF = /^(off|leave|annual leave|rest|اجازة|إجازة|راحة|عطلة|-)$/i;
// Public holidays and sick days used to fail as "unknown shift code".
// A holiday cell is a non-working day for that person (no shift row), so the day
// stays free for a swap; a sick cell is recorded as leave, which a swap cannot use.
const PH = /^(ph|p\.?h\.?|public holiday|bank holiday|holiday|عطلة رسمية|عطلة عامة|عيد|اجازة رسمية|إجازة رسمية)$/i;
const SICK = /^(sick|sick leave|sl|إجازة مرضية|اجازة مرضية|مرضية|مرضى|مرضي)$/i;
// EM is casual (emergency) leave in Salah's legend: a leave day with no hours.
const CASUAL = /^(em|casual leave|emergency leave|إجازة عارضة|اجازة عارضة|عارضة|عرضية)$/i;
const DAYNAME = /^(sun(day)?|mon(day)?|tue(s|sday)?|wed(nesday)?|thu(r|rs|rsday)?|fri(day)?|sat(urday)?|الأحد|الاحد|الاثنين|الإثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس|الجمعة|السبت)$/i;
const clean = v => String(v == null ? '' : v).trim();
// Cells that carry a formula used to be rejected outright. Excel saves the last
// calculated value with the formula, so read that instead of failing the import.
function value(cell) {
  const v = cell.value;
  // An empty date-formatted cell can arrive as an invalid Date object.
  if (v instanceof Date) return isNaN(v) ? '' : v;
  if (v && typeof v === 'object') {
    if (v.richText) return v.richText.map(x => x.text).join('');
    if (v.formula || v.sharedFormula || 'result' in v) {
      const r = v.result;
      if (r === undefined || r === null) throw new Error(`${cell.address} has a formula with no saved result. Open the file in Excel, save it, and upload again.`);
      if (typeof r === 'object' && r.error) throw new Error(`${cell.address} shows ${r.error}. Fix that cell in Excel first.`);
      return r;
    }
    if (v.text) return v.text;
  }
  return v;
}
const EXCEL_EPOCH = Date.UTC(1899,11,30);
function serialDate(n) {
  const ms = EXCEL_EPOCH + Math.floor(n) * 86400000;
  return new Date(ms).toISOString().slice(0,10);
}
function date(v) {
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0,10);
  // A date cell that is not formatted as a date arrives as an Excel serial number.
  if (typeof v === 'number' && isFinite(v) && v >= 1 && v < 80000) return serialDate(v);
  let s = clean(v);
  if(/^\d{2}-\d{2}-\d{4}$/.test(s))s=s.slice(6)+'-'+s.slice(3,5)+'-'+s.slice(0,2);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(new Date(s)) || new Date(s).toISOString().slice(0,10)!==s) throw new Error('Use a real Excel date or YYYY-MM-DD, not an ambiguous date.');
  return s;
}
function time(v) {
  if (v instanceof Date) return v.toISOString().slice(11,16);
  if (typeof v === 'number' && v>=0 && v<1) {const m=Math.round(v*1440)%1440;return `${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;}
  const m = clean(v).match(/^(\d{1,2}):(\d{2})$/);
  if (!m || +m[1]>23 || +m[2]>59) throw new Error('Time must use 24-hour HH:mm, for example 08:00.');
  return m[1].padStart(2,'0')+':'+m[2];
}
function typeFor(start,end) {const h=+start.slice(0,2);return h>=20||h<6?'Night':h>=12?'Afternoon':'Morning';}
const aliases = {email:['email','e-mail','الايميل','الإيميل','البريد الإلكتروني','البريد الالكتروني'],date:['date','التاريخ'],start:['start','starttime','start time','بداية','من'],end:['end','endtime','end time','نهاية','الى','إلى'],type:['type','النوع'],department:['department','القسم'],name:['name','officer','الاسم']};
function header(v) {const s=clean(v).toLowerCase();return Object.keys(aliases).find(k=>aliases[k].includes(s))||s;}
const STRUCT = ['name','email','department','date','start','end','type'];
// Read one row as a possible header: which columns hold the known fields, and which
// hold real dates. A roster header is not always row 1 - Salah's file has a title row,
// a day-name row and extra totals columns at the end.
function inspectRow(ws,r){
 const row=ws.getRow(r);const cols={},dateCols=[];const last=Math.min(ws.columnCount||0,100);
 for(let c=1;c<=Math.max(last,row.cellCount);c++){
  const cell=row.getCell(c);let v='';
  try{v=value(cell);}catch(e){v='';}
  const h=header(v);
  if(h&&!cols[h])cols[h]=c;
  if(STRUCT.includes(h))continue;
  if(!clean(v))continue;
  try{const d=date(v);dateCols.push({col:c,date:d});}catch(e){}
 }
 return {rowIndex:r,cols,dateCols};
}
function bestHeader(ws){
 let best=null;const limit=Math.min(ws.rowCount||0,15);
 for(let r=1;r<=limit;r++){
  if(!ws.getRow(r).hasValues)continue;
  const info=inspectRow(ws,r);
  if(!info.cols.name&&!info.cols.email)continue;
  const long=!!(info.cols.date&&info.cols.start&&info.cols.end);
  const score=info.dateCols.length||(long?1:0);
  if(score>0&&(!best||score>best.score))best={...info,score,long};
 }
 return best;
}
// The first worksheet is often a legend or a cover page. Pick the sheet that
// actually carries a name column and dated columns, scoring by how many data rows
// really look like people with shifts (a summary sheet can have many date columns).
function sheetScore(ws,head){
 let score=0;const limit=Math.min(ws.rowCount||0,head.rowIndex+400);
 const dates=head.dateCols;
 for(let r=head.rowIndex+1;r<=limit;r++){
  const row=ws.getRow(r);if(!row.hasValues)continue;
  let name='';
  try{name=head.cols.name?clean(value(row.getCell(head.cols.name))):'';}catch(e){name='';}
  if(!name)continue;
  let shifts=0;
  for(const d of dates){let v='';try{v=clean(value(row.getCell(d.col)));}catch(e){continue;}if(/^\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}/.test(v))shifts++;}
  if(shifts)score++;
 }
 return score;
}
function pickSheet(wb){
 let best=null;
 for(const ws of wb.worksheets){
  const h=bestHeader(ws);
  if(!h)continue;
  const score=sheetScore(ws,h)*1000+h.dateCols.length;
  if(!best||score>best.score)best={ws,score,header:h};
 }
 return best;
}
async function parse(buffer, sheetName, mappings={}, people={}, fallback='Auto', options={}) {
  const skipUnknown=!!options.skipUnknown;
  // His legend: ON (written "Night" in the cells) is the 00:00-08:00 night shift.
  const codeMap={ON:{start:'00:00',end:'08:00'},Night:{start:'00:00',end:'08:00'},...mappings};
  const wb=new ExcelJS.Workbook();await wb.xlsx.load(buffer);
  const sheetNames=wb.worksheets.map(s=>s.name);
  let ws,head;
  if(sheetName){
    ws=wb.getWorksheet(sheetName);
    if(!ws)throw new Error('Choose a worksheet.');
    head=bestHeader(ws)||{rowIndex:1,cols:{},dateCols:[],long:false};
  }else{
    const picked=pickSheet(wb);
    if(!picked)throw new Error('No worksheet has a name column with dated columns. Upload a roster sheet or one row per shift.');
    ws=picked.ws;head=picked.header;
  }
  if(ws.rowCount>1000||ws.columnCount>100)throw new Error('Maximum 1,000 rows and 100 columns per sheet. Split this file.');
  const cols=head.cols;
  if(!cols.email&&!cols.name)throw new Error('First row must contain Email or Officer. Staff must have registered accounts.');
  const rows=[],errors=[],unmatched=new Set(),names=new Set(),warnings=[];let off=0;
  const codeCount=new Map();let skipped=0;
  const roster=new Map();const hrCol=cols['hr code']||cols['hrcode']||cols['hr code '];
  const add=(r,d,s,e,t,dep,n,mode,person,hrCode,lk)=>{try{const startTime=time(s),endTime=time(e);if(startTime===endTime&&!['AnnualLeave','SickLeave'].includes(t)&&!(options.explicitOff&&t==='Off'))throw new Error('Start and end cannot be identical.'); const type=clean(t)||typeFor(startTime,endTime);if(!['Morning','Afternoon','Night','Half','AnnualLeave','SickLeave'].includes(type)&&!(options.explicitOff&&type==='Off'))throw new Error('Type must be Morning, Afternoon, Night, Half, AnnualLeave or SickLeave.');const rec={date:date(d),startTime,endTime,type,workMode:mode||'Unspecified',...(lk?{leaveKind:lk}:{})};if(person){const cur=roster.get(person)||{name:person,hrCode:hrCode||'',entries:[]};if(!cur.hrCode&&hrCode)cur.hrCode=hrCode;cur.entries.push(rec);roster.set(person,cur);}if(clean(n))rows.push({row:r,email:clean(n).toLowerCase(),...rec,department:clean(dep)});}catch(err){errors.push({row:r,message:err.message});}};
  const long=!!(cols.date&&cols.start&&cols.end);
  if(cols.date&&(!cols.start||!cols.end))throw new Error('Row format needs Email, Date, Start and End columns.');
  const dates=long?[]:head.dateCols.slice();
  if(!long&&!dates.length)throw new Error('Roster format needs full dates in the header row.');
  for(let r=head.rowIndex+1;r<=ws.rowCount;r++){
    const row=ws.getRow(r);if(!row.hasValues)continue;
    try{
      const get=c=>c?value(row.getCell(c)):'';
      const rawDates=dates.map(d=>clean(get(d.col)));
      // The day-name row under the header (Sunday, Monday, ...) is not a person.
      if(!long&&rawDates.length&&rawDates.every(v=>!v||DAYNAME.test(v)))continue;
      const person=clean(get(cols.name)), email=cols.email?get(cols.email):people[person],dep=get(cols.department),hrCode=hrCol?clean(get(hrCol)):'';
      if(!person&&!clean(email))continue;
      if(/^(no\.?|hr ?code|officer|name|total|totals|grand total|total working hours)$/i.test(person))continue;
      if(person){names.add(person);if(!roster.has(person))roster.set(person,{name:person,hrCode:hrCode||'',entries:[]});}
      const noAccount=!cols.email&&!clean(email);
      if(noAccount)unmatched.add(person);
      else if(!clean(email)){errors.push({row:r,message:'Missing email.'});continue;}
      else if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(email))){errors.push({row:r,message:'Invalid email.'});continue;}
      if(long)add(r,get(cols.date),get(cols.start),get(cols.end),get(cols.type),dep,email,'Unspecified',person,hrCode);
      else for(const d of dates){const v=clean(get(d.col));if(!v||OFF.test(v)){off++;if(options.explicitOff&&/^OFF$/i.test(v))add(r,d.date,'00:00','00:00','Off',dep,email,'Unspecified',person,hrCode);continue;}const mode=workMode(row.getCell(d.col),fallback);if(PH.test(v)){off++;continue;}if(SICK.test(v)){add(r,d.date,'00:00','00:00','SickLeave',dep,email,'Unspecified',person,hrCode,'Sick');continue;}if(CASUAL.test(v)){add(r,d.date,'00:00','00:00','AnnualLeave',dep,email,'Unspecified',person,hrCode,'Casual');continue;}if(/^AN$/i.test(v)){add(r,d.date,'00:00','00:00','AnnualLeave',dep,email,'Unspecified',person,hrCode,'Annual');continue;}const mapped=codeMap[v];if(mapped&&mapped.skip===true){off++;continue;}if(mapped)add(r,d.date,mapped.start,mapped.end,mapped.type,dep,email,mode,person,hrCode);else{
        for(const rawSeg of v.split('/')){const segment=rawSeg.trim().replace(/^(\d{1,2}:\d{2}\s*[-–]\s*\d{1,2});(\d{2})$/, '$1:$2');const m=segment.match(/^(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})$/);if(m)add(r,d.date,m[1],m[2],'',dep,email,mode,person,hrCode);else{const key=segment.trim();codeCount.set(key,(codeCount.get(key)||0)+1);if(skipUnknown)skipped++;else errors.push({row:r,message:`${d.date}: unknown shift code "${key.slice(0,25)}". Define its hours or explicitly skip it.`});}}
      }}

    }catch(e){errors.push({row:r,message:e.message});}
    if(rows.length>3000)throw new Error('Maximum 3,000 shifts per import.');
  }
  const codes=[...codeCount.entries()].sort((a,b)=>b[1]-a[1]).map(([code,count])=>({code,count}));
  if(skipped)warnings.push(`${skipped} cell(s) were skipped because their code is not defined: ${codes.slice(0,10).map(c=>`${c.code} (${c.count})`).join(', ')}${codes.length>10?'…':''}. Those days stay empty for those people.`);
  if(codes.length&&!skipped)warnings.push(`${codes.length} code(s) in the file are not times and are not defined yet: ${codes.slice(0,10).map(c=>`${c.code} (${c.count})`).join(', ')}${codes.length>10?'…':''}. Define them under Codes, or fix those cells.`);
  return {rows,rosterPeople:[...roster.values()].filter(p=>p.name),errors,off,skipped,unmatched:[...unmatched],people:[...names],warnings,codes,sheets:sheetNames,sheet:ws.name,headerRow:head.rowIndex,format:long?'rows':'roster'};
}
function importKey(r) {return crypto.createHash('sha256').update([r.email,r.date,r.startTime,r.endTime].join('|')).digest('hex');}
module.exports={parse,date,time,importKey,workMode};
