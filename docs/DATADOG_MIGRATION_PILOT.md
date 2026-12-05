# Draft: Design incremental editor analysis with native tooling

Use proposed grammar for local syntax highlighting and folding; semantic diagnostics/completions must come from compiler-backed tooling facts. Maintain document version and cancellation tokens, discard stale responses, map UTF-8 bytes to LSP UTF-16 correctly, debounce without blocking the UI. Native executable distribution must be explicit, platform-specific and version checked; no JVM required for syntax-only editing. Test rapid edits, Unicode, invalid/incomplete source, unopened dependencies, offline installation and missing binary. Measure cold activation and edit-to-diagnostic latency separately. Reuse existing extension paths rather than replacing them wholesale.

## Dependencies and gates
See [syntax agreement](https://github.com/atto-lang/atto-spec/pull/522), [native analyzer](https://github.com/atto-lang/atto-static-analysis.rs/pull/13), [benchmark protocol](https://github.com/atto-lang/atto-benchmarks/pull/16) and [incremental index](https://github.com/atto-lang/atto-index.rs/pull/132). Reconcile existing work before implementation. No implemented feature or executed-test claim.
