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

## Use Proto on your Mac

If the Mac app is missing, open [Proto Cloud](https://proto-dsgn-cloud.vercel.app/?signin=1), open a provider's **Sign in** dialog, and choose **Open Proto Local Agent**. Expand **Set up Proto Local Agent on macOS** for the Terminal command. Setup requires Node.js 24 and Xcode Command Line Tools.

1. Open **Proto Local Agent** from Applications and sign in with your Proto account. New users can create an account in the app.
2. On **Use your own AI**, sign in to your provider. If several agents are connected, use the star to choose your default. Antigravity uses Google's separately installed CLI (v1.5.22 or newer).
3. Select **Continue** to create or open projects. You can change agents later under **AI accounts**. Project data is saved to your cloud workspace. Chat history stays on this Mac.
4. To share a screen, select **Share → Publish** in the project and copy the link. Anyone with the link can view the published version in a browser, even after you close the app.

The Mac installer also creates a **Proto** folder in Documents with an app shortcut, an installer and a link to the local project copies. The [Project guide](Project/README.md) describes the files.

The Terminal-installed Mac launcher is updated by rerunning its setup command. In-app updates require a packaged desktop release configured with a Proto release feed. The packaged updater checks for a newer version when the app runs and offers the downloaded update in the app.
