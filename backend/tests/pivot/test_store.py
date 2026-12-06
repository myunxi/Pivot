"""Pivot SQLite store: idempotent events, ticket lifecycle, runs/audit, work dir."""

import stat
from pathlib import Path

import pytest

from pivot.errors import EventNotFoundError, TicketNotFoundError
from pivot.model import TicketState
from pivot.store import PivotStore


@pytest.fixture
def store(tmp_path: Path):
    instance = PivotStore(tmp_path / "store.db", data_dir=tmp_path / "data")
    yield instance
    instance.close()


def add_event(store: PivotStore, *, key: str = "k1", event_type: str = "demo"):
    return store.add_event(
        source="manual",
        source_key=key,
        event_type=event_type,
        subject="A subject",
        summary="A summary",
        detail="A detail",
        link="https://example.com",
    )


def create_ticket(store: PivotStore, event_id: str, **overrides):
    values = {
        "event_id": event_id,
        "rule": "demo-rule",
        "title": "Ticket title",
        "cwd": "/tmp/project",
        "agent": "claude",
    }
    values.update(overrides)
    return store.create_ticket(**values)


def test_add_event_is_idempotent(store: PivotStore) -> None:
    first, created = add_event(store)
    again, created_again = add_event(store)

    assert created is True
    assert created_again is False
    assert again.id == first.id
    assert again.subject == "A subject"
    assert again.event_type == "demo"


def test_same_key_different_source_is_a_new_event(store: PivotStore) -> None:
    first, _ = store.add_event(source="manual", source_key="k1", event_type="a")
    second, created = store.add_event(source="webhook", source_key="k1", event_type="a")

    assert created is True
    assert second.id != first.id


@pytest.mark.parametrize(
    ("kwargs", "needle"),
    [
        ({"source": "", "source_key": "k", "event_type": "a"}, "source"),
        ({"source": "manual", "source_key": "", "event_type": "a"}, "source_key"),
        ({"source": "manual", "source_key": "k", "event_type": " "}, "event_type"),
        (
            {"source": "manual", "source_key": "k", "event_type": "a", "hops": -1},
            "hops",
        ),
    ],
)
def test_add_event_validates(store: PivotStore, kwargs: dict, needle: str) -> None:
    with pytest.raises(ValueError, match=needle):
        store.add_event(**kwargs)


def test_create_and_get_ticket(store: PivotStore) -> None:
    event, _ = add_event(store)

    ticket = create_ticket(store, event.id)
    fetched = store.get_ticket(ticket.id)

    assert ticket.id.startswith("tkt-")
    assert ticket.state == TicketState.QUEUED.value
    assert ticket.agent_instance_id is None
    assert ticket.needs_human_since is None
    assert fetched == ticket


def test_create_ticket_requires_known_event(store: PivotStore) -> None:
    with pytest.raises(EventNotFoundError, match="evt-missing"):
        create_ticket(store, "evt-missing")


def test_update_ticket_lifecycle(store: PivotStore) -> None:
    event, _ = add_event(store)
    ticket = create_ticket(store, event.id)

    running = store.update_ticket(
        ticket.id,
        state=TicketState.RUNNING,
        agent_instance_id="inst-1",
        worktree_path="/tmp/worktree",
    )
    assert running.state == "running"
    assert running.agent_instance_id == "inst-1"
    assert running.worktree_path == "/tmp/worktree"
    assert running.updated_at >= ticket.updated_at

    waiting = store.update_ticket(
        ticket.id,
        state=TicketState.NEEDS_HUMAN,
        needs_human_since="2026-11-17T00:00:00Z",
    )
    assert waiting.needs_human_since == "2026-11-17T00:00:00Z"

    cleared = store.update_ticket(ticket.id, needs_human_since=None)
    assert cleared.needs_human_since is None
    assert cleared.state == TicketState.NEEDS_HUMAN.value


def test_update_unknown_ticket(store: PivotStore) -> None:
    with pytest.raises(TicketNotFoundError, match="tkt-missing"):
        store.update_ticket("tkt-missing", state=TicketState.RUNNING)


def test_update_rejects_unknown_state(store: PivotStore) -> None:
    event, _ = add_event(store)
    ticket = create_ticket(store, event.id)

    with pytest.raises(ValueError, match="state"):
        store.update_ticket(ticket.id, state="wandering")


def test_transition_ticket_is_compare_and_set(store: PivotStore) -> None:
    event, _ = add_event(store)
    ticket = create_ticket(store, event.id)

    moved = store.transition_ticket(
        ticket.id, from_states={"queued"}, state=TicketState.RUNNING
    )
    stale = store.transition_ticket(
        ticket.id, from_states={"queued"}, state=TicketState.DONE
    )

    assert moved is not None
    assert moved.state == "running"
    assert stale is None
    assert store.require_ticket(ticket.id).state == "running"

    with pytest.raises(ValueError, match="from_states"):
        store.transition_ticket(ticket.id, from_states=set(), state=TicketState.DONE)
    with pytest.raises(TicketNotFoundError):
        store.transition_ticket(
            "tkt-missing", from_states={"running"}, state=TicketState.DONE
        )


def test_list_tickets_filters_orders_and_limits(store: PivotStore) -> None:
    event, _ = add_event(store)
    first = create_ticket(store, event.id, title="first")
    second = create_ticket(store, event.id, title="second")
    third = create_ticket(store, event.id, title="third")
    store.update_ticket(second.id, state=TicketState.RUNNING)

    all_tickets = store.list_tickets()
    limited = store.list_tickets(limit=2)
    running = store.list_tickets(state=TicketState.RUNNING)

    assert [ticket.id for ticket in all_tickets] == [third.id, second.id, first.id]
    assert [ticket.id for ticket in limited] == [third.id, second.id]
    assert [ticket.id for ticket in running] == [second.id]


@pytest.mark.parametrize("limit", [0, -1])
def test_list_tickets_rejects_bad_limit(store: PivotStore, limit: int) -> None:
    with pytest.raises(ValueError, match="limit"):
        store.list_tickets(limit=limit)


def test_runs_and_audit(store: PivotStore) -> None:
    event, _ = add_event(store)
    ticket = create_ticket(store, event.id)

    run = store.add_run(ticket.id, status="spawning", attempt=1)
    assert run.id.startswith("run-")
    assert run.status == "spawning"

    finished = store.finish_run(run.id, status="failed", error="boom")
    assert finished.status == "failed"
    assert finished.error == "boom"
    assert finished.finished_at is not None

    store.audit(
        actor="dashboard", action="ticket.created", ticket_id=ticket.id, detail="x"
    )
    store.audit(actor="engine", action="ticket.dispatched")

    ticket_audit = store.list_audit(ticket.id)
    all_audit = store.list_audit()

    assert [entry.action for entry in ticket_audit] == ["ticket.created"]
    assert [entry.action for entry in all_audit] == [
        "ticket.dispatched",
        "ticket.created",
    ]


def test_finish_unknown_run(store: PivotStore) -> None:
    with pytest.raises(ValueError, match="run-unknown"):
        store.finish_run("run-unknown", status="done")


def test_delete_ticket_removes_records(store: PivotStore) -> None:
    event, _ = add_event(store)
    ticket = create_ticket(store, event.id)
    store.add_run(ticket.id, status="running")
    store.audit(actor="dashboard", action="ticket.created", ticket_id=ticket.id)
    store.save_ticket_result(
        ticket.id,
        summary="done",
        result_md="# Result",
        result_json=None,
        diff="diff",
        human_review=("check",),
    )
    store.add_acceptance_run(
        ticket.id,
        attempt=1,
        command="pytest",
        exit_code=0,
        duration_ms=5,
        output="ok",
        log_path=None,
        started_at="2026-11-19T00:00:00Z",
        finished_at="2026-11-19T00:00:01Z",
    )

    assert store.delete_ticket(ticket.id) is True
    assert store.delete_ticket(ticket.id) is False
    assert store.get_ticket(ticket.id) is None
    assert store.list_runs(ticket.id) == []
    assert store.list_audit(ticket.id) == []
    assert store.get_ticket_result(ticket.id) is None
    assert store.list_acceptance_runs(ticket.id) == []
    assert store.get_event(event.id) is None


def test_ticket_result_roundtrip(store: PivotStore) -> None:
    event, _ = add_event(store)
    ticket = create_ticket(store, event.id)

    saved = store.save_ticket_result(
        ticket.id,
        summary="summary",
        result_md="# Result",
        result_json='{"status": "done"}',
        diff="diff --git",
        human_review=("抽查样本", "确认假设"),
    )

    assert saved.ticket_id == ticket.id
    assert saved.result_md == "# Result"
    assert saved.human_review == ("抽查样本", "确认假设")
    assert store.get_ticket_result(ticket.id) == saved

    replaced = store.save_ticket_result(
        ticket.id,
        summary=None,
        result_md=None,
        result_json=None,
        diff=None,
        human_review=(),
    )
    assert replaced.summary is None
    assert replaced.human_review == ()
    assert store.get_ticket_result(ticket.id) == replaced


def test_ticket_result_requires_known_ticket(store: PivotStore) -> None:
    with pytest.raises(TicketNotFoundError):
        store.save_ticket_result(
            "tkt-missing",
            summary=None,
            result_md=None,
            result_json=None,
            diff=None,
            human_review=(),
        )


def test_acceptance_runs_roundtrip(store: PivotStore) -> None:
    event, _ = add_event(store)
    ticket = create_ticket(store, event.id)

    first = store.add_acceptance_run(
        ticket.id,
        attempt=1,
        command="pytest -q",
        exit_code=1,
        duration_ms=120,
        output="1 failed",
        log_path="/tmp/one.log",
        started_at="2026-11-19T00:00:00Z",
        finished_at="2026-11-19T00:00:01Z",
    )
    second = store.add_acceptance_run(
        ticket.id,
        attempt=2,
        command="pytest -q",
        exit_code=0,
        duration_ms=80,
        output="1 passed",
        log_path="/tmp/two.log",
        started_at="2026-11-19T00:01:00Z",
        finished_at="2026-11-19T00:01:01Z",
    )

    assert first.id.startswith("acc-")
    assert store.list_acceptance_runs(ticket.id) == [first, second]


def test_list_tickets_by_states(store: PivotStore) -> None:
    event, _ = add_event(store)
    running = create_ticket(store, event.id, title="running")
    review = create_ticket(store, event.id, title="review")
    store.update_ticket(running.id, state=TicketState.RUNNING)
    store.update_ticket(review.id, state=TicketState.REVIEW)

    watched = store.list_tickets_by_states({"running", "spawning"})

    assert [ticket.id for ticket in watched] == [running.id]
    assert store.list_tickets_by_states(set()) == []


def test_v1_store_migrates_to_v2(tmp_path: Path) -> None:
    path = tmp_path / "store.db"
    first = PivotStore(path, data_dir=tmp_path / "data")
    event, _ = add_event(first)
    ticket = create_ticket(first, event.id)
    first.close()

    import sqlite3

    conn = sqlite3.connect(path)
    conn.execute("DROP TABLE acceptance_runs")
    conn.execute("DROP TABLE ticket_results")
    conn.execute("PRAGMA user_version = 1")
    conn.commit()
    conn.close()

    second = PivotStore(path, data_dir=tmp_path / "data")
    try:
        assert second.get_ticket(ticket.id) is not None
        result = second.save_ticket_result(
            ticket.id,
            summary="migrated",
            result_md=None,
            result_json=None,
            diff=None,
            human_review=(),
        )
        assert result.summary == "migrated"
    finally:
        second.close()

    conn = sqlite3.connect(path)
    try:
        version = int(conn.execute("PRAGMA user_version").fetchone()[0])
    finally:
        conn.close()
    assert version == 2


def test_write_input_creates_private_files(store: PivotStore, tmp_path: Path) -> None:
    event, _ = add_event(store)
    ticket = create_ticket(store, event.id)

    path = store.write_input(ticket.id, "# Task\n\ndo it")

    assert path == tmp_path / "data" / "work" / ticket.id / "input.md"
    assert path.read_text(encoding="utf-8") == "# Task\n\ndo it"
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert stat.S_IMODE(path.parent.stat().st_mode) == 0o700


def test_remove_work_dir(store: PivotStore, tmp_path: Path) -> None:
    event, _ = add_event(store)
    ticket = create_ticket(store, event.id)
    path = store.write_input(ticket.id, "x")

    store.remove_work_dir(ticket.id)

    assert not path.parent.exists()
    assert (tmp_path / "data" / "work").is_dir()


@pytest.mark.parametrize("bad", ["../escape", "a/b", "..", ""])
def test_work_dir_rejects_unsafe_ids(store: PivotStore, bad: str) -> None:
    with pytest.raises(ValueError, match="ticket id"):
        store.work_dir(bad)


def test_store_persists_across_reopen(tmp_path: Path) -> None:
    path = tmp_path / "store.db"
    first = PivotStore(path, data_dir=tmp_path / "data")
    event, _ = add_event(first)
    ticket = create_ticket(first, event.id)
    first.close()

    second = PivotStore(path, data_dir=tmp_path / "data")
    try:
        assert second.get_ticket(ticket.id) == ticket
        assert second.get_event(event.id) is not None
    finally:
        second.close()


def test_cron_state_roundtrip(store: PivotStore) -> None:
    assert store.get_cron_state("nightly") is None

    store.set_cron_state("nightly", "2026-11-16T09:00:00Z")

    assert store.get_cron_state("nightly") == "2026-11-16T09:00:00Z"

    store.set_cron_state("nightly", "2026-11-17T09:00:00Z")

    assert store.get_cron_state("nightly") == "2026-11-17T09:00:00Z"
    assert store.get_cron_state("other") is None


def test_cron_state_validates(store: PivotStore) -> None:
    with pytest.raises(ValueError, match="rule"):
        store.get_cron_state("")
    with pytest.raises(ValueError, match="last_fired_at"):
        store.set_cron_state("nightly", "")


def test_memory_store() -> None:
    instance = PivotStore(":memory:")
    try:
        event, created = add_event(instance)
        assert created is True
        assert instance.get_event(event.id) == event
    finally:
        instance.close()
