# Run proto.dsgn locally

Proto runs locally on your machine with no cloud account required.

Install Node 24 and Corepack. The workspace pins its pnpm version in `package.json`.

```sh
corepack pnpm install
./apps/daemon/bin/od.mjs open
```

`od open` starts (or reuses) the local daemon and web server on `127.0.0.1` and opens Proto in your browser. Pass `--no-open` to print the URL without opening a tab, or `--port <port>` to choose a specific port.

## Share a live preview

Click **Share** in the Workbench header and publish the current revision:

- While your machine is online, Proto streams live updates over an outbound WebSocket relay.
- When you close Proto or turn off your machine, the shared preview link falls back to the last saved snapshot so anyone with the link can still view it.
- Click **Revoke link** (or run `od page share <projectId> revoke`) to remove access immediately.

## Manage the local server

```sh
corepack pnpm tools-dev status
corepack pnpm tools-dev logs
corepack pnpm tools-dev stop
```

See the [daemon data-directory contract](AGENTS.md#daemon-data-directory-contract) for local project storage.
