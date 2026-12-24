/**
 * <nt-pair-item>: resolves the chosen options to a variant id for the quick add form,
 * updates the price (before / after the pair percent) and blocks the add until every
 * option with a placeholder (size, letter) is chosen. The add itself is Horizon's
 * product-form-component (fetch /cart/add, CartAddEvent, cart drawer opens).
 *
 * The cart drawer is re-rendered with morph (after an add, a remove, a quantity change), which can keep
 * this element and swap its children (another product), and which resets every input and select to the
 * server copy. So nothing is cached from the children: selects, button and variants are read from the DOM
 * each time, listeners sit on this element (delegated), and after a morph the shopper's own choices are
 * put back (resync). The submit guard resolves the variant again right before every add.
 */
/* ---------------------------------------------------------------- tracking
 * Pushes to window.dataLayer only; GTM forwards to GA4 (docs/pair-offer-tracking.md). Same envelope and field names as
 * assets/product-tracking.js, so no new GTM variable or GA4 dimension is needed, only the event names in the trigger.
 */
const NT_EVENT_FIELDS = {
  position_served: null, position_shown: null, personalized: null, tile_product_id: null, tile_price: null,
  tile_discount_pct: null, tile_on_sale: null, tile_material: null, tile_letter: null, tile_window: null,
  tile_click_source: null, tile_collection: null, media_type: null, details_name: null, image_index: null,
  option_name: null, option_value: null, pdp_mode: null, deep_trigger: null, atc_source: null,
};

/** The match as it is now. Taken at the tap: the cart drawer can put another product into the same element right after. */
function ntSnapshot(item) {
  const variant = item.current();
  const slots = item.parentElement ? Array.from(item.parentElement.querySelectorAll('nt-pair-item')) : [];
  const name = item.querySelector('.nt-pair-item__name');
  return {
    main: item.dataset.main || null,
    version: item.dataset.version || null,
    pct: item.pct,
    window: item.dataset.context || null,
    position: slots.indexOf(item) + 1 || null,
    id: String(item.dataset.productId),
    variant: variant ? String(variant.id) : null,
    price: variant ? item.pairCents(variant.p) / 100 : null,
    name: name ? name.textContent.trim() : null,
  };
}

function ntTrack(event, snap, fields) {
  try {
    const layer = (window.dataLayer = window.dataLayer || []);
    const currency = (window.Shopify && window.Shopify.currency && window.Shopify.currency.active) || null;
    layer.push({ ecommerce: null });
    layer.push({
      ...NT_EVENT_FIELDS,
      event,
      feature_version: snap.version,
      tile_collection: snap.main && `pair:${snap.main}`,
      tile_product_id: snap.id,
      tile_price: snap.price,
      tile_discount_pct: snap.pct,
      tile_window: snap.window,
      position_served: snap.position,
      position_shown: snap.position,
      ...fields,
      ecommerce: {
        currency,
        value: snap.price,
        items: [{ item_id: snap.id, item_variant: snap.variant, item_name: snap.name, price: snap.price, quantity: 1 }],
      },
    });
  } catch {}
}

/** pair_offer_view: half of a match is on screen. Once per match and place (page / cart) per page view. */
const ntSeen = new Set();
const ntViewWatch =
  'IntersectionObserver' in window
    ? new IntersectionObserver(
        (entries) => {
          entries.forEach(({ isIntersecting, target }) => {
            if (!isIntersecting) return;
            const key = `${target.dataset.context}:${target.dataset.productId}`;
            if (ntSeen.has(key)) return;
            ntSeen.add(key);
            ntTrack('pair_offer_view', ntSnapshot(target));
          });
        },
        { threshold: 0.5 }
      )
    : null;
/** Again after a new product was put into the element: the observer only reports changes. */
function ntWatchView(item) {
  if (!ntViewWatch) return;
  ntViewWatch.unobserve(item);
  ntViewWatch.observe(item);
}

class NtPairItem extends HTMLElement {
  static observedAttributes = ['data-product-id'];

  connectedCallback() {
    if (!this.bound) {
      this.bound = true;
      this.addEventListener('change', (event) => {
        const target = event.target;
        if (target instanceof HTMLInputElement && target.matches('[data-pick]')) {
          this.onPick();
          return;
        }
        if (!(target instanceof HTMLSelectElement) || !target.matches('select[data-opt]')) return;
        target.classList.remove('is-missing');
        // The shopper's choice, put back if a re-render of the drawer resets the selects.
        this.userPick = { pid: this.dataset.productId, values: this.selects.map((s) => s.value) };
        this.resolve();
        // Cart, tick box: once the last option (size, letter) of a ticked item is chosen, add it.
        if (this.isCartPick && this.checked && this.idInput && this.idInput.value) this.submitPick();
      });
      // morph either writes the server copy's 'value' / 'selected' attributes or swaps in a new form with fresh
      // selects. Text written by resolve (button, price) is ignored, and resync only sets properties that differ,
      // so it never feeds itself.
      this.morphWatch = new MutationObserver((records) => {
        const reset = records.some(
          (r) =>
            r.type === 'attributes' ||
            Array.from(r.addedNodes).some(
              (n) => n instanceof Element && (n.matches('form, select, input') || n.querySelector('select, input'))
            )
        );
        if (!reset) return;
        clearTimeout(this.syncTimer);
        this.syncTimer = setTimeout(() => this.resync(), 0);
      });
      this.morphWatch.observe(this, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['value', 'selected'],
      });
    }
    this.init();
  }

  /** After a re-render: the same product keeps the shopper's choices; then id, price, photo and button follow the selects. */
  resync() {
    const pick = this.userPick;
    const selects = this.selects;
    if (pick && pick.pid === this.dataset.productId && pick.values.length === selects.length) {
      selects.forEach((s, i) => {
        const value = pick.values[i];
        if (Array.from(s.options).some((o) => o.value === value)) s.value = value;
      });
    } else {
      this.preferAvailable();
    }
    this.resolve();
  }

  attributeChangedCallback(name, before, after) {
    // morph changed the product: its children are updated right after the attributes.
    if (before !== null && before !== after) setTimeout(() => this.init(), 0);
  }

  init() {
    ntWatchView(this);
    if (this.selects.length) {
      this.preferAvailable();
      this.resolve();
    }
    this.classList.toggle('is-on', this.checked);
  }

  /** Tick box ('checkbox' style). Unticked: only photo, name and price. Ticked: the options show. */
  get checkbox() {
    return this.querySelector('[data-pick]');
  }

  get checked() {
    const box = this.checkbox;
    return Boolean(box && box.checked);
  }

  set checked(value) {
    const box = this.checkbox;
    if (box) box.checked = value;
    this.classList.toggle('is-on', Boolean(value));
  }

  get isCartPick() {
    return this.dataset.mode === 'checkbox' && this.dataset.context === 'cart';
  }

  onPick() {
    this.classList.toggle('is-on', this.checked);
    if (!this.checked) {
      this.selects.forEach((s) => s.classList.remove('is-missing'));
      return;
    }
    // In the cart there is no other button: ticking adds (or first asks for the size / letter).
    if (this.isCartPick) {
      if (this.idInput && this.idInput.value) this.submitPick();
      else this.flagMissing();
    }
  }

  submitPick() {
    const form = this.form;
    if (form) form.requestSubmit(); // the submit guard below marks it is-adding and stops a second add
  }

  /** Shopify's message when the add failed (e.g. stock limit), under the item for a few seconds. */
  showError(message) {
    const el = this.querySelector('[data-error]');
    if (!el || !message) return;
    el.textContent = message;
    el.hidden = false;
    clearTimeout(this.errorTimer);
    this.errorTimer = setTimeout(() => this.hideError(), 8000);
  }

  hideError() {
    const el = this.querySelector('[data-error]');
    if (el) el.hidden = true;
  }

  get selects() {
    return Array.from(this.querySelectorAll('select[data-opt]'));
  }

  get idInput() {
    return this.querySelector('input[name="id"]');
  }

  get button() {
    return this.querySelector('[data-add]');
  }

  get form() {
    return this.querySelector('form');
  }

  /** PDP: the main product's block while that product is not in the cart yet (the discount needs both), else null. */
  get mainBlock() {
    const block = this.closest('.nt-pair--pdp');
    return block && block.dataset.mode !== 'checkbox' && block.dataset.mainInCart !== 'true' && ntMainForm(block) ? block : null;
  }

  get addLabel() {
    return (this.mainBlock && this.dataset.bothLabel) || this.dataset.addLabel;
  }

  get pct() {
    return Number(this.dataset.pct) || 0;
  }

  get variants() {
    const json = this.querySelector('script[data-variants]');
    const text = json ? json.textContent : '';
    if (text !== this.variantsText) {
      this.variantsText = text;
      try {
        this.variantsList = text ? JSON.parse(text) : [];
      } catch {
        this.variantsList = [];
      }
    }
    return this.variantsList;
  }

  /** Marks the first option still to choose (size, letter) and moves the focus to it. */
  flagMissing() {
    const missing = this.selects.find((s) => !s.value);
    if (!missing) return;
    ntTrack('pair_offer_size_missing', ntSnapshot(this), { atc_source: 'match', option_name: missing.getAttribute('aria-label') });
    missing.classList.add('is-missing');
    missing.focus();
    // Size: the button says "בחרי מידה", like the PDP button before a size is chosen. Any change restores it (resolve).
    const button = this.button;
    if (button && missing.hasAttribute('data-size') && this.dataset.chooseSize) {
      button.textContent = this.dataset.chooseSize;
    }
  }

  /** Variant for the current selects, or null while an option is still empty. */
  current() {
    const values = this.selects.map((s) => s.value);
    // Nothing to choose (one default variant): a re-render that swaps the product in must still get its id.
    if (!values.length) return this.variants.find((v) => v.a) || this.variants[0] || null;
    if (values.some((v) => !v)) return null;
    return this.variants.find((v) => v.o.every((o, i) => o === values[i])) || null;
  }

  /** If the preselected combination is sold out, switch the preselected selects to the first available variant. */
  preferAvailable() {
    const v = this.current();
    if (!v || v.a) return;
    const alt = this.variants.find((x) => x.a);
    if (!alt) return;
    this.selects.forEach((s, i) => {
      if (s.options[0] && s.options[0].value !== '') s.value = alt.o[i];
    });
  }

  /** Photo: the first variant (with a photo) that agrees with every option chosen so far. */
  setImage() {
    const values = this.selects.map((s) => s.value);
    const v = this.variants.find((x) => x.i && x.o.every((o, i) => !values[i] || o === values[i]));
    const img = this.querySelector('[data-img]');
    if (!v || !img || img.dataset.src === v.i) return;
    img.dataset.src = v.i;
    img.removeAttribute('srcset');
    img.src = v.i;
    img.parentElement.style.setProperty('--nt-zoom', v.z || '1');
  }

  resolve() {
    const v = this.current();
    const idInput = this.idInput;
    // Only on a real change: a hidden input's value is its 'value' attribute, which the morph watch observes.
    const id = v && v.a ? String(v.id) : '';
    if (idInput && idInput.value !== id) idInput.value = id;
    if (v) this.setPrice(v.p);
    this.setImage();
    const soldOut = Boolean(v && !v.a);
    const button = this.button;
    if (button) {
      const label = this.addLabel || button.textContent;
      button.disabled = soldOut;
      button.textContent = soldOut ? this.dataset.soldOut || label : label;
    }
  }

  format(cents) {
    const tpl = this.dataset.money || '';
    const n = cents / 100;
    const num =
      cents % 100 === 0
        ? n.toLocaleString('en-US')
        : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return tpl.replace(/1,234\.56|1234\.56|1\.234,56/, num);
  }

  /** Pair price in cents: up to a whole unit ('unit', IL shekels) or exact as Shopify computes the discount ('cent'). */
  pairCents(cents) {
    if (!this.pct) return cents;
    if (this.dataset.round === 'unit') return Math.ceil((cents * (100 - this.pct)) / 10000) * 100;
    return cents - Math.round((cents * this.pct) / 100);
  }

  setPrice(cents) {
    const was = this.querySelector('[data-was]');
    const now = this.querySelector('[data-now]');
    if (was) was.textContent = this.format(cents);
    if (now) now.textContent = this.format(this.pairCents(cents));
  }
}

if (!customElements.get('nt-pair-item')) customElements.define('nt-pair-item', NtPairItem);

/**
 * <nt-panel-toggle>: the title row of the cart drawer's suggestion panel ("חשבנו שתאהבי גם...") closes the
 * panel to that one row and opens it again. The panel sits above the checkout button, outside the scrolling
 * cart lines, so on a phone it can hide them. The state is a class on <html> (the drawer's morph never touches
 * it) and lasts for the browser session; aria-expanded is put back after a morph resets it.
 */
const NT_CDP_KEY = 'nt-cdp-closed';
let ntCdpClosed = false;
try {
  ntCdpClosed = sessionStorage.getItem(NT_CDP_KEY) === '1';
} catch {}
const ntCdpApply = () => {
  document.documentElement.classList.toggle('nt-cdp-closed', ntCdpClosed);
  document.querySelectorAll('nt-panel-toggle').forEach((t) => t.sync());
};

class NtPanelToggle extends HTMLElement {
  connectedCallback() {
    if (!this.watch) {
      // Only writes aria-expanded when it differs, so it never feeds itself.
      this.watch = new MutationObserver(() => this.sync());
      this.watch.observe(this, { subtree: true, attributes: true, attributeFilter: ['aria-expanded'] });
      this.addEventListener('click', (event) => {
        if (!(event.target instanceof Element) || !event.target.closest('button')) return;
        ntCdpClosed = !ntCdpClosed;
        const offered = document.querySelector('.nt-pair--cart nt-pair-item');
        if (offered) ntTrack(ntCdpClosed ? 'pair_offer_close' : 'pair_offer_reopen', ntSnapshot(offered));
        try {
          sessionStorage.setItem(NT_CDP_KEY, ntCdpClosed ? '1' : '0');
        } catch {}
        ntCdpApply();
      });
    }
    ntCdpApply();
  }

  sync() {
    const button = this.querySelector('button');
    const value = String(!ntCdpClosed);
    if (button && button.getAttribute('aria-expanded') !== value) button.setAttribute('aria-expanded', value);
  }
}

if (!customElements.get('nt-panel-toggle')) customElements.define('nt-panel-toggle', NtPanelToggle);

/**
 * Viewer: every photo and video of a matched product in a dialog (swipe on touch, arrows and
 * keys on desktop), with the item's options, price and add button, so the shopper never leaves
 * the page. One shared <dialog> in <body> (outside the cart drawer, which morph re-renders).
 * Media comes from /products/<handle>.js on the first open. Labels are the theme's own strings.
 */
const ntFile = (src) => String(src || '').split('?')[0].split('/').pop();
const ntSized = (src, width) => {
  if (!src) return '';
  const url = String(src).replace(/([?&])width=\d+&?/, '$1').replace(/[?&]$/, '');
  return url + (url.includes('?') ? '&' : '?') + 'width=' + width;
};
const ntProducts = new Map();
const ntLoadProduct = (url) => {
  if (!ntProducts.has(url)) {
    const p = fetch(url.replace(/\/$/, '') + '.js', { headers: { Accept: 'application/json' } }).then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    });
    p.catch(() => ntProducts.delete(url));
    ntProducts.set(url, p);
  }
  return ntProducts.get(url);
};
const NT_CHEV = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const NT_X = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

class NtPairViewer {
  static get() {
    if (!NtPairViewer.instance) NtPairViewer.instance = new NtPairViewer();
    return NtPairViewer.instance;
  }

  constructor() {
    const d = document.createElement('dialog');
    d.className = 'nt-pv';
    d.innerHTML = `
      <div class="nt-pv__box">
        <button type="button" class="nt-pv__close" data-close>${NT_X}</button>
        <div class="nt-pv__stage">
          <div class="nt-pv__track" data-track></div>
          <button type="button" class="nt-pv__arrow nt-pv__arrow--prev" data-prev>${NT_CHEV}</button>
          <button type="button" class="nt-pv__arrow nt-pv__arrow--next" data-next>${NT_CHEV}</button>
        </div>
        <div class="nt-pv__dots" data-dots></div>
        <div class="nt-pv__count" data-count aria-hidden="true"></div>
        <div class="nt-pv__foot">
          <div class="nt-pv__info">
            <a class="nt-pv__name" data-name></a>
            <div class="nt-pair-item__price nt-pv__price" data-price></div>
          </div>
          <div class="nt-pair-item nt-pv__item"><div class="nt-pair-item__form" data-form></div></div>
        </div>
        <div class="nt-pv__desc" data-desc hidden></div>
      </div>`;
    document.body.appendChild(d);
    this.dialog = d;
    this.track = d.querySelector('[data-track]');
    this.dots = d.querySelector('[data-dots]');
    this.count = d.querySelector('[data-count]');
    this.desc = d.querySelector('[data-desc]');
    this.box = d.querySelector('.nt-pv__box');
    this.prevBtn = d.querySelector('[data-prev]');
    this.nextBtn = d.querySelector('[data-next]');
    this.slides = [];
    this.index = 0;

    d.querySelector('[data-close]').addEventListener('click', () => d.close());
    d.addEventListener('click', (e) => {
      if (e.target === d) d.close();
    });
    d.addEventListener('close', () => this.onClose());
    this.prevBtn.addEventListener('click', () => this.go(this.index - 1));
    this.nextBtn.addEventListener('click', () => this.go(this.index + 1));
    d.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLSelectElement) return;
      const rtl = getComputedStyle(this.track).direction === 'rtl';
      if (e.key === 'ArrowRight') this.go(this.index + (rtl ? -1 : 1));
      if (e.key === 'ArrowLeft') this.go(this.index + (rtl ? 1 : -1));
    });
    this.observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) this.setActive(this.slides.indexOf(entry.target));
        });
      },
      { root: this.track, threshold: 0.6 }
    );
  }

  open(item) {
    this.item = item;
    ntTrack('pair_offer_open', ntSnapshot(item));
    this.token = (this.token || 0) + 1;
    const token = this.token;
    const d = this.dialog;
    const name = item.querySelector('.nt-pair-item__name');
    d.setAttribute('aria-label', name ? name.textContent.trim() : '');
    d.querySelector('[data-close]').setAttribute('aria-label', item.dataset.lClose || '');
    this.prevBtn.setAttribute('aria-label', item.dataset.lPrev || '');
    this.nextBtn.setAttribute('aria-label', item.dataset.lNext || '');
    const link = d.querySelector('[data-name]');
    link.textContent = name ? name.textContent.trim() : '';
    link.href = item.dataset.url || '#';
    this.buildForm();
    this.setDescription('');
    this.box.scrollTop = 0;

    // The item's current photo shows at once; the full media list replaces it when it arrives.
    const img = item.querySelector('[data-img]');
    const first = img ? img.dataset.src || img.currentSrc || img.src : '';
    this.setSlides(first ? [{ media_type: 'image', src: first, alt: '' }] : [], first);
    this.prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    if (!d.open) d.showModal();

    ntLoadProduct(item.dataset.url)
      .then((product) => {
        if (token !== this.token || !d.open) return;
        this.setDescription(product.description);
        const media = (product.media || []).filter((m) => m.media_type === 'image' || m.media_type === 'video' || m.preview_image);
        if (media.length) this.setSlides(media, this.itemImage());
      })
      .catch(() => {});
  }

  /** The product's own description from the store, under the add button: text only, no media or scripts. */
  setDescription(html) {
    const doc = new DOMParser().parseFromString(html || '', 'text/html');
    doc.querySelectorAll('script, style, iframe, img, video, svg, form, button, input, link, meta').forEach((n) => n.remove());
    doc.body.querySelectorAll('*').forEach((n) => {
      Array.from(n.attributes).forEach((a) => {
        if (!(n.matches('a') && a.name === 'href' && /^(https?:|\/)/.test(a.value)) && a.name !== 'dir') n.removeAttribute(a.name);
      });
    });
    const has = Boolean(doc.body.textContent.trim());
    this.desc.replaceChildren(...(has ? Array.from(doc.body.childNodes) : []));
    this.desc.hidden = !has;
  }

  itemImage() {
    const img = this.item && this.item.querySelector('[data-img]');
    return img ? img.dataset.src || img.currentSrc || img.src : '';
  }

  setSlides(media, startSrc) {
    this.observer.disconnect();
    this.track.textContent = '';
    this.dots.textContent = '';
    this.slides = media.map((m, i) => {
      const slide = document.createElement('div');
      slide.className = 'nt-pv__slide';
      if (m.media_type === 'video' && m.sources && m.sources.length) {
        const mp4 = m.sources.filter((s) => /mp4/.test(s.mime_type || s.format || ''));
        const list = (mp4.length ? mp4 : m.sources).slice().sort((a, b) => (a.height || 0) - (b.height || 0));
        const source = list.find((s) => (s.height || 0) >= 720) || list[list.length - 1];
        const video = document.createElement('video');
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.setAttribute('playsinline', '');
        video.setAttribute('muted', '');
        video.preload = 'metadata';
        const poster = m.preview_image && m.preview_image.src;
        if (poster) video.poster = ntSized(poster, 900);
        video.src = source.url;
        slide.dataset.src = poster || '';
        slide.appendChild(video);
      } else {
        const src = m.src || (m.preview_image && m.preview_image.src) || '';
        const image = document.createElement('img');
        image.alt = m.alt || '';
        image.loading = i === 0 ? 'eager' : 'lazy';
        image.decoding = 'async';
        image.src = ntSized(src, 900);
        image.srcset = [600, 900, 1200].map((w) => `${ntSized(src, w)} ${w}w`).join(', ');
        image.sizes = '(max-width: 560px) 100vw, 520px';
        slide.dataset.src = src;
        slide.appendChild(image);
      }
      this.track.appendChild(slide);
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'nt-pv__dot';
      dot.setAttribute('aria-label', `${i + 1} / ${media.length}`);
      dot.addEventListener('click', () => this.go(i));
      this.dots.appendChild(dot);
      this.observer.observe(slide);
      return slide;
    });
    this.dialog.classList.toggle('nt-pv--single', this.slides.length < 2);
    // Many photos (e.g. a letter per photo): a "5 / 61" counter, like the PDP gallery, instead of a row of dots.
    this.dialog.classList.toggle('nt-pv--many', this.slides.length > 8);
    const file = ntFile(startSrc);
    const start = Math.max(0, file ? this.slides.findIndex((s) => ntFile(s.dataset.src) === file) : 0);
    this.go(start, true);
  }

  go(i, instant = false) {
    const slide = this.slides[i];
    if (!slide) return;
    // Distance on screen, so it works the same in RTL (negative scrollLeft) and LTR.
    const delta = slide.getBoundingClientRect().left - this.track.getBoundingClientRect().left;
    this.track.scrollTo({ left: this.track.scrollLeft + delta, behavior: instant ? 'instant' : 'smooth' });
    this.setActive(i);
  }

  setActive(i) {
    if (i < 0) return;
    this.index = i;
    Array.from(this.dots.children).forEach((dot, k) => dot.setAttribute('aria-current', String(k === i)));
    this.count.textContent = `${i + 1} / ${this.slides.length}`;
    this.slides.forEach((slide, k) => {
      const video = slide.querySelector('video');
      if (!video) return;
      if (k === i) video.play().catch(() => {});
      else video.pause();
    });
    this.prevBtn.disabled = i <= 0;
    this.nextBtn.disabled = i >= this.slides.length - 1;
  }

  /** Copies of the item's selects, kept in step with the item, and an add button that submits the item's form. */
  buildForm() {
    const item = this.item;
    const wrap = this.dialog.querySelector('[data-form]');
    wrap.textContent = '';
    this.clones = item.selects.map((orig) => {
      const holder = orig.closest('.nt-pair-item__selwrap') || orig;
      const copy = holder.cloneNode(true);
      const select = copy.matches('select') ? copy : copy.querySelector('select');
      select.removeAttribute('data-opt');
      select.classList.remove('is-missing');
      select.value = orig.value;
      select.addEventListener('change', () => {
        select.classList.remove('is-missing');
        orig.value = select.value;
        orig.dispatchEvent(new Event('change', { bubbles: true }));
        this.sync();
        const file = ntFile(this.itemImage());
        const k = this.slides.findIndex((s) => ntFile(s.dataset.src) === file);
        if (k >= 0 && k !== this.index) this.go(k);
      });
      wrap.appendChild(copy);
      return select;
    });
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'nt-pair-item__add';
    add.addEventListener('click', () => this.add());
    wrap.appendChild(add);
    this.addBtn = add;
    this.sync();
  }

  sync() {
    const item = this.item;
    const price = item.querySelector('.nt-pair-item__price');
    this.dialog.querySelector('[data-price]').innerHTML = price ? price.innerHTML : '';
    // 'checkbox' style has no add button on the item: the viewer still has one ("הוספה לסל").
    const button = item.button;
    const v = item.current();
    this.addBtn.textContent = button ? button.textContent : v && !v.a ? item.dataset.soldOut : item.addLabel;
    this.addBtn.disabled = button ? button.disabled : Boolean(v && !v.a);
  }

  add() {
    const item = this.item;
    item.resolve();
    const idInput = item.idInput;
    if (!idInput || !idInput.value) {
      const missing = this.clones.find((s) => !s.value);
      if (missing) {
        ntTrack('pair_offer_size_missing', ntSnapshot(item), {
          atc_source: 'viewer',
          option_name: missing.getAttribute('aria-label'),
        });
        missing.classList.add('is-missing');
        missing.focus();
        if (missing.hasAttribute('data-size') && item.dataset.chooseSize) this.addBtn.textContent = item.dataset.chooseSize;
      }
      return;
    }
    const form = item.form;
    const button = item.button;
    item.fromViewer = true;
    this.dialog.close();
    // Added here, so it must not be added a second time with the main product.
    if (item.checked && !item.isCartPick) item.checked = false;
    if (form) form.requestSubmit(button || undefined);
  }

  onClose() {
    this.token = (this.token || 0) + 1;
    this.slides.forEach((slide) => {
      const video = slide.querySelector('video');
      if (video) video.pause();
    });
    document.documentElement.style.overflow = this.prevOverflow || '';
  }
}

// Open the viewer from the item's photo or name (a plain click; ctrl / cmd / middle click still open the product page).
if (!window.ntPairViewerClick) {
  window.ntPairViewerClick = true;
  document.addEventListener('click', (event) => {
    const trigger = event.target instanceof Element ? event.target.closest('nt-pair-item [data-view]') : null;
    if (!trigger) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const item = trigger.closest('nt-pair-item');
    if (!item || !item.dataset.url) return;
    event.preventDefault();
    NtPairViewer.get().open(item);
  });
}

/**
 * PDP, 'checkbox' style: the ticked matches go into the cart with the main "add to cart".
 * On the main form's submit: a ticked item still missing its size / letter stops the add and is marked;
 * otherwise the ticked items are kept and added once Horizon reports the main add (cart:update).
 */
let ntPending = null;

function ntOnMainSubmit(event, form) {
  const pfc = form.closest('product-form-component');
  if (!pfc || !pfc.dataset.productId) return;
  const block = document.querySelector(`.nt-pair--pdp[data-mode="checkbox"][data-anchor-id="${pfc.dataset.productId}"]`);
  if (!block) return;
  const picked = Array.from(block.querySelectorAll('nt-pair-item')).filter((item) => item.checked);
  if (!picked.length) return;
  const incomplete = picked.find((item) => !(item.idInput && item.idInput.value));
  if (incomplete) {
    event.preventDefault();
    event.stopImmediatePropagation();
    incomplete.scrollIntoView({ block: 'center', behavior: 'smooth' });
    incomplete.flagMissing();
    return;
  }
  ntPending = { productId: String(pfc.dataset.productId), picked, block, at: Date.now() };
}

/** The main product's own form on the PDP (not a match, the cart drawer, a quick add or the sticky bar). */
function ntMainForm(block) {
  return Array.from(document.querySelectorAll('product-form-component')).find(
    (c) =>
      c.dataset.productId === block.dataset.anchorId &&
      !c.closest('nt-pair-item, cart-drawer-component, sticky-add-to-cart, dialog') &&
      c.querySelector('form input[name="id"]')
  );
}

/** Marks on the block whether the main product is in the cart; the buttons' text follows. */
function ntSetMainInCart(block, value) {
  if (block.dataset.mainInCart === String(value)) return;
  block.dataset.mainInCart = String(value);
  block.querySelectorAll('nt-pair-item').forEach((item) => item.resolve && item.resolve());
}

async function ntReadCart(block) {
  const response = await fetch('/cart.js', { headers: { Accept: 'application/json' }, cache: 'no-store' });
  const cart = await response.json();
  const inCart = cart.items.some((i) => String(i.product_id) === block.dataset.anchorId);
  ntSetMainInCart(block, inCart);
  // Past the discount's limit the match could cost more than the price shown, so the offer is hidden (as in the cart
  // drawer; same rule as blocks/nt-pair-offer.liquid). It comes back when items leave the cart.
  const ids = block.dataset.offerIds || '';
  const units = cart.items.reduce((sum, i) => sum + (ids.includes(`,${i.product_id},`) ? i.quantity : 0), 0);
  block.hidden = units > Number(block.dataset.maxMatches) - (inCart ? 0 : 1);
  return inCart;
}

const ntRefreshMain = () =>
  document.querySelectorAll('.nt-pair--pdp[data-anchor-id]').forEach((block) => ntReadCart(block).catch(() => {}));

/** Main product still without a size: the theme's own prompt (size-dropdown-validation.js) marks it. */
function ntMainNeedsSize(main) {
  const id = main.querySelector('form input[name="id"]');
  if (!main.classList.contains('size-unselected') && id && id.value) return false;
  const wrapper = main.querySelector('add-to-cart-component');
  if (wrapper && main.classList.contains('size-unselected')) wrapper.click();
  const picker = document.querySelector(`variant-picker[data-section-id="${main.dataset.sectionId}"]`);
  const empty = picker && Array.from(picker.querySelectorAll('select')).find((s) => !s.value);
  (empty || main).scrollIntoView({ block: 'center', behavior: 'smooth' });
  return true;
}

/** One request with the main product (its form as filled in: variant, quantity, properties) and the match. */
async function ntAddBoth(item, block) {
  const done = () => {
    clearTimeout(item.addingTimer);
    item.classList.remove('is-adding');
  };
  try {
    // Asked again at the tap: the cart may have changed in another tab.
    const inCart = await ntReadCart(block).catch(() => false);
    if (block.hidden) {
      done();
      return;
    }
    if (inCart) {
      done();
      item.fromViewer = Boolean(item.adding && item.adding.viewer);
      item.form.requestSubmit();
      return;
    }
    const main = ntMainForm(block);
    if (!main || ntMainNeedsSize(main)) {
      if (main) ntTrack('pair_offer_size_missing', item.adding || ntSnapshot(item), { atc_source: 'main' });
      done();
      return;
    }
    const data = new FormData();
    const put = (i, form) => {
      for (const [key, value] of new FormData(form)) {
        if (key === 'id' || key === 'quantity' || key === 'selling_plan') {
          if (value) data.append(`items[${i}][${key}]`, value);
        } else if (key.startsWith('properties[')) data.append(`items[${i}][properties]${key.slice(10)}`, value);
      }
    };
    put(0, item.form);
    put(1, main.querySelector('form'));
    const sections = Array.from(document.querySelectorAll('cart-items-component'))
      .map((c) => c.dataset.sectionId)
      .filter(Boolean);
    data.append('sections', sections.join(','));
    data.append('sections_url', window.location.pathname);
    // eslint-disable-next-line no-undef
    const url = (typeof Theme !== 'undefined' && Theme.routes && Theme.routes.cart_add_url) || '/cart/add.js';
    const response = await fetch(url, { method: 'POST', headers: { Accept: 'application/json' }, body: data });
    const result = await response.json();
    if (!response.ok || result.status) {
      item.showError(result.description || result.message);
      done();
      return;
    }
    done();
    if (item.adding) item.adding.source = 'both';
    ntSetMainInCart(block, true);
    item.dispatchEvent(
      new CustomEvent('cart:update', {
        bubbles: true,
        detail: {
          resource: {},
          sourceId: 'nt-pair',
          data: { source: 'product-form-component', itemCount: 2, productId: block.dataset.anchorId, sections: result.sections, ntPair: true },
        },
      })
    );
  } catch (error) {
    console.error('nt-pair: both items not added', error);
    item.showError(item.dataset.errorLabel);
    done();
  }
}

async function ntAddPicked({ picked, block }) {
  const items = picked.map((item) => ({ id: Number(item.idInput.value), quantity: 1, properties: { _nt_pair: 'pdp' } }));
  const sections = Array.from(document.querySelectorAll('cart-items-component'))
    .map((c) => c.dataset.sectionId)
    .filter(Boolean);
  // Theme is a global const (snippets/scripts.liquid), not a window property; its cart_add_url has the locale and '.js'.
  // eslint-disable-next-line no-undef
  const url = (typeof Theme !== 'undefined' && Theme.routes && Theme.routes.cart_add_url) || '/cart/add.js';
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ items, sections: sections.join(','), sections_url: window.location.pathname }),
    });
    const data = await response.json();
    if (!response.ok || data.status) throw new Error(data.description || data.message || String(response.status));
    picked.forEach((item) => (item.checked = false));
    block.dispatchEvent(
      new CustomEvent('cart:update', {
        bubbles: true,
        detail: {
          resource: {},
          sourceId: 'nt-pair',
          data: { source: 'product-form-component', itemCount: items.length, sections: data.sections, ntPair: true },
        },
      })
    );
  } catch (error) {
    console.error('nt-pair: ticked items not added', error);
  }
}

// Horizon handles submit with a capture listener on document (component.js), so a listener on the
// form runs after the add was already sent. A capture listener on window runs first: while an
// option (size, letter) is still empty, stop the add and mark the option instead.
if (!window.ntPairSubmitGuard) {
  window.ntPairSubmitGuard = true;
  window.addEventListener(
    'submit',
    (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const item = form.closest('nt-pair-item');
      if (!item) {
        ntOnMainSubmit(event, form);
        return;
      }
      if (typeof item.flagMissing !== 'function') return;
      // The id always follows what the selects show at this moment, whatever re-rendered the item before.
      item.resolve();
      const idInput = item.idInput;
      const stop = () => {
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      if (!idInput || !idInput.value) {
        stop();
        item.flagMissing();
        return;
      }
      // One click = one item: while an add is on its way, further submits (double tap) are dropped.
      if (item.classList.contains('is-adding')) {
        stop();
        return;
      }
      item.hideError();
      item.classList.add('is-adding');
      item.adding = { ...ntSnapshot(item), source: 'match', viewer: Boolean(item.fromViewer) };
      item.fromViewer = false;
      clearTimeout(item.addingTimer);
      item.addingTimer = setTimeout(() => item.classList.remove('is-adding'), 6000);
      // PDP, main product not in the cart: the match alone would cost full price, so one tap adds both.
      const block = item.mainBlock;
      if (block) {
        stop();
        ntAddBoth(item, block);
      }
    },
    true
  );

  // The add finished (Horizon's CartAddEvent bubbles from the item's form, also on error): allow the next one.
  document.addEventListener(
    'cart:update',
    (event) => {
      const item = event.target instanceof Element ? event.target.closest('nt-pair-item') : null;
      if (!item) return;
      clearTimeout(item.addingTimer);
      item.classList.remove('is-adding');
      // tile_click_source: 'both' = one tap added the main product too, 'match' = the match only.
      const added = item.adding;
      item.adding = null;
      if (added && !(event.detail && event.detail.data && event.detail.data.didError)) {
        ntTrack('pair_offer_add', added, { tile_click_source: added.source, tile_window: added.viewer ? 'viewer' : added.window });
      }
    },
    true
  );

  // Any cart change (main product added, removed) and a page restored from the back button: button text follows.
  document.addEventListener('cart:update', () => setTimeout(ntRefreshMain, 300));
  window.addEventListener('pageshow', (event) => event.persisted && ntRefreshMain());

  // Horizon reports a failed add on window with the form component's id; our items have no error slot of
  // Horizon's own, so show Shopify's message under the item.
  window.addEventListener('cart:error', (event) => {
    const sourceId = event.detail && event.detail.sourceId;
    const pfc = sourceId ? document.getElementById(sourceId) : null;
    const item = pfc ? pfc.closest('nt-pair-item') : null;
    if (!item) return;
    clearTimeout(item.addingTimer);
    item.classList.remove('is-adding');
    item.showError(event.detail.data && event.detail.data.message);
  });

  // After the main product is in the cart (Horizon's CartAddEvent from that form), add the ticked matches.
  document.addEventListener('cart:update', (event) => {
    const pending = ntPending;
    if (!pending) return;
    const data = (event.detail && event.detail.data) || {};
    if (data.ntPair) return;
    if (data.source !== 'product-form-component' || String(data.productId) !== pending.productId) return;
    ntPending = null;
    if (data.didError || Date.now() - pending.at > 20000) return;
    ntAddPicked(pending);
  });
}

// The cart summary's top fade (Horizon mask-image) only while it is scrolled, so the panel heading is never faded at rest.
if (!window.ntSumScroll) {
  window.ntSumScroll = true;
  const sumSync = (s) => document.documentElement.classList.toggle('nt-sum-scrolled', !!s && s.scrollTop > 1);
  document.addEventListener('scroll', (e) => {
    const t = e.target;
    if (t instanceof Element && t.classList.contains('cart-drawer__summary')) sumSync(t);
  }, { capture: true, passive: true });
  window.addEventListener('cart:update', () => setTimeout(() => sumSync(document.querySelector('.cart-drawer__summary')), 400));
}
