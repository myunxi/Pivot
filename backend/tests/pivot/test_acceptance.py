"""Acceptance execution and result collection."""

import json
import stat
import subprocess
from pathlib import Path

from pivot.acceptance import (
    collect_result,
    failure_feedback,
    run_acceptance,
)


def test_collect_result_prefers_json_summary(tmp_path: Path) -> None:
    workdir = tmp_path / "work"
    workdir.mkdir()
    (workdir / "result.md").write_text("# Done\n\nDetails", encoding="utf-8")
    (workdir / "result.json").write_text(
        json.dumps({"status": "ok", "summary": "一句话摘要"}), encoding="utf-8"
    )

    collected = collect_result(workdir)

    assert collected.result_md == "# Done\n\nDetails"
    assert collected.result_json is not None
    assert collected.summary == "一句话摘要"
    assert collected.diff is None


def test_collect_result_falls_back_to_first_markdown_line(tmp_path: Path) -> None:
    workdir = tmp_path / "work"
    workdir.mkdir()
    (workdir / "result.md").write_text("\n\n## 结果\n\n正文", encoding="utf-8")
    (workdir / "result.json").write_text("{not json", encoding="utf-8")

    collected = collect_result(workdir)

    assert collected.summary == "结果"


def test_collect_result_missing_files(tmp_path: Path) -> None:
    collected = collect_result(tmp_path / "missing")

    assert collected.result_md is None
    assert collected.result_json is None
    assert collected.summary is None
    assert collected.diff is None


def test_collect_result_includes_git_diff(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    repo.mkdir()
    subprocess.run(["git", "-C", str(repo), "init", "-q"], check=True)
    (repo / "a.txt").write_text("one", encoding="utf-8")
    subprocess.run(["git", "-C", str(repo), "add", "a.txt"], check=True)
    subprocess.run(
        [
            "git",
            "-C",
            str(repo),
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@example.com",
            "commit",
            "-qm",
            "init",
        ],
        check=True,
    )
    (repo / "a.txt").write_text("two", encoding="utf-8")

    collected = collect_result(repo)

    assert collected.diff is not None
    assert "## git status --porcelain" in collected.diff
    assert "-one" in collected.diff
    assert "+two" in collected.diff


def test_run_acceptance_stops_at_first_failure(tmp_path: Path) -> None:
    workdir = tmp_path / "work"
    workdir.mkdir()
    log_dir = tmp_path / "logs"

    results = run_acceptance(
        ("printf hello", "exit 3", "printf never"),
        workdir,
        log_dir,
        attempt=1,
    )

    assert [result.exit_code for result in results] == [0, 3]
    assert results[0].output == "hello"
    assert results[0].passed is True
    assert results[1].passed is False
    assert "never" not in results[-1].output
    assert [Path(result.log_path or "").name for result in results] == [
        "attempt-1-1.log",
        "attempt-1-2.log",
    ]
    for result in results:
        path = Path(result.log_path or "")
        assert path.exists()
        assert stat.S_IMODE(path.stat().st_mode) == 0o600


def test_run_acceptance_drops_daemon_session_env(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("VICOA_WS_URL", "ws://cloud.example/ws")
    workdir = tmp_path / "work"
    workdir.mkdir()

    results = run_acceptance(
        ('test -z "$VICOA_WS_URL"',), workdir, tmp_path / "logs", attempt=1
    )

    assert results[0].passed is True


def test_run_acceptance_timeout_kills_the_group(tmp_path: Path) -> None:
    workdir = tmp_path / "work"
    workdir.mkdir()

    results = run_acceptance(
        ("sleep 5",), workdir, tmp_path / "logs", attempt=2, timeout=0.2
    )

    assert results[0].exit_code is None
    assert "timed out after" in results[0].output
    assert Path(results[0].log_path or "").name == "attempt-2-1.log"


def test_run_acceptance_without_commands_does_nothing(tmp_path: Path) -> None:
    assert (
        run_acceptance((), tmp_path, tmp_path / "logs", attempt=1) == []
    )


def test_failure_feedback_contains_command_and_tail(tmp_path: Path) -> None:
    workdir = tmp_path / "work"
    workdir.mkdir()

    results = run_acceptance(
        ("echo broken; exit 1",), workdir, tmp_path / "logs", attempt=1
    )
    feedback = failure_feedback(results)

    assert "退出码 1" in feedback
    assert "$ echo broken; exit 1" in feedback
    assert "broken" in feedback


def test_failure_feedback_without_failed_command() -> None:
    assert "没有捕获到失败输出" in failure_feedback([])
