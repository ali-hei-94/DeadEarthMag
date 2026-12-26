/*
 * The contact form: name, email, topic and message, sent to api/contact.php, which mails them to the magazine.
 * Nothing is sent until the visitor presses the button; the messages come from the page, in the page's language.
 */
interface Strings {
  invalid: string;
  needConsent: string;
  sending: string;
  success: string;
  error: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function initContact() {
  const form = document.querySelector<HTMLFormElement>('[data-contact-form]');
  if (!form) return;
  const S = JSON.parse(document.querySelector('[data-cf-strings]')!.textContent!) as Strings;
  const q = <T extends HTMLElement>(sel: string) => form.querySelector<T>(sel)!;
  const name = q<HTMLInputElement>('[data-cf-name]');
  const email = q<HTMLInputElement>('[data-cf-email]');
  const topic = q<HTMLSelectElement>('[data-cf-topic]');
  const message = q<HTMLTextAreaElement>('[data-cf-message]');
  const consent = q<HTMLInputElement>('[data-cf-consent]');
  const trap = q<HTMLInputElement>('[data-cf-trap]');
  const submit = q<HTMLButtonElement>('[data-cf-submit]');
  const fields = q('[data-cf-fields]');
  const msg = q('[data-cf-msg]');

  const say = (text: string, kind: 'info' | 'error' | 'ok' = 'info') => {
    msg.textContent = text;
    msg.dataset.kind = kind;
  };
  for (const el of [name, email, message]) {
    el.addEventListener('input', () => {
      el.removeAttribute('aria-invalid');
      if (msg.dataset.kind === 'error') say('');
    });
  }
  consent.addEventListener('change', () => {
    if (msg.dataset.kind === 'error') say('');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const bad = [name.value.trim() ? null : name, EMAIL.test(email.value.trim()) ? null : email, message.value.trim() ? null : message].filter(Boolean) as HTMLElement[];
    if (bad.length) {
      bad.forEach((el) => el.setAttribute('aria-invalid', 'true'));
      say(S.invalid, 'error');
      bad[0].focus();
      return;
    }
    if (!consent.checked) {
      say(S.needConsent, 'error');
      consent.focus();
      return;
    }
    // a robot fills every field, including the one nobody can see: it is thanked and nothing is sent
    if (trap.value) {
      fields.hidden = true;
      say(S.success, 'ok');
      return;
    }
    submit.disabled = true;
    say(S.sending);
    try {
      const res = await fetch('/api/contact.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          name: name.value.trim(),
          email: email.value.trim(),
          topic: topic.value,
          message: message.value.trim(),
          consent: '1',
          lang: document.documentElement.lang || 'en',
        }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean } | null;
      if (!res.ok || !json?.ok) throw new Error(String(res.status));
      fields.hidden = true;
      say(S.success, 'ok');
    } catch {
      submit.disabled = false;
      say(S.error, 'error');
    }
  });
}
