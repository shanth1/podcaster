"""Exercise capture errors, partial access and input changes without a real device."""
import os
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as p:
    args = [
        "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
    ]
    if os.getenv("LAN_TEST_SPKI"):
        args.append("--ignore-certificate-errors-spki-list=" + os.environ["LAN_TEST_SPKI"])
    browser = p.chromium.launch(channel=os.getenv("BROWSER_CHANNEL") or None, args=args)
    tab = browser.new_page()
    tab.set_default_timeout(8000)
    tab.add_init_script("""
        const native = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        window.errors = {audio:"NotAllowedError", video:"NotFoundError"};
        window.opened = [];
        navigator.mediaDevices.getUserMedia = async constraints => {
            const kind = constraints.audio ? "audio" : "video";
            const failure = window.errors[kind];
            if (failure) throw new DOMException("", failure);
            if (kind === "video" && window.delayVideo)
                await new Promise(resolve => window.resumeVideo = resolve);
            const stream = await native(constraints);
            window.opened.push(...stream.getTracks());
            return stream;
        };
    """)
    tab.goto(os.getenv("STATION_URL", "http://127.0.0.1:8090") + "/studio")

    def click(name):
        tab.get_by_role("button", name=name, exact=True).click()

    if os.getenv("STUDIO_KEY"):
        tab.get_by_placeholder("Ключ студии").fill(os.environ["STUDIO_KEY"])
        click("Войти")
    click("Только камера")
    expect(tab.get_by_role("alert")).to_contain_text("NotFoundError")
    click("Только звук")
    expect(tab.get_by_role("alert")).to_contain_text("NotAllowedError")
    tab.evaluate("delete window.errors.video")
    click("Включить камеру и звук")
    expect(tab.get_by_role("alert")).to_contain_text("NotAllowedError")
    expect(tab.locator(".tile video")).to_have_count(1)
    expect(tab.locator("meter")).to_have_count(0)
    tab.evaluate("delete window.errors.audio")
    click("Включить микрофон")
    expect(tab.locator("meter")).to_have_count(1)
    tab.locator(".devices select").first.select_option(index=1)
    tab.wait_for_function("opened.length === 3 && opened[0].readyState === 'ended'")
    tab.evaluate("window.errors.video = 'NotReadableError'")
    tab.locator(".devices select").first.select_option(value="")
    expect(tab.get_by_role("alert")).to_contain_text("NotReadableError")
    assert tab.evaluate("opened[2].readyState === 'live'")
    click("Отключить устройства")
    tab.wait_for_function("opened.every(t => t.readyState === 'ended')")
    tab.evaluate("delete window.errors.video; window.delayVideo=true")
    click("Включить камеру и звук")
    tab.wait_for_function("window.resumeVideo && opened.at(-1).readyState==='live'")
    click("Отменить")
    tab.wait_for_function("opened.every(t=>t.readyState==='ended')")
    count = tab.evaluate("opened.length")
    tab.evaluate("window.resumeVideo()")
    tab.wait_for_function("n=>opened.length>n && opened.every(t=>t.readyState==='ended')",arg=count)
    expect(tab.locator(".tile video")).to_have_count(0)
    browser.close()
    print("Capture errors, partial access, device replacement and release OK")
