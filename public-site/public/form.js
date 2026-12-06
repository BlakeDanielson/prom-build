// Progressive enhancement for the pilot contact form. Without this script the
// form still posts normally and the server redirects to a result page.
(() => {
  const form = document.querySelector('[data-contact-form]');
  if (!form) return;
  const status = form.querySelector('[data-form-status]');
  const button = form.querySelector('button[type="submit"]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    status.dataset.state = '';
    status.textContent = 'Sending…';
    let ok = false;
    let reason = '';
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      ok = response.ok;
      if (!ok) reason = (await response.json().catch(() => ({}))).reason ?? '';
    } catch {
      ok = false;
    }
    if (ok) {
      window.location.assign('/pilot/thanks/');
      return;
    }
    button.disabled = false;
    status.dataset.state = 'error';
    status.textContent =
      reason === 'rejected'
        ? 'Please check your name, email and school or group, then try again.'
        : 'Sorry, that did not send. Your message was not delivered. Please email us instead.';
  });
})();
