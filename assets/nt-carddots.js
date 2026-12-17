// Product cards: a quiet dot indicator instead of big arrows (DS 2.0).
// One dot per visible image (max 5); the active dot follows the swipe. Works in RTL via IntersectionObserver.
// Slides of other variants are [hidden] and never scroll into view, so they get no dot (they used to: a card
// with 2 visible photos showed 4 dots, 2 of them never lit). When the visible set changes, the dots are rebuilt.
(() => {
  const MAX = 5;
  const visibleSlides = (gallery) => [...gallery.querySelectorAll('slideshow-slide')].filter((s) => !s.hidden);

  const build = (card) => {
    const gallery = card.querySelector('slideshow-component');
    if (!gallery) return;
    // Inside a carousel the theme disables the card's own slideshow (the swipe moves the row),
    // so there is nothing to indicate there.
    if (gallery.hasAttribute('disabled') && gallery.getAttribute('disabled') !== 'false') return;

    const old = gallery.querySelector('.nt-dots');
    if (old) {
      if (old._ntIo) old._ntIo.disconnect();
      old.remove();
    }
    const slides = visibleSlides(gallery);
    if (slides.length >= 2) {
      const n = Math.min(slides.length, MAX);
      const wrap = document.createElement('div');
      wrap.className = 'nt-dots';
      wrap.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < n; i++) wrap.appendChild(document.createElement('i'));
      gallery.appendChild(wrap);
      const dots = wrap.children;
      const io = new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (!e.isIntersecting || e.intersectionRatio < 0.6) continue;
          const at = slides.indexOf(e.target);
          if (at < 0) continue;
          const idx = Math.min(at, n - 1);
          for (let i = 0; i < n; i++) dots[i].classList.toggle('on', i === idx);
        }
      }, { root: gallery.querySelector('slideshow-slides') || null, threshold: [0.6] });
      slides.forEach((s) => io.observe(s));
      wrap._ntIo = io;
      dots[0].classList.add('on');
    }

    // a swatch with its own media shows / hides slides: follow it
    if (!gallery._ntDotsWatch) {
      gallery._ntDotsWatch = new MutationObserver((records) => {
        if (records.some((r) => r.target.localName === 'slideshow-slide')) build(card);
      });
      gallery._ntDotsWatch.observe(gallery, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
    }
  };

  const scan = (root) => {
    const cards = root.matches('product-card, .product-card') ? [root] : root.querySelectorAll('product-card, .product-card');
    cards.forEach((card) => {
      const gallery = card.querySelector('slideshow-component');
      if (gallery && !gallery._ntDotsWatch) build(card);
    });
  };
  scan(document.documentElement);
  new MutationObserver((m) => m.forEach((r) => r.addedNodes.forEach((n) => {
    if (n.nodeType === 1 && !n.classList.contains('nt-dots')) scan(n);
  }))).observe(document.body, { childList: true, subtree: true });
})();
