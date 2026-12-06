"""The Markdown output contract rides with every daemon-spawned session."""

from __future__ import annotations

from typing import Any

import pytest

from protocol.output_style import OUTPUT_STYLE
from vicoa.machine_daemon import MachineDaemon

STYLE = OUTPUT_STYLE.strip()


@pytest.fixture
def daemon() -> MachineDaemon:
    return MachineDaemon(api_key="test-key", base_url="http://localhost:0")


def _prompt(daemon: MachineDaemon, metadata: dict[str, Any] | None) -> str | None:
    return daemon._extract_system_prompt(metadata)


def test_missing_metadata_still_gets_the_contract(daemon: MachineDaemon) -> None:
    assert _prompt(daemon, None) == STYLE


def test_empty_metadata_still_gets_the_contract(daemon: MachineDaemon) -> None:
    assert _prompt(daemon, {}) == STYLE
    assert _prompt(daemon, {"system_prompt": "   "}) == STYLE


def test_profile_text_comes_first_and_the_contract_follows(
    daemon: MachineDaemon,
) -> None:
    result = _prompt(daemon, {"system_prompt": "你是数据仓库助手。"})

    assert result == f"你是数据仓库助手。\n\n{STYLE}"
    assert result is not None
    assert result.startswith("你是数据仓库助手。")
    assert result.endswith(STYLE)


def test_profile_already_carrying_the_contract_is_not_duplicated(
    daemon: MachineDaemon,
) -> None:
    profile = f"你是数据仓库助手。\n\n{STYLE}"

    assert _prompt(daemon, {"system_prompt": profile}) == profile
