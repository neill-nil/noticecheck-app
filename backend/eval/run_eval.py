"""Eval gate: run NoticeCheck on 30 held-out court cases and fail if it got clearly worse.

    cd backend && python -m eval.run_eval            # needs GEMINI_API_KEY

Each case is a real High Court judgment from the research test set. The checker sees the facts only; the
court's findings (`gold`) are used for scoring. Scoring matches the paper's headline numbers: for every
complaint the court decided, "defect" counts as a hit if the court found the defect and as a false alarm
if the court rejected it.

The gate passes when F1 and precision stay above the recorded baseline minus a noise margin (gate.json).
The margin exists because the model is not perfectly repeatable: in the research, three runs of the same
system on these 30 cases scored F1 0.45, 0.54 and 0.62. A smaller margin would fail good changes by chance.

Model answers are cached on disk (keyed by the exact request), and CI keeps that cache between runs, so
an unchanged pipeline costs no model calls and a changed prompt only re-runs what it changed.
"""
import json
import os
import sys
import time
from pathlib import Path

from app.settings import get_settings
from engine.noticecheck.pipeline import run_case

HERE = Path(__file__).parent


def pick(findings: list[dict]) -> dict[str, str]:
    """The checker's verdict per defect type (the most confident one if it reported a type twice)."""
    best: dict[str, dict] = {}
    for f in findings:
        if f["type"] not in best or f.get("confidence", 0) > best[f["type"]].get("confidence", 0):
            best[f["type"]] = f
    return {t: f["verdict"] for t, f in best.items()}


def score(rows: list[tuple[dict, dict | None]]) -> dict:
    tp = fa = miss = tn = 0
    for gold, verdicts in rows:
        for defect, finding in gold.items():
            flagged = (verdicts or {}).get(defect) == "defect"
            if finding == "defect_found":
                tp += flagged
                miss += not flagged
            else:
                fa += flagged
                tn += not flagged
    p = tp / (tp + fa) if tp + fa else 0.0
    r = tp / (tp + miss) if tp + miss else 0.0
    return {"tp": tp, "false_alarm": fa, "miss": miss, "true_negative": tn, "precision": round(p, 3),
            "recall": round(r, 3), "f1": round(2 * p * r / (p + r), 3) if p and r else 0.0}


def main() -> int:
    gate = json.loads((HERE / "gate.json").read_text())
    cases = [json.loads(line) for line in (HERE / "cases.jsonl").open()]
    cfg = get_settings().pipeline_config()
    rows, errors, calls, cached, started = [], [], 0, 0, time.time()

    for i, case in enumerate(cases, 1):
        cnr = case["input"]["cnr"]
        try:
            out, _ = run_case(case["input"], cfg)
            rows.append((case["gold"], pick(out["findings"])))
            calls += out["usage"].get("calls", 0)
            cached += out["usage"].get("cached_calls", 0)
        except Exception as e:  # a crash counts as a case with no findings, and is reported
            errors.append(f"{cnr}: {type(e).__name__}: {e}")
            rows.append((case["gold"], None))
        print(f"[{i}/{len(cases)}] {cnr}", flush=True)

    got, base = score(rows), gate["baseline"]
    checks = {
        "f1": got["f1"] >= base["f1"] - gate["margin"]["f1"],
        "precision": got["precision"] >= base["precision"] - gate["margin"]["precision"],
        "errors": len(errors) <= gate["max_errors"],
    }
    passed = all(checks.values())

    lines = [
        f"## Eval gate: {'passed' if passed else 'FAILED'}",
        f"{len(cases)} court cases, {sum(len(c['gold']) for c in cases)} decided complaints, "
        f"model `{cfg.get('model') or 'default'}` on `{cfg['backend']}`. "
        f"{calls} new model calls, {cached} answered from cache, {time.time() - started:.0f}s.",
        "",
        "| | This run | Baseline | Must be at least | |",
        "|---|---|---|---|---|",
    ]
    for m in ("f1", "precision"):
        lines.append(f"| {m} | {got[m]} | {base[m]} | {round(base[m] - gate['margin'][m], 3)} | {'ok' if checks[m] else 'too low'} |")
    lines.append(f"| recall | {got['recall']} | {base['recall']} | not gated | |")
    lines.append(f"| crashed cases | {len(errors)} | 0 | at most {gate['max_errors']} | {'ok' if checks['errors'] else 'too many'} |")
    lines += ["", f"Hits {got['tp']}, false alarms {got['false_alarm']}, misses {got['miss']}, "
              f"correct no-defect {got['true_negative']}. Baseline: {gate['baseline_source']}."]
    lines += [f"- {e}" for e in errors]
    report = "\n".join(lines)
    print("\n" + report)

    if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(summary, "a") as f:
            f.write(report + "\n")
    (Path(os.environ.get("NC_WORK_DIR", ".")) / "eval_result.json").write_text(
        json.dumps({"passed": passed, "score": got, "checks": checks, "errors": errors}, indent=1))
    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(main())
