import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { text as readStreamText } from 'node:stream/consumers';
import { parseArgs } from 'node:util';
import {
  WORKBENCH_PAGE_REQUEST_BYTES,
  WorkbenchPageError,
  isWorkbenchPageDocument,
  isWorkbenchPageId,
  isWorkbenchPageRevisionId,
  parseWorkbenchPageCommand,
  type WorkbenchPageCommand,
  type WorkbenchPageCommandResponse,
  type WorkbenchPageContentResponse,
  type WorkbenchPageIndexResponse,
} from '@open-design/contracts';
import { resolveDaemonUrl } from '../daemon-url.js';

const usage = `Usage:
  od page list <projectId>
  od page migrate <projectId>
  od page create <projectId> --name <name>
  od page rename <projectId> <pageId> --name <name>
  od page reorder <projectId> <pageId> [<pageId> ...]
  od page archive <projectId> <pageId>
  od page restore <projectId> <pageId> [--name <name>]
  od page build <projectId> <pageId> (--prompt <text> | --prompt-file <path|->)
      [--agent <codex|claude|antigravity>] [--model <id>] [--reasoning <level>]
      [--service-tier <tier>]
  od page share <projectId> [status|pause|resume|revoke] [--page <pageId>]

  --json                  Write JSON results and structured errors.
  --daemon-url <url>       Override the discovered daemon URL.
  --workspace <id> --workspace-member <id>
                          Scope requests to a workspace member.

Reorder takes every active Page ID in the desired order.
Use migrate to initialize Pages for an existing project.
Build uses Codex by default. Use --prompt-file - to read stdin.
`;

class PageCliError extends Error {
  constructor(readonly code: string, message: string, readonly status?: number) {
    super(message);
  }
}

type PageRequest = (path: string, body?: object, signal?: AbortSignal) => Promise<Response>;

async function daemonError(response: Response) {
  const body: unknown = await response.json().catch(() => null);
  if (isWorkbenchPageDocument(body)) {
    const error = body.error;
    if (isWorkbenchPageDocument(error) && typeof error.code === 'string' && typeof error.message === 'string') {
      return new PageCliError(error.code, error.message, response.status);
    }
    if (typeof error === 'string') {
      if (typeof body.code === 'string') return new PageCliError(body.code, error, response.status);
      if (typeof body.message === 'string') return new PageCliError(error, body.message, response.status);
      return new PageCliError('PAGE_HTTP_ERROR', error, response.status);
    }
  }
  return new PageCliError('PAGE_HTTP_ERROR', `Workbench daemon returned HTTP ${response.status}.`, response.status);
}

async function sendCommand(request: PageRequest, path: string, input: unknown, signal?: AbortSignal) {
  const command = parseWorkbenchPageCommand(input);
  if (Buffer.byteLength(JSON.stringify(command)) > WORKBENCH_PAGE_REQUEST_BYTES) {
    throw new WorkbenchPageError('PWB09');
  }
  const response = await request(path, command, signal);
  return await response.json() as WorkbenchPageCommandResponse;
}

async function loadIndex(request: PageRequest, path: string, signal?: AbortSignal) {
  const result = await (await request(path, undefined, signal)).json() as WorkbenchPageIndexResponse;
  if (result?.pageIndex === null) return null;
  if (!isWorkbenchPageId(result?.pageIndex?.version) || !Array.isArray(result.pageIndex.pages)) {
    throw new PageCliError('INVALID_PAGE_RESPONSE', 'The daemon returned an invalid Page index.');
  }
  return result.pageIndex;
}

// The runner returns a candidate. The shared command parser validates the
// snapshot before it can be sent to the Pages endpoint.
interface PageRunTarget {
  projectId: string;
  pageId: string;
  baseRevisionId: WorkbenchPageContentResponse['headRevisionId'];
  turnId: string;
}

function matchesTarget(value: unknown, target: PageRunTarget) {
  return isWorkbenchPageDocument(value) && value.projectId === target.projectId
    && value.pageId === target.pageId && value.baseRevisionId === target.baseRevisionId
    && value.turnId === target.turnId;
}

async function readRunResult(response: Response) {
  const invalid = () => new PageCliError('INVALID_PAGE_RUN_RESPONSE', 'The daemon returned an invalid Page Build stream.');
  if (!response.body) throw invalid();
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pending = '';
  let terminal: ReturnType<typeof parseLine> | undefined;
  function parseLine(line: string) {
    const event: unknown = JSON.parse(line);
    if (isWorkbenchPageDocument(event) && (event.type === 'delta' || event.type === 'done')) return event;
    throw invalid();
  }
  function consume(line: string) {
    if (!line.trim()) return;
    if (terminal) throw invalid();
    const event = parseLine(line);
    if (event.type === 'done') terminal = event;
  }
  try {
    while (true) {
      const chunk = await reader.read();
      pending += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
      const lines = pending.split('\n');
      pending = lines.pop()!;
      for (const line of lines) consume(line);
      if (chunk.done) break;
    }
    consume(pending);
  } catch (error) {
    if (error instanceof SyntaxError || (error instanceof TypeError && 'code' in error
      && error.code === 'ERR_ENCODING_INVALID_ENCODED_DATA')) {
      throw invalid();
    }
    throw error;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (!terminal) throw invalid();
  return terminal;
}

interface PageBuildOptions {
  agentId: string;
  prompt: string;
  model: string | undefined;
  reasoning: string | undefined;
  serviceTier: string | undefined;
}

async function buildPage(request: PageRequest, path: string, projectId: string, pageId: string, options: PageBuildOptions) {
  const controller = new AbortController();
  const cancel = () => controller.abort(new PageCliError('PAGE_RUN_CANCELED', 'Page Build canceled.'));
  process.once('SIGINT', cancel);
  process.once('SIGTERM', cancel);
  const { signal } = controller;
  try {
    const index = await loadIndex(request, path, signal);
    if (!index) throw new WorkbenchPageError('PWB02');
    const page = index.pages.find(item => item.pageId === pageId);
    if (!page) throw new WorkbenchPageError('PWB01');
    if (page.archivedAt !== null) throw new WorkbenchPageError('PWB04');
    const response = await request(`${path}&page=${encodeURIComponent(pageId)}`, undefined, signal);
    const content = await response.json() as WorkbenchPageContentResponse;
    if (content?.pageId !== pageId || !isWorkbenchPageId(content.version)
      || (content.headRevisionId !== null && !isWorkbenchPageRevisionId(content.headRevisionId))) {
      throw new PageCliError('INVALID_PAGE_RESPONSE', 'The daemon returned an invalid Page version.');
    }
    const target: PageRunTarget = { projectId, pageId, baseRevisionId: content.headRevisionId, turnId: randomUUID() };
    const result = await readRunResult(await request('/api/workbench/page-run', { target, mode: 'Build', ...options }, signal));
    signal.throwIfAborted();
    if (result.ok === false || result.status === 'canceled' || result.status === 'failed') {
      const canceled = result.status === 'canceled';
      const message = canceled ? 'Page Build canceled.' : 'Page Build failed.';
      throw new PageCliError(canceled ? 'PAGE_RUN_CANCELED' : 'PAGE_RUN_FAILED',
        typeof result.error === 'string' ? result.error : message);
    }
    if (result.ok !== true || result.status !== 'succeeded' || !matchesTarget(result.target, target)) {
      throw new PageCliError('INVALID_PAGE_RUN_RESPONSE', 'The Build result does not match the requested Run Target.');
    }
    const { pageResult } = result;
    if (pageResult === undefined && result.snapshot === undefined && target.baseRevisionId !== null) {
      return { status: 'succeeded', target, revision: null };
    }
    if (!isWorkbenchPageDocument(pageResult) || !matchesTarget(pageResult.target, target)) {
      throw new PageCliError('INVALID_PAGE_RUN_RESPONSE', 'The Build candidate does not match the requested Run Target.');
    }
    // Use the fence captured before the run and let the daemon finish an
    // atomic commit once submitted. A conflict is returned to the caller.
    const revision = await sendCommand(request, path, {
      operation: 'commit', requestId: target.turnId, pageId, pageVersion: content.version,
      baseRevisionId: target.baseRevisionId, label: 'Build', snapshot: pageResult.snapshot,
    });
    if (revision?.pageId !== pageId || !('headRevisionId' in revision) || !isWorkbenchPageRevisionId(revision.headRevisionId)) {
      throw new PageCliError('INVALID_PAGE_RESPONSE', 'The daemon returned an invalid Page commit receipt.');
    }
    return { status: 'succeeded', target, revision };
  } catch (error) {
    if (signal.aborted && !(error instanceof WorkbenchPageError || error instanceof PageCliError)) signal.throwIfAborted();
    throw error;
  } finally {
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
  }
}

export async function runPage(argv: string[]) {
  const [action, ...args] = argv;
  if (!action || action === 'help' || argv.includes('--help') || argv.includes('-h')) {
    console.log(usage);
    return;
  }
  const json = argv.includes('--json');
  const invalidArgs = (message: string) => new PageCliError('INVALID_PAGE_ARGS', message);
  try {
    if (action !== 'list' && action !== 'migrate' && action !== 'create' && action !== 'rename' && action !== 'reorder'
      && action !== 'archive' && action !== 'restore' && action !== 'build' && action !== 'share') {
      throw invalidArgs(`Unknown Page subcommand: ${action}.`);
    }
    const string = { type: 'string' } as const;
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        json: { type: 'boolean' },
        'daemon-url': string,
        workspace: string,
        'workspace-member': string,
        name: string,
        page: string,
        agent: string,
        prompt: string,
        'prompt-file': string,
        model: string,
        reasoning: string,
        'service-tier': string,
      },
    });
    const [projectId, ...pageIds] = positionals;
    const [pageId] = pageIds;
    if (projectId !== 'atlas' && !isWorkbenchPageId(projectId)) throw invalidArgs('Pass a valid projectId.');
    if (action === 'share') {
      const shareOp = (pageIds[0] ?? 'status').trim();
      if (shareOp !== 'status' && shareOp !== 'pause' && shareOp !== 'resume' && shareOp !== 'revoke') {
        throw invalidArgs('Use status, pause, resume, or revoke for od page share.');
      }
      if (values.page !== undefined && !isWorkbenchPageId(values.page)) {
        throw invalidArgs('Pass a valid --page UUID.');
      }
      const base = (await resolveDaemonUrl({ flagUrl: values['daemon-url'] ?? null })).replace(/\/$/, '');
      const query = new URLSearchParams({ project: projectId, ...(values.page ? { page: values.page } : {}) });
      const url = `${base}/api/workbench/share?${query}`;
      let response: Response;
      if (shareOp === 'status') {
        response = await fetch(url, { redirect: 'error' });
      } else if (shareOp === 'revoke') {
        response = await fetch(url, { method: 'DELETE', redirect: 'error' });
      } else {
        response = await fetch(`${base}/api/workbench/share`, {
          method: 'PATCH',
          redirect: 'error',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            projectId,
            pageId: values.page ?? null,
            liveEnabled: shareOp === 'resume',
          }),
        });
      }
      if (!response.ok) throw await daemonError(response);
      const data = await response.json() as {
        revoked?: boolean;
        session?: { shareUrl: string; relayState: string; cloudSyncState: string } | null;
      };
      const summary = shareOp === 'revoke'
        ? (data.revoked ? 'Share link revoked.' : 'No active share link.')
        : data.session
          ? `${data.session.shareUrl}\t${data.session.relayState}\t${data.session.cloudSyncState}`
          : 'Not shared.';
      await new Promise<void>((resolve, reject) => process.stdout.write(
        `${json ? JSON.stringify(data) : summary}\n`,
        error => error ? reject(error) : resolve(),
      ));
      return;
    }
    const expectedIds = action === 'list' || action === 'migrate' || action === 'create' ? 0 : 1;
    if (!pageIds.every(isWorkbenchPageId) || (action === 'reorder' ? pageIds.length === 0 : pageIds.length !== expectedIds)) {
      throw invalidArgs('Pass the required Page IDs.');
    }
    const name = values.name?.trim();
    if (values.name !== undefined && action !== 'create' && action !== 'rename' && action !== 'restore') {
      throw invalidArgs('--name is available for create, rename, and restore.');
    }
    if ((action === 'create' || action === 'rename' || values.name !== undefined) && !name) {
      throw invalidArgs('Pass a non-empty --name.');
    }
    if (action !== 'build' && [values.agent, values.prompt, values['prompt-file'], values.model,
      values.reasoning, values['service-tier']].some(value => value !== undefined)) {
      throw invalidArgs('Agent and prompt options are available for build.');
    }
    const workspace = values.workspace?.trim();
    const member = values['workspace-member']?.trim();
    if ((values.workspace !== undefined || values['workspace-member'] !== undefined) && !(workspace && member)) {
      throw invalidArgs('Pass --workspace and --workspace-member together.');
    }
    const headers = workspace && member ? { 'x-od-workspace-id': workspace, 'x-od-workspace-member-id': member } : {};
    const base = (await resolveDaemonUrl({ flagUrl: values['daemon-url'] ?? null })).replace(/\/$/, '');
    const request: PageRequest = async (path, body, signal) => {
      const response = await fetch(`${base}${path}`, {
        redirect: 'error',
        ...(signal ? { signal } : {}),
        ...(body ? {
          method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body),
        } : { headers }),
      });
      if (!response.ok) throw await daemonError(response);
      return response;
    };
    const path = `/api/workbench/pages?project=${encodeURIComponent(projectId)}`;
    let result: unknown;
    let text: string;
    if (action === 'build') {
      const agentId = values.agent ?? 'codex';
      if (agentId !== 'codex' && agentId !== 'claude' && agentId !== 'antigravity') {
        throw invalidArgs('Choose codex, claude, or antigravity for --agent.');
      }
      if ((values.prompt === undefined) === (values['prompt-file'] === undefined)) {
        throw invalidArgs('Pass one of --prompt or --prompt-file.');
      }
      const promptFile = values['prompt-file'];
      const prompt = values.prompt ?? await (promptFile === '-' ? readStreamText(process.stdin) : readFile(promptFile!, 'utf8'));
      if (!prompt.trim()) throw invalidArgs('Pass a non-empty Build prompt.');
      const build = await buildPage(request, path, projectId, pageId!, {
        agentId, prompt, model: values.model, reasoning: values.reasoning, serviceTier: values['service-tier'],
      });
      result = build;
      text = build.revision
        ? `${pageId}\trevision ${build.revision.headRevisionId}`
        : `${pageId}\tNo changes`;
    } else if (action === 'migrate') {
      const receipt = await sendCommand(request, path, { operation: 'migrate', requestId: randomUUID() });
      result = receipt;
      text = `Pages initialized\t${receipt.pageId}`;
    } else {
      const pageIndex = await loadIndex(request, path);
      if (action === 'list') {
        result = { pageIndex };
        text = pageIndex ? pageIndex.pages.map(page => [page.pageId, page.name,
          page.archivedAt ? 'archived' : page.pageId === pageIndex.defaultPageId ? 'default' : 'active'].join('\t')).join('\n')
          : `Pages are not initialized. Run od page migrate ${projectId} to initialize them.`;
      } else {
        if (!pageIndex) throw new WorkbenchPageError('PWB02');
        const fence = { requestId: randomUUID(), indexVersion: pageIndex.version };
        const command: WorkbenchPageCommand = action === 'create' ? { ...fence, operation: action, name: name! }
          : action === 'reorder' ? { ...fence, operation: action, pageIds }
          : action === 'rename' ? { ...fence, operation: action, pageId: pageId!, name: name! }
          : action === 'archive' ? { ...fence, operation: action, pageId: pageId! }
          : { ...fence, operation: action, pageId: pageId!, ...(name ? { name } : {}) };
        const receipt = await sendCommand(request, path, command);
        result = receipt;
        text = receipt.pageId ?? 'Pages reordered';
      }
    }
    // The CLI entrypoint exits as soon as this handler returns.
    await new Promise<void>((resolve, reject) => process.stdout.write(`${json ? JSON.stringify(result) : text}\n`,
      error => error ? reject(error) : resolve()));
  } catch (error) {
    const argsError = error instanceof TypeError && 'code' in error
      && typeof error.code === 'string' && error.code.startsWith('ERR_PARSE_ARGS_');
    const failure = argsError ? invalidArgs(error.message)
      : error instanceof PageCliError || error instanceof WorkbenchPageError ? error
      : new PageCliError('PAGE_CLI_ERROR', error instanceof Error ? error.message : String(error));
    const detail = { code: failure.code, message: failure.message, status: failure.status };
    const output = json ? JSON.stringify({ error: detail }) : `${detail.code}: ${detail.message}`;
    await new Promise<void>((resolve) => process.stderr.write(`${output}\n`, () => resolve()));
    process.exitCode = failure.code === 'INVALID_PAGE_ARGS' ? 2 : failure.code === 'PAGE_RUN_CANCELED' ? 130 : 1;
  }
}
