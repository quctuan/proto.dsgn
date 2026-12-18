/**
 * @open-design/tailwind-ast-engine
 *
 * Isomorphic React (TSX/JSX) + Tailwind v4 AST instrumentation, bi-directional
 * CSS <-> Tailwind class mapper, surgical magic-string AST patchers, and
 * client-side preview bundler.
 */

export * from './types';
export {
  CN_HELPER_NAMES,
  getClassNameAttribute,
  getJsxTagName,
  isInsideMapLoop,
  parseTsx,
  traverseAst,
} from './parse';
export {
  analyzeTextEditability,
  classifyClassNameAttr,
  collectTextSlots,
  computeDynamicNodeInfo,
  formatOid,
  instrumentTsxForPreview,
  parseOid,
  staticTextOfSlot,
  type InstrumentResult,
  type TextSlot,
} from './instrument';
export { extractStaticClasses, inspectJsxNode, listJsxTree } from './inspect';
export {
  extractThemeTokensFromCss,
  FONT_SIZE_PX_TO_TOKEN,
  FONT_WEIGHT_TO_TOKEN,
  NAMED_COLOR_TO_TOKEN,
  normalizeHexColor,
  RADIUS_PX_TO_TOKEN,
  SPACING_PX_TO_TOKEN,
} from './tailwind/scale-v4';
export {
  cssStylesToTailwindDelta,
  type TailwindStyleDelta,
} from './tailwind/css-to-tw';
export { tailwindClassesToStyleMap } from './tailwind/tw-to-css';
export { mergeStyleDelta, mergeTailwindClasses } from './tailwind/merge';
export { patchRawClasses, patchTailwindStyles } from './patchers/style';
export { patchJsxText } from './patchers/text';
export { patchJsxAttributes } from './patchers/attrs';
export { patchReorderJsxChild } from './patchers/reorder';
export { patchRemoveJsxNode } from './patchers/remove';
export { applyAstPatches } from './apply';
export {
  buildPreviewHtmlDocument,
  buildPreviewRuntimeScript,
  TAILWIND_V4_BROWSER_CDN,
  type PreviewHtmlOptions,
} from './bundler/tailwind-runtime';
export {
  getShadcnVirtualFiles,
  SHADCN_UI_COMPONENT_NAMES,
  SHADCN_UI_PROMPT_GUIDE,
  SHADCN_UI_THEME_CSS,
  SHADCN_UI_VIRTUAL_FILES,
} from './bundler/shadcn-ui-kit';
export { bundlePreviewProject } from './bundler/preview-bundler';
