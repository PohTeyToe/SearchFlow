"""Run the README download command in a disposable clone with a fake network."""

import os
import shutil
import subprocess
from pathlib import Path


def test_hotel_only_saves_hotels_csv_under_the_benchmark_name_once(tmp_path):
    script = Path("scripts/download_datasets.sh")
    (tmp_path / "scripts").mkdir()
    shutil.copy(Path(__file__).resolve().parents[1] / script, tmp_path / script)
    curl = tmp_path / "curl"
    curl.write_text("""#!/bin/bash
set -eu
echo "$@" >> calls
while [[ $1 != -o ]]; do shift; done
[[ $3 == */2020-02-11/hotels.csv ]]
printf 'adults,is_canceled\\n1,0\\n' > "$2"
""")
    curl.chmod(0o755)
    git = tmp_path / "git"
    git.write_text("#!/bin/bash\necho git >> calls\nexit 1\n")
    git.chmod(0o755)
    for _ in range(2):
        subprocess.run(["bash", str(script), "--hotel-only"], cwd=tmp_path, check=True,
                       env=dict(os.environ, PATH=f"{tmp_path}:{os.environ['PATH']}"), timeout=10)
    assert len((tmp_path / "calls").read_text().splitlines()) == 1
    assert (tmp_path / "data/raw/hotel_bookings.csv").read_text() == "adults,is_canceled\n1,0\n"
    assert not (tmp_path / "data/raw/booking_com").exists()
    assert not (tmp_path / "data/raw/airbnb_reviews").exists()
