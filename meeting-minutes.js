export function addMinutesControl(line, noteId, path, db, append, size = 0) {
  const notice = document.createElement('small');
  notice.textContent = 'با انتخاب هر تبدیل، همین فایل صوتی با مدل Gemini از طریق هیبانا پردازش می‌شود.';
  line.append(notice);
  for (const [kind,label] of [['minutes','صورت‌جلسه'],['studyNotes','جزوه']]) {
    addAction(kind,label);
  }
  function addAction(kind,label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'تبدیل به '+label;
    button.title = 'ارسال همین ویس به هیبانا (مدل Gemini) برای تهیه پیش‌نویس';
    const panel = document.createElement('div');
    panel.setAttribute('aria-live','polite');
    line.append(button,panel);
    let split = size > 25_000_000;
    const transcripts = [];
    let complete = false;
    async function invoke(body) {
      const {data,error} = await db.functions.invoke('meeting-minutes',{body});
      if (error) {
        const detail = await error.context?.json?.().catch(()=>null);
        const failure = new Error(detail?.error || 'تبدیل انجام نشد. اتصال اینترنت را بررسی کنید.');
        failure.status = error.context?.status;
        throw failure;
      }
      return data;
    }
    const fields = {noteId,path,kind,provider:'hibana'};
    async function convert() {
      if (!split) {
        try { return await invoke(fields); }
        catch (err) { if (err.status !== 413) throw err; split = true; }
      }
      if (!complete) {
        panel.textContent = 'در حال آماده‌سازی فایل صوتی بزرگ…';
        const {data:file,error} = await db.storage.from('life-notes').download(path);
        if (error) throw Error('دریافت فایل صوتی ممکن نشد. دوباره امتحان کنید.');
        const Context = window.OfflineAudioContext || window.webkitOfflineAudioContext;
        if (!Context) throw Error('این مرورگر آماده‌سازی فایل صوتی بزرگ را پشتیبانی نمی‌کند.');
        let audio;
        try {
          audio = await new Context(1,1,16000).decodeAudioData(await file.arrayBuffer());
        } catch { throw Error('مرورگر نتوانست فایل صوتی بزرگ را باز کند. قالب فایل و حافظهٔ دستگاه را بررسی کنید.'); }
        const frames = Math.min(3_900_000,Math.floor(audio.sampleRate * 240));
        const count = Math.ceil(audio.length / frames);
        while (transcripts.length < count) {
          const index = transcripts.length;
          panel.textContent = 'تبدیل بخش '+(index+1).toLocaleString('fa-IR')+' از '+count.toLocaleString('fa-IR');
          const body = new FormData();
          for (const [k,v] of Object.entries(fields)) body.append(k,v);
          body.append('audio',wavePart(audio,index*frames,frames),'part.wav');
          const data = await invoke(body);
          if (typeof data?.transcript !== 'string') throw Error('متن این بخش دریافت نشد.');
          transcripts.push(data.transcript);
        }
        complete = true;
      }
      panel.textContent = 'در حال تنظیم متن نهایی…';
      return invoke({...fields,action:'assemble',transcript:transcripts.join('\n')});
    }
    button.onclick = async () => {
      if (button.disabled) return;
      button.disabled = true;
      panel.textContent = 'در حال تهیهٔ '+label+'…';
      try {
        const data = await convert();
        if (!data?.[kind]) throw Error('پیش‌نویس دریافت نشد.');
        panel.textContent = 'پیش‌نویس قابل ویرایش';
        const draft = document.createElement('textarea');
        draft.value = data[kind];
        draft.rows = 12;
        draft.setAttribute('aria-label','پیش‌نویس '+label);
        const save = document.createElement('button'), cancel = document.createElement('button');
        save.type = cancel.type = 'button';
        save.textContent = 'افزودن به متن یادداشت'; cancel.textContent = 'لغو';
        save.onclick = () => {
          if (!draft.value.trim()) { draft.focus(); return; }
          append(draft.value.trim(),label);
          panel.textContent = ''; button.disabled = false;
        };
        cancel.onclick = () => {panel.textContent = ''; button.disabled = false;};
        panel.append(draft,save,cancel);
      } catch (err) {
        panel.textContent = err.message; button.disabled = false;
      }
    };
  }
}

function wavePart(audio,start,frames) {
  const count = Math.min(frames,audio.length-start);
  const buffer = new ArrayBuffer(44+count*2);
  const view = new DataView(buffer);
  const tag = (offset,text) => { for(let i=0;i<text.length;i++) view.setUint8(offset+i,text.charCodeAt(i)); };
  tag(0,'RIFF'); view.setUint32(4,36+count*2,true); tag(8,'WAVE'); tag(12,'fmt ');
  view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true);
  view.setUint32(24,audio.sampleRate,true); view.setUint32(28,audio.sampleRate*2,true);
  view.setUint16(32,2,true); view.setUint16(34,16,true); tag(36,'data'); view.setUint32(40,count*2,true);
  const channels = Array.from({length:audio.numberOfChannels},(_,ch)=>audio.getChannelData(ch));
  for (let i=0;i<count;i++) {
    let value = 0;
    for (const channel of channels) value += channel[start+i];
    value = Math.max(-1,Math.min(1,value/channels.length));
    view.setInt16(44+2*i,Math.round(value*(value<0?32768:32767)),true);
  }
  return new Blob([buffer],{type:'audio/wav'});
}
