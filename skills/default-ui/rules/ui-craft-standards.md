# Mandatory UI Craft Standards (Always-On Default)

> Applies automatically to **every** web/React/CSS/HTML UI task from the first line of code. Do not wait for the user to ask for `baseline-ui`, `better-ui`, or `better-motion`. For deep recipes (shadow layers, icon grids, shared `layoutId`, drag, height animation, performance audit), load the full sub-docs inside `.agents/skills/better-ui/` and `.agents/skills/better-motion/`.

---

## 1. Baseline Anti-Slop (`baseline-ui`)
- **Stack & Primitives:** Reuse the project's existing tokens and accessible primitives (`Base UI`, `Radix`, `React Aria`) first. Never rebuild keyboard/focus behavior by hand; never mix primitive libraries in the same interaction surface.
- **Layout & Viewport:** Never use `h-screen` — always use `h-dvh`. Respect `safe-area-inset` for fixed elements. Use a fixed `z-index` scale (no arbitrary `z-[999]`). Use `size-*` for square elements.
- **Typography & Data:** `text-balance` on headings, `text-pretty` on body copy, `tabular-nums` on all numbers/metrics/tables, `truncate` or `line-clamp` for dense UI.
- **Interaction & Copy:** Use `AlertDialog` for destructive actions; structural skeletons for loading; show errors right next to the action; never block paste in `input`/`textarea`; every empty state must have one clear next action.
- **Visual Restraint:** Never use purple/multicolor gradients, neon glows as primary affordances, or generic AI copy. Limit accent color to one job per view.

## 2. Visual Surface & Icon Craft (`better-ui`)
- **Concentric Border Radius:** For nested surfaces with even padding `<= 24px`, `outer radius = inner radius + padding (+ border width)`.
- **Optical Alignment:** Nudge optically where geometric centering looks off (e.g., `2px` less padding on a button's icon side, shift play triangles toward their point).
- **Elevation vs Structure:** Use layered transparent `box-shadow` for elevation; keep borders for dividers, table cells, selected states, and form inputs (3:1 non-text contrast). Always pair a `box-shadow: 0 0 0 1px` ring with `border: 1px solid transparent` for forced-colors mode.
- **Image Outlines:** Give content images a `1px` inset outline using pure neutral `oklch(0 0 0 / 0.1)` (light) and `oklch(1 0 0 / 0.1)` (dark) — never tinted neutrals or accent colors. Skip transparent logos/illustrations.
- **Touch & Scroll Hygiene:** Wrap hover-only styles in `@media (hover: hover)` (prevents sticky hover on touch). Set `overscroll-behavior: contain` on all scrollable dialogs, drawers, menus, and side panels.
- **Icons:** Match icon stroke to adjacent text weight (`1.5px` at 400 → `2.5px` at 700). One icon library per surface. Use `currentColor` for all icon SVGs (recolor via CSS per state; outline default, filled active).

## 3. Motion Physics & Performance (`better-motion`)
- **Frequency Decides Motion:** High-frequency actions (typing, row hover, tab content, frequent context/command menus) run instant or `<= 150ms` opacity/color only. Reserve expressive motion for infrequent moments (first load, success, empty state). Never use motion as the sole feedback channel.
- **Mechanism & Performance:** Animate **compositor props only** (`transform`, `opacity`). Never animate layout properties (`width`, `height`, `top`, `left`, `margin`, `padding`) or large `blur()`/`backdrop-filter` surfaces (`blur <= 8px` short one-shots only). Use CSS transitions or springs for interactive states (retargetable), never keyframes. Respect `prefers-reduced-motion`.
- **Exact Values:**
  - **Button press:** `scale(0.96)` over `150ms ease-out` (never on disabled buttons).
  - **Duration by size:** Tooltips `150ms`, dropdowns/menus `250ms`, modals/drawers `350ms–450ms`. Exits are shorter and smaller than enters (e.g., `150ms`, `-12px translateY`).
  - **Easing & Springs:** `ease-out` for enters/exits/states (`cubic-bezier(0.2, 0, 0, 1)` in pure CSS); `linear` for continuous loops. Springs always use `{ type: "spring", duration: 0.3 | 0.4 | 0.45, bounce: 0 }`.
  - **Scale & Origin:** Tooltips/dropdowns enter from `0.96–0.97`, modals/panels from `0.98–0.99`. Always set `transform-origin` toward the trigger element.
  - **First Render:** Set `initial={false}` on `AnimatePresence` wrapping state swaps so default state does not animate on mount.
