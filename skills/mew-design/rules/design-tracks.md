# Route design work through the right track

For a new flow or screen, determine whether the result is web/React UI, Figma production UI, or a marketing demo before writing. Read the project brief and design rules. Apply `explore-vs-final` to decide whether the output is being compared or prepared for handoff.

### Skill Activation Tiers
1. **Always-On Default (mandatory on every UI task):** `ui-craft-standards` (`baseline-ui` + `better-ui` + `better-motion`). Applied automatically without waiting for the user to ask.
2. **Context-Triggered (load automatically when the task matches):**
   - `fixing-accessibility` — whenever building or editing interactive controls, forms, dialogs, menus, or reviewing contrast/keyboard focus.
   - `figma-design-system-ui` + `figma-mcp-api` + `token_scanner` — whenever building or auditing Production UI on Figma canvas.
   - `create-design-md` — when extracting or documenting a product's design language into `DESIGN.md`.
   - `stageshow` — for authored marketing product illustrations or animated cursor walkthroughs.
   - `jira_logwork_automation` — for VNPT Google Sheet → Jira sub-task & logwork automation.
3. **User-Invoked Only (run when explicitly requested):** `find-break-ui` (component stress-test), `state-machine` (component state workbench), `design-critique` (blind scored review on screenshots/PNGs).

### Track Routing
- **Web / React UI:** Build with existing project components & tokens while enforcing `ui-craft-standards` by default + `fixing-accessibility` for interactive controls. Run `find-break-ui` / `state-machine` / `design-critique` when requested.
- **Figma Production UI:** Load `figma-design-system-ui` + `figma-mcp-api`, follow `figma-workflow`, and review the five-question build plan below before a substantial canvas write. Once approved, build in the main session or delegate to `ui-builder`, then audit with `token_scanner` / `figma-auditor`.
- **Marketing Demo / Walkthrough:** Use `stageshow` for faux product UI or animated cursor demos.

## Production UI build plan: five questions before designing

Consistency is decided before the first pixel. Before building any UI (a screen, a flow, or a component), present this plan and wait for the designer's go-ahead:

1. **Which components already exist in the design system that we can reuse?** Name each precisely: component name, key, file and node, or code path. Search the system first; "none found" must mean you looked. `figma-design-system-ui` §0 gives the lookup order.
2. **Which new components need to be designed from scratch?** For each, say why no existing component fits. New components live in the product's own files, never patched into a shared library; label them as proposals.
3. **What states does each component need?** Check default, hover, pressed or active, focus, disabled, error, loading, and empty. Mark the states that do not apply and why (touch has no hover, so use pressed). Include data states: zero, one, and many items, and long text.
4. **What is the component hierarchy?** Draw the tree: screen → region → component → sub-component.
5. **Which edge cases must be covered?** Empty, very long content, missing data, slow or failed network, permission denied, limits reached, theme or mode change, and localization expansion.

**Format:** one table, one hierarchy tree in a code block, and one edge-case list. Keep it short.

| Component | Reuse or new | Reference | States | Notes |
|---|---|---|---|---|

**While building:**

- Every state the plan marks as needed exists as a real variant or state before any screen uses the component.
- A decision that appears mid-build and is not in the plan gets logged and surfaced to the designer, never silently settled.

**Scale to scope.** A one-component tweak gets a three-line plan; a new flow gets the full format. For a greenfield product with no design system yet, answer question 1 after a visual direction is locked.

**Why:** building without this plan produced components with only a default state (a snooze pill with no pressed or loading state, even though the ad behind it could still be loading) and eight design decisions invented mid-build that had to be approved after the fact.

Before calling the build done, confirm that the plan was approved and that every state it listed exists as a real variant.
