"""Run `make run-pipeline` and scripts/run_demo.sh offline, with stand-ins for Docker, curl and sleep.

PATH holds only the stand-ins and a few text tools, so no real Docker or service can be reached.
"""

import json
import os
import shutil
import signal
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[1]
DAGS = ["searchflow_ingestion", "searchflow_transformation", "searchflow_reverse_etl"]
ENTRY_POINTS = {"make": ["make", "run-pipeline"], "demo": ["bash", "scripts/run_demo.sh"]}
REAL_TOOLS = ("awk", "bash", "date", "dirname", "make")

if os.name == "nt":
    pytest.skip("needs a Unix shell", allow_module_level=True)

missing = [tool for tool in REAL_TOOLS if not shutil.which(tool)]
if missing:
    reason = f"Missing pipeline test tools: {', '.join(missing)}"
    if os.environ.get("GITHUB_ACTIONS") == "true" and sys.platform == "linux":
        pytest.fail(reason)
    pytest.skip(reason, allow_module_level=True)

# Plays every external command. Airflow answers from scenario.json, and each call is added to log.jsonl.
STAND_IN = f"#!{sys.executable} -I" + """
import json
import os
import signal
import sys
from pathlib import Path

folder = Path(__file__).resolve().parents[1]
name, args = Path(__file__).name, sys.argv[1:]
scenario = json.loads((folder / "scenario.json").read_text())
log_file = folder / "log.jsonl"
earlier = [json.loads(line) for line in log_file.read_text().splitlines()]


def log(*event):
    with log_file.open("a") as f:
        f.write(json.dumps(event) + "\\n")


def option(flag):
    return args[args.index(flag) + 1] if flag in args else None


def interrupt(sent):
    if sent == "SIGINT":  # Ctrl+C reaches every process in the terminal's group
        os.killpg(os.getpgrp(), signal.SIGINT)
    if sent == "SIGTERM":  # kill reaches only the command that was started
        os.kill(os.getpgrp(), signal.SIGTERM)


if name in ("curl", "sleep") or [name, *args] in (["docker", "info"], ["docker", "compose", "up", "-d"]):
    log(name, *args)
elif args[:2] == ["compose", "exec"] and "event-generator" in args:
    log("generate")
elif "details" in args:
    log("ready?")
    sys.exit(1 if sum(event == ["ready?"] for event in earlier) < scenario["not_ready"] else 0)
elif "trigger" in args:
    dag = args[-1]
    log("trigger", dag, option("--run-id"))
    interrupt(scenario["trigger_sends"])
    sys.exit(1 if dag == scenario["trigger_fails"] else 0)
elif "list-runs" in args:
    dag = option("--dag-id")
    states = scenario["states"].get(dag, ["success"])
    polls = sum(event[:2] == ["poll", dag] for event in earlier)
    state = states[min(polls, len(states) - 1)]
    run_id = [event[2] for event in earlier if event[:2] == ["trigger", dag]][-1]
    log("poll", dag, state)
    if state == "error":
        sys.exit("stand-in: cannot reach the scheduler")
    interrupt(state)
    rows = [(other, scenario["other_runs"]) for other in (
        "scheduled__2026-12-24T07:00:00+00:00", "pipeline_20200101T000000Z_1", f"{run_id}0", f"x{run_id}"
    )]
    if state != "absent":
        rows.append((run_id, "running" if state.startswith("SIG") else state))
    print("dag_id  run_id  state  execution_date")
    for row in rows:
        print(dag, *row, "2026-12-24T07:00:00+00:00", sep="  ")
else:
    log("unexpected", *args)
    sys.exit(99)
"""


@pytest.fixture(params=ENTRY_POINTS)
def run(request, tmp_path):
    """Return a function that runs one entry point in a copy of the files it needs."""
    tools = tmp_path / "bin"
    tools.mkdir()
    for tool in REAL_TOOLS:
        (tools / tool).symlink_to(shutil.which(tool))
    for tool in ("curl", "docker", "sleep"):
        (tools / tool).write_text(STAND_IN)
        (tools / tool).chmod(0o755)

    repo = tmp_path / "repo"
    (repo / "scripts").mkdir(parents=True)
    shutil.copy(ROOT / "Makefile", repo)
    for script in ("run_demo.sh", "run_pipeline.sh"):
        shutil.copy(ROOT / "scripts" / script, repo / "scripts")

    def run_entry_point(states=None, other_runs="success", trigger_fails=None, trigger_sends=None, not_ready=0, limit=None):
        """States are what each poll of a DAG's new run returns. The last one repeats."""
        scenario = {
            "states": states or {},
            "other_runs": other_runs,
            "trigger_fails": trigger_fails,
            "trigger_sends": trigger_sends,
            "not_ready": not_ready,
        }
        (tmp_path / "scenario.json").write_text(json.dumps(scenario))
        log_file = tmp_path / "log.jsonl"
        log_file.write_text("")
        process = subprocess.Popen(
            ENTRY_POINTS[request.param],
            cwd=repo,
            env={"PATH": str(tools)} | ({} if limit is None else {"PIPELINE_TIMEOUT": limit}),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            encoding="utf-8",
            start_new_session=True,
            # A background job can start with Ctrl+C ignored, which bash would inherit
            preexec_fn=lambda: signal.signal(signal.SIGINT, signal.SIG_DFL),
        )
        try:
            out, err = process.communicate(timeout=60)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.communicate()
            raise
        events = [json.loads(line) for line in log_file.read_text().splitlines()]
        assert not [event for event in events if event[0] == "unexpected"]
        return SimpleNamespace(
            code=process.returncode,
            out=out,
            err=err,
            airflow=[event for event in events if event[0] in ("trigger", "poll")],
            triggered=[event[1] for event in events if event[0] == "trigger"],
        )

    return run_entry_point


def _assert_stopped(result, triggered, message):
    assert result.code != 0
    assert result.triggered == triggered
    assert "reported success" not in result.out
    assert "complete!" not in result.out.lower()
    assert message in result.err


def test_each_run_succeeds_before_the_next_trigger(run):
    result = run({dag: ["queued", "running", "success"] for dag in DAGS}, other_runs="failed")
    assert result.code == 0, result.err
    assert [event[1:] if event[0] == "poll" else event[:2] for event in result.airflow] == [
        step
        for dag in DAGS
        for step in (["trigger", dag], [dag, "queued"], [dag, "running"], [dag, "success"])
    ]
    assert "Airflow reported success for all three runs. The number of rows loaded or synced was not checked." in result.out


@pytest.mark.parametrize("failing", range(3))
def test_failed_run_stops_the_pipeline(run, failing):
    result = run({DAGS[failing]: ["running", "failed"]})
    _assert_stopped(result, DAGS[: failing + 1], f"{DAGS[failing]} run pipeline_")
    assert " failed. " in result.err


@pytest.mark.parametrize(
    ("state", "reported"), [("queued", "queued"), ("running", "running"), ("absent", "unknown"), ("error", "unknown")]
)
def test_unfinished_run_reaches_the_time_limit(run, state, reported):
    result = run({DAGS[0]: [state]}, limit="1")
    _assert_stopped(result, DAGS[:1], f"was still {reported} after 1 seconds. It was not stopped")


def test_state_that_cannot_be_read_is_asked_again(run):
    result = run({DAGS[0]: ["error", "absent", "running", "success"]}, other_runs="failed")
    assert result.code == 0, result.err
    assert result.triggered == DAGS
    assert [event[2] for event in result.airflow if event[:2] == ["poll", DAGS[0]]] == [
        "error", "absent", "running", "success"
    ]


def test_waits_until_airflow_has_loaded_the_dags(run):
    result = run(not_ready=3)
    assert result.code == 0, result.err
    assert result.triggered == DAGS


def test_airflow_that_never_loads_the_dags_triggers_nothing(run):
    _assert_stopped(run(not_ready=10**9, limit="1"), [], "Airflow had not loaded the DAGs after 1 seconds.")


def test_failed_trigger_is_not_retried(run):
    result = run(trigger_fails=DAGS[1], limit="1")
    _assert_stopped(result, DAGS[:2], f"Triggering {DAGS[1]} failed and was not retried.")
    assert result.airflow[-1][0] == "trigger"


@pytest.mark.parametrize("during", ["trigger", "poll"])
@pytest.mark.parametrize("sent", ["SIGINT", "SIGTERM"])
def test_interruption_triggers_nothing_more(run, sent, during):
    # The later polls leave time for the signal to arrive, and end a pipeline that ignored it
    later = [*["running"] * 20, "success"]
    if during == "trigger":
        result = run({DAGS[0]: later}, trigger_sends=sent)
    else:
        result = run({DAGS[0]: [sent, *later]})
    _assert_stopped(result, DAGS[:1], f"Interrupted at {DAGS[0]}, run pipeline_")


def test_invalid_time_limit_triggers_nothing(run):
    _assert_stopped(run(limit="5m"), [], "PIPELINE_TIMEOUT must be a whole number of seconds")
