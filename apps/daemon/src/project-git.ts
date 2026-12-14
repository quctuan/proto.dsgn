import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import type { ProjectLocationGitStatus } from '@open-design/contracts';

const execFileAsync = promisify(execFile);

const GIT_TIMEOUT_MS = 120_000;
const MAX_DIRTY_FILES_REPORTED = 50;

interface GitResult {
  stdout: string;
  stderr: string;
}

async function runGit(args: string[], cwd: string): Promise<GitResult> {
  const { stdout, stderr } = await execFileAsync('git', args, {
    cwd,
    timeout: GIT_TIMEOUT_MS,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    maxBuffer: 10 * 1024 * 1024,
  });
  return { stdout: String(stdout), stderr: String(stderr) };
}

function gitErrorMessage(err: unknown): string {
  const e = err as { stdout?: string; stderr?: string; message?: string };
  const text = (typeof e?.stderr === 'string' && e.stderr.trim()) || e?.message || String(err);
  return text.trim().split('\n').slice(0, 5).join('\n');
}

export async function findGitRepoRoot(dir: string): Promise<string | null> {
  try {
    const { stdout } = await runGit(['rev-parse', '--show-toplevel'], dir);
    const root = stdout.trim();
    return root ? path.resolve(root) : null;
  } catch {
    return null;
  }
}

export async function getProjectLocationGitStatus(
  locationPath: string,
): Promise<ProjectLocationGitStatus> {
  const repoRoot = await findGitRepoRoot(locationPath);
  if (!repoRoot) return { isRepo: false };

  const status: ProjectLocationGitStatus = { isRepo: true, repoRoot };
  try {
    const { stdout } = await runGit(
      ['status', '--porcelain=v1', '--branch', '--untracked-files=all', '--', '.'],
      // Scope the dirty summary to this location folder, relative to the
      // repo root, so a monorepo location does not report unrelated files.
      locationPath,
    );
    const lines = stdout.split('\n').filter((line) => line.length > 0);
    let ahead = 0;
    let behind = 0;
    const dirtyFiles: string[] = [];
    let untrackedCount = 0;
    for (const line of lines) {
      if (line.startsWith('## ')) {
        const branchLine = line.slice(3).trim();
        const headToken = branchLine.split(/\s+/)[0] ?? '';
        const [branchName, upstream] = headToken.split('...');
        status.branch = !branchName || branchName === 'HEAD' ? null : branchName;
        status.upstream = upstream ? upstream : null;
        const aheadMatch = branchLine.match(/ahead (\d+)/);
        const behindMatch = branchLine.match(/behind (\d+)/);
        ahead = aheadMatch ? Number(aheadMatch[1]) : 0;
        behind = behindMatch ? Number(behindMatch[1]) : 0;
        continue;
      }
      const code = line.slice(0, 2);
      const file = line.slice(3).trim();
      if (code === '??') {
        untrackedCount += 1;
        if (dirtyFiles.length < MAX_DIRTY_FILES_REPORTED) dirtyFiles.push(file);
      } else if (dirtyFiles.length < MAX_DIRTY_FILES_REPORTED) {
        dirtyFiles.push(file);
      }
      if (code === '??') {
        // untracked already counted above
      }
    }
    status.ahead = ahead;
    status.behind = behind;
    status.dirtyFiles = dirtyFiles;
    status.dirtyCount = lines.filter((l) => !l.startsWith('## ')).length;
    status.untrackedCount = untrackedCount;
    if (status.branch === undefined) status.branch = null;
    if (status.upstream === undefined) status.upstream = null;
  } catch {
    // Repo exists but status failed (e.g. unborn branch edge cases); report
    // the repo without branch details rather than failing the whole call.
    status.branch = null;
    status.upstream = null;
    status.ahead = 0;
    status.behind = 0;
    status.dirtyCount = 0;
    status.dirtyFiles = [];
    status.untrackedCount = 0;
  }
  return status;
}

/**
 * Fast-forward-only pull of the location's repository, then re-scan the
 * location so newly pulled (or updated) project folders are reflected.
 * Returns the git output (trimmed) for display.
 */
export async function pullProjectLocationGit(locationPath: string): Promise<string> {
  const repoRoot = await findGitRepoRoot(locationPath);
  if (!repoRoot) {
    throw new Error('project location is not inside a Git repository');
  }
  try {
    const { stdout, stderr } = await runGit(['pull', '--ff-only'], repoRoot);
    return [stdout.trim(), stderr.trim()].filter(Boolean).join('\n');
  } catch (err) {
    throw new Error(`git pull failed: ${gitErrorMessage(err)}`);
  }
}

/**
 * Stage everything under this location, commit when there is anything to
 * commit, and push (fast-forward only semantics of a plain `git push`).
 * The commit is scoped to the location path so unrelated worktree changes
 * outside the projects folder are never swept in.
 */
export async function pushProjectLocationGit(
  locationPath: string,
  message?: string,
): Promise<{ committed: boolean; commit: string | null; output: string }> {
  const repoRoot = await findGitRepoRoot(locationPath);
  if (!repoRoot) {
    throw new Error('project location is not inside a Git repository');
  }
  const rel = path.relative(repoRoot, path.resolve(locationPath));
  const scope = rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) ? rel : '.';
  const outputs: string[] = [];
  try {
    await runGit(['add', '-A', '--', scope], repoRoot);
    const { stdout: diffStat } = await runGit(
      ['diff', '--cached', '--stat', '--', scope],
      repoRoot,
    );
    const hasStaged = diffStat.trim().length > 0;
    let committed = false;
    let commit: string | null = null;
    if (hasStaged) {
      const commitMessage =
        typeof message === 'string' && message.trim()
          ? message.trim()
          : `proto: update projects (${new Date().toISOString().slice(0, 10)})`;
      const { stdout, stderr } = await runGit(['commit', '-m', commitMessage, '--', scope], repoRoot);
      outputs.push([stdout.trim(), stderr.trim()].filter(Boolean).join('\n'));
      committed = true;
      const { stdout: head } = await runGit(['rev-parse', '--short', 'HEAD'], repoRoot);
      commit = head.trim() || null;
    }
    const { stdout, stderr } = await runGit(['push'], repoRoot);
    outputs.push([stdout.trim(), stderr.trim()].filter(Boolean).join('\n'));
    return { committed, commit, output: outputs.filter(Boolean).join('\n') };
  } catch (err) {
    throw new Error(`git push failed: ${gitErrorMessage(err)}`);
  }
}
