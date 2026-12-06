"""Acceptance execution and result collection for one finished ticket.

The verifier runs *after* the agent's session ends, in the ticket's work
directory. It trusts files (``result.md`` / ``result.json``) and process exit
codes — never the agent's own claim of success.

Acceptance commands come from the rule configuration, not from the web
request, so the web layer cannot inject arbitrary shell here. Each command
runs in its own process group so a timeout can kill the whole tree instead of
leaving a stray build behind.
"""

from __future__ import annotations

import os
import signal
import subprocess
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

DEFAULT_COMMAND_TIMEOUT = 600.0
MAX_OUTPUT_CHARS = 64 * 1024
MAX_RESULT_MD_CHARS = 256 * 1024
MAX_RESULT_JSON_CHARS = 256 * 1024
MAX_DIFF_CHARS = 512 * 1024
SUMMARY_CHARS = 200


@dataclass(frozen=True)
class CommandResult:
    command: str
    exit_code: int | None
    duration_ms: int
    output: str
    log_path: str | None
    started_at: str
    finished_at: str

    @property
    def passed(self) -> bool:
        return self.exit_code == 0


@dataclass(frozen=True)
class CollectedResult:
    result_md: str | None
    result_json: str | None
    summary: str | None
    diff: str | None


def collect_result(workdir: Path) -> CollectedResult:
    """Read the agent's deliverables and the worktree diff, with size caps."""
    result_md = _read_capped(workdir / "result.md", MAX_RESULT_MD_CHARS)
    result_json = _read_capped(workdir / "result.json", MAX_RESULT_JSON_CHARS)
    return CollectedResult(
        result_md=result_md,
        result_json=result_json,
        summary=_summary(result_md, result_json),
        diff=_git_diff(workdir),
    )


def run_acceptance(
    commands: tuple[str, ...],
    workdir: Path,
    log_dir: Path,
    *,
    attempt: int,
    timeout: float = DEFAULT_COMMAND_TIMEOUT,
) -> list[CommandResult]:
    """Run every command in order; stop at the first failure.

    Stopping early keeps the failure feedback focused and avoids running a
    slow suite after the contract is already known to be broken.
    """
    results: list[CommandResult] = []
    if not commands:
        return results
    log_dir.mkdir(parents=True, exist_ok=True)
    os.chmod(log_dir, 0o700)

    for index, command in enumerate(commands, start=1):
        result = _run_one(
            command,
            workdir=workdir,
            log_path=log_dir / f"attempt-{attempt}-{index}.log",
            timeout=timeout,
        )
        results.append(result)
        if not result.passed:
            break
    return results


def failure_feedback(results: list[CommandResult]) -> str:
    """Human/agent readable summary of the failing acceptance command."""
    failed = next((result for result in results if not result.passed), None)
    if failed is None:
        return "验收未通过，但没有捕获到失败输出。"
    status = (
        "超时"
        if failed.exit_code is None
        else f"退出码 {failed.exit_code}"
    )
    tail = "\n".join(failed.output.strip().splitlines()[-40:])
    return (
        f"验收命令未通过（{status}）：\n"
        f"$ {failed.command}\n\n"
        f"{tail or '（无输出）'}"
    )


def _run_one(
    command: str,
    *,
    workdir: Path,
    log_path: Path,
    timeout: float,
) -> CommandResult:
    started = time.monotonic()
    started_at = _iso_now()
    timed_out = False
    process = subprocess.Popen(
        ["/bin/sh", "-c", command],
        cwd=str(workdir),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=_command_env(),
        start_new_session=True,
    )
    try:
        output, _ = process.communicate(timeout=timeout)
        exit_code: int | None = process.returncode
    except subprocess.TimeoutExpired:
        timed_out = True
        _kill_group(process.pid)
        output, _ = process.communicate()
        exit_code = None

    duration_ms = int((time.monotonic() - started) * 1000)
    text = output or ""
    if timed_out:
        text = f"{text}\n[acceptance] timed out after {timeout:.0f}s"
    text = _truncate(text, MAX_OUTPUT_CHARS)

    log_name: str | None = None
    try:
        log_path.write_text(text, encoding="utf-8")
        os.chmod(log_path, 0o600)
        log_name = str(log_path)
    except OSError:
        # Evidence in the database is enough; a missing log file must not
        # turn a passing command into a failing one.
        log_name = None

    return CommandResult(
        command=command,
        exit_code=exit_code,
        duration_ms=duration_ms,
        output=text,
        log_path=log_name,
        started_at=started_at,
        finished_at=_iso_now(),
    )


def _kill_group(pid: int) -> None:
    try:
        os.killpg(pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        try:
            os.kill(pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass


def _command_env() -> dict[str, str]:
    """Child env without the daemon's session wiring.

    ``VICOA_WS_URL`` must not leak into children (direct-mode invariant): it
    would point an unrelated tool at the cloud session.
    """
    env = dict(os.environ)
    env.pop("VICOA_WS_URL", None)
    return env


def _read_capped(path: Path, limit: int) -> str | None:
    try:
        with path.open("r", encoding="utf-8", errors="replace") as handle:
            text = handle.read(limit + 1)
    except OSError:
        return None
    if len(text) > limit:
        return text[:limit] + "\n\n[truncated]"
    return text


def _summary(result_md: str | None, result_json: str | None) -> str | None:
    if result_json:
        import json

        try:
            decoded = json.loads(result_json)
        except json.JSONDecodeError:
            decoded = None
        if isinstance(decoded, dict):
            summary = decoded.get("summary")
            if isinstance(summary, str) and summary.strip():
                return summary.strip()[:SUMMARY_CHARS]
    if not result_md:
        return None
    for line in result_md.splitlines():
        stripped = line.strip().lstrip("#").strip()
        if stripped:
            return stripped[:SUMMARY_CHARS]
    return None


def _git_diff(workdir: Path) -> str | None:
    try:
        status = _run_git(workdir, ["status", "--porcelain"])
        diff = _run_git(workdir, ["diff", "HEAD"])
    except OSError:
        return None
    if status is None and diff is None:
        return None
    parts = []
    if status:
        parts.append("## git status --porcelain\n" + status)
    if diff:
        parts.append("## git diff HEAD\n" + diff)
    return _truncate("\n\n".join(parts), MAX_DIFF_CHARS) or None


def _run_git(workdir: Path, args: list[str]) -> str | None:
    try:
        completed = subprocess.run(
            ["git", "-C", str(workdir), *args],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=30,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if completed.returncode != 0:
        return None
    return completed.stdout


def _iso_now() -> str:
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="seconds")
        .replace("+00:00", "Z")
    )


def _truncate(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    return text[:limit] + "\n\n[truncated]"
