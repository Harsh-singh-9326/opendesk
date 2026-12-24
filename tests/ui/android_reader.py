"""Android touch and scale checks. Use --editors to exercise all four local WASM bundles."""
import argparse
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]


class ShellFiles(SimpleHTTPRequestHandler):
    modules_root = ROOT / 'bundled-modules'

    def translate_path(self, request):
        path = Path(super().translate_path(request))
        modules = ROOT / 'native-win/ui/modules'
        if path.is_relative_to(modules):
            return str(self.modules_root / path.relative_to(modules))
        # Use the same local dependency as the Android packaging step.
        if '/vendor/pdfjs/' in path.as_posix():
            rel = path.relative_to(ROOT / 'native-win/ui/vendor/pdfjs')
            if rel.suffix == '.js':
                rel = 'legacy/build' / rel.with_suffix('.mjs')
            return str(ROOT / 'node_modules/pdfjs-dist' / rel)
        return str(path)


def phone(browser, url, density):
    page = browser.new_page(viewport={'width': 360, 'height': 780}, has_touch=True,
                            is_mobile=True, device_scale_factor=density)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.add_init_script("""
        window.__TAURI_INTERNALS__ = {};
        localStorage.setItem('od_android_settings_v1', JSON.stringify({termsAccepted:true}));
    """)
    page.goto(url)
    page.wait_for_function('state.status?.modules')
    return page, errors


def check_scale(browser, url):
    page, errors = phone(browser, url, 1.5)
    for scale in (85, 100, 110, 125, 140):
        page.evaluate('scale => setUiZoom(scale)', scale)
        for width, height in [(280, 560), (320, 640), (640, 320), (1024, 768)]:
            page.set_viewport_size({'width': width, 'height': height})
            assert page.evaluate("""scale => {
                const home = document.querySelector('.ws-inner');
                return Math.abs(getComputedStyle(home).zoom - scale / 100) < .001
                    && ['.topbar','.workspace','.ws-inner','.mobile-nav'].every(selector => {
                        const el = document.querySelector(selector);
                        return el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1;
                    });
            }""", scale), (scale, width)
    page.set_viewport_size({'width': 320, 'height': 620})
    page.locator('#mob-new').tap()
    assert page.locator('.modal').evaluate('el => !el.scrollTop && el.scrollWidth <= el.clientWidth')
    assert page.locator('.modal-b').evaluate('el => el.scrollWidth <= el.clientWidth')
    page.locator('.modal [data-x]').tap()
    page.locator('#btn-mob-home-menu').tap()
    page.locator('.mob-drawer.open #mdl-settings').tap()
    assert page.locator('.settings-pane').evaluate('el => el.scrollWidth <= el.clientWidth')
    assert not errors, errors
    page.close()


def check_reader(browser, url):
    fixture_page = browser.new_page()
    fixture_page.set_content('<h1>First sheet</h1><h1 style="break-before:page">Second sheet</h1>')
    fixture = base64.b64encode(fixture_page.pdf()).decode()
    fixture_page.close()
    page, errors = phone(browser, url, 3)
    page.evaluate('setUiZoom(140)')
    page.locator('#btn-mob-home-menu').tap()
    page.locator('#mob-drawer-left.open .mob-drawer-hd button').tap()
    assert page.evaluate("bytes => __opendeskOpenAndroidIntent('Touch test.pdf', bytes)", fixture) == 'ok'
    page.locator('.pdf-sheet canvas').first.wait_for()
    page.wait_for_function('''() => {
        const sheet = document.querySelector('.pdf-sheet');
        return sheet.querySelector('canvas')?.getBoundingClientRect().width > sheet.clientWidth * 1.5
            && document.querySelector('.pdf-scroll').scrollWidth === innerWidth;
    }''')
    page.locator('[data-fit]').tap()
    page.wait_for_function('''() => {
        const sheet = document.querySelector('.pdf-sheet');
        return sheet.querySelector('canvas')?.getBoundingClientRect().width === sheet.clientWidth;
    }''')
    # Two taps at the same point should magnify the content without zooming the shell.
    for _ in range(2):
        page.touchscreen.tap(170, 210)
    page.wait_for_function("document.querySelector('.pdf-scroll').scrollWidth >= innerWidth * 1.9")
    page.locator('[data-fit]').tap()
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
    cdp = page.context.new_cdp_session(page)
    # Zoomed pan near left edge must NOT steal the touch to open left drawer.
    for action, x in [('touchStart', 24), ('touchMove', 105), ('touchMove', 160), ('touchEnd', None)]:
        points = [] if x is None else [{'x': x, 'y': 200}]
        cdp.send('Input.dispatchTouchEvent', {'type': action, 'touchPoints': points})
    assert page.locator('#mob-drawer-left.open').count() == 0
    # Top-right Tools button must be visible in Reader and open the searchable sheet.
    assert page.locator('#btn-mob-right-drawer').is_visible()
    page.locator('.pdf-controls [data-tools]').tap()
    page.locator('#mob-drawer-right.open #pdf-tool-search').fill('rotate')
    assert page.locator('#pdf-cmd-list [data-pdf-cmd="page.rotate"]').is_visible()
    page.locator('#mob-drawer-right.open .mob-drawer-hd button').tap()
    page.locator('#mob-drawer-right.open').wait_for(state='detached')
    page.locator('[data-fit]').tap()
    page.wait_for_function("document.querySelector('.pdf-scroll').scrollWidth === innerWidth")
    for action, x in [('touchStart', 24), ('touchMove', 105), ('touchMove', 160), ('touchEnd', None)]:
        points = [] if x is None else [{'x': x, 'y': 200}]
        cdp.send('Input.dispatchTouchEvent', {'type': action, 'touchPoints': points})
    page.locator('#mob-drawer-left.open [data-md-close]').tap()
    page.wait_for_function('state.tabs.length === 0')
    assert not errors, errors
    page.close()


def check_pdf_workflow(browser, url):
    fixture_page = browser.new_page()
    fixture_page.set_content('<h1>First PDF sheet</h1><p>Alpha paragraph</p><h1 style="break-before:page">Second PDF sheet</h1><p>Beta paragraph</p>')
    fixture = base64.b64encode(fixture_page.pdf()).decode()
    fixture_page.close()
    page, errors = phone(browser, url, 2)
    assert page.evaluate("b => __opendeskOpenAndroidIntent('Flow.pdf', b)", fixture) == 'ok'
    page.locator('.pdf-sheet canvas').first.wait_for()
    page.locator('.pdf-controls [data-next]').tap()
    page.wait_for_function("document.querySelector('.pdf-controls output').value === '2 / 2'")
    # Launching a markup tool directly from Reader transitions to Studio on the same page.
    page.locator('#btn-mob-right-drawer').tap()
    page.locator('#mob-drawer-right.open #pdf-tool-search').fill('draw')
    page.locator('#pdf-cmd-list [data-pdf-cmd="comment.ink"]').tap()
    frame = next(f for f in page.frames if '/modules/pdf/' in f.url) if False else None
    page.wait_for_function("""() => {
        const t = state.tabs[0];
        return t?.key === 'pdf' && t.iframe && t.ready && t.pdfInfo?.page === 2 && t.pdfTool === 'ink';
    }""", timeout=60000)
    frame = next(f for f in page.frames if '/modules/pdf/' in f.url)
    # Tapping Hand restores 1-finger panning in PDF Studio.
    page.locator('.studio-controls [data-pdf-action="hand"]').tap()
    page.wait_for_function("state.tabs[0]?.pdfTool === 'hand'")
    rect_before = page.evaluate("""async () => {
        const tab = state.tabs[0];
        await window.pdfStudioExec(tab, 'view.zoom.in', {});
        const d = await window.pdfStudioExec(tab, 'view.zoom.in', {});
        return d.active.pages_on_screen;
    }""")
    cdp = page.context.new_cdp_session(page)
    for action, x, y in [('touchStart', 200, 440), ('touchMove', 140, 320), ('touchMove', 100, 220), ('touchEnd', None, None)]:
        pts = [] if x is None else [{'x': x, 'y': y}]
        cdp.send('Input.dispatchTouchEvent', {'type': action, 'touchPoints': pts})
    rect_after = frame.evaluate("""async () => {
        document.querySelector('canvas').dispatchEvent(new KeyboardEvent('keyup', {key:'Shift', code:'ShiftLeft', bubbles:true}));
        await new Promise(r => setTimeout(r, 120));
        document.querySelector('canvas').dispatchEvent(new KeyboardEvent('keyup', {key:'Shift', code:'ShiftLeft', bubbles:true}));
        return (await pdfcraft.docInspect()).active.pages_on_screen;
    }""")
    assert rect_before != rect_after, (rect_before, rect_after)
    page.locator('#mob-fit').tap()
    page.wait_for_function("state.tabs[0]?.pdfTool === 'hand'")
    # Landscape collapses the bottom controls into a vertical edge rail without shrinking view width.
    page.set_viewport_size({'width': 844, 'height': 390})
    page.wait_for_function("""() => {
        const wrap = document.querySelector('.doc-frame-wrap');
        const rail = document.querySelector('.pdf-controls');
        return wrap.clientWidth === 844 && rail && getComputedStyle(rail).flexDirection === 'column';
    }""")
    assert not errors, errors
    page.close()
    print('pdf workflow passed')


def check_editor(browser, url, key):
    page, errors = phone(browser, url, 2)
    assert page.evaluate('key => state.status.modules.find(m => m.key === key).installed', key), key
    page.evaluate('setUiZoom(140)')
    page.evaluate('key => openAppTab(key)', key)
    page.wait_for_function('state.tabs[0]?.ready', timeout=60000)
    if key == 'grid':
        for scale in (100, 125, 140):
            page.evaluate('scale => setUiZoom(scale)', scale)
            page.wait_for_function("state.tabs[0].viewScale >= 1")
    # Start inside the actual editor iframe, beyond the OS back-gesture edge.
    cdp = page.context.new_cdp_session(page)
    for action, x in [('touchStart', 50), ('touchMove', 106), ('touchMove', 154), ('touchEnd', None)]:
        points = [] if x is None else [{'x': x, 'y': 380}]
        cdp.send('Input.dispatchTouchEvent', {'type': action, 'touchPoints': points})
    page.locator('#mob-drawer-left.open [data-md-tab]').tap(timeout=5000)
    page.locator('#mob-drawer-left.open').wait_for(state='detached')
    page.locator('#mob-ribbon').tap()
    page.wait_for_function("state.tabs[0].canPan && !state.tabs[0].moving")
    assert page.locator('.doc-frame-wrap').evaluate('el => !el.scrollLeft && !el.scrollTop')
    page.locator('#mob-ribbon').tap()
    page.evaluate("""() => {
        window.panFinished = false;
        document.querySelector('.doc-frame-wrap').addEventListener('scrollend',
            () => window.panFinished = true, {once: true});
    }""")
    for action, x in [('touchStart', 300), ('touchMove', 210), ('touchMove', 75), ('touchEnd', None)]:
        points = [] if x is None else [{'x': x, 'y': 255}]
        cdp.send('Input.dispatchTouchEvent', {'type': action, 'touchPoints': points})
    page.wait_for_function("window.panFinished && document.querySelector('.doc-frame-wrap').scrollLeft > 0")
    page.locator('#mob-ribbon').tap()
    assert page.locator('.doc-frame-stage').evaluate("el => getComputedStyle(el).pointerEvents === 'auto'")
    page.locator('#mob-fit').tap()
    for width, height in [(320, 640), (844, 390), (844, 210), (600, 460), (1024, 768)]:
        page.set_viewport_size({'width': width, 'height': height})
        page.wait_for_function("""width => {
            const tab = state.tabs[0], frame = tab.iframe.getBoundingClientRect();
            const view = document.querySelector('.doc-frame-wrap');
            const header = document.getElementById('mob-doc-header');
            return view.clientWidth === width && view.scrollWidth === width && !view.scrollLeft
                && header.scrollWidth === width && Math.abs(frame.width - width) < 1
                && Math.abs(frame.height - view.clientHeight) <= 1 && tab.iframe.clientHeight >= 360;
        }""", arg=width)
    assert not errors, errors
    page.close()
    print(key, 'passed')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--editors', action='store_true', help='Require local bundled-modules')
    args = parser.parse_args()
    serve = partial(ShellFiles, directory=str(ROOT / 'native-win/ui'))
    with ThreadingHTTPServer(('127.0.0.1', 0), serve) as server, sync_playwright() as playwright:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            flags = ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] if args.editors else []
            with playwright.chromium.launch(args=flags) as browser:
                url = f'http://127.0.0.1:{server.server_port}'
                check_scale(browser, url)
                check_reader(browser, url)
                if args.editors:
                    check_pdf_workflow(browser, url)
                    for editor in ('grid', 'deck', 'pdf', 'word'):
                        check_editor(browser, url, editor)
        finally:
            server.shutdown()
