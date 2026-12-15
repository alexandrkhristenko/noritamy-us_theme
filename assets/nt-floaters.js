// Makeover: floating buttons (WhatsApp, accessibility) step aside while the visitor scrolls down
// and come back on scroll up or near the top, so they never sit on content being read.
(() => {
  const root = document.documentElement;
  let last = window.scrollY;
  let ticking = false;
  const update = () => {
    const y = window.scrollY;
    if (y < 120 || y < last - 4) root.classList.remove('nt-scroll-down');
    else if (y > last + 4) root.classList.add('nt-scroll-down');
    last = y;
    ticking = false;
  };
  window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  // hide them while the menu drawer is open
  const drawerObserver = new MutationObserver(() => {
    const open = document.querySelector('header-drawer details[open], .header-drawer details[open]');
    root.classList.toggle('nt-drawer-open', Boolean(open));
  });
  drawerObserver.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
})();
