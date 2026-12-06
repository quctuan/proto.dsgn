import type { NodePath } from '@babel/traverse';
import type * as t from '@babel/types';
import {
  analyzeTextEditability,
  computeDynamicNodeInfo,
  formatOid,
  parseOid,
} from './instrument';
import {
  CN_HELPER_NAMES,
  getClassNameAttribute,
  getJsxTagName,
  parseTsx,
  traverseAst,
} from './parse';
import type { ElementOid, InspectedJsxNode, JsxTreeNode } from './types';

export function extractStaticClasses(attr: t.JSXAttribute | undefined): string[] {
  if (!attr || !attr.value) return [];
  if (attr.value.type === 'StringLiteral') {
    return attr.value.value.trim().split(/\s+/).filter(Boolean);
  }
  if (attr.value.type === 'JSXExpressionContainer') {
    const expr = attr.value.expression;
    if (expr.type === 'StringLiteral') {
      return expr.value.trim().split(/\s+/).filter(Boolean);
    }
    if (expr.type === 'TemplateLiteral' && expr.quasis[0]) {
      return expr.quasis[0].value.raw.trim().split(/\s+/).filter(Boolean);
    }
    if (
      expr.type === 'CallExpression' &&
      expr.callee.type === 'Identifier' &&
      CN_HELPER_NAMES.has(expr.callee.name)
    ) {
      const first = expr.arguments[0];
      if (first && first.type === 'StringLiteral') {
        return first.value.trim().split(/\s+/).filter(Boolean);
      }
    }
  }
  return [];
}

function extractStaticAttributes(opening: t.JSXOpeningElement): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const attr of opening.attributes) {
    if (attr.type !== 'JSXAttribute' || attr.name.type !== 'JSXIdentifier') continue;
    const key = attr.name.name;
    if (key === 'className') continue;
    if (attr.value?.type === 'StringLiteral') {
      attrs[key] = attr.value.value;
    } else if (
      attr.value?.type === 'JSXExpressionContainer' &&
      attr.value.expression.type === 'StringLiteral'
    ) {
      attrs[key] = attr.value.expression.value;
    }
  }
  return attrs;
}

function computeStructuralPath(path: NodePath<t.JSXOpeningElement>): string {
  const parts: string[] = [];
  let curr: NodePath | null = path.parentPath;
  while (curr) {
    if (curr.isJSXElement()) {
      const tag = getJsxTagName(curr.node.openingElement.name);
      const parent = curr.parentPath;
      let idx = 0;
      if (parent && (parent.isJSXElement() || parent.isJSXFragment())) {
        const siblings = parent.node.children.filter((c) => c.type === 'JSXElement');
        idx = Math.max(0, siblings.indexOf(curr.node));
      }
      parts.unshift(`${tag}[${idx}]`);
    }
    curr = curr.parentPath;
  }
  return parts.join('/');
}

/**
 * Inspects a single JSX element by ElementOid in the given source file.
 */
export function inspectJsxNode(source: string, oid: ElementOid): InspectedJsxNode | null {
  const parsed = parseOid(oid);
  if (!parsed) return null;

  let ast: t.File;
  try {
    ast = parseTsx(source);
  } catch {
    return null;
  }

  let found: InspectedJsxNode | null = null;
  traverseAst(ast, {
    JSXOpeningElement(path: NodePath<t.JSXOpeningElement>) {
      if (found) return;
      const node = path.node;
      if (node.start !== parsed.start || node.end !== parsed.end) return;

      const parentEl = path.parentPath.isJSXElement() ? path.parentPath.node : null;
      const tagName = getJsxTagName(node.name);
      const classAttr = getClassNameAttribute(node);
      const dynamicInfo = computeDynamicNodeInfo(path);
      const textInfo = parentEl ? analyzeTextEditability(parentEl) : { text: null };
      const startLine = parentEl?.loc?.start.line ?? node.loc?.start.line ?? 1;
      const endLine = parentEl?.loc?.end.line ?? node.loc?.end.line ?? startLine;

      found = {
        oid,
        filePath: parsed.filePath,
        tagName,
        structuralPath: computeStructuralPath(path),
        lineRange: [startLine, endLine],
        classes: extractStaticClasses(classAttr),
        text: textInfo.text,
        attributes: extractStaticAttributes(node),
        dynamicInfo,
      };
      path.stop();
    },
  });

  return found;
}

/**
 * Extracts a lightweight hierarchical Layer Tree for all JSX elements in a source file.
 */
export function listJsxTree(source: string, filePath: string): JsxTreeNode[] {
  const ast = parseTsx(source);
  const roots: JsxTreeNode[] = [];
  const stack: JsxTreeNode[] = [];

  traverseAst(ast, {
    JSXElement: {
      enter(path: NodePath<t.JSXElement>) {
        const opening = path.node.openingElement;
        if (opening.start == null || opening.end == null) return;
        const tagName = getJsxTagName(opening.name);
        if (tagName === 'Fragment' || tagName === 'React.Fragment') return;

        const openingPath = path.get('openingElement') as NodePath<t.JSXOpeningElement>;
        const oid = formatOid(filePath, opening.start, opening.end);
        const textInfo = analyzeTextEditability(path.node);
        const shortText = textInfo.text ? textInfo.text.slice(0, 28) : '';
        const label = shortText ? `${tagName} "${shortText}"` : tagName;

        const treeNode: JsxTreeNode = {
          oid,
          tagName,
          label,
          structuralPath: computeStructuralPath(openingPath),
          dynamicInfo: computeDynamicNodeInfo(openingPath),
          children: [],
        };

        const parent = stack[stack.length - 1];
        if (parent) parent.children.push(treeNode);
        else roots.push(treeNode);
        stack.push(treeNode);
      },
      exit(path: NodePath<t.JSXElement>) {
        const opening = path.node.openingElement;
        if (opening.start == null || opening.end == null) return;
        const tagName = getJsxTagName(opening.name);
        if (tagName === 'Fragment' || tagName === 'React.Fragment') return;
        stack.pop();
      },
    },
  });

  return roots;
}
