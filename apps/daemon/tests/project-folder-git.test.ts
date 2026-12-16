import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { parseProjectGitCommand as parse } from '@open-design/contracts';
import { renamePortableFolder, reconcileMissingFolders } from '../src/project-folder-sync.js';
import { runProjectGitCommand } from '../src/project-git.js';

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function setup() {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'proto-git-')));
  roots.push(root);
  const repo = path.join(root, 'repo');
  const location = path.join(repo, 'Proto Projects');
  const dir = path.join(location, 'Old');
  const other = path.join(location, 'Other');
  for (const folder of [dir, other]) {
    mkdirSync(path.join(folder, '.open-design'), { recursive: true });
    writeFileSync(path.join(folder, '.open-design/project.json'), JSON.stringify({
      id: path.basename(folder), name: path.basename(folder), schemaVersion: 1, createdAt: 1, updatedAt: 1,
    }));
    writeFileSync(path.join(folder, 'index.html'), 'initial');
  }
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore','pipe','pipe'] }).trim();
  return { root, repo, location, dir, other, git };
}

it('only accepts standalone commands', () => {
  expect(parse('Commit và push tất cả project lên main đi')).toEqual({action:'push', all:true, main:true});
  expect(parse('Push project này lên git')).toEqual({action:'push', all:false, main:false});
  expect(parse('Có gì thay đổi chưa push?')?.action).toBe('status');
  expect(parse('Tạo nút git push')).toBeNull();
  expect(parse('push lên main được không?')).toBeNull();
  expect(parse('git push --force')).toBeNull();
});

it('rejects collisions, rolls back failed writes and follows Finder moves by id', async () => {
  const { dir, location } = setup();
  expect(() => renamePortableFolder(dir, 'Old', 'Other', String)).toThrow();
  expect(() => renamePortableFolder(dir, 'Old', 'New', () => { throw Error('DB'); })).toThrow('DB');
  expect(existsSync(dir)).toBe(true);
  const next = path.join(location, 'Test trải nghiệm');
  renameSync(dir, next);
  let found = '';
  await reconcileMissingFolders([{ id:'Old', metadata:{baseDir:dir, projectLocationId:'loc'} }],
    [{id:'loc', name:'Projects', path:location}], (_, __, value) => { found = value; });
  expect(found).toBe(next);
});

it('pushes a renamed project, then all projects, preserves unrelated staged work and restores a confirmed version', async () => {
  const { root, repo, location, dir, other, git } = setup();
  git('init','-b','main');
  git('config','user.name','Test');
  git('config','user.email','test@example.org');
  git('init','--bare',path.join(root,'remote.git'));
  git('remote','add','origin',path.join(root,'remote.git'));
  git('add','.');
  git('commit','-m','initial');
  git('push','-u','origin','main');
  const next = renamePortableFolder(dir, 'Old', 'Test trải nghiệm', String);
  const run = (prompt:string) => runProjectGitCommand(parse(prompt)!, location, next, 'Old');
  writeFileSync(path.join(other,'index.html'), 'other');
  writeFileSync(path.join(repo,'outside'), 'unrelated');
  git('add','outside');
  await run('Push project này lên git');
  expect(git('show','origin/main:Proto Projects/Other/index.html')).toBe('initial');
  expect(git('ls-tree','-r','--name-only','origin/main')).not.toContain('/Old/');
  expect(git('diff','--cached','--name-only')).toBe('outside');
  const revision = git('rev-parse','--short','HEAD');
  writeFileSync(path.join(next,'index.html'), 'changed');
  await run('Push tất cả project lên main');
  expect(git('show','origin/main:Proto Projects/Other/index.html')).toBe('other');
  expect((await run('git history')).text).toContain(revision);
  await run('Xác nhận khôi phục ' + revision);
  expect(readFileSync(path.join(next,'index.html'),'utf8')).toBe('initial');
  await expect(run('git pull')).rejects.toThrow('Commit local');
  git('switch','-c','feature');
  await expect(run('push lên main')).rejects.toThrow('Expected main');
});
