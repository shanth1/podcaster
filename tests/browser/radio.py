"""Check the built receiver on its own temporary loopback port."""
from pathlib import Path
import subprocess

from playwright.sync_api import expect, sync_playwright


def check_receiver(browser, url, width):
    page = browser.new_page(
        viewport={"width": width, "height": 800}, reduced_motion="reduce"
    )
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    status = page.get_by_role("status")
    expect(status).to_contain_text("Настройтесь на волну")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.get_by_label("Ваш код").fill("123456")
    expect(status).to_contain_text("Коды не совпали")
    page.screenshot(path=f"tmp/radio/noise-{width}.png")
    page.get_by_role("button", name="Вставить код").click()
    expect(status).to_contain_text("На одной волне")
    page.screenshot(path=f"tmp/radio/tuned-{width}.png")
    page.get_by_role("button", name="English").click()
    expect(status).to_contain_text("Tuned in")
    page.get_by_role("button", name="Reset").click()
    expect(page.get_by_label("Your code")).to_have_value("")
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
