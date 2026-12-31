- Write human-readable code: no nested ternaries, dense one-liners, or needless verbosity. Keep simple two-way expressions concise.
- Compose components and functions around clear, scoped concepts. Use abstractions to express responsibilities, even without duplication; do not mechanically replace ternaries with a pile of if statements or split code into arbitrary tiny helpers.
- Name meaningful conditions and predicates to communicate what they assert. Prefer domain intent over repeating the comparison in words; use straightforward branches and guard clauses where they remain the clearest expression.
- Keep prose, documentation, and comments minimal. Prefer clear names and straightforward code; comment only when a non-obvious constraint or decision needs explaining.
- Run relevant checks locally. Do not add hosted workflows, runner matrices, or artifact uploads without an explicit request.
- Run `pnpm check` before committing. Fix what it finds; never raise a limit or add an exception in `.fallowrc.json` to make it pass.
- Test in proportion to the change. Use targeted local tests first; run E2E or packaging checks when the change warrants them.
- See CONTRIBUTING.md for local commands and docs/architecture.md for how the parts fit together.
- `pnpm demo` runs the guest page with live reload, made-up music and no audio permissions.
- For local failure reproduction and machine-readable test evidence, use the profiles and bounded investigation loop in `scripts/verification/README.md`. Preserve failing evidence; do not treat synthetic/browser results as native device verification.

## Pull request descriptions

- Use only the three bullets in the repository's template: **Changed**, **To do**, and **Test**. **Test** means concrete review instructions, not a list of automated checks.
- Read the final diff before writing. Describe the resulting behaviour and the few decisions worth reviewing.
- Distinguish verified results from expected behaviour.
- Refresh the title and description whenever the implementation changes.
