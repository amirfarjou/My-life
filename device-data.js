const keys={
  life_categories:['id'],life_goals:['id'],life_daily:['id'],life_daily_folders:['plan_type','name'],
  life_leitner_cards:['id'],life_work_books:['id'],life_work_categories:['book_id','name'],
  life_money_categories:['name'],life_money_entries:['id'],life_garmin_workouts:['activity_id'],life_links:['id']
};
const tables=Object.keys(keys);
function canonical(v){
  if(v==null)return null;
  if(Array.isArray(v))return v.map(canonical);
  if(typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
  return v;
}
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const val=(r,k)=>k.includes('->>')?r[k.split('->>')[0]]?.[k.split('->>')[1]]:r[k];
const result=data=>({data,error:null});
const failure=e=>({data:null,error:{message:e.message||String(e)}});
const ownerKey='life-offline-active-user';
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function plusDays(n){const d=new Date(today()+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
let opening;
function storage(){
  if(!opening)opening=new Promise((resolve,reject)=>{
    const req=indexedDB.open('my-life-device-data',1);
    req.onupgradeneeded=()=>{
      for(const name of ['mirror','files','jobs'])req.result.createObjectStore(name);
      const queue=req.result.createObjectStore('queue',{keyPath:'seq',autoIncrement:true});
      queue.createIndex('owner','owner');
    };
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>{opening=null;reject(req.error)};
  });
  return opening;
}
const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
async function transaction(stores,mode,fn){
  const db=await storage(),tx=db.transaction(stores,mode);
  const done=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error||Error('خطای حافظهٔ دستگاه'))});
  try{const value=await fn(k=>tx.objectStore(k));await done;return value}
  catch(e){try{tx.abort()}catch{}await done.catch(()=>{});throw e}
}
const read=(table,key)=>transaction([table],'readonly',s=>req(s(table).get(key)));
const write=(table,key,value)=>transaction([table],'readwrite',s=>req(s(table).put(value,key)));
const matches=(row,filters)=>filters.every(([op,key,v])=>{
  const a=val(row,key);
  switch(op){case 'eq':case 'is':return same(a,v);case 'not':return !same(a,v);case 'in':return v.includes(a);case 'gte':return a>=v;case 'lte':return a<=v;default:throw Error('فیلتر پشتیبانی نمی‌شود')}
});
function defaults(tab){
  const stamp=new Date().toISOString();
  switch(tab){
    case 'life_leitner_cards':return {stage:1,revision:0,due_on:plusDays(1),archived_at:null,created_at:stamp};
    case 'life_money_entries':return {created_at:stamp,updated_at:stamp,posted:false,description:'',category:'',book_id:null};
    case 'life_daily':case 'life_goals':return {created_at:stamp,updated_at:stamp,deleted_at:null};
    default:return {};
  }
}
function queryBuilder(execute){
  const spec={filters:[],orders:[],fields:'*',op:'select'};
  const b={select(f='*'){spec.fields=f;return b},order(k,opts={}){spec.orders.push([k,opts.ascending!==false]);return b},
    range(a,z){spec.range=[a,z];return b},limit(n){spec.range=[0,n-1];return b},
    single(){spec.one=true;return b},maybeSingle(){spec.maybe=true;return b},
    then(ok,bad){return execute(spec).then(ok,bad)}};
  for(const op of ['insert','upsert','update'])b[op]=(data,options={})=>{Object.assign(spec,{op,data,options});return b};
  for(const op of ['eq','is','in','gte','lte'])b[op]=(k,v)=>{spec.filters.push([op,k,v]);return b};
  b.not=(k,op,v)=>{if(op!=='is')throw Error('فیلتر نامعتبر');spec.filters.push(['not',k,v]);return b};
  return b;
}
export function deviceData(remote,notify){
  let owner=null,working=false,pulling=null,lastPull=0,started=false,offlineFailure=false,conflict=null;
  const localOnly=()=>!navigator.onLine||offlineFailure;
  const authorized=user=>owner===user&&localStorage.getItem(ownerKey)===user;
  const waiting=user=>transaction(['queue'],'readonly',s=>req(s('queue').index('owner').getAllKeys(user)));
  // Garmin rows are read-only on the device. Serialize snapshots so an older
  // background request cannot overwrite a just-completed watch import.
  let workoutRead=Promise.resolve();
  function refreshWorkouts(user){
    const read=workoutRead.then(async()=>{
      if(!authorized(user)||!navigator.onLine)return;
      const rows=[];
      for(let offset=0;;offset+=100){
        const {data,error}=await remote.from('life_garmin_workouts').select('*').eq('user_id',user)
          .order('category_id').order('activity_id').range(offset,offset+99);
        if(error)throw Error('به‌روزرسانی فهرست تمرین‌های ساعت ممکن نشد.');
        rows.push(...data);if(data.length<100)break;
      }
      if(authorized(user))await write('mirror',[user,'life_garmin_workouts'],rows);
    });
    workoutRead=read.catch(()=>{});
    return read;
  }
  const tableReads=new Map();
  function readTable(user,tab){
    const key=user+':'+tab;
    if(!tableReads.has(key))tableReads.set(key,readRows(user,tab).finally(()=>tableReads.delete(key)));
    return tableReads.get(key);
  }
  async function readRows(user,tab){
      if(!authorized(user)||!navigator.onLine)return;
      const stamp=await read('mirror',[user,'$writes'])||0;
      const all=[];
      for(let offset=0;;offset+=100){
        let q=remote.from(tab).select('*').eq('user_id',user);
        for(const key of keys[tab])q=q.order(key);
        const {data,error}=await q.range(offset,offset+99);
        if(error)throw Error(error.message);
        all.push(...data);if(data.length<100)break;
      }
      // A write or replay during the fetch must not be erased by the older response.
      await transaction(['queue','mirror'],'readwrite',async s=>{
        if(!authorized(user))return;
        if(stamp!==(await req(s('mirror').get([user,'$writes']))||0))return;
        const watchDaily=tab==='life_daily'||tab==='life_daily_folders';
        const queue=s('queue').index('owner');
        const queued=await req(queue.count(user))?await req(queue.getAll(user)):[];
        const identity=r=>JSON.stringify(keys[tab].map(k=>r[k]));
        const dirty=new Set(queued.filter(entry=>entry.tab===tab).map(entry=>identity(entry.identity)));
        const old=(watchDaily||dirty.size)?await req(s('mirror').get([user,tab])):null;
        const rows=dirty.size?all.filter(row=>!dirty.has(identity(row))).concat((old||[]).filter(row=>dirty.has(identity(row)))):all;
        if(old&&watchDaily&&JSON.stringify(old)===JSON.stringify(rows))return;
        await req(s('mirror').put(rows,[user,tab]));
        return true;
      }).then(changed=>{if(changed&&authorized(user)){if(tab==='life_money_entries')window.dispatchEvent(new Event('life-money-refreshed'));if(tab==='life_daily'||tab==='life_daily_folders')window.dispatchEvent(new Event('life-daily-refreshed'))}});
  }
  async function pull(user){
    for(const tab of tables){
      if(tab==='life_garmin_workouts')await refreshWorkouts(user);
      else await readTable(user,tab);
    }
  }
  async function refresh(user){
    if(pulling)return pulling;

    pulling=pull(user).then(()=>{lastPull=Date.now()}).finally(()=>{pulling=null});
    return pulling;
  }
  async function execute(tab,spec){
    const user=owner;
    try{
      if(!authorized(user))throw Error('ورود به حساب لازم است.');
      const rows=await transaction(['mirror','queue'],spec.op==='select'?'readonly':'readwrite',async s=>{
        let all=await req(s('mirror').get([user,tab]));
        if(!all)throw Error('این بخش هنوز روی دستگاه آماده نشده است؛ یک‌بار با اینترنت وارد شو.');
        let found=all.filter(r=>matches(r,spec.filters));
        if(spec.op!=='select'){
          if(['life_garmin_workouts','life_links'].includes(tab))throw Error('این داده فقط خواندنی است.');
          if(spec.op==='update')found=found.map(old=>({...old,...spec.data}));
          else found=(Array.isArray(spec.data)?spec.data:[spec.data]).map(r=>({...r}));
          const changed=[];
          for(const input of found){
            if(input.user_id&&input.user_id!==user)throw Error('حساب نامعتبر است.');
            const data=spec.op==='update'?{...spec.data}:{...input,user_id:user};
            if(keys[tab][0]==='id'&&!input.id)input.id=data.id=crypto.randomUUID();
            const identity=Object.fromEntries(keys[tab].map(k=>[k,input[k]]));
            const i=all.findIndex(r=>keys[tab].every(k=>same(r[k],identity[k]))),old=all[i];
            if(old&&spec.op==='insert')throw Error('این مورد قبلاً ثبت شده است.');
            if(old&&spec.options?.ignoreDuplicates){changed.push(old);continue}
            const patch=old?Object.fromEntries(Object.entries(data).filter(([k,v])=>v!==undefined&&k!=='user_id'&&!keys[tab].includes(k)&&!same(old[k],v))):{...defaults(tab),...data};
            if(tab==='life_leitner_cards')delete patch.created_at;
            const next={...old,...patch,...identity,user_id:user};
            if(old)all[i]=next;else all.push(next);
            changed.push(next);
            if(!Object.keys(patch).length)continue;
            const before=old?Object.fromEntries(Object.keys(patch).map(k=>[k,old[k]??null])):null;
            await req(s('queue').add({owner:user,operation:crypto.randomUUID(),tab,identity,before,patch}));
          }
          await req(s('mirror').put(all,[user,tab]));await req(s('mirror').put((await req(s('mirror').get([user,'$writes']))||0)+1,[user,'$writes']));return changed;
        }
        found.sort((a,b)=>{for(const [k,asc] of spec.orders){const av=val(a,k),bv=val(b,k);if(av!==bv)return (av<bv?-1:1)*(asc?1:-1)}return 0});
        return spec.range?found.slice(spec.range[0],spec.range[1]+1):found;
      });
      if(spec.op!=='select'){notify('روی دستگاه ذخیره شد · در صف همگام‌سازی');void sync()}
      const data=spec.fields==='*'?rows:rows.map(r=>Object.fromEntries(spec.fields.split(',').map(k=>[k,r[k]])));
      if(spec.one||spec.maybe){if(data.length>1||(spec.one&&!data.length))throw Error('رکورد تغییر کرده است؛ صفحه را دوباره باز کن.');return result(data[0]||null)}
      return result(data);
    }catch(e){return failure(e)}
  }
  async function sync(){
    if(!owner||working||!started)return;
    if(navigator.locks?.request){
      return navigator.locks.request('life-device-send:'+owner,{ifAvailable:true},lock=>lock?sendPending():undefined);
    }
    return sendPending();
  }
  async function sendPending(){
    if(!owner||working||!started)return;
    const user=owner;
    if(!authorized(user))return;
    if(!navigator.onLine){notify('آفلاین · تغییرات روی دستگاه ذخیره می‌شوند');return}
    working=true;
    try{
      const session=await remote.auth.getSession();
      if(session.data?.session?.user.id!==user){notify('برای ارسال تغییرات، دوباره با همین حساب وارد شو.');return}
      for(;;){
        if(!authorized(user))return;
        const entry=await transaction(['queue'],'readonly',s=>req(s('queue').index('owner').get(user)));
        if(!entry)break;
        if(entry.file){
          const blob=await read('files',[user,entry.file]);
          if(!blob)throw Error('پیوست محلی در دسترس نیست.');
          const bucket=remote.storage.from('life-notes'),{error}=await bucket.upload(entry.file,blob,{contentType:entry.type,upsert:false});
          if(error){
            if(!/duplicate|already exists/i.test(error.message))throw error;
            const copy=await bucket.download(entry.file);
            if(copy.error||copy.data.size!==blob.size)throw Error('پیوست هم‌نام روی سرور متفاوت است.');
            const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer()))).join(',');
            if(await hash(copy.data)!==await hash(blob))throw Error('پیوست سرور متفاوت است.');
          }
        }else{
          const {error}=await remote.rpc('life_apply_device_change',{operation:entry.operation,tab:entry.tab,identity_fields:entry.identity,before_fields:entry.before,changes:entry.patch});
          if(error){
            if(error.message?.includes('در دستگاه دیگری تغییر کرده')){
              conflict=entry;window.dispatchEvent(new Event('life-sync-conflict'));
            }
            throw Error(error.message);
          }
        }
        await transaction(['queue','mirror'],'readwrite',async s=>{await req(s('queue').delete(entry.seq));await req(s('mirror').put((await req(s('mirror').get([user,'$writes']))||0)+1,[user,'$writes']))});
      }
      conflict=null;window.dispatchEvent(new Event('life-sync-conflict'));
      offlineFailure=false;
      if(Date.now()-lastPull>90000)await refresh(user);
      if(authorized(user))notify('متصل · تغییرات محلی همگام شد');
      if(authorized(user))await runJobs(user);
    }catch(e){offlineFailure=/fetch|network|offline/i.test(e.message);notify('صف روی دستگاه محفوظ است · '+e.message)}
    finally{working=false}
  }
  async function attach(user,online){
    owner=user;localStorage.setItem(ownerKey,user);
    const prepared=(await Promise.all(tables.map(t=>read('mirror',[user,t])))).every(Boolean);
    if(!prepared&&online){notify('در حال آماده‌سازی داده‌های همین حساب…');await refresh(user)}
    started=true;void sync();
  }
  function bucket(){
    const cloud=remote.storage.from('life-notes');
    return {
      async upload(path,blob,options={}){
        const user=owner;
        if(!authorized(user)||!path.startsWith(user+'/'))return failure(Error('نشانی پیوست نامعتبر است.'));
        if(options.upsert===false&&!localOnly())return cloud.upload(path,blob,options);
        try{
          await transaction(['files','queue'],'readwrite',async s=>{await req(s('files').put(blob,[user,path]));await req(s('queue').add({owner:user,file:path,type:options.contentType||blob.type}))});
          void sync();return result({path});
        }catch(e){return failure(e)}
      },
      async download(path){
        const user=owner;if(!authorized(user)||!path.startsWith(user+'/'))return failure(Error('فایل در دسترس نیست.'));
        const local=await read('files',[user,path]);if(local)return result(local);
        if(!navigator.onLine)return failure(Error('این پیوست هنوز روی دستگاه دانلود نشده است.'));
        const response=await cloud.download(path);if(response.data)await write('files',[user,path],response.data);
        return response;
      },
      async createSignedUrl(path,duration,opts){
        const user=owner;if(!authorized(user)||!path.startsWith(user+'/'))return failure(Error('نشانی پیوست نامعتبر است.'));
        const local=await read('files',[user,path]);
        if(local)return result({signedUrl:URL.createObjectURL(local)});
        if(!navigator.onLine)return failure(Error('این فایل را یک‌بار با اینترنت باز کن.'));
        const response=await cloud.createSignedUrl(path,duration,opts);
        if(response.data&&authorized(user))void this.download(path).catch(()=>{});
        return response;
      }
    };
  }
  async function jobKey(fields){return [owner,fields.noteId,fields.path,fields.kind]}
  const jobs={
    async get(fields){return read('jobs',await jobKey(fields))},
    async queue(fields){await write('jobs',await jobKey(fields),{owner,fields,state:'waiting'});notify('تبدیل صدا در صف اتصال قرار گرفت');void sync()},
    async clear(fields){await transaction(['jobs'],'readwrite',s=>req(s('jobs').delete([owner,fields.noteId,fields.path,fields.kind])))}
  };
  async function runJobs(user){
    const all=await transaction(['jobs'],'readonly',s=>req(s('jobs').getAll()));
    for(const j of all.filter(x=>x.owner===user&&x.state==='waiting')){
      if(!authorized(user))return;
      if(j.type==='garmin'){
        const {error}=await remote.functions.invoke('garmin-workouts',{body:j.body});
        if(error)throw Error('دریافت از گارمین در صف است؛ اتصال ساعت را بررسی کن.');
        await refreshWorkouts(user);
        if(authorized(user))window.dispatchEvent(new Event('life-garmin-ready'));
        await transaction(['jobs'],'readwrite',s=>req(s('jobs').delete([user,'garmin',j.body.category,j.body.month||''])));
        lastPull=0;continue;
      }
      const key=[user,j.fields.noteId,j.fields.path,j.fields.kind];
      try{
        const {convertAudio}=await import('./meeting-minutes.js?v=device');
        const text=await convertAudio(db,j.fields,()=>{});
        await write('jobs',key,{...j,state:'done',text});
      }catch(e){if(!navigator.onLine)return;await write('jobs',key,{...j,state:'error',message:e.message})}
      window.dispatchEvent(new Event('life-audio-ready'));
    }
  }
  const db={
    get auth(){return remote.auth},get supabaseUrl(){return remote.supabaseUrl},functions:{async invoke(name,options){
      if(name==='garmin-workouts'&&localOnly()&&options?.body?.action==='sync'){
        const body=options.body;
        await write('jobs',[owner,'garmin',body.category,body.month||''],{owner,state:'waiting',type:'garmin',body});
        return result({queued:true});
      }
      const user=owner;
      let response=await remote.functions.invoke(name,options);
      if(name==='garmin-workouts'&&options?.body?.action==='sync_day'&&response.error?.context?.status===502){
        const detail=await response.error.context.clone().json().catch(()=>null);
        if(detail?.code==='garmin_unavailable'&&authorized(user))
          response=await remote.functions.invoke(name,{...options,region:'eu-north-1'});
      }
      if(name==='garmin-workouts'&&response.data?.connected&&!response.error)await refreshWorkouts(user);
      return response;
    }},
    async refreshSection(section){
      const user=owner;
      if(!navigator.onLine||!authorized(user))return;
      const tabs=section==='daily'?['life_daily','life_daily_folders']:['life_money_entries','life_work_books','life_money_categories','life_work_categories'];
      await Promise.all(tabs.map(tab=>readTable(user,tab)));
    },
    async refreshFromServer(){
      if(navigator.onLine){lastPull=0;await sync();if(pulling)await pulling;}
    },
    storage:{from:name=>name==='life-notes'?bucket():remote.storage.from(name)},audioJobs:jobs,
    from(tab){return tables.includes(tab)?queryBuilder(spec=>execute(tab,spec)):remote.from(tab)},
    async rpc(name,args){
      if(name==='life_review_leitner'){
        const {data:r,error}=await db.from('life_leitner_cards').select('*').eq('id',args.card).single();
        if(error||r.revision!==args.expected||!r.due_on||r.due_on>today())return failure(Error('این کارت در موعد مرور نیست.'));
        const stage=args.correct?Math.min(r.stage+1,5):1,archive=args.correct&&r.stage===5;
        return db.from('life_leitner_cards').update({stage,revision:r.revision+1,due_on:archive?null:plusDays([1,2,4,8,16][stage-1]),archived_at:archive?new Date().toISOString():null}).eq('id',r.id).eq('revision',args.expected).select('*').single();
      }
      if(name==='life_backup_snapshot'&&localOnly()){
        const rows={};
        for(const tab of ['life_categories','life_goals','life_daily','life_daily_folders','life_links','life_leitner_cards','life_garmin_workouts']){
          rows[tab]=await read('mirror',[owner,tab]);
          if(!rows[tab])return failure(Error('آماده‌سازی داده‌های دستگاه کامل نشده است.'));
        }
        return result(rows);
      }
      if(localOnly())return failure(Error('این عملیات به اتصال سرور نیاز دارد.'));
      if((await waiting(owner)).length){await sync();if((await waiting(owner)).length)return failure(Error('ابتدا همگام‌سازی تغییرات دستگاه انجام شود.'))}
      return remote.rpc(name,args);
    }
  };
  addEventListener('online',()=>{lastPull=0;void sync()});addEventListener('offline',()=>void sync());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void sync()});
  setInterval(()=>{if(!document.hidden)void sync()},15000);
  async function resolveConflict(){
    const entry=conflict;if(!entry||!authorized(entry.owner)||working)return;
    let query=remote.from(entry.tab).select('*').eq('user_id',owner);
    for(const [key,value] of Object.entries(entry.identity))query=query.eq(key,value);
    const {data:row,error}=await query.maybeSingle();
    if(error||!row||row.deleted_at)throw Error('رکورد اصلی در دسترس نیست. تغییرات روی دستگاه محفوظ است.');
    const readable=v=>typeof v==='string'?v.slice(0,120):typeof v==='object'?'[داده]':String(v??'');
    const changed=Object.keys(entry.patch).filter(k=>!same(row[k],entry.before?.[k])&&!same(row[k],entry.patch[k]));
    const lines=changed.map(k=>k+' · روی سرور: '+readable(row[k])+' · روی دستگاه: '+readable(entry.patch[k]));
    if(!confirm('ویرایش هم‌زمان در دو دستگاه. تغییرات همین دستگاه برای فیلدهای زیر روی سرور ثبت شود؟\n'+lines.join('\n')))return;
    await transaction(['queue'],'readwrite',async s=>{
      const current=await req(s('queue').get(entry.seq));
      if(!current||current.operation!==entry.operation)return;
      current.before=Object.fromEntries(Object.keys(current.patch).map(k=>[k,row[k]??null]));
      await req(s('queue').put(current));
    });
    conflict=null;window.dispatchEvent(new Event('life-sync-conflict'));await sync();
  }
  window.addEventListener('storage',e=>{if(owner&&e.key===ownerKey&&e.newValue!==owner)location.reload()});
  return {db,attach,sync,resolveConflict,hasConflict:()=>!!conflict};
}
