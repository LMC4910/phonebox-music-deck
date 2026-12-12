"""The only program PhoneBox's numeric shortcut invokes. No shells or URL arguments."""
import re
import sqlite3
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from spool import submit

if __name__ == "__main__":
    try:
        ok = len(sys.argv) == 2 and re.fullmatch(r"[0-9]{1,12}", sys.argv[1]) and submit(int(sys.argv[1]))
    except (OSError, sqlite3.Error):
        ok = False
    sys.exit(0 if ok else 1)
