import MagicString from 'magic-string';
import type { NodePath } from '@babel/traverse';
import type * as t from '@babel/types';
import {
  CN_HELPER_NAMES,
  getClassNameAttribute,
  getJsxTagName,
  isInsideMapLoop,
  parseTsx,
  traverseAst,
} from './parse';
import type { ClassAttrKind, DynamicNodeInfo, ElementOid, ParsedOid } from './types';

export function formatOid(filePath: string, start: number, end: number): ElementOid {
  return `${filePath}:${start}:${end}`;
}

export function parseOid(oid: ElementOid): ParsedOid | null {
  const lastColon = oid.lastIndexOf(':');
  if (lastColon <= 0) return null;
  const secondLastColon = oid.lastIndexOf(':', lastColon - 1);
  if (secondLastColon <= 0) return null;
  const filePath = oid.slice(0, secondLastColon);
  const start = Number(oid.slice(secondLastColon + 1, lastColon));
  const end = Number(oid.slice(lastColon + 1));
  if (!filePath || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start) {
    return null;
  }
  return { filePath, start, end };
}

export function classifyClassNameAttr(attr: t.JSXAttribute | undefined): ClassAttrKind {
  if (!attr || !attr.value) return 'missing';
  if (attr.value.type === 'StringLiteral') return 'string-literal';
  if (attr.value.type === 'JSXExpressionContainer') {
    const expr = attr.value.expression;
    if (expr.type === 'StringLiteral') return 'string-literal';
    if (expr.type === 'TemplateLiteral') return 'template-literal';
    if (
      expr.type === 'CallExpression' &&
      expr.callee.type === 'Identifier' &&
      CN_HELPER_NAMES.has(expr.callee.name)
    ) {
      const firstArg = expr.arguments[0];
      if (!firstArg || firstArg.type === 'StringLiteral') return 'cn-call';
      return 'cn-call';
    }
    return 'dynamic-expr';
  }
  return 'dynamic-expr';
}

export function analyzeTextEditability(jsxEl: t.JSXElement): {
  canDirectEditText: boolean;
  text: string | null;
  textNode: t.JSXText | null;
} {
  const meaningfulChildren = jsxEl.children.filter((child) => {
    if (child.type === 'JSXText') return child.value.trim().length > 0;
    if (child.type === 'JSXExpressionContainer' && child.expression.type === 'JSXEmptyExpression') {
      return false;
    }
    return true;
  });

  if (meaningfulChildren.length === 0) {
    return { canDirectEditText: jsxEl.children.length === 0, text: '', textNode: null };
  }

  if (meaningfulChildren.length === 1 && meaningfulChildren[0]?.type === 'JSXText') {
    const node = meaningfulChildren[0];
    return {
      canDirectEditText: true,
      text: node.value.trim(),
      textNode: node,
    };
  }

  return { canDirectEditText: false, text: null, textNode: null };
}

export function computeDynamicNodeInfo(path: NodePath<t.JSXOpeningElement>): DynamicNodeInfo {
  const opening = path.node;
  const parentEl = path.parentPath.isJSXElement() ? path.parentPath.node : null;
  const inMapLoop = isInsideMapLoop(path);
  const classAttr = getClassNameAttribute(opening);
  const classAttrKind = classifyClassNameAttr(classAttr);
  const canDirectEditStyle =
    classAttrKind === 'missing' ||
    classAttrKind === 'string-literal' ||
    classAttrKind === 'cn-call' ||
    classAttrKind === 'template-literal';
  const textInfo = parentEl
    ? analyzeTextEditability(parentEl)
    : { canDirectEditText: false };

  let reason: string | undefined;
  if (inMapLoop && classAttrKind === 'dynamic-expr') {
    reason = 'Rendered inside .map() with dynamic className expression; use AI Edit or UI Annotation.';
  } else if (inMapLoop) {
    reason = 'Rendered inside .map() loop; visual edits apply to all repeated items.';
  } else if (classAttrKind === 'dynamic-expr') {
    reason = 'Dynamic className expression cannot be safely rewritten directly; use AI Edit.';
  } else if (classAttrKind === 'cn-call' || classAttrKind === 'template-literal') {
    reason = 'Partial dynamic className; visual edits patch the base static class slot.';
  }

  return {
    inMapLoop,
    classAttrKind,
    canDirectEditStyle,
    canDirectEditText: textInfo.canDirectEditText,
    ...(reason ? { reason } : {}),
  };
}

export interface InstrumentResult {
  code: string;
  oids: ElementOid[];
}

/**
 * Injects transient `data-oid` and `data-od-dynamic` attributes into JSX elements
 * for preview rendering ONLY. Never writes back to the original source file on disk.
 */
export function instrumentTsxForPreview(source: string, filePath: string): InstrumentResult {
  const ast = parseTsx(source);
  const ms = new MagicString(source);
  const oids: ElementOid[] = [];

  traverseAst(ast, {
    JSXOpeningElement(path: NodePath<t.JSXOpeningElement>) {
      const node = path.node;
      if (node.start == null || node.end == null || node.name.end == null) return;
      const tagName = getJsxTagName(node.name);
      if (tagName === 'Fragment' || tagName === 'React.Fragment') return;

      const oid = formatOid(filePath, node.start, node.end);
      oids.push(oid);

      const dyn = computeDynamicNodeInfo(path);
      const dynFlags: string[] = [];
      if (dyn.inMapLoop) dynFlags.push('map');
      if (dyn.classAttrKind === 'dynamic-expr') dynFlags.push('expr');
      else if (dyn.classAttrKind === 'cn-call' || dyn.classAttrKind === 'template-literal') {
        dynFlags.push('partial');
      }

      let injection = ` data-oid=${JSON.stringify(oid)}`;
      if (dynFlags.length > 0) {
        injection += ` data-od-dynamic=${JSON.stringify(dynFlags.join(','))}`;
      }

      // Insert right after the JSX tag name (before attributes or closing `>` / `/>`)
      ms.appendLeft(node.name.end, injection);
    },
  });

  return { code: ms.toString(), oids };
}
