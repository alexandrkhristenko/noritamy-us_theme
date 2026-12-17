/*
  Section tracking (LIN-359, LIN-360, LIN-361): which page section is seen and clicked, on every template.

  Pushes to window.dataLayer only. GTM forwards the events to GA4 (docs/section-tracking.md).

  Events
    section_view            50% of a section on screen (or 300px of a tall one), once per section per page view
    section_click           a real click on a link inside a section
    collection_filter_click a price / category chip in the collection header (nt-collection-nav)
    grid_view_change        the shopper switches the collection grid (1 / 2 per row on mobile, 3 / 4 on desktop)
    language_switch         the HE / EN switch: the header dropdown (desktop) or the menu drawer toggle

  Which sections count: every template section (id "shopify-section-template--<n>__<key>"), except
  the template's `main` section. On a collection, `main` is the product grid, which
  collection-tile-tracking.liquid already measures per tile; on a product page it is the buy box,
  which product-tracking.js measures. Header and footer groups are skipped. The editorial tile inside
  the collection grid (snippets/nt-grid-editorial.liquid) is measured here as its own section,
  `grid_editorial`, because it is not a product and the tile tracking skips it on purpose.

  section_id is the section's key in the template JSON (nt_hero, nt_pgrid, nt_newin, ...): it names
  the placement, and two sections of one type (nt-editorial twice on the home page) stay apart.
  section_type is the class of the section's root element (nt-hero, nt-editorial, ...).
  section_index counts the counted sections from the top of the page, from 1.

  Only trusted (real) clicks count, the same rule as product-tracking.js.
*/
(function () {
  'use strict';
  if (window.NoritamySectionTracking) return;

  var VERSION = 'v1_section_tracking';
  var script = document.currentScript;
  var PAGE_TYPE = (script && script.getAttribute('data-page-type')) || 'other';
  var LIST_ID = (script && script.getAttribute('data-collection')) || '';

  function device() {
    return window.matchMedia && window.matchMedia('(min-width: 750px)').matches ? 'desktop' : 'mobile';
  }

  // Tag Manager keeps the last value of every data layer key, so each event states all of these
  // fields, null when they do not apply, and none leaks into the next event (same as product-tracking.js).
  var EVENT_FIELDS = [
    'section_id', 'section_type', 'section_index', 'click_target', 'click_url', 'click_text',
    'product_handle', 'item_index', 'collection', 'filter_label', 'filter_kind', 'price_min',
    'price_max', 'grid_view_from', 'grid_view_to', 'language_from', 'language_to'
  ];

  function dl(eventName, fields) {
    var payload = { event: eventName, feature_version: VERSION, page_type: PAGE_TYPE, device: device() };
    for (var i = 0; i < EVENT_FIELDS.length; i++) payload[EVENT_FIELDS[i]] = null;
    for (var k in fields) if (Object.prototype.hasOwnProperty.call(fields, k)) payload[k] = fields[k];
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(payload);
  }

  function clip(text, n) {
    return String(text || '').replace(/\s+/g, ' ').trim().slice(0, n || 80);
  }

  // --- which sections count, and their names ---------------------------------------------------

  var TEMPLATE_RE = /^shopify-section-template--\d+__(.+)$/;

  function sectionKey(el) {
    var m = TEMPLATE_RE.exec(el.id || '');
    return m ? m[1] : null;
  }

  function isCounted(el) {
    var key = sectionKey(el);
    return !!key && key !== 'main';
  }

  function counted() {
    return Array.prototype.filter.call(document.querySelectorAll('.shopify-section'), isCounted);
  }

  function rootClass(el) {
    var root = el.firstElementChild;
    while (root && /^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(root.tagName)) root = root.nextElementSibling;
    var cls = root && typeof root.className === 'string' ? root.className.split(/\s+/)[0] : '';
    return cls || (root ? root.tagName.toLowerCase() : '');
  }

  function describe(el) {
    if (el.classList.contains('nt-grid-editorial')) {
      return { section_id: 'grid_editorial', section_type: 'nt-grid-editorial', section_index: 0 };
    }
    return {
      section_id: sectionKey(el),
      section_type: rootClass(el),
      section_index: counted().indexOf(el) + 1
    };
  }

  function sectionFor(node) {
    if (!(node instanceof Element)) return null;
    var editorial = node.closest('.nt-grid-editorial');
    if (editorial) return editorial;
    var s = node.closest('.shopify-section');
    return s && isCounted(s) ? s : null;
  }

  // --- views -----------------------------------------------------------------------------------

  // Two guards: `seen` (DOM nodes) stops re-observing a node; `sentKeys` (section ids) keeps
  // section_view to once per section per page view when section rendering swaps in a new node
  // (filters, sort and pagination re-render the collection grid and its editorial tile).
  var seen = typeof WeakSet === 'function' ? new WeakSet() : null;
  var sentKeys = {};

  function observeAll(io) {
    counted().forEach(function (s) { if (!seen || !seen.has(s)) io.observe(s); });
    Array.prototype.forEach.call(document.querySelectorAll('.nt-grid-editorial'), function (t) {
      if (!seen || !seen.has(t)) io.observe(t);
    });
  }

  // A 0px section can still show something: the article studio bar is position: fixed inside a
  // 0px section. Only a section with no visible element at all is empty.
  function hasVisibleContent(el) {
    var all = el.querySelectorAll('*');
    for (var i = 0; i < all.length; i++) {
      var r = all[i].getBoundingClientRect();
      if (r.width >= 1 && r.height >= 1) return true;
    }
    return false;
  }

  // Steps of 2%, so a section 10 screens tall still gets a callback once 300px of it shows
  // (a few coarse thresholds would never fire for it).
  var THRESHOLDS = [];
  for (var t = 0; t <= 50; t++) THRESHOLDS.push(t / 50);

  function startViews() {
    if (!('IntersectionObserver' in window) || !seen) return;
    // A tall section (the product grids are 1,100px) never reaches 50% on a phone, so a section
    // also counts once 300px of it is on screen.
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting || seen.has(entry.target)) return;
        // An empty section (for example nt_banner on a collection with no banner) has no height,
        // and the browser reports a 0-height element on screen as 100% visible. Skip it while
        // nothing inside it shows; it stays observed, so it still counts if it gets content later.
        if (entry.boundingClientRect.height < 1 && !hasVisibleContent(entry.target)) return;
        var r = entry.intersectionRect;
        if (entry.intersectionRatio < 0.5 && r.height < 300) return;
        seen.add(entry.target);
        io.unobserve(entry.target);
        var info = describe(entry.target);
        // A node observed as the editorial tile but no longer one (2 events on 2026-12-09 came in
        // with no section_id and section_type product-card): unknown what it is now, so skip it.
        if (!info.section_id) return;
        var key = info.section_id + '|' + info.section_index;
        if (sentKeys[key]) return;
        sentKeys[key] = true;
        dl('section_view', info);
      });
    }, { threshold: THRESHOLDS });
    observeAll(io);
    // Sections can arrive late: Shopify's section rendering and filters swap DOM in place.
    if ('MutationObserver' in window) {
      var pending = null;
      new MutationObserver(function () {
        if (pending) clearTimeout(pending);
        pending = setTimeout(function () { observeAll(io); }, 300);
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  // --- clicks ----------------------------------------------------------------------------------

  function target(url) {
    var p = url.pathname.replace(/^\/(he|en)(-[a-z]{2})?(?=\/|$)/i, '');
    if (url.origin !== location.origin) return 'external';
    if (/\/products\//.test(p)) return 'product';
    if (/\/collections\//.test(p)) return 'collection';
    if (/\/pages\/|\/blogs\//.test(p)) return 'page';
    if (p === '' || p === '/') return 'home';
    return 'other';
  }

  function handleOf(url) {
    var m = /\/products\/([^/?#]+)/.exec(url.pathname);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function priceFilter(url) {
    var lte = url.searchParams.get('filter.v.price.lte');
    var gte = url.searchParams.get('filter.v.price.gte');
    if (lte) return { price_min: 0, price_max: Number(lte) };
    if (gte) return { price_min: Number(gte), price_max: null };
    return null;
  }

  function imgAlt(link) {
    var img = link.querySelector('img[alt]');
    return img ? img.getAttribute('alt') : '';
  }

  // The card's place in a row or grid of cards (product grids, reels, categories), from 1.
  function itemIndex(link) {
    var li = link.closest('li, [role="listitem"]');
    if (!li || !li.parentElement) return null;
    var items = Array.prototype.filter.call(li.parentElement.children, function (c) {
      return c.tagName === li.tagName;
    });
    return items.indexOf(li) + 1;
  }

  var lastClick = { href: null, at: 0 };

  function onClick(e) {
    if (!e.isTrusted || !(e.target instanceof Element)) return;

    // Language toggle (header, every page).
    var lang = e.target.closest('.nt-lang-toggle__btn');
    if (lang) {
      dl('language_switch', {
        language_from: (document.documentElement.lang || '').slice(0, 2),
        language_to: (lang.getAttribute('hreflang') || '').slice(0, 2)
      });
      return;
    }

    // The pause / play button nt-autoplay.js puts on a video inside a link (reels, feature band) stops the
    // link from opening, so a tap on it is not a click-through.
    if (e.target.closest('.nt-vplay')) return;

    var link = e.target.closest('a[href]');
    if (!link) return;
    var section = sectionFor(link);
    if (!section) return;

    var url;
    try { url = new URL(link.href, location.href); } catch (err) { return; }
    // A link that goes nowhere (href="#", a same-page anchor, javascript:, mailto:) is not a click-through.
    if (!/^https?:$/.test(url.protocol)) return;
    if (url.origin === location.origin && url.pathname === location.pathname && url.search === location.search) return;
    var now = Date.now();
    if (lastClick.href === url.href && now - lastClick.at < 1000) return; // click + auxclick
    lastClick = { href: url.href, at: now };

    var info = describe(section);
    var fields = {
      section_id: info.section_id,
      section_type: info.section_type,
      section_index: info.section_index,
      click_target: target(url),
      click_url: url.pathname + url.search,
      click_text: clip(link.getAttribute('aria-label') || link.textContent || imgAlt(link), 60),
      product_handle: handleOf(url),
      item_index: itemIndex(link)
    };
    dl('section_click', fields);

    // Collection header chips: category links and price bands.
    if (link.classList.contains('nt-chip') && PAGE_TYPE === 'collection') {
      var price = priceFilter(url);
      dl('collection_filter_click', {
        collection: LIST_ID,
        filter_label: clip(link.textContent, 40),
        filter_kind: price ? 'price' : 'category',
        price_min: price ? price.price_min : null,
        price_max: price ? price.price_max : null
      });
    }
  }

  // --- collection grid view (LIN-360) ----------------------------------------------------------

  function gridView() {
    var g = document.querySelector('.product-grid');
    return g ? g.getAttribute('product-grid-view') || 'default' : null;
  }

  function onChange(e) {
    if (!e.isTrusted || !(e.target instanceof Element)) return;
    // Desktop header: the language is a <select name="language_code"> (snippets/localization-form.liquid).
    // The menu drawer uses the .nt-lang-toggle__btn links instead (handled in onClick).
    if (e.target.matches('select[name="language_code"]')) {
      dl('language_switch', {
        language_from: (document.documentElement.lang || '').slice(0, 2),
        language_to: String(e.target.value || '').slice(0, 2)
      });
      return;
    }
    if (!e.target.matches('.column-options__option-input')) return;
    var from = gridView();
    // results-list.js sets the attribute inside a view transition; read it after.
    setTimeout(function () {
      dl('grid_view_change', { collection: LIST_ID, grid_view_from: from, grid_view_to: e.target.value });
    }, 0);
  }

  document.addEventListener('click', onClick, true);
  document.addEventListener('auxclick', function (e) { if (e.button === 1) onClick(e); }, true);
  document.addEventListener('change', onChange, true);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startViews);
  else startViews();

  window.NoritamySectionTracking = { version: VERSION, pageType: PAGE_TYPE };
})();
