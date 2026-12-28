"""The judge: is this result better than luck, given how many ideas were tried?

A simplified Deflated Sharpe Ratio (Bailey and Lopez de Prado, 2014). A Sharpe ratio is average gain
divided by how bumpy it is. The more ideas you try, the better the best one looks by chance alone,
so every try raises the bar.
"""
import math
from statistics import NormalDist

import numpy as np

NORMAL = NormalDist()
YEAR = math.sqrt(252)  # turns a daily Sharpe into a yearly one
PASS = 0.95            # how sure the judge must be
EULER = 0.5772156649015329


def sharpe(gains):
    """Per day. No movement at all scores 0."""
    size = float(np.std(gains))
    return float(np.mean(gains)) / size if size > 1e-12 else 0.0


def luck_bar(tries, days):
    """The best daily Sharpe that pure luck should produce after this many tries."""
    if tries < 1 or days < 2:
        raise ValueError("need at least 1 try and 2 days")
    n = max(tries, 2)
    best = (1 - EULER) * NORMAL.inv_cdf(1 - 1 / n) + EULER * NORMAL.inv_cdf(1 - 1 / (n * math.e))
    return best / math.sqrt(days)


def confidence(gains, bar):
    """Chance that the true Sharpe is above the bar, allowing for lopsided and extreme days."""
    gains = np.asarray(gains, float)
    size = gains.std() if len(gains) > 2 else 0.0
    if not np.isfinite(gains).all() or not size > 1e-12:
        return 0.0  # nothing to judge is never a pass
    score = sharpe(gains)
    z = (gains - gains.mean()) / size
    spread = 1 - (z**3).mean() * score + ((z**4).mean() - 1) / 4 * score**2
    if not spread > 0:
        return 0.0
    return NORMAL.cdf((score - bar) * math.sqrt(len(gains) - 1) / math.sqrt(spread))
