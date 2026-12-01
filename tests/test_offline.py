import pytest

from yt_tools.ids import parse_video_id
from yt_tools.metadata import _chapters_from_description
from yt_tools.transcript import Segment, Transcript, fmt_time


@pytest.mark.parametrize("v", [
    "Ol9RGLf5Q8k",
    "https://www.youtube.com/watch?v=Ol9RGLf5Q8k&t=10s",
    "https://youtu.be/Ol9RGLf5Q8k?si=abc",
    "https://m.youtube.com/shorts/Ol9RGLf5Q8k",
    "youtube.com/embed/Ol9RGLf5Q8k",
])
def test_ids(v):
    assert parse_video_id(v) == "Ol9RGLf5Q8k"


def test_bad_id():
    with pytest.raises(ValueError):
        parse_video_id("https://example.com/watch?v=Ol9RGLf5Q8k")


def test_fmt_time():
    assert fmt_time(65) == "1:05"
    assert fmt_time(3725) == "1:02:05"


def test_timestamped_chunks():
    t = Transcript("x" * 11, "en", True, [Segment("a", 0, 5), Segment("b", 10, 5), Segment("c", 31, 5)])
    assert t.timestamped(30) == "[0:00] a b\n[0:31] c"


def test_chapters():
    desc = "intro\n0:00 Start\n1:30 - Middle\n1:02:00 End"
    assert [c["start"] for c in _chapters_from_description(desc)] == [0, 90, 3720]
    assert _chapters_from_description("1:00 no zero") == []


def test_native_host_parses_cli_reply():
    from yt_tools.native_host import parse_reply

    r = parse_reply('Here you go:\n```json\n{"summary": ["A", "B"], "cards": ['
                    '{"start": "3:00", "title": "Two", "points": ["x"]},'
                    '{"start": 0, "title": "One", "points": ["y"]}]}\n```')
    assert r["summary"] == "* A\n* B"
    assert [(c["start"], c["title"]) for c in r["cards"]] == [(0, "One"), (180, "Two")]
