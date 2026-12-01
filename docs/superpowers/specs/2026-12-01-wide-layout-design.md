# Tindahan: tablet and laptop layout

Date: 2026-12-01
Status: draft, waiting for owner approval

## Intent

On laptops and tablets the store screens sit in a 640px phone column, leaving most of the screen empty.
The cart is a slide-up panel that has to be opened and closed for every sale. The owner wants the app
to use the space on bigger screens, as at a shop counter, and to stay exactly as it is on phones.

## Goals

- **Phones (under 640px):** no visible change.
- **640–899px (small tablets, phones sideways):** content can grow to the screen width (up to 900px).
  The bottom tab bar and slide-up panels stay.
- **900px and wider (tablets in landscape, laptops):**
  - The tabs move to a **left sidebar**, with the same five tabs, icons and labels.
  - Content grows up to **1280px** wide. The product grid, stats and report fill the width.
  - On **Sell**, the current sale is **always shown on the right** (about 380px, sticky): the same
    contents and buttons as today's cart panel. "Keep selling" is hidden there. The floating
    "N items, Review" button is hidden.
  - Other panels (product, customer, receipt, settings, choosing who takes utang, reminder, backup)
    open as a **right-side panel** about 440px wide, not from the bottom.
- The top bar (date, today's sales, sync pill) spans the content width at every size.

## Non-goals

- No list-and-detail screens for Utang or Stock (option C).
- No change to the sign-in, create or join store screens. They stay as a centered card.
- No new features, and no change to how anything is saved.

## Approaches considered

- **A. Widen and reflow:** CSS only. It keeps the phone-style bottom bar and slide-up panels on
  laptops. Rejected as too small a win.
- **B. Real tablet/laptop layout:** chosen by the owner. A sidebar, a sale panel that stays docked,
  and right-side panels.
- **C. B plus list and detail for Utang and Stock:** much more restructuring for screens people use
  briefly. Rejected.

## Design

- **Size check:** one `useWide()` hook on `matchMedia('(min-width: 900px)')`, with a listener so
  rotating or resizing switches layouts live. The 640–899px band is CSS only (`.wrap` max-width).
- **Shell (`OwnerApp`):** when wide, render the sidebar and a content area. When not, render
  today's markup unchanged.
- **Docked sale:** reuse `CartSheet` as is, with a `docked` prop that hides "Keep selling" and makes
  `close` do nothing, apart from flows that open other panels (picking a customer, the receipt),
  which still open the right-side panel. With an empty cart, it shows the existing
  "Nothing in this sale yet." empty state.
- **Panels:** the same `Drawer`, with `placement` set to `right` and `width` about 440 when wide,
  and `bottom` otherwise.
- **CSS:** media queries in the existing `<style>` block, using the existing color tokens, so dark
  mode keeps working.

## Left to the builder

- The exact sidebar look (a vertical `Segmented` if this antd version supports it, otherwise plain
  styled buttons). The active tab uses the brand color, as the bottom bar does today.
- The number of grid and stats columns at each width.

## Checks

- Screenshots at 390, 768, 1024 and 1440px wide, for Sell (empty cart and with items), Stock, Utang,
  Report and one right-side panel, in light and dark mode.
- At 390px wide the screens must match today's layout.

## Change (2026-12-01): nav rail

The owner chose a slim **nav rail everywhere from 640px**, not the bottom bar at 640–899px or the wide
sidebar at 900px and up. The rail is 84px wide: the app icon at the top, then the five tabs with the icon
above the label. On portrait tablets (640–899px), which have no docked sale yet, a slim cart bar
("N items, Review") stays at the bottom, beside the rail. Phones (under 640px) are unchanged.

## Change (2026-12-01): Gmail-style nav

The owner asked for Gmail style, both versions. A ☰ button at the top of the rail switches between:
- **Folded (Gmail tablet app):** an 84px rail, with the icon above the label and a soft pill behind the
  current tab's icon.
- **Open (Gmail on a computer):** 248px wide, with the icon beside the label and a rounded pill across
  the current row.

The choice is saved on the device. With no saved choice, the menu is open at 1200px and wider and
folded below that. The pill is a tint of the brand color (`color-mix`), so it follows dark mode. No
Compose-style action button, because each screen already has its own Add button.
