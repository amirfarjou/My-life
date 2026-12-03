const persianDate=new Intl.DateTimeFormat('fa-IR',{dateStyle:'full',timeZone:'UTC'});
const num=new Intl.NumberFormat('fa-IR',{maximumFractionDigits:1});
const dateTitle=day=>persianDate.format(new Date(day+'T12:00:00Z'));
const clean=s=>s.normalize('NFKC').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]/g,'').replace(/(?:\(بازیابی\))+$/,'');

export const strengthPath=path=>path.split(' ← ').map(clean).join('/')==='ورزش/بدنسازی/تمرین';
export function renderSessions(dates,sessions,el){
    const duration=sessions.reduce((sum,r)=>sum+(r.duration||0),0);
    el('p',num.format(sessions.length)+' جلسه'+(sessions.every(r=>r.duration!=null)?' · مجموع زمان '+num.format(duration/60)+' دقیقه':''),dates);
    for(const r of [...sessions].sort((a,b)=>a.time.localeCompare(b.time))){
      const card=el('section','',dates);el('h4',r.title+' · '+r.time,card);
      const fields=[['مدت',r.duration==null?null:r.duration/60,'دقیقه'],['انرژی',r.calories,'کیلوکالری'],['ضربان متوسط',r.averageHR,'ضربه در دقیقه'],['بیشترین ضربان',r.maxHR,'ضربه در دقیقه'],['ست',r.totalSets,''],['تکرار',r.totalReps,''],['مسافت',r.distance>0?r.distance/1000:null,'کیلومتر']];
      for(const [label,value,unit] of fields)if(value!=null)el('p',label+' · '+num.format(value)+' '+unit,card);
    }
}
export function addGarmin(parent,category,path,db,owner,el){
  if(!strengthPath(path))return;
  function button(label,parent,fn){
    const b=el('button',label,parent);b.type='button';b.onclick=fn;return b;
  }
  const dialog=el('dialog','',parent);dialog.className='garmin-dialog';dialog.dir='rtl';
  dialog.setAttribute('aria-label','خلاصهٔ تمرین‌های قدرتی');
  const bar=el('header','',dialog);
  button('بستن',bar,()=>dialog.close());
  const title=el('h3','خلاصهٔ تمرین‌های قدرتی',bar);
  const message=el('small','',dialog);message.setAttribute('role','status');
  const dates=el('div','',dialog);
  const settings=el('details','',dialog);el('summary','اتصال و همگام‌سازی گارمین',settings);
  const controls=el('fieldset','',settings);
  el('p','کلید شخصی Garmin Connect را یک‌بار وارد کن. خلاصهٔ تمرین‌ها با باز کردن این صفحه در حسابت ذخیره می‌شود.',controls);
  const link=el('a','ساخت کلید شخصی در Garmin Connect',controls);
  link.href='https://connect.garmin.com/app/settings/personalApiToken';link.target='_blank';link.rel='noopener noreferrer';
  const key=el('input','',controls);key.type='password';key.autocomplete='off';key.placeholder='کلید شخصی گارمین';key.setAttribute('aria-label',key.placeholder);
  button('ثبت یا جایگزینی کلید',controls,()=>{if(key.value.trim())sync('connect');else key.focus()});
  button('دریافت تمرین‌های اخیر',controls,()=>sync('sync'));
  const older=el('label','ماه قدیمی‌تر (میلادی)',controls);
  const month=el('input','',older);month.type='month';
  button('دریافت ماه انتخابی',controls,()=>{if(month.value)sync('sync',month.value);else month.focus()});
  button('قطع اتصال',controls,()=>{if(confirm('اتصال گارمین قطع شود؟ تمرین‌های ذخیره‌شده در حساب می‌مانند.'))sync('disconnect')});
  let selected=null,history=new Map(),busy=false;
  async function read(){
    const map=new Map();
    for(let start=0;;start+=200){
      const {data,error}=await db.from('life_garmin_workouts').select('activity_id,workout_day,summary').eq('user_id',owner).eq('category_id',category).eq('summary->>activityType','strength_training').order('workout_day',{ascending:false}).order('activity_id').range(start,start+199);
      if(error)throw Error('خواندن تمرین‌های ذخیره‌شده ممکن نشد.');
      for(const r of data){if(!map.has(r.workout_day))map.set(r.workout_day,[]);map.get(r.workout_day).push(r.summary)}
      if(data.length<200)break;
    }
    history=map;draw();
  }
  function draw(){
    dates.replaceChildren();settings.hidden=!!selected;title.textContent=selected?dateTitle(selected):'خلاصهٔ تمرین‌های قدرتی';
    if(!selected){
      for(const day of history.keys())button(dateTitle(day),dates,()=>{selected=day;draw()}).className='garmin-day';
      if(!history.size)el('p','هنوز تمرین قدرتی ذخیره نشده است.',dates);return;
    }
    button('بازگشت به تاریخ‌ها',dates,()=>{selected=null;draw()});
    renderSessions(dates,history.get(selected)||[],el);
  }
  async function sync(action,period){
    if(busy)return;
    busy=true;controls.disabled=true;message.textContent='در حال بررسی اتصال…';
    try{
      if(action==='sync')await read();
      const body={category,action};if(period)body.month=period;if(action==='connect')body.key=key.value.trim();
      const {data,error}=await db.functions.invoke('garmin-workouts',{body});
      if(error){const info=await error.context?.json?.().catch(()=>null);throw Error(info?.error||'اتصال به گارمین ممکن نشد.')}
      if(data?.queued){window.addEventListener('life-garmin-ready',queuedWorkoutsReady,{once:true});message.textContent='گزارش ذخیره‌شده نمایش داده می‌شود؛ دریافت جدید بعد از اتصال انجام می‌شود.';return}
      key.value='';
      if(!data.connected){settings.open=true;message.textContent=action==='disconnect'?'اتصال قطع شد.':'برای دریافت از ساعت، حساب گارمین را وصل کن.';}
      else {await read();parent.dispatchEvent(new CustomEvent('strength-sync'));settings.open=false;
        const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tehran'}).format(new Date());
        message.textContent=period?(data.count?'تمرین‌های این ماه به‌روز شدند.':'در این ماه تمرین قدرتی دریافت نشد.'):
          history.has(today)?'تمرین قدرتی امروز در دفتر ثبت شده است.':'هنوز تمرین قدرتی امروز در دفتر ثبت نشده است.';}
    }catch(e){message.textContent=e.message;settings.open=true;}
    finally{controls.disabled=false;busy=false}
  }
  function queuedWorkoutsReady(){
    if(!parent.isConnected){window.removeEventListener('life-garmin-ready',queuedWorkoutsReady);return}
    parent.dispatchEvent(new CustomEvent('strength-sync'));
    if(dialog.open)read().then(()=>{message.textContent='فهرست تمرین‌های ذخیره‌شده به‌روز شد.'}).catch(e=>{message.textContent=e.message});
  }
  dialog.addEventListener('close',()=>{key.value=''});
  button('آنالیز ساعت',parent,()=>{selected=null;draw();dialog.showModal();sync('sync')});
}
