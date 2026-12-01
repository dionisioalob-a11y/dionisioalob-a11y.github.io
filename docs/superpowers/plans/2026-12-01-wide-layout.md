# Tablet and Laptop Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Tindahan's store screens use the space on tablets and laptops (sidebar, wide content, sale docked on the right, right-side panels) while leaving phones unchanged.

**Architecture:** One `useWide()` hook (`matchMedia('(min-width: 900px)')`, live listener) switches `OwnerApp` between today's phone shell and a wide shell. The 640–899px band is CSS only. The docked sale reuses `CartSheet` with a `docked` prop. Panels reuse the same antd `Drawer`, with `placement` chosen from `useWide()`.

**Tech Stack:** The existing inline React + antd 5.21.6 + htm in `index.html` (app code is the last `<script>` block). No new dependencies. Playwright against the Firebase emulators for visual checks.

**Spec:** `docs/superpowers/specs/2026-12-01-wide-layout-design.md`

## Global Constraints

- Under 640px wide, the store screens must look the same as today (compare 390px screenshots before and after).
- 640–899px: `.wrap` grows to the screen width, up to 900px. Bottom tab bar and bottom panels stay.
- 900px and wider: left sidebar with the same five tabs (Sell, Sales, Stock, Utang, Report: same icons, labels and `useHashTab` behavior). Content max-width 1280px. Panels open on the right, about 440px wide. On Sell, the sale is docked on the right, about 380px wide and sticky.
- Use the existing CSS color tokens (`--bg`, `--surf`, `--ink`, `--brand`, `--sun`, `--line`, and so on), so light and dark mode both work. Never hard-code colors.
- Sign-in, create-store and join-store screens are unchanged.
- No change to data, writes or rules. Every new user-facing string gets a `TL` (Taglish) entry.
- Never read or edit the inlined library `<script>` lines before the app script.

## Review Focus

1. **Rotating or resizing across 900px while a panel is open or the cart has items.** Expected: the layout switches live, the cart contents stay, and an open panel stays open (it may move from bottom to right). Nothing errors. → Task 1 (hook) and Task 2 (docked cart).
2. **Docked sale finishing a sale.** Expected: completing a cash or GCash sale opens the receipt in the right-side panel. Utang opens "Who is taking utang?" there. Afterwards the docked sale shows the empty state again. → Task 2.
3. **Helper account on a wide screen.** Expected: the same role limits as on phones (no cost figures, no Void, no product edit). The sidebar doesn't expose owner-only items. → Task 1.
4. **Long product names and 100+ products in the wide grid.** Expected: names wrap, the grid scrolls in the content area, and the docked sale stays visible (sticky). → Task 2.
5. **Dark mode at 1440px.** Expected: the sidebar, docked sale and right-side panel use the dark tokens, with no white blocks. → Tasks 1 and 2 (screenshots).

---

### Task 1: Wide shell (hook, sidebar, widths, right-side panels)

**Files:**
- Modify: `index.html`: the `<style>` block (`.wrap`, `main`, `.footer`, `.grid`, `.stats`, `.ant-drawer-bottom …` rules, around lines 37–83), the small UI pieces area (new `useWide`, near `useHashTab` ~line 1239), and `OwnerApp` (~lines 1655–1700).

**Interfaces:**
- Produces: `useWide() -> boolean` (true at ≥ 900px, updates on `change`). `OwnerApp` renders `<div class="shell wide">` with `<nav class="sidebar">` and `<main class="wrap">` when wide, and today's markup when not. The `Drawer` gets `placement` = `wide ? 'right' : 'bottom'`, and `width` 440 when wide.

- [ ] **Step 1: Before screenshots.** Start the emulators (`npx firebase emulators:start --project demo-tindahan --only auth,firestore`) and a static server on localhost:8000. Sign in through the emulator, create a store and load the sample store. Save Playwright screenshots of Sell, Stock, Utang and Report at 390×844 into `.playwright-mcp/before-390-<tab>.png` (git-ignored scratch).
- [ ] **Step 2: Add `useWide()`** next to `useHashTab`, using `matchMedia` with an `addEventListener('change')` listener and cleanup.
- [ ] **Step 3: CSS.**
  - Add `@media (min-width: 640px)`: `.wrap` max-width 900px.
  - Add the `.shell.wide` rules:
    - a grid with the sidebar (about 200px) and the content;
    - `.wrap` max-width 1280px;
    - `main` bottom padding reduced, since there's no fixed footer;
    - `.stats` with 4 columns;
    - `.grid` minmax kept, so it auto-fills more columns.
  - Sidebar: sticky, full height, `--surf` background, `--line` border. The active item uses `--brand`/`--onbrand`, the same as the bottom bar's selected state.
- [ ] **Step 4: `OwnerApp` wide branch.**
  - The top bar stays on top and spans the content.
  - The sidebar holds the five tabs: a vertical `Segmented` if `vertical` works in 5.21.6, otherwise plain buttons with `aria-current`. Same `setTab`.
  - No `.footer` when wide.
  - The `Drawer` uses `placement="right"`, `width={440}`, full height, and a scrolling body.
- [ ] **Step 5: Verify.**
  - `node --check` on the extracted app script, and `npm test`.
  - Screenshots at 390, 768, 1024 and 1440px of Stock, Utang, Report and the product panel, in light and dark mode.
  - The 390px Stock, Utang and Report shots must look the same as Step 1.
  - Resize from 1440 to 700 with the product panel open: the layout switches and nothing errors in the console.
  - Sign in as a helper (join via invite) at 1440px: the same gating as on phones.
- [ ] **Step 6: Commit** `feat: tablet and laptop shell with sidebar and right-side panels`.

### Task 2: Sale docked on Sell

**Files:**
- Modify: `index.html`: `CartSheet` (~line 1365), `SellView` (~line 1247), `OwnerApp`'s Sell rendering and footer cart button, and CSS for `.sell-wide`/`.dock`.

**Interfaces:**
- Consumes: `useWide()` and the wide shell from Task 1.
- Produces: `CartSheet({open, close, msg, docked})`. When `docked` is true, "Keep selling" is hidden and "Clear sale" only clears (no `close`). The `open(...)` calls for `pick`/`receipt` stay as they are, so they open the right-side panel.

- [ ] **Step 1:** In the wide Sell tab, render a two-column `.sell-wide`: `SellView` on the left, `<aside class="dock">` with a "Current sale" heading (existing `TL` entry) and `<CartSheet docked … />` on the right. Make `.dock` sticky under the top bar, with its own scroll if taller than the screen. Hide the floating `cartbtn` when wide.
- [ ] **Step 2:** Add the `docked` prop to `CartSheet` as specified in Interfaces. The empty cart shows the existing "Nothing in this sale yet." empty state.
- [ ] **Step 3: Verify** at 1440 and 1024px, light and dark:
  - Tap 3 products. The docked sale updates live. Change the quantity with −/+.
  - Complete a cash sale: the receipt opens in the right panel, and the docked sale returns to empty.
  - Run an utang sale: "Who is taking utang?" opens in the right panel, and picking a customer shows the receipt.
  - Use a long product name. Load more products (sample plus 20 more) so the grid scrolls while the dock stays visible.
  - With items in the cart, resize from 1440 to 390: the cart keeps its items, and the floating "N items" button appears.
  - At 390px, Sell must look the same as Task 1 Step 1's `before-390-sell.png`.
  - Run `node --check` and `npm test`.
- [ ] **Step 4: Commit** `feat: dock the current sale beside products on wide screens`.
