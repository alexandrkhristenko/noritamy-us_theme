// Card swatches (collection and search grids). The theme swaps the card photo to the chosen colour's own
// image; most products have no image per colour, so the swatch looked dead. A colour with no media of its
// own opens the product page in that colour instead. A colour with its own media stays on the card.
//
// Tap / click picks and opens at once. The keyboard is different: inside a radio group the arrow keys move
// the selection and fire `change` on every step, so opening on `change` threw a keyboard user off the page
// on the first arrow press. Arrows now only move the selection (the theme still updates the card); Enter or
// Space on a swatch opens it.
(() => {
  const SWATCH = (el) => el instanceof HTMLInputElement && el.type === 'radio' && el.name.endsWith('-swatch');
  const OPENS_PRODUCT = (el) => SWATCH(el) && !el.dataset.optionMediaId;
  let arrowAt = 0;
  let leaving = false;

  const open = (input) => {
    const card = input.closest('product-card');
    const link = card && card.querySelector('a[href*="/products/"]');
    if (!link || leaving) return;
    leaving = true;
    const url = new URL(link.href, location.href);
    if (input.dataset.variantId) url.searchParams.set('variant', input.dataset.variantId);
    // let the theme finish its own update first (it rewrites the card link for multi-option products)
    setTimeout(() => {
      const target = input.dataset.variantId ? url.href : new URL(link.href, location.href).href;
      location.assign(target);
    }, 120);
  };

  document.addEventListener('keydown', (event) => {
    if (!SWATCH(event.target)) return;
    if (event.key.startsWith('Arrow')) {
      arrowAt = Date.now();
    } else if ((event.key === 'Enter' || event.key === ' ') && OPENS_PRODUCT(event.target)) {
      event.preventDefault();
      event.target.checked = true;
      open(event.target);
    }
  });

  document.addEventListener('change', (event) => {
    if (!OPENS_PRODUCT(event.target)) return;
    if (Date.now() - arrowAt < 500) return;
    open(event.target);
  });

  // back from the product page (bfcache): the page is live again
  addEventListener('pageshow', () => { leaving = false; });
})();
