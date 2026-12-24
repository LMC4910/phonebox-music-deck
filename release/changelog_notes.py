"""Extract the exact tagged release entry, not Unreleased or other versions."""
from pathlib import Path
import re
import sys

HEADER = re.compile(r"^## \[([^\]]+)\].*$", re.MULTILINE)
TAG = re.compile(r"v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)")

def notes(text: str, tag: str) -> str:
    if not TAG.fullmatch(tag):
        raise ValueError("Expected an exact stable vMAJOR.MINOR.PATCH tag.")
    headings = list(HEADER.finditer(text))
    matches = [i for i, match in enumerate(headings) if match.group(1) == tag[1:]]
    if len(matches) != 1:
        raise ValueError("Add one exact version section to CHANGELOG.md before tagging.")
    i = matches[0]
    end = headings[i + 1].start() if i + 1 < len(headings) else len(text)
    body = text[headings[i].end():end].strip()
    if not body or len(body) > 30000:
        raise ValueError("Changelog entry is empty or too large.")
    return body

if __name__ == "__main__":
    try:
        if len(sys.argv) != 2:
            raise ValueError("Pass one stable release tag.")
        print(notes((Path(__file__).resolve().parents[1] / "CHANGELOG.md").read_text(encoding="utf-8"), sys.argv[1]))
    except ValueError as exc:
        sys.exit(str(exc))
