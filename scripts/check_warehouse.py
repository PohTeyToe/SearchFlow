"""Run the dbt suite against disposable generated events and mock hotel rows.

Run from the repository root with python -m scripts.check_warehouse.
Pass --snapshot FILE to save the test results in the dashboard format.
"""

import argparse
import csv
import json
import os
import random
import subprocess
from contextlib import ExitStack
from itertools import chain, islice
from pathlib import Path
from tempfile import TemporaryDirectory

from event_generator.src.config import Config
from event_generator.src.generator import EventGenerator
from scripts.load_hotel_bookings import COLUMNS, load
from scripts.load_to_duckdb import load_jsonl_to_duckdb

PROJECT = Path(__file__).resolve().parents[1] / "dbt_transform"
EVENT_COUNT = 10_000


def seed(data: Path) -> None:
    """Exercise the same loaders used by the local warehouse."""
    random.seed(42)
    generator = EventGenerator(Config())
    raw = data / "raw"
    raw.mkdir()
    with ExitStack() as stack:
        files = {
            name: stack.enter_context((raw / f"{name}_events.jsonl").open("w"))
            for name in ("search", "click", "conversion")
        }
        # Keep this case in its own funnel slice so dbt tests see two
        # bookings on one click, even when thousands of other rows are present.
        common = dict(timestamp="2024-01-01T12:00:00", session_id="repeat", user_id="repeat")
        repeat = [
            dict(event_type="search", event_id="s", query="Rome", platform="web",
                 device_type="desktop", utm_campaign="repeat-booking-fixture"),
            dict(event_type="click", event_id="c", search_event_id="s", result_position=1,
                 result_type="hotel", result_destination="Rome"),
            *(dict(event_type="conversion", event_id=key, click_event_id="c",
                   booking_value=25, commission=2, product_type="hotel") for key in ("a", "b")),
        ]
        for row in repeat:
            print(json.dumps({**common, **row}), file=files[row["event_type"]])
        sessions = (generator.generate_session() for _ in range(EVENT_COUNT))
        for event in islice(chain.from_iterable(sessions), EVENT_COUNT - len(repeat)):
            print(json.dumps(event), file=files[event["event_type"]])
    counts = load_jsonl_to_duckdb(data)
    if sum(counts.values()) != EVENT_COUNT:
        raise RuntimeError(f"Unexpected event counts: {counts}")

    # Exercise the independent ML mart without downloading the training data.
    bookings = raw / "bookings.csv"
    with bookings.open("w", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(COLUMNS)
        writer.writerow([0, 5, 1, 2, 2, None, 0, "Direct", 0, 0, 0, 0,
                         "No Deposit", 0, "Transient", 75.0, 1])
        writer.writerow([1, 90, 0, 0, 1, 1, 0, "Groups", 1, 1, 3, 1,
                         "Non Refund", 2, "Group", 120.0, 0])
    load(str(bookings), str(data / "searchflow.duckdb"))


def test_results(target: Path) -> list[dict]:
    """Convert dbt's result and lineage files, preserving actual test timings."""
    manifest = json.loads((target / "manifest.json").read_text())
    results = json.loads((target / "run_results.json").read_text())["results"]
    tests = []
    for result in results:
        uid = result["unique_id"]
        if result["status"] not in ("pass", "success"):
            raise RuntimeError(f"{uid}: {result['status']} {result['message']}")
        if uid.startswith("unit_test."):
            node = manifest["unit_tests"][uid]
            model = node["model"]
        elif uid.startswith("test."):
            node = manifest["nodes"][uid]
            parent = node["depends_on"]["nodes"][0]
            model = ".".join(parent.split(".")[2:])
        else:
            continue
        tests.append(dict(testName=node["name"], model=model, status=result["status"],
                          executionTime=round(result["execution_time"], 2)))
    if not tests:
        raise RuntimeError("dbt ran no tests")
    return sorted(tests, key=lambda test: test["testName"])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot", type=Path)
    args = parser.parse_args()
    with TemporaryDirectory() as folder:
        data = Path(folder)
        seed(data)
        env = dict(os.environ, DBT_TARGET_PATH=str(data / "target"), DUCKDB_PATH=str(data / "searchflow.duckdb"))
        for command in ("deps", "build"):
            subprocess.run(
                ["dbt", command, "--profiles-dir", "."],
                cwd=PROJECT, env=env, check=True,
            )
        tests = test_results(data / "target")
        print(f"{len(tests)} dbt tests passed on {EVENT_COUNT:,} generated events and two hotel fixtures")
        if args.snapshot:
            lines = [json.dumps(test) for test in tests]
            args.snapshot.write_text("[\n  " + ",\n  ".join(lines) + "\n]\n")


if __name__ == "__main__":
    main()
