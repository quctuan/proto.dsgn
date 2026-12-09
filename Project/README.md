# Project

## Published projects

- [My VNPT](my-vnpt) includes the [current source](my-vnpt/src), [all 11 saved versions](my-vnpt/revisions.json), [canvas layout](my-vnpt/board.json) and [annotations](my-vnpt/annotations.json).

Published projects are snapshots of the selected saved versions.

## Local copies

Proto desktop writes a local copy of each workspace project. The Mac installer makes the copies available through **Project** in the Proto folder in Documents. **Local** in this checkout points to the same copies after a Mac install from this checkout.

Each account has its own folder. Each project folder contains `project.json` with its title and entry file, `revisions.json` with the saved versions and their source files, and the saved board, annotations and flow when available.

The desktop app copies existing projects when the workspace opens and refreshes the local copy after a save. Supabase continues to serve the workspace and shared previews. See the [daemon data-directory contract](../AGENTS.md#daemon-data-directory-contract).
