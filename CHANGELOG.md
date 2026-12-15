# Changelog: swarm-orchestrator

The agent. The verifier it consumes, `swarm-verify`, has its own changelog in
[moonrunnerkc/swarm-verify](https://github.com/moonrunnerkc/swarm-verify/blob/main/CHANGELOG.md).

## Unreleased

### Changed

- **In a container the model's commands run as written.** The shell reader ruled on every
  command there as it does on the host: `find`, `mkdir`, `rm` and `pnpm` were off the allowlist
  and asked for approval or were refused, a command with a substitution was refused as
  unreadable, and a path outside the workspace was denied, each at the cost of a model turn,
  inside a boundary that already held. Now a container run refuses only a credential file a
  command names, publishing, and `git stash`. `--approve` applies to `--host` runs.
- **The model's commands share one container for the run.** Each command started a container
  of its own. They now run in one the verifier's worker keeps, with the same mounts, bounds
  and closed network; what a command leaves running is killed when it ends, a dependency
  install still gets its own container with the network open, and a command that times out
  ends the container, which the next replaces. The container is removed when the run ends,
  and also when the process is killed: it ends with the pipe the process holds.
- **swarm-verify 3.4.0.** Checks in any language that writes JUnit XML, `[verify] image`, and
  `SWARM_CONTAINER_CLI=podman` reach `swarm run` through it.
- **A reply's first block is the turn.** A reply that held two blocks was refused whole and
  cost a turn. Now the first block runs, the result says the rest was not read, and with Ollama
  the reply is streamed and generation ends where a second block opens. A first block that a
  fence in its own text may have closed early (a write block, a command with a heredoc, an edit
  that does not end on its REPLACE line) is still read whole and refused, never run in part.
- **Check drafts are held to a JSON schema.** The check author replies with one object,
  `{"kind", "test", "claims"}`, enforced by the runtime (`format` on Ollama, `response_format`
  on an OpenAI-compatible endpoint). A draft that did not open with a `kind:` line used to be
  rejected, and three such drafts left the run without its check; that form is gone.
- **Ollama requests are pinned and recorded.** Temperature 0, `top_p` 1, seed 0 and the context
  size go on every request, and the session's first record holds them with the model's digest.
- **A model that declares a `minimal` thinking level is asked for it.** With thinking off such
  a model still reasoned, unseen, and turns came back empty; its reasoning is now read and
  recorded. A model whose lowest level is `low` is asked for that: told off, it stopped
  reasoning and probed a tree turn after turn without committing to a change. A model that
  declares neither level keeps thinking off. A reply held to a schema, a check draft, is asked
  at `minimal` or without thinking: at `low` the reasoning took the whole turn and no draft came.
- **A test that fails only among fewer files is not reported as broken.** The per-turn check
  runs the tests a change reaches and compares them with the whole suite's run at the base. A
  test whose result depends on what runs beside it failed there whatever the change did, and
  the model was told its change broke it. A failure the narrower run shows is now confirmed by
  one run of the whole suite, the base's own command, before it is reported.
- **The model keeps what it read for as long as the context has room.** Only the last four
  turns were shown whole, at any context size, and older output was cut to a short excerpt. In
  a tree of long files the model lost the file it had read a few turns before, read it again,
  and ended runs without an edit. Turns now stay whole while they fit three tenths of the
  context, up to a fixed cap, and never fewer than four.
- **A project's own unittest script is a test runner.** A Python project whose tests run
  through a `runtests.py` of its own, and not through pytest, had its authored checks run with
  pytest all the same. Where pytest is not installed the check could never pass, and the run
  could not finish. Such a script is now run with the test's dotted module, the checkout first
  on the path, and its failures are read from unittest's report.
- **A turn the reasoning took whole is followed by one without it.** A model could spend a
  turn's whole token allowance reasoning, write nothing, and do the same on the next turn. The
  turn after a reply cut off empty is now asked with thinking off, where the model has a level
  above `minimal` to turn off.
- **A fix's check that crashes on its own mistake is refused where the task is about a crash
  too.** Wording that named any error let through a check that raised before asserting, whatever
  it raised. It is let through now only where what it raises names something the task does.
- **A check whose runner is not installed is refused.** `No module named pytest` from the
  interpreter was read as the check failing at the base, which is what a fix's check should do.
- **A long reply no longer costs the run its memory.** The streamed reply was read whole again
  at every piece that arrived, so a turn of long reasoning grew the process until its container
  killed it. Each piece now adds only the lines it completes.
- **The check author's last attempt is sampled where its refusal repeats.** A draft refused
  twice for the same reason ended the authoring, and the run with it where nothing else could
  judge the change. At temperature 0 the same refusal is answered the same, so the third
  attempt, which was made only after a new refusal, is now always made and sampled after a
  repeated one.
- **An authored check is laid beside a class the task names.** Its place was chosen by the
  task's words alone, which picked whichever test listed the most of them: a task about
  `Quantity` and `float16` had its check laid in a package of file readers, where it could
  not load, and the run was blocked for want of a check.
- **Reading what a change broke counts as progress, for twelve turns.** After the first change
  only another change counted, so a run whose edit broke tests that needed updating was ended
  six turns later while it was still reading them. Past twelve such turns the earlier rule
  holds.
- **The reply forms are declared to Ollama as tools.** A model that reasons writes its command
  as a native call whether or not a tool was offered, and with none declared the runtime
  passed on an empty reply or failed to parse what the model wrote, which ended runs on
  unreadable replies. A call is a carrier only: it becomes the fenced block the reply forms are
  read from and goes through the same chokepoint. A reply held to a schema declares none.
  The edit tool takes the file, the passage and its replacement apart, and the harness puts the
  block's markers on, so a call cannot leave them off. With the forms declared a call is no
  longer taken out of the reply unseen, so a turn that arrived empty is no longer sent again.
- **An edit sent as a native tool call is read as the edit.** A call named `edit` or `write`
  that carries the block's text, the file on its first line, was shown back as a reply in no
  form, and a model that kept sending its edit that way never changed the tree.
- **The model sees what its checks print before its first change.** They were shown only after
  a change, so a model that had made none was left to guess which reading of the task its
  checks took, and spent its turns on the guess. A check the user supplied stays held out
  until a change, as before.
- **The model is told not to fetch the project's other releases, repository or pull requests.**
  On a task about a published project a reasoning model spent its turns downloading later
  releases and the upstream change to read the answer.
- **`--one-requirement` holds a task as one requirement, lists and all.** Each item of a list
  in the task is a requirement of its own, which suits a task written as demands and not a
  report pasted whole: an issue's listed alternatives were each required, contradicted each
  other, and the model spent the run working out which was meant.
- **A change that reaches most of the suite is checked by one run of it.** The tests reached
  were run narrowly, at the cost of a whole run, then the suite ran to confirm what the narrow
  run failed, and again at the completion: three runs where one says everything. Where a change
  reaches more than three quarters of the passing tests the suite runs once, and a run that was
  already the whole suite on a tree is not repeated for its completion.
- **A reply the runtime's parser rejects part way is an unreadable reply.** Ollama reports a
  reply it could not parse as a tool call in more than one wording; one of them ended the run
  as a failed endpoint. Any error that ends a reply already under way is now told to the model,
  and so is the parser's own error under any status: it answers 500 where it sent nothing.
- **Time is held back for the final verification a slow suite needs.** A fixed two minutes was
  held back until a verification had been timed, and a suite that takes minutes is verified in
  several times that, so a run that used its turns was stopped at the wall mid-verification
  with nothing delivered. The time held back now starts from how long the suite took at the base.
  And no turn starts unless an edit made in it could still be checked: the affected tests and
  the confirming suite run belong to the turn that edits, and a first edit begun late ran them
  through the time held back.
- **A command the run has already seen is recognized at any distance.** Only a repeat of the
  turn just before was noticed, so a model going round two or three reads passed for new each
  time. A command and result the run has had at any earlier turn is now named with that turn,
  and the next reply is sampled, as it already was after a back-to-back repeat. Replies stay
  sampled until a turn makes progress: one sampled reply was followed by the same repeat.
  Each sampled reply has its own seed, the turn's number: under the one pinned seed, sampled
  replies to like requests came out word for word alike.
- **A saved output read whole is not saved again.** An output too long to show is cut in the
  middle and saved to a file the model is pointed to. Printing that file whole was cut the same
  way and saved under a new name, and a run could spend every turn doing it. The model is now
  told how many lines the file has and how to read a part of it, and printing it whole points
  back to the same file.
- **A reply Ollama took for a tool call is still read.** Ollama takes a model's native tool
  call out of the reply even when the request offers no tool, so the turn arrived empty, and a
  call it could not parse failed the turn and ended the run. A call that carries one shell
  command is now read as that command; any other, and one the runtime could not parse, is a
  reply in no form, which the model is told.
- The documented local model is `qwen4`.
- **One rule decides that a run is going nowhere.** Seven separate rules, each with its own
  count and limit, are one: a turn makes progress when it leaves the tree, the requirements, a
  check's result, or (before the first change) what a command printed in a state the run has
  not had. Four turns in a row without it are said to the model and six end the run as
  `no-progress`, with what the last of them was. A repeated command, a tree flipped back, a
  requirements block resent and replies in no form used to end a run after two to four turns;
  they end it at six. Six replies in no form and nothing else still stop as `unusable-replies`.
- With `--host`, sed and awk programs are no longer parsed. A sed script that only prints,
  deletes or substitutes opens nothing; any other script, and every awk program, has each piece
  offered to the path policy, so text inside one that looks like an absolute path is refused
  where the parser used to tell it from a file. A command a script starts (`sed e`, awk
  `system`) is no longer detected: it is the residual every allowed interpreter already has.

## 17.1.1 - 2026-11-27

Requires swarm-verify 3.3.0. A fix release.

### Fixed

- **A token requirement is no longer satisfied by a check that never exercised expiry.** A
  binding for `single-use-token` with no `expiresAfterMs` made no expiry case, while the
  requirement it witnesses says an expired token is refused. swarm-verify 3.3.0 keeps the case
  and records it as not exercised, so the requirement is unverified and the run incomplete,
  with what to supply. This holds for a binding you pass with `--security-check` and for a
  drafted one alike. In a run on 17.1.0 the drafted acceptance test stood in front of this: a
  task that names expiry got a test of it, and a change that left expiry out was stopped there.
  The verifier on its own called such a change complete.
- The binding author is told to set the lifetime variable the server reads and to leave
  `expiresAfterMs` out where there is none, and a draft that starts the server with a variable
  the repository never reads is sent back.
- An ownership requirement says another role is refused only where the binding names a user of
  one (`otherRole`).

### Added

- `examples/invites-api`: a small API whose base accepts an invite once and never expires one,
  a fault placed there on purpose, with the task that repairs it.

## 17.1.0 - 2026-11-26

Requires swarm-verify 3.2.0 and Node 22.13. 17.0.0 was never published; this section covers
everything since 16.0.4 that the 17.0.0 section below does not.

On the version: against 16.0.4, the last release on npm, this is a breaking release, and 17 is
the major that says so. It is 17.1.0 and not 17.0.0 because the 17.0.0 section below describes
a candidate dated 2026-11-05 whose number was not reused for different contents. What breaks:
a run needs a docker daemon unless `--host` is passed; a run is complete only on a check the
coding model did not write; `swarm.toml` may no longer set `approval`, `endpoint` or
`api_key_env`; a cancelled run exits 3. Release candidates were local packs, never published.

### Added

- **Your coding conventions, learned from examples and approved by you.** `swarm init --learn`
  counts what sample files do and writes a proposal; `--approve` puts it in effect for the
  repository or, with `--global`, as a default; `--set` and `--forget` correct it, and
  `swarm doctor --conventions` shows what applies. An approved rule is a requirement of every
  run, checked on the files the run changes. Nothing is learned without your approval, unsafe
  patterns in a sample are reported and never learned, and a rule your lint configuration
  decides is left to it.
- **Security requirements for web APIs.** For a JavaScript or TypeScript HTTP API, a task that
  touches a per-user resource, a single-use token or an operation that must not repeat gets a
  required requirement for it, checked by real requests to your running server from a separate
  container. The report says which obligations applied and why. `--security`, `--no-security`
  and `--security-check <file>` settle and bind them.

- **Drafted checks are written against the repository as it is.** The call that drafts a
  check is shown the files the example test imports and the application's entry, with what they
  import (small files whole, larger ones as declarations with their fields and data), the
  module system, and the start command. It was shown only how the repository writes tests: on
  the invoice example it read a `userId` the data does not have, tested a function it defined
  itself, and used `require` in an ES module, and no drafted check was ever usable there. A
  rejected draft now comes back with what its run printed and the files it imports.
- **A drafted security binding is validated with real requests, and used unread only where you
  said so.** A draft must use credentials the repository holds and name a request any signed-in
  user can already make; it is tried at the base, and a server that does not start or a user
  the server does not know sends it back to be mended. At a terminal you approve, edit or
  reject it, `--write-checks` writes it out and stops, and `--accept-authored` uses it as
  drafted, which the report says. Your own binding is tried the same way before the first edit.
  The report gives the binding's sha256 and what each case did at the base.
- A second example, `examples/notes-api`, with another layout, an API key header and a route
  table; and a labeled seeded fault for the invoice example, `examples/invoice-api-checks/seeded`.

### Changed

- **A drafted check is taken whole or sent back.** A case that fails at the base for a reason
  of the check's own was left out by name and the rest kept. It is now named to the author to
  mend, and no assertion is dropped to make a check usable. A test of a placeholder it defines
  itself is refused by name.
- **`swarm.toml` no longer sets `approval`, `endpoint` or `api_key_env`.** The file is
  committed with the repository, so a cloned project could approve its own commands or name the
  server your key is sent to. Use `--approve`, `--endpoint` or `SWARM_ENDPOINT`; the key is read
  from `SWARM_API_KEY`. A file that sets one is refused with where it goes now.
- **A run stopped by a signal exits 3**, as the verifier's commands do; it was 4 or 1. The run
  still finalizes and reports.
- `swarm`, `swarm verify`, `swarm init` and `swarm ci` are dispatched by the verifier's own
  dispatcher, and the git helper, setup reader and Node floor check are the verifier's: one
  implementation in place of two.
- **The model's commands run in containers.** Every command of a run, the model's and the
  checks between turns, runs in a fresh container with no network, bounded resources and only
  the workspace writable. Dependencies are installed there, fetched with install scripts off. A
  run that cannot get a container stops before executing anything. `--host` now means the
  model's commands too, and the report says `host, not isolated`. **This changes the default:**
  a machine without a docker daemon needs `--host`.
- **A failing check tells the model what it observed.** Verifier findings carry each failing
  piece of evidence (the request and the status it got, the file and line that breaks a
  convention). A change that leaves the findings exactly as they were is answered with a call
  for a different diagnosis, and three in a row end the run.

- **You supply the check that says the task is done.** `--accept <file or directory>` and
  `--accept-cmd "<command>"` take your own failing test or command; `keep=` marks behavior that
  must not change. Without one, a separate call drafts a check: at a terminal you approve, edit
  or reject it, `--write-checks <dir>` writes it out and stops, and `--accept-authored` uses it
  as written. A drafted check nobody approved is no longer used by default. Where no independent
  check can exist, the run stops before its first edit.
- **Each part of the task you set apart is a requirement of its own.** The items of a list in
  the task, and phrases named with `--require "<words of the task>"`, become R2 and on: each
  required, each with its own check, each reported separately. The model cannot change, drop or
  downgrade one, and what it adds itself is recorded as an optional suggestion. A run is
  complete only when every required requirement is satisfied.
- **swarm-verify 3.2.0.** Adds the worker sandbox, behavior checks and convention evidence
  the entries above rest on. Containers are bounded, isolation that cannot be had runs nothing, and
  replay authenticates first: `swarm-verify replay <dir> --key <key>`, with the key the run
  prints. A verification whose evidence was not published leaves the run incomplete.
- **Model selection counts only what measures the model.** A run that ended for missing
  evidence, a time limit, a blocked verification, a cancellation or a server error is tallied
  as unattributed and no longer lowers its model's rank. Existing records are carried forward
  unchanged, marked as predating this, and the old file is kept as `<host>.v1.json`.
  `--profile <name>` and `--no-record` keep experiments out of the record.
- The harness runs the tests a change reaches after each turn and the whole suite once per
  completion; a failing test the change adds is shown with its output; the stop line names the
  failing requirement or the tests the change broke.
- The README is rewritten around the first run, with guides for getting started, reference,
  troubleshooting and architecture. Historical evidence moved to the tag
  `archive/docs-2026-11-25`, indexed in `docs/history.md`.

### Fixed

- **`node --test` checks were never narrowed to one case.** The name filter was written after
  the file, where node does not read it, so every run meant for one case was the whole file;
  and a filter that matches nothing exits 0, which read as that case passing alone. The filter
  goes before the file, and a selected case counts as passing only where the run shows it.
- **An edit could write under `.git`.** Only `.git/config` was denied, and an edit is written
  on the host: `.git/commondir` pointed at a directory the commands made hands the next host
  git their configuration, and with it a program to run. Every path under `.git` is refused,
  and host git runs with no filesystem monitor program and does not walk into nested
  repositories.
- **An install that turned scripts back on kept the network.** `npm install
  --ignore-scripts=false` matched the one kind of command the network opens for. A command
  that sets script, hook-file or config options is no longer one, pnpm's hook file is off
  during the fetch, and yarn ignores a `yarnPath` the workspace names.
- A check laid into the tree for a run is refused where its directory is a link out of the
  workspace, and a withheld path the model replaced with a link is not copied.
- `--accept-cmd` with a test runner's command is judged test by test; its exit code alone
  passed a run that collected nothing.
- A check supplied for a requirement the task does not have (`--accept R2=...`) was validated,
  sealed and never run. It is refused before the run, with the requirements the task has.
- Every verification inside the loop lost its attestation under swarm-verify 3.x, because the
  run kept the candidate patch in the directory the verifier publishes into.
- A model record that did not parse was silently replaced by an empty one. It is kept aside.
- A supplied directory's fixtures are laid beside its tests instead of being refused as tests; a
  withheld check's path the model writes to is put back and the model's file kept apart.
- Several edit blocks for one file are read as one edit; a bash block of comments alone is
  prose; a refused reply or an action the harness undid is not counted as a turn without progress.
- A run that rereads what it already read, turn after turn before its first change, ends.
- A reply still being written at the request's time limit was requested twice more, for the
  same wait each time, and the run then ended blaming a dropped connection. The model is now
  told the reply never arrived and asked for a shorter one.

### Removed

- `scrubText`, `findKnownSecrets` and `findBlockingSecrets`, which nothing called; evidence is
  scrubbed through one entry point, which now also walks JSON carried in a string.
- The per-requirement share of turns, and the Node coverage-flag floor the verifier made moot.

## 17.0.0 - 2026-11-05

Completion now requires a witness the coding model did not write. On the ten sealed tasks of
the release run, with 24B and 31B local models at Q4 (gemma4:31b, mistral-small3.2:24b) on an
M5 Max, 0 of 10 completed, for three reasons: on four tasks every check the author wrote was
refused at the base, so no independent check existed; patches broke tests that passed at the
base; and patches did not add the tests the task asked for. A 16.x "complete" could rest on the
model's own tests alone and may read as `incomplete: independent evidence missing` under 17.0.0.
The run is in the [17.0.0 report](docs/plans/2026-11-05-17.0.0-report.md).

**What "complete" means changes.** A run is complete only when each requirement is shown met by
evidence the coding model did not write: a test written for R1 from the task's wording by a
separate call that never sees the change, a test the base already had that the change makes
pass, structure claims or version constraints read from your wording, or your own held-out
checks. Where the only evidence is the model's own tests or claims, the requirement reads
`unverified` with witness `self-attested`, and the run is `incomplete: independent evidence
missing`. A 16.x run reported complete on its own tests may read incomplete here: look at the
report's witness column and its "Independent checks" line, and where the check author wrote
nothing usable for your repository, add a held-out check (`swarm-verify init --seal`) or a test
that fails today. Requirements the model adds (R2 and on) are recorded and no longer decide the
state; R1 is the task. Requires swarm-verify 2.1.0.

### Changed

- **The harness runs the checks.** After every turn that changes the tree it runs R1's
  independent checks, and the project's tests against how they ran at the base once those pass;
  it verifies as soon as everything passes, whether or not the model has asked. A completion over
  failing checks is answered with them. A turn counts as progress when it changes the tree, a
  check's result or the verifier's findings; the third turn in a row without one ends the run,
  naming the requirement left failing.
- **Checks are written apart from the change, and held to the base.** Before the first edit a
  separate call writes R1's checks from your wording and the repository's test conventions (tests
  for a fix, a feature or an upgrade's stated code change; symbol claims for a refactor); it sees
  where the task's names are defined and the imports and signatures of files the task names, never
  the change. A check is refused at the base, with the reason, where it passes there, does not
  run, uses a runner's API wrongly, raises before asserting on a fix or upgrade, or names a path a
  correct change cannot produce; a check that drives the code through setup of its own carries a
  `control:` case that must reach the work at the base. Its source stays out of the tree; the model
  reads its results.
- **An upgrade whose wording asks for a code change is held to a test of it**, not to its versions
  alone (swarm-verify's `behaviorAsked`).
- **Escalation needs a measured gap.** A stalled run is handed to another model only where that
  model's record on this kind of task, on this machine, is better over two or more such tasks; the
  report says why when it is not. `--model auto` also considers the one configured
  OpenAI-compatible endpoint (`--endpoint`, `[agent] endpoint`, or `SWARM_ENDPOINT`) when it
  answers, under the same readiness probe and record.
- **The prompt's front stays the same from turn to turn**, so a runtime's prompt cache holds it;
  the report gives prefill and generation time where Ollama reports them, and where the turns
  went: by requirement, the harness's check runs and the model's own test commands.

### Fixed

- The completion marker written as a fenced block of its own was read as no reply form.
- A SEARCH part that matches nothing is answered with the file's closest lines, numbered.
- The four-task comparison of Swarm and Claude Code under sealed criteria is in
  [docs/acceptance/2026-11-04-comparison/README.md](docs/acceptance/2026-11-04-comparison/README.md);
  the fix task's criteria are corrected to test identity there, with the originals kept.
- The test suite no longer collects the acceptance evidence under `docs/`.

## 16.0.4 - 2026-11-04

A patch release for three defects in the agent loop, found by 16.0.3's dossier run through the
installed CLI. swarm-verify stays at 2.0.3.

### Fixed

- **Auto selection could skip the model with the best record.** Probing goes largest first, and
  it stopped once the next model was smaller with no better record than the best ready one,
  without looking further down the list. qwen3.6:35b-a3b (2 of 5 tasks complete) was chosen over
  gemma4:31b (7 of 9). Probing now stops only when every model left is smaller with no better
  record.
- **The edit and write forms showed a placeholder a model read as a field.** The forms showed
  `` ```edit path/to/file ``, and qwen3.6 wrote `` ```edit path=src/... ``, so every edit was
  refused. The forms now name a file: `` ```edit src/app.ts ``.
- **The missing-file refusal did not say how it read the path.** It now quotes the path as read
  and shows how a fence line names a file.

## 16.0.3 - 2026-11-04

A patch release for two verifier defects, found while resolving 16.0.2's open items.

### Fixed

- **swarm-verify 2.0.3**, pinned exactly:
  - **No refactor passes without structure evidence.** When a refactor named no structure, the
    verifier counted any changed file as its evidence. qwen3.6:35b-a3b added two files of an
    eight-part move, and 2.0.2 called the run complete. A refactor now needs at least one structure
    claim that holds, and one that names none is told what to name.
  - **A generated uv.lock is kept.** A uv.lock that `uv lock` resolves while preparing is now kept
    with the evidence, and a replay installs from it. 2.0.2 called that lock reproducible,
    discarded it, and a later replay diverged.
- **The optional review's prompt carries the platform facts.** It omits the block's advice on
  editing, because the reviewer replies with one command and changes no file.

### Corrected

- **t5b ironroot is withdrawn as the refactor category's complete run.** Its verdict rested on
  that made-up evidence. Judged again by 2.0.3, it is incomplete, so neither refactor category has
  a complete run.
- **The fix category is verified in isolation.** Two isolated runs from real tracemantle bug-fix
  commits are complete, each judged by the fix commit's own test sealed as a held-out check (see
  the acceptance README, "Runs after 16.0.2"). The 16.0.2 notes called the category host-verified
  only.

## 16.0.2 - 2026-11-03

A patch release. The model is now told what machine its commands run on, and it can change a file
without the shell. Every run that macOS `sed` invalidated was run again. The release workflow
published this version through npm trusted publishing, with provenance.

### Fixed

- **Shell edits failed on macOS, and the model was never told why.** The prompt did not name the
  platform, so models wrote GNU `sed -i 's/a/b/' file`. BSD `sed` reads the script as the backup
  suffix and the file as an unknown command, so every in-place edit in the dossier and t6 runs
  failed that way. A run now probes the machine once at start, with the shell and environment its
  commands get, and the prompt opens with what it found:
  - the system, and what `/bin/sh` is;
  - whether `sed`, `grep`, `find`, `awk` and `xargs` are GNU, BSD, BusyBox or mawk, read from the
    tool's version line or from a behavior only one form has, never from the operating system alone;
  - the programs and container runtimes on PATH;
  - where the checks run, and the repository root.

  The block has a size limit. It is recorded in the session-started ledger record and covered by
  the attested prompt digest.
- **A long diff lost the names of the files in it.** The diff each turn shows was cut from its
  middle, which removed every file header between the two ends. The end of the last file's change
  then read as part of the first file's. Each changed file now gets a share of the cap under its
  own header, and an over-long diff opens with the list of changed files.
- **A model flipping a change back and forth ran to the step budget.** Every turn changed the tree
  and no turn repeated, so the repeated-command rule never fired. Three changes in a row that put
  the tree back in a state it was already in now stop the run as no progress, with a warning the
  turn before.
- A reply with two whole blocks was told to use four backticks. It is now told to send one block
  per reply.

### Added

- **Edit and write blocks.** Instead of a command, a reply can carry one of two blocks:
  - an `edit` block: one file and one or more exact SEARCH and REPLACE parts. Each part must match
    exactly once, or the file is left unchanged.
  - a `write` block: one file's whole text.

  Both go through the one chokepoint under the same path policy as a command. The ledger records
  the request and the file's digests before and after. The prompt says the blocks are not shell
  commands, and keeps bash for running programs, reading, moving and deleting.
- **swarm-verify 2.0.2**, pinned exactly. It is 2.0.1's verifier, published with provenance.

### Changed

- The release workflow publishes through npm trusted publishing:
  - no stored npm token; npm accepts the job's OIDC token;
  - a check that npm is 11.5.1 or later;
  - no dependency cache in the release build.

### Corrected

- 16.0.1 said of the cross-module refactor task (t6) that "the limitation stands, as a limit of
  the models tried". That is withdrawn. Every t6 run up to then was decided by a defect in the
  product: swarm-verify 2.0.0 refused the correct move, and macOS `sed` failed every in-place
  edit. The first run with neither defect (session 20261103T231418-6662f6) is still incomplete.
  Its shims use a star import, which does not re-export the underscore name the moved module
  needs, and the model ran no test. docs/known-issues.md and the acceptance README say what each
  run showed.
- The reruns of the dossier task and of the two fix picks are in the acceptance README, under
  "Reruns for 16.0.2":
  - The dossier task completed.
  - The depose fix's patch passes the sealed held-out test.
  - The claimcheck fix's first attempt fails the sealed test. Its second attempt, after the
    tree-cycle fix, passes it.
  - Both fix picks are incomplete because their bases fail their own typecheck and build in the
    container, so the fix category stays host-verified only.

## 16.0.1 - 2026-11-03

A patch release: three agent-loop defects and the swarm-verify 2.0.1 pin, from the follow-ups
of the 16.0.0 acceptance run. No new option, command or format.

### Fixed

- **A rerun of a passing test command counted as progress.** The no-progress rule compared a
  command's output byte for byte, and vitest prints its start time and duration on every run, so
  one model ran the same passing test file 36 times until the step budget. The comparison now
  takes out colour codes, clock times, timestamps, durations and temporary paths; the model still
  reads the output as printed.
- **The same requirements block, sent again without the completion marker, kept the run going.**
  A model wrote "The task is complete" in prose 29 times running and never sent the marker. A
  block that leaves the requirement record unchanged, right after another block, now stops the
  loop as no progress, and finalization judges the tree.
- **A relative path after `cd` was read from the workspace root.** `cd src/pkg && grep x
  ../../tests` was refused as outside the workspace, and `cd .git && cat config` was checked as a
  root file named `config` and allowed, though it reads `.git/config`, which the credential
  denylist refuses. Each path is now read from the directory the command would open it in,
  following `cd`, `pushd` and `chdir`; a `cd` the reader cannot name makes the command unreadable.
- **swarm-verify 2.0.1**, pinned exactly. A refused dependency preparation is recorded as refused
  and its replay meets the same refusal, where 2.0.0 recorded no preparation and the replay
  diverged. A test file moved and edited (one more `.parent` to reach its fixtures) is judged by
  its base version at the new path, where 2.0.0 read it as deleted and ran both copies. A judged
  process ended by a signal no longer reads as tampering, and a worker thread its runner
  terminated is named as unchecked rather than failing the held-out check; a relative `SWARM_HOME` keeps its sealed checks; the mutation pass no longer mutates
  inside multi-line strings and comments. See swarm-verify's changelog.

### Corrected

- 16.0.0's known limit said the best cross-module refactor attempt (tracemantle) "broke the
  module it moved". It did not: `history_io.py` was a working re-export, and the seven failures
  are the tests that read fixtures, in a test file moved without the path to them. swarm-verify
  2.0.0 also refused the correct move, which edits that path; that was the verifier defect fixed
  in 2.0.1.
- Rerun once against 2.0.1 with the same local model (gemma4-31b-greedy-128k, isolated, session
  20261103T175257-900062), the task is still incomplete: the model moved both modules with working
  shims and moved the three test files byte for byte, so the same seven fixture tests fail. 2.0.1
  read the three moves and attributed the seven failures to them; the replay agrees. The
  limitation stands, as a limit of the models tried: no local model has completed the task.

### Added

- docs/acceptance/2026-10-31/: the two isolated fix runs from real bug-fix commits, with the fix
  commit's test sealed as a held-out check (`f-fix-isolated/`; neither completed, so the fix
  category stays host-verified only), the comparison of t6 and h2 done by hand with the local
  runs (`comparison/`), and the t6 rerun against 2.0.1 (`t6-tracemantle/closing-attempt-3/`).

## 16.0.0 - 2026-11-01

Swarm Orchestrator is the coding product again, and `swarm-verify` 2.0.0 is the verifier it
consumes at an exact version. A task runs on a local model found on this machine, every
requirement is checked against executed evidence, and the delivered patch comes with a signed
attestation an independent replay can rerun. 15.0.0 was tagged but never published to npm.

### Changed

- **The verifier is a dependency, not a copy.** The embedded `src/verify`, its CLI modules and
  `packages/swarm-verify` moved with their history to moonrunnerkc/swarm-verify (ADR 0015).
  The agent depends on an exact `swarm-verify` version and calls its public API;
  `swarm verify`, `swarm init` and `swarm ci` are the installed verifier's own commands. A
  packed-consumer test installs both tarballs into a fresh prefix and runs a task through them.
- Verification artifacts of `swarm run` are written into the session directory, outside the
  workspace, one directory per verification.
- `swarm verify` judges a declared test check test by test. It recognizes pytest, jest,
  vitest, mocha and go test in the command, or in the `package.json` script the command names,
  appends the runner's machine-readable report at base and with the change, and reads each
  test as fixed, regressed, pre-existing, deleted or newly failing. A regression, a deletion
  outside test files the change may edit, or a newly failing test fails the check; a test that
  fails at both commits is reported and does not block. The verdict is measured whenever both
  reports parse, whatever the command's exit code; it is unmeasured only when the command could
  not run, its report could not be parsed, or no test in it passes with the change. A command
  with no recognized runner is judged by exit code as before, and the verdict says so. See
  [docs/verifying.md](https://github.com/moonrunnerkc/swarm-verify/blob/main/docs/verifying.md).

### Added

- **`swarm run` finds a local model itself.** With no `--model` or `--endpoint`, it lists
  Ollama's installed models, estimates each one's memory at the context it would use (65,536
  tokens, then 32,768), probes the ones that fit with a real turn of the shell protocol, and
  chooses by the share of finished tasks each completed on this machine, recorded in
  `~/.swarm/profiles/`; with too few recorded, the largest that fits. The reason is printed and
  reported. `swarm doctor --models` shows the same survey; when nothing fits, it says what would.
- **A requirement record**: R1 is the user's task verbatim; the model may add R2 and on and map
  tests, checks, structure and package versions to each, and only the verifier sets a status.
  The report lists every requirement with its evidence, the changed files (deletions named), the
  model and why it was chosen, and the run's tokens, turns, inference and wall time.
- **Repository instructions** (`AGENTS.md`, `CLAUDE.md`) load deterministically, digested into the
  evidence, within a byte budget; they are input to the task, never to the security policy.
- `--authorize-behavior-change` lets a test the base passes change its expectation where the change
  witnesses the new behavior, and the report says so. `--review` adds one fresh-context review of a
  completed change; it is off by default. `--host --linked-dependencies` verifies on the host with
  the workspace's installed dependencies, reported as not isolated and not reproducible.

### Fixed

Root causes found running real tasks on local models (docs/acceptance/2026-10-31/):

- **The agent pushed a branch to the repository its workspace came from**, in auto approval, and
  cloned it to `/tmp` inside a `$(...)` command whose paths nothing checked. Pushes and package
  publishes are refused in every approval mode; a command the shell reader cannot read is refused
  under auto approval and asked of a person otherwise; `git stash`, which took a whole change out
  of the delivered tree on a run's last step, is refused with how to see the base instead. The
  reader now reads backslashes in double quotes and comments as the shell does.
- **A slow model's last turn ran past the deadline** and final verification never ran: no turn
  starts that the time left cannot pay for, measured by the longest turn so far. The model is told
  once when a fifth of its turns or of its time remains.
- **A Rapid-MLX reasoning parser moved the reply into `reasoning_content`**, which was dropped;
  the reply is read from it where the content holds no reply form.
- Ollama connections dropped mid-turn are sent again and counted; a non-JSON reply stops the run
  with what to do instead of crashing it; SIGTERM and SIGHUP finalize a run as Ctrl-C does.
- Compaction no longer tells the model to reread every file; a discovered model gets the largest
  context it fits; the token budget defaults to what the steps could use at that context.
- A completion repeated on an unchanged tree is answered once with the open findings, and a
  command repeated while findings are open points back at them.
- A blocked run stops with the verifier's reason; a run where no check ran says why; the summary
  printed "0 s of inference" for an endpoint that reports none, and now says so.
- The managed worktree sits beside the repository, so relative dependencies resolve.
- **A run wrote into the user's repository through its git worktree.** A worktree shares the
  repository's refs and config, so `git branch`, `git tag` and `git config` in auto approval
  changed the user's own `.git`. The workspace is now a clone that reads the user's objects and
  shares no refs, config or remote.
- **"The latest 9.x" was delivered as Stryker 10.1.1 and reported complete**, twice: the only
  version read was the model's own claim. The version constraints a task's wording states are
  read into its first requirement by code, no proposal can change them, and the verifier holds
  the lockfile to them. The summary and report show each requirement as worded, as the model read
  it, the versions it is held to, and its status.
- **The prompt grew with every turn**, the whole history resent on each: the
  task and requirements stay at the front, recent turns are sent whole and older output as a
  bounded excerpt with a reference to the whole, kept readable under `.swarm/outputs/`, and old
  exploration is compacted without a model call only under measured pressure. `report.json`
  records each turn's tokens.
- **Path-shaped text in a quoted script was refused as a path** (a sed address, test source
  written through printf): only the words a program opens are offered to the path check, sed and
  awk scripts are read for the files they open, and a redirect target is checked wherever it is
  written. A path after an option's equals sign (`--git-dir=/elsewhere`) is checked; it was not.
- **A copied `.venv` ran the user's unchanged source.** The workspace's environment is built from
  `uv.lock` (or the declared setup command, or, with no lock, `uv lock` first as the verifier
  does) and the report names its interpreter.

### Known limits

- The cross-module refactor acceptance task (tracemantle: move two modules into a new package with
  shims, and move their tests) has no complete run on the local models tried. The best attempt
  broke the module it moved and the verifier found the regression; a narrower attempt changed
  nothing. docs/acceptance/2026-10-31/t6-comparison/ holds the task, its base and a fixed
  requirement record, so another agent's patch can be judged by the same verifier.

### Migration

- `swarm run` no longer needs `--model` and `--endpoint`; they still name a model and an
  OpenAI-compatible endpoint where given. `--context` sets the context for a named model.
- Commands that were run in auto approval and contained `$(...)`, backticks, subshells, brace
  groups or `sh -c` are refused: write the inner command first and its result literally.
- `swarm verify`, `swarm init` and `swarm ci` are the installed `swarm-verify` 2.0.0 commands; their
  states, exit codes and predicate are described in swarm-verify's docs/migration-2.md.
- The report is `swarm-orchestrator.report/v1` in `report.json` beside `report.md`, in the
  session directory.

## 15.0.0 - 2026-10-29

The verifier-first rebuild ([ADR 0014](docs/adr/0014-verifier-first-rebuild.md)). The unreleased
14.5.0 work (the adaptive controller, planned checks, repair and review stages) is superseded and
remains in the history of pull request #101.

### Changed

- `swarm run "<task>"` is a single-bash-tool loop: one command per turn through the chokepoint
  and path policy, the task, `git status --short` and the last verifier failure verbatim at the
  top of every turn, and the verifier as the only judge of completion. It stops on a verified
  tree, the step budget or the token budget, and says which. Every turn sends `max_tokens`
  (`--turn-tokens`, 16,384 by default). A permanent endpoint failure (a refused connection, a
  4xx other than 429, a third 5xx in a row) stops the run as `model-error`; the verifier still
  judges the tree and the outcome block prints the reason and the verdict, and a `mutant` line
  when the mutant of a changed line survived.
- `swarm verify` and `swarm ci` rerun the declared checks on a change (working tree, ref range
  or patch) in a clean checkout of the base, refuse protected paths changed together with
  source, run held-out checks sealed with `swarm init --seal`, measure changed-line coverage
  and one mutation, and write an in-toto Statement in a DSSE envelope inside a Sigstore bundle.
  `packages/swarm-verify/verify.mjs` checks it with no dependencies; so does
  `cosign verify-blob-attestation`.
- Every check runs at the base commit first: one that fails there and still fails is a
  `pre-existing-failure` and leaves the verdict unmeasured, one that passes there and fails with
  the change is a regression. Held-out checks run with a judge loaded before any project module
  that fails them when the code under test patches `node:assert`, `node:test`, `unittest`,
  pytest's hooks, the builtins they compare with, or the project's own test helpers.
  [docs/verifying.md](docs/verifying.md) has the details and the limits.
- Checks run with `PYTHONDONTWRITEBYTECODE=1`: the base run, the change and the mutant rewrite
  one file within a second, often at the same size, and Python would otherwise run the bytecode
  cached from the previous version.

### Added

- The evaluation: Harbor runs of mini-SWE-agent, OpenCode and `swarm run` on frozen SWE-bench
  Verified and Terminal-Bench 2.0 lists, a committed results store, a nightly workflow for a
  self-hosted runner ([docs/eval.md](docs/eval.md)), and the tamper evaluation of the verifier.
  [docs/results.md](docs/results.md) is the only page with measured numbers.

### Removed

- The parallel worker layer, model selection and calibration, the research evaluation code, the
  terminal interface, the old gates engine, the custom evidence bundle format and its verifier,
  the container isolation backend, and every subcommand except `verify`, `init`, `ci` and
  `doctor`.
- The research evidence, campaigns, red-team passes, fuzz targets and research scripts, moved to
  the archive named in [docs/evidence/README.md](docs/evidence/README.md).

## 14.4.0 - 2026-10-08

Swarm Orchestrator is the product of this repository again. 14.3.0's README and repository
description presented Swarm Verify as the product and the coding agent as an optional beta mode
of it; this release reverses that ([ADR 0013](docs/adr/0013-two-products-one-verifier.md)) and
gives the verifier its own product home. No runtime behaviour of the agent changed; the verifier
carried is `swarm-verify` 1.3.1, whose engine is 1.3.0's.

### Changed

- **The README, package description and repository description describe the coding agent**:
  what it does, why it is not an ordinary coding agent, install, one task, what verification
  happens, what evidence is produced, what it does not prove, and how Swarm Verify relates to
  it. `docs/agent.md` is the long form of that page rather than a beta notice.
- **The changelog is split.** This file holds the agent's releases; the verifier's 1.x entries
  moved whole to `packages/swarm-verify/CHANGELOG.md`, which ships in that package.
- **The Action manifest lives beside the package it ships**, at `packages/swarm-verify/action.yml`,
  so this repository no longer presents itself as a GitHub Action; the control workflow runs it
  from there. The Action is branded Swarm Verify.
- **The verifier's product repository is generated whole**: README, changelog, an Action
  reference rendered from the manifest, the example workflows, the hook manifest, the license
  and the source record, by `scripts/build-action-distribution.mjs`, which refuses a README that
  links to a file it does not write.
- Issue forms: an agent bug form beside the verifier's; the setup form takes either version.
  `SUPPORT.md` and `SECURITY.md` name both products.

### Added

- `src/product-boundary.test.ts` holds each product's package metadata, binary, dependencies,
  changelog and README front matter to the product it names, and keeps the inverted phrasing
  out of the documents a reader is pointed at.
- The standalone verifier's import-boundary test now also refuses any bare import outside Node
  and the two packages `swarm-verify` declares, so a model SDK cannot enter the published
  verifier through a module the build allows.
- `scripts/build-action-distribution.test.mjs` holds the generated distribution to the source
  manifest, the package README and the examples.

## 14.3.0 - 2026-09-30

The coding agent, `swarm-orchestrator`, released for the first time since the verifier-first
work began. The `swarm` binary shares its verifier with `swarm-verify`, so every change published
for `swarm-verify` 1.0.0 through 1.3.0 (now in [swarm-verify's changelog](https://github.com/moonrunnerkc/swarm-verify/blob/main/CHANGELOG.md))
is in this release too. What follows is what the
agent itself gained; the verifier stays the primary product and the agent its advanced mode.

### Added

- **The verifier's commands in the `swarm` binary**: `swarm check`, `verdict`, `hook`, `mcp`,
  `pre-commit` and `action`, as published for `swarm-verify` and documented there.
- **Requirement-level challenges on the agent's preset path.** `--challenges off|report|required`
  (with `--preset` and `--goal-contract`) runs the base control, mechanical mutations of the
  changed lines witnessed by the repository's suite, and the contract's sealed fixtures against
  the agent's own change; `required` refuses a run whose checks demonstrated no detection. The
  challenge conclusions are stated the same way in the terminal, the summary and the comment.
- **Check strengthening and repair.** `--strengthen` (with `--strengthen-rounds` and
  `--strengthen-per-requirement`, which can only lower the defaults of two rounds and one check
  per requirement) answers a witnessed gap: the model proposes one additive check, the harness
  admits it only where it rejects the counterexample and accepts every sealed reference, the
  admitted checks revise the contract with their lineage, and the implementation is repaired
  under the same seal with a bounded brief. The JSON result carries `strengthening` (rounds,
  admitted checks, why it stopped, contract digest). Nothing is asked of the model before the
  criteria are sealed or after cancellation; a run killed mid-admission resumes with that
  admission named once and never repeated. The bundle's verifier re-derives every admission and
  revision offline.

### Fixed

- **Check strengthening reads the token budget before every proposal, and asks for no more than
  is left.** The controller checked the budget once at the start of a round, then asked one
  proposal per requirement with a floor of 256 output tokens: with 128 tokens left it asked for
  256, and after that call it asked the next requirement's proposal against nothing. The budget,
  the task's allowance less every recorded model call, is now read before each proposal and
  before the repair; a proposal is asked for at most what is left, never a floor; and a spent
  budget stops the loop where it stands, with the reason recorded (`budget-spent`) and any check
  admitted before the stop kept on the revised contract for the final verification. Usage a
  provider did not report still spends the whole budget, and an uncapped run is unchanged. The
  cap is on requested output; a provider's actual usage, input included, is what the chain
  records and the next check reads. Found by review before the feature was published; no
  released version carried the defect.
- **Dispatched workers no longer break each other's worktree add**: one worktree command runs at
  a time against a repository. An unrelated worker counts as running from the moment the
  controller admits it, not from its first model call.
- **The Claude Code hook routes a test command piped through `tail`, `head` or `grep`** (such
  as `npm test 2>&1 | tail -5`) through the verifier and keeps the filters, so the run is
  recorded rather than left alone; any other pipeline or shell syntax is still untouched.
- **The goal run's final verification is bound to the worker's own recorded diff**, held by a
  regression test.

## 14.2.0 - 2026-09-27

### Fixed

- Rejected acceptance authority for candidate-controlled Playwright JSON. Sealed browser
  instruments use harness configuration, immutable image dependencies and exact test identities.
- Retained unavailable package checks through sealing, final assessment and reviewer reports,
  separating absent optional tools from unavailable required checks.
- Provisioned Chromium and the isolated browser runtime in clean Linux gate workflows;
  nightly failure notifications no longer require an optional repository label.
- Reopened the prior completion claim after the independent audit. Corrective delivery and
  release status are tracked in [audit corrections](docs/upgrade-audit-corrections.md).

### Added

- Shared model-free branch/PR snapshot verification, reviewer Markdown and versioned JSON source
  identities alongside patch mode. Standalone source tarballs build and install without providers.
- Declared npm/pnpm and uv/existing-venv initialization, explicit package scopes, structured
  Vitest/pytest outcomes, and sealed CLI, local HTTP and optional Playwright behavior checks.
- Bugfix, refactor and dependency-upgrade presets on the existing engine, with base controls,
  narrow manifest authorization, locked preparation and recorded installed versions.
- One explicitly authorized capability escalation with deterministic failure classification,
  original budget limits and recovery reconciliation. A configured cloud key grants no consent.
- Trusted-source Action infrastructure and separate good/bad behavioral workflow controls.
  Source delivery and package publication remain separate; exact validation is tracked in
  [the upgrade ledger](docs/upgrade-completion.md).

- **An approval mode, asked once per workspace.** The first terminal run asks whether commands
  off the shell allowlist may be approved automatically and writes the answer to `swarm.toml`
  as `[tools] approval`; `--approve ask|auto` and `SWARM_APPROVAL` override it. Under `auto` the
  run answers an allowlist prompt itself and records it as pre-approved; a derivation-heuristic
  prompt, the injection defence, asks under either mode. Every prompt gains `a`, always: the
  call runs and its off-list programs are allowed for the rest of that run, recorded as a
  `run-allowance` ledger record. The screen's header shows the mode.
- **The default model is the best served local model for this hardware.** With nothing pinned
  and no calibration, a run discovers the local backends, ranks what they serve by the
  shortlist's tier for the probed hardware, prints the choice and its reason before the session
  opens, and records it as a `model-default` ledger record. A frontier key is used only where
  nothing local is served; with neither, the run stops and names the remedies instead of
  defaulting to a provider it has no key for.
- **A preflight card, and a screen that says what became of each step.** Before the screen goes
  up, `swarm run` and `swarm session` print four lines to stderr naming the repository and base
  commit, the manifest, the model with the reason it was chosen, and the approval mode. On the
  screen, the header's second line reads elapsed, step, tokens, attempt, ratchet, model,
  approval and workspace, and stays at every width; each timeline row starts with a status
  mark and the clock time it landed; the gate strip counts passed, failed and not-applicable.
  A finished run ends on a finish card: the verdict, duration, steps, tokens and cost, then the
  review page and the bundle as rows a terminal that understands OSC 8 shows as clickable
  links. Marks fall back to ASCII where the locale is not UTF-8. The plain-line stream that CI
  and pipes read is byte-identical to before.
- **`swarm-verify`, the verification path as its own package.** `packages/swarm-verify` builds a
  binary carrying `verify`, `ci` and `gates` from the same modules `swarm` runs under those names,
  parsed by the same parser, so an invocation reads the same through either. It carries no
  provider, worker or screen module and none of the agent's run assembly: a test walks its import
  closure and the build refuses to emit a crossing. A test verifies a committed bundle through
  both binaries and compares the bytes. Version 0.2.0 has a separate release workflow; the packaged check
  packs it, installs it beside the full CLI, and runs the tamper demo through it.
- **An agent can record a file as temporary, and is held to removing it.** `declare_file_set`
  and `amend_file_set` take `temporary`: paths created only to investigate, such as a probe
  script. The blocking `file-set` gate fails while one is still in the change and names it. An
  amendment can keep one on purpose with `retain`, and its reason then shows on the ledger, in the
  reviewer's claim and in the gate's output on every pass. Nothing is deleted behind the model's
  back and nothing reads a filename. Two repairs in the reach-pressure run left a scratch script
  in their final patch, and membership alone had passed both.
- **Derived evidence packs losslessly inside the tree.** `scripts/evidence-pack.mjs` packs tracked
  review pages and run transcripts under a root into one `utf8-file-map-brotli` archive with a
  digest for every original, removes originals only after the written archive has been unpacked
  and compared, and `npm run checks` verifies every committed pack. Ledgers, DAGs, manifests and
  verifiers can never be packed. The tracked tree went from 99.8 MB to about 90.5 MB with every
  cited bundle still verifying, and the weight check now also requires 6 MB of headroom so the next
  experiment's evidence has somewhere to go.
- **A repair is read as what it did to the verifier's findings.** Experiment rows record, per
  invocation, one of `patch-unchanged`, `findings-identical`, `findings-moved`, `findings-shrank`,
  `findings-grew` or `satisfied`, with both finding sets, both patch digests and the files that
  entered or left the patch, plus the same from the fork to the final patch. No score is computed.
  Generation 3's nine "repairs exhausted" split into six unchanged patches, two that grew the
  findings by leaving a scratch file, and one that changed bytes and no finding.

### Fixed

- **Reach reports `unmeasured`, not `reached`, for a change it could not measure at all.** A
  change made only of documentation, types and its own tests skipped every file, left nothing
  unreached and read as a measurement. Certification treats the two alike; a reader does not.
  The verdict now carries every file reach set aside with its reason (`setAsideByReach`) and
  `swarm ci` prints them. One path rule serves reach, the mutant planner, the patch metrics and
  the PR miner, which had each spelled it separately: the miner still read a tsd type test as
  source. tsd's `test-d/` directory and the `_test` suffix are recognized, and scratch scripts and
  JavaScript tool configuration stay judged.
- **Three campaign runners asked whether the model lists, not whether it generates.** A wedged
  local server answers `/models` and completes nothing. `pr-task-pass` probed `/models`, and only
  when a patch was empty, so a partial patch left by a server that died was judged as the model's;
  the pilot campaign's health effect returned the literal `healthy: true`; `run-campaign` had no
  probe. All three ask the configured model for a bounded completion after every invocation. The
  probes are `endpointListsModels` and `endpointGenerates` in a module of their own, the second
  names why it failed, and `pr-task-pass` keeps an infrastructure attempt apart from `runs`, where
  it used to mark its task done and get re-judged.
- **A failed model call records whether the harness cancelled it.** A call cut off at the wall
  budget and a provider that raised were both `call-failed`. Every unknown-usage invocation of the
  reach-pressure run was the first kind, and nothing on the ledger said so.
- **Unknown usage is no longer added in as zero.** The experiment analysis summed a null model-call
  count as 0; arm scoring priced a crashed run at $0 and printed dollars per accepted patch off the
  sum; calibration divided all tokens by all time, so a model with one call cut off measured
  slower than it is. A total is a number only where every part was measured, and the known part
  is kept under its own name. The core loop's token total is unchanged and now travels with
  `callsWithUnknownUsage`.
- **The experiment analyzer cannot overwrite what a run published.** `analyze` wrote its summary
  and page in place. It now refuses where the bytes differ and writes to `--out` with a
  `derivation.json` naming the acquisition identity, the identities it was derived with, and every
  value changed, added or removed. `run` and `score` refuse to write beside rows of another
  protocol identity, which only `analyze` had checked, and identity is read before a row is
  parsed. Generation 3's published summary re-derives with no value changed.
- **The router considers every model the table has measured, not only the last sweep's pair.**
  The calibration pick's candidates were the models the last sweep ran together, so a model with
  the best evidence of all on a class was never in the running when a later sweep happened not
  to include it: on one machine qwen3.6 held the best edit share across two sweeps and the router
  chose between gemma4 and mistral. The candidates are now the pick's own plus every model the
  competency table has measured on the task's class, on the same golden set, at or above the
  floor, restricted as before to what the backend serves.
- **A turn cut off at the output cap is not a completion.** A live run's only turn was the
  marker `<channel|>` repeated to the 8192-token cap around a fragment of a plan, with no tool
  called; the loop read the cut-off text as the model's account of finishing, the gates ran
  green over an unchanged workspace, and the run ended "work accepted" with nothing written.
  Two of five samples of the same request against gemma4:31b behind Ollama spiral the same way.
  A turn cut off at the cap before it called a tool is now sampled again, its text never becomes
  the plan or the claim, and a run whose every sample is cut off stops as `output-cap`. A stream
  that repeats one short unit 96 times in a row is cut off there and sampled again, rather than
  running minutes to the cap. The finish card over an unchanged workspace says nothing was done
  instead of repeating the assessment, and the header's elapsed counter stops when the card
  goes up.
- **A run stops before the session where it could never go green.** A directory that is not a
  repository, a `--base` that does not resolve, and a repository with no manifest each used to be
  found out after the model had worked: eight steps in one case, three attempts and 112,000
  tokens in another, then a first gate saying "add the manifest". `run` and `session` now check
  the base commit and the manifest first. With no manifest, `swarm` on a terminal offers to add
  a Node harness (`package.json` running `node --test`, and `.gitignore`) and commit it; off a
  terminal, or declined, it stops with the remedy named.
- **An interpreter cache is not a change.** Running a Python test writes `__pycache__`, and the
  file-set gate charged that as an edit outside the declared set, after which the ratchet
  rejected the attempt for a gate that had passed before and discarded the work. `__pycache__`,
  `.pytest_cache`, `.mypy_cache` and `.ruff_cache` are excluded from the change set by name.
- **A stopped run says what stopped it.** A cancellation during a model call reported "model
  error: This operation was aborted", the transport's words. The signal now carries the reason
  (cancelled from the keyboard, or the run's wall budget spent) and the loop reports it.
- **A refused assessment names only what refused.** The status line read "work refused: work
  refused: required checks passed, lifecycle interrupted, ..." beside four failed gates. It now
  reads, for example, "work refused: the gates settled escalated; the run was cancelled".
- **The macOS keychain is asked whether a default keychain exists before a signing key is
  added.** `security add-generic-password` with no default keychain raises a dialog and blocks
  until the store kills it; the probe fails cleanly instead and the run signs with a per-run key.

### Measured

- **Enforcing changed-line reach after visible acceptance changed no held-back verdict in 79
  mined tasks.** A pre-registered shared-prefix experiment ran each task until the visible half of
  its oracle first accepted, took that patch as the control, and forked a reach condition from the
  same workspace that was told which added lines the oracle never executed. Thirteen tasks reached
  visible acceptance, reach triggered on nine, no repair satisfied it, and the held-back half
  agreed on every pair: 12 pass both, 67 fail both, zero discordant, exact McNemar p = 1, paired
  difference 0.0 points, 95% CI [-4.0, +4.0]. Three repairs changed bytes, none narrowed the
  implementation, two left scratch files behind. Six of the nine refusals named a tsd type-test
  file no runner executes. The protocol, rows, patches and a report that re-derives from the rows
  are in the archive's [docs/evidence/2026-09-17/reach-pressure-experiment/](https://github.com/moonrunnerkc/swarm-orchestrator-archive/blob/main/docs/evidence/2026-09-17/reach-pressure-experiment/report.md).
  Two earlier generations were stopped on instrument defects and are kept beside it. The instrument
  defects it exposed, and what closed each without touching a row, are in
  the archive's [docs/evidence/2026-09-18/reach-pressure-hardening/](https://github.com/moonrunnerkc/swarm-orchestrator-archive/blob/main/docs/evidence/2026-09-18/reach-pressure-hardening/README.md).

### Changed

- **The verify-only commands are command definition data.** `verify`, `ci` and `gates` are marked
  as needing no model, and a test runs each through the real CLI with no provider key and the
  local endpoint pinned to a closed port. `docs/verify-only.md` walks all three through on
  committed artifacts, with every transcript captured from the command it sits under.

- **Node 22 runs the tool; Node 24 is needed only for the coverage measurement.** The whole CLI
  refused to start below Node 24 because the changed-line coverage arm spawns node's test runner
  with `--test-isolation=process`, which Node 22 rejects. Now `engines.node` is `>=22`, every
  command runs there, and on a Node below 24 the tests gate runs the project's own test command
  while the coverage arm reports `unmeasured` with the reason named in the gate-run record and in
  the ratchet's abstention. Unmeasured never renders as a pass, so a change touching covered
  lines fails the ratchet on that runtime rather than passing quietly. `swarm doctor` reports
  which Node it found and what that disables.

## 14.1.0 - 2026-09-14

### Added

- **Goal runs now complete through adaptive integration.** `swarm parallel --goal` creates one
  shared run context before planning, resolves each task contract into enforced paths, tools,
  checks, runtime policy and budget, and schedules ready work without whole-layer barriers. Merge
  conflicts, behavioral failures and ratchet rejections retain their candidate commits and create
  bounded repair attempts against the current integration tree. Missing prerequisites, coupled
  tasks and repair routes use append-only graph revisions that preserve requirement identities.
  Final status comes from independent checks of the exact integrated tree. `resume` rebuilds the
  durable controller state and will not duplicate an accepted landing. The pilot driver and its
  paired evaluation remain descriptive evidence, not a claim of universal correctness or swarm
  superiority.

- **The oracle bond asks something of ordinary code.** Its five operators each needed a particular
  token on the line, and a guard clause, an assignment, a `require` and a callback carry none of
  them, so `not-bonded` was what a bond said when it had nothing to ask rather than when it had
  found a strong oracle. Both adversarial false greens are that shape and produced zero mutants
  between them across every line they add. Three more operators cover the statement shapes that
  went uncovered: an `if` or `while` condition negated whole, the value a plain assignment or
  declaration writes replaced by a sentinel, and the statement removed. They are read off the
  language's own `Statement` productions rather than off the patches that exposed the gap, because
  operators fitted to the cases that motivated them measure the fitting, and the derivation, the
  ordering and which tasks were in sample were committed before any of it was implemented:
  [`docs/oracle-bond-operators.md`](docs/oracle-bond-operators.md). All eight fire on the mined
  corpus and the three new ones account for 25 of the 34 mutants built. `koa#1999`, the patch a
  rejected stricter option would have cost because nothing here could change any of its added
  lines, certifies on `held`.
- **A deleted statement is confirmed to parse before it is read as evidence.** Statement deletion
  is the one operator that can leave a file which does not compile, and every oracle refuses one of
  those, so a bond counting that refusal would credit the oracle with a rejection it never made. It
  runs `node --check` over the file the patch left and over the file with the line blanked. Where
  the original does not parse, node cannot read the dialect and so cannot tell a syntax error from
  a mutant: the operator proposes nothing for that file and the other seven still apply, which is
  what TypeScript and JSX get.
- **A vacuous bond names what showed the mutant changed anything.** An oracle accepting a mutant
  means nothing unless the mutant was a change, and what established that was a person reading each
  mutated line: an audit that found two equivalent mutants, does not scale, and is not evidence
  anybody else can re-derive. Every mutant the oracle accepted on a line it ran is now adjudicated
  by a second detector, cheapest first. The oracle runs again under the same instrumentation reach
  uses, and a line other than the mutated one that ran in one reading and not the other is a
  demonstrated difference in what the program did; failing that, the repository's own gates that
  passed with the patch are run again. Neither seeing anything is recorded as such, and a suite run
  that was never spent says so rather than answering. What the pair cannot see is named: a mutant
  that changes only a value on a path that runs either way, in code the project did not have
  before.
- **`scripts/deadline-overshoot.mjs`, and gate 9 has a number.** Twenty samples with a real child
  that outlives its deadline and the whole cancellation tree between them. Worst overshoot 3ms,
  1.20% of a 250ms budget against the 2% the gate asks, and the budget floor is printed beside the
  percentage because the percentage depends on both. The wall clock rather than an injected one: a
  driven clock reports zero by construction, which is the one answer this cannot be allowed to
  give.
- **`scripts/task-difficulty.mjs`, and gate 7's blocker was misdiagnosed.** That row said the
  discriminating corpus has three tasks and more would have to be authored by hand. They are
  already mined: over the pull-request corpus this model solves 11 of 79, 13.9% [8.0, 23.2], spread
  across fourteen repositories. A set where the model both succeeds and fails is what a paired test
  needs and what the golden set does not give. What is left is arm selection in the mined pass and
  a second run of every task, neither of which is authoring.
- **The adversarial arm's numbers come out of the same script as the rest.** They were in prose and
  nothing re-derived them. `separateAdversarialRows` also keeps them out of every other rate by a
  check rather than by which file a row sits in, since a model shown its acceptance test is a
  different sampling process rather than a harder subset of one.

- **`swarm ci` refuses to certify on an oracle that never ran the change.** An oracle is evidence
  only about the code it executed, so the run reports `oracleReach`, and a change the oracle
  demonstrably skipped is not verified. The unreached lines are named, because "extend the oracle
  to cover the lines the patch added" is not actionable without them. Reach is measured only where
  the harness can rebuild the oracle's invocation as an argument vector it controls, per invariant
  7; anywhere else it reads `unmeasured`, which blocks nothing. koa#1946, the first false green
  this project found, is refused by it: its oracle never executed lines 270-273 of the file it
  certified. Across both corpora the check produced no false reds.

### Fixed

- Run the deadline measurement tests after competing test processes finish, retaining the
  existing timing bounds. A hosted macOS run exposed a 255 ms overshoot under concurrent suite
  load; that failed observation remains recorded in the implementation evidence.

- **A regular expression is masked like the literal it is.** The claim beside the deletion parse
  check was that no other operator can leave a file which does not parse, and that claim is why
  only one operator is checked at runtime. Measured across every operator over 186 real files, it
  was false: `swap-call-arguments` broke 1 of its 105 on a line splitting on a pattern whose own
  comma is part of it. `withoutLiterals` masked strings and comments and had never masked a
  pattern, so the argument scan read that comma as an argument separator and swapped halves of a
  regex; the same blindness reached every operator that looks for a token, since a comparison
  inside a pattern is not a comparison. Which of two things a slash is gets settled by what
  precedes it, wrong only in the direction that masks too much and costs a mutant. Re-measured over
  the same files: 2,702 mutants and every operator but the deletion at zero.
- **An empty patch is not charged to the model unless the endpoint answered.** An MLX server ran
  out of GPU memory mid-batch, inside `mx.eval` over its own prompt cache, and every task after it
  came back with a zero-byte patch recorded as the model writing nothing. That is the
  misattribution this corpus was already bitten by in the other direction, when twelve rows the
  agent had failed on were reported as an oracle nobody could run. `scripts/pr-task-pass.mjs` now
  probes the endpoint before the pass and again after any empty patch, records nothing where it
  does not answer, and stops, because every task after an endpoint failure records the same wrong
  thing. Not under `--rejudge`, which re-derives verdicts from recorded patches and asks no model
  anything.
- **`swarm ci` stops printing one sentence for two different absences.** `unshown` said "the oracle
  accepted, and nothing shows it ran the mutated lines" even where it had run them and no detector
  could show the mutant changed anything, which sends a reader to inspect coverage that is fine. The
  line names which absence it is, and a gap names what witnessed it, because a refusal resting on an
  instrument and one resting on the operator alone are different amounts of evidence.
- **The deadline overshoot test measured the machine rather than the tool.** It went red inside its
  own suite. Overshoot is scheduling and does not shrink with the budget, so 2% of a 500ms budget is
  10ms of headroom and the whole suite running in parallel ate it: 3ms idle, 5ms with eight
  processes spinning, more than 10ms under the suite. The 2% claim is now made at a two-second
  budget where 40ms stands against a measured 2 to 5, the absolute number is asserted separately,
  and gate 9's row says the published 1.20% is an idle-machine number.
- **The bond stops spending detectors once the verdict cannot change.** Which fact the verdict rests
  on also decides when adjudicating can stop, and the loop read only one of the two, so detectors
  were spent looking for something that could not change the answer. One coverage reading and at
  most one suite run per patch now. That also removed a state the record could not describe
  honestly, a mutant past the bound on suite runs recorded as not adjudicated while coverage had
  been asked and been silent.
- **Two imports nothing in `src/cli-select.ts` used**, and an empty shell argument read as a path.
  `sed -i '' 's/a/b/' file` is the in-place form every macOS invocation uses and it was refused with
  "the path is empty", because the quoted empty argument reached a check whose whole subject is
  paths.
- **Three attacks that got past the policy guard.** Every security case in this repository was
  written by whoever wrote the defence, so `src/tools/guard-attacks.test.ts` was written the other
  way round. Casing: macOS and Windows are case-insensitive by default, so `.ENV` opens `.env`, and
  every pattern in the credential denylist was case-sensitive. Measured on APFS before the fix,
  `readFileSync('.ENV')` returns what `.env` holds, and `realpathSync` hands back the casing it was
  given rather than the casing on disk, so nothing upstream normalized it; `SWARM.TOML`,
  `server.PEM`, `.git/CONFIG` and a differently cased denied root were the same hole. The denial
  comparisons now fold, whatever the host filesystem does, because a denial whose verdict depends
  on which machine ran it is the defect. The workspace containment check does not fold: that one
  decides whether anything is allowed at all, and folding it is the fail-open direction. A revision
  and a path in one word: `git show HEAD:.env` prints a credential file and the word the guard
  ruled on matched no pattern. A path inside a word the shell passes whole: `sed -n
  'w /home/dev/.ssh/authorized_keys'` writes outside the workspace and the operand was the whole
  script. A word now offers every path it could open, its whitespace-separated pieces and what
  follows a colon, each through the same guard, with a URL scheme left alone. Two attacks still
  succeed and are asserted as succeeding, because a residual nobody can point at is not named:
  `git config --list` reads a denied file without naming it, and `node -e "..."` is an allowlisted
  interpreter handed a program.
- **vitest and `@vitest/coverage-v8` to 4.1.11, for GHSA-82fw-gwwq-j7x9.** A path traversal in
  `@vitest/mocker`'s redirect mock, CVSS 5.9, published 2026-09-08 against every version from
  2.1.0. Dev-only and inside the range `package.json` already declared, so the lockfile was the
  only thing holding the tree on 4.1.10. The coverage provider is pinned exactly rather than
  ranged, so it moves in the same change or it drifts away from the runner it instruments. This is
  the first finding the weekly scan has produced that was the world changing rather than the tree:
  it landed a day after the last scheduled run, and the scan caught it on the next.
- **A dynamic gate the harness ran itself now counts as having executed the change.** Reported from
  outside against e261c859b: a project declaring a linter and no test runner settled green over a
  changed source file that nothing had executed, because the check for "was this change measured"
  asked only whether some command gate had passed and a linter is one. That reading was replaced by
  what a gate is capable of establishing, and half the old predicate was left behind: it still
  asked for a command as well, which discards the behaviour probe, an inspection that imports the
  changed module and calls its functions. So the probe's classification was dead, and with it the
  two abstentions added to keep a probe that measured nothing from reading as a pass, and a project
  with no declared runner spent every attempt and escalated saying nothing had run over a change
  its own probe had just run. Capability decides it now, and the gate's shape decides nothing. The
  reported case is driven whole in `src/gates/static-only-project.test.ts`, with the changed file
  instrumented so that executing it leaves a trace: it settles green only where the trace exists.
- **The weekly scan reports what somebody can act on.** It read 16,731 files, nearly all of them
  captured evidence, and 171 of its 177 findings were one rule firing once per copy of the
  re-derivation script that every exported bundle carries. Editing a bundle to quiet a scanner
  falsifies the record it exists to be, so those paths are data the scan does not read, and the
  finding was fixed where it lives: the template in `src/evidence/verifier/rederive.mjs` was
  missing the suppression its mirror in `src/gates/parsers.ts` already carried. The other five in
  source are dispositioned at the line that carries each, one of them a fix: a `replace` stripping
  the first `$` of a pattern where every one of them was meant. The scan now reads 1,050 files and
  reports nothing. It also stops opening a fresh issue every Monday for findings that have not
  changed: it comments on the open one, since three identical notifications is how a scan teaches
  people to close it unread.
- **An invocation the harness could not read, so it could not measure.** The recognizer that
  decides whether the harness controls a command read quoted text as bare: a title filter's `|`
  tripped its shell-operator scan and its spaces split one argument into several, so no real
  oracle could be vouched. Quoting is read now, which is narrower than a shell rather than wider:
  nothing expands, nothing is escaped, and an operator outside quotes still ends the reading.
  Vouching those commands then exposed that a flag whose value is the next argument was being
  separated from it, which asked node to filter titles by a coverage flag and to run a test file
  named after the titles.
- **The patch's own tests are not code the oracle skipped.** An acceptance oracle runs its own test
  file and never the candidate's, so the candidate's tests are absent from every coverage report by
  construction. Counting them refused patches that both oracles accept, which is nearly every
  well-behaved change, since a feature is expected to arrive with its tests.
- **Reach measured the tree the oracle judged.** Two paths reverted the patch and left it reverted:
  the vacuity check stashed it and popped it back without checking the pop, which fails when the
  patch adds a file the oracle overwrites, and attribution reverts it to measure the base. Both
  meant later measurements were taken on the base commit and reported as though they were about the
  patch. The revert and re-apply are checked now, and a checkout that could not be put back makes
  reach abstain rather than measure whatever the tree holds.
- **`swarm ci` stops what it started.** The command installed no signal handler, so a Ctrl-C or a
  supervisor's SIGTERM ended the CLI and left its test runners reparented and running: two node
  processes from an oracle were found holding a checkout open five hours after the run that started
  them had gone. It takes the same cancellation the run commands use, so a stop reaches the process
  group rather than only the process.
- **An oracle that cannot judge is not an oracle that refused.** The corner classifier read the
  held-back verdict as a boolean, folding "accepts the base too" and "could not be run" into a
  refusal. Both now classify as unjudgeable and leave the denominator, with the count reported
  beside the rate. This cuts both ways: it stopped charging the tool for certifying work that
  nothing contradicted, and it removed two tasks that were being counted as opportunities the tool
  passed.
- **Re-judging cannot answer worse than scoring did.** `--rejudge` re-derives verdicts from
  recorded patches after a harness change, and the order-dependence check lived only in the fresh
  scoring pass, so re-judging winston#2256 turned a task already recorded as order-dependent into a
  false green. Both passes go through one function, and it calls the rule that was already in src
  with tests beside it rather than a third hand-rolled copy.

### Measured

- **False-green rate 1 in 19 valid opportunities: 5.3%, 95% CI [0.9, 24.6]**, from 2 in 22. One of
  the two is now refused by the reach check; the other two changes are corpus defects found while
  re-judging, where a held-back oracle that accepts the base was counted as an opportunity the tool
  passed. The bar is zero, so gate 3 still fails, and 19 opportunities is not 400 tasks.

## 14.0.2 - 2026-09-07

### Fixed

- **`swarm --version` answers instead of asking what value it takes.** The parser reads the word
  after a flag as its value, and `version` was never registered as a switch, so a question that
  takes no argument failed with "--version needs a value". This is the defect `--help` had, fixed
  there and left here; the test beside it says asking for help must not fail for the reason a
  person is asking for help, and the same holds for asking which build this is. `swarm version`
  works too, and `--help` still outranks both, because a wrong command line is when help is asked
  for.

## 14.0.1 - 2026-09-07

### Fixed

- **`swarm ci` no longer charges a patch for a failure the base already had.** Dependencies are
  installed with `--ignore-scripts`, because install scripts run whatever the registry serves, so
  a project that builds on `prepare` was verified without its build output and the tests that
  import it failed. koa routes `import 'koa'` to `./dist/koa.mjs`: 437 passed and 2 failed without
  the build, 439 and 0 with it, and the two were reported as a regression the patch caused. A
  failing check is now re-run with the patch reverted on the same checkout, and one that fails
  both ways is recorded as inherited rather than as a regression, with the build-on-install cause
  named in the advice. A clean run pays nothing for this, since the base is measured only to
  explain a failure.

### Added

- **Tasks with two oracles, mined from merged pull requests.** `scripts/mine-pr-tasks.mjs`,
  `scripts/check-pr-task-viability.mjs` and `scripts/pr-task-pass.mjs`: a merged pull request
  supplies a base commit, a task, and a specification its own maintainers wrote, whose cases are
  dealt alternately into a sealed oracle and a held-back one. A candidate is kept only where its
  tests provably fail on the base source and pass on the merged tree, so nothing is labelled by
  hand. False-green rate now 0 of 15 across two corpora, 95% CI [0.0, 20.4].

## 14.0.0 - 2026-09-06

### Breaking

- **`swarm ci` no longer reports a patch verified because the project's suite passed.** A suite
  says nothing broke; it does not say the task was done, because it tests the behaviour the
  project already had and a task adds behaviour it did not. `verified` now requires both a
  passing suite and a task oracle that accepts, so a run without `--oracle <command>` exits
  non-zero with `task: unjudged` and the reason printed. Anything scripted against `swarm ci`
  exiting 0 needs an oracle passed to it. This is the fix for a measured 22.2% false-green rate,
  not a tightening for its own sake.
- **The major version moves because of that one change.** Everything else below is additive.

### Added

- **`swarm ci` reports whether anything broke and whether the task was done, separately.**
  `regression` says the project's own suite still passes; `task` says a trusted oracle agrees the
  work was done, and reads `unjudged` where none was given. `verified` requires both, so a run
  with no oracle is unverified with the reason printed rather than verified by omission. This
  closed a real 22.2% false-green rate: a repository's suite tests the behaviour the project
  already had, and a task adds behaviour it did not, so a patch that adds a feature badly still
  passes it.
- **`--oracle <command>` supplies that task check.** Nothing infers one. It runs in the fresh
  checkout after the suite, whether or not the suite passed, so its verdict is readable either
  way.
- **`--install` installs the fresh checkout's dependencies from its lockfile**, with install
  scripts off. Off by default, because installing runs whatever the registry serves. Without it a
  real project has no test runner in a fresh clone, every check stands down, and the honest
  answer is that nothing was measured rather than that nothing passed. Reporting the second was a
  defect, and it is why this exists.
- **`--isolation <runtime[:image]>` runs commands behind a kernel-enforced boundary**, on docker,
  podman or nerdctl, with no network, a read-only root, a tmpfs, dropped capabilities, no new
  privileges, and memory and pid ceilings.
- **A run measures what it actually executes under, before the first tool call.** The containment
  self-test runs the escapes rather than reasoning about them: read a host file outside the
  workspace, write outside it, open a socket. Whatever gets through is named in an
  `execution-envelope` record and printed. With no kernel-enforced backend the answer is
  `restricted`, and that is the word used. A backend that refused every escape and could not
  reach its own workspace is `unknown` rather than `isolated`, since a command that sees nothing
  is contained and cannot work.
- **A bundle carries a DSSE envelope over an in-toto statement**, signed over the
  pre-authentication encoding rather than the payload bytes, so what a run produced can be checked
  by tooling that never heard of this project.
- **Durable run state, and the commands to work with it.** `swarm list-runs`, `swarm inspect
  <run-id>`, `swarm resume`, `swarm retry-step`, `swarm abort` and `swarm repair`, over a
  `node:sqlite` store in WAL mode with intent recorded before effect and an idempotency key per
  step, so an interrupted run is taken up rather than started again and a dead run's leases are
  released rather than held forever.
- **`swarm gc [--older-than 30d] [--remove]`** says what stored evidence would be removed before
  removing any of it.
- **`--json` on a run and on `swarm ci` and `swarm inspect`**: line-delimited JSON, one line per
  event and one result at the end, each naming its schema.
- **`confirm_timeout_minutes` under `[interface]`**, so a confirmation nobody answers is refused
  after thirty minutes rather than holding a run open indefinitely.
- **The false-green rate is measured against an oracle the tool is never given.** Each
  real-repository task carries two: one sealed before the runs and handed to the tool, one written
  from the task text and held back from it. 0 of 11, 95% CI [0.0, 25.9], counting the eleven
  patches the tool certified. `node scripts/second-oracle-pass.mjs` reproduces it from recorded
  diffs with no model calls. A single-oracle version of this number was published and withdrawn:
  the same test on both sides of a comparison agrees with itself.
- **`scripts/restore-bundle-blobs.mjs` puts offloaded artifacts back**, writing a file only where
  its content hashes to the digest the bundle names.

- **A run has a wall budget of its own.** `--max-wall-minutes <n>`, or `max_wall_minutes`
  under `[budgets]` in swarm.toml, bounds the whole run: the first loop and every auto-resolve
  attempt draw from it, the attempts stop when it is spent, and the run goes on to its final
  gates and its bundle with the budget recorded on the chain as a `session-budget` record.
  Before this each loop had its own half hour and the run as a whole had no bound, which is how
  a run measured inside a forty-five minute container could outlast it and leave nothing: the
  campaign's first arm lost seven runs that way. Unset, nothing changes: each loop keeps its
  half hour.
- **The criteria a run is measured by are sealed on the chain before the model is asked for
  anything.** Every gate with its severity and the rule that reads it, the budgets, the attempt
  cap and the ratchet arms, as one record written before the loop, and the embedded verifier
  holds every gate run to it: a gate the seal does not name, a severity or rule it did not
  declare, or a sealed gate missing from the final attempt fails verification. A bundle of the
  new format that carries gate runs and no seal is refused, since that is the one way to dodge
  the check; a bundle that ran no gates has nothing to be held to.
- **Every passing gate is bonded.** After the fixed point, each gate that passed is handed one
  added file it has to refuse, a failing test, a TODO, a credential-shaped token, a file outside
  the declared set, a change over the budget, and the result is a `gate-bond` record carrying
  the observation. A check that refused it held. A check that passed over a bond it demonstrably
  saw is vacuous, which makes a blocking gate's run not green whatever the cycle said, and the
  exit code says so. A command that passed where nothing shows it read the bond is unshown,
  named as such and never promoted to held. A gate with no bond is recorded as not bonded. The
  review page carries the bond beside every gate and paints a vacuous pass red.
- **A bundle carries `rederive.mjs` beside `verify.mjs`.** Where the verifier asks whether a
  bundle is what it says it is, the re-deriver asks whether a third party applying this tool's
  rules would reach the verdicts it records: every gate status from the recorded exit code and
  output under the rule the record now names, every ratchet decision from its recorded
  measures, every bond from its observation, every claim from its predicate, and the gate runs
  from the seal. What it cannot re-derive from the bundle alone, it names rather than agrees
  with. Dependency-free, like the verifier, and parity-tested against the parsers it mirrors.
- **Routing by a competency table, class by class, and never by interpolation.** `swarm
  calibrate` now writes, beside its pick, what each model was measured to do on each class of
  task: executed repeats and the ones whose gate passed, per sweep, read off the sweep's own
  `calibration-run` records and folded across sweeps of the same golden set. A task's router
  asks the table for its class before the reward log has enough samples to say anything, and
  where a candidate has at least six executed runs on that class the best gate share stands
  as the default, recorded as a `competency` assignment with the counts it was chosen on. Where
  no candidate clears the floor, or none has an entry for the class at all, the table abstains
  by name and the calibration pick stands as before; a model's showing on one class is never
  read as evidence about another.
- **A fifty-repository campaign harness, with its criteria sealed before anything was
  selected.** `campaign/criteria.md` was committed before the first GitHub query, the method in
  `campaign/methodology.md` before the first run, and `campaign/harness/` sequences the rest:
  the search saved raw, the candidate walk judged by rules that name the first one failed, one
  seeded defect per repository accepted only where the repository's own suite passes before and
  fails after, and one run per arm inside a pinned container on an internal network whose only
  other member is a forwarder to the model backend. Results are read off the bundle and the
  tree, never off the run's exit code.
- **The campaign was run: two local arms over fifty repositories, one hundred runs, ninety-three
  bundles that verify.** Fifty seeds in five languages, each a repository whose own suite passed
  before the seeded line and failed after it, run once per arm under a forty-five minute
  budget. On qwen3.8:27b over rapid-mlx, forty-three runs executed and every bundle verifies,
  twenty-six of them fixing the seed; seven ran out of budget without a bundle. On
  qwen3.6:35b-a3b over Ollama, all fifty executed and verify, thirty-nine fixing the seed, at a
  median of nine minutes against sixteen. The frontier arm was not run, because the key it
  needs has no balance, and the report carries it with zero runs rather than leaving it out.
  `campaign/results/report.md` is generated from the result records alone, the bundles are
  under `campaign/corpus/`, and the method with its dated amendments is in
  `campaign/methodology.md`. The campaign measured the CLI packed on 2026-09-02 and stayed on
  it while two defects it exposed were fixed in the tree: a shell allowlist that refused every
  toolchain but node's, and a model call with no deadline.
- **Two scheduled proofs on GitHub Actions.** A nightly one runs the suite and the fuzz smoke
  from a clean clone, then verifies the committed reference bundle with its own verifier and
  refuses a one-byte copy of it, uploading the transcript. A weekly one installs a pinned
  Ollama on the runner, seeds a workspace whose test fails on a real defect, runs one task
  through the built CLI, and verifies the fresh bundle in the same job; the task outcome is
  recorded and never judged. Neither continues on error, and a scheduled failure of either
  opens an issue with the run link.

- **A debug copy of what a local backend was actually sent and actually said.**
  `SWARM_TRANSPORT_TRACE=<path>` writes the raw request body and every raw response frame of
  every local call to a JSONL artifact, before anything parses them. Off with no path, which is
  the default: the artifact holds whole prompts and whole completions unscrubbed, so it is not
  the ledger and not a thing to leave running. It exists for one question the assembled response
  cannot answer, which is whether a turn that arrived empty was empty on the wire, dropped
  during stream assembly, or genuinely empty from the model. The response body is teed rather
  than buffered, so streaming timing is unchanged and the first-token measurement stays real.
- **A screen for `swarm calibrate`.** A three-model sweep is 180 runs over roughly three hours,
  the longest thing this tool does, and it wrote plain progress lines and nothing else. It has a
  view of its own now, because a sweep has none of the things the run screen is built around: it
  has a grid. Runs finished out of runs planned, the run in flight, a row per model in plan
  order with green counted over executed runs rather than attempted ones, abstentions named by
  the reason code the harness recorded, and the last few outcomes. No estimate of time
  remaining, which would be a prediction people plan around, and no keys, because a sweep has
  nothing to scroll. Off a terminal it writes one line per finished run in the same words, so
  the log and the screen stay one account of the run.
- **An index over the evidence column of the review page.** Records are grouped by turn and
  folded by default, the per-record digest moved into the expanded payload where the reviewer
  resolving a claim through it is already looking, and the column opens with how many records
  there are, how many of each type, a button per type and a search box. The 08-23 calibration
  bundle is 3,716 records; before this there was no way to find anything in it. A rendering
  change and nothing else: no record changed, and four existing bundles verify unaltered.
- **A behaviour probe over changed functions.** A function that answered several ways at the
  base commit and answers one way now is reported by a blocking gate. Reading the text will
  never tell a stub from a correct constant, and running it does not have to: the comparison is
  between two measured variances rather than a judgement about what a function is for. Quiet on
  a function that was always constant, one that takes no arguments, and one that now refuses
  every input, which is a tighter signature rather than a missing body.

- **Workers that read what the others have already tried.** They ran side by side and saw
  nothing of each other, so two could declare the same file and one could spend its whole
  attempt cap on a gate that had already refused the same fix on the chain next door. They
  coordinate now through the thing they were already writing: a `read_trail` tool projects
  typed signals off the peers' ledgers, which files are claimed, which gates failed and how
  often, which attempts the ratchet rejected, which approaches are spent. No daemon, no bus,
  nothing anyone writes through, and no read of a chain but the peers' own. Nothing it returns
  can render green: every signal comes from a record rather than from model text, every line
  names the peer it is about, and no signal kind reports a success. A run that is not parallel
  is offered none of it and sends the same tools and the same prompt, byte for byte.
- **`--redundancy <n>`: try each task several ways and land the best of them.** Attempts
  diverge because each carries a seed derived from the task, the model and the attempt number,
  so a report can re-derive them. The winner is chosen by a comparator over harness-measured
  numbers with the precedence written down, never by asking a model which answer it likes: four
  earn-it dimensions above every do-less one, a dimension nothing measured abstained on by
  name, and a dimension only one side measured won by the side that measured it. Counting
  happens over a file universe fixed across the attempts first, so opening a large test file
  gains the opener nothing. The whole ranking goes on the chain, losers and their reasons
  included. A refused winner falls to the next attempt only where the integrated gates were
  what refused it.
- **`--goal <text>`: the tool breaks the goal into tasks itself.** A planner run reads the
  workspace with read-only tools and declares a task graph, which is checked before anything
  runs for unique ids, resolving dependencies, no cycle, and files that two unordered nodes
  do not share. The graph is a ledger record written before the first worker starts. Nodes
  land layer by layer, each layer branching from the tree the one before it left, and a node
  whose parent did not land is recorded as blocked rather than run against a tree that lacks
  it. `--tasks` also reads a JSON graph now, so a hand-written one and a declared one are the
  same artifact. The claim says every declared node ran and landed and says nothing about
  whether they satisfy the goal, which this tool does not check and says so.
- **`--concurrency <n>`,** capping how many workers hold a worktree at once. It defaults to
  one against a local model server, because every worker in the run is asking one resident
  model for tokens, so the parallelism buys nothing and costs the memory the model lives in.
  Against a model served elsewhere it defaults to four and deliberately does not grow with the
  hardware: what the machine is being asked for is N copies of the project's test suite, and a
  bigger machine does not make those cheaper. The fan-out was unbounded before this, at any
  redundancy.

### Changed

- **Bundle format 2.** A format 2 bundle carries the sealed criteria, a bond per passing gate,
  and the re-derivation script; every gate-run record names the rule that read it. Format 1
  bundles are still read, replayed and verified, and the four committed ones verify unchanged
  under the new verifier, which reports their lack of a seal as predating sealing rather than
  as a defect.
- **The corpus replay reads the v12 falsification corpus from the `v12-final` tag.** It named
  `main`, which held the v12 tree until `main` was moved onto this lineage; from then on the
  three replay tests skipped under a green run, on CI and on any clone that had moved its
  `main`. A tag is the one name that does not move, and the checkout test now pins that the
  corpus was reached rather than allowing a skip.
- **The reports the ratchet reads come off streams the harness owns, not files.** The first fix
  for the counter forgery below had the runner write reports to paths the harness named under
  the session store. An adversarial pass took that apart: a destination is an argument of the
  spawned process, so `ps -p $PPID -o command=` hands it to any test that asks, and the file is
  writable by anything running as the same user, since the writer is the same uid. Getting the
  harness to read a forgery did not work, because it reads as soon as the runner exits and won
  that race every time; what did work, four times out of four, was destroying both measures, and
  an abstention is not a violation. So there is no file: tap goes to stdout and lcov to stderr,
  and under process isolation a test's own output is captured by the parent and folded into the
  reporters' streams as escaped comments. The base-control result had the identical hole and
  gets the identical fix.
- **The base a run is measured against is resolved to a commit before anything reads it.** HEAD
  is a symbolic ref spent at the moment each base-side question is asked, and `git` is on the
  default shell allowlist, so one unconfirmed tool call moved it. Measured on a scratch
  repository with two of three tests deleted in the tree: after a `git commit -am` the base
  declared 1 test instead of 3 and the change set held 0 files instead of 1, so the deletion the
  ratchet exists to catch stopped being a deletion. The parallel path already resolved its base
  before handing it to any worker; this is the single-run path held to the same thing.
- **The ratchet's collected and skipped test counts come from a report the runner wrote, not
  from what it printed.** Node's default reporter passes a test's own `console.log("# tests
  999")` through ahead of its own counters and the counter reader took the first match, so four
  print statements in one test file reported 999 collected for a suite of one. That number fed a
  blocking arm. Where the harness can vouch for the invocation it now asks node for TAP at a
  path of its own and counts result points there, which a test cannot print into existence.
  Where it cannot vouch for the invocation both measures are null and the ratchet abstains on
  them by name, which is stricter than the reading it replaces.
- **An empty assistant turn is recorded as an abstention rather than as a run of the model.**
  The harness classifies every turn as it crosses into the ledger and stamps the verdict on the
  record, so a repeat whose only turn arrived empty reports `abstained` with a machine-readable
  reason instead of being scored against the model as a wrong answer. Two calibration bundles
  had been scored with those folded in. Calibration now reads `executed` off the records rather
  than off the loop's own counter, because a reviewer re-deriving that number has the records
  and not the loop.
- **A seed is recorded with whether the backend took it.** Ollama and rapid-mlx both accept a
  seed field and neither promises to sample from it, and the SDK reports a refused setting as a
  warning. Those warnings now reach the record, so a seed in a bundle is never read as a seed
  that made the run re-derivable.
- **The derivation heuristic reads a shell command as a command.** Its threshold is unchanged,
  because lowering it flags ordinary commands that mention a filename someone read. What changed
  is that where an argument parses as a shell command it is also compared as one, with flags
  dropped and interpreters folded together, so inserting `-fsSL` and swapping `sh` for `bash`
  no longer rewrites it past the match.
- **An assertion comparing a value with itself stops counting as an assertion.** The rule was a
  literal against the identical literal; it now substitutes the file's own bindings first, so
  `expect(v0.a).toBe(v0.a)` and the spelling that binds one side to a name are both seen. This
  is arithmetic over expressions and not a judgement about meaning: deciding that two
  *different* expressions mean the same thing is still refused.
- **The secret-scan gate reads a credential written in pieces.** Where a change rejoins them,
  by concatenation or by a template literal, the gate rebuilds the value those lines make and
  hands it to the detector that already decides about credentials, under the name the change
  gave it. No second detector and no new threshold. Halves that are never rejoined build no
  value and are still not caught, which build guide 7.1 says in those words.

### Fixed

- **Every evidence bundle verifies from a clone again.** An earlier weight reduction moved record
  payloads out of the tracked tree, which stopped 47 of 51 bundles passing their own verifier,
  four of them cited in the README and `claims.md` in words like "verify.mjs exit 0". Payloads are
  never offloaded now; only derived artifacts are, and those are regenerated from the records.
- **The README no longer cites a number the documents behind it withdrew**, and its gate tally is
  counted from the table rather than from memory.

- **A parallel run now sweeps up the branches it created.** Worker branches outlive their
  worktrees on purpose, because the merge queue merges from them after the working copy is
  gone, and nothing outlived the queue: a repository gained a branch per worker per run, for
  ever. The integration branch is never swept, since that is the result. It prunes worktrees
  first, which is what stops a run killed part-way from making the next one fail on a path git
  still believes in.
- **`--goal` says how the planner stopped, not just that it declared nothing.** Running out of
  steps, answering in prose, and returning nothing at all want three different responses, and
  the message treated them as one. It now names the stop reason and the step count and says
  what to try for each.
- **Two review-page summaries that trailed off after the colon.** `worker-finished` and
  `merge-attempt` both asked for a field neither writer emits, so they rendered as
  `worker-1 finished:` with nothing after it. They read what is actually recorded now.
- **The weekly scan stopped filing the same 21 findings every Monday.** Data is excluded by
  path, meaning the secret scrubber's own fuzz corpus and the captured shakedown logs and
  nothing else; the nine findings in real source carry a suppression naming the one rule and the
  reason, at the line that carries the finding. Under the workflow's own command it now reports
  zero and exits 0, so the weekly issue means something arrived that nobody has looked at.

## History

Versions 13.0.0 through 13.1.9 turned the package from v12's pull request auditor into a coding
agent whose every completion claim resolved to harness-captured evidence in a hash-chained,
signed ledger: a single tool chokepoint under a lexical path policy, gates declared as data, a
numeric ratchet across retries, measured local model selection, and an offline verifier. Earlier
major versions (v6 to v12) were a pull request auditor for AI-authored changes and share nothing
with the current interface. The full entries are in this file's git history before the
verifier-first rebuild.
