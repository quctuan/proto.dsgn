# Proto.dsgn — Module Ownership & Freeze Registry

> **Rule:** Modules marked **FROZEN** are verified and locked. Do **not** modify their files unless the designer explicitly asks to unlock that specific module. Build new features in their own dedicated module and integrate through clean props/interfaces.

## Core Guardrails
1. **Zero CSS Leakage:** Never alter tag-level resets (e.g. `.shell button`) to solve styling in another module. Every module owns its own `.module.css`.
2. **Local = Cloud Feature Parity:** Never gate core Workbench features (`Export to Figma`, `Visual Edit` in Preview or Screens, typography, brand components) behind `if (cloud)` UI hacks. Transport differences live in runtime drivers (`local-state.ts`, `cloud-realtime.ts`, `agent-run.ts`).
3. **Contract-First Extensions:** New capabilities (such as **Local AI Bridge** for Cloud) must live in a new standalone module and plug into existing surfaces via a narrow adapter interface.

---

## Module Map

| Module | Status | Owned Files | Regression Tests |
| --- | --- | --- | --- |
| **Brand & Motion Kit** | **FROZEN** | `assets/brand-kit/`, `apps/web/public/brand/`, `apps/web/public/favicon*`, `apps/web/src/styles/brand-tokens.css`, `apps/web/src/components/ProtoBrand.*`, `apps/web/src/components/ProtoLoader.*`, `apps/web/src/components/ProtoLoadingOverlay.*`, `apps/web/src/components/SvgParticles.*` | `apps/web/tests/canvas-v2/proto-brand-loader.test.tsx` |
| **Local AI Onboarding** | **FROZEN** | `apps/web/app/_workbench/local-ai-onboarding.*`, `apps/daemon/src/routes/workbench-local.ts` | `apps/web/tests/canvas-v2/local-ai-onboarding.test.tsx` |
| **Export & Version History** | **FROZEN** | `apps/web/app/_workbench/export-menu.*`, `apps/web/app/_workbench/export-utils.ts`, `apps/web/app/_workbench/figma-export.ts`, `apps/web/app/_workbench/version-history.*`, `apps/web/app/_workbench/share-preview.tsx` | `apps/web/tests/canvas-v2/export-and-history.test.tsx` |
| **Annotations** | **FROZEN** | `apps/web/src/annotations/*`, `apps/web/app/_workbench/workbench-annotations.ts` | `apps/web/tests/canvas-v2/sprint4-annotations.test.tsx` |
| **Agent Chat & Model Picker** | **FROZEN** | `apps/web/app/_workbench/prompt-box.*`, `apps/web/app/_workbench/agent-composer.tsx`, `apps/web/app/_workbench/workbench-model-picker.*`, `apps/web/app/_workbench/agent-options.ts`, `apps/web/app/_workbench/agent-run.ts` | `apps/web/tests/canvas-v2/workbench-agent.test.ts`, `apps/web/tests/canvas-v2/proto-brand-loader.test.tsx` |
| **Visual Edit & Canvas V2** | **FROZEN** | `apps/web/src/canvas-v2/*`, `apps/web/src/components/VisualEditPanel.*`, `apps/web/src/components/WorkspaceLayerTree.*`, `apps/web/src/components/RadialColorPicker.*`, `apps/web/app/_workbench/screens-board.*` | `apps/web/tests/canvas-v2/overlay-and-tree.test.tsx`, `apps/web/tests/canvas-v2/sprint3-polish.test.tsx`, `apps/web/tests/canvas-v2/visual-edit-autocommit.test.tsx`, `apps/web/tests/edit-mode/*` |
| **Cloud Auth, Team Workspaces & Realtime** | **ACTIVE** | `supabase/migrations/*`, `api/workbench-cloud.ts`, `apps/web/src/runtime/workbench-cloud.ts`, `apps/web/src/runtime/cloud-realtime.ts`, `apps/web/app/_workbench/cloud-entry.*` | `apps/web/tests/canvas-v2/cloud-workbench.test.ts` |
| **Local AI Bridge** | **ACTIVE** | `apps/web/src/runtime/local-ai-bridge.ts`, `apps/daemon/src/routes/workbench-local.ts` (`requireWorkbenchBridgeRequest`, `/api/workbench/bridge-health`) | `apps/web/tests/canvas-v2/cloud-workbench.test.ts`, `apps/web/tests/canvas-v2/local-ai-onboarding.test.tsx` |
