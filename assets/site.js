/* ProductGurus: motion layer. No dependencies. Respects prefers-reduced-motion. */
(function(){
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* 1. Headline words rise in once, on load. Wraps words in spans; keeps inline markup. */
  var h1 = document.querySelector('main h1, header h1');
  if (h1 && !reduce) {
    var i = 0;
    var walk = function(node){
      Array.prototype.slice.call(node.childNodes).forEach(function(n){
        if (n.nodeType === 3) {
          var frag = document.createDocumentFragment();
          n.nodeValue.split(/(\s+)/).forEach(function(part){
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
            var s = document.createElement('span'); s.className = 'w'; s.textContent = part;
            s.style.animationDelay = (60 + i * 55) + 'ms'; i++; frag.appendChild(s);
          });
          node.replaceChild(frag, n);
        } else if (n.nodeType === 1 && n.tagName !== 'BR') { walk(n); }
      });
    };
    walk(h1);
  }

  /* 2. Reveal on scroll, short and once */
  var els = document.querySelectorAll('[data-reveal]');
  if (reduce || !('IntersectionObserver' in window)) {
    els.forEach(function(el){ el.classList.add('in'); });
  } else {
    var io = new IntersectionObserver(function(entries){
      entries.forEach(function(e){
        if (!e.isIntersecting) return;
        var el = e.target, parent = el.parentNode;
        var sibs = Array.prototype.filter.call(parent.children, function(c){ return c.hasAttribute('data-reveal') && !c.classList.contains('in'); });
        el.style.transitionDelay = Math.min(sibs.indexOf(el), 4) * 60 + 'ms';
        el.classList.add('in');
        io.unobserve(el);
      });
    }, { threshold: .08, rootMargin: '0px 0px -6% 0px' });
    els.forEach(function(el){ io.observe(el); });
    document.querySelectorAll('.grid3, .stats, .svc, .work, .steps, .faq, .deliv, .nums, .cs-rel, .pg-work, .art-related').forEach(function(g){
      Array.prototype.forEach.call(g.children, function(c){
        if (c.hasAttribute('data-reveal')) return;
        c.setAttribute('data-reveal', '');
        io.observe(c);
      });
    });
  }

  /* 3. The italic phrase gets its amber rule drawn in when it enters view */
  var hls = document.querySelectorAll('.hl, .grad, .pg-em');
  if (reduce || !('IntersectionObserver' in window)) {
    hls.forEach(function(el){ el.classList.add('lit'); });
  } else {
    var hio = new IntersectionObserver(function(entries){
      entries.forEach(function(e){ if (e.isIntersecting) { e.target.classList.add('lit'); hio.unobserve(e.target); } });
    }, { threshold: .9 });
    hls.forEach(function(el){ hio.observe(el); });
  }

  /* 4. Numbers count up when they scroll into view */
  var nums = document.querySelectorAll('.stat b, .nums b, .pg-fig b');
  if (!reduce && 'IntersectionObserver' in window) {
    var cio = new IntersectionObserver(function(entries){
      entries.forEach(function(e){
        if (!e.isIntersecting) return;
        cio.unobserve(e.target);
        var el = e.target, raw = el.textContent.trim(), m = raw.match(/^([^\d]*)(\d[\d,]*)(.*)$/);
        if (!m) return;
        var pre = m[1], target = parseInt(m[2].replace(/,/g,''), 10), post = m[3], start = performance.now(), dur = 800;
        if (isNaN(target) || target === 0) return;
        el.style.fontVariantNumeric = 'tabular-nums';
        (function step(now){
          var p = Math.min(1, (now - start) / dur), ease = 1 - Math.pow(1 - p, 3);
          el.textContent = pre + Math.round(ease * target).toLocaleString('en-CA') + post;
          if (p < 1) requestAnimationFrame(step);
        })(start);
      });
    }, { threshold: .6 });
    nums.forEach(function(el){ cio.observe(el); });
  }

  /* 5. Share row on articles */
  var copyBtn = document.querySelector('.share-btn[data-share="copy"]');
  if (copyBtn) {
    copyBtn.addEventListener('click', function(){
      var url = location.href.split('#')[0], title = document.title;
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { navigator.share({ title: title, url: url }).catch(function(){}); return; }
      var done = function(){ copyBtn.textContent = 'Link copied'; copyBtn.classList.add('done'); setTimeout(function(){ copyBtn.textContent = 'Copy link'; copyBtn.classList.remove('done'); }, 2200); };
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, function(){ prompt('Copy this link', url); });
      else prompt('Copy this link', url);
    });
  }

  /* 6. Work page filter */
  var btns = document.querySelectorAll('.pg-fbtn');
  if (btns.length) {
    btns.forEach(function(b){ b.addEventListener('click', function(){
      btns.forEach(function(x){ x.classList.remove('act'); }); b.classList.add('act');
      var f = b.getAttribute('data-filter');
      document.querySelectorAll('.pg-wcard').forEach(function(c){ c.classList.toggle('hide', f !== 'all' && c.getAttribute('data-cat') !== f); });
    }); });
  }

  /* Six-card icons: only animate while the section is on screen. */
  var svc = document.querySelector('.svc');
  if (svc && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (en) { en.forEach(function (e) { svc.classList.toggle('playing', e.isIntersecting); }); }, { rootMargin: '80px' }).observe(svc);
  } else if (svc) { svc.classList.add('playing'); }

  /* Hero bands: the breathing amber circle only runs while its band is on screen. */
  var bands = document.querySelectorAll('.hero-dark, .page-hero, .cs-hero, .art-hero');
  if (bands.length && 'IntersectionObserver' in window) {
    var bio = new IntersectionObserver(function (en) { en.forEach(function (e) { e.target.classList.toggle('playing', e.isIntersecting); }); });
    bands.forEach(function (b) { bio.observe(b); });
  } else { bands.forEach(function (b) { b.classList.add('playing'); }); }

  /* Articles: a contents rail built from the section headings (shown on wide screens by CSS). */
  var body = document.querySelector('.art-body');
  var heads = body ? body.querySelectorAll('h2') : [];
  if (body && heads.length >= 3) {
    var nav = document.createElement('nav'); nav.className = 'art-toc'; nav.setAttribute('aria-label', 'On this page');
    var inner = document.createElement('div'); inner.className = 'art-toc-in';
    var h = document.createElement('p'); h.className = 'art-toc-h'; h.textContent = 'On this page'; inner.appendChild(h);
    var ol = document.createElement('ol'); var links = [];
    Array.prototype.forEach.call(heads, function (el, i) {
      if (!el.id) el.id = (el.textContent.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section') + '-' + (i + 1);
      var li = document.createElement('li'), a = document.createElement('a');
      a.href = '#' + el.id; a.textContent = el.textContent; li.appendChild(a); ol.appendChild(li); links.push(a);
    });
    inner.appendChild(ol);
    var share = document.querySelector('.art-hero .art-share');
    if (share) {
      var copy = share.cloneNode(true); copy.removeAttribute('data-reveal');
      var orig = share.querySelector('[data-share="copy"]'), mine = copy.querySelector('[data-share="copy"]');
      if (orig && mine) mine.addEventListener('click', function () { orig.click(); mine.classList.add('done'); mine.textContent = 'Copied'; setTimeout(function () { mine.classList.remove('done'); mine.textContent = 'Copy link'; }, 1800); });
      inner.appendChild(copy);
    }
    nav.appendChild(inner); body.insertBefore(nav, body.firstChild);
    var art = body.closest('.art'); if (art) art.classList.add('has-toc');
    if ('IntersectionObserver' in window) {
      var current = null;
      var io = new IntersectionObserver(function (en) {
        en.forEach(function (e) { if (e.isIntersecting) current = e.target.id; });
        links.forEach(function (a) { a.classList.toggle('on', a.getAttribute('href') === '#' + current); });
      }, { rootMargin: '-90px 0px -70% 0px' });
      Array.prototype.forEach.call(heads, function (el) { io.observe(el); });
    }
  }
})();

/* Six cards: on hover or focus each chess piece makes its own move, then walks back when you leave.
   Pawn and king take one step, rook and queen glide, the bishop arcs, the knight leaps an L.
   Each frame is [time, x, y, tilt in degrees, shadow width]; the shadow (the piece's ::after) stays
   on the ground and shrinks while the piece is in the air. */
(function () {
  'use strict';
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (typeof Element.prototype.animate !== 'function') return;
  var MOVES = {
    pawn:   { ms: 460, f: [[0, 0, 0, 0, 80], [.5, 6, -9, 3, 62], [1, 12, 0, 0, 80]] },
    king:   { ms: 480, f: [[0, 0, 0, 0, 80], [.5, 5, -7, 2, 66], [1, 10, 0, 0, 80]] },
    rook:   { ms: 560, f: [[0, 0, 0, 0, 80], [.18, -2, 0, -1.5, 80], [.8, 24, 0, 1.5, 80], [1, 22, 0, 0, 80]] },
    queen:  { ms: 620, f: [[0, 0, 0, 0, 80], [.18, -3, 0, -2, 80], [.8, 30, 0, 2, 80], [1, 28, 0, 0, 80]] },
    bishop: { ms: 560, f: [[0, 0, 0, 0, 80], [.5, 11, -15, 6, 58], [.85, 21, -1, 1, 78], [1, 20, 0, 0, 80]] },
    knight: { ms: 700, f: [[0, 0, 0, 0, 80], [.35, 0, -24, -6, 50], [.7, 20, -24, 8, 50], [1, 20, 0, 0, 80]] }
  };
  var EASE = 'cubic-bezier(.4,0,.2,1)';
  Array.prototype.forEach.call(document.querySelectorAll('.svcfam'), function (card) {
    var piece = card.querySelector('.piece'), img = piece && piece.querySelector('img');
    var kind = piece && (piece.className.match(/piece-(\w+)/) || [])[1], m = MOVES[kind];
    if (!img || !m) return;
    var body = m.f.map(function (k) {
      return { offset: k[0], easing: EASE, transform: 'translate(' + k[1] + 'px,' + k[2] + 'px) rotate(' + k[3] + 'deg)' };
    });
    var ground = m.f.map(function (k) {
      return { offset: k[0], easing: EASE, transform: 'translateX(' + k[1] + 'px) scale(' + (k[4] / 80).toFixed(3) + ')' };
    });
    var a = null;
    function go(forward) {
      if (card.hasAttribute('data-chess3d')) return;   // the 3D piece has taken over
      if (!a) {
        if (!forward) return;
        var opt = { duration: m.ms, fill: 'both' };
        a = [img.animate(body, opt), piece.animate(ground, Object.assign({ pseudoElement: '::after' }, opt))];
        return;
      }
      if ((a[0].playbackRate > 0) !== forward) a.forEach(function (x) { x.reverse(); });
    }
    card.addEventListener('pointerenter', function () { go(true); });
    card.addEventListener('pointerleave', function () { if (!card.contains(document.activeElement)) go(false); });
    card.addEventListener('focusin', function () { go(true); });
    card.addEventListener('focusout', function (e) { if (!card.contains(e.relatedTarget) && !card.matches(':hover')) go(false); });
  });
})();

/* Load the 3D chess pieces when the six cards come near the screen. If WebGL or modules aren't
   available, nothing happens and the flat moves above stay. */
(function () {
  'use strict';
  var svc = document.querySelector('.svc'); if (!svc || !document.querySelector('.svcfam .piece')) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (!('noModule' in HTMLScriptElement.prototype)) return;
  var done = false;
  function load() {
    if (done) return; done = true;
    if ('requestIdleCallback' in window) requestIdleCallback(add, { timeout: 1500 }); else setTimeout(add, 200);
  }
  function add() {
    var s = document.createElement('script'); s.type = 'module'; s.src = '/assets/chess3d.js?v=1';
    document.head.appendChild(s);
  }
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); load(); } }, { rootMargin: '500px 0px' });
    io.observe(svc);
  } else load();
})();
