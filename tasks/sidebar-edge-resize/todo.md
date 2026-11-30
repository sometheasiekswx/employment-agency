# Workspace navigation edge tasks

Use the [implementation plan](plan.md) for the agreed behavior, measured baseline, release cases and verification commands.

## First preview

- [x] **1. Cover the full edge and the initial snap zones.** The regression reproduced the original defect on the installed export from `41c6c6a`. Dragging from y = 2 toward 180 px left the rail at 272 px. The first preview passed drags in both directions at the top, middle and bottom, the original 12 px snap boundaries, overdrag and cancellation. [Browser suite](../../tests/snap-navigation-browser.cjs)
- [x] **2. Deliver the desktop edge.** The full-height divider followed the pointer and accepted keyboard adjustments. A click at a custom width left it in place. Browser checks verified keyboard focus, pointer feedback and both themes. [Shell tests](../../frontend/src/components/shell.test.tsx) · [Design guidance](../../DESIGN.md#composition-and-navigation)
- [x] **3. Verify the responsive control.** Checked adjacent controls and native scrolling, intermediate widths, pointer types, color modes and the mobile dock. The full local and hosted browser suite passed against the first preview’s production export. [Browser runner](../../tests/run_browser_checks.py)

## First preview verification on 30 November 2026

- The production build, TypeScript check, ESLint, 412 frontend tests and 476 Python tests passed.
- Chromium exercised mouse input and emulated native touch drags on the desktop rail and mobile dock. WebKit exercised mouse drags and touch taps. The browser checks cover the 900/901 px layout transition, width retention between routes, default width on reload, reduced motion, and keyboard access. [Gesture tests](../../tests/snap-navigation-browser.cjs)
- A fresh pointer drag keeps the line one pixel wide. Keyboard focus displays a three-pixel indicator. On a wide touch viewport, Escape during a held drag restores the starting width even with focus elsewhere. The tests reproduced both earlier failures before verifying the fixes.
- At 1024 × 340, a native scrollbar drag scrolled the sidebar independently of its edge. At intermediate widths the visible labels stayed fully opaque, and the compact layout removed hidden profile controls from the focus order.

## Follow-up from local testing on 30 November 2026

- [x] **Preserve the labeled widths in the screenshots.** The first preview held an icon-only rail at 111 px. In the follow-up build, a mouse release at 111 px settled at the then-current 80 px minimum, and releases at 151 px and 191 px settled at 219 px. Tested 219, 232, 260, 271 and 272 px as exact widths, plus the midpoint for both pointer types. Arrow keys skip the gap. [Gesture tests](../../tests/snap-navigation-browser.cjs)
- [x] **Give the footer text room.** The previous preview split the last letter from “workspace” at a held 213 px. The updated desktop footer kept all four words in “Alex Morgan” and “Local workspace” intact at 213 and 219 px. The expanded dock also kept the identity readable and reachable on 320 and 390 px viewports with 200% text. [Navigation styles](../../frontend/src/components/workspace-navigation.css)
- [x] **Use the whole top edge on mobile.** This first mobile revision removed the visible grip and extended the control over the top border, including both corners. Verified tapping, vertical drags, keyboard focus and five usable destinations. In the local preview at 390 × 844, a tap and an upward drag at x = 1 opened the dock and a downward drag at x = 388 closed it. [Shell](../../frontend/src/components/shell.tsx)
- [x] **Verify the rebuilt frontend.** The production export, TypeScript, ESLint, 412 frontend tests and 476 Python tests passed. The full local and hosted browser acceptance suite passed. Chromium exercised mouse drags and emulated touch gestures on the rail and dock. WebKit exercised mouse drags and touch taps. [Gesture suite](../../tests/snap-navigation-browser.cjs) · [Browser runner](../../tests/run_browser_checks.py)

## Earlier narrower icon rail preview

- [x] Reduced the minimized widths from 80 to 68 px with a fine pointer and from 88 to 76 px with a coarse pointer. In the production preview, the brand, five destinations and theme control each measured 44 × 44 px, with their icons aligned within one pixel of the center. [Navigation styles](../../frontend/src/components/workspace-navigation.css)
- [x] Verified snapping, keyboard resizing and all seven targets in Chromium and WebKit. At 250 px and 340 px window heights, Chromium could drag the native scrollbar, activate the theme control and resize from the bottom of the divider. The production build, type check, lint, 412 frontend tests, and responsive accessibility checks across six views and five widths passed. [Navigation tests](../../tests/snap-navigation-browser.cjs) · [Responsive checks](../../tests/redesign-browser.cjs)

## Compact mobile dock and expanded profile

- [x] Reduced the closed dock from 79 px to 66 px at 390 × 844 and 690 × 844. A centered 32 × 3 px grabber fits above the five tabs. The full top edge accepts taps and drags. The third tab now reads “Search” and opens Search preferences. [Navigation styles](../../frontend/src/components/workspace-navigation.css)
- [x] The open sheet fills the 788 px below the 56 px header at both viewport widths. It opens all four profile fields every time, including after a manual collapse. Checked the header, links, scrollable footer and enlarged text on narrow phones and in short landscape. [Responsive checks](../../tests/redesign-browser.cjs)
- [x] Verified repeat taps, keyboard operation and drag releases in Chromium and WebKit. A Chromium touch moving 2 px while closing the sheet stayed on Opportunities and a subsequent tap on Search opened the correct page. [Gesture tests](../../tests/snap-navigation-browser.cjs)
- [x] The final production build, TypeScript check, ESLint, 413 frontend tests, 476 Python tests and the full local and hosted browser acceptance suite passed. The responsive accessibility checks covered six views at five widths. [Browser runner](../../tests/run_browser_checks.py)

## Tighter spacing in the minimized desktop rail

- [x] Restored the 80 px mouse and 88 px touch-desktop rail widths from the reference. Measured all seven controls at 44 × 44 px in the local build. The logo is 40 px, the five destination icons are 19 px and the theme icon is 18 px. The destination and theme icons match their expanded sizes. [Navigation styles](../../frontend/src/components/workspace-navigation.css)
- [x] Reduced the four gaps between destination buttons from 4 px to 2 px. The Settings button and theme control each sit 8 px from the divider. [Geometry checks](../../tests/snap-navigation-browser.cjs)
- [x] Verified desktop resizing and the mobile dock in Chromium and WebKit on the rebuilt export, along with six responsive views at five widths. The production build, type check, lint and all 413 frontend tests passed. [Responsive checks](../../tests/redesign-browser.cjs)

## Local build

The preview serves the shared production frontend and a disposable sample workspace. Above 900 CSS pixels, drag the side divider to try the labeled range and compact rail. At 900 CSS pixels or below, drag the dock’s top border up or down, or tap it. [Open the local preview](http://127.0.0.1:8788/discover/)

To restart the preview after it has been stopped, run this from the shared software checkout.

```sh
PYTHONPATH=. .venv/bin/python tests/serve_concept_fixture.py --port 8788
```
