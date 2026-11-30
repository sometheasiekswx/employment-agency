# Resize workspace navigation from its edge

Agreed on 29 November 2026 and revised after local testing on 30 November. The desktop rail and mobile dock use their existing edge lines as the resize controls. [Implementation tasks](todo.md)

## Agreed interaction

- On viewports wider than 900 CSS pixels, remove the visible center grip. A drag can start anywhere along the line, from top to bottom. Hovering or dragging subtly brightens the line and shows a horizontal resize cursor. Keyboard focus has a visible indicator.
- The rail follows a horizontal drag within its limits. The compact rail is 80 px wide with a fine pointer or 88 px with a coarse pointer. Center the 40 px logo, 19 px navigation icons and 18 px theme icon in 44 × 44 px controls. Leave 2 px between navigation buttons and 8 px on each side of the footer divider. The upper limit is 272 px.
- A single desktop click or tap keeps the width in place. The two accepted labeled widths in the screenshots measure 219 and 272 CSS pixels. Keep every released width between them. A release below 219 px snaps to the nearer of the compact icon rail and the 219 px labeled rail, with a tie going to the labeled rail. The same rule applies to slow and fast desktop drags.
- Allow the owner and workspace label enough room to read at narrow widths. On desktop, wrap the theme button to its own row when the identity and button cannot fit together.
- At 900 px and below, a small centered grabber marks the dock’s draggable edge. Tap or drag anywhere along the top border. The compact tab for Search preferences reads “Search”. All five destinations are reachable in either position.
- The expanded mobile dock fills the available height below the workspace header. Each opening reveals all four profile fields. The user can collapse Profile details manually. The workspace identity and long details remain reachable by scrolling inside the dock, including at enlarged text sizes.

## Original behavior

The original shell put a keyboard-accessible button over the rail’s one-pixel border. At a standard desktop font size, its mouse target was 24 px wide and 48 px tall. A decorative span drew the grip and carried its focus outline. The gesture hook captured the pointer and used a midpoint or fast flick to choose one of two widths. The bottom dock used the same button for vertical gestures. [Shell](../../frontend/src/components/shell.tsx) · [Navigation styles](../../frontend/src/components/workspace-navigation.css) · [Gesture handling](../../frontend/src/components/use-workspace-navigation.ts)

On 29 November 2026, a Chromium check used the installed frontend from revision `41c6c6a` with the disposable fictional workspace. At 1440 × 900, the right border of the expanded rail was at x = 271. Drags starting at y = 2, 225, 675 and 898 left it at 272 px. The same 125 px leftward drag at y = 450 moved it to 147 px and settled at 80 px. The original browser suite started most gestures at the button’s center. [Browser coverage](../../tests/snap-navigation-browser.cjs)

The first local preview retained intermediate icon-only widths. It also split “workspace” across lines in the footer at 213 px. On a 390 px phone, its centered dock control missed both ends of the actual top border. These observations supply the regression cases for the revised behavior.

## Approach

Extend the transparent desktop pointer target along the one-pixel border. Start with its current widths of 24 px for fine pointers and 44 px for coarse pointers. Verify hit testing beside the scrollbar, navigation links and main content. Draw hover, drag and keyboard focus feedback along the line itself.

Store the settled desktop width in the shared shell. This retains it across in-app navigation and starts a fresh page load at 272 px. Use the existing pointer capture and drag threshold. Clamp the live width to the computed limits. On release, apply the midpoint between the compact rail and the minimum labeled width. Escape, pointer cancellation and interrupted capture restore the exact pre-drag width. Give the mobile dock a full-width top-edge target and use its existing vertical drag, tap toggle and two-position release. [Gesture handling](../../frontend/src/components/use-workspace-navigation.ts) · [App layout](../../frontend/src/app/layout.tsx)

Expose the desktop edge as a focusable vertical separator with an accessible name, controlled pane, minimum, maximum and current width. Left and Right adjust the labeled width by one pixel and jump across the gap from 219 px to the compact rail or back. Home and End go to the limits. The dock has its own named expand/collapse button. Keep visible labels legible, give icon links accessible names and remove hidden controls from the focus order. Size the footer using the available space and the actual text. [Shell](../../frontend/src/components/shell.tsx) · [Navigation styles](../../frontend/src/components/workspace-navigation.css)

## Ordered tasks

1. **Specify the desktop gesture in the browser suite.** From the rail’s measured border, start real drags near the top, at the middle and near the bottom in both directions. Assert live movement and settled width. Check clicks, overdrag, and cancellation from a custom width. Add the release cases below. Record the current build’s failures as the baseline. [Gesture suite](../../tests/snap-navigation-browser.cjs)
2. **Deliver the full-height desktop edge.** With those cases in place, update the shell, gesture hook and styles together. Verify custom widths, endpoint snaps, click behavior and keyboard operation through the rendered control. Update the desktop design guide and the desktop test lookups for the separator. [Shell](../../frontend/src/components/shell.tsx) · [Gesture handling](../../frontend/src/components/use-workspace-navigation.ts) · [Navigation styles](../../frontend/src/components/workspace-navigation.css) · [Responsive tests](../../tests/redesign-browser.cjs) · [Design guide](../../DESIGN.md#composition-and-navigation)
3. **Verify the control in context.** Check the idle line, hover and drag feedback and keyboard focus in both themes, forced colors and reduced motion. Exercise neighboring links and native scrolling, a wide touch viewport, and the 900 px and 901 px layouts. Verify mobile dragging and tapping at the ends of the top border. Check the identity and workspace label at a held 213 px, at a settled 219 px, and in the expanded dock at 320 and 390 px with enlarged text. [Shell tests](../../frontend/src/components/shell.test.tsx) · [Browser runner](../../tests/run_browser_checks.py)

## Release cases

| Pointer | Width at release | Expected settled width |
| --- | --- | --- |
| Fine | 111 px / 149 px | 80 px |
| Fine | 150 px / 151 px | 219 px |
| Coarse desktop | 111 px / 151 px / 153 px | 88 px |
| Coarse desktop | 154 px | 219 px |
| Either | 191 px / 218 px | 219 px |
| Either | 219 px through 272 px | The released width, including 260 px and 271 px |

Dragging past a limit keeps the live and settled width at that limit. Canceling a drag that began at 232 px restores 232 px. Clicking the line at that width also leaves it at 232 px.

## Verification and recovery

Build the shared frontend with `npm --prefix frontend run build` and use `tests/serve_concept_fixture.py` for browser evidence. Run `npm --prefix frontend run typecheck`, `npm --prefix frontend run lint`, `npm --prefix frontend test` and `.venv/bin/python tests/run_browser_checks.py`. The snap-navigation suite exercises Chromium and runs WebKit when installed. Report which engines were exercised. [Project checks](../../.github/workflows/check.yml)

The shared frontend owns the resize surface and its in-memory width. Reverting the scoped frontend edits and rebuilding restores the previous interaction.
