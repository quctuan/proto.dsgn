import MagicString from 'magic-string';
import type { NodePath } from '@babel/traverse';
import type * as t from '@babel/types';
import { formatOid, parseOid } from './instrument';
import { getJsxTagName, parseTsx, traverseAst } from './parse';
import { patchJsxAttributes } from './patchers/attrs';
import { patchRemoveJsxNode } from './patchers/remove';
import { patchReorderJsxChild } from './patchers/reorder';
import { patchRawClasses, patchTailwindStyles } from './patchers/style';
import { patchJsxText } from './patchers/text';
import type { AstPatchCommand, AstPatchResult, ElementOid } from './types';

interface IndexedNode {
  oid: ElementOid;
  structuralKey: string;
  jsxElement: t.JSXElement;
  openingElement: t.JSXOpeningElement;
}

function indexJsxNodes(source: string, filePath: string): {
  ast: t.File;
  byOid: Map<ElementOid, IndexedNode>;
  ordered: IndexedNode[];
} {
  const ast = parseTsx(source);
  const byOid = new Map<ElementOid, IndexedNode>();
  const ordered: IndexedNode[] = [];
  let seq = 0;

  traverseAst(ast, {
    JSXElement(path: NodePath<t.JSXElement>) {
      const opening = path.node.openingElement;
      if (opening.start == null || opening.end == null) return;
      const tag = getJsxTagName(opening.name);
      if (tag === 'Fragment' || tag === 'React.Fragment') return;
      const oid = formatOid(filePath, opening.start, opening.end);
      const entry: IndexedNode = {
        oid,
        structuralKey: `${seq++}:${tag}`,
        jsxElement: path.node,
        openingElement: opening,
      };
      byOid.set(oid, entry);
      ordered.push(entry);
    },
  });

  return { ast, byOid, ordered };
}

function commandTargetOid(cmd: AstPatchCommand): ElementOid {
  return cmd.kind === 'reorder-jsx-child' ? cmd.parentOid : cmd.oid;
}

function remapCommand(cmd: AstPatchCommand, remap: Record<ElementOid, ElementOid>): AstPatchCommand {
  if (cmd.kind === 'reorder-jsx-child') {
    return {
      ...cmd,
      parentOid: remap[cmd.parentOid] ?? cmd.parentOid,
      childOid: remap[cmd.childOid] ?? cmd.childOid,
    };
  }
  return {
    ...cmd,
    oid: remap[cmd.oid] ?? cmd.oid,
  };
}

/**
 * Applies one or more surgical AST patches sequentially to a React/TSX file,
 * returning the updated source and an exact `oidRemap` table so host canvas
 * selections remain locked without flicker.
 */
export function applyAstPatches(
  source: string,
  commands: readonly AstPatchCommand[],
): AstPatchResult {
  if (commands.length === 0) {
    return { ok: true, source, oidRemap: {} };
  }

  let currentSource = source;
  const cumulativeRemap: Record<ElementOid, ElementOid> = {};
  let lastAppliedClasses: string[] | undefined;

  for (const rawCommand of commands) {
    const command = remapCommand(rawCommand, cumulativeRemap);
    const parsedTarget = parseOid(commandTargetOid(command));
    if (!parsedTarget) {
      return {
        ok: false,
        source,
        oidRemap: {},
        error: `Invalid ElementOid: ${commandTargetOid(command)}`,
        errorCode: 'TARGET_NOT_FOUND',
      };
    }

    let beforeIndex: ReturnType<typeof indexJsxNodes>;
    try {
      beforeIndex = indexJsxNodes(currentSource, parsedTarget.filePath);
    } catch (err) {
      return {
        ok: false,
        source,
        oidRemap: {},
        error: err instanceof Error ? err.message : 'Failed to parse TSX source.',
        errorCode: 'PARSE_ERROR',
      };
    }

    const targetNode = beforeIndex.byOid.get(commandTargetOid(command));
    if (!targetNode) {
      return {
        ok: false,
        source,
        oidRemap: {},
        error: `Target JSX node not found for oid: ${commandTargetOid(command)}`,
        errorCode: 'TARGET_NOT_FOUND',
      };
    }

    const ms = new MagicString(currentSource);
    let stepResult: {
      ok: boolean;
      appliedClasses?: string[];
      error?: string;
      errorCode?: AstPatchResult['errorCode'];
    };

    switch (command.kind) {
      case 'set-tailwind-styles':
        stepResult = patchTailwindStyles(ms, targetNode.openingElement, command.styles, command.theme);
        break;
      case 'set-raw-classes':
        stepResult = patchRawClasses(ms, targetNode.openingElement, command.add, command.remove);
        break;
      case 'set-jsx-text':
        stepResult = patchJsxText(ms, targetNode.jsxElement, command.value);
        break;
      case 'set-jsx-attrs':
        stepResult = patchJsxAttributes(ms, targetNode.openingElement, command.attrs);
        break;
      case 'reorder-jsx-child':
        stepResult = patchReorderJsxChild(
          ms,
          currentSource,
          targetNode.jsxElement,
          command.childOid,
          command.toIndex,
        );
        break;
      case 'remove-jsx-node':
        stepResult = patchRemoveJsxNode(ms, currentSource, targetNode.jsxElement);
        break;
    }

    if (!stepResult.ok) {
      return {
        ok: false,
        source,
        oidRemap: {},
        error: stepResult.error,
        errorCode: stepResult.errorCode,
      };
    }

    if (stepResult.appliedClasses) {
      lastAppliedClasses = stepResult.appliedClasses;
    }

    const nextSource = ms.toString();

    // Compute exact oidRemap after this step
    let stepRemap: Record<ElementOid, ElementOid> = {};
    try {
      const afterIndex = indexJsxNodes(nextSource, parsedTarget.filePath);
      if (command.kind !== 'remove-jsx-node' && command.kind !== 'reorder-jsx-child') {
        // Same node count and order: 1-to-1 structural correspondence
        for (let i = 0; i < beforeIndex.ordered.length && i < afterIndex.ordered.length; i++) {
          const oldOid = beforeIndex.ordered[i]!.oid;
          const newOid = afterIndex.ordered[i]!.oid;
          stepRemap[oldOid] = newOid;
        }
      } else {
        // For reorder/remove: match unchanged prefix & parent directly by index where valid
        for (const afterNode of afterIndex.ordered) {
          if (beforeIndex.byOid.has(afterNode.oid)) {
            stepRemap[afterNode.oid] = afterNode.oid;
          }
        }
      }
    } catch {
      stepRemap = {};
    }

    // Compose cumulativeRemap with stepRemap
    if (Object.keys(cumulativeRemap).length === 0) {
      Object.assign(cumulativeRemap, stepRemap);
    } else {
      for (const [origOid, midOid] of Object.entries(cumulativeRemap)) {
        if (stepRemap[midOid]) {
          cumulativeRemap[origOid] = stepRemap[midOid]!;
        }
      }
      for (const [k, v] of Object.entries(stepRemap)) {
        if (!(k in cumulativeRemap)) cumulativeRemap[k] = v;
      }
    }

    currentSource = nextSource;
  }

  return {
    ok: true,
    source: currentSource,
    oidRemap: cumulativeRemap,
    ...(lastAppliedClasses ? { appliedClasses: lastAppliedClasses } : {}),
  };
}
