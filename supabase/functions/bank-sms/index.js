Deno.serve(async req => {
  const respond = (status,message) => new Response(message,{status,headers:{'Cache-Control':'no-store'}});
  if(req.method!=='POST') return respond(405,'POST required');
  const key=req.headers.get('X-Device-Key') || '';
  if(!/^[a-f0-9]{64}$/.test(key)) return respond(401,'Invalid device');
  const reader=req.body?.getReader();
  if(!reader) return respond(400,'Missing message');
  try {
    let length=0;
    const chunks=[];
    for(;;){
      const {value,done}=await reader.read();
      if(done) break;
      length+=value.byteLength;
      if(length>16384){await reader.cancel();return respond(413,'Message too long')}
      chunks.push(value);
    }
    const message=await new Blob(chunks).text();
    const anon=Deno.env.get('SUPABASE_ANON_KEY');
    const rpc=await fetch(Deno.env.get('SUPABASE_URL')+'/rest/v1/rpc/life_receive_bank_sms',{
      method:'POST',headers:{apikey:anon,Authorization:'Bearer '+anon,'Content-Type':'application/json'},
      body:JSON.stringify({device_key:key,message})
    });
    if(!rpc.ok){
      const error=await rpc.json().catch(()=>({}));
      return error.message==='Invalid device'?respond(401,'Invalid device'):respond(503,'Try again');
    }
    return respond(200,await rpc.json());
  } catch {return respond(503,'Try again')}
});
