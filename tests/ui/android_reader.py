"""Touch regression for the Android shell. Run with Python Playwright and Chromium after npm ci."""
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]


class ShellFiles(SimpleHTTPRequestHandler):
    def translate_path(self, request):
        path = Path(super().translate_path(request))
        # Use the same local dependency as the Android packaging step.
        if '/vendor/pdfjs/' in path.as_posix():
            rel = path.relative_to(ROOT / 'native-win/ui/vendor/pdfjs')
            if rel.suffix == '.js':
                rel = 'legacy/build' / rel.with_suffix('.mjs')
            return str(ROOT / 'node_modules/pdfjs-dist' / rel)
        return str(path)


def check_reader(browser, url):
    page = browser.new_page(viewport={'width': 360, 'height': 780}, has_touch=True,
                            is_mobile=True, device_scale_factor=3)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_content('<h1>First sheet</h1><h1 style="break-before:page">Second sheet</h1>')
    fixture = base64.b64encode(page.pdf()).decode()
    page.add_init_script("""
        window.__TAURI_INTERNALS__ = {};
        localStorage.setItem('od_android_settings_v1', JSON.stringify({termsAccepted:true}));
    """)
    page.goto(url)
    page.wait_for_function('state.status?.modules')
    page.locator('#btn-mob-home-menu').tap()
    page.locator('#mob-drawer-left.open .mob-drawer-hd button').tap()
    assert page.evaluate("bytes => __opendeskOpenAndroidIntent('Touch test.pdf', bytes)", fixture) == 'ok'
    page.locator('.pdf-sheet canvas').first.wait_for()
    page.locator('#btn-mob-left-drawer').tap()
    page.locator('#mob-drawer-left.open [data-md-tab]').tap()
    page.locator('[data-next]').tap()
    page.wait_for_function("document.querySelector('output').value === '2 / 2'")
    for width, height in [(780, 360), (320, 640), (820, 1180), (390, 844)]:
        page.set_viewport_size({'width': width, 'height': height})
        page.wait_for_function("""width => {
            const view = document.querySelector('.pdf-scroll');
            const sheet = document.querySelector('[data-page="2"] canvas');
            return view.clientWidth === width && view.scrollWidth === width && sheet
              && sheet.getBoundingClientRect().width > width * .90
              && document.querySelector('output').value === '2 / 2';
        }""", arg=width)
    page.locator('[data-plus]').tap()
    page.wait_for_function("document.querySelector('.pdf-scroll').scrollWidth > innerWidth")
    page.locator('[data-fit]').tap()
    page.wait_for_function("document.querySelector('.pdf-scroll').scrollWidth === innerWidth")
    cdp = page.context.new_cdp_session(page)
    for action, x in [('touchStart', 24), ('touchMove', 105), ('touchMove', 160), ('touchEnd', None)]:
        points = [] if x is None else [{'x': x, 'y': 200}]
        cdp.send('Input.dispatchTouchEvent', {'type': action, 'touchPoints': points})
    page.locator('#mob-drawer-left.open [data-md-close]').tap()
    page.wait_for_function('state.tabs.length === 0')
    assert not errors, errors


if __name__ == '__main__':
    serve = partial(ShellFiles, directory=str(ROOT / 'native-win/ui'))
    with ThreadingHTTPServer(('127.0.0.1', 0), serve) as server, sync_playwright() as playwright:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with playwright.chromium.launch() as browser:
                check_reader(browser, f'http://127.0.0.1:{server.server_port}')
        finally:
            server.shutdown()
