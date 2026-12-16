import { existsSync } from 'node:fs';
import type { parseProjectGitCommand, ProjectGitChatResponse } from '@open-design/contracts';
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
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1' },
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
      ['-c', 'core.quotePath=false', 'status', '--porcelain=v1', '--branch', '--untracked-files=all', '--', '.'],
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
  previous?: string,
  branch?: string,
): Promise<{ committed: boolean; commit: string | null; output: string }> {
  const repoRoot = await findGitRepoRoot(locationPath);
  if (!repoRoot) {
    throw new Error('project location is not inside a Git repository');
  }
  const rel = path.relative(repoRoot, path.resolve(locationPath));
  const scope = rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) ? rel : '.';
  const paths = previous ? [scope, previous] : [scope];
  const outputs: string[] = [];
  try {
    await runGit(['add', '-A', '--', ...paths], repoRoot);
    const { stdout: diffStat } = await runGit(
      ['diff', '--cached', '--stat', '--', ...paths],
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
      const { stdout, stderr } = await runGit(['commit', '-m', commitMessage, '--', ...paths], repoRoot);
      outputs.push([stdout.trim(), stderr.trim()].filter(Boolean).join('\n'));
      committed = true;
      const { stdout: head } = await runGit(['rev-parse', '--short', 'HEAD'], repoRoot);
      commit = head.trim() || null;
    }
    const { stdout, stderr } = await runGit(branch ? ['push', 'origin', 'HEAD:refs/heads/' + branch] : ['push'], repoRoot);
    outputs.push([stdout.trim(), stderr.trim()].filter(Boolean).join('\n'));
    return { committed, commit, output: outputs.filter(Boolean).join('\n') };
  } catch (err) {
    throw new Error(`git push failed: ${gitErrorMessage(err)}`);
  }
}

type GitCommand = NonNullable<ReturnType<typeof parseProjectGitCommand>>;
const busyRepos = new Set<string>();

async function previousFolder(root: string, location: string, id: string) {
  const prefix = path.relative(root, location).split(path.sep).join('/');
  if (prefix && !(await runGit(['ls-tree', '-d', '--name-only', 'HEAD', '--', prefix], root)).stdout) return;
  const tree = prefix ? 'HEAD:' + prefix : 'HEAD';
  const names = (await runGit(['ls-tree', '-d', '-z', '--name-only', tree], root)).stdout.split('\0');
  const matches: string[] = [];
  for (const name of names) {
    if (!name || name.startsWith('.') || existsSync(path.join(location, name))) continue;
    const old = prefix ? prefix + '/' + name : name;
    const file = await runGit(['show', 'HEAD:' + old + '/.open-design/project.json'], root).catch(() => null);
    if (file && JSON.parse(file.stdout).id === id) matches.push(old);
  }
  if (matches.length > 1) throw new Error('Multiple previous folders match this project.');
  return matches[0];
}

export async function runProjectGitCommand(command: GitCommand, location: string, dir: string, id: string): Promise<ProjectGitChatResponse> {
  const root = await findGitRepoRoot(location);
  if (!root || await findGitRepoRoot(dir) !== root) throw new Error('Project must belong to the configured Git repository.');
  if (busyRepos.has(root)) throw new Error('Git is busy. Try again.');
  busyRepos.add(root);
  try {
    const status = await getProjectLocationGitStatus(location);
    const branch = status.branch;
    if (!branch) throw new Error('Check the current Git branch.');
    if (command.action === 'status') {
      return { text: [branch + ' · ' + status.dirtyCount + ' file thay đổi · ' + status.ahead + ' commit chưa push · ' + status.behind + ' commit chưa pull',
        ...(status.dirtyFiles ?? [])].join('\n') };
    }
    if (command.action === 'history') {
      const log = await runGit(['log', '-10', '--format=%h %cs %s', ...(command.yesterday ? ['--before=today 00:00:00', '-1'] : []), '--', '.'], dir);
      return { text: log.stdout.trim() ? log.stdout.trim() + '\nĐể khôi phục, nhập “Xác nhận khôi phục <mã commit>”.' : 'Không tìm thấy phiên bản phù hợp.' };
    }
    if (command.action === 'restore') {
      if ((await runGit(['status', '--porcelain', '--', '.'], dir)).stdout) throw new Error('Commit local changes before restoring.');
      const revision = (await runGit(['rev-parse', '--verify', command.revision + '^{commit}'], root)).stdout.trim();
      await runGit(['merge-base', '--is-ancestor', revision, 'HEAD'], root);
      const manifest = await runGit(['show', revision + ':./.open-design/project.json'], dir);
      if (JSON.parse(manifest.stdout).id !== id) throw new Error('Project identity mismatch.');
      await runGit(['restore', '--worktree', '--source=' + revision, '--', '.'], dir);
      return { text: 'Đã khôi phục project về ' + command.revision + '. Mở lại project để tải dữ liệu.', reload: true };
    }
    if (command.action === 'pull') {
      if ((await runGit(['status', '--porcelain'], root)).stdout) throw new Error('Commit local changes before pulling.');
      await pullProjectLocationGit(location);
      return { text: 'Đã pull ' + branch + '. Mở lại project để tải dữ liệu.', reload: true };
    }
    if (command.main && branch !== 'main') throw new Error('Current branch is ' + branch + '. Expected main.');
    if (status.upstream !== 'origin/' + branch || status.behind) throw new Error('Check origin and pull the latest changes first.');
    const scope = command.all ? location : dir;
    const previous = command.all ? undefined : await previousFolder(root, location, id);
    const allowed = [path.relative(root, scope), ...(previous ? [previous] : [])];
    const pending = await runGit(['log', '--format=', '--name-only', '-z', status.upstream + '..HEAD'], root);
    if (pending.stdout.split('\0').some(file => file && !allowed.some(p => !p || file.startsWith(p + '/'))))
      throw new Error('Pending commits include files outside the requested scope.');
    const result = await pushProjectLocationGit(scope, undefined, previous, branch);
    return { text: 'Đã đồng bộ ' + (command.all ? 'tất cả project' : path.basename(dir)) + ' lên origin/' + branch
      + (result.commit ? ' · ' + result.commit : ' · Không có thay đổi mới để commit.') };
  } catch (error) {
    throw new Error(gitErrorMessage(error).replace(/https?:\/\/[^\s/]+@/g, 'https://'));
  } finally {
    busyRepos.delete(root);
  }
}
