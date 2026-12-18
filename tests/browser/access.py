"""Test a private, idle LAN instance. Do not run against a live studio."""
import base64
import hashlib
import json
from pathlib import Path
import subprocess
from playwright.sync_api import expect, sync_playwright

state = json.loads(Path("tmp/runtime/state.json").read_text())
assert state["config"]["network"] == "lan"
url = state["url"]
directory = Path(state["tls"])
pub = subprocess.check_output(["openssl","x509","-in",str(directory/"server.pem"),"-pubkey","-noout"])
der = subprocess.check_output(["openssl","pkey","-pubin","-outform","DER"],input=pub)
fingerprint = base64.b64encode(hashlib.sha256(der).digest()).decode()

with sync_playwright() as p:
    browser = p.chromium.launch(args=["--ignore-certificate-errors-spki-list="+fingerprint])
    host=browser.new_page(viewport={"width":390,"height":844})
    host.goto(url+"/studio")
    code=subprocess.check_output(["make","pair"], text=True).strip().split()[-1]
    host.get_by_placeholder("Ключ студии").fill(code)
    host.get_by_role("button",name="Войти",exact=True).click()
    host.get_by_role("button", name="Эфир", exact=True).click()
    host.get_by_role("button",name="Доступ зрителей").click()
    host.get_by_role("button",name="Создать приглашение").click()
    expect(host.locator(".shareContent > svg")).to_be_visible()
    assert host.evaluate("document.documentElement.scrollWidth <= innerWidth")
    pin = host.locator(".pin").inner_text().replace(" ","")
    viewer=browser.new_page()
    viewer.goto(url+"/watch")
    viewer.get_by_placeholder("Ключ просмотра").fill(pin)
    viewer.get_by_role("button",name="Войти",exact=True).click()
    expect(viewer.locator(".screen")).to_be_visible()
    linked = browser.new_page()
    linked.goto(url + '/watch')
    expect(linked.get_by_placeholder("Ключ просмотра")).to_be_visible()
    linked.goto(url + '/watch#' + pin)
    expect(linked.locator('.screen')).to_be_visible()
    assert linked.url == url + '/watch'
    host.once('dialog',lambda d:d.accept())
    host.get_by_role("button",name="Отозвать все временные доступы").click()
    expect(viewer.get_by_placeholder("Ключ просмотра")).to_be_visible(timeout=8000)
    expect(linked.get_by_placeholder("Ключ просмотра")).to_be_visible(timeout=8000)
    for page in [linked, viewer]:
        assert page.evaluate("async () => (await fetch('/api/desk')).status") == 403
    host.get_by_role('button',name='Открыт',exact=True).click()
    expect(host.get_by_role('button',name='Доступ зрителей · Открыт')).to_be_visible()
    viewer.reload()
    expect(viewer.locator('.screen')).to_be_visible()
    host.get_by_role('button',name='По коду',exact=True).click()
    expect(viewer.get_by_placeholder('Ключ просмотра')).to_be_visible(timeout=8000)
    browser.close()
    print("Owner pairing, mobile layout, viewer PIN and revocation OK")
