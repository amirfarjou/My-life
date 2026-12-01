export function addMinutesControl(line, noteId, path, db, append) {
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
    button.onclick = async () => {
      if (button.disabled) return;
      button.disabled = true;
      panel.textContent = 'در حال تهیهٔ '+label+'…';
      try {
        const {data,error} = await db.functions.invoke('meeting-minutes',{body:{noteId,path,kind,provider:'hibana'}});
        if (error) {
          const detail = await error.context?.json?.().catch(()=>null);
          throw Error(detail?.error || 'تبدیل انجام نشد. اتصال اینترنت را بررسی کنید.');
        }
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
