// COAZON site enhancements. The page works fully without this file.
(function () {
  var KEY = 'coazon-lang';
  var page = document.body.getAttribute('data-lang');

  function save(lang) {
    try { localStorage.setItem(KEY, lang); } catch (e) { /* storage blocked */ }
  }
  function saved() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }

  // Language links carry ?lang= so they never hit a stale cached redirect. Keep the choice, tidy the address bar.
  var m = /[?&]lang=(es|en)(?:&|$)/.exec(location.search);
  if (m) {
    save(m[1]);
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* ignore */ }
  }

  // Remember an explicit language choice.
  document.querySelectorAll('a[data-lang]').forEach(function (a) {
    a.addEventListener('click', function () { save(a.getAttribute('data-lang')); });
  });

  // Offer the other language once, if the browser prefers it and no choice was made.
  var suggest = document.getElementById('lang-suggest');
  if (suggest && page) {
    var other = suggest.getAttribute('data-for');
    var prefs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || '']);
    var first = String(prefs[0] || '').slice(0, 2).toLowerCase();
    if (!saved() && first === other) {
      suggest.hidden = false;
      suggest.querySelector('[data-dismiss]').addEventListener('click', function () {
        suggest.hidden = true;
        save(page);
      });
    }
  }

  // Gallery arrows.
  var gallery = document.querySelector('.gallery');
  var nav = document.querySelector('.gallery-nav');
  if (gallery && nav) {
    var prev = nav.querySelector('[data-dir="-1"]');
    var next = nav.querySelector('[data-dir="1"]');
    var step = function () {
      var item = gallery.querySelector('li');
      return item ? item.getBoundingClientRect().width + 20 : 280;
    };
    var update = function () {
      var max = gallery.scrollWidth - gallery.clientWidth - 2;
      prev.disabled = gallery.scrollLeft <= 2;
      next.disabled = gallery.scrollLeft >= max;
      nav.hidden = max <= 0;
    };
    nav.querySelectorAll('button').forEach(function (b) {
      b.addEventListener('click', function () {
        var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        gallery.scrollBy({ left: Number(b.getAttribute('data-dir')) * step() * 2, behavior: reduce ? 'auto' : 'smooth' });
      });
    });
    gallery.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
  }
})();
