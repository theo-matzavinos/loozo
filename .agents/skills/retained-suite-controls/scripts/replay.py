"""Replay selected authored mutations against ordinary Node tests in a disposable archive."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from copy import copy
import hashlib
import json
from pathlib import Path
import re
import shlex
import subprocess


def require(condition, detail):
    if not condition:
        raise ValueError(detail)


def prepare(package, rows, group):
    before, after = {}, {}
    for key in group:
        row = rows[key]
        source = Path(row["source"])
        path = package / source
        require(not source.is_absolute() and ".." not in source.parts and "node_modules" not in source.parts,
                f"{key}: expected a package-relative source")
        require(path.resolve() == path and path.is_file() and path.stat().st_nlink == 1,
                f"{key}: need an unlinked regular source at {path}")
        original = before.setdefault(path, path.read_bytes())
        current = after.get(path, original)
        find = row["find"].encode()
        replace = row["replace"].encode()
        require(find and current.count(find) == 1, f"{key}: expected exactly one matching span")
        require(find != replace, f"{key}: unchanged replacement")
        after[path] = current.replace(find, replace)
    require(before != after, f"No net change for {group}")
    return before, after


def record(out, **row):
    with (out / "results.jsonl").open("a", encoding="utf-8") as log:
        print(json.dumps(row), file=log, flush=True)
    print(row, flush=True)


def run(args, label, commands, kind):
    passed = True
    for i, command in enumerate(commands, 1):
        output = args.out / f"{label}-{kind}-{i}.log"
        with output.open("xb") as log:
            result = subprocess.run(shlex.split(command), cwd=args.package, stdout=log, stderr=subprocess.STDOUT)
        failed = []
        diagnostics = set()
        if kind == "test":
            for line in output.read_text(errors="replace").splitlines():
                diagnostics.update(re.findall(r"\bTS[0-9]{4,}(?=:)", line))
                match = re.match(r"^\s*(?:not ok \d+ - |✖ )(.+)", line)
                if match and not match[1].startswith("failing tests:"):
                    failed.append(match[1])
        record(args.out, stage=label, kind=kind, command=command, log=output.name,
               exit=result.returncode, failures=list(dict.fromkeys(failed)),
               diagnostic_codes=sorted(diagnostics))
        if result.returncode:
            passed = False
            if kind == "build":
                break
    return passed


def check(args, label):
    require(run(args, label, args.build, "build"), f"{label} failed to build")
    return run(args, label, args.suite, "test")


def replay(args, rows, cases):
    args.out.mkdir(parents=True, exist_ok=False)
    require(check(args, "baseline"), "Baseline failed")
    for n, group in cases:
        before, after = prepare(args.package, rows, group)
        for path in before:
            record(args.out, case=n, ids=group, source=str(path.relative_to(args.package)),
                   original=hashlib.sha256(before[path]).hexdigest(),
                   mutated=hashlib.sha256(after[path]).hexdigest())
        try:
            for path, content in after.items():
                path.write_bytes(content)
            clean = check(args, f"{n}-change")
            require(all(p.read_bytes() == data for p, data in after.items()), "Source changed during run")
            record(args.out, case=n, suite_passed=clean)
        finally:
            for path, content in before.items():
                path.write_bytes(content)
            require(all(p.read_bytes() == data for p, data in before.items()), "Restore failed")
            require(check(args, f"{n}-restored"), "Restored test failed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mutants", type=Path)
    parser.add_argument("--scratch-package", type=Path, action="append", required=True,
                        help="Repeat with independent archives to split cases across them")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--case", action="append", required=True, help="One id, or a comma-separated joint control")
    parser.add_argument("--build", action="append", default=[])
    parser.add_argument("--suite", action="append", required=True)
    args = parser.parse_args()
    rows = {}
    for row in json.loads(args.mutants.read_bytes()):
        require(row["id"] not in rows, f"Duplicate id {row['id']}")
        rows[row["id"]] = row
    cases = list(enumerate((case.split(",") for case in args.case), 1))
    count = len(args.scratch_package)
    require(count <= len(cases), "Provide at least one case per package")
    workers = []
    originals = {}
    for path in args.scratch_package:
        package = path.resolve(strict=True)
        require((package / "package.json").is_file(), "Expected an unpacked package")
        require(not any((folder / ".git").exists() for folder in [package, *package.parents]),
                "Use a disposable archive outside any checkout")
        for worker in workers:
            require(not (package.is_relative_to(worker.package) or worker.package.is_relative_to(package)),
                    "Scratch packages must be separate copies")
        for _, group in cases:
            before, _ = prepare(package, rows, group)
            for source, data in before.items():
                name = source.relative_to(package)
                require(originals.setdefault(name, data) == data, f"Different source bytes for {name}")
        worker = copy(args)
        worker.package = package
        workers.append(worker)
    if count == 1:
        replay(workers[0], rows, cases)
        return

    args.out.mkdir(parents=True, exist_ok=False)
    with ThreadPoolExecutor(max_workers=count) as pool:
        runs = []
        for i, worker in enumerate(workers):
            worker.out = args.out / f"copy-{i + 1}"
            runs.append(pool.submit(replay, worker, rows, cases[i::count]))
        for run in runs:
            run.result()

    # Keep every case beside its restore, with log paths relative to the combined report.
    with (args.out / "results.jsonl").open("x", encoding="utf-8") as merged:
        for worker in workers:
            for line in (worker.out / "results.jsonl").read_text(encoding="utf-8").splitlines():
                entry = json.loads(line)
                entry["copy"] = worker.out.name
                if "log" in entry:
                    entry["log"] = f"{worker.out.name}/{entry['log']}"
                print(json.dumps(entry), file=merged)


if __name__ == "__main__":
    main()
