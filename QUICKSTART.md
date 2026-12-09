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

In Proto Cloud, open **AI accounts** and select **Sign in** beside your provider. Choose **Open Proto Local Agent** and allow the browser to open the macOS app. If the app is missing, expand **Set up Proto Local Agent on macOS** in that dialog and follow the Terminal instructions. Setup requires Node.js 24 and Xcode Command Line Tools.

In Proto Local Agent, set up the provider and complete sign-in in your browser. Return to Proto Cloud and use **Connect in browser tab**, then choose **Allow connection** and keep the Local Agent tab open. **Use browser access** is also available in browsers that let Proto Cloud reach the local agent directly. Antigravity uses Google's separately installed CLI (v1.5.22 or newer).

A recipient can open Proto Cloud and sign in with their own account. Workspace files require a workspace invite. **Skip for now** opens the dashboard without connecting a local agent.
