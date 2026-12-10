/* Contact page: copy the address shown on the page. */
(function () {
  var copy = document.getElementById('reveal-copy'), addr = document.getElementById('reveal-addr'), status = document.getElementById('reveal-status');
  if (!copy || !addr) return;
  copy.addEventListener('click', function () {
    var t = addr.textContent;
    function done(ok) { status.textContent = ok ? 'Copied.' : 'Select the address above and copy it.'; setTimeout(function () { status.textContent = ''; }, 2500); }
    function fallback() {
      try { var r = document.createRange(); r.selectNodeContents(addr); var sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); done(document.execCommand('copy')); }
      catch (x) { done(false); }
    }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).then(function () { done(true); }, fallback); else fallback();
    try { gtag('event', 'contact', { location: 'contact_copy' }); } catch (x) {}
  });
})();
