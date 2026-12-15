"""Harbor adapter for `swarm run`: one bash tool, judged by swarm's own verifier in the task
container, then by the benchmark's tests outside it.

The package is the tarball eval/run.mjs packs from this checkout (SWARM_EVAL_PACKAGE), and the
endpoint and model are the ones every arm of the evaluation uses (SWARM_EVAL_ENDPOINT, -m).
"""

import asyncio
import os
import re
import shlex
from typing import override

from harbor.agents.installed.base import BaseInstalledAgent
from harbor.agents.installed.node_install import nvm_node_install_snippet
from harbor.environments.base import BaseEnvironment
from harbor.models.agent.context import AgentContext

# A workspace that is not a git repository gets one, so swarm has a base to judge against.
_SNAPSHOT = (
    "if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then "
    "git init -q && git add -A && git -c user.name=agent -c user.email=agent@localhost "
    "commit -q --no-verify --allow-empty -m 'Task files before agent run'; fi"
)


class SwarmAgent(BaseInstalledAgent):
    @staticmethod
    @override
    def name() -> str:
        return "swarm-run"

    @override
    def get_version_command(self) -> str | None:
        return ". $HOME/.nvm/nvm.sh >/dev/null 2>&1; swarm --version"

    @override
    async def install(self, environment: BaseEnvironment) -> None:
        await self.ensure_system_dependencies(environment, ("curl", "bash", "git"))
        await environment.upload_file(os.environ["SWARM_EVAL_PACKAGE"], "/tmp/swarm.tgz")
        packages = "/tmp/swarm.tgz"
        # A verifier build that is not on the registry yet is installed from its tarball beside it.
        verifier = os.environ.get("SWARM_EVAL_VERIFIER_PACKAGE")
        if verifier:
            await environment.upload_file(verifier, "/tmp/swarm-verify.tgz")
            packages = "/tmp/swarm-verify.tgz /tmp/swarm.tgz"
        await self.exec_as_agent(
            environment,
            command=f"set -euo pipefail; {nvm_node_install_snippet(24)} && npm install -g {packages} && swarm --version",
        )

    @override
    def populate_context_post_run(self, context: AgentContext) -> None:
        pass

    @override
    async def _salvage(self, environment: BaseEnvironment) -> None:
        found = await self.exec_as_agent(
            environment, command="ls -dt $HOME/.swarm/sessions/*/ | head -1"
        )
        session = (getattr(found, "stdout", "") or "").strip()
        if session:
            await environment.download_dir(session, self.logs_dir / "session")

    async def run(self, instruction: str, environment: BaseEnvironment, context: AgentContext) -> None:
        model = (self.model_name or "").split("/", 1)[-1]
        steps = os.environ.get("SWARM_EVAL_MAX_STEPS", "50")
        # Ollama is reached through its own API, so the run's request pins and thinking level
        # apply; any other server through the OpenAI-compatible endpoint.
        ollama = os.environ.get("SWARM_EVAL_OLLAMA_HOST")
        server = (
            f"OLLAMA_HOST={shlex.quote(ollama)} swarm run {shlex.quote(instruction)} "
            if ollama
            else f"swarm run {shlex.quote(instruction)} --endpoint {shlex.quote(os.environ['SWARM_EVAL_ENDPOINT'])} "
        )
        # The benchmark ends a trial at 50 minutes with nothing delivered, so the run is told 45.
        # The task container is the boundary and holds the task's own environment: there is no
        # container daemon inside it, so the run is on its host and uses what is installed.
        command = (
            f". $HOME/.nvm/nvm.sh >/dev/null 2>&1; {_SNAPSHOT}; {server}"
            # The instruction is an issue pasted whole: its lists are steps and alternatives.
            f"--model {shlex.quote(model)} --host --linked-dependencies --approve auto --accept-authored "
            "--one-requirement "
            f"--context 65536 --no-record --max-minutes 45 --max-steps {shlex.quote(steps)}; "
            # A budget stop exits nonzero, which is an outcome here rather than a harness error.
            'echo "swarm-exit $?"'
        )
        try:
            result = await self.exec_as_agent(environment, command=command)
        except asyncio.CancelledError:
            # The benchmark cut the trial off: the session so far is the only account of why.
            try:
                await asyncio.wait_for(self._salvage(environment), timeout=120)
            except Exception as error:  # noqa: BLE001 - the timeout stays the trial's outcome
                (self.logs_dir / "session-download-error.txt").write_text(repr(error))
            raise
        output = f"{getattr(result, 'stdout', '') or ''}"
        (self.logs_dir / "swarm-run.txt").write_text(output + (getattr(result, "stderr", "") or ""))
        evidence = re.search(r"^evidence\s+(\S+)", output, re.MULTILINE)
        # The session ledger shows why a run stopped; it would otherwise stay in the container. A
        # run that was killed prints no evidence line, and its newest session is taken instead.
        try:
            if evidence is not None:
                await environment.download_dir(evidence.group(1), self.logs_dir / "session")
            else:
                await self._salvage(environment)
        except Exception as error:  # noqa: BLE001 - a missing ledger is noted, never a failed trial
            (self.logs_dir / "session-download-error.txt").write_text(repr(error))
        tokens = re.search(r"^tokens\s+(\d+)", output, re.MULTILINE)
        if tokens is not None:
            # swarm reports one total; it is recorded as input so the runner's sum stays exact.
            context.n_input_tokens = int(tokens.group(1))
            context.n_output_tokens = 0
