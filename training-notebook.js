import {renderSessions} from './garmin-notes.js?v=training-days';
const monthFormat=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{month:'long',year:'numeric',timeZone:'UTC'});
const dayFormat=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
const tehran=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Tehran'});
export function trainingToday(){
  const p=Object.fromEntries(tehran.formatToParts(new Date()).map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day;
}
const format=(fmt,day)=>fmt.format(new Date(day+'T12:00:00Z'));
function monthLabel(day){
  const p=Object.fromEntries(monthFormat.formatToParts(new Date(day+'T12:00:00Z')).map(x=>[x.type,x.value]));
  return p.month+' '+p.year;
}
export function trainingBook({list,notes,select,el,btn,db,owner,category,host,strength=true}){
  let workouts=new Map(),report=null,activeDay=null,revision=0,problem='';
  const opened=new Set(),pending=new Set(),messages=new Map(),checked=new Map();
  async function fetchDay(day){
    if(!day||pending.has(day)||(workouts.has(day)&&Date.now()-(checked.get(day)||0)<15000))return;
    if(!navigator.onLine){messages.set(day,'برای دریافت تمرین این روز به اینترنت وصل شو.');drawReport();return}
    pending.add(day);
    messages.set(day,'در حال دریافت تمرین همین روز از گارمین…');drawReport();
    try{
      const {data,error}=await db.functions.invoke('garmin-workouts',{body:{action:'sync_day',category,day}});
      if(error){const info=await error.context?.json?.().catch(()=>null);throw Error(info?.error||'دریافت از گارمین انجام نشد.')}
      messages.set(day,data.connected?'گارمین تمرین قدرتی برای این تاریخ برنگرداند.':'در «آنالیز ساعت»، اتصال گارمین را تنظیم کن.');
      checked.set(day,Date.now());
      if(data.connected&&host.isConnected)await refresh();
    }catch(e){messages.set(day,e.message)}finally{pending.delete(day);drawReport()}
  }
  function openDay(day){
    opened.add(monthLabel(day));
    const row=[...notes.values()].find(n=>n.note_date===day);
    return select(row?.id||null,false,day);
  }
  function rowButton(parent,row){btn(row.title||'بدون عنوان',parent,()=>select(row.id)).className='note-title'}
  function draw(){
    list.replaceChildren();
    const days=new Map([...workouts.keys()].map(day=>[day,[]])),undated=[];
    for(const n of notes.values()){
      if(!n.note_date){undated.push(n);continue}
      if(!days.has(n.note_date))days.set(n.note_date,[]);
      days.get(n.note_date).push(n);
    }
    let lastMonth=null,group;
    for(const day of [...days.keys()].sort().reverse()){
      const month=monthLabel(day);
      if(month!==lastMonth){
        group=el('details','',list);group.open=opened.has(month);el('summary','تمرین '+month,group);
        const current=group;group.ontoggle=()=>{if(current.isConnected){if(current.open)opened.add(month);else opened.delete(month)}};
        lastMonth=month;
      }
      const entries=days.get(day);
      if(entries.length<=1){
        const title=entries[0]?.title;
        const caption=!strength&&title&&title!=='بدون عنوان'?' · '+title:'';
        btn(format(dayFormat,day)+caption,group,()=>openDay(day)).className='note-title';
      }
      else {const more=el('details','',group);el('summary',format(dayFormat,day),more);for(const n of entries)rowButton(more,n)}
    }
    if(undated.length){
      const other=el('details','',list);other.open=opened.has('undated');el('summary','یادداشت‌های بدون تاریخ',other);
      other.ontoggle=()=>{if(other.isConnected){if(other.open)opened.add('undated');else opened.delete('undated')}};
      for(const n of undated)rowButton(other,n);
    }
  }
  function drawReport(){
    if(!report?.isConnected)return;
    report.replaceChildren();el('summary','آنالیز ساعت همین روز',report);
    const sessions=workouts.get(activeDay)||[];
    if(sessions.length)renderSessions(report,sessions,el);
    else el('p',problem||messages.get(activeDay)||(activeDay?'برای این روز تمرین قدرتی از گارمین ذخیره نشده است.':'ابتدا تاریخ یادداشت را انتخاب کن.'),report);
  }
  async function refresh(){
    const current=++revision,all=new Map();
    try{
      for(let start=0;;start+=200){
        const {data,error}=await db.from('life_garmin_workouts').select('workout_day,summary,activity_id').eq('user_id',owner).eq('category_id',category).eq('summary->>activityType','strength_training').order('workout_day').order('activity_id').range(start,start+199);
        if(error)throw error;
        for(const row of data){if(!all.has(row.workout_day))all.set(row.workout_day,[]);all.get(row.workout_day).push(row.summary)}
        if(data.length<200)break;
      }
      if(current!==revision)return;workouts=all;problem='';
    }catch{if(current!==revision)return;problem='خواندن گزارش ساعت ممکن نشد. دوباره از بخش آنالیز ساعت همگام کن.'}
    draw();drawReport();
  }
  if(!strength)return {draw,openDay,refresh:draw,changeDay(day){if(day)opened.add(monthLabel(day))}};
  host.addEventListener('strength-sync',refresh);
  void fetchDay(trainingToday());
  return {draw,openDay,refresh,report(parent,day){activeDay=day;report=el('details','',parent);report.className='training-report';report.open=!!day;drawReport();void fetchDay(day)},changeDay(day){activeDay=day;if(report)report.open=!!day;drawReport();void fetchDay(day)}};
}
