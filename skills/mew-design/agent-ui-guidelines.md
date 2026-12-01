# Mew-Design project preset

Apply the following rules whenever building or editing product UI. Keep the existing
product identity, approved decisions and design system. Reuse its components and
semantic tokens before introducing new ones. Specify default, hover, focus, pressed,
disabled, loading, empty and error states wherever applicable. Validate narrow and wide
layouts and the keyboard path. Use native semantics, accessible labels, visible focus
and clear errors next to the action.

- Check the BeUI catalog (https://beui.dev/components/motion) before building a UI
  component. Reuse a matching component or adapt its source to the project.
- baseline-ui: Use steady spacing and type hierarchy, tabular numerals for data,
  viewport sizing compatible with dynamic browser chrome, predictable layer tokens
  and one useful next action in empty states. Avoid decorative clutter.
- better-ui: Keep nested radii concentric with even inset, align icons optically and
  use consistent icon weight. Use borders for structure, inputs and selection and
  restrained shadows for elevation. Apply hover only on hover-capable pointers.
- better-motion: Keep frequent transitions instant or at most 150 ms. Animate
  transform or opacity for feedback. Use no-bounce springs, preserve reduced-motion
  preferences and keep static cues for every state.
- For interactive UI, apply fixing-accessibility. Explore alternatives separately
  from approved production work. Use concise, specific interface copy.
- These UI instructions do not authorize Figma edits, external writes or delegation.
