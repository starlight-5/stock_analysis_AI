import pytest

from stockml.collect import outlook

RELEASE = """<html><body>
<p>Acme Reports Record Results and Raises 2027 Guidance</p>
<p>SAN JOSE, Dec. 9, 2026 - Acme today reported revenue of $6.87 billion for fiscal 2026.</p>
<p><b>Financial Targets</b></p>
<table><tr><td>Total revenue</td><td>$27.90 billion to $28.10 billion</td></tr></table>
<p>For FY2027, we expect ending ARR to grow approximately 3%.</p>
<p>Forward-Looking Statements</p><p>We expect 2027 growth of 99% (boilerplate).</p>
</body></html>"""


def test_takes_outlook_section_not_title_or_boilerplate():
    text = outlook.extract(RELEASE)
    assert text.startswith("Financial Targets")
    assert "$27.90 billion to $28.10 billion" in text
    assert "approximately 3%" in text
    assert "today reported" not in text
    assert "99%" not in text


def test_falls_back_to_forward_sentences_and_ignores_past():
    doc = "<p>Revenue was $5 billion, exceeding guidance for 2026.</p><p>The company now expects full year 2026 earnings of at least $20.50 per share.</p>"
    assert outlook.extract(doc) == "The company now expects full year 2026 earnings of at least $20.50 per share."


def test_empty_when_no_outlook():
    assert outlook.extract("<p>Net income was $14 billion in the third quarter of 2026.</p>") == ""


def test_latest_release_and_exhibit():
    sub = {"filings": {"form": ["8-K", "8-K", "10-Q"], "items": ["5.02", "2.02,9.01", ""],
                       "filingDate": ["2026-12-20", "2026-12-09", "2026-12-21"], "accessionNumber": ["a", "b", "c"]}}
    assert outlook.latest_release(sub) == ("2026-12-09", "b")
    idx = ('<tr><td><a href="/x/main.htm">m</a></td><td>8-K</td></tr><tr><td><a href="/x/ex992.htm">s</a></td><td>EX-99.2</td></tr>'
           '<tr><td><a href="/ix?doc=/x/ex991.htm">r</a></td><td>EX-99.1</td></tr>')
    assert outlook.exhibit_url(idx) == "/x/ex991.htm"


def test_fetch_only_requests_sec_filing_paths():
    calls = []

    class Fake:
        def get(self, url, timeout):
            calls.append(url)
            return type("R", (), {"text": '<tr><a href="@example.com/x.htm">r</a> EX-99.1</tr>', "raise_for_status": lambda self: None})()

    assert outlook.fetch(796343, "0000796343-26-000177", Fake(), 0) == ""
    assert len(calls) == 1
    session = Fake()
    with pytest.raises(ValueError):
        outlook.fetch(1, "../../x", session, 0)
