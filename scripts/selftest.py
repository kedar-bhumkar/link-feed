"""Test a built feed in headless Chrome at desktop, phone and touch-screen sizes.

    python selftest.py --out ./my-feed                 # PASS/FAIL lines; exit code 1 on any failure
    python selftest.py --out ./my-feed --screenshots   # also saves desktop.png and phone.png next to the page

Copies assets/test/selftest.html into the feed folder for the run and removes it afterwards.
Reduced motion is forced so smooth scrolling doesn't race the checks.
"""
from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path
from urllib.parse import unquote

SKILL = Path(__file__).resolve().parent.parent
CANDIDATES = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
]
SIZES = [(1400, 900, False), (1024, 800, True), (390, 844, False), (390, 844, True)]


def find_chrome() -> str:
    for c in CANDIDATES:
        if os.path.exists(c):
            return c
    for name in ("google-chrome", "chromium", "chromium-browser", "chrome", "msedge"):
        p = shutil.which(name)
        if p:
            return p
    sys.exit("Chrome/Edge not found. Install one or add it to PATH.")


def run(chrome: str, url: str, profile: str, extra: list[str], budget: int = 25000) -> str:
    r = subprocess.run([chrome, "--headless=new", "--disable-gpu", "--force-prefers-reduced-motion",
                        "--allow-file-access-from-files", f"--user-data-dir={profile}",
                        f"--virtual-time-budget={budget}", *extra, url],
                       capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180)
    return r.stdout


def run_checks(chrome: str, url: str, profile: str, size: str, limit: int = 90) -> str:
    """Run the test page in real time (dialog events don't fire reliably in virtual time) and return its lines."""
    p = subprocess.Popen([chrome, "--headless=new", "--disable-gpu", "--force-prefers-reduced-motion",
                          "--allow-file-access-from-files", "--enable-logging=stderr", f"--user-data-dir={profile}",
                          f"--window-size={size}", url],
                         stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace")
    timer = threading.Timer(limit, p.kill)
    timer.start()
    try:
        for line in p.stderr:
            m = re.search(r"SELFTEST(.*?)END", line)
            if m:
                return unquote(m.group(1))
        return ""
    finally:
        timer.cancel()
        p.kill()
        p.wait()


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--screenshots", action="store_true")
    a = ap.parse_args()
    out = a.out.resolve()
    if not (out / "index.html").exists():
        sys.exit(f"No index.html in {out}")
    chrome = find_chrome()
    test = out / "_selftest.html"
    shutil.copy2(SKILL / "assets" / "test" / "selftest.html", test)
    failed = 0
    try:
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            for w, h, coarse in SIZES:
                url = test.as_uri() + f"?w={w}&h={h}&coarse={int(coarse)}"
                text = run_checks(chrome, url, str(Path(tmp) / f"p{w}{coarse}"), f"{w + 20},{h + 200}")
                if not re.search(r"^(PASS|FAIL) ", text, re.M):
                    text = "FAIL no results (page did not finish)"
                print(f"=== {w}x{h}{' touch' if coarse else ''}")
                for line in text.splitlines():
                    if line.startswith("FAIL"):
                        failed += 1
                    print("  " + line)
            if a.screenshots:
                # headless Chrome won't go below ~500 px wide, so the phone shot frames the page at 390 px
                (out / "_shot.html").write_text(
                    '<!DOCTYPE html><body style="margin:0;background:#888"><iframe src="index.html" '
                    'style="width:390px;height:844px;border:0;display:block;background:#fff"></iframe>', encoding="utf-8")
                for name, page, size in (("desktop", "index.html", "1440,900"), ("phone", "_shot.html", "520,844")):
                    run(chrome, (out / page).as_uri(), str(Path(tmp) / f"s{name}"),
                        [f"--window-size={size}", "--hide-scrollbars", f"--screenshot={out / (name + '.png')}"], 8000)
                    print(f"screenshot: {out / (name + '.png')}")
    finally:
        test.unlink(missing_ok=True)
        (out / "_shot.html").unlink(missing_ok=True)
    print(f"\n{'ALL PASSED' if not failed else f'{failed} FAILED'}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
