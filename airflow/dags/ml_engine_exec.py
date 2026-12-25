"""Run ML engine modules from Airflow tasks.

The ML code, its packages and the models the API serves live in the ml-engine
container, not in Airflow's. Tasks therefore run there, like ``docker exec``,
through the Docker socket that docker-compose.yml mounts for this purpose.

This uses the Docker library because the ``docker`` command in the Airflow 2.8
image is too old for Docker 29.
"""

ML_ENGINE_CONTAINER = "searchflow-ml-engine"


def _ml_engine():
    import docker

    # No read timeout: training can be silent for minutes.
    client = docker.DockerClient(
        base_url="unix:///var/run/docker.sock", version="auto", timeout=None
    )
    return client.containers.get(ML_ENGINE_CONTAINER)


def run_in_ml_engine(module, *args):
    """Run ``python -m module args`` in ml-engine; raise if it does not exit 0."""
    container = _ml_engine()
    api = container.client.api
    exec_id = api.exec_create(container.id, ["python", "-u", "-m", module, *args])["Id"]
    for chunk in api.exec_start(exec_id, stream=True):
        print(chunk.decode(errors="replace"), end="")

    exit_code = api.exec_inspect(exec_id)["ExitCode"]
    if exit_code != 0:
        raise RuntimeError(f"{module} exited with code {exit_code} in {ML_ENGINE_CONTAINER}")


def restart_ml_engine():
    """Restart the API, which only reads its models at startup."""
    _ml_engine().restart()
