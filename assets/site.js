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

/* Six cards: the chess piece makes one full turn when its card is hovered or focused. The turn always
   finishes, even if the pointer leaves early, and won't restart until it has. */
(function () {
  'use strict';
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  Array.prototype.forEach.call(document.querySelectorAll('.svcfam'), function (card) {
    var img = card.querySelector('.piece img'); if (!img) return;
    function turn() { if (!img.classList.contains('spin')) img.classList.add('spin'); }
    img.addEventListener('animationend', function () { img.classList.remove('spin'); });
    img.addEventListener('animationcancel', function () { img.classList.remove('spin'); });
    card.addEventListener('mouseenter', turn);
    card.addEventListener('focusin', turn);
  });
})();
