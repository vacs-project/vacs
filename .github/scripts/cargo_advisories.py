#!/usr/bin/env python3
"""Keeps one GitHub issue in step with the advisories cargo-deny reports.

    cargo deny --format json check advisories 2> REPORT
    cargo_advisories.py REPORT

Opens the issue on the first advisory, rewrites its body when the list changes, comments when an
advisory is new and closes the issue once none are left. Exits nonzero without touching the
issue when the report is incomplete. Needs GH_TOKEN and GH_REPO.
"""

import json
import os
import re
import subprocess
import sys
from pathlib import Path

TITLE = "Cargo advisories need attention"
LABELS = ["dependencies", "rust"]
FOOTER = (
    "This issue is updated daily and closes itself once the check passes. To accept an advisory, "
    "add it to `ignore` in `deny.toml` with a reason."
)


def read_findings(path):
    """Returns a sorted list of (key, markdown line), one per advisory and crate version."""
    report = Path(path).read_text()
    entries = [json.loads(line) for line in report.splitlines() if line.startswith("{")]
    if not any(entry["type"] == "summary" for entry in entries):
        sys.exit(f"cargo-deny did not finish, its report has no summary:\n{report}")

    findings = {}
    for entry in entries:
        fields = entry["fields"]
        if entry["type"] != "diagnostic" or fields["severity"] != "error":
            continue
        crate = " ".join(fields["labels"][0]["span"].split()[:2])
        advisory = fields.get("advisory")
        if advisory:
            name = advisory["id"]
            link = f"[{name}](https://rustsec.org/advisories/{name})"
        else:
            name = link = fields["code"]
        findings[f"{name} {crate}"] = f"- {link} `{crate}` ({fields['code']}): {fields['message']}"
    return sorted(findings.items())


def gh(*args, stdin=None):
    result = subprocess.run(["gh", *args], input=stdin, stdout=subprocess.PIPE, text=True, check=True)
    return result.stdout


def find_issue():
    # Anyone can open an issue with this title, so only the workflow's own issues count.
    path = f"repos/{os.environ['GH_REPO']}/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100"
    return next((issue for issue in json.loads(gh("api", path)) if issue["title"] == TITLE), None)


def main(report):
    findings = read_findings(report)
    issue = find_issue()
    lines = [line for _, line in findings]
    keys = " | ".join(key for key, _ in findings)
    body = "\n".join([f"<!-- advisories: {keys} -->", *lines, "", FOOTER])

    if not findings:
        if issue:
            gh("issue", "close", str(issue["number"]), "--comment", "The advisories check passes again.")
        print("No advisories")
        return

    print("\n".join(lines))
    if not issue:
        labels = [arg for label in LABELS for arg in ("--label", label)]
        gh("issue", "create", "--title", TITLE, "--body-file", "-", *labels, stdin=body)
        return

    number = str(issue["number"])
    marker = re.search(r"<!-- advisories: (.*?) -->", issue["body"] or "")
    known = marker.group(1).split(" | ") if marker else []
    new = [line for key, line in findings if key not in known]
    # Editing a body notifies nobody. Comment first so a failure in between repeats the
    # notification on the next run instead of losing it.
    if new:
        gh("issue", "comment", number, "--body-file", "-", stdin="\n".join(["New advisories:", "", *new]))
    if marker is None or marker.group(1) != keys:
        gh("issue", "edit", number, "--body-file", "-", stdin=body)


if __name__ == "__main__":
    main(sys.argv[1])
