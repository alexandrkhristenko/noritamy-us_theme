# Pair offer tracking

Events of the "second item at 20%" offer (product page and cart drawer), pushed to `window.dataLayer` by
`assets/nt-pair-offer.js`. **The same file on noritamy.co.il and noritamy.com: change it in one, copy it to the other.**
GTM forwards to GA4. No Meta or Google Ads tags, and no key events.

## Events

| Event | Fires when | `tile_window` | Extra fields |
| --- | --- | --- | --- |
| `pair_offer_view` | Half of a match is on screen. Once per match and place per page view. | `pdp`, `cart` | |
| `pair_offer_open` | The viewer (photos, video, description) opens. | `pdp`, `cart` | |
| `pair_offer_add` | The store confirmed the match was added. | `pdp`, `cart`, `viewer` | `tile_click_source`: always `match` (each button adds its own item only) |
| `pair_offer_size_missing` | Add was tapped with an option still empty. Nothing is added. | `pdp`, `cart` | `atc_source`: `match` (on the card), `viewer`, `main` (the main product needs a size); `option_name` |
| `pair_offer_close` / `pair_offer_reopen` | The cart panel is closed to one row / opened again. | `cart` | |

## Fields on every event

Names are the existing ones, so they need no new GTM variable or GA4 dimension.

| Field | Value |
| --- | --- |
| `feature_version` | version of the offer: `pair_v5`, or `pair_v5_sale` in site-wide sale mode (`snippets/nt-pair-config.liquid`, key `version`). Raise it with every change to matches, texts, photos or place. |
| `tile_product_id` | the match (product id) |
| `tile_collection` | `pair:<main product handle>` |
| `tile_price` | the price shown: after the pair discount, or the sale price in sale mode |
| `tile_discount_pct` | `20`, or `0` in site-wide sale mode (it was `6` from 2026-12-27, `pair_v3` and `pair_v4`) |
| `position_served`, `position_shown` | the match's place in the list, from 1 |
| `ecommerce` | one item: the match |

Every other shared field is sent as `null`, so GTM carries nothing over from the previous event.

## Orders

The order line of a match has two hidden properties: `_nt_pair` (`pdp` or `cart`, the place it was added from; the viewer
counts as the place it was opened from) and `_nt_pair_v` (the version). Sales are read from these, not from GA4.

## GTM and GA4 setup, per store

Containers: `GTM-NFXS7F5F` (IL), `GTM-MDXMWV7K` (US).

- **Trigger** "CE - tile tracking events": add `pair_offer_view`, `pair_offer_open`, `pair_offer_add`,
  `pair_offer_size_missing`, `pair_offer_close` and `pair_offer_reopen` to the regex. An event that is not in the regex never reaches GA4.
- Check that `tile_window`, `tile_click_source`, `atc_source` and `option_name` are event parameters of the GA4 tag and
  event-scoped custom dimensions in GA4.
