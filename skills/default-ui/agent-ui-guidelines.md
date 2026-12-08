# proto.dsgn UI quality preset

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
- Never use small descriptive copy below headings or in screen footers. Omit
  taglines and redundant summaries. Show essential instructions, errors, and
  status feedback in readable text beside the action they support.

## Interface quality check

When building or editing an interface, use the bundled Jakub Krehel
`better-interface` review as a final pass on the affected screen or flow.
Read `better-interface/SKILL.md` under the bundled skills directory
`{{defaultUiSkillsDir}}`, then use its `better-accessibility`, `better-layout`,
`better-writing`, `better-typography`, `better-colors`, `better-ui`, and
`better-motion` guidance for the domains the change affects.

Check reading order and keyboard focus, aligned spacing at narrow and wide sizes,
readable contrast, useful labels and recovery states, and motion that respects
reduced-motion settings. Inspect the rendered result when a preview is available,
fix issues introduced by the change, and report checks you couldn't run.

## Product demos and illustrations

For a mock product screen, static product illustration, or animated walkthrough,
read `stageshow/SKILL.md` from `{{defaultUiSkillsDir}}`. Use the closest example
to plan the focal interaction, the crop and the payoff. Keep the project's visual
identity, check legibility at the intended size, and review the still or loop
before handoff. Keep the existing runtime and file format for interactive
prototypes and edits to real screens.

## Scope boundary

- These UI instructions do not authorize Figma edits, external writes or delegation.
