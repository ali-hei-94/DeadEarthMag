/*
 * The Subscribe form: an email address, the language (or languages) of the weekly PDF and a tick for the consent, sent to api/subscribe.php.
 * Nothing is sent until the visitor presses the button; the messages come from the page (i18n), in the page's language.
 */
interface Strings {
  invalid: string;
  needConsent: string;
  needLang: string;
  already: string;
  pendingWait: string;
  sending: string;
  success: string;
  error: string;
}

const PDF_LANGS = ['en', 'fa', 'ar'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** every subscribe form of the page (the box of the header, and the Subscribe page) */
export function initSubscribe() {
  document.querySelectorAll<HTMLElement>('[data-sub-root]').forEach(bind);
}

function bind(root: HTMLElement) {
  const form = root.querySelector<HTMLFormElement>('[data-sub-form]');
  if (!form) return;
  const S = JSON.parse(root.querySelector('[data-sub-strings]')!.textContent!) as Strings;
  const email = form.querySelector<HTMLInputElement>('[data-sub-email]')!;
  const consent = form.querySelector<HTMLInputElement>('[data-sub-consent]')!;
  const trap = form.querySelector<HTMLInputElement>('[data-sub-trap]')!;
  const submit = form.querySelector<HTMLButtonElement>('[data-sub-submit]')!;
  const fields = form.querySelector<HTMLElement>('[data-sub-fields]')!;
  const msg = form.querySelector<HTMLElement>('[data-sub-msg]')!;

  /* the languages the visitor chose for the PDF: one, two or all three (in the order en, fa, ar) */
  const pdfLangs = () => PDF_LANGS.filter((code) => form.querySelector<HTMLInputElement>(`input[name="pdfLang"][value="${code}"]`)?.checked);
  const say = (text: string, kind: 'info' | 'error' | 'ok' = 'info') => {
    msg.textContent = text;
    msg.dataset.kind = kind;
  };
  email.addEventListener('input', () => {
    email.removeAttribute('aria-invalid');
    if (msg.dataset.kind === 'error') say('');
  });
  consent.addEventListener('change', () => {
    if (msg.dataset.kind === 'error') say('');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const address = email.value.trim();
    if (!EMAIL.test(address) || address.length > 254) {
      email.setAttribute('aria-invalid', 'true');
      say(S.invalid, 'error');
      email.focus();
      return;
    }
    if (!pdfLangs().length) {
      say(S.needLang, 'error');
      return;
    }
    if (!consent.checked) {
      say(S.needConsent, 'error');
      consent.focus();
      return;
    }
    // a robot fills every field, including the one nobody can see: it is told "thank you" and nothing is sent
    if (trap.value) {
      fields.hidden = true;
      say(S.success, 'ok');
      return;
    }
    submit.disabled = true;
    say(S.sending);
    try {
      const res = await fetch('/api/subscribe.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ email: address, consent: '1', langs: pdfLangs().join(',') }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (json && !json.ok && (json.error === 'already' || json.error === 'pending')) {
        // not a failure: the address is already in the list, or its confirmation e-mail was sent a moment ago
        submit.disabled = false;
        say(json.error === 'already' ? S.already : S.pendingWait, 'error');
        return;
      }
      if (!res.ok || !json?.ok) throw new Error(String(res.status));
      fields.hidden = true;
      say(S.success, 'ok');
    } catch {
      submit.disabled = false;
      say(S.error, 'error');
    }
  });
}
