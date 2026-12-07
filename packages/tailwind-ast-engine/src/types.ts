/**
 * Core contracts for @open-design/tailwind-ast-engine.
 * Adapted in part from Onlook (Apache-2.0) AST code-edit patterns.
 */

/** Format: "<relativePath>:<jsxOpenStart>:<jsxOpenEnd>" */
export type ElementOid = string;

export type ClassAttrKind =
  | 'missing'
  | 'string-literal'
  | 'cn-call'
  | 'template-literal'
  | 'dynamic-expr';

export interface DynamicNodeInfo {
  inMapLoop: boolean;
  classAttrKind: ClassAttrKind;
  canDirectEditStyle: boolean;
  canDirectEditText: boolean;
  reason?: string;
}

export interface ParsedOid {
  filePath: string;
  start: number;
  end: number;
}

export interface CustomThemeTokens {
  /** Map normalized hex/color (lowercase) -> token name, e.g. "#2563eb" -> "brand" */
  colors?: Record<string, string>;
  /** Map px value -> spacing token name */
  spacing?: Record<string, string>;
  /** Map px value -> radius token name */
  radius?: Record<string, string>;
}

export interface InspectedJsxNode {
  oid: ElementOid;
  filePath: string;
  tagName: string;
  /** Structural path from root JSX element (fallback for post-AI-edit re-matching) */
  structuralPath: string;
  lineRange: [number, number];
  classes: string[];
  text: string | null;
  attributes: Record<string, string>;
  dynamicInfo: DynamicNodeInfo;
}

export interface JsxTreeNode {
  oid: ElementOid;
  tagName: string;
  label: string;
  structuralPath: string;
  dynamicInfo: DynamicNodeInfo;
  children: JsxTreeNode[];
}

export type AstPatchCommand =
  | {
      kind: 'set-tailwind-styles';
      oid: ElementOid;
      styles: Record<string, string | null>;
      theme?: CustomThemeTokens;
    }
  | {
      kind: 'set-raw-classes';
      oid: ElementOid;
      add?: string[];
      remove?: string[];
    }
  | {
      kind: 'set-jsx-text';
      oid: ElementOid;
      value: string;
    }
  | {
      kind: 'set-jsx-attrs';
      oid: ElementOid;
      attrs: Record<string, string | null>;
    }
  | {
      kind: 'reorder-jsx-child';
      parentOid: ElementOid;
      childOid: ElementOid;
      toIndex: number;
    }
  | {
      kind: 'remove-jsx-node';
      oid: ElementOid;
    };

export interface AstPatchResult {
  ok: boolean;
  source: string;
  /** Maps previous ElementOid -> updated ElementOid after byte offsets shift */
  oidRemap: Record<ElementOid, ElementOid>;
  appliedClasses?: string[];
  error?: string;
  errorCode?:
    | 'PARSE_ERROR'
    | 'TARGET_NOT_FOUND'
    | 'DYNAMIC_CLASS_USE_AI'
    | 'DYNAMIC_TEXT_USE_AI'
    | 'INVALID_REORDER';
}

export interface VirtualFileMap {
  [filePath: string]: string;
}

export interface PreviewBundleOptions {
  entryFile: string;
  files: VirtualFileMap;
  /** Optional custom CDN base for bare ESM imports (default: https://esm.sh) */
  cdnBase?: string;
  /** Optional Tailwind CSS content (e.g. globals.css with @theme) */
  globalCss?: string;
  /**
   * Automatically provide pre-installed shadcn/ui components (`@/components/ui/*`),
   * `@/lib/utils` (`cn`), and shadcn/ui Tailwind v4 theme tokens as virtual fallbacks
   * (user files with the same path always override). Default: `true`.
   */
  includeShadcnUi?: boolean;
  /** Add element identifiers for editing. Disable for a published preview. */
  instrument?: boolean;
  /** Provide a custom esbuild instance (e.g. esbuild-wasm in browser or native esbuild in Node/tests) */
  esbuild?: {
    build: (options: Record<string, unknown>) => Promise<{
      outputFiles?: Array<{ text: string; path: string }>;
      errors?: Array<{ text: string }>;
    }>;
  };
}

export interface PreviewBundleResult {
  ok: boolean;
  jsCode?: string;
  html?: string;
  instrumentedFiles?: VirtualFileMap;
  error?: string;
}
