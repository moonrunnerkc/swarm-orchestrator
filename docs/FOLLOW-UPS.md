# Follow-ups

One line per thing deliberately not done, each of which would change the product's shape, with
why it waits.

- An edit whose SEARCH part differs from the file only in indentation or blank lines is refused and the file's lines shown; applying it would need the replacement re-indented to match, which is wrong for a language where indentation carries meaning unless done per language. It waits on a rule that is safe for Python.
- The time rule sizes the next turn by the longest turn so far, so one slow reply can end a run with minutes left; sizing by a typical turn waits on live runs that show it does not overrun the time kept for final verification.
- The checks that decide whether a drafted test is usable (`src/agent/authored-validation.ts`) still read runner output by pattern in places; moving them onto the runners' structured reports throughout waits because it changes which drafts are admitted and needs its own live comparison.
- A Python project's dependency install builds packages with the network open, inside the container, as Yarn 2 and later and bun run theirs; fetching first and building with the network closed needs a rule per backend and package manager, and waits on a project that shows the need. npm, pnpm and classic yarn already run no install script while the network is open.
- Security checks cover three classes for JavaScript and TypeScript HTTP APIs whose server starts from one command; a target that needs a database or another service beside it waits on a way to declare one.
- Stream the OpenAI-compatible client so a multi-block reply is ended at its first block there too; today only the Ollama client ends generation early.
- The kept container still waits the shared-filesystem settle time before every command, which is most of a command's cost on macOS; skipping it when the host wrote nothing since the last command needs one place that knows every host-side write to the workspace, and there are many writers today.
- Run only the tests a change reaches after each edit and keep the whole suite for the end: on a large suite the time allowed goes to tests and the model is cut off after a few edits.
- Decide whether a run may call itself complete on one authored check: where that check is narrower than the task, the benchmark's tests reject the change (see the complete rows in docs/results.md).
- Decide whether to deny fetches of the task project's own releases: the prompt forbids them and the comparison shows the model doing it anyway.
- A turn cut off empty has no remedy on a model already at its lowest thinking level.
- The credential scrubber redacts an error message of the form `Keyword 'X' not found` in evidence.
- Finish the `inkling-2-mini` comparison over the remaining tasks of the set.
