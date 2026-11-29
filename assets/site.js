// Precision Services Immobiliers — menu, quote form, conversion events.
// No tags are loaded: track() only pushes to window.dataLayer (and gtag if one
// is added later behind a consent banner). Event names come from
// site.config.json via data attributes on <body>.
(function () {
  'use strict';
  var doc = document.documentElement;
  doc.classList.add('js');
  var body = document.body;
  var EVENTS = {
    quoteSubmit: body.getAttribute('data-event-quote') || 'quote_form_submit',
    callClick: body.getAttribute('data-event-call') || 'call_click'
  };

  function track(name, params) {
    params = params || {};
    window.dataLayer = window.dataLayer || [];
    var entry = { event: name };
    for (var k in params) if (Object.prototype.hasOwnProperty.call(params, k)) entry[k] = params[k];
    window.dataLayer.push(entry);
    if (typeof window.gtag === 'function') window.gtag('event', name, params);
    try { document.dispatchEvent(new CustomEvent('psi:track', { detail: entry })); } catch (e) { /* old browsers */ }
  }
  window.psiTrack = track;

  // ---- tel: clicks -----------------------------------------------------------
  document.addEventListener('click', function (e) {
    var a = e.target.closest ? e.target.closest('a[href^="tel:"]') : null;
    if (!a) return;
    track(EVENTS.callClick, { link_location: a.getAttribute('data-track') || 'page', page_language: doc.lang });
  });

  // ---- mobile menu -------------------------------------------------------------
  var menuBtn = document.querySelector('.menu-btn');
  var nav = document.getElementById('site-nav');
  if (menuBtn && nav) {
    var openLabel = menuBtn.getAttribute('aria-label');
    var closeLabel = menuBtn.getAttribute('data-label-close') || openLabel;
    function setOpen(open) {
      nav.classList.toggle('open', open);
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      menuBtn.setAttribute('aria-label', open ? closeLabel : openLabel);
    }
    menuBtn.addEventListener('click', function () { setOpen(menuBtn.getAttribute('aria-expanded') !== 'true'); });
    nav.addEventListener('click', function (e) { if (e.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && menuBtn.getAttribute('aria-expanded') === 'true') { setOpen(false); menuBtn.focus(); }
    });
    window.matchMedia('(min-width: 761px)').addEventListener('change', function (m) { if (m.matches) setOpen(false); });
  }

  // ---- quote form --------------------------------------------------------------
  var form = document.getElementById('quote-form');
  if (!form) return;
  form.noValidate = true;
  var errorBox = document.getElementById('form-errors');
  var msg = function (key) { return form.getAttribute('data-msg-' + key) || key; };
  var shown = function (el) { return !!(el && el.offsetParent !== null); };

  function fieldError(el, problems, text) {
    el.setAttribute('aria-invalid', 'true');
    problems.push({ el: el, text: text });
  }

  function validate() {
    var problems = [];
    var f = form.elements;
    Array.prototype.forEach.call(form.querySelectorAll('[aria-invalid]'), function (el) { el.removeAttribute('aria-invalid'); });

    if (!f.nom.value.trim()) fieldError(f.nom, problems, msg('name'));

    var emailShown = shown(f.email);
    var email = emailShown ? f.email.value.trim() : '';
    var phone = f.telephone.value.trim();
    var phoneDigits = phone.replace(/\D/g, '');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fieldError(f.email, problems, msg('email'));
    if (phone && phoneDigits.length < 9) fieldError(f.telephone, problems, msg('phone'));
    if (!email && !phone) {
      if (emailShown) { fieldError(f.email, problems, msg('contact')); f.telephone.setAttribute('aria-invalid', 'true'); }
      else fieldError(f.telephone, problems, msg('phone-required'));
    }
    if (!f.message.value.trim()) fieldError(f.message, problems, msg('message'));
    if (!f.consentement.checked) fieldError(f.consentement, problems, msg('consent'));
    return problems;
  }

  function showErrors(problems) {
    errorBox.innerHTML = '';
    var p = document.createElement('p');
    p.textContent = msg('errors-title');
    p.style.margin = '0';
    var ul = document.createElement('ul');
    problems.forEach(function (pr) {
      var li = document.createElement('li');
      var a = document.createElement('a');
      a.href = '#' + pr.el.id;
      a.textContent = pr.text;
      a.addEventListener('click', function (e) { e.preventDefault(); pr.el.focus(); });
      li.appendChild(a);
      ul.appendChild(li);
    });
    errorBox.appendChild(p);
    errorBox.appendChild(ul);
    problems[0].el.focus();
  }

  function showSuccess() {
    var tpl = document.getElementById('form-success-template');
    var box = tpl.content.firstElementChild.cloneNode(true);
    form.parentNode.replaceChild(box, form);
    box.focus();
  }

  function showSendFailure() {
    errorBox.innerHTML = '';
    var p = document.createElement('p');
    p.style.margin = '0';
    p.innerHTML = form.getAttribute('data-msg-send-failed-html');
    errorBox.appendChild(p);
    errorBox.focus();
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (form.getAttribute('aria-busy') === 'true') return;
    var problems = validate();
    if (problems.length) { showErrors(problems); return; }
    errorBox.innerHTML = '';

    // Honeypot filled: a bot. Pretend success, send nothing, count nothing.
    if (form.elements._honey && form.elements._honey.value) { showSuccess(); return; }

    var data = new FormData(form);
    // Fields hidden on phones are not part of the short form: drop them.
    Array.prototype.forEach.call(form.querySelectorAll('.field-extra'), function (wrap) {
      var input = wrap.querySelector('input,select,textarea');
      if (input && !shown(input)) data.delete(input.name);
    });
    data.delete('consentement');
    data.append('Consentement', msg('consent-record'));

    form.setAttribute('aria-busy', 'true');
    fetch(form.getAttribute('data-endpoint'), { method: 'POST', headers: { Accept: 'application/json' }, body: data })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        form.removeAttribute('aria-busy');
        var ok = res.ok && !(res.body && (res.body.success === false || res.body.success === 'false'));
        if (!ok) { showSendFailure(); return; }
        track(EVENTS.quoteSubmit, { service: data.get('prestation') || '', page_language: doc.lang });
        showSuccess();
      })
      .catch(function () { form.removeAttribute('aria-busy'); showSendFailure(); });
  });
})();
