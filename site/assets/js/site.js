/* zabriskie.fyi: chapters drawer, search, section highlighting, photos, 3D viewer and video on request.
   Everything on the site reads without this script; it only adds conveniences. */
(function () {
  'use strict';
  var doc = document;
  var body = doc.body;

  /* ---------- Links from the old one-page site: /#adapter goes to /speakers/#adapter ---------- */
  var OLD = {
    sound: '/speakers/', factory: '/speakers/#factory', speakers: '/speakers/#speakers', pick: '/speakers/#pick',
    adapter: '/speakers/#adapter', measure: '/speakers/#measure', wiring: '/speakers/#wiring', 'viewer-adapter': '/speakers/#our-ring',
    doors: '/door-damping/', 'aqua-video': '/door-damping/#aqua',
    trunk: '/spare-wheel-well/', dynamat: '/spare-wheel-well/#dynamat', scan: '/spare-wheel-well/#scan', 'viewer-scan': '/spare-wheel-well/#scan',
    cutplan: '/spare-wheel-well/#cutplan', print: '/spare-wheel-well/#print',
    spare: '/spare-wheel/', notes: '/road-trip/', trip: '/road-trip/#route', packing: '/road-trip/#packing', kit: '/road-trip/#kit',
    next: '/road-trip/#next', tyres: '/tyres-and-fuel/#tyres', fuel: '/tyres-and-fuel/#fuel',
    paint: '/paint-and-rust/#paint', underbody: '/paint-and-rust/#underbody',
    model: '/model-codes/', faq: '/faq/', downloads: '/downloads/', sources: '/sources/'
  };
  if (location.pathname === '/' && location.hash) {
    var target = OLD[decodeURIComponent(location.hash.slice(1))];
    if (target) location.replace(target);
  }

  /* ---------- Chapters drawer on small screens ---------- */
  var menuBtn = doc.querySelector('.menu-btn');
  var drawer = doc.getElementById('chapters');
  function setDrawer(open) {
    if (!menuBtn || !drawer) return;
    body.classList.toggle('drawer-open', open);
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      var current = drawer.querySelector('.current .layer') || drawer.querySelector('a');
      if (current) current.focus();
    } else {
      menuBtn.focus();
    }
  }
  if (menuBtn && drawer) {
    menuBtn.addEventListener('click', function () { setDrawer(!body.classList.contains('drawer-open')); });
    drawer.addEventListener('click', function (e) {
      if (e.target.closest('[data-close-drawer]')) setDrawer(false);
      else if (e.target.closest('a') && body.classList.contains('drawer-open')) body.classList.remove('drawer-open');
    });
    doc.addEventListener('click', function (e) {
      if (body.classList.contains('drawer-open') && !drawer.contains(e.target) && !menuBtn.contains(e.target)) setDrawer(false);
    });
  } else if (menuBtn) {
    /* The home page has no sidebar: the button jumps to the chapter column. */
    menuBtn.addEventListener('click', function () {
      var col = doc.querySelector('.column');
      if (col) { col.scrollIntoView({ behavior: 'smooth', block: 'start' }); var a = col.querySelector('a'); if (a) a.focus({ preventScroll: true }); }
    });
  }
  doc.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && body.classList.contains('drawer-open')) setDrawer(false);
  });

  /* ---------- Highlight the section in view ---------- */
  var spyLinks = doc.querySelectorAll('[data-spy]');
  if (spyLinks.length && 'IntersectionObserver' in window) {
    var heads = [];
    var seen = {};
    spyLinks.forEach(function (a) {
      var id = a.getAttribute('data-spy');
      if (!seen[id]) { var h = doc.getElementById(id); if (h) { heads.push(h); seen[id] = true; } }
    });
    var active = null;
    function mark(id) {
      if (id === active) return;
      active = id;
      spyLinks.forEach(function (a) { a.classList.toggle('active', a.getAttribute('data-spy') === id); });
    }
    var obs = new IntersectionObserver(function () {
      var top = null;
      for (var i = 0; i < heads.length; i++) {
        var r = heads[i].getBoundingClientRect();
        if (r.top < window.innerHeight * 0.35) top = heads[i].id;
      }
      mark(top || (heads[0] && heads[0].id));
    }, { rootMargin: '0px 0px -60% 0px', threshold: [0, 1] });
    heads.forEach(function (h) { obs.observe(h); });
  }

  /* ---------- Search ---------- */
  var input = doc.getElementById('q');
  var box = doc.getElementById('search-results');
  var index = null;
  var loading = null;
  var results = [];
  var sel = -1;
  function load() {
    if (index) return Promise.resolve(index);
    if (!loading) {
      loading = fetch('/search.json', { headers: { accept: 'application/json' } })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          index = data.map(function (d) { d.lt = d.t.toLowerCase(); d.lx = d.x.toLowerCase(); d.lp = d.p.toLowerCase(); return d; });
          return index;
        })
        .catch(function () { loading = null; return []; });
    }
    return loading;
  }
  function escapeHtml(s) { return s.replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function highlight(text, terms) {
    var out = escapeHtml(text);
    terms.forEach(function (t) {
      if (t.length < 2) return;
      var re = new RegExp('(' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig');
      out = out.replace(re, '<mark>$1</mark>');
    });
    return out;
  }
  function snippet(d, terms) {
    var x = d.x;
    var pos = -1;
    for (var i = 0; i < terms.length && pos < 0; i++) pos = d.lx.indexOf(terms[i]);
    if (pos < 0) return x.slice(0, 140) + (x.length > 140 ? '…' : '');
    var start = Math.max(0, pos - 50);
    var s = (start > 0 ? '…' : '') + x.slice(start, start + 160);
    return s + (start + 160 < x.length ? '…' : '');
  }
  function search(q) {
    var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    var scored = [];
    index.forEach(function (d) {
      var score = 0;
      for (var i = 0; i < terms.length; i++) {
        var t = terms[i];
        var inT = d.lt.indexOf(t) >= 0;
        var inX = d.lx.indexOf(t) >= 0;
        var inP = d.lp.indexOf(t) >= 0;
        if (!inT && !inX && !inP) return;
        score += (inT ? 10 : 0) + (inP ? 3 : 0) + (inX ? 2 : 0);
        if (inT && d.lt.indexOf(t) === 0) score += 3;
      }
      if (d.u.indexOf('#') < 0) score -= 1;
      scored.push({ d: d, s: score });
    });
    scored.sort(function (a, b) { return b.s - a.s; });
    return scored.slice(0, 8).map(function (r) { return r.d; });
  }
  function render(q) {
    if (!box) return;
    var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    results = search(q);
    sel = -1;
    if (!q.trim()) { close(); return; }
    if (!results.length) {
      box.innerHTML = '<div class="empty">Nothing found for “' + escapeHtml(q) + '”. Try a part name, a code like ZCEDS, or a word like spare.</div>';
    } else {
      box.innerHTML = results.map(function (d, i) {
        var c = d.c ? 'var(--s' + d.c + ')' : 'var(--rule-strong)';
        return '<a href="' + d.u + '" role="option" id="sr-' + i + '" aria-selected="false"><span class="sw" style="background:' + c + '"></span><span><span class="r-title">' +
          highlight(d.t, terms) + '</span><span class="r-page"> ' + escapeHtml(d.p) + '</span><span class="r-snip" style="display:block">' + highlight(snippet(d, terms), terms) + '</span></span></a>';
      }).join('');
    }
    box.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }
  function close() { if (box) { box.hidden = true; box.innerHTML = ''; } if (input) input.setAttribute('aria-expanded', 'false'); }
  function move(dir) {
    var items = box.querySelectorAll('a');
    if (!items.length) return;
    sel = (sel + dir + items.length) % items.length;
    items.forEach(function (a, i) { a.setAttribute('aria-selected', i === sel ? 'true' : 'false'); });
    items[sel].scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', 'sr-' + sel);
  }
  var topbar = doc.querySelector('.topbar');
  var toggle = doc.querySelector('.search-toggle');
  var closeBtn = doc.querySelector('.search-close');
  function openSearch() { topbar.classList.add('search-open'); input.focus(); load(); }
  function closeSearch() { topbar.classList.remove('search-open'); close(); if (input) input.value = ''; if (toggle) toggle.focus(); }
  if (toggle && topbar && input) toggle.addEventListener('click', openSearch);
  if (closeBtn) closeBtn.addEventListener('click', closeSearch);
  if (input && box) {
    input.addEventListener('focus', load);
    input.addEventListener('input', function () {
      var q = input.value;
      load().then(function () { if (input.value === q) render(q); });
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') {
        var items = box.querySelectorAll('a');
        var pick = items[sel >= 0 ? sel : 0];
        if (pick) { e.preventDefault(); location.href = pick.getAttribute('href'); close(); }
      } else if (e.key === 'Escape') { if (topbar && topbar.classList.contains('search-open')) closeSearch(); else { input.value = ''; close(); input.blur(); } }
    });
    doc.addEventListener('click', function (e) { if (!e.target.closest('.search')) close(); });
    box.addEventListener('click', function (e) { if (e.target.closest('a')) close(); });
    doc.addEventListener('keydown', function (e) {
      var t = e.target;
      var typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (e.key === '/' && !typing) { e.preventDefault(); if (toggle && getComputedStyle(toggle).display !== 'none') openSearch(); else input.focus(); }
    });
  }

  /* ---------- 3D viewer, loaded only when asked for ---------- */
  var viewerScript = null;
  function loadViewer() {
    if (customElements.get('model-viewer')) return Promise.resolve();
    if (!viewerScript) {
      viewerScript = new Promise(function (resolve, reject) {
        var s = doc.createElement('script');
        s.type = 'module';
        s.src = '/assets/vendor/model-viewer-4.4.0.min.js';
        s.onload = function () { customElements.whenDefined('model-viewer').then(resolve); };
        s.onerror = function () { viewerScript = null; reject(new Error('viewer')); };
        doc.head.appendChild(s);
      });
    }
    return viewerScript;
  }
  doc.querySelectorAll('[data-model]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var stage = btn.parentElement;
      btn.disabled = true;
      btn.lastChild.textContent = ' Loading the 3D model…';
      loadViewer().then(function () {
        var mv = doc.createElement('model-viewer');
        mv.setAttribute('src', btn.getAttribute('data-model'));
        mv.setAttribute('alt', btn.getAttribute('data-alt') || '3D model');
        mv.setAttribute('camera-controls', '');
        mv.setAttribute('touch-action', 'pan-y');
        mv.setAttribute('shadow-intensity', '0.6');
        mv.setAttribute('exposure', '1.1');
        mv.setAttribute('interaction-prompt', 'none');
        var orbit = btn.getAttribute('data-orbit');
        if (orbit) mv.setAttribute('camera-orbit', orbit);
        stage.replaceChildren(mv);
        stage.classList.add('loaded');
      }).catch(function () {
        btn.disabled = false;
        btn.lastChild.textContent = ' Could not load the viewer. Try again';
      });
    });
  });

  /* ---------- Video, loaded only when asked for ---------- */
  doc.querySelectorAll('[data-youtube]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-youtube');
      var start = btn.getAttribute('data-start') || '0';
      var f = doc.createElement('iframe');
      f.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) + '?start=' + encodeURIComponent(start) + '&autoplay=1&rel=0';
      f.title = btn.getAttribute('data-title') || 'Video';
      f.allow = 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen';
      f.allowFullscreen = true;
      f.referrerPolicy = 'strict-origin-when-cross-origin';
      btn.replaceWith(f);
    });
  });

  /* ---------- Photo gallery ---------- */
  var gallery = doc.querySelector('[data-gallery]');
  if (gallery && typeof HTMLDialogElement === 'function') {
    var links = Array.prototype.slice.call(gallery.querySelectorAll('a'));
    var dlg = doc.createElement('dialog');
    dlg.className = 'lightbox';
    dlg.setAttribute('aria-label', 'Photo');
    dlg.innerHTML = '<figure><img alt=""><figcaption></figcaption></figure><div class="lb-bar"><button type="button" data-lb="prev">Previous</button><button type="button" data-lb="close">Close</button><button type="button" data-lb="next">Next</button></div>';
    body.appendChild(dlg);
    var img = dlg.querySelector('img');
    var cap = dlg.querySelector('figcaption');
    var at = 0;
    function show(i) {
      at = (i + links.length) % links.length;
      var a = links[at];
      img.src = a.getAttribute('href');
      img.alt = a.querySelector('img').alt;
      cap.textContent = a.getAttribute('data-caption') + ' (' + (at + 1) + ' of ' + links.length + ')';
    }
    links.forEach(function (a, i) {
      a.addEventListener('click', function (e) { e.preventDefault(); show(i); dlg.showModal(); });
    });
    dlg.addEventListener('click', function (e) {
      var b = e.target.closest('[data-lb]');
      if (b) {
        var act = b.getAttribute('data-lb');
        if (act === 'close') dlg.close(); else show(at + (act === 'next' ? 1 : -1));
      } else if (e.target === dlg) dlg.close();
    });
    dlg.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') show(at + 1);
      if (e.key === 'ArrowLeft') show(at - 1);
    });
  }
})();
