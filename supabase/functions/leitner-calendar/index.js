function escapeText(value) {
  return value.replace(/\\/g,'\\\\').replace(/[\r\n]+/g,' ').replace(/[,;]/g,'\\$&');
}
export function calendar(data,token) {
  const label=escapeText('مرور لایتنر · '+data.name);
  const stamp=new Date().toISOString().replace(/[-:]/g,'').split('.')[0]+'Z';
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//MY LIFE//Leitner//FA','CALSCALE:GREGORIAN','X-WR-CALNAME:'+label,'REFRESH-INTERVAL;VALUE=DURATION:PT1H'];
  for(const day of data.days){
    const date=day.replace(/-/g,'');
    lines.push('BEGIN:VEVENT','UID:'+token.slice(0,8)+'-'+date+'@mylife','DTSTAMP:'+stamp,
      'DTSTART:'+date+'T090000','DURATION:PT10M','SUMMARY:'+label,
      'BEGIN:VALARM','TRIGGER:PT0M','ACTION:DISPLAY','DESCRIPTION:'+label,'END:VALARM','END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n')+'\r\n';
}
export async function handle(req,env,request=fetch){
  const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'};
  if(!['GET','HEAD'].includes(req.method))return new Response(null,{status:405,headers});
  const token=new URL(req.url).pathname.split('/').pop().replace(/\.ics$/,'');
  if(!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(token))return new Response(null,{status:404,headers});
  const key=env('SUPABASE_SERVICE_ROLE_KEY');
  const result=await request(env('SUPABASE_URL')+'/rest/v1/rpc/life_leitner_calendar_dates',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({secret:token})});
  if(!result.ok)return new Response(null,{status:503,headers});
  const data=await result.json();
  if(!data)return new Response(null,{status:404,headers});
  return new Response(req.method==='HEAD'?null:calendar(data,token),{headers:{...headers,'Content-Type':'text/calendar; charset=utf-8'}});
}
if(typeof Deno!=='undefined')Deno.serve(req=>handle(req,name=>Deno.env.get(name)));
