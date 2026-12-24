"""Measure Save through the four bundled editors using synthetic documents.

Requires the complete bundled-modules directory and tests/ui/android_reader.py's setup.
Use --out with a new directory to keep the input files, saved copies and JSON report.
Use --edit to make one change per file through the editors' documented control APIs.
A nonzero exit means an object did not survive or a test could not complete.
"""
import argparse
import base64
import hashlib
import io
import json
import tempfile
from datetime import datetime
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from zipfile import ZipFile

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches
from openpyxl import Workbook, load_workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.comments import Comment
from openpyxl.styles import PatternFill
from openpyxl.worksheet.datavalidation import DataValidation
from PIL import Image
from playwright.sync_api import sync_playwright
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE
from pptx.oxml.xmlchemy import OxmlElement as slide_element
from pypdf import PdfReader
from reportlab.pdfgen.canvas import Canvas

from android_reader import ROOT, ShellFiles, phone


def picture():
    data = io.BytesIO()
    Image.new('RGB', (48, 24), '#218599').save(data, 'PNG')
    data.seek(0)
    return data


def word(path):
    doc = Document()
    doc.sections[0].header.paragraphs[0].text = 'Header sample'
    doc.sections[0].footer.paragraphs[0].text = 'Footer sample'
    run = doc.add_paragraph().add_run('Reviewed text')
    run.bold = True
    doc.add_comment(run, 'Clarify total', 'Reviewer')
    change = OxmlElement('w:ins')
    for key, value in [('id', '7'), ('author', 'Reviewer'), ('date', '2026-01-02T00:00:00Z')]:
        change.set(qn('w:' + key), value)
    change.append(OxmlElement('w:r'))
    change[0].append(OxmlElement('w:t'))
    change[0][0].text = 'Proposed addition'
    doc.add_paragraph()._p.append(change)
    doc.add_table(1, 1).cell(0, 0).text = 'Table sample'
    doc.add_picture(picture(), width=Inches(1))
    doc.save(path)


def grid(path):
    book = Workbook()
    sheet = book.active
    sheet.title = 'Inputs'
    sheet.append(['Item', 'Qty'])
    sheet.append(['A', 17])
    sheet.append(['B', 25])
    sheet['D2'] = datetime(2026, 2, 13)
    sheet['A2'].comment = Comment('Counted', 'Reviewer')
    sheet['B2'].fill = PatternFill('solid', fgColor='FF218599')
    sheet.freeze_panes = 'B2'
    sheet.auto_filter.ref = 'A1:B3'
    rule = DataValidation(type='whole', operator='between', formula1='1', formula2='100')
    sheet.add_data_validation(rule)
    rule.add('B2:B3')
    chart = BarChart()
    chart.add_data(Reference(sheet, min_col=2, min_row=1, max_row=3), titles_from_data=True)
    sheet.add_chart(chart, 'F4')
    book.create_sheet('Totals')['A1'] = '=SUM(Inputs!B2:B3)'
    book.save(path)


def deck(path):
    doc = Presentation()
    slide = doc.slides.add_slide(doc.slide_layouts[6])
    box = slide.shapes.add_textbox(Inches(1), Inches(1), Inches(4), Inches(1))
    box.text = 'Slide sample'
    slide.shapes.add_picture(picture(), Inches(2), Inches(3), Inches(1))
    slide.notes_slide.notes_text_frame.text = 'Speaker sample'
    transition = slide_element('p:transition')
    transition.append(slide_element('p:fade'))
    slide._element.append(transition)
    doc.slides.add_slide(doc.slide_layouts[6])
    doc.save(path)


def pdf(path):
    doc = Canvas(str(path), pagesize=(600, 800))
    doc.bookmarkPage('cover')
    doc.addOutlineEntry('Cover', 'cover')
    doc.drawString(50, 700, 'Page one')
    doc.acroForm.textfield(name='Reference', value='Sample', x=50, y=500, width=150, height=25)
    doc.textAnnotation('Review this', Rect=(50, 380, 70, 400))
    doc.showPage()
    doc.setPageSize((800, 600))
    doc.drawString(50, 500, 'Page two')
    doc.save()


def inspect_file(path, edited=False):
    if path.suffix == '.docx':
        doc = Document(path)
        return {
            'bold text': any(r.bold and 'Reviewed text' in r.text for p in doc.paragraphs for r in p.runs),
            'header': any('Header sample' in p.text for p in doc.sections[0].header.paragraphs),
            'footer': any('Footer sample' in p.text for p in doc.sections[0].footer.paragraphs),
            'table': any(t.cell(0, 0).text == 'Table sample' for t in doc.tables),
            'image': len(doc.inline_shapes) == 1,
            'comment': any('Clarify total' in c.text for c in doc.comments),
            'tracked insertion': any(t.text == 'Proposed addition' for t in doc.element.xpath('//w:ins//w:t')),
        }
    if path.suffix == '.xlsx':
        book = load_workbook(path)
        s = book['Inputs']
        return {
            'inputs': [s['B2'].value, s['B3'].value] == [19 if edited else 17, 25],
            'formula': str(book['Totals']['A1'].value).replace("'", '') == '=SUM(Inputs!B2:B3)',
            'date': s['D2'].value == datetime(2026, 2, 13),
            'fill': str(s['B2'].fill.fgColor.rgb).upper().endswith('218599'),
            'comment': getattr(s['A2'].comment, 'text', '').strip() == 'Counted',
            'freeze panes': s.freeze_panes == 'B2',
            'filter': s.auto_filter.ref == 'A1:B3',
            'data validation': any(r.type == 'whole' and r.formula1 == '1' and r.formula2 == '100'
                                   and 'B2' in r and 'B3' in r for r in s.data_validations.dataValidation),
            'chart range': len(s._charts) == 1 and
                           s._charts[0].series[0].val.numRef.f.replace("'", '') == 'Inputs!$B$2:$B$3',
        }
    if path.suffix == '.pptx':
        doc = Presentation(path)
        slide = doc.slides[0]
        return {
            'slide count': len(doc.slides) == 2,
            'text and location': any(s.has_text_frame and s.text.strip() == 'Slide sample' and
                                     abs(s.left - Inches(1)) < Inches(.01) and
                                     abs(s.top - Inches(1)) < Inches(.01) for s in slide.shapes),
            'notes': 'Speaker sample' in slide.notes_slide.notes_text_frame.text,
            'image': any(s.shape_type == MSO_SHAPE_TYPE.PICTURE for s in slide.shapes),
            'master and layout': len(doc.slide_masters) == 1 and len(doc.slide_layouts) == 11
                                 and slide.slide_layout.name == 'Blank',
            # The editor may wrap the transition in mc:AlternateContent.
            'fade markup': bool(slide._element.xpath('.//p:transition/p:fade')),
        }
    doc = PdfReader(path)
    return {
        'page order and text': len(doc.pages) == 2 and all(
            label in page.extract_text() for page, label in zip(doc.pages, ['Page one', 'Page two'])),
        'page sizes': [(p.mediabox.width, p.mediabox.height) for p in doc.pages] == [(600, 800), (800, 600)],
        'form value': doc.get_form_text_fields().get('Reference') == 'Sample',
        'note and position': any(a.get_object().get('/Contents') == 'Review this' and
                                 list(a.get_object()['/Rect']) == [50, 380, 70, 400]
                                 for a in doc.pages[0].get('/Annots', [])),
        'outline': any(getattr(item, 'title', '') == 'Cover' for item in doc.outline),
    }


def wait_for_sample(page, key):
    # Ready only means that the editor accepts bytes. Inspect the loaded fixture
    # and PDF view state before attempting to save or change pages.
    frame = next(f for f in page.frames if '/modules/' + key + '/' in f.url)
    if key == 'pdf':
        frame.wait_for_function("typeof pdfcraft?.docInspect === 'function'")
        for _ in range(40):
            view = pdf_view(frame)
            if (view.get('active') and view['hidden_interface']['window_ui']
                    and not view['active']['continuous'] and view['active']['pages_on_screen']):
                break
            page.wait_for_timeout(150)
        else:
            raise AssertionError('PDF Studio did not switch to the mobile page view')
    else:
        frame.wait_for_function("""async key => {
            const api = window[key + 'craft'];
            if (!api?.docInspect) return false;
            const doc = await api.docInspect();
            if (key === 'word') return doc.blocks?.some(b => b.text === 'Reviewed text');
            if (key === 'grid') return doc.sheets?.[1]?.name === 'Totals';
            return doc.path === 'sample.pptx';
        }""", arg=key, polling=200, timeout=30000)
    return frame


def edit_sample(page, frame, key):
    commands = {
        'word': ('text.insert', {'text': 'Edited sample '}),
        'grid': ('cell.set', {'cell': 'B2', 'input': '19'}),
        'deck': ('shape.insert', {'preset': 'roundRect', 'rect': [100, 300, 240, 120], 'text': 'Edited sample'}),
        'pdf': ('page.rotate', {}),
    }
    frame.wait_for_function("key => typeof window[key+'craft']?.execute === 'function'", arg=key)
    frame.locator('canvas').first.focus()
    # A resting PDF canvas may process the command on its next input frame.
    # Queue the edit only once, then move the pointer without clicking.
    frame.evaluate("""([key,cmd,params]) => {
        window.editDone = window[key+'craft'].execute(cmd,params);
    }""", [key, *commands[key]])
    page.mouse.move(230, 270, steps=3)
    frame.evaluate("window.editDone")
    page.wait_for_function("state.tabs[0].dirty", timeout=8000)


def capture_drawer(page, path):
    page.locator('#btn-mob-left-drawer').tap()
    tab = page.locator('#mob-drawer-left.open [data-md-tab]')
    tab.wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=path)
    tab.tap()
    page.locator('#mob-drawer-left.open').wait_for(state='detached')


def check_picker(page, name, saved):
    # Emulate the Android port at its boundary. Exercise the real drawer,
    # storage, cancellation, retry, backpressure and export bytes in Chromium.
    page.evaluate("""() => {
        const {port1, port2} = new MessageChannel();
        window.dispatchEvent(new MessageEvent('message', {
            data:'opendesk:device-copy', ports:[port1]
        }));
        window.copies = [];
        port2.onmessage = ({data}) => {
            if (data.startsWith('{')) {
                copies.push({...JSON.parse(data), chunks:[]});
                port2.postMessage(copies.length === 1 ? 'cancel' : 'next');
            } else if (data === 'end') {
                copies.at(-1).done = true;
                port2.postMessage('done');
            } else {
                copies.at(-1).chunks.push(data);
                port2.postMessage('next');
            }
        };
    }""")
    for attempt in range(2):
        page.locator('#btn-mob-left-drawer').tap()
        page.locator('#mob-drawer-left.open #mdl-copy').tap()
        if not attempt:
            page.get_by_text('Copy cancelled.', exact=False).first.wait_for()
    page.wait_for_function('window.copies[1]?.done', timeout=10000)
    cancelled, completed = page.evaluate('copies')
    assert cancelled['chunks'] == [] and completed['name'] == name
    blocks = [base64.b64decode(x) for x in completed['chunks']]
    assert all(0 < len(b) <= 24576 for b in blocks)
    assert completed['size'] == len(saved) and b''.join(blocks) == saved


def pdf_view(frame):
    return frame.evaluate("""async () => {
        const pending = pdfcraft.docInspect();
        document.querySelector('canvas').dispatchEvent(new KeyboardEvent('keyup',
            {key:'Shift',code:'ShiftLeft',bubbles:true}));
        return await pending;
    }""")


def check_studio(page, frame, target):
    def inspect(page_no, continuous=False):
        # Studio changes the page, resets the origin and then fits its width
        # on separate frames. Check the actual geometry after the transition.
        for _ in range(30):
            page.wait_for_timeout(100)
            state = pdf_view(frame)
            view = state['active']
            if view['page'] != page_no or view['continuous'] != continuous:
                continue
            if state['side_panels']['tools_open'] or state['side_panels']['side_open']:
                continue
            if continuous:
                break
            width = state['window']['width']
            rect = next((p['rect'] for p in view['pages_on_screen'] if p['page'] == page_no), None)
            if rect and rect[2] - rect[0] >= width * .68 and abs(rect[0] + rect[2] - width) < 8:
                break
        assert view['page'] == page_no and view['continuous'] == continuous, view
        assert not state['side_panels']['tools_open'] and not state['side_panels']['side_open']
        if not continuous:
            rect = next(p['rect'] for p in view['pages_on_screen'] if p['page'] == page_no)
            width = state['window']['width']
            # Measure the page inside the canvas, including the original 43px regression.
            assert 12 <= rect[0] and rect[2] <= width - 12 and rect[2] - rect[0] >= width * .68, (rect, width)
            assert abs(rect[0] + rect[2] - width) < 8, (rect, width)
        return state

    inspect(2)
    page.locator('.studio-controls [data-prev]').tap()
    inspect(1)
    page.locator('.studio-controls [data-next]').tap()
    inspect(2)
    page.locator('.studio-controls [data-panel=tools]').tap()
    page.wait_for_timeout(500)
    assert pdf_view(frame)['side_panels']['tools_open']
    page.locator('#mob-fit').tap()
    inspect(2)
    page.locator('.studio-controls [data-panel=scroll]').tap()
    page.wait_for_timeout(500)
    assert pdf_view(frame)['active']['continuous']
    page.locator('#mob-fit').tap()
    page.wait_for_timeout(500)
    if pdf_view(frame)['active']['page'] == 2:
        page.locator('.studio-controls [data-prev]').tap()
    inspect(1)
    page.screenshot(path=target.with_name('pdf-fit.png'))


def roundtrip(browser, url, key, source, target, edit, portrait):
    page, errors = phone(browser, url, 2 if portrait else 1.5)
    try:
        if portrait:
            page.evaluate('setUiZoom(125)')
        else:
            page.set_viewport_size({'width': 844, 'height': 540})
        assert page.evaluate("k => state.status.modules.find(m => m.key === k)?.installed", key), key
        page.evaluate("""() => {
            window.writes = [];
            window.addEventListener('message', e => {
                if (e.origin === location.origin && e.data?.type?.endsWith?.(':ready'))
                    window.engineInfo = {appVersion: e.data.appVersion, protocol: e.data.version};
            });
            const send = window.fetch;
            window.fetch = async (url, options) => {
                const response = await send(url, options);
                if (String(url).startsWith('/api/file/write?'))
                    writes.push(await response.clone().json());
                return response;
            };
        }""")
        result = page.evaluate("args => __opendeskOpenAndroidIntent(...args)",
                               [source.name, base64.b64encode(source.read_bytes()).decode()])
        assert result == 'ok', result
        if key == 'pdf':
            page.locator('.pdf-sheet canvas').first.wait_for()
            if portrait:
                sheet = page.locator('.pdf-sheet').first.bounding_box()
                assert sheet and 324 <= sheet['width'] <= 360 and 0 <= sheet['x'] <= 360 - sheet['width']
                page.screenshot(path=target.with_name('reader.png'))
                capture_drawer(page, target.with_name('reader-drawer.png'))
                page.locator('.pdf-controls [data-next]').tap()
                page.wait_for_function("document.querySelector('.pdf-controls output').value === '2 / 2'")
            page.locator('#btn-mob-save').tap()
        page.wait_for_function("""key => {
            const t = state.tabs[0];
            return t?.key === key && t.iframe && t.ready && !t.readPending && !t.needsLoadFile;
        }""", arg=key, timeout=60000)
        frame = wait_for_sample(page, key)
        page.screenshot(path=target.with_name(key + '.png'))
        if portrait and key == 'pdf':
            check_studio(page, frame, target)
        if portrait:
            capture_drawer(page, target.with_name(key + '-drawer.png'))
        if edit:
            edit_sample(page, frame, key)
        page.locator('#btn-mob-save').tap()
        page.wait_for_function("writes.length && !state.tabs[0].pendingSaves", timeout=20000)
        writes = page.evaluate('writes')
        assert len(writes) == 1 and writes[0]['saved'] and writes[0]['name'] == source.name, writes
        body = page.evaluate("""async path => {
            const response = await fetch('/api/file/read', {
                method: 'POST', body: JSON.stringify({path})
            });
            if (!response.ok) throw Error('Could not reopen the stored copy');
            const reader = new FileReader();
            const done = new Promise((resolve, reject) => {
                reader.onload = () => resolve(reader.result.split(',')[1]);
                reader.onerror = reject;
            });
            reader.readAsDataURL(await response.blob());
            return done;
        }""", writes[0]['path'])
        target.write_bytes(base64.b64decode(body))
        info = page.evaluate('window.engineInfo')
        if portrait:
            check_picker(page, source.name, target.read_bytes())
            page.reload()
            page.wait_for_function('state.status?.modules')
            persisted = page.evaluate("""async path => {
                const response = await fetch('/api/file/read', {
                    method:'POST', body:JSON.stringify({path})
                });
                return Array.from(new Uint8Array(await response.arrayBuffer()));
            }""", writes[0]['path'])
            assert bytes(persisted) == target.read_bytes()
        assert not errors, errors
        return info
    finally:
        page.close()


def check(browser, url, folder, key, ext, generate, options):
    edit, modules = options.edit, options.modules
    source = folder / ('sample.' + ext)
    target = folder / ('saved.' + ext)
    generate(source)
    original = inspect_file(source)
    assert all(original.values()), ('Invalid input', original)
    engine_info = roundtrip(browser, url, key, source, target, edit, options.portrait)
    saved = inspect_file(target, edit)
    if ext == 'xlsx':
        saved['calculated result'] = load_workbook(target, data_only=True)['Totals']['A1'].value == (44 if edit else 42)
    elif edit and ext == 'docx':
        saved['inserted text'] = any('Edited sample' in p.text for p in Document(target).paragraphs)
    elif edit and ext == 'pptx':
        saved['inserted shape'] = any(s.has_text_frame and 'Edited sample' in s.text
                                      for s in Presentation(target).slides[0].shapes)
    elif edit and ext == 'pdf':
        saved['page rotation'] = [p.rotation for p in PdfReader(target).pages] == [90, 0]
    # A renamed part can still be valid. Report ancillary changes separately.
    absent = []
    if ext == 'pptx':
        with ZipFile(source) as before, ZipFile(target) as after:
            absent = sorted(set(before.namelist()) - set(after.namelist()))
    return {
        'edited': edit,
        'portrait': options.portrait,
        'ready': engine_info,
        'preserved': [k for k, ok in saved.items() if ok],
        'review': [k for k, ok in saved.items() if not ok],
        **({'absent_pptx_paths': absent} if ext == 'pptx' else {}),
        'identical_bytes': source.read_bytes() == target.read_bytes(),
        'engines': {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                    for p in sorted((modules / key).glob('*.wasm'))},
    }


def run(folder, options):
    results = {}

    class FixtureFiles(ShellFiles):
        modules_root = options.modules.resolve()

    files = partial(FixtureFiles, directory=str(ROOT / 'native-win/ui'))
    with ThreadingHTTPServer(('127.0.0.1', 0), files) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with pw.chromium.launch(args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader']) as browser:
                url = f'http://127.0.0.1:{server.server_port}'
                for key, ext, generate in [('word', 'docx', word), ('grid', 'xlsx', grid),
                                           ('deck', 'pptx', deck), ('pdf', 'pdf', pdf)]:
                    try:
                        results[ext] = check(browser, url, folder, key, ext, generate, options)
                    except Exception as error:
                        results[ext] = {'error': repr(error)}
                    print(ext, results[ext], flush=True)
        finally:
            server.shutdown()
    (folder / 'results.json').write_text(json.dumps(results, indent=2) + '\n')
    return int(any('error' in r or r['review'] for r in results.values()))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--edit', action='store_true')
    parser.add_argument('--portrait', action='store_true',
                        help='use 360 × 780 at 125%% shell scale and exercise the drawer in every editor')
    parser.add_argument('--modules', type=Path, default=ShellFiles.modules_root,
                        help='directory containing extracted word, grid, deck and pdf folders')
    parser.add_argument('--out', type=Path, help='new directory for generated synthetic fixtures and evidence')
    args = parser.parse_args()
    if args.out:
        args.out.mkdir(parents=True, exist_ok=False)
        raise SystemExit(run(args.out, args))
    with tempfile.TemporaryDirectory() as scratch:
        raise SystemExit(run(Path(scratch), args))
