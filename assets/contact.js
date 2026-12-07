/* Contact page: show the real address only after a Cloudflare Turnstile check passes on the server. */
(function () {
  var box = document.getElementById('reveal'); if (!box) return;
  var widget = document.getElementById('ts-widget'), btn = document.getElementById('reveal-btn'),
      status = document.getElementById('reveal-status'), out = document.getElementById('reveal-out'),
      addr = document.getElementById('reveal-addr'), write = document.getElementById('reveal-write'), copy = document.getElementById('reveal-copy'), alt = document.getElementById('reveal-alt');
  var token = '', widgetId = null;
  function say(t) { status.textContent = t; }
  function fail(t) { say(t + ' LinkedIn works in the meantime.'); btn.hidden = true; widget.hidden = true; alt.hidden = false; }
  box.hidden = false;

  fetch('/api/contact', { headers: { 'Accept': 'application/json' } })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (!d.ok || !d.sitekey) return fail('The check isn’t available right now.');
      window.onTurnstileReady = function () {
        widgetId = turnstile.render(widget, {
          sitekey: d.sitekey, action: 'reveal-email', theme: 'light', appearance: 'interaction-only',
          callback: function (t) { token = t; btn.disabled = false; say('Check passed. Press the button to see the address.'); },
          'expired-callback': function () { token = ''; btn.disabled = true; say('The check expired. It will run again.'); },
          'error-callback': function () { fail('The check couldn’t run in this browser.'); }
        });
      };
      var s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstileReady&render=explicit';
      s.async = true; s.defer = true; s.onerror = function () { fail('The check couldn’t load.'); };
      document.head.appendChild(s);
      say('Running a quick check that you’re not a bot…');
    })
    .catch(function () { fail('The check isn’t available right now.'); });

  btn.addEventListener('click', function () {
    if (!token) return;
    btn.disabled = true; say('Checking…');
    fetch('/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: token }) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d.ok || !d.email) { token = ''; if (widgetId !== null) turnstile.reset(widgetId); return say('That didn’t go through. The check will run again.'); }
        addr.textContent = d.email;
        write.href = 'mailto:' + d.email + '?subject=' + encodeURIComponent('Product role');
        out.hidden = false; btn.hidden = true; widget.hidden = true; say('');
        try { gtag('event', 'contact', { location: 'contact_reveal' }); } catch (e) {}
      })
      .catch(function () { btn.disabled = false; say('Network error. Try the button again.'); });
  });

  copy.addEventListener('click', function () {
    var t = addr.textContent;
    function done(ok) { copy.textContent = ok ? 'Copied' : 'Select and copy it above'; setTimeout(function () { copy.textContent = 'Copy address'; }, 2200); }
    function fallback() {
      try { var r = document.createRange(); r.selectNodeContents(addr); var sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); done(document.execCommand('copy')); }
      catch (e) { done(false); }
    }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).then(function () { done(true); }, fallback); else fallback();
  });
})();
