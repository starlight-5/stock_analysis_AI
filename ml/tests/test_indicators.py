import numpy as np
import pytest

from stockml import indicators as ind


def naive_wilder(x, period):
    """참조 구현: 정의를 그대로 적은 것 (시드 = 단순 평균, 이후 Wilder)."""
    out = [np.nan] * len(x)
    seed = sum(x[:period]) / period
    out[period - 1] = seed
    prev = seed
    for i in range(period, len(x)):
        prev = prev + (x[i] - prev) / period
        out[i] = prev
    return np.array(out)


@pytest.fixture
def ohlc():
    rng = np.random.default_rng(0)
    n = 300
    close = 100 * np.exp(np.cumsum(rng.normal(0, 0.015, n)))
    high = close * (1 + rng.uniform(0, 0.02, n))
    low = close * (1 - rng.uniform(0, 0.02, n))
    vol = rng.integers(1_000, 10_000, n).astype(float)
    return high, low, close, vol


def test_rsi_matches_naive_reference(ohlc):
    _, _, c, _ = ohlc
    p = 14
    d = np.diff(c)
    g = naive_wilder(np.where(d > 0, d, 0.0), p)
    l = naive_wilder(np.where(d < 0, -d, 0.0), p)
    expected = np.concatenate([[np.nan], 100 - 100 / (1 + g / l)])
    got = ind.rsi(c, p)
    assert np.isnan(got[:p]).all()
    np.testing.assert_allclose(got[p:], expected[p:], rtol=0, atol=1e-10)


def test_rsi_hand_calculated():
    # 기간 2: 변화 +1, -1 → 평균 이득 0.5, 손실 0.5 → RSI 50
    # 다음 변화 +2 → 이득 (0.5+2)/2=1.25, 손실 0.25 → RS 5 → RSI 83.333...
    got = ind.rsi([10, 11, 10, 12], period=2)
    assert np.isnan(got[0]) and np.isnan(got[1])
    assert got[2] == pytest.approx(50.0)
    assert got[3] == pytest.approx(100 - 100 / 6)


def test_rsi_edge_cases():
    assert ind.rsi(np.arange(1, 40, dtype=float), 14)[-1] == 100.0  # 계속 상승
    assert ind.rsi(np.full(40, 5.0), 14)[-1] == 50.0  # 변화 없음
    assert np.isnan(ind.rsi([1, 2, 3], 14)).all()  # 데이터 부족


def test_atr_matches_naive_reference(ohlc):
    h, l, c, _ = ohlc
    tr = ind.true_range(h, l, c)
    expected = np.concatenate([[np.nan], naive_wilder(tr[1:], 14)])
    got = ind.atr(h, l, c, 14)
    assert np.isnan(got[:14]).all() and not np.isnan(got[14])
    np.testing.assert_allclose(got[14:], expected[14:], atol=1e-10)


def test_true_range_uses_previous_close():
    # 갭 상승: 전일 종가 10, 오늘 고가 15 저가 13 → TR = 15-10 = 5
    tr = ind.true_range([10, 15], [9, 13], [10, 14])
    assert tr[1] == 5


def test_adx_structure_and_bounds(ohlc):
    h, l, c, _ = ohlc
    a, p, m = ind.adx(h, l, c, 14)
    assert np.isnan(p[:14]).all() and not np.isnan(p[14])
    assert np.isnan(a[:27]).all() and not np.isnan(a[27])
    for arr in (a[27:], p[14:], m[14:]):
        assert (arr >= 0).all() and (arr <= 100).all()


def test_adx_strong_uptrend_is_high():
    n = 80
    c = np.arange(n, dtype=float) + 100
    a, p, m = ind.adx(c + 0.5, c - 0.5, c, 14)
    assert a[-1] > 90 and p[-1] > m[-1]


def test_adx_matches_definition(ohlc):
    """DI = Wilder 합 비율, ADX = DX 의 Wilder 평균 — 독립 구현과 비교."""
    h, l, c, _ = ohlc
    p = 14
    tr = ind.true_range(h, l, c)[1:]
    up = h[1:] - h[:-1]
    dn = l[:-1] - l[1:]
    pdm = np.where((up > dn) & (up > 0), up, 0.0)
    mdm = np.where((dn > up) & (dn > 0), dn, 0.0)
    # Wilder 합 = Wilder 평균 × p
    s_tr = naive_wilder(tr, p) * p
    s_p = naive_wilder(pdm, p) * p
    s_m = naive_wilder(mdm, p) * p
    pdi = 100 * s_p / s_tr
    mdi = 100 * s_m / s_tr
    dx = 100 * np.abs(pdi - mdi) / (pdi + mdi)
    adx_ref = naive_wilder(dx[p - 1 :], p)
    a, pp, mm = ind.adx(h, l, c, p)
    np.testing.assert_allclose(pp[p:], pdi[p - 1 :], atol=1e-9)
    np.testing.assert_allclose(mm[p:], mdi[p - 1 :], atol=1e-9)
    np.testing.assert_allclose(a[2 * p - 1 :], adx_ref[p - 1 :], atol=1e-9)


def test_obv():
    got = ind.obv([10, 11, 11, 9, 12], [100, 200, 300, 400, 500])
    np.testing.assert_array_equal(got, [0, 200, 200, -200, 300])
