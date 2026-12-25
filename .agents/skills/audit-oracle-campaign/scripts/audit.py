"""Read local oracle-gaps results and compare verdicts by the runner's stable keys."""

import argparse
import json
from collections import Counter
from pathlib import Path

GAPS = {
    "survived", "crashed", "unreached", "random-only-kill", "agreement-only-kill",
    "unregistered-kill", "framework-error", "timeout", "setup-error", "does-not-apply", "blocked",
}
COST = {"bounded work", "no progress", "work bound"}


def read(path):
    report = json.loads(path.read_text(encoding="utf-8"))
    rows = {}
    for row in report["results"]:
        key = row["key"]
        if not key or key in rows:
            raise ValueError(f"{path} has a missing or duplicate key {key!r}")
        rows[key] = row
    return report, rows


def summary(path, report, rows):
    print(f"File {path}")
    options = report["options"]
    print("Seed", options["seed"], "sources", options["sources"])
    baseline = report["baseline"]
    if not baseline:
        print("WARNING: No baseline oracle files ran. Verify the file selection.")
    if not rows:
        print("WARNING: No mutants were judged. Verify the source and --only selections.")
    for field in ("passed", "failed", "skipped"):
        print("Baseline", field, sum(test[field] for test in baseline))
    for test in baseline:
        if test.get("failure") or test.get("replays") is False:
            print("Check baseline file", test["file"], test.get("failure") or "no replay")
    print("Provisional", report["provisional"], "excluded", len(report["excluded"]),
          "nondeterministic", len(report["nondeterministic"]))
    evidence = report["evidence"]
    print("Cut", evidence["cut"], "budget", evidence["budget"], "all evidence", evidence)
    print("Total", len(rows), "outcomes", dict(Counter(r["outcome"] for r in rows.values())))
    authored = [r for r in rows.values() if r.get("authored")]
    print("Authored", len(authored), dict(Counter(r["outcome"] for r in authored)))
    print("Gaps", sum(is_gap(row) for row in rows.values()))
    unknown = {row["outcome"] for row in rows.values()} - GAPS - {"killed", "unowned"}
    if unknown:
        print("Review unknown outcomes excluded from gap count", sorted(unknown))


def is_gap(row):
    return not row.get("probeGuard") and row["outcome"] in GAPS


def verdict(row):
    laws = tuple(sorted(row.get("laws", [])))
    return row["outcome"], row.get("class"), laws, row.get("detail"), "work" in row


def show(rows, args):
    flags = Counter()
    for row in rows.values():
        outcome, kind, laws, detail, work = verdict(row)
        reasons = []
        if outcome == "killed":
            if not laws:
                reasons.append("no named law")
            elif set(laws) <= COST:
                reasons.append("work or progress only")
            elif COST.intersection(laws):
                reasons.append("mixed laws")
        if work:
            reasons.append("work field")
        flags.update(reasons)
        if reasons or (args.authored and row.get("authored")) or (args.gaps and is_gap(row)):
            print(row["id"], outcome, kind or "-", list(laws), reasons, detail or "")
    print("Review flags", dict(flags))


def compare(before, after):
    changes = Counter()
    for key in sorted(before.keys() | after.keys()):
        old, new = before.get(key), after.get(key)
        if old is None:
            changes["added"] += 1
            print("Added", new["id"], verdict(new))
        elif new is None:
            changes["removed"] += 1
            print("Removed", old["id"], verdict(old))
        elif any(old.get(k) != new.get(k) for k in ("original", "replacement", "operator")):
            changes["mutation changed"] += 1
            print("Mutation changed", old["id"], new["id"], verdict(old), verdict(new))
        elif verdict(old) != verdict(new):
            changes["verdict changed"] += 1
            print("Verdict changed", old["id"], new["id"], verdict(old), verdict(new))
        else:
            changes["same"] += 1
    print("Comparison", dict(changes))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("result", type=Path)
    parser.add_argument("--compare", type=Path, metavar="EARLIER")
    parser.add_argument("--authored", action="store_true")
    parser.add_argument("--gaps", action="store_true")
    args = parser.parse_args()
    try:
        report, rows = read(args.result)
        summary(args.result, report, rows)
        show(rows, args)
        if args.compare:
            earlier, before = read(args.compare)
            summary(args.compare, earlier, before)
            compare(before, rows)
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.error(f"Cannot audit the supplied oracle report ({error})")


if __name__ == "__main__":
    main()
