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
    click(owner, 'Пригласить ведущего')
    invite = owner.get_by_label('Одноразовая ссылка ведущего').input_value()
    register(host, invite)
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
            browser.close()
        print('Passkeys OK')
    finally:
        proc.terminate()
        proc.wait(timeout=10)
