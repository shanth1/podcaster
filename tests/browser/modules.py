"""Review the built UI in Chromium with local responses and no media server."""
import json
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

dist = Path("frontend/dist")
site = json.loads((dist / "site.json").read_text())
out = Path("tmp/station") / site["room"]
url = "http://localhost"


def review(browser, width, height):
    context = browser.new_context(
        viewport={"width": width, "height": height},
        color_scheme="light" if width == 320 else "dark",
        reduced_motion="reduce" if width == 320 else "no-preference",
    )
    context.set_default_timeout(5000)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    requests = []
    config = dict(room=site["room"], access=True, authorized=False,
                  scenes=[dict(id="grid", name="Дуэт", en="Grid"),
                          dict(id="cube", name="Орбита", en="Orbit"),
                          dict(id="gpu-only", name="Свет", en="Light", gpuOnly=True)])
    mix = dict(scene="grid", engine="auto", effect="", actual="", sources=[dict(owner="host",kind="camera"),dict(owner="guest-test",kind="screen")], revision=1, applied=1, levels={"host":100,"guest-test":95})
    mix["screenLevels"] = {"guest-test": 75}
    sharing = dict(call=dict(id='1',revision=1,invitations=[],guests=[],capacity=8), viewers=dict(mode='code',revision=1,sessions=0))
    desk = dict(mix=mix, viewers=0, record="", call="1", renderer="healthy", sharing=sharing)
    desk['layouts'] = {name:[dict(Source=i,X=i*640,Y=0,Width=640,Height=720,Cube=name=='cube' and i==0) for i in range(2)] for name in ['grid','cube']}
    desk['engines'] = dict(cpu=False, gpu=False, server=True)
    run = dict(phase="idle")
    messages = []
    offline = False
    stale = None
    offer = dict(id='test',code="test-code", pin="12345678", expires="2099-01-01T00:00:00Z")

    def serve(route):
        path = urlsplit(route.request.url).path
        requests.append(path)
        if path == "/radio":
            return route.fulfill(path=dist / "radio.html")
        if path in ["/", "/guest", "/watch", "/studio"]:
            return route.fulfill(path=dist / "index.html")
        if path.startswith("/assets/"):
            return route.fulfill(path=dist / path[1:])
        if path == "/api/config":
            return route.fulfill(json=config)
        if path == "/api/desk":
            if offline:
                return route.abort()
            if stale and route.request.frame.page == page:
                return route.fulfill(json=stale)
            return route.fulfill(json=desk)
        if path.endswith("/broadcast"):
            return route.fulfill(json=run)
        if path.endswith("/messages") and site["chat"]:
            return route.fulfill(json=messages)
        if path == "/api/studio/source":
            return route.fulfill(json=dict(active=False, owned=False, joined=False))
        if path == "/api/studio/sharing":
            return route.fulfill(json=sharing)
        if path == '/api/guest':
            return route.fulfill(status=403,json={'error':'invalid_invite'})
        if path in ['/api/studio/invite','/api/studio/revoke']:
            target = sharing['call']
            assert route.request.post_data_json['revision']==target['revision']
            target['invitations'] = [offer] if path.endswith('invite') else []
            target['revision']+=1
            return route.fulfill(json=sharing)
        if path.startswith('/api/studio/viewers'):
            target = sharing['viewers']
            if route.request.post_data_json['revision'] != target['revision']:
                return route.fulfill(status=409,json={'error':'revision_conflict'})
            if path.endswith('invite'):
                target['invitation']=offer
            else:
                target['mode']=route.request.post_data_json['mode']
            target['revision']+=1
            return route.fulfill(json=sharing)
        if path == "/api/studio/mix" and config["authorized"]:
            if route.request.post_data_json["revision"] != mix["revision"]:
                return route.fulfill(status=409, json={"error": "invalid_mix"})
            mix.update(route.request.post_data_json)
            engines = desk['engines']
            online = any(engines.values()) if mix['engine'] == 'auto' else engines[mix['engine']]
            desk['renderer'] = 'healthy' if online else 'unavailable'
            mix["revision"] += 1
            return route.fulfill(json=desk)
        errors.append(path)
        route.abort()

    context.route("**/*", serve)
    context.add_init_script("""delete window.EventSource;
        window.captures = 0;
        navigator.clipboard.writeText = async value => { window.copiedLink = value; };
        navigator.mediaDevices.getUserMedia = () => {
            window.captures++;
            throw Error('Unexpected capture');
        };""")

    def capture(name):
        assert page.evaluate("window.captures === 0")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (name, width)
        page.screenshot(path=out / f"{name}-{width}.png", full_page=True)

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def enter(slot, path):
        page.locator(f".sl-module[data-signal={slot}]").press("Enter")
        link = page.locator(f'.readout a[href="{path}"]')
        expect(link).to_have_attribute("href", path)
        link.press("Enter")
        page.wait_for_url(url + path)

    page.goto(url)
    expect(page.locator(".sl-module")).to_have_count(4)
    expect(page.locator(".sl-module[data-signal=station]")).to_contain_text("Нет эфира")
    assert "/api/desk" not in requests
    capture("home")
    assert page.evaluate("""() => getComputedStyle(document.documentElement).overscrollBehavior === "none"
        && getComputedStyle(document.documentElement).backgroundColor === getComputedStyle(document.querySelector(".sl-shell")).backgroundColor""")
    if width == 320:
        expect(page.locator("nav button").first).to_be_disabled()
    else:
        button("Остановить движение").click()
    button("Список").click()
    page.locator(".sl-module[data-signal=arcade]").press("Space")
    expect(page.locator(".readout a")).to_have_count(0)
    expect(button("Недоступно")).to_be_disabled()
    capture("list")
    enter("radio", "/radio")
    page.get_by_label("Ваш код").fill("123456")
    expect(page.locator("h1")).to_have_text("Коды не совпали")
    button("Вставить код").click()
    expect(page.locator("h1")).to_have_text("На одной волне")
    capture("radio")
    assert not any(path.startswith("/api/") for path in requests[requests.index("/radio"):])
    page.locator("header a").click()
    expect(page.locator(".sl-module[aria-pressed=true]")).to_have_attribute("data-signal", "radio")
    page.locator(".sl-module[data-signal=studio]").click()
    expect(page.get_by_role("link", name="Войти ведущим")).to_have_attribute("href", "/studio")
    expect(page.get_by_role("link", name="Войти гостем")).to_have_attribute("href", "/guest")
    capture("roles")
    page.get_by_role("link", name="Войти гостем").click()
    expect(page.locator("h1")).to_have_text("Рубка")
    expect(page.locator("main")).to_have_attribute("data-signal", "studio")
    page.get_by_label("Код гостя").fill("0001 2345")
    expect(page.get_by_label("Код гостя")).to_have_value("00012345")
    expect(page.locator(".mixer")).to_have_count(0)
    expect(page.locator(".sl")).to_have_attribute("data-motion", "off")
    capture("guest")
    button('Продолжить').click()
    expect(page.get_by_role('alert')).to_be_visible()
    expect(page.locator('.devices,video,.call-controls')).to_have_count(0)
    assert page.evaluate('window.captures===0')
    page.locator("header a").click()
    expect(page.locator(".sl-module[aria-pressed=true]")).to_have_attribute("data-signal", "studio")
    enter("station", "/watch")
    expect(page.locator(".screen")).to_be_visible()
    expect(page.locator("aside")).to_have_count(0)
    capture("watch")
    assert page.evaluate("document.documentElement.scrollHeight <= innerHeight+1"), width
    if site["chat"]:
        run.update(phase="starting", runId="sample")
        chat = page.locator('.chat')
        expect(chat).to_be_visible()
        height_empty = chat.bounding_box()['height']
        assert height_empty >= 250
        messages.extend(dict(id=i, role="viewer", text="test "*30) for i in range(24))
        expect(chat.locator('b')).to_have_count(24)
        assert chat.bounding_box()['height'] == height_empty, (width, height_empty, chat.bounding_box())
        assert page.locator('.messages').evaluate('el=>el.scrollHeight>el.clientHeight')
        run.update(phase="failed", failure="gpu_failed")
        expect(chat).to_have_count(0)
        expect(page.locator('[data-phase]')).to_contain_text("Нет эфира")
    page.locator("header a").click()
    enter("studio", "/studio")
    expect(page.get_by_placeholder("Ключ студии")).to_be_visible()
    expect(page.get_by_role("link", name="Войти гостем по коду")).to_have_attribute("href", "/guest")
    capture("login")
    config["authorized"] = True
    page.reload()
    expect(button("Завершить звонок для всех")).to_have_count(0)
    button("Пригласить гостя").click()
    guest_invitation = page.locator(".sharing .shareContent")
    expect(guest_invitation).to_be_visible()
    expect(button("Завершить звонок для всех")).to_have_count(0)
    button("Отозвать ссылку").click()
    expect(guest_invitation).to_have_count(0)
    if width < 900:
        expect(button("Эфир")).to_be_visible()
        expect(page.locator(".call canvas")).to_be_visible()
        capture("studio-call")
        button("Эфир").click()
    button("Доступ зрителей · По коду").click()
    button("Создать приглашение").click()
    button("Открыт").click()
    expect(button("Создать приглашение")).to_have_count(0)
    button("По коду").click()
    expect(button("Новая ссылка")).to_be_visible()
    button("Доступ зрителей · По коду").click()
    guest = page.get_by_role("slider", name="Усиление в программе · Гость")
    expect(guest).to_be_enabled()
    screen = page.get_by_role("slider", name="Усиление в программе · Экран")
    expect(screen).to_have_value("75")
    screen.press("Home")
    expect(screen).to_have_value("0")
    expect(guest).to_have_value("95")
    capture("studio")
    expect(page.get_by_role('alert')).to_have_count(0)
    if width == 1280:
        desk.update(renderer='unavailable', engines=dict(server=False,cpu=False,gpu=False))
        start = button('Эфир без звонка')
        expect(start).to_be_disabled()
        page.locator('.render-settings summary').click()
        mode = page.locator('.render-settings select')
        expect(mode).to_be_enabled()
        mode.select_option('gpu')
        expect(mode).to_have_value('gpu')
        expect(guest).to_be_enabled()
        desk['engines']['server'] = True
        button('Выбрать CPU сервера').click()
        expect(mode).to_have_value('server')
        expect(start).to_be_enabled()
        desk['engines'].update(gpu=True,cpu=True)
        expect(mode.locator('[value=gpu]')).not_to_contain_text('нет связи')
        page.locator('.scene-open').click()
        expect(page.locator('[data-scene=gpu-only]')).to_be_disabled()
        page.keyboard.press('Escape')
        mode.select_option('auto')
        expect(mode).to_have_value('auto')
        page.locator('.scene-open').click()
        expect(page.locator('[data-scene=gpu-only]')).to_be_enabled()
        page.keyboard.press('Escape')
        page.locator('.render-settings summary').click()
        run.update(phase='idle')
        expect(page.locator('[data-phase]')).to_have_attribute('data-phase','idle')
        run.update(phase='failed', failure='gpu_failed', runId='second')
        expect(page.get_by_role('alert')).to_contain_text("Сбой GPU")
        expect(page.get_by_role('alert')).to_have_count(0, timeout=8500)
        expect(page.locator('[data-phase]')).to_contain_text('Нет эфира')
        assert 'Bevy' not in page.locator('body').text_content()

    page.locator('.scene-open').click()
    expect(page.get_by_role('dialog')).to_be_visible()
    page.locator('[data-scene=cube]').click()
    page.get_by_role('button', name='На первое место · Экран').click()
    expect(page.locator('.source-row').first).to_have_attribute('data-kind','screen')
    capture("scene")
    page.keyboard.press('Escape')
    expect(page.get_by_role('dialog')).to_have_count(0)
    assert mix['scene']=='grid' and mix['sources'][0]['owner']=='host'

    guest.press("ArrowRight")
    expect(guest).to_have_value("100")
    assert mix['levels']['guest-test'] == 100
    expect(guest).to_have_attribute('aria-valuetext','100% · 0.0 dB')
    box = guest.bounding_box()
    page.mouse.move(box["x"] + box["width"] * .6, box["y"] + box["height"] / 2)
    page.mouse.down()
    page.mouse.move(box["x"], box["y"] + box["height"] / 2, steps=5)
    page.mouse.up()
    expect(guest).to_have_value("0")
    assert mix['levels']['guest-test'] == 0
    expect(page.get_by_text("Вне микса · 0%", exact=True)).to_have_count(2)
    if width == 1280:
        # Leave an invitation request pending while applying a gain change.
        delayed = []
        page.route("**/api/studio/invite", lambda route: delayed.append(route))
        button('Пригласить гостя').click()
        expect(button('Пригласить гостя')).to_be_disabled()
        expect(button('Эфир без звонка')).to_be_enabled()
        expect(guest).to_be_enabled()
        guest.press("ArrowRight")
        expect(guest).to_have_value('5')
        assert len(delayed) == 1
        serve(delayed.pop())
        expect(button('Отозвать ссылку')).to_be_visible()
        expect(guest).to_have_value('5')
        button('Отозвать ссылку').click()
        expect(guest_invitation).to_have_count(0)
        guest.press("Home")
        expect(guest).to_have_value('0')
        # Hold the first tab one revision behind while the second switches scenes.
        stale = dict(desk, mix=mix.copy())
        other = context.new_page()
        other.goto(url + "/studio")
        other.locator(".scene-open").click()
        other.locator("[data-scene=cube]").click()
        other.get_by_role("button", name="Применить",exact=True).click()
        expect(other.locator(".scene-open")).to_have_attribute("data-current-scene","cube")
        assert other.evaluate("window.captures === 0")
        guest.press("ArrowRight")
        expect(page.get_by_role("alert")).to_contain_text("Настройки изменились")
        stale = None
        expect(page.locator(".scene-open")).to_have_attribute("data-current-scene","cube")
        expect(guest).to_have_value("0")
        stale = json.loads(json.dumps(desk))
        button('Доступ зрителей · По коду').click()
        other.get_by_role('button', name='Доступ зрителей · По коду').click()
        other.get_by_role('button', name='Открыт', exact=True).click()
        expect(other.get_by_role('button', name='Доступ зрителей · Открыт')).to_be_visible()
        button('Новая ссылка').click()
        expect(page.get_by_role('alert')).to_contain_text('Настройки изменились в другой вкладке')
        stale = None
        expect(button('Доступ зрителей · Открыт')).to_be_visible()
        assert sharing['viewers']['mode']=='open'
        other.close()
        offline = True
        expect(guest).to_be_disabled()
        expect(page.locator("[data-mix]")).to_have_attribute("data-mix", "unknown")
        offline = False
        expect(guest).to_be_enabled()
        guest.press("ArrowRight")
        expect(guest).to_have_value("5")
        guest.press("Home")
        expect(guest).to_have_value("0")
    button("EN").click()
    page.locator("nav button").nth(1).click()
    expect(page.get_by_role("slider", name="Program gain · Screen")).to_have_value("0")
    capture("studio-en")
    page.locator('.scene-open').click()
    expect(page.get_by_role('heading', name='Scenes')).to_be_visible()
    capture("scene-en")
    button("Cancel").click()
    # A guest's screen and camera occupy two positions, but count as one guest.
    mix["sources"].append(dict(owner="guest-test", kind="camera"))
    page.locator("header a").click()
    expect(page.locator(".sl-module[aria-pressed=true]")).to_contain_text("Guests · 1")
    expect(page.locator(".sl")).to_have_attribute("data-theme", "dark" if width == 320 else "light")
    capture("map-en")
    assert not errors, errors
    context.close()


with sync_playwright() as p:
    browser = p.chromium.launch()
    for size in [(1280, 844), (390, 844), (320, 640)]:
        review(browser, *size)
    browser.close()
    print(site["title"], "module navigation and controls OK")
