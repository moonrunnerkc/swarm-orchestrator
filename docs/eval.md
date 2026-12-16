# Evaluation

Two evaluations produce every number in [results.md](results.md): the three-arm evaluation of
`swarm run` against two other agents, and the tamper evaluation of the verifier.

## Three-arm evaluation

`eval/run.mjs` runs mini-SWE-agent, OpenCode and `swarm run` on the frozen task lists in
`eval/tasks/` (the first 100 SWE-bench Verified and first 50 Terminal-Bench 2.0 tasks in byte
order) through [Harbor](https://github.com/laude-institute/harbor). Harbor runs each agent in the
task's own container and judges the result with the benchmark's own tests. Every arm uses the
endpoint and model `evaluationModel` names in eval/run.mjs (overridable with `SWARM_EVAL_ENDPOINT` and `SWARM_EVAL_MODEL`). Tasks run in list order,
every arm on a task before the next task starts, and each trial appends one JSONL row to
`eval/results/<run>/<arm>.jsonl`, which is committed.

```sh
node eval/run.mjs --suite swebench-verified --limit 30 --next 30   # each arm's unrun tasks among the first 30
node eval/run.mjs --next 10                                        # each arm's next ten unrun tasks, both lists
node eval/run.mjs --smoke                                          # the first three SWE-bench Verified tasks
node eval/run.mjs --stub                                           # the harness end to end with a stub model
node eval/run.mjs --report                                         # rewrite docs/results.md from the store
```

`--report` reads only `eval/results/`, so the page it writes is the same on any checkout. A task
an arm ran in more than one run counts once, from its earliest run. A trial the benchmark's tests
never judged (a harness error) is counted under Tasks and not under Judged. pass@1 is over judged
trials, with a Wilson 95% interval; each pair of arms gets an exact McNemar test over the tasks
both judged. For `swarm run`, each row also records the stop reason and the verifier's last verdict from
the outcome block the trial printed, and the page counts them beside the benchmark's judgment.

### How the December 2026 comparison was run

The task set is the first 32 tasks of the frozen SWE-bench Verified list, for every arm. `qwen4`
ran all of them in every arm. `inkling-2-mini` was stopped part way through at the owner's
request, so its section of the results page covers the tasks finished by then.

- **Request settings differ by arm.** `swarm run` reaches Ollama through its own API and pins the
  context length, sampling and thinking level, and caps each reply. The other two arms use the
  OpenAI-compatible endpoint at the server's defaults and set no cap on a reply. On
  `inkling-2-mini` a request that reasoned in a loop held those arms until the benchmark's time
  limit.
- **The swarm rows are from more than one commit.** Defects in `swarm run` were found by reading
  failed trials and fixed while the comparison ran. After each fix, the trials the defect had
  touched were set aside and run again at the new commit, chosen by reading every stored trial
  for the defect and not by whether the trial had passed. Passing trials were repeated on those
  terms and some then failed. Each row records its commit, and a set-aside row is kept beside the
  store with an `.invalid-<reason>` suffix, which the report does not read. The other two arms
  had no such repairs and one attempt per task.
- **A trial whose agent never started was run again, for any arm.** A setup step that timed out
  or an image that could not be pulled left no result to judge. A trial whose agent started and
  was then killed or timed out is that arm's result and stands; OpenCode was killed for memory
  at the task container's limit in several trials.
- **The agents can reach the network.** A task is a past issue of a public project. The results
  page counts, per arm, the trials whose record shows a fetch of the project's upstream. The
  prompt of `swarm run` forbids it; nothing enforces that.
- **`--review` was off.** The arm runs `swarm run` as eval/harbor/swarm_agent.py shows.

### What it needs

- Docker. SWE-bench Verified images are x86_64 only, so on Apple silicon the evaluation uses
  its own Colima profile with Rosetta, leaving the default VM alone:

  ```sh
  colima start swarm-eval --vm-type vz --vz-rosetta --cpu 4 --memory 10 --disk 80
  export DOCKER_CONTEXT=colima-swarm-eval
  ```

  Docker's buildx plugin must be installed (`brew install docker-buildx`, linked into
  `~/.docker/cli-plugins`).
- Harbor: `uv tool install harbor`.
- The model endpoint `evaluationModel` in eval/run.mjs names, here Ollama serving `qwen4` (`SWARM_EVAL_MODEL` names another). One model
  at a time: the trials run one after another, never in parallel.

## Tamper evaluation

The tamper evaluation measures the verifier, so it moved with the verifier's source to
[moonrunnerkc/swarm-verify](https://github.com/moonrunnerkc/swarm-verify) on 2026-10-31, where
`node eval/tamper/run.mjs` builds three fixture repositories, seals their held-out tests, and
verifies honest patches and cheating ones in five techniques: edited expectations, deleted
assertions, hard-coded inputs, overridden equality and a patched scorer. The tamper results
stored under `eval/results/` here are its earlier runs from this repository.

## Manual runs

`.github/workflows/nightly-eval.yml` runs `node eval/run.mjs --next 10` when started by hand
(its daily schedule stopped on 2026-10-31, ADR 0015), on a self-hosted runner labeled `swarm-eval`: each arm's next ten unrun tasks from the
frozen lists, SWE-bench Verified first. It commits the new rows and the rewritten
`docs/results.md` and pushes them. Every ref of this repository is under a ruleset that only a
bypass actor may update, and the workflow's own token is not one, so the job checks out and
pushes with the secret `SWARM_EVAL_PUSH_TOKEN`: a fine-grained token with contents read and
write on this repository, from an account that holds the bypass (an admin).

### Registering this Mac as the runner

The machine needs everything under "What it needs", the Colima profile running, and the model
served. Then, from any directory:

```sh
token=$(gh api -X POST repos/moonrunnerkc/swarm-orchestrator/actions/runners/registration-token --jq .token)
mkdir -p ~/actions-runner && cd ~/actions-runner
curl -fsSLo runner.tar.gz https://github.com/actions/runner/releases/download/v2.338.2/actions-runner-osx-arm64-2.338.2.tar.gz
tar xzf runner.tar.gz
./config.sh --unattended --url https://github.com/moonrunnerkc/swarm-orchestrator --token "$token" --name "$(hostname -s)-swarm-eval" --labels swarm-eval
./svc.sh install && ./svc.sh start
gh secret set SWARM_EVAL_PUSH_TOKEN --repo moonrunnerkc/swarm-orchestrator
```

`./svc.sh` runs the runner as a launchd agent of the logged-in user; `./run.sh` runs it in the
foreground instead. `./config.sh remove --token "$token"` unregisters it.

Status on 2026-10-29: no self-hosted runner is registered for this repository
(`gh api repos/moonrunnerkc/swarm-orchestrator/actions/runners` lists none) and the push secret
is not set, so a started job waits in the queue until both exist.
