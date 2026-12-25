#!/bin/bash
# Run ingestion, transformation and reverse-ETL in order. Each DAG is triggered once, and the next one
# only after Airflow reports success for that exact run. Used by `make run-pipeline` and run_demo.sh.
#
# PIPELINE_TIMEOUT: how many seconds to wait for Airflow to be ready, and for each run (default 1800)

set -euo pipefail

timeout_seconds="${PIPELINE_TIMEOUT:-1800}"
dag_id=""
run_id=""

fail() {
    echo "❌ $1" >&2
    exit 1
}

interrupted() {
    echo "❌ Interrupted at $dag_id, run $run_id. If that run was created, it was not stopped and may still finish. Nothing more was triggered." >&2
    exit "$1"
}

airflow_cli() {
    # -T works without a terminal. timeout ends a command that hangs, not the DAG run.
    docker compose exec -T airflow-scheduler timeout 120 airflow "$@" < /dev/null
}

run_state() {
    airflow_cli dags list-runs --dag-id "$dag_id" --output plain | awk -v id="$run_id" '$2 == id { print $3 }'
}

wait_for_scheduler() {
    # After a start the scheduler first installs packages, then reads the DAGs. Triggering before that fails.
    local deadline=$((SECONDS + timeout_seconds))
    echo "   Waiting for Airflow to load the DAGs"
    until airflow_cli dags details searchflow_reverse_etl > /dev/null 2>&1; do
        [ "$SECONDS" -lt "$deadline" ] || fail "Airflow had not loaded the DAGs after $timeout_seconds seconds. Check: docker compose logs airflow-scheduler. Nothing was triggered."
        sleep 10
    done
}

run_dag() {
    dag_id="$1" run_id="pipeline_$(date -u +%Y%m%dT%H%M%SZ)_$$"
    local state last="" deadline

    echo "   Triggering $dag_id, run $run_id"
    airflow_cli dags trigger --run-id "$run_id" "$dag_id" || fail "Triggering $dag_id failed and was not retried. Check in Airflow whether run $run_id was created anyway."

    deadline=$((SECONDS + timeout_seconds))
    while true; do
        state="$(run_state)" || state=""
        state="${state:-unknown}"
        if [ "$state" != "$last" ]; then
            echo "   $dag_id: $state"
            last="$state"
        fi
        case "$state" in
            success) return ;;
            failed) fail "$dag_id run $run_id failed. Its task logs are in Airflow. Nothing more was triggered." ;;
        esac
        [ "$SECONDS" -lt "$deadline" ] || fail "$dag_id run $run_id was still $state after $timeout_seconds seconds. It was not stopped and may still finish. Nothing more was triggered."
        sleep 10
    done
}

[[ "$timeout_seconds" =~ ^(0|[1-9][0-9]{0,6})$ ]] || fail "PIPELINE_TIMEOUT must be a whole number of seconds, up to 9999999."

wait_for_scheduler

trap 'interrupted 130' INT
trap 'interrupted 143' TERM
trap 'interrupted 129' HUP

echo "⚙️  Ingestion"
run_dag searchflow_ingestion
echo "🔄 Transformation"
run_dag searchflow_transformation
echo "📤 Reverse-ETL"
run_dag searchflow_reverse_etl

trap - INT TERM HUP
echo "✅ Airflow reported success for all three runs. The number of rows loaded or synced was not checked."
