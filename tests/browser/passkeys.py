"""Fresh loopback station with synthetic WebAuthn authenticators. No live services."""
from pathlib import Path
import os
import secrets
import socket
import subprocess
import tempfile
import time
import urllib.request

from playwright.sync_api import expect, sync_playwright


def device(browser, width=1200):
    page = browser.new_page(viewport={"width": width, "height": 850})
    page.set_default_timeout(6000)
    cdp = page.context.new_cdp_session(page)
    cdp.send('WebAuthn.enable')
    page.cdp=cdp
    page.authenticator=cdp.send('WebAuthn.addVirtualAuthenticator', {'options': {
        'protocol': 'ctap2', 'transport': 'internal', 'hasResidentKey': True,
        'hasUserVerification': True, 'isUserVerified': True,
        'automaticPresenceSimulation': True}})['authenticatorId']
    return page


def click(page, name):
    page.get_by_role('button', name=name, exact=True).click()


def register(page, link):
    page.goto(link)
    click(page, 'Создать ключ доступа')
    expect(page.get_by_role('button', name='Доступ к Рубке')).to_be_visible()
    assert '#' not in page.url


def contact(browser, url):
    bot = 'https://t.me/demo_bot?start=alerts'
    channel = 'https://t.me/demo_channel'
    for width, language, config in [
        (320, 'ru', dict(bot=bot, channel=channel, feedback=True)),
        (390, 'en', dict(bot=bot, feedback=False)),
        (1200, 'en', dict(channel=channel)),
        (1200, 'ru', {}),
    ]:
        page = browser.new_page(viewport=dict(width=width, height=800), reduced_motion='reduce')
        page.add_init_script(f"localStorage.setItem('language','{language}')")

        def configure(route):
            response = route.fetch()
            route.fulfill(response=response, json={**response.json(), **config})

        page.route('**/api/config', configure)
        with page.expect_response('**/api/config'):
            page.goto(url + '/?module=contact')
        target = page.locator('.sl-module[data-signal=contact]')
        if config:
            expect(target).to_have_attribute('aria-pressed', 'true')
            expect(page.locator('.readout h2')).to_have_text('Связь' if language == 'ru' else 'Contact')
            expect(page.locator('.readout a')).to_have_count(int('bot' in config) + int('channel' in config))
            assert page.locator('.readout a').evaluate_all('links => links.map(a => a.href)') == [
                config[key] for key in ('bot', 'channel') if key in config]
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            if width == 320:
                click(page, 'Список')
                expect(target).to_have_attribute('aria-pressed', 'true')
                page.goto(url + '/watch')
                expect(page.get_by_role('link', name='Связь')).to_have_attribute('href', '/?module=contact')
        else:
            expect(target).to_have_count(0)
            expect(page.locator('.sl-module[aria-pressed=true]')).to_have_attribute('data-signal', 'station')
        page.close()


def exercise(browser, url, admin):
    owner = device(browser)
    host = device(browser, 390)
    link = admin('owner')
    register(owner, link)
    click(owner, 'Доступ к Рубке')
    panel = owner.locator('.access-dialog')
    expect(panel.get_by_text('Ключи владельца')).to_be_visible()
    # Switch devices between the existing-key assertion and new registration.
    def switch(route):
        response=route.fetch()
        owner.cdp.send('WebAuthn.removeVirtualAuthenticator',{'authenticatorId':owner.authenticator})
        owner.cdp.send('WebAuthn.addVirtualAuthenticator',{'options':{
            'protocol':'ctap2','transport':'usb','hasResidentKey':True,
            'hasUserVerification':True,'isUserVerified':True,'automaticPresenceSimulation':True}})
        route.fulfill(response=response)
    owner.route('**/api/access/finish',switch,times=1)
    owner.get_by_label('Название ключа').fill('USB')
    click(owner,'Добавить ключ')
    expect(panel.get_by_text('USB',exact=True)).to_be_visible()
    assert owner.request.get(url+'/api/studio/sharing',headers={'X-Studio-Session':'stale'}).status==403
    owner.get_by_label('Имя ведущего').fill('Михаил')
    owner.get_by_label('Срок допуска').select_option('1')
    click(owner, 'Пригласить ведущего')
    invite = owner.get_by_label('Одноразовая ссылка ведущего').input_value()
    host.goto(invite)
    expect(host.get_by_role('heading',name="Михаил, вас пригласили вести эфир")).to_be_visible()
    expect(host.locator('form select, form input')).to_have_count(0)
    until=host.locator('time').get_attribute('datetime')
    click(host,'Создать ключ и войти')
    expect(host.get_by_role('button',name='Доступ к Рубке')).to_be_visible()
    assert '#' not in host.url
    session=host.request.get(url+'/api/access').json()['Sessions'][0]
    assert session['Until']==until
    click(host, 'Доступ к Рубке')
    expect(host.locator('.access-dialog').get_by_text('Михаил', exact=True).first).to_be_visible()
    assert host.get_by_text('Ключи владельца').count() == 0
    assert host.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert host.evaluate("document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth")
    assert host.request.post(url+'/api/access/manage', data={'action':'invite'},
                             headers={'Origin':url}).status == 403
    assert host.request.post(url+'/api/studio/recordings/test/edit',data={'delete':True}).status == 403
    assert host.request.post(url+'/api/access/begin',data={'kind':'register','invite':invite.split('=')[-1]},
                             headers={'Origin':url}).status == 403
    click(host, 'Выйти из Рубки')
    expect(host.get_by_role('checkbox',name='Запомнить вход',exact=False)).not_to_be_checked()
    click(host, 'Войти с ключом доступа')
    expect(host.get_by_role('button', name='Доступ к Рубке')).to_be_visible()
    click(owner, 'Обновить')
    expect(panel.get_by_text('Завершить сессию')).to_be_visible()
    owner.once('dialog', lambda d:d.accept())
    click(owner, 'Отозвать')
    expect(host.get_by_role('button', name='Войти с ключом доступа')).to_be_visible()
    assert host.request.get(url+'/api/studio/sharing').status == 403
    recovery = admin('recover-owner')
    assert owner.request.get(url+'/api/studio/sharing').ok
    other = device(browser,390)
    register(other,recovery)
    assert owner.request.get(url+'/api/studio/sharing').status == 403
    assert other.request.post(url+'/api/login',data={'key':'legacy-studio-key'}).status==403
    click(other,'Доступ к Рубке')
    expect(other.get_by_text('Ключи владельца')).to_be_visible()
    assert other.evaluate("document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth")
    other.keyboard.press('Escape')
    other.emulate_media(reduced_motion='reduce')
    other.evaluate("localStorage.setItem('language','en');localStorage.setItem('theme','dark')")
    other.reload()
    click(other,'Studio access')
    expect(other.get_by_text('Owner passkeys')).to_be_visible()
    other.keyboard.press('Escape')
    expect(other.get_by_role('button',name='Studio access')).to_be_focused()


Path('tmp').mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir='tmp') as tmp:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]
    url='http://localhost:'+str(port)
    env=dict(os.environ, STUDIO_KEY='legacy-studio-key', STUDIO_ORIGIN=url, STUDIO_DIR=tmp, LIVEKIT_SECRET=secrets.token_hex(24),
             WORKER_KEY=secrets.token_hex(24), RECORDINGS_DIR=tmp+'/recordings',
             LIVEKIT_API='http://127.0.0.1:1', TELEGRAM_BOT_TOKEN='', TELEGRAM_ADMIN_CHAT_ID='', TELEGRAM_CHANNEL='')
    binary=os.environ.get('STATION_BINARY','bin/station-server')
    def admin(action):
        return subprocess.check_output([binary,'-admin',action],env=env,text=True).strip().splitlines()[-1]
    proc=subprocess.Popen([binary,'-addr','127.0.0.1:'+str(port),'-rpc','127.0.0.1:0'],env=env)
    try:
        for i in range(100):
            if proc.poll() is not None:
                raise RuntimeError('station failed to start')
            try:
                urllib.request.urlopen(url+'/healthz',timeout=1).close()
                break
            except OSError:
                time.sleep(.05)
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            exercise(browser,url,admin)
            contact(browser, url)
            browser.close()
        print('Passkeys OK')
    finally:
        proc.terminate()
        proc.wait(timeout=10)
