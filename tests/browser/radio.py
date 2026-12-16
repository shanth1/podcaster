"""Check the built receiver on its own temporary loopback port."""
from pathlib import Path
import subprocess

from playwright.sync_api import expect, sync_playwright


def check_receiver(browser, url, width):
    page = browser.new_page(
        viewport={"width": width, "height": 640 if width == 320 else 800},
        reduced_motion="reduce" if width == 320 else "no-preference",
        color_scheme="light" if width == 320 else "dark",
    )
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda req: errors.append(req.url) if "/api/" in req.url else None)
    page.add_init_script("""window.captures = 0;
        navigator.mediaDevices.getUserMedia = () => { window.captures++ };""")
    page.goto(url)
    status = page.get_by_role("status")
    expect(status).to_contain_text("Настройтесь на волну")
    expect(page.locator("a")).to_have_count(0)
    expect(page.locator(".sl-frequency")).to_contain_text("0 / 6")
    if width == 320:
        expect(page.locator("nav button").first).to_be_disabled()
    else:
        page.get_by_role("button", name="Остановить движение").click()
    expect(page.locator(".sl")).to_have_attribute("data-motion", "off")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.get_by_label("Ваш код").fill("00-17")
    expect(page.get_by_label("Ваш код")).to_have_value("0017")
    expect(page.locator(".sl-frequency")).to_contain_text("4 / 6")
    page.get_by_label("Ваш код").fill("123456")
    expect(status).to_contain_text("Коды не совпали")
    expect(page.get_by_label("Ваш код")).to_have_attribute("aria-invalid", "true")
    page.screenshot(path=f"tmp/radio/noise-{width}.png")
    page.get_by_role("button", name="Вставить код").click()
    expect(status).to_contain_text("На одной волне")
    page.screenshot(path=f"tmp/radio/tuned-{width}.png")
    expect(page.locator(".sl-frequency")).to_contain_text("✓ 6 / 6")
    page.get_by_role("button", name="EN", exact=True).click()
    expect(status).to_contain_text("Tuned in")
    page.get_by_role("button", name="Reset").click()
    expect(page.get_by_label("Your Radio code")).to_have_value("")
    page.locator("nav button").nth(1).click()
    expect(page.locator(".sl")).to_have_attribute("data-theme", "dark" if width == 320 else "light")
    assert page.evaluate("window.captures === 0")
    assert page.evaluate("Object.keys(localStorage).every(k => ['language','theme','motion'].includes(k))")
    assert not errors, errors
    page.close()


Path("tmp/radio").mkdir(parents=True, exist_ok=True)
with subprocess.Popen(
    ["./bin/radio", "-port", "0"], stderr=subprocess.PIPE, text=True
) as server:
    try:
        line = server.stderr.readline()
        url = line.split()[-1]
        assert url.startswith("http://127.0.0.1:"), line
        with sync_playwright() as playwright:
            chromium = playwright.chromium.launch()
            for width in (320, 390, 1024):
                check_receiver(chromium, url, width)
            chromium.close()
    finally:
        server.terminate()
