"""Local check of private/preview.html (browser-only storage): enter a name, change statuses through the UI,
then screenshot the dashboard, tracker and history. Usage: python -I tools/preview_check.py <outdir>"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
errors = []
with sync_playwright() as pw:
    br = pw.chromium.launch()
    pg = br.new_page(viewport={"width": 1280, "height": 900})
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    pg.goto((ROOT / "private" / "preview.html").as_uri())
    pg.fill("#me", "Test User")
    pg.dispatch_event("#me", "change")
    pg.click("nav.tabs >> text=Action tracker")
    for aid, st in [("ER-01", "Complete"), ("ER-02", "Complete"), ("ER-07", "In progress"), ("ER-10", "Blocked"), ("ER-15", "In progress")]:
        pg.select_option(f'tr[data-id="{aid}"] select[data-f="status"]', st)
        pg.wait_for_timeout(150)
    pg.fill('tr[data-id="ER-10"] textarea', "Waiting on SSE decision on minimum numbers")
    pg.dispatch_event('tr[data-id="ER-10"] textarea', "change")
    pg.wait_for_timeout(200)
    pg.screenshot(path=str(OUT / "tracker.png"), full_page=True)
    pg.click("nav.tabs >> text=Dashboard")
    pg.wait_for_timeout(300)
    pg.screenshot(path=str(OUT / "dashboard.png"), full_page=True)
    print("dashboard height", pg.evaluate("document.documentElement.scrollHeight"))
    pg.click("nav.tabs >> text=Risk register")
    pg.wait_for_timeout(300)
    pg.screenshot(path=str(OUT / "risks.png"), full_page=True)
    print("risk rows", pg.locator("#rtbl tbody tr").count())
    pg.click("nav.tabs >> text=Change history")
    pg.wait_for_timeout(200)
    print("log rows", pg.locator("#logt tbody tr").count())
    pg.click("nav.tabs >> text=Dashboard")
    pg.select_option("#fOwner", "SESO")
    pg.wait_for_timeout(200)
    print("SESO kpi:", pg.inner_text(".kpi.hero .s"))
    br.close()
print("errors:", errors or "none")
