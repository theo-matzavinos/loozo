"""Run oracle-gaps once on a controlled variant of an installed disposable package."""

import argparse
import difflib
import hashlib
import json
from pathlib import Path
import shlex
import subprocess


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(content):
    return hashlib.sha256(content).hexdigest()


def prepare(package, edits, cases):
    rows = {row["id"]: row for row in edits}
    require(len(rows) == len(edits), "Duplicate edit ids")
    original, changed = {}, {}
    for case in cases:
        row = rows[case]
        source = Path(row["source"])
        path = package / source
        require(not source.is_absolute() and ".." not in source.parts and "node_modules" not in source.parts,
                f"{case}: use a package-relative file")
        require(path.resolve() == path and path.is_file() and path.stat().st_nlink == 1,
                f"{case}: expected a regular file with no links")
        if path not in original:
            original[path] = path.read_bytes()
        content = changed.get(path, original[path])
        anchor = row["find"].encode()
        require(anchor and content.count(anchor) == 1, f"{case}: expected exactly one matching span")
        replacement = row["replace"].encode()
        require(anchor != replacement, f"{case}: unchanged edit")
        changed[path] = content.replace(anchor, replacement)
    require(original != changed, "No net change")
    return original, changed


def run(package, out, flags):
    # This checkout's wrapper queues the check behind any other on the machine, whatever revision is packed.
    gaps = Path(__file__).resolve().parents[4] / "packages/angular-router/scripts/gaps.sh"
    command = ["pnpm", "exec", "sh", str(gaps), *flags, "--out", str(out / "report")]
    (out / "command").write_text(f"cd {shlex.quote(str(package))} && {shlex.join(command)}\n")
    with (out / "run.log").open("xb") as log:
        with subprocess.Popen(command, cwd=package, stdout=subprocess.PIPE, stderr=subprocess.STDOUT) as proc:
            (out / "pid").write_text(f"{proc.pid}\n")
            for line in proc.stdout:
                log.write(line)
                log.flush()
                print(line.decode(errors="replace").rstrip(), flush=True)
            status = proc.wait()
    (out / "exit").write_text(f"{status}\n")
    return status


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path)
    parser.add_argument("edits", type=Path)
    parser.add_argument("cases")
    parser.add_argument("out", type=Path)
    parser.add_argument("flags", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    package = args.package.resolve(strict=True)
    require((package / "package.json").is_file(), "Expected an unpacked package")
    require(not any((d / ".git").exists() for d in (package, *package.parents)),
            "Use a disposable archive outside any checkout")
    out = args.out.resolve()
    require(not out.is_relative_to(package), "Save evidence outside the package")
    # oracle-gaps also reads an option without its dashes.
    require(args.flags and not any(f.lstrip("-").split("=")[0] in ("package", "out") for f in args.flags),
            "Pass oracle-gaps arguments without --package or --out")
    cases = args.cases.split(",")
    original, changed = prepare(package, json.loads(args.edits.read_bytes()), cases)
    out.mkdir(exist_ok=False, parents=True)
    hashes = {}
    with (out / "edit.diff").open("xb") as diff:
        for path, content in original.items():
            name = str(path.relative_to(package))
            backup = out / "before" / name
            backup.parent.mkdir(exist_ok=True, parents=True)
            backup.write_bytes(content)
            hashes[name] = {"before": digest(content), "changed": digest(changed[path])}
            diff.writelines(difflib.diff_bytes(difflib.unified_diff, content.splitlines(True),
                                              changed[path].splitlines(True), b"a/" + name.encode(),
                                              b"b/" + name.encode()))
    (out / "manifest.json").write_text(json.dumps({"cases": cases, "files": hashes}, indent=2) + "\n")
    try:
        for path, content in changed.items():
            path.write_bytes(content)
        return run(package, out, args.flags)
    finally:
        for path, content in original.items():
            path.write_bytes(content)
        restored = {str(p.relative_to(package)): digest(p.read_bytes()) for p in original}
        (out / "restored.json").write_text(json.dumps(restored, indent=2) + "\n")
        require(all(sha == hashes[name]["before"] for name, sha in restored.items()), "Restore mismatch")


if __name__ == "__main__":
    raise SystemExit(main())
