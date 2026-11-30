const tables = ['life_categories','life_goals','life_daily','life_daily_folders','life_links','life_leitner_cards','life_garmin_workouts'];
const dayNames = ['یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه','شنبه'];
const dayOrder = [6,0,1,2,3,4,5];
const calendar = new Intl.DateTimeFormat('fa-IR', {weekday:'long',month:'long',day:'numeric'});

export const persianMonths=['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
const fmt=new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn',{year:'numeric',month:'numeric',day:'numeric'});
export function parts(x){let p=Object.fromEntries(fmt.formatToParts(x).map(a=>[a.type,a.value]));return [+p.year,+p.month,+p.day]}
function iso(x){return [x.getFullYear(),String(x.getMonth()+1).padStart(2,'0'),String(x.getDate()).padStart(2,'0')].join('-')}
export function convert(y,m,k){if(!Number.isInteger(y)||y<1||y>3000)return null;let x=new Date(y+621,2,18,12);for(let i=0;i<380;i++,x.setDate(x.getDate()+1)){let p=parts(x);if(p[0]===y&&p[1]===m&&p[2]===k)return iso(x)}return null}

const dateLabel=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{year:'numeric',month:'long',day:'numeric'});
export function noteTitle(title,date){
  return (title||'بدون عنوان')+(date?' · '+dateLabel.format(new Date(date+'T12:00:00')):'');
}

export function noteDateControl(parent,date,changed,el,btn){
  const group=el('details','',parent), summary=el('summary','',group);
  const year=el('input','',group),month=el('select','',group),day=el('select','',group);
  year.type='number';year.min=1;year.max=3000;
  year.setAttribute('aria-label','سال شمسی');month.setAttribute('aria-label','ماه');day.setAttribute('aria-label','روز');
  persianMonths.forEach((name,i)=>el('option',name,month).value=i+1);
  function fillDays(selected){
    const count=+month.value<=6?31:+month.value<=11?30:convert(+year.value,12,30)?30:29;
    day.replaceChildren();
    for(let i=1;i<=count;i++)el('option',String(i),day).value=i;
    day.value=Math.min(selected||1,count);
  }
  function reset(){
    const [y,m,d]=parts(date?new Date(date+'T12:00:00'):new Date());
    year.value=y;month.value=m;fillDays(d);
  }
  function commit(value){
    date=value;summary.textContent=date?dateLabel.format(new Date(date+'T12:00:00')):'افزودن تاریخ (اختیاری)';
    clear.hidden=!date;group.open=false;
  }
  year.onchange=month.onchange=()=>fillDays(+day.value);
  group.ontoggle=()=>{if(group.open)reset()};
  btn('ثبت تاریخ',group,()=>{
    const value=convert(+year.value,+month.value,+day.value);
    if(!value)throw Error('تاریخ شمسی معتبر وارد کنید');
    commit(value);changed(value);
  });
  const clear=btn('حذف تاریخ',group,()=>{commit(null);changed(null)});
  commit(date);
}
export function normalize(text) {
  return String(text ?? '').normalize('NFKC').replace(/ي|ى/g,'ی').replace(/ك/g,'ک')
    .replace(/[\u064b-\u065f\u0670\u0640]/g,'').replace(/[\s\u200c]+/g,' ').trim().toLowerCase();
}
function offset(day, count) {
  const date = new Date(day+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()+count);
  return date.toISOString().slice(0,10);
}
export function weekStart(day) {
  return offset(day,-((new Date(day+'T12:00:00Z').getUTCDay()+1)%7));
}
function download(blob,name) {
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob); a.download=name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
export function noteExports(parent,title,body,canvas,ready,lined,btn) {
  btn('خروجی متن',parent,()=>download(new Blob(['\uFEFF',title.value,'\n\n',body.value],{type:'text/plain;charset=utf-8'}),(title.value||'یادداشت')+'.txt'));
  const print=document.createElement('button');
  print.textContent='ذخیره PDF / چاپ'; parent.append(print);
  print.onclick=()=>{
    if(!ready()){alert('منتظر بارگذاری دست‌نویس بمانید');return}
    const tab=window.open('','_blank');
    if(!tab){alert('برای نمایش نسخه چاپی اجازه باز شدن پنجره را بدهید');return}
    tab.opener=null;
    const doc=tab.document;
    doc.documentElement.lang='fa'; doc.documentElement.dir='rtl'; doc.title=title.value||'یادداشت';
    const style=doc.createElement('style');
    style.textContent='@page{size:A4;margin:16mm}body{font:14pt system-ui;color:#111}p{white-space:pre-wrap;overflow-wrap:anywhere}canvas{display:block;width:100%;break-inside:avoid}@media print{button{display:none}}';
    doc.head.append(style);
    const action=doc.createElement('button'); action.textContent='چاپ / ذخیره به‌صورت PDF'; action.onclick=()=>tab.print(); doc.body.append(action);
    for(const [tag,value] of [['h1',title.value],['p',body.value]]){
      const item=doc.createElement(tag); item.textContent=value; doc.body.append(item);
    }
    for(let y=0;y<canvas.height;y+=1200){
      const h=Math.min(1200,canvas.height-y);
      const part=doc.createElement('canvas'); part.width=canvas.width; part.height=h;
      const context=part.getContext('2d'); context.drawImage(canvas,0,y,canvas.width,h,0,0,canvas.width,h);
      const pixels=context.getImageData(0,0,part.width,h).data;
      if(!pixels.some((value,index)=>index%4===3 && value)) continue;
      if(lined()){context.globalCompositeOperation='destination-over';context.fillStyle='#afbfd3';for(let line=(64-y%64)%64;line<h;line+=64)context.fillRect(0,line,part.width,2)}
      doc.body.append(part);
    }
    tab.focus(); tab.print();
  };
}
export function repeats(parent,row,onChange,el) {
  const panel=el('details','',parent); el('summary','تکرار در روزهای هفته',panel);
  const days=new Set(row.repeat_days||[]);
  for(const day of dayOrder){
    const label=el('label','',panel), input=el('input','',label);
    input.type='checkbox'; input.checked=days.has(day); label.append(dayNames[day]);
    input.onchange=()=>{
      if(input.checked)days.add(day);else days.delete(day);
      row.repeat_days=[...days];row.repeat_zone=Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Tehran';
      onChange();
    };
  }
}
const encoder=new TextEncoder();
async function digest(bytes){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
}
function ownPath(owner,path){
  if(typeof path!=='string'||!path.startsWith(owner+'/')||path.split('/').some(x=>!x||x==='.'||x==='..')||/[\\?#%]/.test(path))throw Error('مسیر پیوست نامعتبر است');
}
export async function pack(owner,rows,read){
  const assets=[], pieces=[], seen=new Set();
  for(const note of rows.life_goals)for(const file of note.attachments||[]){
    ownPath(owner,file.path);
    if(seen.has(file.path))continue;
    seen.add(file.path);
    const blob=await read(file.path);
    assets.push({path:file.path,size:blob.size,hash:await digest(await blob.arrayBuffer()),type:blob.type});
    pieces.push(blob);
  }
  const metadata=encoder.encode(JSON.stringify({format:'MY-LIFE/1',id:crypto.randomUUID(),owner,rows,assets}));
  const prefix=new DataView(new ArrayBuffer(4));prefix.setUint32(0,metadata.length);
  return new Blob([prefix,metadata,...pieces],{type:'application/octet-stream'});
}
export async function unpack(file,owner){
  const length=new DataView(await file.slice(0,4).arrayBuffer()).getUint32(0);
  if(length>file.size-4)throw Error('نسخه پشتیبان ناقص است');
  const archive=JSON.parse(await file.slice(4,4+length).text());
  if(archive.format!=='MY-LIFE/1'||archive.owner!==owner||!archive.id||!Array.isArray(archive.assets))throw Error('فایل پشتیبان متعلق به این حساب نیست یا قالب آن معتبر نیست');
  const ids=new Map();
  async function mapped(id){
    if(id==null)return null;
    if(!ids.has(id)){
      const h=await digest(encoder.encode(owner+'/'+archive.id+'/'+id));
      ids.set(id,[h.slice(0,8),h.slice(8,12),'5'+h.slice(13,16),'a'+h.slice(17,20),h.slice(20,32)].join('-'));
    }
    return ids.get(id);
  }
  let position=4+length;
  const files=new Map();
  for(const asset of archive.assets){
    ownPath(owner,asset.path);
    if(!Number.isSafeInteger(asset.size)||asset.size<0||position+asset.size>file.size||files.has(asset.path))throw Error('اندازه پیوست نامعتبر است');
    const blob=file.slice(position,position+asset.size,asset.type);position+=asset.size;
    if(await digest(await blob.arrayBuffer())!==asset.hash)throw Error('پیوست ناقص است');
    files.set(asset.path,{blob,hash:asset.hash,path:owner+'/restored/'+await mapped('media/'+asset.path)});
  }
  if(position!==file.size)throw Error('اندازه پشتیبان نامعتبر است');
  if(!Object.hasOwn(archive.rows,'life_leitner_cards'))archive.rows.life_leitner_cards=[];
  if(!Object.hasOwn(archive.rows,'life_garmin_workouts'))archive.rows.life_garmin_workouts=[];
  for(const table of tables){
    if(!Array.isArray(archive.rows[table]))throw Error('جدول پشتیبان ناقص است');
    for(const row of archive.rows[table]){
      if(row.user_id!==owner)throw Error('مالک داده نامعتبر است');
      for(const key of ['id','parent_id','category_id','note_id','daily_id','previous_id'])if(row[key])row[key]=await mapped(row[key]);
      if(table==='life_categories'&&!row.parent_id)row.name+=' (بازیابی)';
      if(table==='life_goals')for(const attachment of row.attachments||[]){
        const asset=files.get(attachment.path);if(!asset)throw Error('پیوست در فایل پیدا نشد');
        attachment.path=asset.path;delete attachment.localPreview;
      }
    }
  }
  return {rows:archive.rows,files:[...files.values()]};
}
export function plannerTools({db,q,el,btn,user,cats,pathName,openDay,show,screen,today,settle,reload,schedule}){
  async function list(table,fields,filter=query=>query,order='id'){
    const items=[];
    for(let offset=0;;){
      const page=await q(filter(db.from(table).select(fields).eq('user_id',user().id)).order(order).range(offset,offset+199));
      items.push(...page);if(page.length<200)return items;offset+=page.length;
    }
  }
  async function search(){
    const view=screen('جست‌وجو');const input=el('input','',view);input.type='search';input.placeholder='عنوان، متن، پوشه یا فعالیت';input.focus();
    const results=el('div','در حال دریافت…',view);
    const [notes,daily]=await Promise.all([
      list('life_goals','id,category_id,title,description,recognized_text,note_date',q=>q.is('deleted_at',null)),
      list('life_daily','id,plan_date,content,section,recognized_text',q=>q.is('deleted_at',null))
    ]);
    const categories=cats();
    const entries=[
      ...categories.map(c=>[pathName(c),'',()=>show(c)]),
      ...notes.filter(n=>categories.some(c=>c.id===n.category_id)).map(n=>[noteTitle(n.title,n.note_date), [n.description,n.recognized_text].join(' '),()=>show(categories.find(c=>c.id===n.category_id),n.id)]),
      ...daily.map(r=>[(r.content||r.section)+' · '+calendar.format(new Date(r.plan_date+'T12:00')),r.recognized_text,()=>openDay(r.plan_date,r.id)])
    ];
    function draw(){
      results.replaceChildren();const term=normalize(input.value);if(!term)return;
      let count=0;for(const [label,body,open] of entries)if(normalize(label+' '+(body||'')).includes(term)){btn(label,results,open);count++}
      if(!count)el('p','نتیجه‌ای پیدا نشد',results);
    }
    input.oninput=draw;draw();
  }
  async function week(day=today()){
    await settle();
    const first=weekStart(day),view=screen('برنامه هفتگی');
    const bar=el('div','',view);
    btn('هفته قبل',bar,()=>week(offset(first,-7)));btn('این هفته',bar,()=>week());btn('هفته بعد',bar,()=>week(offset(first,7)));
    const rows=await list('life_daily','id,plan_date,content,section,completed,reminder_time,updated_at',q=>q.is('deleted_at',null).gte('plan_date',first).lte('plan_date',offset(first,6)));
    for(let i=0;i<7;i++){
      const date=offset(first,i),section=el('section','',view);
      btn(calendar.format(new Date(date+'T12:00')),section,()=>openDay(date));
      const items=rows.filter(r=>r.plan_date===date);
      if(!items.length)el('small','فعالیتی ثبت نشده',section);
      for(const row of items){
        const line=el('div','',section);btn((row.completed?'✓ ':'')+(row.content||row.section),line,()=>openDay(date,row.id));
        const dest=el('input','',line);dest.type='date';dest.value=date;dest.setAttribute('aria-label','تاریخ مقصد');
        const move=btn('انتقال',line,async()=>{
          if(!dest.value||dest.value===date)return;move.disabled=true;
          try{
            const reminder=row.reminder_time?new Date(dest.value+'T'+row.reminder_time).toISOString():null;
            const result=await q(db.from('life_daily').update({plan_date:dest.value,reminder_at:reminder}).eq('id',row.id).eq('user_id',user().id).eq('updated_at',row.updated_at).is('deleted_at',null).select('id').maybeSingle());
            if(!result)throw Error('فعالیت تغییر کرده است؛ هفته را بازخوانی کنید');
            await schedule(row.id,dest.value,row.reminder_time?.slice(0,5));await week(dest.value);
          }finally{move.disabled=false}
        });
      }
    }
  }
  function backup(){
    const view=screen('پشتیبان و بازیابی'),bucket=db.storage.from('life-notes'),owner=user().id;
    el('p','فایل شامل اطلاعات شخصی و پیوست‌هاست. آن را در محل امن نگه دارید.',view);
    const panel=el('fieldset','',view),info=el('p','',view);
    async function run(work){panel.disabled=true;try{await settle();await work()}finally{panel.disabled=false}}
    btn('دریافت پشتیبان کامل',panel,()=>run(async()=>{
      info.textContent='در حال دریافت اطلاعات و پیوست‌ها…';
      const rows=await q(db.rpc('life_backup_snapshot'));
      const file=await pack(owner,rows,path=>q(bucket.download(path)));
      download(file,'MY-LIFE-'+today()+'.mylife');info.textContent='فایل پشتیبان آماده شد';
    }).catch(e=>{info.textContent=e.message}));
    const input=el('input','',panel);input.type='file';input.accept='.mylife';input.setAttribute('aria-label','فایل پشتیبان');
    btn('بازیابی نسخه در همین حساب',panel,()=>run(async()=>{
      if(!input.files[0])throw Error('فایل پشتیبان را انتخاب کنید');
      info.textContent='در حال بررسی فایل…';
      const {rows,files}=await unpack(input.files[0],owner);
      if(!confirm('یک نسخه جداگانه شامل '+rows.life_goals.length+' یادداشت و '+rows.life_daily.length+' فعالیت بازیابی شود؟')){info.textContent='لغو شد';return}
      for(const asset of files){
        const {error}=await bucket.upload(asset.path,asset.blob,{upsert:false,contentType:asset.blob.type||'application/octet-stream'});
        if(error){
          const existing=await q(bucket.download(asset.path));
          if(await digest(await existing.arrayBuffer())!==asset.hash)throw error;
        }
      }
      await q(db.rpc('life_restore_copy',{payload:rows}));await reload();info.textContent='بازیابی کامل شد';
    }).catch(e=>{info.textContent=e.message}));
  }
  return {search,week,backup};
}
