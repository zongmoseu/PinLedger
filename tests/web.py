"""Verify the release app without network access."""

import os
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser = p.chromium.launch(channel=os.environ.get("BROWSER_CHANNEL") or None)
    page = browser.new_page(offline=True, viewport={"width": 1440, "height": 1050})
    page.set_default_timeout(3500)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto((root / "PinLedger.html").as_uri())
    assert not errors, errors
    expect(page.locator(".issue")).to_have_count(9)
    if "--capture" in sys.argv:
        (root / "docs").mkdir(exist_ok=True)
        page.screenshot(path=root / "docs/workbench.png")
    page.locator(".issue").first.click()
    expect(page.locator("#position")).to_have_text("L3")
    page.fill("#search", "key_n")
    assert page.locator("#rows tr").count() == 4
    page.check("#problems")
    assert page.locator("#rows tr").count() == 1
    page.click("#draft")
    draft = page.locator("#draftText").inner_text()
    with page.expect_download() as saved:
        page.click("#getDraft")
    assert saved.value.path().read_text().strip() == draft.strip()
    page.locator("#preview form button").click()
    page.fill("#code", draft)
    expect(page.locator("#title")).to_contain_text("已核对")
    with page.expect_download() as saved:
        page.click("#export")
    assert len(saved.value.path().read_text(encoding="utf-8-sig").splitlines()) == 16
    page.fill("#code", draft + "\nsource unknown.tcl\n")
    expect(page.locator("#title")).to_contain_text("未解析")
    page.click("#outside")
    expect(page.locator("#scopeList")).to_contain_text("无法静态解析")
    page.locator("#scope form button").click()
    with page.expect_download():
        page.click("#save")
    for name, file in [("xdc", "known.xdc"), ("net", "top-only.csv"), ("board", "vivado.csv")]:
        page.locator("#" + name).set_input_files(root / "examples" / file)
        expect(page.locator("#" + name + "Name")).to_have_text(file)
    expect(page.locator("#title")).to_contain_text("已核对")
    page.uncheck("#useBoard")
    expect(page.locator("#banner")).to_contain_text("仅做结构检查")
    expect(page.locator("#draft")).to_be_disabled()
    page.select_option("#demo", "broken")
    for w in [360, 400, 780, 1100, 1366]:
        page.set_viewport_size({"width": w, "height": 900})
        assert page.evaluate("document.body.scrollWidth<=innerWidth"), w
    assert not errors, errors
    browser.close()
    print("UI_PASS diagnostics, draft, downloads, Vivado import, unsupported commands, 5 widths")
