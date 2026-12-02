# Continuous integration

[Validate proto.dsgn](../../.github/workflows/ci.yml) runs on pull requests, pushes to `main`, and manual dispatch. It installs the pinned dependencies from the lockfile and runs the repository guard, workspace type checks, and focused web and daemon tests.

Run the same checks locally before publishing. Add package-scoped tests when changing other runtime paths. The workflow has read-only repository permissions.
