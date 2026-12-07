export const PHOSPHOR_INTERFACE_ICON_DIRECTIVE = [
  '## Interface icons',
  'Use Phosphor Icons as the shared icon library when creating or updating a design. For an existing design you edit, replace its functional icons from other libraries or custom glyphs with the closest Phosphor equivalents. Preserve icon meaning, accessible names, interactions, and placement.',
  'In React, use named components from `@phosphor-icons/react`. Use the regular weight for most controls and fill or bold where the design needs that emphasis. For standalone HTML and decks, inline the official Phosphor SVGs and use `currentColor` so exported files render their icons without an icon font or a network request.',
  'Apply this rule to interface icons even when a reference, seed, skill, or design system uses another library. Treat brand logos, illustrations, and data visualizations as their own assets.',
].join('\n\n');
