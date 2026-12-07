/* Matchstick demo. Replays model answers recorded once with the real extension, then runs the
   extension's own code (matchstick-scoring.js, a copy of shared/scoring.js) live: every quote
   is checked against the résumé on screen and the score is computed from the result. Edit the
   résumé and the check runs again. No API key, no network calls after the page loads. */
(function () {
  'use strict';
  var S = window.MatchstickScoring, root = document.getElementById('ms-demo');
  if (!S || !root) return;
  var $ = function (s) { return root.querySelector(s); };
  var tabs = $('.ms-tabs'), resumeEl = $('#ms-resume'), jobEl = $('#ms-job'), jobTitle = $('#ms-job-title');
  var scoreEl = $('#ms-score'), verdictEl = $('#ms-verdict'), rowsEl = $('#ms-rows'), noteEl = $('#ms-note');
  var resetBtn = $('#ms-reset'), fakeBtn = $('#ms-fake'), metaEl = $('#ms-meta'), live = $('#ms-live');
  var data = null, cur = null, assessments = null, timer = 0, shown = -1;

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var LABEL = { met: 'Met', partial: 'Partial', missing: 'Missing' };
  var LOZ = { met: 'loz-done', partial: 'loz-prog', missing: 'loz-todo' };

  function render() {
    var r = S.computeResult(cur.requirements, assessments, resumeEl.value);
    countTo(r.score);
    verdictEl.textContent = r.verdict;
    rowsEl.innerHTML = r.requirements.map(function (q) {
      var quote = '';
      if (q.evidence) quote = '<button type="button" class="ms-quote" data-q="' + esc(q.evidence) + '"><span class="ms-ok">Quote found in the résumé</span>“' + esc(q.evidence) + '”</button>';
      else if (q.unverified) quote = '<p class="ms-flag">The model quoted a line that isn’t in this résumé, so the code counts it as partial at best.</p>';
      else if (q.status !== 'met' && q.suggestion) quote = '<p class="ms-sugg">' + esc(q.suggestion) + '</p>';
      return '<li class="ms-row ms-' + q.status + (q.unverified ? ' ms-unv' : '') + '">' +
        '<div class="ms-req"><span class="ms-type">' + (q.type === 'must' ? 'Must-have' : 'Nice to have') + '</span><b>' + esc(q.text) + '</b></div>' +
        '<span class="loz ' + LOZ[q.status] + '">' + LABEL[q.status] + '</span>' + quote + '</li>';
    }).join('');
    var changed = resumeEl.value !== cur.resume || assessments !== cur.assessments;
    resetBtn.hidden = !changed;
    live.textContent = 'Score ' + r.score + '. ' + r.verdict;
  }

  // the score counts to its new value so a change is easy to see
  var anim = 0;
  function countTo(n) {
    if (shown < 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { shown = n; scoreEl.textContent = n; return; }
    cancelAnimationFrame(anim);
    var from = shown, t0 = performance.now();
    (function step(now) {
      var p = Math.min(1, (now - t0) / 450), e = 1 - Math.pow(1 - p, 3);
      scoreEl.textContent = Math.round(from + (n - from) * e);
      if (p < 1) anim = requestAnimationFrame(step); else shown = n;
    })(t0);
  }

  function pick(i) {
    cur = data.presets[i]; assessments = cur.assessments; shown = -1;
    Array.prototype.forEach.call(tabs.children, function (b, j) { b.setAttribute('aria-pressed', String(i === j)); });
    resumeEl.value = cur.resume;
    jobTitle.textContent = cur.job.title + ', ' + cur.job.company;
    jobEl.textContent = cur.job.description;
    fakeBtn.disabled = !cur.assessments.some(function (a) { return a.status === 'met' && a.evidence; });
    render();
  }

  // "Make the model invent a quote": change one met quote so it no longer matches the résumé,
  // exactly the failure the code check exists for
  function invent() {
    var i = -1;
    assessments.some(function (a, j) { if (a.status === 'met' && a.evidence && S.evidenceInResume(a.evidence, resumeEl.value)) { i = j; return true; } return false; });
    if (i < 0) return;
    assessments = assessments.map(function (a, j) {
      if (j !== i) return a;
      var ev = /\d/.test(a.evidence) ? a.evidence.replace(/\d+/, function (d) { return String(Number(d) * 2); }) : 'Led ' + a.evidence.charAt(0).toLowerCase() + a.evidence.slice(1);
      return Object.assign({}, a, { evidence: ev });
    });
    render();
  }

  rowsEl.addEventListener('click', function (e) {   // a quote selects its line in the résumé
    var b = e.target.closest('.ms-quote'); if (!b) return;
    var q = b.getAttribute('data-q'), at = resumeEl.value.toLowerCase().indexOf(q.toLowerCase());
    if (at < 0) return;
    resumeEl.focus(); resumeEl.setSelectionRange(at, at + q.length);
    var lines = resumeEl.value.slice(0, at).split('\n').length - 1;
    resumeEl.scrollTop = Math.max(0, lines * parseFloat(getComputedStyle(resumeEl).lineHeight) - 40);
  });
  resumeEl.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(render, 120); });
  resetBtn.addEventListener('click', function () { var i = data.presets.indexOf(cur); pick(i); });
  fakeBtn.addEventListener('click', invent);

  fetch(root.getAttribute('data-src'), { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (d) {
      data = d;
      tabs.innerHTML = d.presets.map(function (p, i) {
        return '<button type="button" class="ms-tab" aria-pressed="false"><b>' + esc(p.name) + '</b><span>' + esc(p.job.title) + '</span></button>';
      }).join('');
      Array.prototype.forEach.call(tabs.children, function (b, i) { b.addEventListener('click', function () { pick(i); }); });
      metaEl.textContent = 'Model answers recorded with ' + d.model + ' on ' + new Date(d.recordedAt + 'T12:00:00').toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric' }) + '.';
      root.classList.add('ms-ready');
      pick(0);
    })
    .catch(function () { noteEl.hidden = false; });
})();
