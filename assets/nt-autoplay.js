// Noritamy drafts: every video plays by itself, muted and looping, but only while it is on screen.
// - Product gallery videos are DeferredMedia (template until clicked): loaded only when 50% visible.
// - Plain <video> elements (video row, sections) are played / paused by visibility.
// - Nothing autoplays with Save-Data on or prefers-reduced-motion, so weak connections are not hit.
// - The native controls are removed, so each playing video gets one pause / play button (WCAG 2.2.2).
//   A video the visitor paused stays paused: scrolling it back into view does not restart it.
(() => {
  const saveData = navigator.connection && navigator.connection.saveData;
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (saveData || reduced || !('IntersectionObserver' in window)) return;

  const he = (document.documentElement.lang || '').startsWith('he');
  const L = he ? { pause: 'השהיית הווידאו', play: 'הפעלת הווידאו' } : { pause: 'Pause video', play: 'Play video' };
  const ICON_PAUSE = '<svg aria-hidden="true" viewBox="0 0 12 12" width="12" height="12"><rect x="2" y="1.5" width="2.6" height="9" rx=".5"/><rect x="7.4" y="1.5" width="2.6" height="9" rx=".5"/></svg>';
  const ICON_PLAY = '<svg aria-hidden="true" viewBox="0 0 12 12" width="12" height="12"><path d="M3 1.6v8.8a.5.5 0 0 0 .76.43l7.04-4.4a.5.5 0 0 0 0-.86L3.76 1.17A.5.5 0 0 0 3 1.6z"/></svg>';

  const sync = (v) => {
    const b = v.ntControl; if (!b) return;
    const playing = !v.paused;
    b.innerHTML = playing ? ICON_PAUSE : ICON_PLAY;
    b.setAttribute('aria-label', playing ? L.pause : L.play);
  };

  // The button sits over the video's corner. A video inside a link (reels, feature band) or inside a
  // button (media row tile) cannot hold a second button in its markup, so:
  // - inside a <button>: wrap that button in a box and put ours next to it;
  // - inside a link: put ours inside the link's media box and keep its clicks from following the link.
  const addControl = (v) => {
    if (v.ntControl) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'nt-vplay';
    b.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (v.paused) { delete v.dataset.ntUserPaused; play(v); } else { v.dataset.ntUserPaused = '1'; v.pause(); }
    });
    const hostButton = v.parentElement && v.parentElement.closest('button');
    if (hostButton) {
      const box = document.createElement('div');
      box.className = 'nt-vbox';
      hostButton.replaceWith(box);
      box.append(hostButton, b);
    } else {
      // The button is positioned against the box the video fills. An absolutely placed video already fills
      // its positioned ancestor, so it is left alone; a static parent around an in-flow video becomes that box.
      const parent = v.parentElement;
      if (getComputedStyle(parent).position === 'static' && getComputedStyle(v).position !== 'absolute') parent.style.position = 'relative';
      v.after(b);
    }
    v.ntControl = b;
    v.addEventListener('play', () => sync(v));
    v.addEventListener('pause', () => sync(v));
    sync(v);
  };

  const prep = (v) => {
    v.muted = true; v.defaultMuted = true; v.loop = true; v.playsInline = true;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.removeAttribute('controls');
    if (v.preload === 'none') v.preload = 'metadata';
    addControl(v);
  };
  const play = (v) => { prep(v); const p = v.play(); if (p && p.catch) p.catch(() => sync(v)); };
  const autoplay = (v) => { if (v.dataset.ntUserPaused) { prep(v); return; } play(v); };

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const el = e.target;
      if (e.isIntersecting && e.intersectionRatio >= 0.5) {
        if (el.tagName === 'VIDEO') { autoplay(el); continue; }
        // DeferredMedia: load the template once, then play its <video>
        const tpl = el.querySelector('template');
        const isVideo = tpl && tpl.content.querySelector('video');
        if (!isVideo) continue;
        if (!el.getAttribute('data-media-loaded') && typeof el.loadContent === 'function') el.loadContent(false);
        const v = el.querySelector('video'); if (v) autoplay(v);
      } else if (e.intersectionRatio < 0.1) {
        const v = el.tagName === 'VIDEO' ? el : el.querySelector('video');
        if (v && !v.paused) v.pause();
      }
    }
  }, { threshold: [0, 0.1, 0.5] });

  // Only the theme's own media: redesign sections and the product gallery. Videos from apps (reviews, UGC) and
  // the size guide video keep their own controls and behaviour.
  const OWN = '.nt-hero, .nt-cbanner, .nt-reels, .nt-fband, .nt-mrow, .nt-pgrid, .product-media';
  const scan = (root) => {
    root.querySelectorAll('deferred-media, video').forEach((el) => {
      if (el.dataset.ntAuto || !el.closest(OWN)) return;
      if (el.tagName === 'VIDEO' && el.closest('deferred-media')) return; // handled by its DeferredMedia
      el.dataset.ntAuto = '1'; io.observe(el);
    });
  };
  scan(document);
  // sections re-render (variant change, quick add, filters): pick up new media
  new MutationObserver((muts) => { for (const m of muts) m.addedNodes.forEach((n) => { if (n.nodeType === 1) scan(n); }); })
    .observe(document.body, { childList: true, subtree: true });
})();
