"""딥러닝 베이스라인.

FCN 인코더 (Wang et al. 2017, 시계열 분류 기본형): Conv1d 7·5·3 (원 논문은 8·5·3, ONNX·same 패딩을 위해 홀수 커널) + BatchNorm + ReLU → 전역 평균 풀링.
  - SingleFCN : 일봉 60일 FCN + 정적 피처 → 3클래스
  - MultiFCN  : 일봉 60일 FCN, 주봉 52주 FCN 을 gate 로 섞음 + 정적 피처 → 3클래스
      g = sigmoid(W[h_d; h_w; s]) (채널별), h = g·h_d + (1−g)·h_w
출력은 softmax 확률 [B, 3], 클래스 순서 = (−1, 0, +1). ONNX 로 그대로 내보낸다.
세 입력(일봉·주봉·정적)을 같은 순서로 받아 내보내기·서빙 코드를 하나로 쓴다 (SingleFCN 은 주봉을 무시).
"""
from __future__ import annotations

import torch
from torch import nn

CLASSES = (-1, 0, 1)


class FCNEncoder(nn.Module):
    def __init__(self, in_ch: int, ch=(128, 256, 128), kernels=(7, 5, 3)):
        super().__init__()
        layers, c = [], in_ch
        for out, k in zip(ch, kernels):
            layers += [nn.Conv1d(c, out, k, padding="same"), nn.BatchNorm1d(out), nn.ReLU()]
            c = out
        self.net = nn.Sequential(*layers)
        self.out_dim = c

    def forward(self, x: torch.Tensor) -> torch.Tensor:   # x [B, L, F]
        return self.net(x.transpose(1, 2)).mean(dim=2)      # [B, C]


class _Head(nn.Module):
    def __init__(self, in_dim: int, dropout: float):
        super().__init__()
        self.net = nn.Sequential(nn.Dropout(dropout), nn.Linear(in_dim, 64), nn.ReLU(),
                                 nn.Dropout(dropout), nn.Linear(64, len(CLASSES)))

    def forward(self, x):
        return self.net(x)


class SingleFCN(nn.Module):
    def __init__(self, n_daily: int, n_weekly: int, n_static: int, dropout: float = 0.2):
        super().__init__()
        self.enc = FCNEncoder(n_daily)
        self.static = nn.Sequential(nn.Linear(n_static, 32), nn.ReLU())
        self.head = _Head(self.enc.out_dim + 32, dropout)

    def logits(self, xd, xw, xs):
        return self.head(torch.cat([self.enc(xd), self.static(xs)], dim=1))

    def forward(self, xd, xw, xs):
        return torch.softmax(self.logits(xd, xw, xs), dim=1)


class MultiFCN(nn.Module):
    def __init__(self, n_daily: int, n_weekly: int, n_static: int, dropout: float = 0.2):
        super().__init__()
        self.enc_d = FCNEncoder(n_daily)
        self.enc_w = FCNEncoder(n_weekly)
        dim = self.enc_d.out_dim
        self.static = nn.Sequential(nn.Linear(n_static, 32), nn.ReLU())
        self.gate = nn.Linear(dim * 2 + 32, dim)
        self.head = _Head(dim + 32, dropout)

    def logits(self, xd, xw, xs):
        hd, hw, s = self.enc_d(xd), self.enc_w(xw), self.static(xs)
        g = torch.sigmoid(self.gate(torch.cat([hd, hw, s], dim=1)))
        h = g * hd + (1 - g) * hw
        return self.head(torch.cat([h, s], dim=1))

    def forward(self, xd, xw, xs):
        return torch.softmax(self.logits(xd, xw, xs), dim=1)


MODELS = {"fcn_single": SingleFCN, "fcn_multi": MultiFCN}
