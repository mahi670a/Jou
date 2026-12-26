# JournalMe v16.0 — UI/UX Redesign Notes

This folder is the redesigned working copy of JournalMe. The original archive
supplied with the task was not modified. The redesign
keeps the application static and dependency-free at runtime: no build step,
framework, external service, or new network dependency was added.

## Preview

| Desktop workspace | Desktop calculator |
| --- | --- |
| ![Desktop workspace](preview/desktop-workspace.png) | ![Desktop calculator](preview/desktop-calculator.png) |

| Mobile ledger | Mobile calculator |
| --- | --- |
| ![Mobile history](preview/mobile-history.png) | ![Mobile calculator](preview/mobile-calculator.png) |

More previews are in `preview/`.

## Architecture preserved

- **IndexedDB:** database name `CryptoJournal`, version `4`, and the stores
  `trades`, `accounts`, `settings` are unchanged, including all existing
  indexes and record fields. No migration was added.
- **Trade data:** ids, `uid`, account relationships, prices, risk values,
  fees, computed position fields, notes, strategies, and base64 screenshots
  remain in the same fields.
- **Business logic:** `fees.js`, `sync.js`, `server/server.py`,
  `server/recover.py`, and `server/install.command` are byte-for-byte
  identical to the source. The source-identical functions also include
  `computeRiskMetrics`, `calculateRisk`, `calculateTradePnL`,
  `calculateTotalPnL`, and the backup sanitizing functions.
- **Backup format:** ZIP export/import, `data.json`, `images/` filenames, and
  the restore/replace security checks are unchanged.
- **Calculator:** all formulas, fee rates, risk math, validation rules,
  `localStorage` keys, and reset defaults are preserved. Display formatting
  now uses thousands separators and clearer validation feedback.

## Design system

The direction is a private, editorial trading desk rather than a generic dark
dashboard:

- **Palette:** deep forest navigation, warm paper surfaces, ink text, a single
  lime accent for active states, and restrained green/red for results.
- **Typography:** self-hosted Vazirmatn with stronger hierarchy, tabular
  numeric values, and comfortable RTL line lengths.
- **Layout:** a sticky desktop sidebar, a sticky mobile top bar, and a
  five-item mobile bottom navigation. Content uses clear section headings,
  cards, and quiet dividers rather than nested boxes.
- **Components:** consistent forms, buttons, pills, tables, empty states,
  dialogs, toasts, tooltips, progress bars, and focus-visible states.
- **Motion:** only short section reveals, button feedback, and toast entry;
  `prefers-reduced-motion` disables these.

Tokens and shared controls live in `style.css`; page layouts live in
`ui.css`; the calculator-specific responsive layer lives in
`calculator/calc.css`.

## What was redesigned

1. **App shell and navigation** — brand lockup, sidebar with quick calculator
   entry, local-storage privacy note, top date line, mobile top bar, and
   bottom navigation.
2. **Account overview** — realized equity hero, profit/loss, total risk,
   active account indicator, base balance edit, and account management.
3. **New trade form** — numbered form cards for identity, price levels, risk
   and execution, and journal notes; live risk panel; sticky submit actions
   on desktop; clear screenshot preview and removal controls.
4. **Open trades** — cards with symbol mark, side, strategy/risk, three price
   levels, date, details, and close action.
5. **Trade history** — summary cards, search/filter bar, responsive ledger
   table that becomes two-column cards on tablets and single-column cards on
   phones.
6. **Monthly dashboard** — month selector, four KPI cards, restyled growth
   chart, and a compact monthly trade table that reflows into cards.
7. **Statistics** — KPI grid, detailed statistics, full growth chart, and a
   3×3 advanced-analysis tile grid with responsive tables.
8. **Backup and sync** — export/import cards, a custom file picker, clear
   plaintext-backup warning, sync panel with compact metadata lines, and
   preserving conflict-confirmation UI.
9. **All dialogs** — balance edit, account management, trade detail,
   close-trade, image viewer, import progress, and iOS share fallback.
10. **Calculator** — single-screen input workspace grouped into three logical
    sections, live result panel, loss/profit scenarios, fee breakdown, net
    R:R, validation messages, mobile sticky result strip, auto-save notice,
    and a reset action.

The source HTML contained 151 element ids used by the existing scripts. All
151 still exist; nine display-only ids were added for the new summary,
open-trade count, risk panel heading, topbar date, and file-picker label.
The calculator keeps all 23 of its original ids and adds six for its
validation notice, section headings, field help, and mobile summary strip.

## Browser QA performed

Automated checks used Playwright with Chromium headless against the local
static copy. Temporary browser profiles kept test data separate from the
user's existing browser database. The original v15.6 copy was served from a
second local port for parity comparisons.

| Suite | Result | Coverage |
| --- | ---: | --- |
| Core workflow | 21 checks | database shape, balance, create/edit/close/delete trade, filters, details, screenshots, dashboard, stats, backup ZIP, restore, accounts, reload persistence |
| Calculator parity | 11 checks | default and edge inputs, Persian digits, maker/taker and VIP combinations, invalid/empty values, reset, localStorage, reload |
| Responsive | 15 checks | 1440, 1180, 1024, 820, 390, 360, and 320 px; all sections; phone modals; calculator; zero horizontal overflow; touch-target audit |
| Accessibility | 0 WCAG A/AA violations | axe-core scan of five workspace sections plus desktop and mobile calculator |
| Secondary controls | 8 checks | quick risk, custom strategies, screenshot removal, balance presets, month navigation, VIP change, account deletion |
| Mobile touch flow | 5 checks | full create, attach, detail, close, and persistence workflow using touch |
| Offline PWA | 5 checks | v16 cache install, offline workspace reload, offline calculator, reconnect |
| Two-device sync | 7 checks | isolated local sync server: pair device 1, push, pair device 2, pull, edit/push, pull back |

Not exercised here: physical iPad/Safari hardware, macOS launchd/Caddy
installation, TLS certificate setup, and production LAN pairing. Those are
unchanged deployment files; the sync API and client path were exercised
through an isolated local single-origin gateway.

## Deployment note

This is a drop-in replacement for the application files, not a data reset.
Deploy it through the existing `server/install.command` flow or serve the
folder with any static server. The service worker version changed to
`journalme-v16.0`, so browsers refresh their cached app shell on the next
load. Existing IndexedDB records are not cleared or re-created.
