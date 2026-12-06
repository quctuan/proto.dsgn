import { parse, type ParseResult } from '@babel/parser';
import traverseModule, { type NodePath, type TraverseOptions } from '@babel/traverse';
import type * as t from '@babel/types';

// Handle CJS/ESM interop for @babel/traverse across Node & bundlers
const traverseFn: typeof traverseModule =
  typeof traverseModule === 'function'
    ? traverseModule
    : (traverseModule as unknown as { default: typeof traverseModule }).default;

export function parseTsx(source: string): ParseResult<t.File> {
  return parse(source, {
    sourceType: 'module',
    plugins: [
      'jsx',
      'typescript',
      'decorators-legacy',
      'classProperties',
      'objectRestSpread',
      'optionalChaining',
      'nullishCoalescingOperator',
    ],
    errorRecovery: false,
  });
}

export function traverseAst(ast: t.Node, opts: TraverseOptions): void {
  traverseFn(ast, opts);
}

export function getJsxTagName(name: t.JSXOpeningElement['name']): string {
  if (name.type === 'JSXIdentifier') return name.name;
  if (name.type === 'JSXMemberExpression') {
    return `${getJsxTagName(name.object as unknown as t.JSXOpeningElement['name'])}.${name.property.name}`;
  }
  if (name.type === 'JSXNamespacedName') {
    return `${name.namespace.name}:${name.name.name}`;
  }
  return 'unknown';
}

export function isInsideMapLoop(path: NodePath<t.JSXOpeningElement>): boolean {
  let curr: NodePath | null = path.parentPath;
  while (curr) {
    if (curr.isCallExpression()) {
      const callee = curr.node.callee;
      if (
        callee.type === 'MemberExpression' &&
        callee.property.type === 'Identifier' &&
        (callee.property.name === 'map' || callee.property.name === 'flatMap')
      ) {
        return true;
      }
    }
    curr = curr.parentPath;
  }
  return false;
}

export const CN_HELPER_NAMES = new Set(['cn', 'clsx', 'classNames', 'cx', 'twMerge']);

export function getClassNameAttribute(
  opening: t.JSXOpeningElement,
): t.JSXAttribute | undefined {
  for (const attr of opening.attributes) {
    if (
      attr.type === 'JSXAttribute' &&
      attr.name.type === 'JSXIdentifier' &&
      attr.name.name === 'className'
    ) {
      return attr;
    }
  }
  return undefined;
}
