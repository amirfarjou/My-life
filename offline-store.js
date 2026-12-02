let opening;
function storage(){
  if(!opening)opening=new Promise((resolve,reject)=>{
    const req=indexedDB.open('my-life-offline-v1',1);
    req.onupgradeneeded=()=>{
      const db=req.result;
      db.createObjectStore('snapshots');
      const items=db.createObjectStore('items',{keyPath:'id'});
      items.createIndex('owner','owner');
    };
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>{opening=null;reject(req.error)};
  });
  return opening;
}
async function run(store,mode,operation){
  const db=await storage();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(store,mode),req=operation(tx.objectStore(store));
    tx.oncomplete=()=>resolve(req.result);
    tx.onerror=tx.onabort=()=>reject(tx.error||new Error('ذخیره روی دستگاه ممکن نشد.'));
  });
}
export const snapshot=(owner,key,value)=>run('snapshots','readwrite',s=>s.put(value,[owner,key]));
export const readSnapshot=(owner,key)=>run('snapshots','readonly',s=>s.get([owner,key]));
export const localItems=owner=>run('items','readonly',s=>s.index('owner').getAll(owner));
export const putItem=item=>run('items','readwrite',s=>s.put(item));
const removeItem=id=>run('items','readwrite',s=>s.delete(id));
export const activeKey='life-offline-active-user';
const targets={note:'life_goals',daily:'life_daily',money:'life_money_entries'};
export async function uploadItems(db,owner){
  let count=0,failed=0;
  for(const item of await localItems(owner)){
    if(item.state!=='queued')continue;
    if(localStorage.getItem(activeKey)!==owner)break;
    const table=targets[item.kind];
    if(!table||item.row?.user_id!==owner||item.row?.id!==item.id){failed++;continue}
    const {error}=await db.from(table).upsert(item.row,{onConflict:'id',ignoreDuplicates:true});
    if(error){failed++;continue}
    // Check ownership and acceptance before discarding the local copy, including after an interrupted response.
    const check=await db.from(table).select('id').eq('id',item.id).eq('user_id',owner).maybeSingle();
    if(check.error||!check.data){failed++;continue}
    await removeItem(item.id);count++;
  }
  return {count,failed};
}
