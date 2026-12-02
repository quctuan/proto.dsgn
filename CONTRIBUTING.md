# Contributing to proto.dsgn

Start with the [quickstart](QUICKSTART.md). Keep changes focused on the prototype workflow and include the steps used to verify them.

- The Dark Mode workbench lives in `apps/web/app/workbench-demo`.
- The flow editor and spec parser live in `apps/web/src/user-flow`.
- Project files and local Agent sessions are managed by `apps/daemon`.
- Shared API contracts live in `packages/contracts`.

Run `pnpm guard` and `pnpm typecheck`. For UI changes, check the affected workspace view in the browser and run the relevant web tests.

```sh
pnpm --filter @open-design/web exec vitest run -c vitest.config.ts tests/user-flow
```

See [AGENTS.md](AGENTS.md) for repository boundaries and data handling.
