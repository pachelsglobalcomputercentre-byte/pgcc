/* =========================================================
   PGCC INSTITUTE — SHARE A LINK
   PGCC_SHARE.open({ title, text, url }) shows a small panel with
   WhatsApp, Facebook, X, LinkedIn, Telegram, email and Copy link
   (plus the phone's own share menu where the browser has one).
   Anyone can use it; nothing is sent to the school's server.
   ========================================================= */
const PGCC_SHARE = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const enc = encodeURIComponent;
  let sheet, lastFocus;

  /** Copy text; true if it worked (also works where the Clipboard API is missing). */
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (err) { /* older browser: fall back */ }
    const t = document.createElement('textarea');
    t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;left:-9999px;top:0;';
    document.body.appendChild(t); t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
    t.remove();
    return ok;
  }

  function close() {
    if (!sheet) return;
    sheet.classList.remove('open');
    lastFocus?.focus?.({ preventScroll: true });
  }

  function open({ title = '', text = '', url = location.href }) {
    lastFocus = document.activeElement;
    if (!sheet) {
      sheet = document.createElement('div');
      sheet.className = 'share-overlay';
      sheet.addEventListener('click', e => { if (e.target === sheet || e.target.closest('[data-share-close]')) close(); });
      document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
      document.body.appendChild(sheet);
    }
    const message = text ? `${text} ${url}` : url;
    const links = [
      ['WhatsApp', 'bi-whatsapp', `https://wa.me/?text=${enc(message)}`],
      ['Facebook', 'bi-facebook', `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`],
      ['X', 'bi-twitter-x', `https://twitter.com/intent/tweet?text=${enc(text)}&url=${enc(url)}`],
      ['LinkedIn', 'bi-linkedin', `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}`],
      ['Telegram', 'bi-telegram', `https://t.me/share/url?url=${enc(url)}&text=${enc(text)}`],
      ['Email', 'bi-envelope', `mailto:?subject=${enc(title)}&body=${enc(message)}`]
    ];
    sheet.innerHTML = `
      <div class="share-box" role="dialog" aria-modal="true" aria-labelledby="shareTitle">
        <div class="flex justify-between items-center" style="gap:12px;margin-bottom:6px;">
          <h3 id="shareTitle" style="margin:0;font-size:18px;">Share</h3>
          <button type="button" class="icon-btn share-x" data-share-close aria-label="Close"><i class="bi bi-x-lg"></i></button>
        </div>
        ${title ? `<p class="muted" style="font-size:13.5px;margin:0 0 16px;">${esc(title)}</p>` : ''}
        <div class="share-grid">
          ${links.map(([name, icon, href]) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" data-share-close><i class="bi ${icon}"></i><span>${name}</span></a>`).join('')}
          ${navigator.share ? '<button type="button" data-share-native><i class="bi bi-three-dots"></i><span>More</span></button>' : ''}
        </div>
        <div class="share-copy">
          <input class="form-control" readonly value="${esc(url)}" aria-label="Link">
          <button type="button" class="btn btn-primary btn-sm" data-share-copy><i class="bi bi-link-45deg"></i> Copy link</button>
        </div>
      </div>`;
    const input = sheet.querySelector('input');
    input.addEventListener('focus', () => input.select());
    const copyBtn = sheet.querySelector('[data-share-copy]');
    copyBtn.addEventListener('click', async () => {
      const ok = await copy(url);
      copyBtn.innerHTML = ok ? '<i class="bi bi-check2"></i> Copied' : 'Select and copy the link';
      if (!ok) input.select();
    });
    sheet.querySelector('[data-share-native]')?.addEventListener('click', () => {
      navigator.share({ title, text, url }).then(close).catch(() => { /* cancelled */ });
    });
    sheet.classList.add('open');
    sheet.querySelector('[data-share-copy]').focus({ preventScroll: true });
  }

  return { open, close, copy };
})();
