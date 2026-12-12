/* Contact form: Cloudflare Turnstile runs the human check by itself, and the line above Send says how it stands.
   Cloudflare's box opens only when a visitor has to tick it. The Worker at /api/contact checks the token again. */
(function () {
  'use strict';
  var form = document.querySelector('[data-contact]');
  var box = document.querySelector('[data-turnstile]');
  var check = document.querySelector('[data-check]');
  var checkState = document.querySelector('[data-check-state]');
  var status = document.querySelector('[data-status]');
  var button = document.querySelector('[data-submit]');
  var buttonLabel = document.querySelector('[data-submit-label]');
  var done = document.querySelector('[data-done]');
  if (!form || !box || !check || !checkState || !status || !button || !buttonLabel || !done) return;

  var STATES = {
    checking: 'Checking',
    passed: 'Passed',
    action: 'Please tick the box below',
    failed: 'Did not run. Press Send message to try again',
    unsupported: 'This browser cannot run it'
  };
  /* What each field needs, worded to fit after "Please fill in". The email line says what a valid one looks like. */
  var NEEDS = {
    name: 'your name',
    email: 'your email address',
    emailFormat: 'a valid email address, such as name@example.com',
    message: 'a message'
  };
  var MESSAGES = {
    invalid: 'Please fill in your name, a valid email and a message.',
    waiting: 'Waiting for the human check above.',
    captcha: 'The human check did not pass. Please try again.',
    blocked: 'The human check could not load. Please try again, or pause your content blocker for this page.',
    not_configured: 'The form is not switched on yet. Please try again later, or open an issue on GitHub.',
    unavailable: 'The human check is not answering right now. Please try again in a minute.',
    too_large: 'The message is too long to send. Please shorten it and try again.',
    origin: 'The message could not be sent from this page. Please reload and try again.',
    send: 'The message could not be sent. Please try again in a moment.',
    network: 'No connection to the server. Please try again.'
  };

  var widget, token = '', tokenAt = 0, waiting, loading, sending = false;
  // Cloudflare accepts an answer for 300 seconds. Leave room for the message to travel and be checked.
  var TOKEN_LIFE = 270000;
  function say(text) { status.textContent = text; }
  function show(state) { check.setAttribute('data-state', state); checkState.textContent = STATES[state] || ''; }

  /* Screen readers hear the human-check line and the button's "Sending" when they change, and each error with its field. */
  checkState.parentNode.setAttribute('role', 'status');
  buttonLabel.setAttribute('aria-live', 'polite');
  if (!status.id) status.id = 'contact-status';
  function clearError(field) {
    field.removeAttribute('aria-invalid');
    if (field.getAttribute('aria-describedby') === status.id) field.removeAttribute('aria-describedby');
  }
  /* Name the fields in error in the status line, mark them, and return the first one. */
  function markErrors() {
    var first = null, needs = [];
    Array.prototype.forEach.call(form.elements, function (field) {
      if (!field.willValidate || !NEEDS[field.name]) return;
      if (field.validity.valid) { clearError(field); return; }
      needs.push(NEEDS[field.name === 'email' && !field.validity.valueMissing ? 'emailFormat' : field.name]);
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', status.id);
      if (!first) first = field;
    });
    if (needs.length) say(sentence(needs));
    return first;
  }
  function sentence(needs) { return 'Please fill in ' + (needs.length > 1 ? needs.slice(0, -1).join(', ') + ' and ' : '') + needs[needs.length - 1] + '.'; }
  form.addEventListener('input', function (event) {
    var field = event.target;
    if (field.getAttribute && field.getAttribute('aria-invalid') === 'true' && field.validity.valid) {
      clearError(field);
      /* The line goes on naming only what is still missing, and goes away with the last of it. */
      var left = [];
      Array.prototype.forEach.call(form.querySelectorAll('[aria-invalid="true"]'), function (other) {
        left.push(NEEDS[other.name === 'email' && !other.validity.valueMissing ? 'emailFormat' : other.name]);
      });
      say(left.length ? sentence(left) : '');
    }
  });

  form.classList.add('has-check');
  if ('ResizeObserver' in window) {
    new ResizeObserver(function () { box.classList.toggle('open', box.offsetHeight > 0); }).observe(box);
  }

  function load() {
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      show('checking');
      var script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.onload = function () {
        // A filter can answer with an empty file or a page of its own: that loads, and leaves nothing to run.
        if (!window.turnstile) { script.onerror(); return; }
        var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        widget = window.turnstile && window.turnstile.render(box, {
          sitekey: box.getAttribute('data-sitekey'),
          theme: dark ? 'dark' : 'light',
          size: box.clientWidth < 300 ? 'compact' : 'normal',
          appearance: 'interaction-only',
          action: 'contact',
          callback: function (value) {
            token = value;
            tokenAt = Date.now();
            show('passed');
            if (waiting) { waiting(value); waiting = null; }
          },
          'expired-callback': function () { token = ''; show('checking'); },
          'error-callback': function () { token = ''; show('failed'); },
          'before-interactive-callback': function () { show('action'); },
          'after-interactive-callback': function () { if (!token) show('checking'); },
          'timeout-callback': function () { show('action'); },
          'unsupported-callback': function () { show('unsupported'); }
        });
        resolve();
      };
      script.onerror = function () {
        loading = null;
        script.remove();
        show('failed');
        reject(new Error('turnstile'));
      };
      document.head.appendChild(script);
    });
    return loading;
  }

  // Fetch the human check only when someone gets near the form.
  if ('IntersectionObserver' in window) {
    var near = new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) { near.disconnect(); load().catch(function () {}); }
    }, { rootMargin: '600px' });
    near.observe(form);
  } else {
    load().catch(function () {});
  }

  function getToken() {
    return load().then(function () {
      if (token && Date.now() - tokenAt < TOKEN_LIFE) return token;
      // An answer that is too old: a tab that slept can miss the widget's own renewal. Ask for a new one.
      if (token) { token = ''; window.turnstile.reset(widget); show('checking'); }
      return new Promise(function (resolve, reject) {
        var hint = setTimeout(function () { say(MESSAGES.waiting); }, check.getAttribute('data-state') === 'action' ? 0 : 1500);
        var giveUp = setTimeout(function () { clearTimeout(hint); waiting = null; reject(new Error('timeout')); }, 30000);
        waiting = function (value) { clearTimeout(hint); clearTimeout(giveUp); say(''); resolve(value); };
      });
    });
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (sending) return;
    if (!form.checkValidity()) {
      var bad = markErrors();
      if (!bad) { say(MESSAGES.invalid); bad = form.querySelector(':invalid'); }
      if (bad) bad.focus();
      return;
    }
    markErrors();
    /* aria-disabled, not disabled: a disabled button would drop the keyboard focus while the message goes out */
    sending = true;
    button.setAttribute('aria-disabled', 'true');
    buttonLabel.textContent = 'Sending';
    say('');
    getToken().then(function (value) {
      var data = new FormData(form);
      data.set('cf-turnstile-response', value);
      return fetch(form.action, { method: 'POST', body: data, headers: { accept: 'application/json' } })
        .then(function (response) {
          return response.json().catch(function () { return {}; }).then(function (result) {
            if (!response.ok || !result.ok) throw new Error(result.error || 'send');
          });
        }, function () { throw new Error('network'); });
    }).then(function () {
      // Empty the fields, so the browser has nothing to put back when the visitor returns to this page.
      form.reset();
      form.hidden = true;
      done.hidden = false;
      done.focus();
    }).catch(function (reason) {
      var why = reason && reason.message;
      var key = why === 'timeout' ? 'captcha' : why === 'turnstile' ? 'blocked' : why;
      say(MESSAGES[key] || MESSAGES.send);
      sending = false;
      button.removeAttribute('aria-disabled');
      buttonLabel.textContent = 'Send message';
      token = '';
      // A check answer works once. Ask Cloudflare for a fresh one, ready for the next press of Send.
      if (widget && window.turnstile) { window.turnstile.reset(widget); show('checking'); }
    });
  });
})();
