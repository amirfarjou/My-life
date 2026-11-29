export function addMinutesControl(line, noteId, path, db, append) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'تبدیل به صورت‌جلسه با هیبانا';
  button.title = 'ارسال همین ویس به هیبانا (مدل Gemini) برای تهیه پیش‌نویس';
  const panel = document.createElement('div');
  panel.setAttribute('aria-live','polite');
  const notice = document.createElement('small');
  notice.textContent = 'با زدن دکمه، همین ویس برای پردازش با مدل Gemini از طریق هیبانا ارسال می‌شود.';
  line.append(notice,button,panel);
  button.onclick = async () => {
    if (button.disabled) return;
    button.disabled = true;
    panel.textContent = 'در حال تبدیل ویس به صورت‌جلسه…';
    try {
      const {data,error} = await db.functions.invoke('meeting-minutes',{body:{noteId,path,provider:'hibana'}});
      if (error) {
        const detail = await error.context?.json?.().catch(()=>null);
        throw Error(detail?.error || 'تبدیل انجام نشد. اتصال اینترنت را بررسی کنید.');
      }
      if (!data?.minutes) throw Error('پیش‌نویس دریافت نشد.');
      panel.textContent = 'پیش‌نویس قابل ویرایش';
      const draft = document.createElement('textarea');
      draft.value = data.minutes;
      draft.rows = 12;
      draft.setAttribute('aria-label','پیش‌نویس صورت‌جلسه');
      const save = document.createElement('button'), cancel = document.createElement('button');
      save.type = cancel.type = 'button';
      save.textContent = 'افزودن به متن یادداشت'; cancel.textContent = 'لغو';
      save.onclick = () => {
        if (!draft.value.trim()) { draft.focus(); return; }
        append(draft.value.trim());
        panel.textContent = ''; button.disabled = false;
      };
      cancel.onclick = () => {panel.textContent = ''; button.disabled = false;};
      panel.append(draft,save,cancel);
    } catch (err) {
      panel.textContent = err.message; button.disabled = false;
    }
  };
}
