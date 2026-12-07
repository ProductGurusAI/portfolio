/* Contact page: the address is assembled only when someone clicks, so it never sits in the HTML for scrapers. */
(function () {
  var box = document.getElementById('reveal'); if (!box) return;
  var btn = document.getElementById('reveal-btn'), out = document.getElementById('reveal-out'),
      addr = document.getElementById('reveal-addr'), write = document.getElementById('reveal-write'),
      copy = document.getElementById('reveal-copy'), status = document.getElementById('reveal-status');
  var parts = ['em.notorp', 'surugtcudorp'];
  function email() { return parts[1].split('').reverse().join('') + '@' + parts[0].split('').reverse().join(''); }
  box.hidden = false;

  btn.addEventListener('click', function () {
    var e = email();
    addr.textContent = e;
    write.href = 'mailto:' + e + '?subject=' + encodeURIComponent('Product role');
    out.hidden = false; btn.hidden = true;
    write.focus();
    try { gtag('event', 'contact', { location: 'contact_reveal' }); } catch (x) {}
  });

  copy.addEventListener('click', function () {
    var t = addr.textContent;
    function done(ok) { status.textContent = ok ? 'Copied.' : 'Select the address above and copy it.'; setTimeout(function () { status.textContent = ''; }, 2500); }
    function fallback() {
      try { var r = document.createRange(); r.selectNodeContents(addr); var sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); done(document.execCommand('copy')); }
      catch (x) { done(false); }
    }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).then(function () { done(true); }, fallback); else fallback();
  });
})();
