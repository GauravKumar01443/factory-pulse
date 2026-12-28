"""Writes KPI answers from the database for the web client's parity test: `python -m app.export_kpis`."""

import json

from .config import DATASET
from .db import SessionLocal
from .kpi import kpis

SCOPES = [("F1", None, None, 61, 90), ("F1", None, None, 84, 90), ("F1", "L2", None, 77, 83), ("F1", "L1", "M-104", 0, 90),
          ("F1", "L2", "M-206", 30, 60), ("F2", None, None, 0, 90), ("F2", "L5", "M-503", 90, 90), ("F1", None, None, 85, 85)]


def main():
    with SessionLocal() as db:
        rows = [{"scope": {"factory": f, "line": l, "machine": m, "from": a, "to": b}, "kpis": kpis(db, f, a, b, l, m)} for f, l, m, a, b in SCOPES]
    out = DATASET.with_name("kpi_reference.json")
    out.write_text(json.dumps(rows, indent=1))
    print(f"Wrote {len(rows)} cases to {out}")


if __name__ == "__main__":
    main()
