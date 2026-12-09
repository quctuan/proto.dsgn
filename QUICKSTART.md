# Run proto.dsgn locally

Install Node 24 and Corepack. The workspace pins its pnpm version in `package.json`.

```sh
corepack pnpm install
corepack pnpm tools-dev start web --web-port 5175
```

Open [Workbench](http://127.0.0.1:5175/workbench-demo) to try Atlas Field Guide. Switch between **Preview**, **Screens**, **User Flow**, and **Code** in the workspace toolbar.

## Try the checkout flow

```sh
corepack pnpm demo:checkout http://127.0.0.1:5175
```

Open the URL printed by the command. In **User Flow**, click **Generate user flow** and select `checkout-spec.md`. Open the Checkout thumbnail to try payment success and failure in Preview. Use the Visual Edit pencil to select and change an element, save, and return to User Flow to see the updated thumbnail.

For your own flow, use Markdown headings or numbered steps. Write decisions as `Step → Next step : Condition`. Use `Screen: file.html` to bind a specific screen or `Type: business` to mark a step without a UI.

To open an existing local project, add `?project=<project-id>` to `/workbench-demo`. A project needs at least one HTML screen. The Agent uses your local Codex installation when available.

## Manage the server

```sh
corepack pnpm tools-dev status
corepack pnpm tools-dev logs
corepack pnpm tools-dev stop
```

Use the web origin printed by the server if you start on another port. See the [daemon data-directory contract](AGENTS.md#daemon-data-directory-contract) for project storage.

## Connect your Mac to Proto Cloud

Open Proto Cloud in any browser on the Mac that runs your agent. Install Node.js 24, then run **AI accounts → Setup command for macOS** in Terminal to install or update Proto Local Agent. Once Terminal reports that the agent is ready, select **Connect local agent** and choose **Allow connection** in the Local Agent tab (keep that tab open while using Proto Cloud). Sign in to Claude, ChatGPT, or Antigravity with your own account. Antigravity account detection uses `agy usage --json` (CLI v1.5.22 or newer).

If your browser blocks or closes the Local Agent tab, select **Use browser access** and grant access to the local network when prompted. You can also allow pop-ups for Proto Cloud and retry **Connect local agent**.

A recipient can open Proto Cloud and sign in with their own account. Workspace files require a workspace invite. **Skip for now** opens the dashboard without connecting a local agent.
