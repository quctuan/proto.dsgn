# proto.dsgn

proto.dsgn is a design workbench for creating, editing, and sharing interactive web prototypes with your own AI accounts. Bring screens, user flows, source code, and feedback into one workspace, then export the result or publish a browser preview.

## Features

- **AI-assisted creation and editing.** Connect ChatGPT through Codex, Claude, or Antigravity with Proto Local Agent. Choose a default agent and send prompts with selected UI elements or canvas comments as context.
- **Interactive previews.** Run screens at different viewport sizes and test navigation and interactions directly in Preview.
- **Screen canvas.** Arrange screens in frames and sections, organize the board, and leave comments at specific canvas positions.
- **User flow diagrams.** Generate a flow from a structured Markdown spec, with screen thumbnails, labeled branches, and business steps. Edit the graph, save its layout, and open linked screens in Preview.
- **Visual editing and source code.** Change supported text, styles, and attributes with Visual Edit, or edit source files in Code. Save changes to the prototype and refresh the corresponding screen thumbnails.
- **Version history.** Browse saved versions, rename or bookmark milestones, and return to an earlier version.
- **Design and code handoff.** Copy supported screens to Figma as editable layers, download source files as a ZIP, or copy code as a prompt.
- **Published previews.** In cloud projects, publish a saved screen version and share a link anyone can open in a browser. The published preview remains available after you close the app.

## Choose your workspace

**Proto Cloud + Local Agent:** Open [Proto Cloud](https://proto-dsgn-cloud.vercel.app/?signin=1) and connect Proto Local Agent on your Mac to use your AI accounts. Projects are saved to your cloud workspace; chat history stays on your Mac. The desktop app also keeps local project copies. See [Mac setup](QUICKSTART.md#use-proto-on-your-mac) for installation and provider requirements.

**Local development:** Run the workbench from this repository to explore the included demos or open a local project. Agent actions require a connected, authenticated local agent. The local demo and cloud workspace use different project storage and sharing paths.

## Run locally

Use Node 24 and the pnpm version pinned in [package.json](package.json).

```sh
corepack pnpm install
corepack pnpm tools-dev start web --web-port 5175
```

Open [Workbench](http://127.0.0.1:5175/workbench-demo) for Atlas Field Guide. To try the checkout demo with success and failure branches, run the command below and open the link it prints.

```sh
corepack pnpm demo:checkout http://127.0.0.1:5175
```

The demo creates a local project with its own HTML screens and PO spec. In **User Flow**, choose **Generate user flow**, then select `checkout-spec.md`. Projects backed by local files open at `/workbench-demo?project=<project-id>`. For the local demo, Agent actions use an authenticated local Codex installation.

New projects enable the **proto.dsgn UI Quality** preset by default. The Agent applies
[Jakub Krehel’s UI skills](https://jakub.kr/skills) when building or editing an
interface and follows [Stageshow](https://benji.org/stageshow) for product
illustrations, mock screens and walkthroughs. Change the preset for an existing
project in its Settings.

## Develop

```sh
corepack pnpm guard
corepack pnpm typecheck
```

[Quickstart](QUICKSTART.md) covers the demo and local server lifecycle. [Contributing](CONTRIBUTING.md) describes the code layout and review checks. [AGENTS.md](AGENTS.md) defines the daemon’s data-directory contract.

## License

Apache-2.0. proto.dsgn is based on [OpenDesign](https://github.com/nexu-io/open-design). Original copyright and third-party notices are retained in [LICENSE](LICENSE) and the relevant source files.
