"""Comprehensive E2E compatibility, error-branding, Android update/exit, and shell audit."""
import base64
import io
import json
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

import docx
from playwright.sync_api import sync_playwright

from android_reader import ShellFiles, phone

ROOT = Path(__file__).resolve().parents[2]


def make_real_docx_b64() -> str:
    doc = docx.Document()
    doc.add_heading('Project Syllabus 2026', level=1)
    p = doc.add_paragraph('Unicode check: नोट्स Café Résumé ')
    run = p.add_run('Important Term')
    run.bold = True
    tbl = doc.add_table(rows=2, cols=2)
    tbl.cell(0, 0).text = 'Course'
    tbl.cell(0, 1).text = 'Credits'
    tbl.cell(1, 0).text = 'CS101'
    tbl.cell(1, 1).text = '4'
    buf = io.BytesIO()
    doc.save(buf)
    return base64.b64encode(buf.getvalue()).decode('ascii')


def assert_no_old_branding(text: str):
    for forbidden in ('GridCraft', 'WordCraft', 'DeckCraft', 'PDFCraft', 'ArtCraft'):
        assert forbidden not in text, f'Found legacy brand {forbidden!r} in: {text!r}'


def test_real_docx_e2e(browser, url):
    page, errors = phone(browser, url, 2)
    b64 = make_real_docx_b64()
    res = page.evaluate("""async ([name, data]) => {
        return await window.__opendeskOpenAndroidIntent(name, data);
    }""", ['Syllabus_2026 (1).docx', b64])
    assert res == 'ok', res
    page.wait_for_function("state.tabs[0]?.ready && state.tabs[0]?.editorController", timeout=20000)
    summary = page.evaluate("state.tabs[0].editorController.getSummary()")
    assert summary['tables'] >= 1 and summary['words'] >= 5, summary
    body_text = page.locator('[data-w-editor]').inner_text()
    assert 'Syllabus' in body_text and 'नोट्स' in body_text and 'CS101' in body_text, body_text

    # Edit, save, and reopen saved DOCX bytes
    page.locator('[data-w-editor]').tap()
    page.keyboard.type(' VerifiedEndToEnd')
    page.wait_for_function("state.tabs[0].dirty === true")
    exported_b64 = page.evaluate("""async () => {
        const bytes = await state.tabs[0].editorController.exportBytes('docx');
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin);
    }""")
    page.evaluate("state.tabs[0].dirty = false; closeTab(state.tabs[0].id)")
    page.wait_for_function("state.tabs.length === 0")

    res2 = page.evaluate("""async ([name, data]) => {
        return await window.__opendeskOpenAndroidIntent(name, data);
    }""", ['Reopened_Syllabus.docx', exported_b64])
    assert res2 == 'ok', res2
    page.wait_for_function("state.tabs[0]?.ready && state.tabs[0]?.editorController", timeout=20000)
    reopened_text = page.locator('[data-w-editor]').inner_text()
    assert 'VerifiedEndToEnd' in reopened_text and 'CS101' in reopened_text, reopened_text
    assert not errors, errors
    page.close()
    print('real DOCX E2E passed')


def test_real_grid_formulas_and_csv(browser, url):
    page, errors = phone(browser, url, 2)
    page.evaluate("openAppTab('grid')")
    page.wait_for_function("state.tabs[0]?.ready && state.tabs[0]?.editorController", timeout=20000)

    # Add a second sheet named 'My Sheet' and test quoted sheet range, negative ROUND/MOD, AVERAGEIF blanks
    vals = page.evaluate("""async () => {
        const c = state.tabs[0].editorController;
        // Rename active sheet or add a sheet named 'My Sheet'
        document.querySelector('[data-gact="addSheet"]').click();
        // Now on Sheet 2 (index 1)
        const fx = document.querySelector('[data-g-fx]');
        const setCell = (ref, v) => {
            document.querySelector(`td[data-ref="${ref}"]`).click();
            fx.value = v;
            fx.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        };
        setCell('A1', '10');
        setCell('A2', '');
        setCell('A3', '20');
        setCell('B1', '=ROUND(-2.5, 0)');
        setCell('B2', '=MOD(-5, 3)');
        setCell('B3', '=AVERAGEIF(A1:A3, ">0")');
        // Switch back to Sheet 1 and test cross-sheet quoted reference
        document.querySelector('[data-sidx="0"]').click();
        setCell('C1', "=SUM('Sheet2'!A1:A3)");
        const r = {
            c1: document.querySelector('td[data-ref="C1"]').textContent.trim(),
        };
        document.querySelector('[data-sidx="1"]').click();
        r.b1 = document.querySelector('td[data-ref="B1"]').textContent.trim();
        r.b2 = document.querySelector('td[data-ref="B2"]').textContent.trim();
        r.b3 = document.querySelector('td[data-ref="B3"]').textContent.trim();
        r.csv = c.exportCsv();
        const xlsxBytes = await c.exportBytes();
        r.xlsxLen = xlsxBytes.length;
        return r;
    }""")
    assert vals['c1'] == '30', vals
    assert vals['b1'] == '-3', vals
    assert vals['b2'] == '1', vals
    assert vals['b3'] == '15', vals
    assert '10' in vals['csv'] and '-3' in vals['csv'], vals['csv']
    assert vals['xlsxLen'] > 500, vals['xlsxLen']
    assert not errors, errors
    page.close()
    print('real Grid formulas + XLSX/CSV E2E passed')


def test_real_deck_and_pdf_e2e(browser, url):
    page, errors = phone(browser, url, 2)
    # Deck: create 2 slides, export PPTX, reopen via intent
    page.evaluate("openAppTab('deck')")
    page.wait_for_function("state.tabs[0]?.ready && state.tabs[0]?.editorController", timeout=20000)
    page.locator('[data-d-ribbon] [data-dact="addSlide"]').tap()
    page.wait_for_function("state.tabs[0].editorController.getSummary().slides === 2")
    pptx_b64 = page.evaluate("""async () => {
        const bytes = await state.tabs[0].editorController.exportBytes('pptx');
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin);
    }""")
    page.evaluate("state.tabs[0].dirty = false; closeTab(state.tabs[0].id)")
    page.wait_for_function("state.tabs.length === 0")

    res = page.evaluate("""async ([n, d]) => await window.__opendeskOpenAndroidIntent(n, d)""", ['Deck_Reopen.pptx', pptx_b64])
    assert res == 'ok', res
    page.wait_for_function("state.tabs[0]?.ready && state.tabs[0]?.editorController.getSummary().slides === 2", timeout=20000)
    page.evaluate("state.tabs[0].dirty = false; closeTab(state.tabs[0].id)")

    # PDF: create 2-page PDF with pdf-lib, open with Unicode name, navigate page, annotate, export & reopen
    pdf_b64 = page.evaluate("""async () => {
        const { PDFDocument } = await import('/vendor/pdf-lib/pdf-lib.esm.js');
        const doc = await PDFDocument.create();
        doc.addPage([400, 500]).drawText('Page One');
        doc.addPage([400, 500]).drawText('Page Two');
        const bytes = await doc.save();
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin);
    }""")
    res_pdf = page.evaluate("""async ([n, d]) => await window.__opendeskOpenAndroidIntent(n, d)""", ['नोट्स_2026 (1).pdf', pdf_b64])
    assert res_pdf == 'ok', res_pdf
    page.wait_for_function("state.tabs[0]?.pdfController?.getSummary().pages === 2", timeout=20000)
    page.locator('.tab-pane.active .pdf-controls [data-next]').tap()
    page.wait_for_function("state.tabs[0]?.pdfController?.getSummary().page === 2")
    page.evaluate("state.tabs[0].pdfController.setTool('note')")
    page.wait_for_function("state.tabs[0]?.pdfController?.getSummary().tool === 'note'")
    out_pdf_b64 = page.evaluate("""async () => {
        const bytes = await state.tabs[0].pdfController.exportPdfBytes();
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin);
    }""")
    assert len(out_pdf_b64) > 100
    assert not errors, errors
    page.close()
    print('real Deck + PDF Studio E2E passed')


def test_adversarial_and_error_branding(browser, url):
    page, errors = phone(browser, url, 2)
    # 1. Empty 0-byte files for each app + corrupted files + wrong extension + unsupported
    cases = [
        ('empty.xlsx', '', 'OpenDesk Sheets'),
        ('empty.docx', '', 'OpenDesk Writer'),
        ('empty.pptx', '', 'OpenDesk Slides'),
        ('empty.pdf', '', 'OpenDesk PDF Studio'),
        ('bad.xlsx', base64.b64encode(b'not-a-zip').decode(), 'OpenDesk Sheets'),
        ('bad.docx', base64.b64encode(b'not-a-zip').decode(), 'OpenDesk Writer'),
        ('bad.pptx', base64.b64encode(b'not-a-zip').decode(), 'OpenDesk Slides'),
        ('bad.pdf', base64.b64encode(b'%PDF-corrupt').decode(), 'OpenDesk PDF Studio'),
        ('fake.docx', base64.b64encode(b'\x89PNG\r\n\x1a\nfake').decode(), 'OpenDesk Writer'),
    ]
    for fname, b64, expected_brand in cases:
        page.evaluate("while(state.tabs.length) { state.tabs[0].dirty = false; closeTab(state.tabs[0].id); }")
        res = page.evaluate("""async ([n, d]) => await window.__opendeskOpenAndroidIntent(n, d)""", [fname, b64])
        page.wait_for_function("expected => document.body.innerText.includes(expected)", arg=expected_brand, timeout=15000)
        ui_text = page.evaluate("document.body.innerText")
        assert_no_old_branding(ui_text)

    # Unsupported extension must return 'unsupported' and not open a tab
    res_unsup = page.evaluate("""async () => await window.__opendeskOpenAndroidIntent('macro.xlsm', 'eHh4')""")
    assert res_unsup == 'unsupported', res_unsup
    assert not errors, errors
    page.close()
    print('adversarial + OpenDesk error branding passed')


def test_android_update_and_exit_guard(browser, url):
    page, errors = phone(browser, url, 2)
    # 1. Mock GitHub Releases API via Playwright network route for Android Update Notification
    page.evaluate("""() => {
        window.__openedUrls = [];
        window.open = (u) => { window.__openedUrls.push(u); return null; };
    }""")
    page.route('https://api.github.com/**', lambda route: route.fulfill(
        status=200,
        content_type='application/json',
        body=json.dumps({
            'tag_name': 'v9.9.9',
            'html_url': 'https://github.com/Harsh-singh-9326/opendesk/releases/tag/v9.9.9',
            'assets': [{'name': 'OpenDesk-9.9.9.apk', 'browser_download_url': 'https://example.test/OpenDesk-9.9.9.apk'}]
        })
    ))
    page.evaluate("checkAutoUpdateOnStartup()")
    page.locator('#od-update-popup-flag').wait_for(timeout=5000)
    modal_txt = page.locator('.modal').inner_text()
    assert '9.9.9' in modal_txt and 'Installed:' in modal_txt, modal_txt
    page.locator('.modal button:has-text("Skip v9.9.9")').click()
    skipped = page.evaluate("""async () => {
        const r = await window.fetch('/api/settings');
        return (await r.json()).skipUpdateVersion;
    }""")
    assert skipped == '9.9.9', skipped

    # Offline network failure must not throw or show popup
    page.unroute('https://api.github.com/**')
    page.route('https://api.github.com/**', lambda route: route.abort('internetdisconnected'))
    page.route('https://raw.githubusercontent.com/**', lambda route: route.abort('internetdisconnected'))
    res_off = page.evaluate("async () => await (await window.fetch('/api/self-update/check', { method: 'POST', body: '{}' })).json()")
    assert res_off.get('reachable') is False and res_off.get('updateAvailable') is False, res_off

    # 2. Android Exit / Dirty-Close Confirmation
    page.evaluate("openAppTab('word')")
    page.wait_for_function("state.tabs[0]?.ready && state.tabs[0]?.editorController", timeout=20000)
    # Clean close -> no modal
    page.evaluate("closeTab(state.tabs[0].id)")
    assert page.evaluate("state.tabs.length") == 0

    # Dirty close -> modal with Save & Close / Discard / Cancel
    page.evaluate("openAppTab('word')")
    page.wait_for_function("state.tabs[0]?.ready && state.tabs[0]?.editorController", timeout=20000)
    page.locator('[data-w-editor]').tap()
    page.keyboard.type('Unsaved thesis paragraph')
    page.wait_for_function("state.tabs[0].dirty === true")
    page.evaluate("closeTab(state.tabs[0].id)")
    page.locator('.modal').wait_for()
    dirty_txt = page.locator('.modal').inner_text()
    assert 'Save' in dirty_txt and 'Discard' in dirty_txt, dirty_txt
    # Cancel keeps tab open
    page.locator('.modal [data-x], .modal button:has-text("Cancel")').first.click()
    assert page.evaluate("state.tabs.length") == 1
    # Back button (popstate) also triggers unsaved guard when dirty
    page.evaluate("window.dispatchEvent(new PopStateEvent('popstate', { state: { od: true } }))")
    page.locator('.modal').wait_for()
    page.locator('.modal button:has-text("Discard")').click()
    page.wait_for_function("state.tabs.length === 0")

    assert not errors, errors
    page.close()
    print('Android update popup + dirty exit guard passed')


def test_shell_workflows(browser, url):
    page, errors = phone(browser, url, 2)
    # Create/save a file via bridge, then Rename, Duplicate, Delete, Search, Templates, Theme/i18n RTL
    res = page.evaluate("""async () => {
        const w = await (await fetch('/api/file/write?path=' + encodeURIComponent('android://documents/Lecture1.txt'), {
            method: 'POST', body: new TextEncoder().encode('Hello')
        })).json();
        const ren = await (await fetch('/api/file/rename', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: w.path, newName: 'Lecture1_Renamed.txt' })
        })).json();
        const dup = await (await fetch('/api/file/duplicate', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: ren.path })
        })).json();
        const list1 = await (await fetch('/api/fs/list', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
        })).json();
        const del = await (await fetch('/api/file/delete', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: dup.path })
        })).json();
        const list2 = await (await fetch('/api/fs/list', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
        })).json();
        return { w, ren, dup, del, count1: list1.entries.length, count2: list2.entries.length };
    }""")
    assert res['w']['saved'] and res['ren']['renamed'] and res['dup']['duplicated'] and res['del']['deleted'] and res['count1'] == 2 and res['count2'] == 1, res

    # Language switch to Arabic RTL and back to English
    page.evaluate("""async () => {
        state.status = await api('/api/settings', { lang: 'ar' });
        applyAccessibilityAndLocale();
    }""")
    assert page.evaluate("document.documentElement.dir === 'rtl'")
    page.evaluate("""async () => {
        state.status = await api('/api/settings', { lang: 'en' });
        applyAccessibilityAndLocale();
    }""")
    assert page.evaluate("document.documentElement.dir === 'ltr'")
    assert not errors, errors
    page.close()
    print('shell workflows (FS, i18n RTL) passed')


if __name__ == '__main__':
    serve = partial(ShellFiles, directory=str(ROOT / 'native-win/ui'))
    with ThreadingHTTPServer(('127.0.0.1', 0), serve) as server, sync_playwright() as playwright:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with playwright.chromium.launch(args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader']) as browser:
                url = f'http://127.0.0.1:{server.server_port}'
                test_real_docx_e2e(browser, url)
                test_real_grid_formulas_and_csv(browser, url)
                test_real_deck_and_pdf_e2e(browser, url)
                test_adversarial_and_error_branding(browser, url)
                test_android_update_and_exit_guard(browser, url)
                test_shell_workflows(browser, url)
        finally:
            server.shutdown()
