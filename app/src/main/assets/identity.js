(() => { if(location.origin !== 'https://emis.unrwa.org') return; const token = {}; window.__smartEmisAndroidIdentityToken = token; window.__smartEmisAndroidIdentity = {state:'pending'};
var smartEmisIdentity = globalThis.smartEmisIdentity || (() => {
  const origin = 'https://emis.unrwa.org';
  const accountPage = new URL('/Staff/Home/ManagementMSAccounts', origin);
  const emailSelector = 'input[type="text"][name="email"][readonly]';

  function isAccountPage(url) {
    return url.origin === origin &&
      url.pathname.toLowerCase() === accountPage.pathname.toLowerCase();
  }

  function readEmail(root) {
    const fields = root.querySelectorAll(emailSelector);
    if (fields.length !== 1) {
      throw new Error('تعذر تحديد حقل بريد الحساب المفتوح في EMIS.');
    }

    const email = fields[0].value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('بريد الحساب المفتوح في EMIS مفقود أو غير صالح.');
    }
    return email;
  }

  async function readCurrentEmail() {
    if (isAccountPage(location)) return readEmail(document);

    const response = await fetch(accountPage, {
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: (() => { const c = new AbortController(); setTimeout(() => c.abort(), 8000); return c.signal; })()
    }).catch(() => {
      throw new Error('تعذر فتح صفحة حساب مايكروسوفت 365 في EMIS.');
    });
    if (!response.ok || !isAccountPage(new URL(response.url))) {
      throw new Error('تعذر فتح صفحة حساب مايكروسوفت 365 في EMIS.');
    }

    // A template keeps the fetched page inert while we read the account field.
    const page = document.createElement('template');
    page.innerHTML = await response.text();
    return readEmail(page.content);
  }

  return { readCurrentEmail };
})();

const name = () => (document.querySelector('.profile-data-name')?.textContent || '').replace(/\s+/g,' ').trim();
smartEmisIdentity.readCurrentEmail().then(email => { if(window.__smartEmisAndroidIdentityToken === token) window.__smartEmisAndroidIdentity = {state:'done',name:name(),email}; }).catch(() => { if(window.__smartEmisAndroidIdentityToken === token) window.__smartEmisAndroidIdentity = {state:'done',name:name(),email:''}; }); })();