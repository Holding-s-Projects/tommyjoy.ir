// Injected into every mirrored page by server.js. It does the three things the captured
// WordPress front end cannot do on a static host: neutralise the Cloudflare Turnstile
// widget (its site key is bound to the original domain), take over Elementor form
// submission, and point WordPress-style search at the mirror's own search page.
(() => {
  const isMirror = location.hostname !== 'tommyjoy.ir' && location.hostname !== 'www.tommyjoy.ir';
  if (!isMirror) return;

  // 1. Turnstile. The widget's site key only validates on the original domain, so drop the
  //    settings the plugin reads, remove any widget it injected, and neuter the API object
  //    in case the Turnstile script itself still loads. The site declares the settings with
  //    a `var`, which creates a non-configurable global: only assignment gets through.
  try { window.cfturnstileElementorSettings = {}; } catch { /* ignore */ }
  const stubTurnstile = { render() {}, remove() {}, reset() {}, getResponse() { return ''; }, execute() {}, isExpired() { return false; } };
  for (const name of ['turnstile', 'cfTurnstile', 'grecaptcha']) {
    try { Object.defineProperty(window, name, { value: stubTurnstile, writable: true, configurable: true }); } catch { /* ignore */ }
  }

  // 2. Forms. Elementor posts to /wp-admin/admin-ajax.php, which the static server
  //    answers with an empty object, so submissions would silently do nothing. Intercept
  //    the submit in the capture phase, before Elementor's own handler runs, and POST the
  //    fields to the mirror backend instead.
  const statusOf = form => form.querySelector('.elementor-message, .tommyjoy-form-status');
  const setStatus = (form, text, kind) => {
    let node = statusOf(form);
    if (!node) {
      node = document.createElement('div');
      node.className = 'elementor-message tommyjoy-form-status';
      form.appendChild(node);
    }
    node.className = `elementor-message tommyjoy-form-status ${kind}`;
    node.textContent = text;
  };

  const payloadFrom = form => {
    const data = new FormData(form);
    const fields = {};
    let page = '';
    let formName = form.getAttribute('name') || null;
    let formId = null;
    let refererTitle = null;
    for (const [rawKey, value] of data.entries()) {
      const key = rawKey.trim();
      if (!key || key.startsWith('_')) continue;
      if (key === 'referer_title') { refererTitle = String(value); continue; }
      if (key === 'form_id') { formId = String(value); continue; }
      if (key === 'page' || key === 'PagePath') { page = String(value); continue; }
      if (key === 'cf-turnstile-response' || key === 'g-recaptcha-response' || key === 'cfturnstile_failsafe') continue;
      if (key.startsWith('form_fields[') && key.endsWith(']')) { fields[key.slice('form_fields['.length, -1)] = String(value); continue; }
      if (key === 'website') { fields.website = String(value); continue; }
      if (key === 'elementor-form-id') continue;
      fields[key] = String(value);
    }
    if (!page) page = location.pathname + location.search;
    return { page, formName, formId, refererTitle, fields };
  };

  const sending = new WeakSet();
  const submitterOf = event => {
    const form = event.target instanceof HTMLFormElement ? event.target : event.target.closest?.('form.elementor-form');
    return form || null;
  };
  // Elementor validates on the submit button and only then lets the submit event fire, so a
  // capture-phase submit listener alone never runs. Take the button click too, and keep the
  // submit listener for Enter-key submission.
  document.addEventListener('click', event => {
    const button = event.target.closest?.('button[type="submit"], input[type="submit"], .elementor-button');
    const form = button?.closest('form.elementor-form');
    if (!form) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    send(form);
  }, true);
  document.addEventListener('submit', event => {
    const form = submitterOf(event);
    if (!form) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    send(form);
  }, true);

  async function send(form) {
    if (sending.has(form)) return;
    if (form.reportValidity && !form.reportValidity()) return;
    sending.add(form);
    const button = form.querySelector('button[type="submit"], input[type="submit"], .elementor-button');
    const label = button?.textContent;
    if (button) button.disabled = true;
    setStatus(form, 'Sending…', '');
    try {
      const response = await fetch('/api/forms', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payloadFrom(form))
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Sending failed, please try again.');
      form.reset();
      setStatus(form, data.message || 'Thank you. Your message has been received.', 'success');
    } catch (error) {
      setStatus(form, error.message || 'Sending failed, please try again.', 'danger');
    } finally {
      sending.delete(form);
      if (button) { button.disabled = false; button.textContent = label; }
    }
  }

  // 3. Search. The site has no header search box, but Rank Math advertises
  //    https://tommyjoy.ir/?s={search_term_string}, so make that URL work on the mirror.
  for (const form of document.querySelectorAll('form[action*="?s="], form[role="search"]')) {
    form.addEventListener('submit', event => {
      const input = form.querySelector('input[name="s"], input[type="search"]');
      const query = (input?.value || '').trim();
      if (!query) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      location.href = `/search/?q=${encodeURIComponent(query)}`;
    }, true);
  }

  // 4. Turnstile widgets injected after load still fail on the new domain.
  const sweep = () => {
    for (const node of document.querySelectorAll('.cf-turnstile, .elementor-turnstile-field, .g-recaptcha, iframe[src*="challenges.cloudflare.com"], script[src*="challenges.cloudflare.com"]')) {
      node.remove();
    }
  };
  sweep();
  new MutationObserver(sweep).observe(document.documentElement, { childList: true, subtree: true });

  // 5. Sidebar nav menu. The hamburger triggers an Elementor Pro popup action
  //    (popup ID 385) that the live site fulfils via admin-ajax.php. On the mirror there
  //    is no PHP backend, so Elementor gets an empty response and the panel never appears.
  //    We intercept the click BEFORE Elementor touches it (capture phase) and show a
  //    mirror-owned slide-in panel styled to match the original exactly.
  //    Source styles: #elementor-popup-modal-385 in post-385 CSS + computed values from live site.
  const NAV_LINKS = [
    { text: 'Home',       href: '/' },
    { text: 'Products',   href: '/#products' },
    { text: 'Export',     href: '/#export' },
    { text: 'Contact Us', href: '/#contact-us' },
  ];

  // Inject the swis721 font (captured on disk) so the panel matches the live site typography.
  const fontStyle = document.createElement('style');
  fontStyle.textContent = `@font-face{font-family:"swis721";font-weight:700;src:url("wp-content/uploads/2025/11/swis721cnbtrusbyme_bold.ttf") format("truetype");}`;
  document.head.appendChild(fontStyle);

  let _menuEl = null;
  function buildMenu() {
    if (_menuEl) return _menuEl;

    // Full-viewport fixed wrapper — no dark overlay, just positions the panel at top-left.
    const wrapper = document.createElement('div');
    wrapper.id = 'tj-menu-overlay';
    wrapper.style.cssText = [
      'position:fixed;inset:0;z-index:100000',
      'pointer-events:none',          // clicks fall through to page except on panel
      'display:none',
    ].join(';');

    // Panel — exact match to .dialog-widget-content + .dialog-message from popup-385 CSS
    const panel = document.createElement('nav');
    panel.style.cssText = [
      'position:absolute;top:0;left:0;bottom:0',
      'width:450px;max-width:92vw',
      'background:#F3F3F3',
      'box-shadow:2px 8px 23px 3px rgba(0,0,0,0.2)',
      'padding:60px 25px 25px 25px',
      'display:flex;flex-direction:column',
      'pointer-events:all',
      'transform:translateX(-100%)',
      'transition:transform 0.35s cubic-bezier(.4,0,.2,1)',
      'overflow-y:auto',
    ].join(';');

    // Close button — font-size:40px, color:#1E1E1E (matches dialog-close-button)
    const closeBtn = document.createElement('button');
    closeBtn.setAttribute('aria-label', 'Close menu');
    closeBtn.style.cssText = [
      'position:absolute;top:14px;right:16px',
      'background:none;border:none;cursor:pointer',
      'font-size:40px;line-height:1;color:#1E1E1E',
      'padding:0;display:flex;align-items:center;justify-content:center',
    ].join(';');
    closeBtn.innerHTML = '&times;';
    closeBtn.onclick = hideMenu;
    panel.appendChild(closeBtn);

    // Nav links — font: swis721 700 27px, letter-spacing:-1px, color:#1E1E1E, hover:#BD0000
    // Item spacing: margin-block-start: 2.5px between items (5px/2 from elementor CSS)
    for (const { text, href } of NAV_LINKS) {
      const a = document.createElement('a');
      a.href = href;
      a.textContent = text;
      a.style.cssText = [
        'font-family:"swis721",sans-serif',
        'font-size:54px;font-weight:700',
        'letter-spacing:-1px',
        'color:#1E1E1E;text-decoration:none',
        'display:block;padding-block:2.5px',
        'transition:color 0.3s',
      ].join(';');
      a.addEventListener('mouseenter', () => { a.style.color = '#BD0000'; });
      a.addEventListener('mouseleave', () => { a.style.color = '#1E1E1E'; });
      a.addEventListener('click', hideMenu);
      panel.appendChild(a);
    }

    wrapper.appendChild(panel);
    document.body.appendChild(wrapper);
    _menuEl = { wrapper, panel };
    return _menuEl;
  }

  function showMenu() {
    const { wrapper, panel } = buildMenu();
    wrapper.style.display = 'block';
    wrapper.getBoundingClientRect(); // force reflow so transition fires
    panel.style.transform = 'translateX(0)';
    document.body.style.overflow = 'hidden';
  }
  function hideMenu() {
    if (!_menuEl) return;
    const { wrapper, panel } = _menuEl;
    panel.style.transform = 'translateX(-100%)';
    setTimeout(() => { wrapper.style.display = 'none'; document.body.style.overflow = ''; }, 360);
  }

  // Intercept in capture phase so we run before Elementor's own click handlers.
  document.addEventListener('click', event => {
    const a = event.target.closest('a[href*="popup%3Aopen"], a[href*="popup:open"]');
    if (!a) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    showMenu();
  }, true);

  // ESC to close
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hideMenu(); });
})();
