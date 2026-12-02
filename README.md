# proto.dsgn

proto.dsgn is a local workbench for designing, testing, and handing off interactive web prototypes. Arrange screens, map user flows, and edit the real HTML in a single Dark Mode workspace.

- **Preview and Screens** let you run the prototype at different viewport sizes or arrange frames and sections on a canvas. Export HTML or copy a screen to Figma as editable layers.
- **User Flow** turns a structured Markdown spec into a diagram with screen thumbnails and labeled branches. Open a screen in Preview, edit the graph, and save its layout with the project.
- **Visual Edit and Code** edit the same prototype files. Saved visual changes update the relevant thumbnail, and version history lets you inspect earlier edits.
- **Comments and Agent** keep feedback tied to canvas positions. Add a comment or selected UI elements to a draft for your local Codex session.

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

The demo creates a local project with its own HTML screens and PO spec. In **User Flow**, choose **Generate user flow**, then select `checkout-spec.md`. Projects backed by local files open at `/workbench-demo?project=<project-id>`. Agent actions require an authenticated local Codex installation.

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
