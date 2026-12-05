"""When the files on the data manager page were written."""

import datetime
import os

from rsptx.author_server_api.main import file_times


def test_files_are_sorted_with_utc_times(tmp_path):
    (tmp_path / "b.csv.zip").write_text("b")
    (tmp_path / "a.csv.zip").write_text("a")
    os.utime(tmp_path / "a.csv.zip", (0, 1764889522))
    times = file_times(tmp_path)
    assert [f.name for f in times] == ["a.csv.zip", "b.csv.zip"]
    assert times[tmp_path / "a.csv.zip"] == datetime.datetime(
        2025, 12, 4, 23, 5, 22, tzinfo=datetime.timezone.utc
    )


def test_missing_folder_has_no_files(tmp_path):
    assert file_times(tmp_path / "nothing-here") == {}
