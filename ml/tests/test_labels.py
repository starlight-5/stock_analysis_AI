import numpy as np
import pytest

from stockml.labels import triple_barrier


def run(highs, lows, opens=None, closes=None, atr=1.0, k=2.0, m=1.0, horizon=3):
    """t=0 진입(종가 100, ATR=atr). 이후 봉들의 고가·저가를 지정한다."""
    n = len(highs) + 1
    h = np.array([100.0, *highs])
    l = np.array([100.0, *lows])
    c = np.array([100.0, *(closes or [100.0] * (n - 1))])
    o = np.array([100.0, *(opens or [100.0] * (n - 1))])
    a = np.full(n, atr)
    return triple_barrier(o, h, l, c, a, k, m, horizon).iloc[0]


def test_upper_first():
    r = run([101, 102.5, 99], [99.5, 100, 98.5])  # 2일째 고가 102.5 ≥ 102
    assert r.label == 1 and r.label_hit_day == 2
    assert r.label_exit_return == pytest.approx(0.02)


def test_lower_first():
    r = run([101, 103, 101], [98.9, 99, 99])  # 1일째 저가 98.9 ≤ 99
    assert r.label == -1 and r.label_hit_day == 1
    assert r.label_exit_return == pytest.approx(-0.01)


def test_both_same_day_is_conservative_loss():
    r = run([103, 100, 100], [98, 100, 100])
    assert r.label == -1


def test_neither_within_horizon():
    r = run([101, 101, 101], [99.5, 99.5, 99.5], closes=[100, 100, 100.7])
    assert r.label == 0 and r.label_hit_day == 3
    assert r.label_exit_return == pytest.approx(0.007)


def test_gap_through_barrier_exits_at_open():
    r = run([106, 100, 100], [104, 100, 100], opens=[105, 100, 100])
    assert r.label == 1 and r.label_exit_return == pytest.approx(0.05)
    r = run([96, 100, 100], [94, 100, 100], opens=[95, 100, 100])
    assert r.label == -1 and r.label_exit_return == pytest.approx(-0.05)


def test_barrier_touch_exactly_counts():
    assert run([102, 100, 100], [100, 100, 100]).label == 1
    assert run([100, 100, 100], [99, 100, 100]).label == -1


def test_no_label_without_enough_future_or_atr():
    n = 6
    o = h = l = c = np.full(n, 100.0)
    a = np.array([np.nan, 1, 1, 1, 1, 1])
    out = triple_barrier(o, h, l, c, a, 2, 1, horizon=3)
    assert np.isnan(out.label[0])  # ATR 없음
    assert out.label[1:3].tolist() == [0, 0]  # t=1,2 는 미래 3봉 있음
    assert np.isnan(out.label[3:]).all()  # 미래 부족


def test_no_lookahead_beyond_horizon():
    # 4일째에 목표가를 넘지만 horizon=3 이면 반영되면 안 된다
    r = run([101, 101, 101, 110], [99.5, 99.5, 99.5, 99.5], horizon=3)
    assert r.label == 0
