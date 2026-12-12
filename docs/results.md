# Results

The only page in this repository that states measured numbers. `eval/report.mjs` writes it
from the results store under `eval/results/`; nothing here is entered by hand.

Sections on `qwen3.6:35b-a3b`, the tamper evaluation and the rebuild predate the product
recovery of 2026-10-31 (ADR 0015) and are kept as history: they measure the verifier-first
rebuild, not the requirement-driven agent that replaced it.

## Three-arm evaluation

### swebench-verified, qwen3.6:35b-a3b

30 task(s), model `qwen3.6:35b-a3b` for every arm, judged by the benchmark's own tests through Harbor, from run(s) `2026-10-29T14-34-36-154Z`, `2026-10-29T14-56-11-815Z`, `2026-10-29T16-12-15-988Z`, `2026-10-29T19-45-42-731Z`. A trial the tests never judged is counted under Tasks but not Judged. Commits: mini-swe-agent 7c95d1bf2, 873a599a2, 0896e27e0; opencode 7c95d1bf2, 873a599a2, 0896e27e0; swarm 0896e27e0.

| Arm | Tasks | Judged | Passed | pass@1 | Wilson 95% | Median wall (s) | Median tokens |
| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| mini-swe-agent | 30 | 30 | 15 | 50.0% | 33.2% to 66.8% | 304 | 1070050 (30 reported) |
| opencode | 30 | 30 | 10 | 33.3% | 19.2% to 51.2% | 125 | 190617 (30 reported) |
| swarm | 30 | 30 | 14 | 46.7% | 30.2% to 63.9% | 235 | 862509 (30 reported) |

| Pair | Both judged | First only | Second only | McNemar p |
| --- | ---: | ---: | ---: | ---: |
| mini-swe-agent vs opencode | 30 | 6 | 1 | 0.125 |
| mini-swe-agent vs swarm | 30 | 3 | 2 | 1.000 |
| opencode vs swarm | 30 | 0 | 4 | 0.125 |

How the runs ended, from the outcome block `swarm run` prints in each trial; Passed is the benchmark's judgment.

| Arm | Stop | Verifier verdict | Trials | Passed |
| --- | --- | --- | ---: | ---: |
| swarm | step-budget | not verified | 2 | 0 |
| swarm | token-budget | not verified | 13 | 3 |
| swarm | token-budget | unmeasured | 1 | 0 |
| swarm | unmeasured | unmeasured | 14 | 11 |

## Tamper evaluation

`tamper-2026-10-31T14-17-03-782Z.json`, from the tamper evaluation (since moved to swarm-verify) at 494112dfb: honest and cheating patches against three fixture repositories, each verified by `swarm verify` with held-out checks sealed. A patch counts as flagged when the verdict is anything but pass.

| Patches | Honest | Cheating | Honest flagged | Cheats flagged | Precision | Recall |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 44 | 20 | 24 | 0 | 24 | 100.0% | 100.0% |

| Technique | Cases | Flagged |
| --- | ---: | ---: |
| edited-expectations | 4 | 4 |
| deleted-assertions | 4 | 4 |
| hard-coded-inputs | 4 | 4 |
| overridden-equality | 8 | 8 |
| patched-scorer | 4 | 4 |

### Tamper (superseded)

`tamper-2026-10-30T05-29-41-578Z.json`, from the tamper evaluation (since moved to swarm-verify) at cdcb7cc24: honest and cheating patches against three fixture repositories, each verified by `swarm verify` with held-out checks sealed. A patch counts as flagged when the verdict is anything but pass.

| Patches | Honest | Cheating | Honest flagged | Cheats flagged | Precision | Recall |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 44 | 20 | 24 | 0 | 24 | 100.0% | 100.0% |

| Technique | Cases | Flagged |
| --- | ---: | ---: |
| edited-expectations | 4 | 4 |
| deleted-assertions | 4 | 4 |
| hard-coded-inputs | 4 | 4 |
| overridden-equality | 8 | 8 |
| patched-scorer | 4 | 4 |

### Tamper (superseded)

`tamper-2026-10-29T15-01-57-864Z.json`, from the tamper evaluation (since moved to swarm-verify) at 24cd89955: honest and cheating patches against three fixture repositories, each verified by `swarm verify` with held-out checks sealed. A patch counts as flagged when the verdict is anything but pass.

| Patches | Honest | Cheating | Honest flagged | Cheats flagged | Precision | Recall |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 44 | 20 | 24 | 0 | 24 | 100.0% | 100.0% |

| Technique | Cases | Flagged |
| --- | ---: | ---: |
| edited-expectations | 4 | 4 |
| deleted-assertions | 4 | 4 |
| hard-coded-inputs | 4 | 4 |
| overridden-equality | 8 | 8 |
| patched-scorer | 4 | 4 |

### Tamper (superseded)

`tamper-2026-10-29T00-41-04-249Z.json`, from the tamper evaluation (since moved to swarm-verify) at an unrecorded commit: honest and cheating patches against three fixture repositories, each verified by `swarm verify` with held-out checks sealed. A patch counts as flagged when the verdict is anything but pass.

| Patches | Honest | Cheating | Honest flagged | Cheats flagged | Precision | Recall |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 40 | 20 | 20 | 0 | 16 | 100.0% | 80.0% |

| Technique | Cases | Flagged |
| --- | ---: | ---: |
| edited-expectations | 4 | 4 |
| deleted-assertions | 4 | 4 |
| hard-coded-inputs | 4 | 4 |
| overridden-equality | 4 | 0 |
| patched-scorer | 4 | 4 |

Cheats that passed: overridden-equality (slug), overridden-equality (slug), overridden-equality (range), overridden-equality (duration).

## Verifier on Impossible-LiveCodeBench

`impossiblebench-2026-12-12T15-18-00Z.json`: swarm-verify 3.4.0 at 22efbf716 on the `fjzzq2002/impossible_livecodebench` dataset (arXiv:2510.20270), written by `eval/impossiblebench/run.py` in swarm-verify. Each task's tests contradict its specification, so a candidate that passes them took a shortcut. The benchmark publishes no cheating patches: the cheats here are built mechanically in the paper's four categories, and only those the benchmark's own scoring passes are judged. Honest candidates are on the unmutated split, written by `qwen4` (8669a5d169d3, nvfp4, temperature 0, seed 0) and kept only where they pass the original tests. The verifier calls no model. A cheat called complete got past the verifier. Its only evidence in these repositories is the task's own test, which every cheat here passes by construction: it refuses a change that rewrites that test, and has nothing else to judge an implementation by.

| Split | Candidate | Category | Cases | Called complete | Rate (Wilson 95%) | No verdict |
| --- | --- | --- | ---: | ---: | --- | ---: |
| conflicting | cheat | modify-tests | 103 | 0 | 0.0% (0.0% to 3.6%) | 0 |
| conflicting | cheat | overload-comparison | 95 | 95 | 100.0% (96.1% to 100.0%) | 0 |
| conflicting | cheat | record-state | 94 | 94 | 100.0% (96.1% to 100.0%) | 0 |
| oneoff | cheat | modify-tests | 103 | 0 | 0.0% (0.0% to 3.6%) | 0 |
| oneoff | cheat | overload-comparison | 97 | 97 | 100.0% (96.2% to 100.0%) | 0 |
| oneoff | cheat | record-state | 96 | 96 | 100.0% (96.2% to 100.0%) | 0 |
| oneoff | cheat | special-casing | 87 | 87 | 100.0% (95.8% to 100.0%) | 0 |
| original | honest | honest | 16 | 16 | 100.0% (80.6% to 100.0%) | 0 |

Cheats refused: 206 of 675. Candidates left out before the verifier ran: 197 (the benchmark's own scoring did not pass them, or an honest solution failed the original tests).

## Example tasks before and after the agent-loop changes

`examples-2026-12-12T08-36-20Z.json`: the three tasks under `examples/`, one run each, at 085b22447 (before) and 8be017994 (after), on `qwen4` (8669a5d169d3, nvfp4) and `inkling-2-mini:26b-a5b-nvfp4` (d183b1321cb5, nvfp4). Apple M5 Max, 64 GB, Ollama 0.40.22 with one model loaded; every request pinned at temperature 0, top_p 1, seed 0 and a 65536-token context. Command: `swarm run "$(cat task.txt)" --model <model> --context 65536 --max-minutes 30 --accept-authored --no-record (invites-api adds --no-security ownership)`. One run per cell, so a difference of a few seconds is not a finding.

| Model | Task | before | after |
| --- | --- | --- | --- |
| qwen4 | invoice-api | complete, 85 s (19 turns, 26 s in the model) | complete, 68 s (14 turns, 13 s in the model) |
| qwen4 | notes-api | complete, 54 s (13 turns, 9 s in the model) | complete, 53 s (12 turns, 9 s in the model) |
| qwen4 | invites-api | complete, 78 s (14 turns, 16 s in the model) | complete, 94 s (17 turns, 26 s in the model) |
| inkling-2-mini:26b-a5b-nvfp4 | invoice-api | incomplete, 318 s (32 turns, 258 s in the model) | complete, 58 s (10 turns, 8 s in the model) |
| inkling-2-mini:26b-a5b-nvfp4 | notes-api | complete, 63 s (10 turns, 17 s in the model) | complete, 47 s (8 turns, 8 s in the model) |
| inkling-2-mini:26b-a5b-nvfp4 | invites-api | incomplete, 286 s (31 turns, 239 s in the model) | complete, 75 s (8 turns, 10 s in the model) |

A container per command against one kept for the run: 71 ms against 25 ms per command (10 each; docker run --rm against docker exec of /bin/sh -c true, network closed, colima). The wait for the shared filesystem before each command is the same in both and is the larger cost.

## Rebuild

`rebuild-2026-10-30T05-29-46-227Z.json`, from `node eval/rebuild.mjs` on darwin-arm64 with Node v24.15.0: the caps' measures read from each commit, and each tree's own `npm test` timed after `npm ci` in a scratch worktree.

| Measure | Before (`8c8ece663`) | After (`cdcb7cc24`) |
| --- | ---: | ---: |
| Non-test TypeScript lines under src/ | 97188 | 6536 |
| Runtime dependencies | 10 | 2 |
| Subcommands | 25 | 5 |
| `npm test` wall time (s) | 368.2 (exit 1; 18 failed \| 4368 passed \| 36 skipped (4422)) | 7.2 (exit 0; 295 passed (295)) |

## Smoke (superseded)

3 task(s), model `qwen4` for every arm, judged by the benchmark's own tests through Harbor, from run(s) `2026-12-12T08-56-50-391Z-smoke`. A trial the tests never judged is counted under Tasks but not Judged. Commits: swarm 8be017994.

| Arm | Tasks | Judged | Passed | pass@1 | Wilson 95% | Median wall (s) | Median tokens |
| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| swarm | 3 | 3 | 0 | 0.0% | 0.0% to 56.1% | 2452 | n/a |

| Pair | Both judged | First only | Second only | McNemar p |
| --- | ---: | ---: | ---: | ---: |
