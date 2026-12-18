"""Smoke test against an isolated station, using synthetic devices only."""
import array
import cmath
from concurrent.futures import ThreadPoolExecutor
import http.client
import json
import time
import math
import os
import subprocess
import urllib.request
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

url = os.getenv("STATION_URL", "http://127.0.0.1:8090")
out = Path("tmp/station")
out.mkdir(parents=True, exist_ok=True)
expect.set_options(timeout=16000)


def button(tab, label):
    return tab.get_by_role("button", name=label, exact=True)


def scene(host, name):
    host.locator('.scene-open').click()
    host.locator(f'[data-scene="{name}"]').click()
    button(host, 'Применить').click()
    expect(host.locator('.scene-open')).to_have_attribute('data-current-scene', name)


def end_broadcast(host):
    host.once("dialog", lambda dialog: dialog.accept())
    button(host, "Завершить эфир").click()


def create_page(browser):
    ctx = browser.new_context(viewport={"width": 1320, "height": 860})
    ctx.set_default_timeout(15000)
    ctx.add_init_script("""
      window.signals = [];
      window.WebSocket = class extends WebSocket {
        constructor(...args) {
          super(...args);
          if (new URL(this.url).pathname.includes('/rtc')) signals.push(this);
        }
      };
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


def fresh_frames(tab):
    """Wait for a new frame from every tile, even if a frozen image is visible."""
    tab.wait_for_function("""() => {
        const tiles = [...document.querySelectorAll('.tile video')];
        if (!window.frameBaseline) {
            window.frameBaseline = tiles.map(v => v.getVideoPlaybackQuality().totalVideoFrames);
            return false;
        }
        return tiles.length > 0 && tiles.length === frameBaseline.length &&
            tiles.every((v, i) => v.getVideoPlaybackQuality().totalVideoFrames > frameBaseline[i]);
    }""", timeout=8000)
    tab.evaluate("delete window.frameBaseline")


def check_recording(path):
    streams = json.loads(subprocess.check_output([
        'ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type',
        '-of', 'json', str(path),
    ]))['streams']
    assert {'audio', 'video'} <= {stream['codec_type'] for stream in streams}
    audio = array.array('h', subprocess.check_output([
        'ffmpeg', '-v', 'error', '-i', str(path), '-ac', '1', '-ar', '8000',
        '-f', 's16le', '-',
    ]))
    def tones(samples):
        return [abs(sum(v * cmath.exp(2j * math.pi * f * j / 8000)
                        for j, v in enumerate(samples))) / len(samples)
                for f in (440, 880, 1130, 1570)]
    assert len(audio) >= 32000
    blocks = [tones(audio[i:i + 4000]) for i in range(0, len(audio) - 3999, 4000)]
    assert any(a > 500 and b > 500 for a, b, _, _ in blocks[:6]), blocks
    assert any(mic > 500 and screen > 500 for _, _, mic, screen in blocks), blocks
    assert all(screen < 100 for _, _, _, screen in blocks[-3:]), blocks[-3:]
    assert any(a > 500 and b < a / 20 for a, b, _, _ in blocks[-4:]), blocks


def current_run(tab):
    return tab.evaluate("""async () => {
        const {room} = await (await fetch('/api/config')).json();
        return (await (await fetch('/api/rooms/' + room + '/broadcast')).json()).runId;
    }""")


def initial_ticket_status(tab):
    # Keep the original media ticket inside the browser, including on failure.
    return tab.evaluate("""async () => {
        const token = new URL(signals[0].url).searchParams.get('access_token');
        if (!token) throw new Error('Missing media ticket');
        const response = await fetch('/rtc/validate', {
            headers: {Authorization: 'Bearer ' + token},
            credentials: 'omit'
        });
        return response.status;
    }""")


def assert_hls_audio(tab, mode):
    """Measure the actual AAC in a delivered HLS segment, not the recording."""
    cookies = "; ".join(f"{c['name']}={c['value']}" for c in tab.context.cookies(url))
    def get(path):
        request = urllib.request.Request(url + path, headers={"Cookie": cookies})
        with urllib.request.urlopen(request, timeout=3) as response:
            return response.read()
    run = current_run(tab)
    root = f"/api/program/{run}/"
    deadline = time.monotonic() + 25
    last = None
    while time.monotonic() < deadline:
        try:
            playlist = get(root + "index.m3u8").decode().splitlines()
            name = next(line for line in reversed(playlist) if line.endswith(".ts"))
            if name != last:
                last = name
                pcm = subprocess.check_output([
                    "ffmpeg", "-v", "error", "-i", "pipe:0", "-ac", "1", "-ar", "8000",
                    "-f", "s16le", "-",
                ], input=get(root + name))
                audio = array.array("h")
                audio.frombytes(pcm)
                if len(audio) >= 4000:
                    sample = audio[-8000:]
                    levels = [abs(sum(v * cmath.exp(2j * math.pi * f * j / 8000)
                                      for j, v in enumerate(sample))) / len(sample)
                              for f in (440, 880, 1130, 1570)]
                    host, guest, mic, screen = levels
                    valid = host > 100 and (
                        mode == "muted" and guest < host / 20
                        or mode == "both" and guest > 100
                        or mode == "boost" and guest > host * 1.3
                        or mode == "screen+mic" and screen > 500 and mic > 500
                        or mode == "screen" and screen > 500 and mic < 100
                        or mode == "mic" and mic > 500 and screen < 100
                        or mode == "removed" and mic < 100 and screen < 100
                    )
                    if valid:
                        print(f"HLS audio {mode}: 440={host:.1f}, 880={guest:.1f}, mic={mic:.1f}, screen={screen:.1f}", flush=True)
                        return
        except (OSError, subprocess.SubprocessError, StopIteration):
            pass
        time.sleep(.5)
    raise AssertionError(f"HLS audio did not reach {mode}; last segment {last}")


def watch_video(tab):
    tab.bring_to_front()
    tab.locator('[data-program]').scroll_into_view_if_needed()
    tab.wait_for_function("""() => {
        const v = document.querySelector('[data-program]');
        return v && v.videoWidth === 1280 && v.currentTime > 0 && !v.paused
    }""", timeout=22000)


def local_delivery(viewer):
    if not os.getenv("STATION_DELIVERY_TEST"):
        return
    assert url.startswith("http://127.0.0.1:") and not os.getenv("WATCH_KEY")
    run = current_run(viewer)
    root = "/api/program/" + run + "/"

    def consume(_):
        conn = http.client.HTTPConnection("127.0.0.1", int(url.split(":")[-1]), timeout=5)
        def get(name):
            conn.request("GET", root + name)
            response = conn.getresponse()
            assert response.status == 200
            return response.read()
        try:
            started = time.monotonic()
            segments = {}
            while time.monotonic() - started < 5:
                name = get("index.m3u8").decode().splitlines()[-1]
                if name not in segments:
                    segments[name] = len(get(name))
                time.sleep(0.5)
            assert len(segments) >= 4
            return sum(segments.values()) / len(segments)
        finally:
            conn.close()

    for count in (10, 30):
        with ThreadPoolExecutor(max_workers=count) as pool:
            rate = sum(pool.map(consume, range(count))) * 8 / 1e6
        print(f"{count} local HLS consumers, payload {rate:.2f} Mbps", flush=True)


def exercise(browser):
    host, viewer, guest = [create_page(browser) for _ in range(3)]
    for page, frequency in [(host, 440), (guest, 880)]:
        page.add_init_script("""
          const native = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
          navigator.mediaDevices.getUserMedia = async constraints => {
            const result = await native(constraints);
            if (!constraints.audio) return result;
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
    if os.getenv("STATION_SITE") == "classroom":
        expect(host.get_by_text("Seminar", exact=True)).to_be_visible()
        expect(viewer.locator("aside")).to_have_count(0)
        assert host.evaluate("async () => (await fetch('/api/rooms/lecture/messages')).status") == 404
    button(host, "Включить камеру и звук").click()
    playing(host, 1)
    host.wait_for_function("document.querySelector('meter')?.value > 0")
    button(host, "Войти в звонок").click()
    button(host, "Пригласить гостя").click()
    host.wait_for_function("window.copiedLink?.includes('/guest#')")
    expect(host.locator(".sharing .shareContent > svg")).to_be_visible()
    pin = host.locator(".sharing .pin").inner_text().replace(" ", "")
    assert pin.isdigit() and len(pin) == 8
    link = host.evaluate("window.copiedLink")
    if os.getenv("STATION_TEST_PIN"):
        guest.goto(url + "/guest")
        guest.get_by_placeholder("00000000").fill(pin)
        button(guest, 'Продолжить').click()
    else:
        guest.goto(link)
    button(guest, "Включить камеру и звук").click()
    button(guest, "Войти в звонок").click()
    for tab in (host, guest):
        received(tab, 1)
        playing(tab, 2)
    expect(viewer.locator('video')).to_have_count(0)
    original = guest.evaluate("async () => (await (await fetch('/api/config')).json()).guest.id")
    guest.goto(link)
    guest.wait_for_function("!location.hash")
    expect(guest.get_by_label('Код гостя')).to_have_count(0)
    playing(guest, 2)
    long_reconnect = os.getenv("STATION_LONG_RECONNECT") == "1"
    if long_reconnect:
        # Keep the call alive past the two-minute initial media ticket. Only
        # observe the timestamp, never copy a ticket into logs or test artifacts.
        print("Waiting for the initial guest media ticket to expire", flush=True)
        guest.wait_for_function("""() => {
            const payload = new URL(signals[0].url).searchParams.get('access_token').split('.')[1];
            const {exp} = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/')));
            return Date.now() > (exp + 1) * 1000;
        }""", polling=1000, timeout=135000)
        guest.context.set_offline(True)
    try:
        guest.evaluate("window.before = signals.length; signals.at(-1).close(4000)")
        if long_reconnect:
            # Exceed the source lease as well. This isolates just the guest.
            guest.wait_for_timeout(15000)
            assert guest.evaluate("!navigator.onLine")
            expect(guest.get_by_label('Код гостя')).to_have_count(0)
    finally:
        if long_reconnect:
            guest.context.set_offline(False)
    guest.wait_for_function("signals.length>before && signals.at(-1).readyState===WebSocket.OPEN", timeout=30000)
    expect(guest.locator('.call .strip .sl-indicator').first).to_contain_text('В звонке')
    playing(host, 2)
    playing(guest, 2)
    assert original == guest.evaluate("async () => (await (await fetch('/api/config')).json()).guest.id")
    assert host.locator('[data-membership]').get_attribute('data-membership') == original
    if long_reconnect:
        guest.wait_for_function("""async () => {
            const response = await fetch('/api/desk');
            return response.ok && document.querySelector('[data-phase]')?.dataset.phase==='idle';
        }""", polling=500, timeout=20000)
        print("Restored guest after initial ticket expiry and 15 seconds offline", flush=True)
    print("Guest signal reconnect preserved membership OK", flush=True)
    button(host, "Выключить камеру").click()
    expect(guest.locator('[data-person="host"] .audioOnly')).to_have_count(1)
    button(host, "Включить камеру").click()
    playing(guest, 2)
    host.locator(".devices select").first.select_option(index=1)
    expect(host.get_by_role("alert")).to_have_count(0)
    received(guest, 1)
    playing(guest, 2)
    host.set_viewport_size({"width": 390, "height": 844})
    host.evaluate("window.originalPeers = [...rtcPeers]")
    for _ in range(3):
        button(host, "Эфир").click()
        button(host, "Связь").click()
        playing(host, 2)
        fresh_frames(host)
    assert host.evaluate("rtcPeers.length === originalPeers.length && rtcPeers.every(p=>originalPeers.includes(p))")
    button(host, "Эфир").click()
    expect(host.locator(".mixer")).to_be_visible()
    expect(host.locator(".tile video")).to_have_count(2)
    assert host.evaluate("document.documentElement.scrollWidth <= innerWidth")
    button(host, "Связь").click()
    playing(host, 2)
    host.set_viewport_size({"width": 1320, "height": 860})
    print("Two-way private call, mobile mixer, camera restart and switch OK", flush=True)
    control = host.context.new_page()
    control.add_init_script("""
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: async text => { window.copiedLink = text; } }
        });
    """)
    control.goto(url + "/studio")
    expect(control.get_by_text("Устройства передаются из другой вкладки.", exact=False)).to_be_visible()
    expect(button(control, "Включить камеру и звук")).to_have_count(0)
    expect(control.get_by_role("slider", name="Усиление в программе · Гость")).to_be_enabled()
    expect(button(control,'Отключить')).to_be_visible()
    # Hold a confirmed close until another tab changes the roster.
    delayed_close = []
    host.route("**/api/studio/close", lambda route: delayed_close.append(route), times=1)
    host.once("dialog", lambda dialog: dialog.accept())
    with host.expect_request("**/api/studio/close"):
        button(host, "Завершить звонок для всех").click()
    button(control, 'Пригласить гостя').click()
    control.wait_for_function("window.copiedLink?.includes('/guest#')")
    link2 = control.evaluate("window.copiedLink")
    assert link2 != link
    expect(host.locator('.sharing .shareBox')).to_have_count(1)
    with host.expect_response("**/api/studio/close") as reply:
        delayed_close.pop().continue_()
    assert reply.value.status == 409
    expect(host.get_by_role('alert')).to_contain_text('Настройки изменились в другой вкладке')
    fresh_frames(host)
    playing(guest, 2)
    control.close()
    playing(host, 2)
    print("Second Studio tab stays a control panel without replacing host media", flush=True)
    if os.getenv("STATION_EXPECT_ENCODER_FAILURE"):
        button(host, "Начать эфир").click()
        expect(host.locator("[data-phase]")).to_have_attribute("data-phase", "failed", timeout=25000)
        expect(host.locator("[data-phase]")).to_contain_text("Нет эфира")
        expect(viewer.locator("video")).to_have_count(0)
        playing(guest, 2)
        print("Encoder failure isolated from call", flush=True)
    scene(host, 'cube')
    host.locator('.render-settings summary').click()
    mode = host.locator('.render-settings select')
    engine = os.getenv('STATION_TEST_ENGINE','auto')
    if engine != 'auto':
        mode.select_option(engine)
        expect(mode).to_have_value(engine)
    button(host, "Подготовить предпросмотр").click()
    expect(host.locator("[data-phase]")).to_contain_text("Предпросмотр готов", timeout=26000)
    watch_video(host)
    expect(mode).to_be_disabled()
    if engine != 'auto':
        host.wait_for_function("async mode => (await (await fetch('/api/desk')).json()).mix.actual===mode",arg=engine)
    expect(viewer.locator("video")).to_have_count(0)
    button(host, "Начать эфир").click()
    expect(host.locator("[data-phase]")).to_contain_text("В эфире", timeout=26000)
    watch_video(viewer)
    expect(host.get_by_text("Резервная сетка", exact=True)).to_have_count(0)
    button(viewer, "Включить звук").click()
    expect(host.get_by_text("Зрителей · 1")).to_be_visible()
    assert viewer.evaluate("window.rtcPeers.length === 0")
    local_delivery(viewer)
    button(host, "Записать эфир").click()
    button(viewer, "EN").click()
    expect(viewer.get_by_role("heading", name="Live stream")).to_be_visible()
    button(viewer, "RU").click()
    print("Viewer decoding program, no access to raw tracks", flush=True)
    for tab in (guest, host):
        watch_video(tab)
        assert tab.locator('[data-program]').evaluate("v=>v.muted")
    button(host, "Слушать программу").click()
    assert not host.locator('[data-program]').evaluate("v=>v.muted")
    assert host.locator('[data-person^="guest-"] video').evaluate("v=>v.muted")
    host.wait_for_function("document.querySelector('.program meter')?.value > 0")
    button(host, "Выключить контроль звука").click()
    assert host.locator('[data-program]').evaluate("v=>v.muted")
    assert not host.locator('[data-person^="guest-"] video').evaluate("v=>v.muted")
    assert_hls_audio(viewer, "both")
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
    guest_level = host.get_by_role("slider", name="Усиление в программе · Гость")
    box = guest_level.bounding_box()
    host.mouse.move(box["x"] + box["width"] * .6, box["y"] + box["height"] / 2)
    host.mouse.down()
    host.mouse.move(box["x"], box["y"] + box["height"] / 2, steps=5)
    host.mouse.up()
    expect(guest_level).to_have_value("0")
    expect(host.get_by_text("Вне микса · 0%", exact=True)).to_be_visible()
    expect(host.locator('[data-mix]')).to_have_attribute('data-mix','applied')
    assert_hls_audio(viewer, "muted")
    guest_level.press("End")
    expect(guest_level).to_have_value("200")
    expect(host.locator('[data-mix]')).to_have_attribute('data-mix','applied')
    assert_hls_audio(viewer, "boost")
    viewer.wait_for_timeout(2000)
    guest_level.press("Home")
    expect(guest_level).to_have_value("0")
    expect(host.locator('[data-mix]')).to_have_attribute('data-mix','applied')
    assert_hls_audio(viewer, "muted")
    scene(host, 'grid')
    for _ in range(3):
        viewer.reload(timeout=7000)
    watch_video(viewer)
    viewer.wait_for_timeout(2000)
    viewer.screenshot(path=out / 'grid.png',full_page=True)
    print("Reload, grid and guest mute OK", flush=True)
    second = create_page(browser)
    second.add_init_script('''
        const capture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        window.tracks=[];
        const tone = async frequency => {
            const ctx=window.testCtx??=new AudioContext();
            await ctx.resume();
            const osc=ctx.createOscillator(), vol=ctx.createGain(), out=ctx.createMediaStreamDestination();
            osc.frequency.value=frequency;
            vol.gain.value=.18;
            osc.connect(vol).connect(out);
            osc.start();
            return out.stream.getAudioTracks()[0];
        };
        navigator.mediaDevices.getDisplayMedia=async opts=>{
            window.requestedAudio=opts.audio;
            const canvas=document.createElement('canvas');
            canvas.width=640;canvas.height=360;
            const ctx=canvas.getContext('2d');
            setInterval(()=>{ctx.fillStyle='#00deed';ctx.fillRect(0,0,640,360);
              ctx.fillStyle='black';ctx.fillRect(Date.now()%600,0,15,20)},80);
            const stream=canvas.captureStream(12);
            window.screenTrack=stream.getVideoTracks()[0];
            tracks.push(screenTrack);
            if(opts.audio && !window.videoOnly){
                window.soundTrack=await tone(1570);
                tracks.push(soundTrack);
                stream.addTrack(soundTrack);
            }
            return stream;
        };
        window.captures=0;
        navigator.mediaDevices.getUserMedia=async opts=>{
            window.captures++;
            if(window.deny) throw new DOMException('', 'NotAllowedError');
            const stream=await capture(opts);
            if(opts.audio){
                stream.getAudioTracks().forEach(t=>{stream.removeTrack(t);t.stop()});
                stream.addTrack(await tone(1130));
            }
            tracks.push(...stream.getTracks());return stream;
        };
    ''')
    second.goto(url+'/guest')
    expect(second.get_by_label('Код гостя')).to_be_visible()
    expect(second.locator('video,.devices')).to_have_count(0)
    second.goto(link)
    expect(second.get_by_role('alert')).to_be_visible()
    expect(second.locator('video,.devices')).to_have_count(0)
    assert second.evaluate('captures===0')
    first_id=host.locator('[data-membership]').get_attribute('data-membership')
    second.goto(link2)
    expect(button(second,'Включить камеру и звук')).to_be_visible()
    member = second.evaluate("async () => (await (await fetch('/api/config')).json()).guest.id")
    second.evaluate("window.deny=true")
    button(second, 'Только звук').click()
    expect(second.get_by_role('alert')).to_contain_text("NotAllowedError")
    assert second.evaluate("captures===1 && tracks.length===0")
    second.evaluate("window.deny=false")
    button(second, 'Только звук').click()
    expect(button(second, 'Войти в звонок')).to_be_visible()
    button(second, 'Отключить устройства').click()
    second.wait_for_function("tracks.every(t=>t.readyState==='ended')")
    second.reload()
    expect(button(second,'Включить камеру и звук')).to_be_visible()
    expect(second.get_by_label('Код гостя')).to_have_count(0)
    assert member == second.evaluate("async () => (await (await fetch('/api/config')).json()).guest.id")
    button(second,'Включить камеру и звук').click()
    playing(second,1)
    assert second.evaluate('rtcPeers.length===0')
    button(second,'Войти в звонок').click()
    playing(host,3)
    playing(guest,3)
    playing(second,3)
    for page in [host, guest, second]:
        received(page, 2)
    expect(host.get_by_role('slider')).to_have_count(3)
    expect(host.locator('.scene-open')).to_have_attribute('data-sources','3')
    expect(host.locator('[data-mix]')).to_have_attribute('data-mix','applied')
    expect(host.locator('[data-membership]')).to_have_count(2)
    button(host, 'Пригласить гостя').click()
    expect(host.locator('.sharing .shareContent')).to_be_visible()
    button(host, 'Отозвать ссылку').click()
    expect(host.locator('.sharing .shareBox')).to_have_count(0)
    expect(host.locator('[data-membership]')).to_have_count(2)
    for tab in (host, guest, second):
        playing(tab, 3)
        fresh_frames(tab)
    print('Independent invitations from two tabs and revocation without disconnects OK', flush=True)
    host.locator('.scene-open').click()
    button(second,'Показать экран').click()
    expect(button(second,'Остановить показ')).to_be_visible()
    expect(host.locator('dialog [role=alert]')).to_be_visible()
    expect(button(host,'Применить')).to_have_count(0)
    button(host,'Обновить').click()
    expect(host.locator('.source-row')).to_have_count(4)
    button(host,'Отмена').click()
    playing(host,4)
    expect(host.get_by_role('slider')).to_have_count(3)
    assert second.evaluate("requestedAudio===false")
    button(second,'Остановить показ').click()
    second.wait_for_function("screenTrack.readyState==='ended'")
    playing(host,3)
    audio = second.get_by_role('checkbox', name='Передавать звук экрана')
    second.evaluate("window.videoOnly=true")
    audio.check()
    button(second,'Показать экран').click()
    playing(host,4)
    expect(second.get_by_text("Экран виден без звука. Для звука", exact=False)).to_be_visible()
    assert second.evaluate("requestedAudio===true")
    expect(host.get_by_role('slider')).to_have_count(3)
    second.evaluate("screenTrack.stop();screenTrack.dispatchEvent(new Event('ended'))")
    playing(host,3)
    second.evaluate("window.videoOnly=false")
    audio.check()
    button(second,'Показать экран').click()
    playing(host,4)
    expect(host.get_by_role('slider')).to_have_count(4)
    second.evaluate("soundTrack.stop();soundTrack.dispatchEvent(new Event('ended'))")
    expect(host.get_by_role('slider')).to_have_count(3)
    playing(host,4)
    button(second,'Остановить показ').click()
    playing(host,3)
    host.wait_for_function("async () => (await (await fetch('/api/desk')).json()).mix.sources.length===3")
    audio.check()
    button(second,'Показать экран').click()
    playing(guest,4)
    screen_level=host.get_by_role('slider',name='Усиление в программе · Экран')
    expect(screen_level).to_have_value('100')
    host.wait_for_function("""() => document.querySelector('.tile[data-screen] video')?.srcObject?.getAudioTracks().length===1""")
    assert_hls_audio(viewer, 'screen+mic')
    button(second,'Выключить микрофон').click()
    assert_hls_audio(viewer, 'screen')
    button(second,'Включить микрофон').click()
    audio.uncheck()
    assert_hls_audio(viewer, 'mic')
    audio.check()
    assert_hls_audio(viewer, 'screen+mic')
    screen_level.press('Home')
    expect(screen_level).to_have_value('0')
    assert_hls_audio(viewer, 'mic')
    screen_level.press('End')
    expect(screen_level).to_have_value('200')
    assert_hls_audio(viewer, 'screen+mic')
    second.set_viewport_size({"width":390, "height":844})
    expect(audio).to_be_checked()
    assert second.evaluate("document.documentElement.scrollWidth <= innerWidth")
    second.screenshot(path=out/'screen-audio.png',full_page=True)
    second.set_viewport_size({"width":1320, "height":860})
    host.screenshot(path=out/'screen-mixer.png',full_page=True)
    host.wait_for_function("async () => (await (await fetch('/api/desk')).json()).mix.sources.length===4")
    host.wait_for_function("""async () => {
        const {mix} = await (await fetch('/api/desk')).json();
        return mix.sources.length===4 && mix.revision===mix.applied;
    }""")
    expect(host.locator('.scene-open')).to_have_attribute('data-sources','4')
    host.locator('.scene-open').click()
    expect(host.locator('.source-row')).to_have_count(4)
    host.locator('[data-scene=stage]').click()
    host.get_by_role('button',name='На первое место · Экран').click()
    expect(host.locator('.source-row').first).to_have_attribute('data-kind','screen')
    host.screenshot(path=out/'scene-picker.png')
    button(host,'Применить').click()
    expect(host.locator('.scene-open')).to_have_attribute('data-current-scene','stage')
    viewer.bring_to_front()
    viewer.wait_for_function("""() => {
      const v=document.querySelector('[data-program]');
      const ctx=document.createElement('canvas').getContext('2d');
      ctx.drawImage(v,0,0,160,90);
      const [r,g,b]=ctx.getImageData(58,45,1,1).data;
      return r<30 && g>185 && b>195;
    }""",timeout=20000)
    print('Shared screen in main HLS panel, camera and microphone preserved',flush=True)
    run = current_run(viewer)
    assert initial_ticket_status(second) == 200
    host.once('dialog',lambda d:d.accept())
    host.locator(f'[data-membership]:not([data-membership="{first_id}"]) button').click()
    expect(second.get_by_text('Ведущий отключил вас от звонка.')).to_be_visible()
    second.wait_for_function("tracks.length>=2 && tracks.every(t=>t.readyState==='ended')")
    assert initial_ticket_status(second) == 403
    expect(screen_level).to_have_count(0)
    assert_hls_audio(viewer, 'removed')
    host.wait_for_function("async () => (await (await fetch('/api/desk')).json()).mix.sources.length===2")
    playing(host,2)
    playing(guest,2)
    expect(host.locator('[data-phase]')).to_have_attribute('data-phase','live')
    expect(host.locator('.desk .recording')).to_be_visible()
    watch_video(viewer)
    assert second.evaluate('''async () => (await fetch('/api/guest/join',{
        method:'POST',body:JSON.stringify({client:crypto.randomUUID()})
    })).status''') == 403
    if os.getenv('STUDIO_KEY') and viewer.locator('.chat').count():
        assert second.evaluate('''async run => {
            const {room} = await (await fetch('/api/config')).json();
            return (await fetch('/api/rooms/'+room+'/broadcast/'+run+'/messages', {
                method:'POST', body:JSON.stringify({text:'after kick'})
            })).status;
        }''', run) == 403
    # Require new media on the original run after removal, beyond already buffered frames.
    recording_dir = Path(os.environ.get('RECORDINGS_DIR', 'recordings'))
    partial = max(recording_dir.glob('*.partial.ts'), key=lambda p:p.stat().st_mtime_ns)
    size = partial.stat().st_size
    viewer.wait_for_function('''async run => {
        const root='/api/program/'+run+'/';
        const playlist=await fetch(root+'index.m3u8');
        if(!playlist.ok)return false;
        const segment=(await playlist.text()).trim().split(String.fromCharCode(10)).at(-1);
        if(!window.previousSegment)window.previousSegment=segment;
        if(segment===window.previousSegment)return false;
        const response=await fetch(root+segment);
        return response.ok && (await response.arrayBuffer()).byteLength > 188;
    }''',arg=run,timeout=12000,polling=300)
    # HLS publication queues the segment for an asynchronous file writer.
    deadline = time.monotonic() + 6
    while partial.stat().st_size <= size and time.monotonic() < deadline:
        time.sleep(0.1)
    assert partial.stat().st_size > size
    second.close()
    print('Two independent guests, guest reload, private prejoin, targeted kick during LIVE and recording OK', flush=True)
    host.reload()
    expect(button(host, "Завершить эфир")).to_be_visible()
    watch_video(host)
    watch_video(viewer)
    host.once("dialog", lambda dialog: dialog.dismiss())
    button(host, "Завершить эфир").click()
    expect(host.locator("[data-phase]")).to_have_attribute("data-phase", "live")
    end_broadcast(host)
    for page in [viewer,host,guest]:
        expect(page.locator("[data-phase]")).to_contain_text("Нет эфира")
        expect(page.locator('[data-program]')).to_have_count(0)
        expect(page.locator(".chat")).to_have_count(0)
    expect(guest.locator('.tile')).to_have_count(1)
    with host.expect_download() as download:
        host.get_by_text("Скачать запись").click()
    download.value.save_as(out / "program.ts")
    check_recording(out / "program.ts")
    print("Recording finalized on STOP, guest stays in call", flush=True)
    host.locator(".archive summary").click()
    row = host.locator(".archive article").first
    row.get_by_role("button", name="Смотреть").click()
    row.locator("video").evaluate("(video) => { video.muted = true; video.play(); }")
    host.wait_for_function("document.querySelector('.archive video')?.currentTime > 0")
    row.get_by_role("button", name="Закрыть").click()
    host.once("dialog", lambda d: d.accept("Test recording"))
    row.get_by_role("button", name="Переименовать").click()
    expect(row.locator("strong")).to_have_text("Test recording")
    host.locator(".archive summary").click()
    print("Archive playback and rename OK", flush=True)
    button(host, "Только звук").click()
    button(host, "Войти в звонок").click()
    button(host, "Начать эфир").click()
    watch_video(viewer)
    expect(host.locator("[data-phase]")).to_contain_text("В эфире")
    if viewer.locator("aside").count():
        expect(viewer.locator("aside")).not_to_contain_text("Есть звук!")
    end_broadcast(host)
    expect(viewer.locator("[data-phase]")).to_contain_text("Нет эфира")
    for cycle in range(2, int(os.getenv("STATION_CYCLES", "2"))):
        button(host, "Начать эфир").click()
        watch_video(viewer)
        end_broadcast(host)
        expect(viewer.locator("[data-phase]")).to_contain_text("Нет эфира")
        print(f"Broadcast {cycle + 1} OK", flush=True)
    host.evaluate("""() => {
        navigator.mediaDevices.getDisplayMedia = () => new Promise(resolve => {
          window.completeCapture = () => {
            const stream = document.createElement('canvas').captureStream(10);
            window.lateTrack = stream.getVideoTracks()[0];
            window.lateSound = new AudioContext().createMediaStreamDestination().stream.getAudioTracks()[0];
            stream.addTrack(lateSound);
            resolve(stream);
          };
        });
    }""")
    host.get_by_role('checkbox', name='Передавать звук экрана').check()
    button(host,'Показать экран').click()
    host.wait_for_function('!!window.completeCapture')
    button(host,'Выйти из звонка').click()
    host.evaluate('completeCapture()')
    host.wait_for_function("lateTrack.readyState==='ended' && lateSound.readyState==='ended'")
    host.wait_for_function("async () => (await (await fetch('/api/desk')).json()).mix.sources.every(s=>s.owner!=='host')")
    print('Local leave cancelled a pending screen capture', flush=True)
    host.once("dialog", lambda dialog: dialog.accept())
    button(host, "Завершить звонок для всех").click()
    expect(guest.locator('video')).to_have_count(0)
    expect(guest.get_by_text('Ведущий завершил звонок для всех участников.')).to_be_visible()
    print("Call closed, guest devices released", flush=True)
    button(host, "Эфир без звонка").click()
    expect(host.locator("[data-phase]")).to_contain_text("В эфире", timeout=26000)
    watch_video(viewer)
    expect(host.locator(".tile")).to_have_count(0)
    end_broadcast(host)
    print("Broadcast without local call OK", flush=True)


with sync_playwright() as p:
    args = [
        "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
    ]
    if os.getenv("LAN_TEST_SPKI"):
        args.append("--ignore-certificate-errors-spki-list=" + os.environ["LAN_TEST_SPKI"])
    browser = p.chromium.launch(headless=True, channel=os.getenv('BROWSER_CHANNEL') or None, args=args)
    try:
        exercise(browser)
    except Exception:
        for i, ctx in enumerate(browser.contexts):
            for page in ctx.pages:
                print(i, page.locator("[data-phase]").all_text_contents(), flush=True)
        raise
    finally:
        browser.close()
