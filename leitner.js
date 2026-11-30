const intervals=[1,2,4,8,16];
const number=n=>n.toLocaleString('fa-IR');
const displayDate=d=>new Date(d+'T12:00:00Z').toLocaleDateString('fa-IR',{dateStyle:'long',timeZone:'Asia/Tehran'});
const dayFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'});
const today=()=>dayFormat.format(new Date());

export function practiceTools({db,q,el,btn,user,cats,pathName,show,view,back,heading,status,url}){
  let active=null, refreshDue=null;
  async function rows(query){
    const all=[];
    for(let start=0;;start+=200){
      const page=await q(query().order('id').range(start,start+199));
      all.push(...page);if(page.length<200)return all;
    }
  }
  function screen(c,name,onBack){
    const area=el('section');view().replaceChildren(area);
    heading().textContent=pathName(c)+' ← '+name;
    back().hidden=false;active={area,onBack};return area;
  }
  function goBack(){
    if(!active?.area.isConnected)return false;
    active.onBack();return true;
  }
  function eligible(c){
    if(!c?.parent_id||c.name.trim().replace(/ي/g,'ی')!=='تمرین')return false;
    const seen=new Set();
    while(c.parent_id){
      if(seen.has(c.id))return false;
      seen.add(c.id);c=cats().find(parent=>parent.id===c.parent_id);
      if(!c)return false;
    }
    return ['هنر','ورزش','علم'].includes(c.name.trim().replace(/(?: \(بازیابی\))+$/,''));
  }
  function folderButton(c,parent){
    if(eligible(c))btn('لایتنر',parent,()=>deck(c));
  }
  function deck(c){
    if(!eligible(c))return;
    const area=screen(c,'لایتنر',()=>show(c));
    el('p','مرور پس از ۱، ۲، ۴، ۸ و ۱۶ روز. پاسخ نادرست، کارت را به مرحله اول برمی‌گرداند.',area);
    const create=el('details','',area);el('summary','افزودن کارت',create);
    const prompt=el('textarea','',create);prompt.placeholder='سؤال یا تمرینی که باید انجام بدهی';prompt.maxLength=4000;
    const answer=el('textarea','',create);answer.placeholder='پاسخ یا معیار انجام درست (اختیاری)';answer.maxLength=8000;
    let newId=crypto.randomUUID(), generation=0;
    const save=btn('ثبت کارت',create,async()=>{
      if(!prompt.value.trim()){prompt.focus();return}
      save.disabled=true;prompt.disabled=answer.disabled=true;
      try{
        await q(db.from('life_leitner_cards').upsert({id:newId,user_id:user().id,category_id:c.id,prompt:prompt.value.trim(),answer:answer.value.trim()},{onConflict:'id',ignoreDuplicates:true}));
        newId=crypto.randomUUID();prompt.value=answer.value='';create.open=false;await draw();
      }finally{save.disabled=prompt.disabled=answer.disabled=false}
    });
    const calendarPanel=el('details','',area);el('summary','یادآوری این شاخه در تقویم',calendarPanel);
    el('p','برای یادآوری ساعت ۹ صبح، تقویم این شاخه را مشترک شوید و اعلان تقویم را فعال کنید. لینک خصوصی فقط نام شاخه و روزهای مرور را نشان می‌دهد.',calendarPanel);
    const links=el('div','',calendarPanel);
    function displayLink(token){
      links.replaceChildren();
      const address=url+'/functions/v1/leitner-calendar/'+token+'.ics';
      const link=el('a','اشتراک در تقویم دستگاه',links);link.href=address.replace(/^https:/,'webcal:');
      btn('کپی لینک تقویم',links,async()=>{await navigator.clipboard.writeText(address);status('لینک تقویم کپی شد')});
      btn('غیرفعال کردن لینک',links,async()=>{await q(db.from('life_leitner_calendars').delete().eq('category_id',c.id).eq('user_id',user().id));links.replaceChildren();status('لینک تقویم غیرفعال شد')});
    }
    const setup=btn('نمایش لینک اشتراک',calendarPanel,async()=>{
      setup.disabled=true;
      try{
        await q(db.from('life_leitner_calendars').upsert({category_id:c.id,user_id:user().id},{onConflict:'category_id',ignoreDuplicates:true}));
        const row=await q(db.from('life_leitner_calendars').select('token').eq('category_id',c.id).eq('user_id',user().id).single());
        displayLink(row.token);
      }finally{setup.disabled=false}
    });
    const list=el('div','',area);
    async function draw(){
      const version=++generation;
      const cards=await rows(()=>db.from('life_leitner_cards').select('id,prompt,answer,stage,due_on,archived_at,revision').eq('category_id',c.id).eq('user_id',user().id));
      if(!area.isConnected||version!==generation)return;
      list.replaceChildren();const day=today();
      cards.sort((a,b)=>(a.due_on||'').localeCompare(b.due_on||''));
      const due=cards.filter(r=>r.due_on&&r.due_on<=day),archive=cards.filter(r=>r.archived_at);
      el('h3','نوبت مرور · '+number(due.length),list);
      if(!due.length)el('p','برای امروز کارتی در نوبت مرور نیست.',list);
      function card(row,parent){
        const box=el('article','',parent);el('strong',row.prompt,box);
        if(row.due_on)el('p','مرحله '+number(row.stage)+' · فاصله '+number(intervals[row.stage-1])+' روز · موعد '+displayDate(row.due_on),box);
        if(row.answer){const details=el('details','',box);el('summary','نمایش پاسخ یا معیار تمرین',details);el('p',row.answer,details)}
        return box;
      }
      for(const row of due){
        const box=card(row,list),actions=el('fieldset','',box);
        async function review(correct){
          if(actions.disabled)return;
          actions.disabled=true;
          try{await q(db.rpc('life_review_leitner',{card:row.id,expected:row.revision,correct}));}
          finally{try{await draw()}finally{actions.disabled=false}}
        }
        btn('درست بود / صحیح انجام دادم',actions,()=>review(true));btn('نیاز به تمرین دوباره',actions,()=>review(false));
      }
      const boxes=intervals.map((days,index)=>['خانهٔ '+number(index+1)+' · '+number(days)+' روز',cards.filter(row=>row.due_on&&row.stage===index+1)]);
      for(const [label,items] of [...boxes,['آرشیو',archive]]){
        const section=el('details','',list);el('summary',label+' · '+number(items.length),section);
        for(const row of items)card(row,section);
      }
    }
    active.refresh=draw;draw().catch(e=>status(e.message));
  }
  function home(parent){
    const area=el('div','',parent);
    let generation=0;
    async function draw(){
      if(!area.isConnected)return;
      const version=++generation;
      const due=await rows(()=>db.from('life_leitner_cards').select('id,category_id').eq('user_id',user().id).lte('due_on',today()));
      if(!area.isConnected||version!==generation)return;
      area.replaceChildren();const counts=new Map();
      for(const r of due)counts.set(r.category_id,(counts.get(r.category_id)||0)+1);
      for(const c of cats())if(counts.has(c.id)&&eligible(c))btn('مرور امروز · '+pathName(c)+' · '+number(counts.get(c.id))+' کارت',area,()=>deck(c));
    }
    refreshDue=()=>draw().catch(e=>status(e.message));refreshDue();
  }
  function refresh(){if(document.hidden)return;if(active?.area.isConnected)active.refresh?.().catch(e=>status(e.message));else refreshDue?.()}
  let lastDay=today();
  setInterval(()=>{const day=today();if(day!==lastDay){lastDay=day;refresh()}},60000);
  document.addEventListener('visibilitychange',refresh);
  return {folderButton,home,goBack};
}
