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
    model: '/model-codes/', faq: '/faq/', downloads: '/downloads/', sources: '/sources/',
    'dl-well': '/downloads/#spare-wheel-well', 'dl-doors': '/downloads/#door-damping', 'dl-scan': '/downloads/#spare-wheel-well'
  };
  if (location.pathname === '/' && location.hash) {
    var target = OLD[decodeURIComponent(location.hash.slice(1))];
    if (target) location.replace(target);
  }

  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Keep Tab inside an open layer: from its last control to its first, and back. */
  function wrapTab(e, box) {
    if (e.key !== 'Tab') return;
    var stops = Array.prototype.filter.call(box.querySelectorAll('a[href], button, input, select, textarea, [tabindex="0"]'), function (el) {
      return !el.disabled && el.getClientRects().length;
    });
    if (!stops.length) return;
    var first = stops[0], last = stops[stops.length - 1];
    if (e.shiftKey && (doc.activeElement === first || !box.contains(doc.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (doc.activeElement === last || !box.contains(doc.activeElement))) { e.preventDefault(); first.focus(); }
  }

  /* "Skip to content" and "Back to top" take the keyboard focus along, also in browsers that only scroll.
     <main> can hold focus just until it moves on or a pointer comes down: left focusable, a click in the text
     would send the next Tab back to the top of the content. */
  doc.addEventListener('click', function (e) {
    var link = e.target.closest ? e.target.closest('a[href="#main"]') : null;
    var main = link && doc.getElementById('main');
    if (!main) return;
    var release = function () {
      main.removeAttribute('tabindex');
      main.removeEventListener('blur', release);
      doc.removeEventListener('pointerdown', release, true);
    };
    main.setAttribute('tabindex', '-1');
    main.addEventListener('blur', release);
    doc.addEventListener('pointerdown', release, true);
    main.focus();
  });

  /* ---------- Chapters drawer on small screens ---------- */
  var menuBtn = doc.querySelector('.menu-btn');
  var drawer = doc.getElementById('chapters');
  /* While the drawer is open, the page behind it takes no taps and is out of reach of the keyboard and of
     screen readers: everything beside the drawer, and beside each of its ancestors, is inert. */
  function setBehind(inert) {
    for (var el = drawer; el && el !== body; el = el.parentElement) {
      Array.prototype.forEach.call(el.parentElement.children, function (other) {
        if (other === el || other.tagName === 'SCRIPT') return;
        if (inert) other.setAttribute('inert', ''); else other.removeAttribute('inert');
      });
    }
  }
  /* focus() without preventScroll moves the page when the target sits in the sticky top bar: the page's
     scroll-padding-top counts that strip as out of view. The reader would lose their place. */
  function setDrawer(open, keepFocus) {
    if (!menuBtn || !drawer) return;
    body.classList.toggle('drawer-open', open);
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    setBehind(open);
    if (open) {
      var current = drawer.querySelector('.current .layer') || drawer.querySelector('a');
      if (current) {
        /* The drawer opens from its top, where Close is: a Tab that wrapped to its last link, or a swipe, may
           have left it scrolled. Only a current chapter that is out of view moves it. */
        drawer.scrollTop = 0;
        current.focus({ preventScroll: true });
        var top = current.getBoundingClientRect().top;
        if (top < 0 || top > drawer.clientHeight - 60) drawer.scrollTop += top - drawer.clientHeight / 3;
      }
    } else if (!keepFocus) {
      menuBtn.focus({ preventScroll: true });
    }
  }
  if (menuBtn && drawer) {
    menuBtn.addEventListener('click', function () { setDrawer(!body.classList.contains('drawer-open')); });
    drawer.addEventListener('click', function (e) {
      if (e.target.closest('[data-close-drawer]')) setDrawer(false);
      else if (e.target.closest('a') && body.classList.contains('drawer-open')) setDrawer(false, true);
    });
    drawer.addEventListener('keydown', function (e) { if (body.classList.contains('drawer-open')) wrapTab(e, drawer); });
    doc.addEventListener('click', function (e) {
      if (body.classList.contains('drawer-open') && !drawer.contains(e.target) && !menuBtn.contains(e.target)) setDrawer(false);
    });
    /* On a wider window, or a tablet turned to landscape, the drawer is the sidebar again: its state must not
       stay behind and nothing may stay inert. */
    var wide = window.matchMedia ? window.matchMedia('(min-width: 961px)') : null;
    var onWide = function () { if (wide.matches && body.classList.contains('drawer-open')) setDrawer(false, true); };
    if (wide && wide.addEventListener) wide.addEventListener('change', onWide); else if (wide && wide.addListener) wide.addListener(onWide);
  } else if (menuBtn) {
    /* The home page has no sidebar: the button jumps to the chapter column. It opens nothing, so it must not say "collapsed". */
    menuBtn.removeAttribute('aria-expanded');
    menuBtn.removeAttribute('aria-controls');
    menuBtn.addEventListener('click', function () {
      var col = doc.querySelector('.column');
      if (col) { col.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' }); var a = col.querySelector('a'); if (a) a.focus({ preventScroll: true }); }
    });
  }
  doc.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && body.classList.contains('drawer-open')) setDrawer(false);
  });

  /* ---------- The top bar is always in view: the focus arriving in it must not move the page ----------
     The browser scrolls a newly focused control "into view" and reckons with the bar's place at the top of the document,
     so a Tab into the bar from further down sent the page to its top. The page goes back to where it was. */
  var barEl = doc.querySelector('.topbar');
  var lastY = window.scrollY;
  window.addEventListener('scroll', function () { lastY = window.scrollY; }, { passive: true });
  if (barEl) barEl.addEventListener('focusin', function () {
    var y = lastY;
    requestAnimationFrame(function () { if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y); });
  });

  /* ---------- Highlight the section in view ---------- */
  var spyLinks = doc.querySelectorAll('[data-spy]');
  if (spyLinks.length) {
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
      spyLinks.forEach(function (a) {
        var on = a.getAttribute('data-spy') === id;
        a.classList.toggle('active', on);
        if (on) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current');
      });
    }
    /* A jump to a short section leaves the next heading in the upper part of the window too: the section jumped to
       stays marked until the reader moves the page. */
    var held = null;
    var hold = function () {
      var id = decodeURIComponent(location.hash.slice(1));
      if (id && seen[id]) { held = id; mark(id); }
    };
    window.addEventListener('hashchange', hold);
    ['wheel', 'touchmove', 'keydown', 'mousedown'].forEach(function (type) {
      window.addEventListener(type, function () { held = null; }, { passive: true });
    });
    spyLinks.forEach(function (a) { a.addEventListener('click', function () { setTimeout(hold, 0); }); });
    var compute = function () {
      if (held) { mark(held); return; }
      var top = null;
      for (var i = 0; i < heads.length; i++) {
        var r = heads[i].getBoundingClientRect();
        if (r.top < window.innerHeight * 0.35) top = heads[i].id;
      }
      mark(top || (heads[0] && heads[0].id));
    };
    /* Once a frame at most, on every scroll: a mark set only when a heading crossed a line went stale after the End key,
       a long scroll or a link within the page. */
    var due = false;
    var later = function () {
      if (due) return;
      due = true;
      requestAnimationFrame(function () { due = false; compute(); });
    };
    window.addEventListener('scroll', later, { passive: true });
    window.addEventListener('resize', later);
    compute();
    hold();
  }

  /* ---------- Search ---------- */
  var input = doc.getElementById('q');
  var box = doc.getElementById('search-results');
  var list = doc.getElementById('search-list') || box; /* the listbox inside the panel */
  var live = doc.getElementById('search-status');
  var liveTimer = 0;
  /* Tell a screen reader how the search stands, once typing pauses. */
  function announce(text) {
    if (!live) return;
    clearTimeout(liveTimer);
    if (!text) { live.textContent = ''; return; }
    liveTimer = setTimeout(function () { live.textContent = text; }, 400);
  }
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
          index = data.map(function (d) { d.lt = fold(d.t); d.lx = fold(d.x); d.lp = fold(d.p); d.lkk = fold(d.kk || ''); d.lk = fold(d.k || ''); return d; });
          return index;
        })
        .catch(function () { loading = null; return []; });
    }
    return loading;
  }
  function escapeHtml(s) { return s.replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  /* What a visitor types and what the notes say are compared in one form: lower case, with hyphens and slashes read as spaces
     ("spare-wheel" and "spare wheel", "195/55" and "195 55"). The replacement keeps the length, so positions still fit the text. */
  function fold(s) { return s.toLowerCase().replace(/[-\u2010-\u2015\/]/g, ' '); }
  /* How a word is found in a field: 2 as a whole word, 1 as the start of a word, 0 not at all. The middle of a word never
     counts ("PLA" is not in "templates"), except in Japanese, which writes no spaces between words. */
  var EDGE = '[^a-z0-9\u00c0-\u024f]';
  function matcher(t) {
    var plain = /^[\x00-\u024f]+$/.test(t);
    var core = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var start = new RegExp('(^|' + EDGE + ')' + core);
    var whole = new RegExp('(^|' + EDGE + ')' + core + '($|' + EDGE + ')');
    return function (field) {
      if (!field) return 0;
      if (!plain) return field.indexOf(t) >= 0 ? 2 : 0;
      return whole.test(field) ? 2 : (start.test(field) ? 1 : 0);
    };
  }
  function wordRe(t) { return new RegExp('(^|' + EDGE + ')' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); }
  function highlight(text, terms) {
    /* Mark on the text as written, then escape each piece: marking escaped text would cut "&amp;" in two. */
    var lower = fold(text), marks = [];
    terms.forEach(function (t) {
      if (t.length < 2) return;
      var plain = /^[\x00-\u024f]+$/.test(t), from = 0, at;
      while ((at = lower.indexOf(t, from)) >= 0) {
        /* Only where a word starts, as in the search itself. */
        if (!plain || at === 0 || new RegExp(EDGE).test(lower.charAt(at - 1))) marks.push([at, at + t.length]);
        from = at + t.length;
      }
    });
    if (!marks.length) return escapeHtml(text);
    marks.sort(function (a, b) { return a[0] - b[0]; });
    var out = '', pos = 0;
    marks.forEach(function (m) {
      if (m[1] <= pos) return;
      var from = Math.max(m[0], pos);
      out += escapeHtml(text.slice(pos, from)) + '<mark>' + escapeHtml(text.slice(from, m[1])) + '</mark>';
      pos = m[1];
    });
    return out + escapeHtml(text.slice(pos));
  }
  function snippet(d, terms) {
    var x = d.x;
    var pos = -1;
    /* Start at a whole word if one of the words stands alone somewhere, else at its first appearance inside a word. */
    for (var i = 0; i < terms.length && pos < 0; i++) { var m = wordRe(terms[i]).exec(d.lx); if (m) pos = m.index + m[1].length; }
    for (i = 0; i < terms.length && pos < 0; i++) if (!/^[\x00-\u024f]+$/.test(terms[i])) pos = d.lx.indexOf(terms[i]);
    /* Cut at spaces, so that a snippet does not start or end in the middle of a word. */
    var start = pos < 0 ? 0 : Math.max(0, pos - 50);
    var sp = start > 0 ? x.indexOf(' ', start) : -1;
    if (sp >= 0 && sp < pos) start = sp + 1;
    var end = start + (pos < 0 ? 140 : 160);
    var cut = end < x.length ? x.lastIndexOf(' ', end) : -1;
    if (cut > start + 80) end = cut;
    return (start > 0 ? '…' : '') + x.slice(start, end) + (end < x.length ? '…' : '');
  }
  /* A word nobody wrote: the nearest word of a title or of the index's extra words, one letter away ("speeker", "dinamat"). */
  var vocab = null;
  function nearest(t) {
    if (t.length < 5) return '';
    if (!vocab) {
      vocab = {};
      index.forEach(function (d) { (d.lt + ' ' + d.lkk + ' ' + d.lk).split(/[^a-z0-9\u00c0-\uffff]+/).forEach(function (w) { if (w.length >= 4) vocab[w] = 1; }); });
    }
    var best = '';
    Object.keys(vocab).some(function (w) {
      if (Math.abs(w.length - t.length) > 1 || w.charAt(0) !== t.charAt(0)) return false;
      var i = 0, j = 0, edits = 0;
      while (i < w.length && j < t.length) {
        if (w.charAt(i) === t.charAt(j)) { i++; j++; continue; }
        if (++edits > 1) return false;
        if (w.length > t.length) i++; else if (w.length < t.length) j++; else { i++; j++; }
      }
      if (edits + (w.length - i) + (t.length - j) > 1) return false;
      best = w;
      return true;
    });
    return best;
  }
  var loose = false, meant = '';
  function search(q) {
    var terms = fold(q).split(/\s+/).filter(Boolean);
    loose = false; meant = '';
    var corrected = false;
    if (!terms.length) return [];
    /* A word found nowhere is replaced by its nearest neighbour, if it has one. */
    terms = terms.map(function (t) {
      var has = matcher(t);
      if (index.some(function (d) { return has(d.lt) || has(d.lkk) || has(d.lk) || has(d.lx); })) return t;
      var n = nearest(t);
      if (n) corrected = true;
      return n || t;
    });
    if (corrected) meant = terms.join(' ');
    var phrase = terms.join(' ');
    var found = terms.map(matcher);
    /* Points for a whole word and for the start of a word: in the title, the strong extra words, the weak ones, the text. */
    var POINTS = [[12, 5], [10, 4], [6, 2], [6, 1]];
    function rank(need) {
      var scored = [];
      index.forEach(function (d) {
        var score = 0, hits = 0;
        for (var i = 0; i < terms.length; i++) {
          var s = 0;
          var extra = 0;
          [d.lt, d.lkk, d.lk, d.lx].forEach(function (field, f) {
            var m = found[i](field);
            if (!m) return;
            /* The strong and the weak extra words say the same thing twice: the better of the two counts. */
            if (f === 1 || f === 2) extra = Math.max(extra, POINTS[f][2 - m]); else s += POINTS[f][2 - m];
          });
          s += extra;
          if (found[i](d.lp)) s += 2;
          if (s) hits++;
          score += s;
        }
        if (hits < need) return;
        if (terms.length > 1) score += (d.lt.indexOf(phrase) >= 0 ? 10 : 0) + (d.lkk.indexOf(phrase) >= 0 ? 8 : 0) + (d.lx.indexOf(phrase) >= 0 ? 4 : 0);
        /* Among equals, the page itself comes before its sections. */
        if (d.u.indexOf('#') < 0) score += 1;
        scored.push({ d: d, s: score + hits * 30 });
      });
      scored.sort(function (a, b) { return b.s - a.s; });
      return scored.slice(0, 8).map(function (r) { return r.d; });
    }
    var all = rank(terms.length);
    if (all.length || terms.length < 2) { searchTerms = terms; return all; }
    /* No section has every word: show the ones that have most of them, and say so. */
    loose = true;
    searchTerms = terms;
    return rank(1);
  }
  var searchTerms = [];
  /* Japanese text in a result gets lang="ja", so that a screen reader reads it with the right voice. */
  function jaRuns(markup) { return markup.replace(/[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]+/g, '<span lang="ja">$&</span>'); }
  function render(q) {
    if (!box) return;
    results = search(q);
    var terms = searchTerms;
    sel = -1;
    input.removeAttribute('aria-activedescendant');
    if (!q.trim()) { close(); return; }
    var none = box.querySelector('.empty');
    if (none) none.remove();
    if (!results.length) {
      /* The "nothing found" line is no option: it stands beside the listbox, which is hidden while it is empty. */
      var nothing = 'Nothing found for “' + q + '”. Try a part name, a code like ZCEDS, or a word like spare.';
      list.innerHTML = '';
      if (list !== box) list.hidden = true;
      box.insertAdjacentHTML('beforeend', '<div class="empty">' + escapeHtml(nothing) + '</div>');
      announce(nothing);
    } else {
      list.hidden = false;
      list.innerHTML = results.map(function (d, i) {
        var c = d.c ? 'var(--s' + d.c + ')' : 'var(--rule-strong)';
        return '<a href="' + d.u + '" role="option" id="sr-' + i + '" aria-selected="false"><span class="sw" style="background:' + c + '"></span><span><span class="r-title">' +
          jaRuns(highlight(d.t, terms)) + '</span><span class="r-page"> ' + escapeHtml(d.p) + '</span><span class="r-snip" style="display:block">' + jaRuns(highlight(snippet(d, terms), terms)) + '</span></span></a>';
      }).join('');
      var count = results.length === 1 ? '1 result.' : results.length + ' results.';
      var note = meant ? 'Showing results for “' + meant + '”.' : (loose ? 'No section has all of these words. The closest:' : '');
      if (note && list !== box) list.insertAdjacentHTML('beforebegin', '<div class="empty">' + escapeHtml(note) + '</div>');
      announce(note ? note + ' ' + count : count);
    }
    box.hidden = false;
    /* A combobox is expanded only while it has options to move through. */
    input.setAttribute('aria-expanded', results.length ? 'true' : 'false');
    fit();
  }
  /* On a phone the keyboard covers the lower half of the screen: keep the list above it, so that every result can be scrolled to. */
  function fit() {
    var vv = window.visualViewport;
    if (!vv || !box || box.hidden || vv.scale > 1.01) return;
    var room = vv.offsetTop + vv.height - box.getBoundingClientRect().top - 8;
    box.style.maxHeight = room > 120 && room < Math.min(window.innerHeight * 0.7, 560) ? Math.floor(room) + 'px' : '';
  }
  if (window.visualViewport) window.visualViewport.addEventListener('resize', fit);
  function close() {
    if (box) { box.hidden = true; list.innerHTML = ''; var none = box.querySelector('.empty'); if (none) none.remove(); }
    if (input) { input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }
    announce('');
  }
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
  /* While the focus is in the search, nothing may move the page: at every keystroke, and at every Tab to a result or to
     Close, the browser scrolls the caret or the control "into view" by the page's scroll-padding-top, although the
     search already shows in the sticky top bar. So that padding is 0 until the focus leaves. */
  function keepPlace(on) { doc.documentElement.style.scrollPaddingTop = on ? '0px' : ''; }
  function openSearch() { topbar.classList.add('search-open'); if (toggle) toggle.setAttribute('aria-expanded', 'true'); input.focus({ preventScroll: true }); load(); }
  function closeSearch(keepFocus) {
    topbar.classList.remove('search-open'); close(); if (input) input.value = '';
    if (toggle) { toggle.setAttribute('aria-expanded', 'false'); if (!keepFocus) toggle.focus({ preventScroll: true }); }
  }
  /* A result was chosen: put the top bar back, also when the result is further down this same page. The page gets its
     scroll-padding back before the jump: a result that had the focus is taken away without a focusout. */
  function leave() { if (topbar && topbar.classList.contains('search-open')) closeSearch(true); else close(); input.blur(); keepPlace(false); }
  if (toggle && topbar && input) toggle.addEventListener('click', openSearch);
  if (closeBtn) closeBtn.addEventListener('click', function () { closeSearch(); });
  if (input && box) {
    var searchBox = input.closest('.search') || input.parentNode;
    /* Phone keyboards: a Search key, and no auto-correction of codes such as ZCEDS or UD-K536. */
    input.setAttribute('enterkeyhint', 'search');
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('autocorrect', 'off');
    /* On a phone the open search lies over the top bar: Tab stays in it until Esc or Close. */
    /* Set while the focus is handed back to the field without reopening the list. */
    var quiet = false;
    searchBox.addEventListener('keydown', function (e) {
      /* Esc from a result or from Close: the list closes and the field has the focus. The field handles its own Esc below. */
      if (e.key === 'Escape' && e.target !== input) {
        e.preventDefault();
        if (topbar && topbar.classList.contains('search-open')) closeSearch(); else { close(); quiet = true; input.focus({ preventScroll: true }); quiet = false; }
        return;
      }
      if (topbar && topbar.classList.contains('search-open') && closeBtn && closeBtn.getClientRects().length) wrapTab(e, searchBox);
    });
    searchBox.addEventListener('focusin', function () { keepPlace(true); });
    searchBox.addEventListener('focusout', function (e) {
      if (e.relatedTarget && searchBox.contains(e.relatedTarget)) return;
      keepPlace(false);
      /* Results left open would cover the links that Tab reaches next. */
      if (e.relatedTarget) close();
    });
    /* The shortcut is Ctrl+K, or Cmd+K on Apple devices. A lone "/" would also fire for speech input (WCAG 2.1.4). */
    var apple = /Mac|iPhone|iPad/.test(navigator.platform || '');
    if (apple) {
      input.setAttribute('aria-keyshortcuts', 'Meta+K');
      var hint = searchBox.querySelector('kbd');
      if (hint) hint.textContent = '⌘K';
    }
    /* The list closes on a tap outside it; it comes back when the field is tapped or focused again. */
    var again = function () { if (quiet) return; load().then(function () { if (input.value.trim() && box.hidden) render(input.value); }); };
    input.addEventListener('focus', again);
    input.addEventListener('click', again);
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
        if (pick) { e.preventDefault(); var href = pick.getAttribute('href'); leave(); location.href = href; }
      } else if (e.key === 'Escape') { if (topbar && topbar.classList.contains('search-open')) closeSearch(); else { input.value = ''; close(); } }
    });
    doc.addEventListener('click', function (e) { if (!e.target.closest('.search')) close(); });
    box.addEventListener('click', function (e) { if (e.target.closest('a')) leave(); });
    doc.addEventListener('keydown', function (e) {
      if ((e.key === 'k' || e.key === 'K') && (apple ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        /* With the chapters drawer open the top bar is inert: the drawer closes first. */
        if (body.classList.contains('drawer-open')) setDrawer(false, true);
        if (toggle && getComputedStyle(toggle).display !== 'none') openSearch(); else input.focus({ preventScroll: true });
        /* An earlier query is selected, so that typing replaces it. */
        input.select();
      }
    });
  }

  /* ---------- Wide tables: say which side has more to scroll to; a Tab stop and a named region only while they scroll sideways ---------- */
  var tables = doc.querySelectorAll('.tbl');
  function cue(t) {
    var more = t.scrollWidth - t.clientWidth;
    /* site.css fades the table out on the side where more of it is. */
    t.classList.toggle('more-right', more > 1 && t.scrollLeft < more - 1);
    t.classList.toggle('more-left', more > 1 && t.scrollLeft > 1);
    /* build.py makes every wrapper a named region that Tab reaches, so that a wide table can be scrolled by keyboard
       without this script. A table that fits needs neither. The wrapper that has the focus is left as it is: it
       would lose the focus with its tabindex. */
    if ((more > 1) === t.hasAttribute('tabindex') || t === doc.activeElement) return;
    if (more > 1) {
      t.setAttribute('tabindex', '0');
      t.setAttribute('role', 'region');
      t.setAttribute('aria-label', t.getAttribute('data-name'));
    } else {
      t.removeAttribute('tabindex');
      t.removeAttribute('role');
      t.removeAttribute('aria-label');
    }
  }
  if (tables.length) {
    /* Widths change when the fonts arrive, when the phone is turned and when the window is resized. */
    var watch = 'ResizeObserver' in window ? new ResizeObserver(function (entries) {
      entries.forEach(function (entry) { cue(entry.target.closest('.tbl')); });
    }) : null;
    tables.forEach(function (t) {
      t.setAttribute('data-name', t.getAttribute('aria-label') || 'Table');
      t.addEventListener('scroll', function () { cue(t); }, { passive: true });
      if (watch) { watch.observe(t); if (t.firstElementChild) watch.observe(t.firstElementChild); }
      else cue(t);
    });
    if (!watch) {
      var cueAll = function () { tables.forEach(cue); };
      window.addEventListener('load', cueAll);
      window.addEventListener('resize', cueAll);
      if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(cueAll);
    }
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
  /* Buttons for what dragging and pinching do: the model turns, tilts and zooms by single presses too. */
  var KEY_ICONS = {
    left: 'M11.5 4.5 6 10l5.5 5.5', right: 'M8.5 4.5 14 10l-5.5 5.5', up: 'M4.5 11.5 10 6l5.5 5.5', down: 'M4.5 8.5 10 14l5.5-5.5',
    plus: 'M10 4.5v11M4.5 10h11', minus: 'M4.5 10h11'
  };
  function viewerKeys(mv, stage) {
    var bar = doc.createElement('div');
    bar.className = 'viewer-keys';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Turn, tilt and zoom the 3D model');
    /* Each: what it is called, its picture, and what it adds to the angle round the model and to the angle from above, and
       what it does to the distance. The directions are those of the viewer's own arrow keys. */
    [['Turn', [['Turn left', 'left', 0.3927, 0, 1], ['Turn right', 'right', -0.3927, 0, 1]]],
     ['Tilt', [['Tilt up', 'up', 0, 0.2618, 1], ['Tilt down', 'down', 0, -0.2618, 1]]],
     ['Zoom', [['Zoom in', 'plus', 0, 0, 0.8], ['Zoom out', 'minus', 0, 0, 1.25]]]].forEach(function (set) {
      var group = doc.createElement('span');
      group.className = 'keyset';
      var name = doc.createElement('span');
      name.textContent = set[0];
      name.setAttribute('aria-hidden', 'true');
      group.appendChild(name);
      set[1].forEach(function (k) {
        var b = doc.createElement('button');
        b.type = 'button';
        b.setAttribute('aria-label', k[0]);
        b.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="' + KEY_ICONS[k[1]] + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        b.addEventListener('click', function () {
          var o = mv.getCameraOrbit();
          mv.cameraOrbit = (o.theta + k[2]) + 'rad ' + (o.phi + k[3]) + 'rad ' + (o.radius * k[4]) + 'm';
          /* With reduced motion the camera does not glide to the new view: it is there at once. */
          if (calm && mv.jumpCameraToGoal) mv.jumpCameraToGoal();
        });
        group.appendChild(b);
      });
      bar.appendChild(group);
    });
    stage.insertAdjacentElement('afterend', bar);
    /* The line in the head said how to load the model: now it says how to move it. */
    var hint = stage.parentElement.querySelector('.viewer-head .muted');
    if (hint) hint.textContent = hint.textContent.replace('Loads when you press the button. Then drag', 'Drag');
  }

  doc.querySelectorAll('[data-model]').forEach(function (btn) {
    var label = btn.querySelector('[data-label]') || btn.lastChild;
    var status = btn.closest('.viewer') && btn.closest('.viewer').querySelector('[role="status"]');
    function say(text) { label.textContent = text; if (status) status.textContent = text; }
    var tries = 0;
    btn.addEventListener('click', function () {
      /* aria-disabled, not disabled: a disabled button would drop the keyboard focus while the viewer loads */
      if (btn.getAttribute('aria-disabled') === 'true') return;
      var stage = btn.parentElement;
      btn.setAttribute('aria-disabled', 'true');
      /* Without WebGL the viewer would fetch a megabyte and then show an empty box: keep the picture and say so. */
      var probe = doc.createElement('canvas');
      if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) { say('3D is not available in this browser'); return; }
      say('Loading the 3D model…');
      loadViewer().then(function () {
        var mv = doc.createElement('model-viewer');
        /* The viewer remembers a download that failed by its address and answers every later try from that memory:
           another try gets another address. The part after "#" is not sent to the server. */
        mv.setAttribute('src', btn.getAttribute('data-model') + (tries ? '#try-' + tries : ''));
        mv.setAttribute('alt', btn.getAttribute('data-alt') || '3D model');
        mv.setAttribute('camera-controls', '');
        mv.setAttribute('touch-action', 'pan-y');
        mv.setAttribute('shadow-intensity', '0.6');
        mv.setAttribute('exposure', '1.1');
        mv.setAttribute('interaction-prompt', 'none');
        var orbit = btn.getAttribute('data-orbit');
        if (orbit) mv.setAttribute('camera-orbit', orbit);
        /* Hand the keyboard focus from the stage to the model, once the model can take it. */
        var handOver = function () {
          var inner = mv.shadowRoot && mv.shadowRoot.querySelector('[tabindex="0"]');
          if (inner && doc.activeElement === stage) inner.focus({ preventScroll: true });
        };
        /* The preview picture and the button stay until the model has arrived. Then the button goes away: if it had
           the keyboard focus, the stage holds it for the model. */
        mv.addEventListener('load', function () {
          if (doc.activeElement === btn) { stage.setAttribute('tabindex', '-1'); stage.focus({ preventScroll: true }); }
          Array.prototype.slice.call(stage.children).forEach(function (el) { if (el !== mv) el.remove(); });
          stage.classList.add('loaded');
          viewerKeys(mv, stage);
          handOver();
        });
        mv.addEventListener('poster-dismissed', function () {
          if (status) status.textContent = 'The 3D model has loaded.';
          handOver();
        });
        /* If the model does not arrive, the button offers another try. It is still there, and so is the focus. */
        mv.addEventListener('error', function () {
          if (mv.loaded) return;
          mv.remove();
          tries++;
          btn.removeAttribute('aria-disabled');
          say('Could not load the model. Try again');
        });
        stage.appendChild(mv);
      }).catch(function () {
        btn.removeAttribute('aria-disabled');
        say('Could not load the viewer. Try again');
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
      f.referrerPolicy = 'strict-origin-when-cross-origin';
      btn.replaceWith(f);
      /* The button is gone: the keyboard goes on to the player, also when the press did not leave the focus on the
         button. The player stands where the button stood, so the page stays where it is. */
      f.focus({ preventScroll: true });
    });
  });

  /* ---------- Photo gallery ---------- */
  var gallery = doc.querySelector('[data-gallery]');
  if (gallery && typeof HTMLDialogElement === 'function') {
    var links = Array.prototype.slice.call(gallery.querySelectorAll('a'));
    var dlg = doc.createElement('dialog');
    dlg.className = 'lightbox';
    dlg.setAttribute('aria-label', 'Photo');
    dlg.setAttribute('aria-describedby', 'lightbox-caption');
    /* The caption is a live region: Previous and Next change the photo without moving the focus. */
    dlg.innerHTML = '<figure><img alt=""><figcaption id="lightbox-caption" aria-live="polite"></figcaption></figure><div class="lb-bar"><button type="button" data-lb="prev">Previous</button><button type="button" data-lb="close">Close</button><button type="button" data-lb="next">Next</button></div>';
    body.appendChild(dlg);
    links.forEach(function (a) { a.setAttribute('aria-haspopup', 'dialog'); });
    var img = dlg.querySelector('img');
    var cap = dlg.querySelector('figcaption');
    var at = 0;
    var opener = null;
    var wait = 0;
    function show(i) {
      at = (i + links.length) % links.length;
      var a = links[at];
      /* On a slow connection the photo before stays up for a moment: dim it until the new one has arrived. */
      clearTimeout(wait);
      wait = setTimeout(function () { img.style.opacity = '0.35'; }, 150);
      img.onload = img.onerror = function () { clearTimeout(wait); img.style.opacity = ''; };
      img.src = a.getAttribute('href');
      if (img.complete) img.onload();
      img.alt = a.querySelector('img').alt;
      cap.textContent = a.getAttribute('data-caption') + ' (' + (at + 1) + ' of ' + links.length + ')';
    }
    links.forEach(function (a, i) {
      a.addEventListener('click', function (e) { e.preventDefault(); opener = a; show(i); dlg.showModal(); });
    });
    dlg.addEventListener('close', function () { if (opener) opener.focus({ preventScroll: true }); });
    /* Swipe left or right for the next or the previous photo; not while the page is pinched larger. */
    var sx = null;
    var sy = 0;
    dlg.addEventListener('touchstart', function (e) {
      var zoomed = window.visualViewport && window.visualViewport.scale > 1.01;
      if (e.touches.length === 1 && !zoomed) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; } else sx = null;
    }, { passive: true });
    dlg.addEventListener('touchend', function (e) {
      if (sx === null) return;
      var dx = e.changedTouches[0].clientX - sx;
      var dy = e.changedTouches[0].clientY - sy;
      sx = null;
      if (Math.abs(dx) > 48 && Math.abs(dx) > 2 * Math.abs(dy)) show(at + (dx < 0 ? 1 : -1));
    }, { passive: true });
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

  /* ---------- Charts: a readout of the values under the pointer, or stepped through with the arrow keys.
     Every value is also in the table under the chart, so the readout only adds convenience. ---------- */
  Array.prototype.forEach.call(doc.querySelectorAll('.chart[data-chart]'), function (wrap) {
    var tip = doc.createElement('div');
    tip.className = 'chart-tip';
    tip.hidden = true;
    tip.setAttribute('aria-hidden', 'true');
    wrap.appendChild(tip);
    var cur = -1;
    function shown() {
      var svgs = wrap.querySelectorAll('svg[data-items]');
      for (var i = 0; i < svgs.length; i++) if (svgs[i].getBoundingClientRect().width > 0) return svgs[i];
      return null;
    }
    function itemsOf(svg) {
      if (!svg.chartItems) svg.chartItems = JSON.parse(svg.getAttribute('data-items'));
      return svg.chartItems;
    }
    function mark(svg, i) {
      Array.prototype.forEach.call(svg.querySelectorAll('[data-i]'), function (el) { el.classList.toggle('on', +el.getAttribute('data-i') === i); });
      svg.classList.toggle('hovering', i >= 0);
    }
    function show(svg, i) {
      var it = itemsOf(svg)[i];
      if (!it) return;
      cur = i;
      var line = svg.querySelector('.xhair');
      if (line) { line.setAttribute('x1', it.x); line.setAttribute('x2', it.x); line.classList.add('on'); }
      mark(svg, i);
      /* values lead, names follow; text goes in as text */
      tip.textContent = '';
      it.lines.forEach(function (l, k) {
        var row = doc.createElement('div');
        if (k === 0) row.className = 'head';
        var b = doc.createElement('b');
        b.textContent = l[0];
        row.appendChild(b);
        row.appendChild(doc.createTextNode(' ' + l[1]));
        tip.appendChild(row);
      });
      tip.hidden = false;
      var m = svg.getScreenCTM();
      if (!m) return;
      var box = wrap.getBoundingClientRect();
      var px = m.a * it.x + m.c * it.y + m.e - box.left, py = m.b * it.x + m.d * it.y + m.f - box.top;
      var w = tip.offsetWidth, h = tip.offsetHeight;
      var left = px + 14;
      if (left + w > box.width) left = Math.max(0, px - 14 - w);
      var top = py - h - 12;
      if (top < 0) top = py + 14;
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    }
    function hide() {
      cur = -1;
      tip.hidden = true;
      Array.prototype.forEach.call(wrap.querySelectorAll('svg[data-items]'), function (svg) {
        mark(svg, -1);
        var line = svg.querySelector('.xhair');
        if (line) line.classList.remove('on');
      });
    }
    function readAt(e) {
      var svg = shown();
      var m = svg && svg.getScreenCTM();
      if (!m) return;
      var p = svg.createSVGPoint();
      p.x = e.clientX;
      p.y = e.clientY;
      p = p.matrixTransform(m.inverse());
      var area = JSON.parse(svg.getAttribute('data-plot')), across = svg.getAttribute('data-axis') !== 'y';
      if (p.x < area[0] || p.x > area[2] || p.y < area[1] || p.y > area[3]) { hide(); return; }
      var best = -1, gap = Infinity;
      itemsOf(svg).forEach(function (it, i) {
        var d = across ? Math.abs(it.x - p.x) : Math.abs(it.y - p.y);
        if (d < gap) { gap = d; best = i; }
      });
      if (best !== cur) show(svg, best);
    }
    /* a mouse reads as it moves; a finger reads where it taps */
    wrap.addEventListener('pointermove', readAt);
    wrap.addEventListener('pointerdown', readAt);
    wrap.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hide(); });
    wrap.addEventListener('focus', function () { var svg = shown(); if (svg) show(svg, cur < 0 ? 0 : cur); });
    wrap.addEventListener('blur', hide);
    wrap.addEventListener('keydown', function (e) {
      var svg = shown();
      if (!svg) return;
      var last = itemsOf(svg).length - 1, across = svg.getAttribute('data-axis') !== 'y';
      var next = across ? 'ArrowRight' : 'ArrowDown', prev = across ? 'ArrowLeft' : 'ArrowUp', to = null;
      if (e.key === next) to = Math.min(last, cur + 1);
      else if (e.key === prev) to = Math.max(0, cur - 1);
      else if (e.key === 'Home') to = 0;
      else if (e.key === 'End') to = last;
      else if (e.key === 'Escape') { hide(); return; }
      if (to === null) return;
      e.preventDefault();
      show(svg, to);
    });
  });

  /* ---------- Print: folded answers are printed too ---------- */
  var folded = [];
  window.addEventListener('beforeprint', function () {
    folded = Array.prototype.slice.call(doc.querySelectorAll('details:not([open])'));
    folded.forEach(function (d) { d.open = true; });
  });
  window.addEventListener('afterprint', function () { folded.forEach(function (d) { d.open = false; }); folded = []; });
})();
