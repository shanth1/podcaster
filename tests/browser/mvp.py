"""Smoke test against an isolated MVP, using synthetic devices only."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

url = os.getenv("MVP_URL", "http://127.0.0.1:8090")
out = Path("tmp/mvp")
out.mkdir(parents=True, exist_ok=True)
expect.set_options(timeout=16000)


def button(tab, label):
    return tab.get_by_role("button", name=label, exact=True)


def create_page(browser):
    ctx = browser.new_context(viewport={"width": 1320, "height": 860})
    ctx.set_default_timeout(15000)
    ctx.add_init_script("""
      window.rtcPeers = [];
      window.RTCPeerConnection = class extends RTCPeerConnection {
        constructor(...args) { super(...args); window.rtcPeers.push(this); }
      };
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async text => { window.copiedLink = text; } }
      });
    """)
    tab = ctx.new_page()
    tab.on("pageerror", lambda e: print("Page error:", e.name, flush=True))
    return tab


def received(tab, count):
    tab.wait_for_function("""async expected => {
      let video = 0, audio = 0;
      for (const peer of window.rtcPeers) {
        if (peer.connectionState !== 'connected') continue;
        (await peer.getStats()).forEach(s => {
          if (s.type !== 'inbound-rtp') return;
          if (s.kind === 'video' && s.framesDecoded > 5) video++;
          if (s.kind === 'audio' && s.totalAudioEnergy > 0) audio++;
        });
      }
      return audio >= expected && video >= expected;
    }""", arg=count, timeout=25000)


def playing(tab, count):
    tab.bring_to_front()
    tab.wait_for_function("""expected => {
      const videos = Array.from(document.querySelectorAll("video"));
      return videos.length === expected && videos.every(v => {
        if (!v.videoWidth || v.paused || v.readyState < 2 || !v.currentTime) return false;
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        ctx.drawImage(v,0,0,20,10);
        return ctx.getImageData(0,0,20,10).data.some((c,i)=>i%4===1 && c>80);
      });
    }""", arg=count)


def exercise(browser):
    host, viewer, guest = [create_page(browser) for _ in range(3)]
    viewer.goto(url + "/watch")
    host.goto(url + "/studio")
    if os.getenv("STUDIO_KEY"):
        host.get_by_placeholder("Ключ студии").fill(os.environ["STUDIO_KEY"])
        button(host, "Войти").click()
    expect(button(viewer, "Начать эфир")).to_have_count(0)
    button(host, "Включить камеру и звук").click()
    host.wait_for_function("document.querySelector('video')?.videoWidth > 0")
    host.wait_for_function("document.querySelector('meter')?.value > 0")
    print("Preview OK", flush=True)
    button(host, "Начать эфир").click()
    expect(host.locator("[data-phase]")).to_have_text("В эфире")
    button(viewer, "Включить звук").click()
    received(viewer, 1)
    playing(viewer, 1)
    expect(host.get_by_text("Зрителей · 1")).to_be_visible()
    second = viewer.context.new_page()
    second.goto(url + "/watch")
    for _ in range(3):
        second.reload(timeout=7000)
    playing(second, 1)
    expect(host.get_by_text("Зрителей · 2")).to_be_visible()
    second.close()
    expect(host.get_by_text("Зрителей · 1")).to_be_visible()
    print("Viewer decoded video and non-silent audio", flush=True)
    button(host, "Пригласить гостя").click()
    host.wait_for_function("window.copiedLink?.includes('/guest#')")
    guest.goto(host.evaluate("window.copiedLink"))
    button(guest, "Включить камеру и звук").click()
    button(guest, "Войти в эфир").click()
    received(viewer, 2)
    received(host, 1)
    received(guest, 1)
    for tab in (guest, viewer, host):
        playing(tab, 2)
    print("Two-way guest + two sources at viewer OK", flush=True)
    button(host, "Выключить микрофон").click()
    host.wait_for_function("!document.querySelector('video').srcObject.getAudioTracks()[0].enabled")
    host.wait_for_function("document.querySelector('meter')?.value === 0")
    button(host, "Включить микрофон").click()
    viewer.get_by_placeholder("Сообщение").fill("Есть звук!")
    button(viewer, "Отправить").click()
    expect(guest.get_by_role("log")).to_contain_text("Есть звук!")
    host.screenshot(path=out / "studio.png", full_page=True)
    viewer.set_viewport_size({"width": 390, "height": 844})
    playing(viewer, 2)
    viewer.screenshot(path=out / "viewer.png", full_page=True)
    assert viewer.evaluate("document.documentElement.scrollWidth<=innerWidth")
    button(host, "Записать эфир").click()
    host.wait_for_timeout(3000)
    button(host, "● Остановить запись").click()
    with host.expect_download() as download:
        host.get_by_text("Скачать запись").click()
    download.value.save_as(out / "program.webm")
    print("Recording downloaded", flush=True)
    viewer.reload()
    received(viewer, 2)
    playing(viewer, 2)
    button(host, "Завершить эфир").click()
    for page in [viewer, host, guest]:
        expect(page.locator("[data-phase]")).to_have_text("Завершён")
        expect(page.locator("video")).to_have_count(0)
    print("Reload and STOP OK", flush=True)
    button(host, "Только звук").click()
    button(host, "Начать эфир").click()
    expect(viewer.locator("[data-phase]")).to_have_text("В эфире")
    expect(viewer.locator(".audioOnly")).to_have_count(1)
    viewer.wait_for_function("""async () => {
      for (const peer of window.rtcPeers) {
        if (peer.connectionState !== 'connected') continue;
        const stats = Array.from((await peer.getStats()).values());
        if (stats.some(s => s.type==='inbound-rtp' && s.kind==='audio' && s.totalAudioEnergy>0)) return true;
      }
      return false;
    }""")
    button(host, "Завершить эфир").click()
    expect(viewer.locator("[data-phase]")).to_have_text("Завершён")
    print("Second broadcast with audio only OK", flush=True)


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, args=[
        "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
    ])
    try:
        exercise(browser)
    except Exception:
        for i, ctx in enumerate(browser.contexts):
            for page in ctx.pages:
                print(i, page.locator("body").inner_text()[:550], flush=True)
        raise
    finally:
        browser.close()
