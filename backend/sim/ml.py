"""Failure-risk and remaining-life models.

Trained on a simulated fleet that shares the demo plant's physics but not its machines or its random
seed. Evaluation is on held-out fleet machines. The scores say how well the method recovers the
simulator's behaviour. They say nothing about accuracy on real equipment.
"""

from __future__ import annotations

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import average_precision_score, brier_score_loss, precision_recall_fscore_support, roc_auc_score
from sklearn.preprocessing import StandardScaler

from .physics import machine_baseline, running_readings, simulate_history
from .plant import KINDS

HORIZON = 120  # operating hours, about one production week
RUL_CAP = 800
WINDOW = 24
LOOKBACK = 72
FEATURES = [
    ("vib_level", "Vibration above baseline", "%"),
    ("vib_trend", "Vibration rise over 72 operating hours", "%"),
    ("temp_level", "Temperature above baseline", "°C"),
    ("temp_trend", "Temperature rise over 72 operating hours", "°C"),
    ("pres_loss", "Pressure below baseline", "%"),
    ("cur_level", "Motor current above baseline", "%"),
    ("since_service", "Operating hours since service", "h"),
]
MODEL_VERSION = "fp-risk-1.0"


def _rolling(x: np.ndarray, since: np.ndarray) -> np.ndarray:
    """Trailing 24-hour mean that restarts after a service, so old damage does not linger in the average."""
    c = np.cumsum(np.insert(x, 0, 0.0))
    n = np.minimum(np.minimum(np.arange(1, len(x) + 1), WINDOW), since.astype(int) + 1)
    end = np.arange(1, len(x) + 1)
    return (c[end] - c[end - n]) / n


def build_features(readings, base, since: np.ndarray) -> np.ndarray:
    """Features in the units people read: percent, degrees and hours. One row per operating hour."""
    vib = (_rolling(readings["vib"], since) / base["vib"] - 1) * 100
    temp = _rolling(readings["temp"], since) - base["temp"]
    pres = np.zeros_like(vib)
    if readings["pres"] is not None:
        pres = (1 - _rolling(readings["pres"], since) / base["pres"]) * 100
    cur = (_rolling(readings["cur"], since) / base["cur"] - 1) * 100
    i = np.arange(len(vib))
    back = i - np.minimum(np.minimum(i, LOOKBACK), since.astype(int))
    return np.column_stack([vib, vib - vib[back], temp, temp - temp[back], pres, cur, since])


def hours_to_failure(failures, n: int) -> np.ndarray:
    """Operating hours until the next major failure. inf when none is seen before the history ends."""
    out = np.full(n, np.inf)
    nxt = np.inf
    at = {t for t, _ in failures}
    for i in range(n - 1, -1, -1):
        out[i] = nxt - i
        if i in at:
            nxt = i
    return out


def training_fleet(machines=640, hours=1700, seed=7001):
    rng = np.random.default_rng(seed)
    kinds = list(KINDS.values())
    X, ttf, group = [], [], []
    for g in range(machines):
        kind = kinds[g % len(kinds)]
        h = simulate_history(hours, kind, rng)
        base = machine_baseline(kind, rng)
        f = build_features(running_readings(h, base, rng), base, h.since)
        t = hours_to_failure(h.failures, hours)
        # Rows whose outcome is not yet known (history ends inside the horizon) are dropped.
        idx = np.arange(LOOKBACK, hours - HORIZON, 12) + int(rng.integers(0, 12))
        idx = idx[idx < hours - HORIZON]
        X.append(f[idx])
        ttf.append(t[idx])
        group.append(np.full(len(idx), g))
    return np.vstack(X), np.concatenate(ttf), np.concatenate(group)


class RiskModel:
    """Logistic regression for failure risk plus a ridge regression for remaining life."""

    def fit(self):
        X, ttf, group = training_fleet()
        y = (ttf <= HORIZON).astype(int)
        test = group % 4 == 0
        tr = ~test
        self.scaler = StandardScaler().fit(X[tr])
        Z = self.scaler.transform(X)
        self.clf = LogisticRegression(C=1.0, max_iter=500).fit(Z[tr], y[tr])
        p = self.clf.predict_proba(Z[test])[:, 1]
        booster = HistGradientBoostingClassifier(max_depth=4, max_iter=150, learning_rate=0.06, random_state=1)
        pb = booster.fit(X[tr], y[tr]).predict_proba(X[test])[:, 1]

        target = np.log(np.minimum(ttf, RUL_CAP) + 10)
        self.rul = Ridge(alpha=5.0).fit(self._rul_inputs(X[tr]), target[tr])
        pred = self.rul.predict(self._rul_inputs(X[test]))
        resid = target[test] - pred
        self.rul_band = (float(np.quantile(resid, 0.1)), float(np.quantile(resid, 0.9)))
        flagged = p >= 0.25
        mae = np.abs(self._to_hours(pred) - np.minimum(ttf[test], RUL_CAP))

        prec, rec, f1, _ = precision_recall_fscore_support(y[test], p >= 0.5, average="binary")
        bins = []
        for lo in np.arange(0, 1, 0.1):
            sel = (p >= lo) & (p < lo + 0.1 + (1e-9 if lo > 0.85 else 0))
            if sel.sum() >= 20:
                bins.append({"predicted": round(float(p[sel].mean()), 3), "observed": round(float(y[test][sel].mean()), 3), "n": int(sel.sum())})
        self.card = {
            "version": MODEL_VERSION,
            "type": "Logistic regression (risk) and ridge regression on log hours (remaining life)",
            "horizonHours": HORIZON,
            "trainedOn": f"{int(len(set(group[tr])))} simulated machines, {int(tr.sum()):,} observations",
            "testedOn": f"{int(len(set(group[test])))} held-out simulated machines, {int(test.sum()):,} observations",
            "baseRate": round(float(y[test].mean()), 3),
            "rocAuc": round(float(roc_auc_score(y[test], p)), 3),
            "averagePrecision": round(float(average_precision_score(y[test], p)), 3),
            "precisionAt50": round(float(prec), 3),
            "recallAt50": round(float(rec), 3),
            "brier": round(float(brier_score_loss(y[test], p)), 3),
            "boosterRocAuc": round(float(roc_auc_score(y[test], pb)), 3),
            "boosterAveragePrecision": round(float(average_precision_score(y[test], pb)), 3),
            "rulMaeWhenFlagged": round(float(np.median(mae[flagged]))),
            "rulCapHours": RUL_CAP,
            "calibration": bins,
            "features": [
                {"key": k, "label": label, "unit": unit, "coefficient": round(float(c), 3), "mean": round(float(m), 3), "scale": round(float(s), 3)}
                for (k, label, unit), c, m, s in zip(FEATURES, self.clf.coef_[0], self.scaler.mean_, self.scaler.scale_)
            ],
            "intercept": round(float(self.clf.intercept_[0]), 3),
        }
        return self

    def params(self) -> dict:
        """Everything app/scoring.py needs to reproduce this model."""
        f = lambda a: [round(float(v), 8) for v in a]
        return {"mean": f(self.scaler.mean_), "scale": f(self.scaler.scale_), "coef": f(self.clf.coef_[0]), "intercept": round(float(self.clf.intercept_[0]), 8),
                "rulCoef": f(self.rul.coef_), "rulIntercept": round(float(self.rul.intercept_), 8), "rulBand": f(self.rul_band), "rulCap": RUL_CAP}

    @staticmethod
    def _rul_inputs(X):
        """Remaining life falls fast when a fault appears, then flattens, so sensor levels enter as square roots."""
        pos = np.sqrt(np.maximum(X[:, [0, 2, 4, 5]], 0))
        return np.column_stack([pos, np.clip(X[:, [1, 3]], -20, 120) / 20, X[:, 6] / 400])

    @staticmethod
    def _to_hours(log_h):
        return np.clip(np.exp(log_h) - 10, 0, RUL_CAP)
