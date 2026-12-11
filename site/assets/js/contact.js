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
    failed: 'Did not run. Press Send to try again',
    unsupported: 'This browser cannot run it'
  };
  var MESSAGES = {
    invalid: 'Please fill in your name, a valid email and a message.',
    waiting: 'Waiting for the human check above.',
    captcha: 'The human check did not pass. Please try again.',
    blocked: 'The human check could not load. Please try again, or pause your content blocker for this page.',
    not_configured: 'The form is not switched on yet. Please try again later, or open an issue on GitHub.',
    origin: 'The message could not be sent from this page. Please reload and try again.',
    send: 'The message could not be sent. Please try again in a moment.',
    network: 'No connection to the server. Please try again.'
  };

  var widget, token = '', waiting, loading;
  function say(text) { status.textContent = text; }
  function show(state) { check.setAttribute('data-state', state); checkState.textContent = STATES[state] || ''; }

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
        var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        widget = window.turnstile && window.turnstile.render(box, {
          sitekey: box.getAttribute('data-sitekey'),
          theme: dark ? 'dark' : 'light',
          size: box.clientWidth < 300 ? 'compact' : 'normal',
          appearance: 'interaction-only',
          action: 'contact',
          callback: function (value) {
            token = value;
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
      if (token) return token;
      return new Promise(function (resolve, reject) {
        var hint = setTimeout(function () { say(MESSAGES.waiting); }, check.getAttribute('data-state') === 'action' ? 0 : 1500);
        var giveUp = setTimeout(function () { clearTimeout(hint); waiting = null; reject(new Error('timeout')); }, 30000);
        waiting = function (value) { clearTimeout(hint); clearTimeout(giveUp); say(''); resolve(value); };
      });
    });
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (!form.checkValidity()) {
      say(MESSAGES.invalid);
      var bad = form.querySelector(':invalid');
      if (bad) bad.focus();
      return;
    }
    button.disabled = true;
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
      form.hidden = true;
      done.hidden = false;
      done.focus();
    }).catch(function (reason) {
      var why = reason && reason.message;
      var key = why === 'timeout' ? 'captcha' : why === 'turnstile' ? 'blocked' : why;
      say(MESSAGES[key] || MESSAGES.send);
      button.disabled = false;
      buttonLabel.textContent = 'Send message';
      token = '';
      // A check answer works once. Ask Cloudflare for a fresh one, ready for the next press of Send.
      if (widget && window.turnstile) { window.turnstile.reset(widget); show('checking'); }
    });
  });
})();
