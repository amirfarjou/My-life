import {parts,convert} from './planner-tools.js?v=garmin-1';
const rules=[
  ['سوپر مارکت',/سوپر|بقال|خواربار|مواد غذایی|فروشگاه زنجیره/],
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

export function accounting(host,{db,owner,el,btn,q,status,initialLedger=null}){
  const area=el('section','',host);area.className='account-book';
  const folders=el('div','',area),body=el('div','',area);
  const books=new Map();let revision=0;
  async function fetchBooks(){
    for(let offset=0;;offset+=300){
      const page=await q(db.from('life_work_books').select('id,name').eq('user_id',owner).order('id').range(offset,offset+299));
      for(const row of page)books.set(row.id,row.name);
      if(page.length<300)break;
    }
  }
  function open(next,record){
    if(body.querySelector('[data-editing]')&&!confirm('ویرایش فعلی بسته شود؟'))return;
    const seq=++revision;
    folders.replaceChildren();body.replaceChildren();
    if(next==='work'){
      folders.className='business-books';
      const list=el('div','',folders);list.className='business-grid';
      const add=btn('＋ افزودن کار جدید',folders,async()=>{
        const name=prompt('نام کسب‌وکار')?.trim();if(!name)return;
        if(name.length>100)throw Error('نام کسب‌وکار حداکثر ۱۰۰ نویسه باشد.');
        add.disabled=true;
        try{
          const {data,error}=await db.from('life_work_books').insert({name,user_id:owner}).select('id,name').single();
          if(error)throw Error(error.code==='23505'?'دفتر این کسب‌وکار از قبل وجود دارد.':error.message);
          books.set(data.id,data.name);if(seq===revision)open(data.id);
        }finally{add.disabled=false}
      });
      add.className='business-add';
      async function listBooks(){
        await fetchBooks();if(seq!==revision||!list.isConnected)return;
        list.replaceChildren();
        const first=name=>name.replaceAll('ي','ی').replaceAll('ك','ک').trim()==='آژیراک'?0:1;
        for(const [id,title] of [...books].sort((a,b)=>first(a[1])-first(b[1])||a[1].localeCompare(b[1],'fa'))){
          btn(title,list,()=>open(id)).className='home-account';
        }
      }
      listBooks().then(async()=>{if(navigator.onLine){await db.refreshSection?.('money');if(list.isConnected)await listBooks()}}).catch(e=>{status(e.message);if(list.isConnected)btn('تلاش مجدد',list,listBooks)});
      btn('گزارش مجموع کارها',folders,()=>open('all-work')).className='business-summary';
      return;
    }
    folders.className='';
    if(next!==null)btn('بازگشت به کارها',folders,()=>open('work'));
    const pane=el('div','',body);
    renderBook(pane,next,record);
  }
  open(initialLedger);
  function renderBook(pane,book,record){
  const overview=book==='all-work';
  el('h4',overview?'گزارش همهٔ پوشه‌های کاری':book?'دفتر کاری · '+books.get(book):'دفتر شخصی',pane);
  const controls=el('div','',pane),form=el('div','',pane),report=el('div','',pane);
  let rangeStart='',rangeEnd='',selectedGroup='',detailGroup=null;
  let reportsOpen=false,entries=[],version=0,month=keyOfDay(today());
  const customCategories=new Set();
  function canonical(name){
    if(!book&&/^(خرید)?سوپرمارکت$/.test(name?.replace(/[\s‌]/g,'')))return 'سوپر مارکت';
    return name;
  }
  function categoryNames(){
    return new Set([...(book?[]:rules.map(r=>r[0])),...customCategories,...entries.filter(r=>book||r.direction!=='in').map(r=>canonical(r.category)).filter(Boolean),'سایر']);
  }
  function refreshOptions(){
    const options=form.querySelector('datalist');
    if(!options)return;
    options.replaceChildren();
    for(const name of categoryNames())el('option','',options).value=name;
  }
  function categoryAction(parent,onChoose){const addCategory=btn('＋ افزودن سرفصل',parent,async()=>{
    const name=canonical(prompt('نام سرفصل جدید')?.trim());
    if(!name)return;
    if(name.length>100)throw Error('نام سرفصل باید حداکثر ۱۰۰ نویسه باشد.');
    if(categoryNames().has(name)){onChoose(name);status('این سرفصل در فهرست موجود است');return}
    addCategory.disabled=true;
    try{
      const {error}=await db.from(book?'life_work_categories':'life_money_categories').insert(book?{user_id:owner,book_id:book,name}:{user_id:owner,name});
      if(error&&error.code!=='23505')throw Error(error.message);
      customCategories.add(name);refreshOptions();onChoose(name);
      status(error?'این سرفصل در فهرست موجود است':'سرفصل «'+name+'» ذخیره شد');
    }finally{addCategory.disabled=false}
  });return addCategory}
  async function loadCategories(){
    for(let start=0;;start+=300){
      let query=db.from(book?'life_work_categories':'life_money_categories').select('name').eq('user_id',owner);
      if(book)query=query.eq('book_id',book);
      const page=await q(query.order('name').range(start,start+299));
      if(!pane.isConnected)return;
      for(const row of page)customCategories.add(canonical(row.name));
      refreshOptions();if(page.length<300)break;
    }
  }
  if(!overview)loadCategories().then(()=>{if(reportsOpen)draw()}).catch(e=>status(e.message));

  if(!overview)btn('＋ تراکنش دستی',controls,()=>edit(null));

  const settings=el('details','',pane);settings.hidden=book!==null;
  el('summary','اتصال پیامک بانک اقتصادنوین · سامسونگ',settings);
  el('p','شماره حساب را مطابق پیامک تراکنش وارد کن. تراکنش‌های این حساب فقط در دفتر شخصی ثبت می‌شوند.',settings);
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
    'ماکرو را ذخیره و فعال کن. با رسیدن پیامک تراکنش، دفتر شخصی هنگام اتصال به اینترنت خودکار به‌روز می‌شود.'])el('li',step,steps);
  function field(parent,label,tag='input'){
    const wrapper=el('label',label,parent);return el(tag,'',wrapper);
  }
  function personalIncome(row){return row.book_id==null&&row.direction==='in'}
  function groupName(row){
    if(personalIncome(row))return row.funding_source?'منبع تأمین · '+row.funding_source:'منبع تعیین‌نشده'+(row.category?' · '+row.category:'');
    return canonical(row.category);
  }
  function edit(row){
    if(form.childElementCount&&!confirm('ویرایش فعلی بسته شود؟'))return;
    form.replaceChildren();const original=row||{id:crypto.randomUUID(),entry_day:today()};
    const draftId=original.id;form.dataset.editing='true';
    const closeForm=()=>{form.replaceChildren();delete form.dataset.editing};
    el('h4',row?.posted?'ویرایش تراکنش':row?'شرح و بررسی تراکنش':'تراکنش جدید',form);
    const date=field(form,'تاریخ شمسی (سال/ماه/روز)');date.dir='ltr';date.placeholder='۱۴۰۵/۰۹/۱۱';date.value=parts(new Date(original.entry_day+'T12:00:00')).map(x=>x.toLocaleString('fa-IR',{useGrouping:false})).join('/');
    const direction=field(form,'نوع گردش','select');
    for(const [v,t] of [['','انتخاب نوع'],['out','برداشت'],['in','واریز']])el('option',t,direction).value=v;
    direction.value=original.direction||'';
    const amount=field(form,'مبلغ (ریال)');amount.inputMode='numeric';amount.value=original.rial??'';
    const pendingBank=!!original.fingerprint&&!original.posted;
    if(pendingBank&&original.rial==null){
      btn('خواندن مبلغ از پیامک قبلی',form,async()=>{
        const message=prompt('متن کامل همان پیامک تراکنش را از برنامهٔ پیامک گوشی کپی کن.');
        if(!message)return;
        const value=await q(db.rpc('life_read_saved_sms_amount',{entry:original.id,message}));
        if(!value)throw Error('مبلغ و واحد پول این پیامک قابل تشخیص نیست.');
        amount.value=String(value);desc.focus();
      });
    }
    const desc=field(form,'شرح');desc.value=original.description||'';desc.placeholder='مثلاً خرید سوپرمارکت محله';
    if(original.fingerprint)el('small','اقتصادنوین · دفتر شخصی',form);
    const category=field(form,'سرفصل');category.value=canonical(original.category)||'';
    const options=el('datalist','',form);options.id='money-categories-'+draftId;category.setAttribute('list',options.id);
    refreshOptions();
    const source=field(form,'منبع تأمین','select');
    el('option','انتخاب منبع تأمین',source).value='';
    for(const n of new Set(['آژیراک',original.funding_source,...entries.map(r=>r.funding_source)].filter(Boolean)))el('option',n,source).value=n;
    const addSource=el('option','＋ منبع جدید',source);
    source.value=original.funding_source||(pendingBank&&original.direction==='in'&&source.options.length===3?'آژیراک':'');
    const newSource=field(form,'نام منبع جدید');
    const categoryRow=el('div','',form);categoryRow.className='ledger-category-row';categoryRow.append(category.parentElement);
    categoryAction(categoryRow,name=>{category.value=name;manual=true});
    function fieldsForDirection(){
      const income=!book&&direction.value==='in';
      source.parentElement.hidden=!income;categoryRow.hidden=income;
      newSource.parentElement.hidden=!income||source.selectedOptions[0]!==addSource;
    }
    source.onchange=direction.onchange=fieldsForDirection;fieldsForDirection();
    let manual=!!original.category&&original.category!==suggestion(original.description||'');
    category.oninput=()=>{manual=!!category.value.trim()};
    desc.oninput=()=>{if(!manual&&!book)category.value=suggestion(desc.value)||(pendingBank&&desc.value.trim()?'سایر':'')};
    const save=btn('ثبت در دفتر',form,async()=>{
      const value=digits(amount.value.trim()).replace(/[,٬،\s]/g,'');
      if(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)<1)throw Error('مبلغ ریالی معتبر وارد کن.');
      const income=!book&&direction.value==='in';
      const d=digits(date.value.trim()).match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
      const entryDay=d&&convert(+d[1],+d[2],+d[3]);
      if(!entryDay||!direction.value)throw Error('تاریخ و نوع گردش را تکمیل کن.');
      const funding=source.selectedOptions[0]===addSource?newSource.value.trim():source.value;
      if(income&&!funding)throw Error('منبع تأمین واریز را انتخاب کن.');
      if(!income&&!category.value.trim())throw Error('سرفصل تراکنش را انتخاب کن.');
      const data={book_id:book||null,entry_day:entryDay,direction:direction.value,rial:Number(value),description:desc.value.trim(),category:income?'':canonical(category.value.trim()),funding_source:income?funding:null,posted:true,updated_at:new Date().toISOString()};
      save.disabled=true;
      try{
        const table=db.from('life_money_entries');
        if(row)await q(table.update(data).eq('id',row.id).eq('user_id',owner).eq('updated_at',row.updated_at).select('id').single());
        else await q(table.insert({...data,id:draftId,user_id:owner}).select('id').single());
        closeForm();if(month!=='range')month=keyOfDay(data.entry_day);status('تراکنش ثبت شد');await load();
      }finally{save.disabled=false}
    });
    if(row&&!row.fingerprint){
      const remove=btn('حذف تراکنش دستی',form,async()=>{
        if(!confirm('این تراکنش دستی از دفتر و گزارش‌ها حذف شود؟'))return;
        remove.disabled=true;
        try{
          const stamp=new Date().toISOString();
          await q(db.from('life_money_entries').update({deleted_at:stamp,updated_at:stamp})
            .eq('user_id',owner).eq('id',row.id).eq('updated_at',row.updated_at)
            .is('deleted_at',null).is('fingerprint',null).select('id').single());
          closeForm();status('تراکنش دستی حذف شد');await load();
        }finally{remove.disabled=false}
      });
    }
    if(book)btn('بستن',form,closeForm);
    desc.focus();
  }
  const persianDate=iso=>new Date(iso+'T12:00:00Z').toLocaleDateString('fa-IR',{timeZone:'UTC',year:'numeric',month:'long',day:'numeric'});
  function pickRange(){
    const dialog=el('dialog','',pane);dialog.className='ledger-dates';dialog.dir='rtl';
    dialog.setAttribute('aria-label','تقویم شمسی گزارش');
    dialog.onclose=()=>dialog.remove();
    let start=rangeStart,end=rangeEnd,cursor=new Date((start||today())+'T12:00:00');
    const header=el('div','',dialog);header.className='dates-nav';
    el('strong','بازهٔ گزارش',header);
    btn('انصراف',header,()=>dialog.close());
    const dates=el('div','',dialog);dates.className='dates-fields';
    let pickingEnd=false;
    const from=btn('',dates,()=>{pickingEnd=false;if(start)cursor=new Date(start+'T12:00:00');render()});
    const to=btn('',dates,()=>{pickingEnd=true;if(end)cursor=new Date(end+'T12:00:00');render()});
    const panel=el('div','',dialog);
    const apply=btn('نمایش گزارش',dialog,()=>{
      if(!start||!end)return;
      rangeStart=start;rangeEnd=end;month='range';detailGroup=null;dialog.close();draw();
    });
    apply.className='dates-apply';
    function render(){
      from.textContent='از '+(start?persianDate(start):'تاریخ شروع');
      to.textContent='تا '+(end?persianDate(end):'تاریخ پایان');to.disabled=!start;
      from.setAttribute('aria-pressed',String(!pickingEnd));to.setAttribute('aria-pressed',String(pickingEnd));
      apply.disabled=!start||!end;
      panel.replaceChildren();
      const [year,m]=parts(cursor);
      const firstISO=convert(year,m,1);
      const first=new Date(firstISO+'T12:00:00');
      const nav=el('div','',panel);nav.className='dates-nav';
      function shift(delta){cursor=new Date(first);cursor.setDate(first.getDate()+delta);render()}
      btn('ماه قبل',nav,()=>shift(-1));
      el('strong',keyOfDay(firstISO),nav);
      btn('ماه بعد',nav,()=>shift(31));
      const grid=el('div','',panel);grid.className='dates-grid';
      for(const day of ['ش','ی','د','س','چ','پ','ج'])el('span',day,grid);
      for(let i=0;i<(first.getDay()+1)%7;i++)el('span','',grid);
      const date=new Date(first);
      for(let n=1;parts(date)[1]===m;n++,date.setDate(date.getDate()+1)){
        const iso=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
        const cell=btn(n.toLocaleString('fa-IR'),grid,()=>{
          if(!pickingEnd){start=iso;end='';pickingEnd=true}
          else{end=iso;if(end<start)[start,end]=[end,start];pickingEnd=false}
          render();
        });
        cell.setAttribute('aria-label',persianDate(iso));cell.dataset.day=iso;
        if(iso===start||iso===end)cell.className='date-edge';
        else if(iso>start&&iso<end)cell.className='date-middle';
        if(iso===today())cell.setAttribute('aria-current','date');
      }
    }
    render();dialog.showModal();
  }
  function draw(){
    report.replaceChildren();const inbox=entries.filter(r=>!r.posted);
    const pendingBox=el('details','',report);el('summary','تراکنش‌های در انتظار بررسی · '+inbox.length.toLocaleString('fa-IR'),pendingBox);
    function line(r,parent=report){
      const day=new Date(r.entry_day+'T12:00:00Z').toLocaleDateString('fa-IR');
      const direction=r.direction==='in'?'واریز':r.direction==='out'?'برداشت':'نوع نامشخص';
      btn([day,direction,r.rial?money(r.rial):'مبلغ نیاز به بررسی',r.description,r.posted?groupName(r):canonical(r.category),r.posted?'ویرایش':''].filter(Boolean).join(' · '),parent,()=>overview?open(r.book_id,r):edit(r)).className='money-line';
    }
    for(const row of inbox)line(row,pendingBox);
    const toggle=btn('گزارش‌گیری',report,()=>{reportsOpen=!reportsOpen;draw()});toggle.setAttribute('aria-expanded',String(reportsOpen));
    if(!reportsOpen)return;
    const months=field(report,'بازهٔ گزارش','select');
    el('option','کلی · همهٔ ماه‌ها',months).value='all';
    const posted=entries.filter(r=>r.posted);
    for(const m of new Set([keyOfDay(today()),...(['all','range'].includes(month)?[]:[month]),...posted.map(r=>keyOfDay(r.entry_day))]))el('option',m,months).value=m;
    if(month==='range')el('option','بازهٔ انتخابی',months).value='range';
    months.value=month;months.onchange=()=>{detailGroup=null;month=months.value;draw()};
    const choose=btn(month==='range'?'از '+persianDate(rangeStart)+' تا '+persianDate(rangeEnd):'انتخاب از تقویم شمسی',report,pickRange);
    choose.className='dates-open';
    const subjects=field(report,'سرفصل گزارش','select');
    el('option','همهٔ سرفصل‌ها',subjects).value='';
    const names=new Set([...categoryNames(),...posted.map(groupName),selectedGroup].filter(Boolean));
    for(const name of [...names].sort((a,b)=>a.localeCompare(b,'fa')))el('option',name,subjects).value=name;
    subjects.value=selectedGroup;
    subjects.onchange=()=>{detailGroup=null;selectedGroup=subjects.value;draw()};
    if(month==='range'&&rangeStart&&rangeEnd&&rangeStart>rangeEnd){
      el('p','تاریخ پایان باید برابر یا بعد از تاریخ شروع باشد.',report);return;
    }
    const rows=posted.filter(row=>{
      if(selectedGroup&&groupName(row)!==selectedGroup)return false;
      if(month==='range')return (!rangeStart||row.entry_day>=rangeStart)&&(!rangeEnd||row.entry_day<=rangeEnd);
      return month==='all'||keyOfDay(row.entry_day)===month;
    }),groups=new Map();
    let income=0n,out=0n;
    for(const r of rows){
      const name=groupName(r),amount=BigInt(r.rial),g=groups.get(name)||{income:0n,out:0n,rows:[]};
      if(r.direction==='in'){income+=amount;g.income+=amount}else{out+=amount;g.out+=amount}
      g.rows.push(r);groups.set(name,g);
    }
    const totals=(i,o)=>'واریز '+money(i)+' · برداشت '+money(o)+' · خالص '+money(i-o);
    const summary=el('section','',report);summary.className='ledger-summary';
    el('strong','جمع گزارش · '+rows.length.toLocaleString('fa-IR')+' تراکنش',summary);
    for(const [label,value] of [['واریز',income],['برداشت',out],['خالص',income-out]]){
      const metric=el('div','',summary);el('small',label,metric);el('b',money(value),metric);
    }
    if(!rows.length)el('p','برای این انتخاب تراکنش ثبت‌شده‌ای وجود ندارد.',report);
    const selected=groups.get(detailGroup);
    if(selected){
      const detail=el('section','',report);detail.className='report-detail';
      btn('بازگشت به سرفصل‌ها',detail,()=>{detailGroup=null;draw()});
      el('h4',detailGroup+' · '+selected.rows.length.toLocaleString('fa-IR')+' تراکنش',detail);
      el('p',totals(selected.income,selected.out),detail);
      for(const row of selected.rows)line(row,detail);
      return;
    }
    detailGroup=null;
    const grid=el('div','',report);grid.className='report-categories';
    if(!overview)categoryAction(grid,name=>{selectedGroup=name;detailGroup=null;draw()}).className='category-plus';
    if(selectedGroup&&!groups.has(selectedGroup))groups.set(selectedGroup,{rows:[],income:0n,out:0n});
    for(const [name,group] of [...groups].sort((a,b)=>a[0].localeCompare(b[0],'fa'))){
      const button=btn('',grid,()=>{detailGroup=name;draw()});
      el('strong',name,button);
      if(!group.rows.length){el('small','جمع · '+money(0),button);button.disabled=true}
      if(group.out)el('small','جمع برداشت · '+money(group.out),button);
      if(group.income)el('small','جمع واریز · '+money(group.income),button);
      if(group.income&&group.out)el('small','خالص · '+money(group.income-group.out),button);
    }
  }
  async function load(onlyChanges=false){
    const id=++version,all=[];
    for(let start=0;;start+=300){
      let query=db.from('life_money_entries').select('*').eq('user_id',owner).is('deleted_at',null);
      query=overview?query.not('book_id','is',null):book?query.eq('book_id',book):query.is('book_id',null);
      const page=await q(query.order('entry_day',{ascending:false}).order('created_at',{ascending:false}).order('id').range(start,start+299));
      if(id!==version||!pane.isConnected)return;
      all.push(...page);if(page.length<300)break;
    }
    if(onlyChanges&&report.childElementCount&&JSON.stringify(entries)===JSON.stringify(all))return;
    const expanded=report.querySelector('details')?.open;
    entries=all;refreshOptions();draw();
    if(expanded&&onlyChanges)report.querySelector('details').open=true;
  }
  function ledgerUpdated(){
    if(!pane.isConnected){window.removeEventListener('life-money-refreshed',ledgerUpdated);return}
    load(true).catch(e=>status(e.message));
  }
  window.addEventListener('life-money-refreshed',ledgerUpdated);
  load().then(async()=>{
    if(!pane.isConnected)return;
    if(record)edit(record);
    if(navigator.onLine){await db.refreshSection?.('money');if(pane.isConnected){await loadCategories();await load(true)}}
  }).catch(e=>status(e.message));
  }
}
