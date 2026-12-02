const rules=[
  ['خرید سوپرمارکت',/سوپر|بقال|خواربار|مواد غذایی|فروشگاه زنجیره/],
  ['کافه و رستوران',/کافه|قهوه|رستوران|فست فود|پیتزا|ناهار|شام/],
  ['قرض',/قرض|بدهی|طلب|اقساط|قسط/],
  ['همسر',/همسر|خانومم|خانمم/],
  ['پدر و مادر',/پدر|مادر|مامان|بابا|والدین/],
  ['رفت‌وآمد',/تاکسی|اسنپ|تپسی|بنزین|مترو|اتوبوس|پارکینگ|رفت و آمد/],
  ['درآمد',/حقوق|دستمزد|پاداش/]
];
const digits=s=>s.replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632));
export function suggestion(text){
  const normalized=text.replaceAll('ي','ی').replaceAll('ك','ک').replace(/[‌\s]+/g,' ');
  const matches=rules.filter(([,test])=>test.test(normalized));
  return matches.length===1?matches[0][0]:'';
}
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const digest=async value=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))));
const keyOfDay=d=>new Intl.DateTimeFormat('fa-IR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z'));
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const money=n=>BigInt(n).toLocaleString('fa-IR')+' ریال';

export function accounting(host,{db,owner,el,btn,q,status}){
  const area=el('section','',host);area.className='account-book';
  el('h3','دفتر حسابداری',area);
  const controls=el('div','',area),form=el('div','',area),report=el('div','',area);
  let entries=[],version=0,month=keyOfDay(today());
  const customCategories=new Set();
  function categoryNames(){
    return new Set([...rules.map(r=>r[0]),...customCategories,...entries.map(r=>r.category).filter(Boolean),'سایر']);
  }
  function refreshOptions(){
    const options=form.querySelector('datalist');
    if(!options)return;
    options.replaceChildren();
    for(const name of categoryNames())el('option','',options).value=name;
  }
  const addCategory=btn('＋ افزودن سرفصل',controls,async()=>{
    const name=prompt('نام سرفصل جدید')?.trim();
    if(!name)return;
    if(name.length>100)throw Error('نام سرفصل باید حداکثر ۱۰۰ نویسه باشد.');
    if(categoryNames().has(name)){status('این سرفصل در فهرست موجود است');return}
    addCategory.disabled=true;
    try{
      const {error}=await db.from('life_money_categories').insert({user_id:owner,name});
      if(error&&error.code!=='23505')throw Error(error.message);
      customCategories.add(name);refreshOptions();
      status(error?'این سرفصل در فهرست موجود است':'سرفصل «'+name+'» ذخیره شد');
    }finally{addCategory.disabled=false}
  });
  async function loadCategories(){
    for(let start=0;;start+=300){
      const page=await q(db.from('life_money_categories').select('name').eq('user_id',owner).order('name').range(start,start+299));
      if(!area.isConnected)return;
      for(const row of page)customCategories.add(row.name);
      refreshOptions();if(page.length<300)break;
    }
  }
  loadCategories().catch(e=>status(e.message));
  btn('＋ تراکنش دستی',controls,()=>edit(null));
  btn('به‌روزرسانی تراکنش‌ها',controls,load);
  const settings=el('details','',area);
  el('summary','اتصال پیامک بانک اقتصادنوین · سامسونگ',settings);
  el('p','شماره حساب را مطابق پیامک تراکنش وارد کن. فقط پیش‌نویس تراکنش همین حساب وارد دفتر می‌شود.',settings);
  const account=el('input','',settings);account.placeholder='شماره حساب در پیامک';account.setAttribute('aria-label',account.placeholder);
  const credentials=el('div','',settings);
  const url=db.supabaseUrl+'/functions/v1/bank-sms';
  function copyField(label,value){
    const l=el('label',label,credentials),field=el('input','',l);
    field.dir='ltr';field.value=value;field.readOnly=true;field.onclick=()=>field.select();
  }
  const connect=btn('ساخت کلید اتصال',settings,async()=>{
    const raw=digits(account.value.trim());
    if(!/^[0-9\s/–—−-]+$/.test(raw))throw Error('شماره حساب را از پیامک وارد کن.');
    const n=raw.replace(/[^0-9]/g,'');
    if(n.length<6||n.length>32)throw Error('شماره حساب را بررسی کن.');
    const old=await q(db.from('life_bank_devices').select('user_id').eq('user_id',owner).maybeSingle());
    if(old&&!confirm('کلید قبلی غیرفعال و کلید تازه ساخته شود؟'))return;
    connect.disabled=true;
    try{
      const token=hex(crypto.getRandomValues(new Uint8Array(32)));
      await q(db.from('life_bank_devices').upsert({user_id:owner,account_hash:await digest(n),token_hash:await digest(token)}));
      credentials.replaceChildren();copyField('نشانی درخواست',url);copyField('مقدار X-Device-Key',token);
      account.value='';status('کلید آماده است. آن را در تنظیمات MacroDroid وارد کن.');
    }finally{connect.disabled=false}
  });
  btn('قطع اتصال پیامک',settings,async()=>{
    if(!confirm('دریافت پیامک‌های جدید از گوشی متوقف شود؟'))return;
    await q(db.from('life_bank_devices').delete().eq('user_id',owner));credentials.replaceChildren();status('اتصال قطع شد');
  });
  const steps=el('ol','',settings);
  for(const step of ['روی گوشی سیم‌کارت‌دار، MacroDroid را باز کن و Add Macro را بزن.',
    'در Triggers گزینهٔ SMS Received را بزن. فرستنده را دقیقاً از پیام تراکنش بانک انتخاب کن. شرط متن را روی شماره حساب به شکل درج‌شده در پیامک بگذار.',
    'در Actions گزینهٔ HTTP Request را بزن، POST را انتخاب کن و نشانی درخواست را وارد کن.',
    'در Headers نام X-Device-Key و مقدار کلید اتصال را وارد کن. در Body نوع text/plain را بزن و از Magic Text گزینهٔ متن پیامک دریافتی را انتخاب کن.',
    'ماکرو را ذخیره و فعال کن. با رسیدن پیامک تراکنش، در دفتر روی به‌روزرسانی تراکنش‌ها بزن.'])el('li',step,steps);
  function field(parent,label,tag='input'){
    const wrapper=el('label',label,parent);return el(tag,'',wrapper);
  }
  function edit(row){
    if(form.childElementCount&&!confirm('ویرایش فعلی بسته شود؟'))return;
    form.replaceChildren();const original=row||{id:crypto.randomUUID(),entry_day:today()};
    const draftId=original.id;
    el('h4',row?'شرح و بررسی تراکنش':'تراکنش جدید',form);
    const date=field(form,'تاریخ تراکنش');date.type='date';date.value=original.entry_day;
    const direction=field(form,'نوع گردش','select');
    for(const [v,t] of [['','انتخاب نوع'],['out','برداشت'],['in','واریز']])el('option',t,direction).value=v;
    direction.value=original.direction||'';
    const amount=field(form,'مبلغ (ریال)');amount.inputMode='numeric';amount.value=original.rial??'';
    const desc=field(form,'شرح');desc.value=original.description||'';desc.placeholder='مثلاً خرید سوپرمارکت محله';
    const category=field(form,'سرفصل');category.value=original.category||'';
    const options=el('datalist','',form);options.id='money-categories-'+draftId;category.setAttribute('list',options.id);
    refreshOptions();
    let manual=!!original.category&&original.category!==suggestion(original.description||'');
    category.oninput=()=>{manual=!!category.value.trim()};
    desc.oninput=()=>{if(!manual)category.value=suggestion(desc.value)};
    const save=btn('ثبت در دفتر',form,async()=>{
      const value=digits(amount.value.trim()).replace(/[,٬،\s]/g,'');
      if(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)<1)throw Error('مبلغ ریالی معتبر وارد کن.');
      if(!date.value||!direction.value||!category.value.trim())throw Error('تاریخ، نوع گردش و سرفصل را تکمیل کن.');
      const data={entry_day:date.value,direction:direction.value,rial:Number(value),description:desc.value.trim(),category:category.value.trim(),posted:true,updated_at:new Date().toISOString()};
      save.disabled=true;
      try{
        const table=db.from('life_money_entries');
        if(row)await q(table.update(data).eq('id',row.id).eq('user_id',owner).eq('updated_at',row.updated_at).select('id').single());
        else await q(table.insert({...data,id:draftId,user_id:owner}).select('id').single());
        form.replaceChildren();month=keyOfDay(data.entry_day);status('تراکنش ثبت شد');await load();
      }finally{save.disabled=false}
    });
    btn('بستن',form,()=>form.replaceChildren());desc.focus();
  }
  function draw(){
    report.replaceChildren();const inbox=entries.filter(r=>!r.posted);
    el('h4','در انتظار شرح · '+inbox.length.toLocaleString('fa-IR'),report);
    function line(r){
      const day=new Date(r.entry_day+'T12:00:00Z').toLocaleDateString('fa-IR');
      const direction=r.direction==='in'?'واریز':r.direction==='out'?'برداشت':'نوع نامشخص';
      btn([day,direction,r.rial?money(r.rial):'مبلغ نیاز به بررسی',r.description,r.category].filter(Boolean).join(' · '),report,()=>edit(r)).className='money-line';
    }
    for(const row of inbox)line(row);
    el('h4','گردش ماهانه',report);const months=field(report,'ماه','select');
    const posted=entries.filter(r=>r.posted);
    for(const m of new Set([keyOfDay(today()),month,...posted.map(r=>keyOfDay(r.entry_day))]))el('option',m,months).value=m;
    months.value=month;months.onchange=()=>{month=months.value;draw()};
    const rows=posted.filter(r=>keyOfDay(r.entry_day)===month),groups=new Map();
    let income=0n,out=0n;
    for(const r of rows){const a=BigInt(r.rial);if(r.direction==='in')income+=a;else{out+=a;groups.set(r.category,(groups.get(r.category)||0n)+a)}}
    el('p','واریز '+money(income)+' · برداشت '+money(out)+' · خالص گردش '+money(income-out),report);
    for(const [name,sum] of groups)el('div',name+' · '+money(sum),report);
    for(const row of rows)line(row);
  }
  async function load(){
    const id=++version,all=[];
    for(let start=0;;start+=300){
      const page=await q(db.from('life_money_entries').select('*').eq('user_id',owner).order('entry_day',{ascending:false}).order('created_at',{ascending:false}).order('id').range(start,start+299));
      if(id!==version||!area.isConnected)return;
      all.push(...page);if(page.length<300)break;
    }
    entries=all;refreshOptions();draw();
  }
  load().catch(e=>status(e.message));
}
