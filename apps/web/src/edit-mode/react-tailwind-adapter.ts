import {
  applyAstPatches,
  bundlePreviewProject,
  extractThemeTokensFromCss,
  inspectJsxNode,
  instrumentTsxForPreview,
  listJsxTree,
  parseOid,
  tailwindClassesToStyleMap,
  type AstPatchCommand,
  type AstPatchResult,
  type CustomThemeTokens,
  type DynamicNodeInfo,
  type ElementOid,
} from '@open-design/tailwind-ast-engine';
import type { VisualEditChange } from './visual-edit';

export type ProjectSourceKind = 'react-tailwind' | 'legacy-html';

const REACT_FILE_EXT_RE = /\.(tsx|jsx)$/i;
const ATTRIBUTE_KEYS = new Set(['href', 'src', 'alt', 'placeholder']);

function camelToKebab(value: string): string {
  return value.replace(/[A-Z]/g, (match) => `-${match.toLowerCase()}`);
}

/**
 * Determines whether a project file should be routed through the React+Tailwind AST engine
 * or the legacy HTML source patcher.
 */
export function detectProjectSourceKind(fileName?: string, source?: string): ProjectSourceKind {
  if (fileName && REACT_FILE_EXT_RE.test(fileName.trim())) {
    return 'react-tailwind';
  }
  if (!fileName && source) {
    const trimmed = source.trimStart().slice(0, 64).toLowerCase();
    if (!trimmed.startsWith('<!doctype') && !trimmed.startsWith('<html')) {
      if (/\bclassName\s*=/.test(source) || /\bexport\s+(default\s+)?function\b/.test(source)) {
        return 'react-tailwind';
      }
    }
  }
  return 'legacy-html';
}

export interface ReactTailwindInspectedTarget {
  text: string | null;
  /** True when the element's text can be rewritten in source (see the AST engine). */
  canEditText: boolean;
  textPath: undefined;
  attributes: Record<string, string>;
  styles: Record<string, string>;
  classes: string[];
  dynamicInfo: DynamicNodeInfo;
  tagName: string;
  filePath: string;
  structuralPath: string;
  lineRange: [number, number];
}

/**
 * Inspects a JSX node by ElementOid and adapts its authored Tailwind classes, text,
 * and attributes into the exact shape consumed by VisualEditPanel.
 */
export function inspectReactTailwindTarget(
  source: string,
  oid: ElementOid,
): ReactTailwindInspectedTarget | null {
  if (!parseOid(oid)) return null;
  const inspected = inspectJsxNode(source, oid);
  if (!inspected) return null;

  const camelStyleMap = tailwindClassesToStyleMap(inspected.classes);
  const kebabStyles: Record<string, string> = {};
  for (const [k, v] of Object.entries(camelStyleMap)) {
    kebabStyles[camelToKebab(k)] = v;
  }

  return {
    text: inspected.text,
    canEditText: inspected.dynamicInfo.canDirectEditText,
    textPath: undefined,
    attributes: {
      href: inspected.attributes.href ?? '',
      src: inspected.attributes.src ?? '',
      alt: inspected.attributes.alt ?? '',
      placeholder: inspected.attributes.placeholder ?? '',
      ...inspected.attributes,
    },
    styles: kebabStyles,
    classes: inspected.classes,
    dynamicInfo: inspected.dynamicInfo,
    tagName: inspected.tagName,
    filePath: inspected.filePath,
    structuralPath: inspected.structuralPath,
    lineRange: inspected.lineRange,
  };
}

/**
 * Converts VisualEditPanel changes into surgical React+Tailwind AST patch commands
 * and applies them via `@open-design/tailwind-ast-engine`, returning the updated source
 * plus `oidRemap` so canvas selection never flickers or loses track of the target node.
 */
export function buildReactTailwindEditSource(
  source: string,
  changes: readonly VisualEditChange[],
  theme?: CustomThemeTokens,
): AstPatchResult {
  if (changes.length === 0) {
    return { ok: true, source, oidRemap: {} };
  }

  const commands: AstPatchCommand[] = [];

  for (const change of changes) {
    const oid = change.target.id;
    const { key, value } = change;

    if (key === 'text') {
      commands.push({
        kind: 'set-jsx-text',
        oid,
        value,
      });
    } else if (ATTRIBUTE_KEYS.has(key)) {
      commands.push({
        kind: 'set-jsx-attrs',
        oid,
        attrs: { [key]: value.trim() === '' ? null : value },
      });
    } else {
      commands.push({
        kind: 'set-tailwind-styles',
        oid,
        styles: { [key]: value.trim() === '' ? null : value },
        ...(theme ? { theme } : {}),
      });
    }
  }

  return applyAstPatches(source, commands);
}

export {
  bundlePreviewProject as bundleReactTailwindPreview,
  extractThemeTokensFromCss as extractTailwindThemeTokens,
  instrumentTsxForPreview as instrumentReactTailwindPreview,
  listJsxTree as listReactTailwindTree,
  parseOid,
};
