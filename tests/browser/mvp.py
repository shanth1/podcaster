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
      const videos = Array.from(document.querySelectorAll(".tile video"));
      return videos.length === expected && videos.every(v => {
        if (!v.videoWidth || v.paused || v.readyState < 2 || !v.currentTime) return false;
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        ctx.drawImage(v,0,0,20,10);
        return ctx.getImageData(0,0,20,10).data.some((c,i)=>i%4===1 && c>80);
      });
    }""", arg=count)


def watch_video(tab):
    tab.bring_to_front()
    tab.locator('[data-program]').scroll_into_view_if_needed()
    tab.wait_for_function("""() => {
        const v = document.querySelector('[data-program]');
        return v && v.videoWidth === 1280 && v.currentTime > 0 && !v.paused
    }""", timeout=22000)


def exercise(browser):
    host, viewer, guest = [create_page(browser) for _ in range(3)]
    for page, frequency in [(host, 440), (guest, 880)]:
        page.add_init_script("""
          const native = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
          navigator.mediaDevices.getUserMedia = async constraints => {
            const result = await native(constraints);
            const ctx = new AudioContext();
            const oscillator = ctx.createOscillator(), vol = ctx.createGain();
            const out = ctx.createMediaStreamDestination();
            oscillator.frequency.value = %d;
            vol.gain.value = 0.3;
            oscillator.connect(vol).connect(out);
            oscillator.start();
            result.getAudioTracks().forEach(t=>{result.removeTrack(t);t.stop()});
            result.addTrack(out.stream.getAudioTracks()[0]);
            window.testAudio = {ctx, oscillator};
            await ctx.resume();
            return result;
          };
        """ % frequency)
    host.goto(url + "/studio")
    viewer.goto(url + "/watch")
    for tab, key, label in [(host, "STUDIO_KEY", "Ключ студии"), (viewer, "WATCH_KEY", "Ключ просмотра")]:
        if os.getenv(key):
            tab.get_by_placeholder(label).fill(os.environ[key])
            button(tab, "Войти").click()
    expect(button(viewer, "Начать эфир")).to_have_count(0)
    button(host, "Включить камеру и звук").click()
    playing(host, 1)
    host.wait_for_function("document.querySelector('meter')?.value > 0")
    button(host, "Войти в звонок").click()
    button(host, "Пригласить гостя").click()
    host.wait_for_function("window.copiedLink?.includes('/guest#')")
    guest.goto(host.evaluate("window.copiedLink"))
    button(guest, "Включить камеру и звук").click()
    button(guest, "Войти в звонок").click()
    for tab in (host, guest):
        received(tab, 1)
        playing(tab, 2)
    expect(viewer.locator('video')).to_have_count(0)
    print("Two-way private call OK", flush=True)
    host.locator('select').select_option('cube')
    expect(host.locator('select')).to_have_value('cube')
    button(host, "Начать эфир").click()
    expect(host.locator("[data-phase]")).to_have_text("В эфире", timeout=26000)
    watch_video(viewer)
    button(viewer, "Включить звук").click()
    expect(host.get_by_text("Зрителей · 1")).to_be_visible()
    assert viewer.evaluate("window.rtcPeers.length === 0")
    button(host, "Записать эфир").click()
    print("Viewer decoding program, no access to raw tracks", flush=True)
    for tab in (guest, host):
        watch_video(tab)
        assert tab.locator('[data-program]').evaluate("v=>v.muted")
    host.screenshot(path=out / 'studio.png', full_page=True)
    if viewer.locator("aside").count():
        viewer.get_by_placeholder("Сообщение").fill("Есть звук!")
        button(viewer, "Отправить").click()
        expect(guest.get_by_role("log")).to_contain_text("Есть звук!")
    viewer.set_viewport_size({"width": 390, "height": 844})
    watch_video(viewer)
    viewer.screenshot(path=out / "viewer.png", full_page=True)
    assert viewer.evaluate("document.documentElement.scrollWidth<=innerWidth")
    viewer.wait_for_timeout(3000)
    button(host,"Отключить · Гость").click()
    expect(button(host,"Вернуть · Гость")).to_be_visible()
    expect(host.locator('[data-mix]')).to_have_attribute('data-mix','applied')
    host.locator('select').select_option('grid')
    expect(host.locator('select')).to_have_value('grid')
    for _ in range(3):
        viewer.reload(timeout=7000)
    watch_video(viewer)
    viewer.wait_for_timeout(2000)
    viewer.screenshot(path=out / 'grid.png',full_page=True)
    print("Reload, grid and guest mute OK", flush=True)
    host.reload()
    expect(button(host, "Завершить эфир")).to_be_visible()
    watch_video(host)
    watch_video(viewer)
    button(host, "Завершить эфир").click()
    for page in [viewer,host,guest]:
        expect(page.locator("[data-phase]")).to_have_text("Завершён")
        expect(page.locator('[data-program]')).to_have_count(0)
    expect(guest.locator('.tile')).to_have_count(1)
    with host.expect_download() as download:
        host.get_by_text("Скачать запись").click()
    download.value.save_as(out / "program.ts")
    print("Recording finalized on STOP, guest stays in call", flush=True)
    button(host, "Только звук").click()
    button(host, "Начать эфир").click()
    watch_video(viewer)
    expect(host.locator("[data-phase]")).to_have_text("В эфире")
    button(host, "Завершить эфир").click()
    expect(viewer.locator("[data-phase]")).to_have_text("Завершён")
    button(host, "Завершить звонок").click()
    expect(guest.locator('video')).to_have_count(0)
    print("Second broadcast OK", flush=True)


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, channel=os.getenv('BROWSER_CHANNEL') or None, args=[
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
