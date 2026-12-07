const base='https://personal.connectapi.garmin.com';
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'apikey, authorization, content-type, x-client-info, x-region','Cache-Control':'no-store'};
function reply(data,status=200){return Response.json(data,{status,headers})}
function fail(status,message){throw Object.assign(new Error(message),{status})}
const cleanName=name=>String(name||'').normalize('NFKC').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]/g,'').replace(/(?:\(بازیابی\))+$/,'');
export function isTrainingPath(names){return names.map(cleanName).join('/')==='ورزش/بدنسازی/تمرین'}
export function summary(row){
  const id=String(row.activityId??''),start=row.startTimeLocal||'';
  if(!/^\d+$/.test(id)||!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(start))fail(502,'تاریخ یا شناسه یکی از تمرین‌ها معتبر نبود.');
  const data={activityType:row.activityType.typeKey,title:String(row.activityName||'تمرین'),time:start.slice(11,16)};
  for(const k of ['duration','calories','averageHR','maxHR','totalSets','totalReps','distance']){
    if(Number.isFinite(row[k])&&row[k]>=0)data[k]=row[k];
  }
  return {activity_id:id,workout_day:start.slice(0,10),summary:data};
}
export async function handle(req,env,request=fetch){
  if(req.method==='OPTIONS')return new Response(null,{headers});
  if(req.method!=='POST')return reply({},405);
  try{
    const db=env('SUPABASE_URL'),auth=req.headers.get('authorization');
    if(!/^Bearer \S+$/i.test(auth||''))fail(401,'دوباره وارد برنامه شو.');
    const userHeaders={apikey:env('SUPABASE_ANON_KEY'),Authorization:auth,'Content-Type':'application/json'};
    const session=await request(db+'/auth/v1/user',{headers:userHeaders});
    if(!session.ok)fail(401,'دوباره وارد برنامه شو.');
    const {id:owner}=await session.json();
    const {category,action,key,month,day}=await req.json();
    if(!/^[a-f\d-]{36}$/i.test(category)||!['sync','sync_day','connect','disconnect'].includes(action))fail(400,'درخواست نامعتبر است.');
    if(action==='sync_day'){
      const instant=typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)?new Date(day+'T12:00:00Z'):null;
      if(!instant||isNaN(instant)||instant.toISOString().slice(0,10)!==day||month)fail(400,'تاریخ تمرین معتبر نیست.');
    }
    let folder=category;const names=[];
    while(folder&&names.length<3){
      const query=new URLSearchParams({select:'name,parent_id',user_id:'eq.'+owner,id:'eq.'+folder,deleted_at:'is.null'});
      const result=await request(db+'/rest/v1/life_categories?'+query,{headers:userHeaders});
      if(!result.ok)fail(503,'خواندن مسیر پوشه ممکن نشد.');
      const [c]=await result.json();if(!c)fail(403,'پوشه در دسترس نیست.');
      names.unshift(c.name);folder=c.parent_id;
    }
    if(folder||!isTrainingPath(names))fail(403,'این بخش مخصوص یادداشت‌های تمرین بدنسازی است.');
    async function vault(operation,value=null){
      const admin=env('SUPABASE_SERVICE_ROLE_KEY');
      const r=await request(db+'/rest/v1/rpc/life_garmin_key',{method:'POST',headers:{apikey:admin,Authorization:'Bearer '+admin,'Content-Type':'application/json'},body:JSON.stringify({owner_id:owner,operation,value})});
      if(!r.ok)fail(503,'دسترسی به اتصال گارمین ممکن نشد.');
      return operation==='read'?r.json():null;
    }
    if(action==='disconnect'){await vault('remove');return reply({connected:false})}
    const personalKey=action==='connect'?String(key||'').trim():await vault('read');
    if(!personalKey)return reply({connected:false});
    if(personalKey.length>4096||/[\r\n]/.test(personalKey))fail(400,'کلید شخصی معتبر وارد کن.');
    async function garmin(path,options,raw=false){
      const r=await request(base+path,{...options,redirect:'error',signal:AbortSignal.timeout(20000)});
      if(r.status>=500)throw Object.assign(new Error('سرویس گارمین موقتاً پاسخ نداد.'),{status:502,code:'garmin_unavailable'});
      if(!r.ok)fail(502,r.status===401||r.status===403?'دسترسی گارمین تأیید نشد. کلید را بررسی یا جایگزین کن.':r.status===429?'تعداد درخواست‌ها زیاد است. کمی بعد دوباره امتحان کن.':'دریافت اطلاعات از گارمین انجام نشد.');
      return raw?(await r.text()).trim():r.json();
    }
    const token=await garmin('/personalapitoken-service/personal-api/personal-api-key/token',{method:'POST',headers:{Authorization:'ApiKey '+personalKey}},true);
    if(!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))fail(502,'گارمین اتصال را تأیید نکرد.');
    if(action==='connect')await vault('write',personalKey);
    const now=new Date(), end=now.toISOString().slice(0,10);
    let start=new Date(now.getTime()-30*86400000).toISOString().slice(0,10),until=new Date(now.getTime()+86400000).toISOString().slice(0,10);
    if(action==='sync_day'){start=day;until=day}
    else if(month){
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month>end.slice(0,7))fail(400,'ماه معتبر انتخاب کن.');
      start=month+'-01';const last=new Date(start+'T12:00:00Z');last.setUTCMonth(last.getUTCMonth()+1,0);until=last.toISOString().slice(0,10);
    }
    const activities=new Map(),seen=new Set();
    for(let offset=0;;offset+=99){
      const query=new URLSearchParams({activitySubType:'strength_training',startDate:start,endDate:until,start:String(offset),limit:'99'});
      const page=await garmin('/activitylist-service/activities/search/activities?'+query,{headers:{Authorization:'Bearer '+token}});
      if(!Array.isArray(page))fail(502,'پاسخ تمرین‌های گارمین معتبر نبود.');
      const before=seen.size;
      for(const raw of page){
        seen.add(raw.activityId);
        if(raw.activityType?.typeKey!=='strength_training')continue;
        const row=summary(raw);if(action==='sync_day'&&row.workout_day!==day)continue;
        activities.set(row.activity_id,{...row,category_id:category,user_id:owner})}
      if(page.length<99)break;
      if(seen.size===before)fail(502,'صفحه‌بندی گارمین کامل نشد.');
    }
    if(activities.size){
      const saved=await request(db+'/rest/v1/life_garmin_workouts?on_conflict=category_id,activity_id',{method:'POST',headers:{...userHeaders,Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify([...activities.values()])});
      if(!saved.ok)fail(503,'ذخیره تمرین‌ها انجام نشد؛ دوباره امتحان کن.');
    }
    return reply({connected:true,count:activities.size});
  }catch(e){return reply({code:e.code==='garmin_unavailable'?e.code:undefined,error:e.status?e.message:'ارتباط کامل نشد. دوباره امتحان کن.'},e.status||502)}
}
if(typeof Deno!=='undefined')Deno.serve(req=>handle(req,name=>Deno.env.get(name)));
