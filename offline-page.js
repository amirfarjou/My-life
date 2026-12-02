import {activeKey,readSnapshot,localItems,putItem,uploadItems} from './offline-store.js';
const $=id=>document.getElementById(id);
const owner=localStorage.getItem(activeKey);
const fields=['kind','folder','title','day','plan','sectionName','book','direction','amount','classification','body'];
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
let current=crypto.randomUUID(),writing=Promise.resolve(),busy=false,sending=false,folders=[],books=[],dailyFolders=[];
const sessionKey='life-offline-form:'+owner;
let handwriting='',pen=null,client=null,inkRevision=0;
const canvas=$('ink'),ctx=canvas.getContext('2d');
const values=()=>({...Object.fromEntries(fields.map(k=>[k,$(k).value])),handwriting});
function displayInk(image){
  const revision=++inkRevision;
  ctx.clearRect(0,0,canvas.width,canvas.height);handwriting=image||'';
  canvas.style.pointerEvents=image?'none':'';
  if(image){const im=new Image();im.onload=()=>{if(revision===inkRevision){ctx.drawImage(im,0,0);canvas.style.pointerEvents=''}};im.src=image}
}
function point(e){const r=canvas.getBoundingClientRect();return [(e.clientX-r.left)*canvas.width/r.width,(e.clientY-r.top)*canvas.height/r.height]}
canvas.onpointerdown=e=>{
  if(pen!==null||e.pointerType==='touch')return;
  e.preventDefault();canvas.setPointerCapture(e.pointerId);pen=e.pointerId;
  ctx.strokeStyle='#202020';ctx.lineWidth=4;ctx.lineCap='round';ctx.beginPath();
  const [x,y]=point(e);ctx.moveTo(x,y);ctx.lineTo(x+.1,y);ctx.stroke();
};
canvas.onpointermove=e=>{if(e.pointerId===pen){ctx.lineTo(...point(e));ctx.stroke()}};
canvas.onpointerup=canvas.onpointercancel=e=>{if(e.pointerId===pen){pen=null;handwriting=canvas.toDataURL();keep()}};

function option(parent,value,label){const el=document.createElement('option');el.value=value;el.textContent=label;parent.append(el)}
function text(parent,value){const p=document.createElement('p');p.textContent=value;parent.append(p)}
function button(parent,label,action){const b=document.createElement('button');b.textContent=label;b.onclick=action;parent.append(b)}
const names={note:'یادداشت',daily:'فعالیت',money:'تراکنش'};
function layout(){
  const kind=$('kind').value;$('paper').hidden=kind==='money';
  for(const [id,k] of [['folderLabel','note'],['titleLabel','note'],['planLabel','daily'],['sectionLabel','daily'],['moneyFields','money']])$(id).hidden=kind!==k;
  const source=$('book').value===''&&$('direction').value==='in';
  $('classLabel').textContent=source?'منبع تأمین':'سرفصل';
  $('classes').replaceChildren();for(const n of source?['آژیراک']:['خرید سوپرمارکت','کافه و رستوران','قرض','همسر','پدر و مادر','رفت‌وآمد'])option($('classes'),n,n);
  $('sections').replaceChildren();
  const work=$('plan').value==='work';
  for(const n of new Set([...(work?['آژیراک']:['کارهای عمومی','ورزش','هنر','علم','تجارب']),...dailyFolders.filter(r=>!r.archived&&r.plan_type===$('plan').value).map(r=>r.name)]))option($('sections'),n,n);
}
function keep(){
  if(busy||!owner)return;
  const item={id:current,owner,kind:$('kind').value,state:'draft',fields:values()};
  sessionStorage.setItem(sessionKey,current);
  writing=writing.catch(()=>{}).then(()=>putItem(item));
  writing.then(()=>{$('draft').textContent='پیش‌نویس روی این دستگاه ذخیره شد.'},()=>$('draft').textContent='ذخیرهٔ محلی ناموفق بود. صفحه را باز نگه دار.');
}
function restore(item){
  current=item.id;sessionStorage.setItem(sessionKey,current);
  for(const k of fields)$(k).value=item.fields[k]||'';
  displayInk(item.fields.handwriting);layout();
}
async function list(){
  const items=await localItems(owner),area=$('queue');area.replaceChildren();
  for(const i of items){
    const summary=i.fields.title||i.fields.body||i.fields.amount||names[i.kind];
    if(i.state==='draft'){
      if(i.id!==current)button(area,'باز کردن پیش‌نویس · '+summary.slice(0,60),async()=>{await writing;restore(i);await list()});
    }else text(area,names[i.kind]+' · '+summary.slice(0,80));
  }
  if(!area.childElementCount)text(area,'صف ارسال خالی است.');
}
function rowFor(v){
  const base={id:current,user_id:owner};
  if(v.kind==='note'){
    if(!v.folder||!(v.title.trim()||v.body.trim()||v.handwriting))throw Error('پوشه و عنوان یا متن یادداشت را وارد کن.');
    return {...base,category_id:v.folder,title:v.title.trim()||'بدون عنوان',description:v.body,note_date:v.day||null,attachments:[],handwriting:v.handwriting?{image:v.handwriting}:{}};
  }
  if(!v.day)throw Error('تاریخ را انتخاب کن.');
  if(v.kind==='daily'){
    if(!v.body.trim()&&!v.handwriting)throw Error('متن فعالیت را وارد کن.');
    return {...base,plan_date:v.day,plan_type:v.plan,section:v.sectionName.trim()||(v.plan==='work'?'آژیراک':'کارهای عمومی'),content:v.body,completed:false,handwriting:v.handwriting?{image:v.handwriting}:{}};
  }
  const digits=v.amount.replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[,٬،\s]/g,'');
  if(!/^\d+$/.test(digits)||!Number.isSafeInteger(+digits)||+digits<1||!v.classification.trim())throw Error('مبلغ ریالی و منبع تأمین یا سرفصل را وارد کن.');
  const deposit=!v.book&&v.direction==='in';
  return {...base,entry_day:v.day,direction:v.direction,rial:+digits,book_id:v.book||null,description:v.body,posted:true,category:deposit?'':v.classification.trim(),funding_source:deposit?v.classification.trim():null};
}
async function send(){
  if(sending||!navigator.onLine||!owner)return;
  sending=true;
  try{
    if(!(await localItems(owner)).some(i=>i.state==='queued'))return;
    const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    const db=client||(client=createClient('https://dfdnhebdyelyqxqhxmbe.supabase.co','sb_publishable_7iGQiFzkITn2H_sqEoBn-w_Dc6t5oMJ'));
    const {data}=await db.auth.getSession();
    if(data.session?.user.id!==owner){$('status').textContent='برای ارسال، با همان حساب وارد برنامه شو.';return}
    const result=await uploadItems(db,owner);
    $('status').textContent=result.failed?'بخشی از صف هنوز ارسال نشده؛ پس از اتصال دوباره تلاش می‌شود.':'ارسال به حساب انجام شد.';
    await list();
  }catch{$('status').textContent='صف روی دستگاه محفوظ است؛ ارسال دوباره امتحان می‌شود.'}finally{sending=false}
}
async function start(){
  if(!owner){$('status').textContent='ابتدا یک‌بار با اینترنت روی همین دستگاه وارد MY LIFE شو.';return}
  [folders,books,dailyFolders]=await Promise.all(['folders','books','dailyFolders'].map(async k=>(await readSnapshot(owner,k))||[]));
  const folderName=c=>c.display_name||c.name;
  for(const c of folders){
    const path=[],seen=new Set();let parent=c;
    while(parent&&!seen.has(parent.id)){seen.add(parent.id);path.unshift(folderName(parent));parent=folders.find(f=>f.id===parent.parent_id)}
    option($('folder'),c.id,path.join(' ← '));
  }
  for(const b of books)option($('book'),b.id,b.name);
  $('day').value=today();const saved=(await localItems(owner)).find(i=>i.id===sessionStorage.getItem(sessionKey)&&i.state==='draft');
  if(saved)restore(saved);layout();
  document.querySelector('main').hidden=false;
  for(const k of fields)$(k).addEventListener('input',()=>{layout();keep()});
  $('submit').onclick=async()=>{
    if(busy)return;
    const form=document.querySelector('main section');
    try{
      const v=values(),row=rowFor(v);busy=true;form.inert=true;await writing;
      await putItem({id:current,owner,kind:v.kind,state:'queued',row,fields:v});
      current=crypto.randomUUID();sessionStorage.removeItem(sessionKey);displayInk('');
      for(const k of ['body','title','amount','classification'])$(k).value='';
      $('draft').textContent='روی دستگاه ثبت شد.';await list();void send();
    }catch(e){$('draft').textContent=e.message}finally{busy=false;form.inert=false}
  };
  $('notes').parentElement.ontoggle=async e=>{
    if(!e.target.open)return;
    const parent=$('notes');parent.replaceChildren();
    for(const f of folders){
      const notes=await readSnapshot(owner,'notes:'+f.id)||[];
      for(const n of notes){const d=document.createElement('details'),label=document.createElement('summary');label.textContent=folderName(f)+' · '+n.title;d.append(label);text(d,n.description||'');parent.append(d)}
    }
    if(!parent.childElementCount)text(parent,'برای آماده کردن متن یادداشت‌ها، پوشهٔ آن‌ها را یک بار با اینترنت باز کن.');
  };
  await list();$('status').textContent='ذخیره روی همین دستگاه · ارسال خودکار با اینترنت و برنامهٔ باز';
  addEventListener('online',send);setInterval(()=>{if(!document.hidden)void send()},20000);void send();
}
addEventListener('storage',e=>{if(e.key===activeKey&&e.newValue!==owner)location.reload()});
start().catch(e=>{$('status').textContent='دسترسی به حافظهٔ دستگاه ممکن نشد: '+e.message});
