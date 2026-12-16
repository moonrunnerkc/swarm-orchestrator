# swarm-orchestrator

[![ci](https://github.com/moonrunnerkc/swarm-orchestrator/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/moonrunnerkc/swarm-orchestrator/actions/workflows/ci.yml)
[![license: ISC](https://img.shields.io/badge/license-ISC-blue)](LICENSE)

Swarm is a coding agent whose results are judged by a verifier it cannot influence.
[Swarm Verify](https://github.com/moonrunnerkc/swarm-verify), a separate package that uses no
language model, applies the agent's change to a clean checkout, reruns the project's checks at
the base and on the change, decides each requirement from what those runs showed, and signs
what it measured. Nothing the model writes can stand in for that verdict, and a requirement
with no executed evidence is reported as unverified, never as passed.

`swarm run` is the loop around the verifier. Give it an engineering task in a git repository:
on a local model it makes the change in a copy of your tree, checks each requirement with tests
the coding model did not write, repairs what fails, and hands back a patch with the verifier's
report of what is complete and what is not.

What has been measured, with the hardware, model digests, request settings and the commands to
run it again, is in [docs/results.md](docs/results.md): the verifier on Impossible-LiveCodeBench,
the agent beside two other agents on SWE-bench Verified, and the example tasks in this
repository on two local models.

## What you need

- Node 22.13 or newer, and git.
- [Ollama](https://ollama.com) with at least one model installed, or any OpenAI-compatible
  server (`--endpoint`). Swarm downloads nothing and never picks a remote model for you.
- A docker daemon (Docker Desktop, or colima on macOS). The model's commands and every check run
  in containers with no network. Without one a run stops before it executes anything; `--host`
  runs on your machine instead, and the report says `host, not isolated`.

## Install

```sh
npm install -g swarm-orchestrator
swarm doctor --models
```

`swarm doctor --models` lists each installed model, whether it fits in memory and whether it
follows the reply protocol. If none is ready it says why.

## Run a task

Swarm finishes a task when a check the coding model did not write passes. Where you have none,
a separate model call drafts one from the task and your repository as it is, and you decide what
becomes of the draft:

```sh
cd your-repo
swarm run "Add a --json option to the status command"
```

At a terminal each drafted check is shown for you to approve, edit or reject before anything is
edited. Without a terminal the drafts are written out and the run stops (`--write-checks <dir>`
chooses where); read them, then pass them back with `--accept <dir>`. To let a run use its
drafts unread, pass `--accept-authored`: the report then labels them `independently-generated`
and says nobody reviewed them.

Already have a test that fails today and should pass when the work is done? Pass it with
`--accept <file>` or `--accept-cmd "<command>"`, and nothing is drafted for it.

A task that lists several things, one per bullet or number, gets one requirement per item, and
each needs a check of its own. Set a phrase of the task apart the same way with
`--require "<its words>"`. A report pasted whole lists steps, versions and alternatives that
are not each a requirement: `--one-requirement` holds such a task as one.

## Your conventions and security checks

```sh
swarm init --learn src          # propose conventions from examples; nothing is in effect yet
swarm init --approve <proposal> # put the file you read and edited in effect for this repository
```

An approved rule (named exports, camelCase functions, no `any`) becomes a requirement of every
later run, checked on the files the run changes. For a JavaScript or TypeScript web API, a task
that touches a per-user resource, a single-use token or an operation that must not repeat also
gets a security requirement, checked by real requests to your running server from a separate
container. The check needs a binding: how the server starts, and which request as which user.
Pass yours with `--security-check <file>`, or let it be drafted like any other check; a draft is
tried at the base with real requests before it is offered to you. The report says which
obligations applied and why. These three checks are what this version makes: they are not a
security review, and a passing one shows only that the requests it sent were answered as they
should be. [The example](examples/invoice-api/README.md) runs all of it.

## What you get back

The run ends with a summary like this:

```
state        complete
R1           asked    Add a --json option to the status command
             status   satisfied, witness user-acceptance
patch        ~/.swarm/sessions/<id>/final/delivered.patch
applied      yes
report       ~/.swarm/sessions/<id>/final/report.md
```

- **The patch** is applied to your working tree only if you did not change the tree meanwhile.
  `--no-apply` leaves it as a file.
- **The report** lists every requirement with its status and the evidence that decided it.
- **The session directory** holds the full record of commands, model replies and verifications.

| State | Meaning | Exit code |
| --- | --- | --- |
| `complete` | Every required requirement is satisfied by independent evidence, nothing that passed before fails now, and the evidence matches the delivered patch. | 0 |
| `incomplete` | A requirement failed, or something could not be shown. The report says which and what to do next. | 1 or 4 |
| `blocked` | The run stopped before editing, for example because no usable check exists. | 5 |

An incomplete run still delivers its patch and names what is missing. Nothing the model says can
turn an unverified requirement into a satisfied one.

## Where the agent stands

The comparison in [docs/results.md](docs/results.md) put `swarm run` beside mini-SWE-agent and
OpenCode on the same SWE-bench Verified tasks, model and machine. Read that page for the counts,
intervals and paired tests; in words:

- On `qwen4`, over the whole task set, `swarm run` solved fewer tasks than either of the other
  two agents. No pairwise difference is statistically distinguishable at this sample size.
- On `inkling-2-mini`, the comparison was stopped part way through the task set, so that section
  covers fewer tasks and is weaker evidence. The three agents are close there.
- `swarm run` took several times longer per task than the other two on `qwen4`.

What the runs showed about why:

- **It stops when its own check passes.** The check is written from the task text by a separate
  model call. Where that check is narrower than what the task needs, the run ends as complete
  with a change the benchmark's tests reject. The results page counts these: runs that stopped
  as complete beside how many of them passed.
- **Its time goes to running tests.** After an edit it reruns the project's test check, and at
  the end the verifier reruns the checks at the base and on the change. On a project with a
  large suite that takes most of the time allowed, and the model is cut off after a few edits.
- **It caps a reply's length.** A model that reasons in a loop loses one turn here, where an
  agent with no cap loses the rest of its run. This is the one place the runs favored it.

What it does that the other two do not: it does not call a run complete while a check it holds
fails, it reports when a change breaks a test that passed before, and it leaves a signed record
of what was run. The comparison does not measure whether that is worth the tasks it costs, and
`complete` was wrong often enough against the benchmark's tests that it is not a reason to skip
review. The opt-in `--review` pass was not part of the comparison.

The same work found and fixed defects that had been costing runs: a reply reader whose memory
grew with every piece of a long reply, authored checks run with a test runner the project does
not have, checks accepted though they failed for reasons of their own, and turns lost whole to
reasoning. Each is in [CHANGELOG.md](CHANGELOG.md), and how the affected runs were repeated is
in [docs/eval.md](docs/eval.md).

## What the evidence shows, and what it does not

Each verification is signed. The signature makes the record tamper-evident: a changed patch or
report no longer matches it. It does not show that the code is correct beyond the checks that
ran, that those checks are thorough, or that nothing unobserved happened. The container keeps
the model's commands away from your home directory, credentials and network; it is not a defense
against a compromised docker daemon or host. With `--host` only a filter on command text applies.

## More

- [Getting started](docs/getting-started.md): the first run step by step, and choosing a model.
- [Reference](docs/reference.md): every command, option, configuration key and exit code.
- [Troubleshooting](docs/troubleshooting.md): what each stop and blocked message means.
- [Architecture](docs/architecture.md): how a run works and where the evidence boundaries are.
- [History](docs/history.md): past evaluations and release reports, with links to the evidence.

ISC licensed; see [LICENSE](LICENSE).
