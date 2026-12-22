"""회사 실적 전망 — 8-K Item 2.02 에 붙은 보도자료(EX-99.1)에서 전망 부분만 뽑는다. 토론 자료 전용 (모델 입력 아님).

발표문 원문을 그대로 옮기고 요약·번역하지 않는다 (숫자가 바뀌지 않게). 형식이 회사마다 달라 두 단계로 찾는다.
  1. 'Outlook', 'Guidance', 'Financial Targets' 같은 소제목부터 다음 절 앞까지
  2. 없으면 본문에서 앞날의 수치를 말하는 문장
둘 다 없으면(전망을 내지 않는 은행 등) 빈 문자열.
"""
from __future__ import annotations

import html
import re
import time

import requests

from ..universe import is_etf, to_sec
from .earnings import SUBMISSIONS_URL, _get
from .edgar import ticker_to_cik

ARCHIVE = "https://www.sec.gov"
MAX_CHARS = 1800
MAX_LINE = 700
_ACCESSION = re.compile(r"(\d{10})-(\d{2})-(\d{6})")
_EXHIBIT_PATH = re.compile(r"/Archives/edgar/data/\d+/\d+/[\w.-]+\.html?", re.I)

_HEAD = re.compile(r"\b(outlook|guidance|financial targets|forecast|expectations)\b", re.I)
_NOT_HEAD = re.compile(r"reconcil|non-gaap (financial )?measure|forward-looking|conference|webcast|assumptions? \(cont", re.I)
# '3분기 실적 발표, 연간 가이던스 상향' 같은 발표문 제목·요약 줄은 전망 절이 아니다
_TITLE = re.compile(r"\b(" + "|".join((
    "reports?", "announces?", "raises?", "raising", "updates?", "narrows?", "reaffirms?", "maintains?",
    "introduces", "provides", "delivers?", "results", "beats", "beating")) + r")\b", re.I)
_DATELINE = re.compile(r"\btoday (reported|announced)\b|\breports? (first|second|third|fourth|full)|\breported (net|sales|results|financial)", re.I)
_FWD_STRICT = re.compile(r"\b(expects?|anticipates?|forecasts?|outlook|guidance)\b", re.I)
_PAST = re.compile(r"\b(recorded|exceed(ed|ing|s)|compared (to|with)|was|were|delivered|pre-tax (charges?|credits?)|litigation)\b", re.I)
# 다음 절의 제목이 되는 말 (줄 맨 앞, 기호는 떼고 비교)
_STOP_STARTS = (
    "forward-looking", "forward looking", "cautionary", "safe harbor", "about ", "conference call", "webcast",
    "earnings call", "earnings conference call", "non-gaap measure", "non-gaap financial measure", "non-gaap information",
    "non-gaap financial information", "use of non-gaap", "reconciliation", "condensed", "consolidated statement",
    "consolidated balance", "consolidated income", "consolidated condensed", "additional information", "quarterly dividend",
    "quarterly conference", "dividend", "share repurchase", "investor relations", "investor contact", "media contact",
    "contact", "note to", "notes to", "basis of presentation", "supplemental", "disclosure",
)
_CALL = re.compile(r"\b(will (host|hold|webcast|conduct)|to host)\b", re.I)
_FWD = re.compile(r"\b(expects?|anticipates?|forecasts?|projects?|outlook|guidance|targets?|now sees|estimates?)\b", re.I)
_NUM = re.compile("|".join((
    r"\d ?(%|percent|million|billion)", r"\$ ?\d", r"\b(low|mid|high)[- ](single|double|teens)", r"\bflat\b")), re.I)
_FUTURE = re.compile(r"\b(20[2-9]\d|FY ?(20)?\d\d|full[- ]year|(first|second|third|fourth|next|current)[- ]quarter|Q[1-4])\b", re.I)
_BOILER = re.compile(r"forward-looking|risks and uncertainties|differ materially|undue reliance|no obligation|non-gaap measure|reconcil|webcast", re.I)


def to_lines(doc: str) -> list[str]:
    x = re.sub(r"<(script|style|ix:header)\b.*?</\1>", "", doc, flags=re.S | re.I)
    x = re.sub(r"\s+", " ", x)
    x = re.sub(r"</(p|div|tr|li|h\d)>|<br[^>]*>", "\n", x, flags=re.I)
    x = html.unescape(re.sub(r"<[^>]+>", " ", x))
    return [s for s in (re.sub(r"\s+", " ", ln).strip() for ln in x.split("\n")) if s]


def _is_head(ln: str) -> bool:
    return len(ln) <= 90 and bool(_HEAD.search(ln)) and not _NOT_HEAD.search(ln) and not ln.endswith(".") and ln[0] not in "•●◦■▪–—-“"


def _section(lines: list[str], i: int) -> list[str]:
    out, n = [lines[i]], 0
    for ln in lines[i + 1:]:
        if _is_stop(ln) or n >= MAX_CHARS:
            break
        if not re.search(r"[A-Za-z]{2}", ln):      # 쪽 번호 등
            continue
        out.append(ln[:MAX_LINE])
        n += len(out[-1])
    return out


def _is_stop(ln: str) -> bool:
    low = ln.lower()
    if low.lstrip(" •●◦■▪–—-*(“\"").startswith(_STOP_STARTS) or "within the meaning of" in low:
        return True
    return bool(_CALL.search(ln)) and ("call" in low or "webcast" in low)


def _score(ln: str, sec: list[str]) -> float:
    """전망 절로 볼 수 있으면 점수, 아니면 0. 앞날의 수치를 말하는 줄이 많을수록 높다 (표만 있는 절은 1점)."""
    # 제목 바로 뒤에 "오늘 실적을 발표했다"가 나오면 전망 절이 아니라 발표문 첫머리다
    if any(_DATELINE.search(x) for x in sec[1:5]):
        return 0.0
    text = _join(sec)
    if len(text) < len(ln) + 60 or not _NUM.search(text) or not _FUTURE.search(text):
        return 0.0
    ahead = sum(1 for x in sec if _NUM.search(x) and _FWD.search(x) and not _PAST.search(x))
    return (0.5 if _TITLE.search(ln) else 1.0) + ahead


def _join(lines: list[str]) -> str:
    return "\n".join(lines)[:MAX_CHARS]


def _best_section(lines: list[str]) -> str:
    best, best_score = "", 0.0
    for i, ln in enumerate(lines):
        if not _is_head(ln) or (_TITLE.search(ln) and ln.isupper()):
            continue
        sec = _section(lines, i)
        score = _score(ln, sec)
        if score > best_score:
            best, best_score = _join(sec), score
    return best


def _is_forward(s: str) -> bool:
    return (40 <= len(s) <= 500 and all(p.search(s) for p in (_FWD_STRICT, _NUM, _FUTURE))
            and not _BOILER.search(s) and not _PAST.search(s))


def _forward_sentences(lines: list[str]) -> list[str]:
    picked: list[str] = []
    for ln in lines:
        if len(ln) <= 90 and ln.lower().startswith(("forward-looking", "forward looking", "cautionary")):
            break                                  # 뒤는 면책 문구와 재무표
        for s in re.split(r"(?<=[a-z%)\d][.;])\s+(?=[A-Z•])", ln):
            if _is_forward(s) and s not in picked:
                picked.append(s)
    return picked[:6]


def extract(doc: str) -> str:
    """발표문 HTML → 전망 부분 원문 (없으면 '')."""
    lines = to_lines(doc)
    return _best_section(lines) or _join(_forward_sentences(lines))


def latest_release(sub: dict) -> tuple[str, str] | None:
    """submissions → 가장 최근 8-K 2.02 의 (접수일, 접수번호)."""
    f = sub["filings"]
    hits = [(d, a) for d, a, form, items in zip(f["filingDate"], f["accessionNumber"], f["form"], f["items"])
            if form == "8-K" and "2.02" in [x.strip() for x in (items or "").split(",")]]
    return max(hits) if hits else None


def exhibit_url(index_html: str) -> str | None:
    """공시 목록 화면에서 보도자료(EX-99.1, 없으면 첫 EX-99) 주소."""
    found = []
    for row in re.findall(r"<tr.*?</tr>", index_html, flags=re.S | re.I):
        kind = re.search(r"\bEX-99(\.\d+)?", row)
        href = re.search(r'href="([^"]+\.html?)"', row, flags=re.I)
        if kind and href:
            found.append((kind.group(0), href.group(1).replace("/ix?doc=", "")))
    return next((h for k, h in found if k in ("EX-99.1", "EX-99.01")), found[0][1] if found else None)


def fetch(cik: int, accession: str, s: requests.Session, sleep_s: float = 0.15) -> str:
    def get(url: str) -> str:
        r = s.get(url, timeout=30)
        r.raise_for_status()
        time.sleep(sleep_s)
        return r.text

    # 주소는 숫자로 바꾼 값으로만 조립하고, 첨부 주소도 SEC 공시 경로일 때만 쓴다 (다른 곳으로 요청이 가지 않게)
    m = _ACCESSION.fullmatch(accession)
    if not m:
        raise ValueError("접수번호 형식이 아님")
    filer, year, seq = (int(x) for x in m.groups())
    folder = f"{ARCHIVE}/Archives/edgar/data/{int(cik)}/{filer:010d}{year:02d}{seq:06d}"
    ex = exhibit_url(get(f"{folder}/{filer:010d}-{year:02d}-{seq:06d}-index.html"))
    return extract(get(ARCHIVE + ex)) if ex and _EXHIBIT_PATH.fullmatch(ex) else ""


def collect(tickers: list[str], known: set[tuple[str, str]], s: requests.Session,
            sleep_s: float = 0.15) -> tuple[list[tuple[str, str, str]], int]:
    """SEC 공시 목록을 직접 읽어, 아직 없는 발표문만 받는다 → ([(종목, 접수일, 전망)], 실패 수)."""
    cik_map = ticker_to_cik(s)
    rows, failed = [], 0
    for t in tickers:
        cik = cik_map.get(to_sec(t))
        if is_etf(t) or cik is None:
            continue
        try:
            recent = _get(SUBMISSIONS_URL.format(cik=cik), s, sleep_s)["filings"]["recent"]
            rel = latest_release({"filings": recent})
            if rel is not None and (t, rel[0]) not in known:
                rows.append((t, rel[0], fetch(cik, rel[1], s, sleep_s)))
        except (requests.RequestException, ValueError):
            failed += 1                            # 다음 날 다시 받는다
    return rows, failed
