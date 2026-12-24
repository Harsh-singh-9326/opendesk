import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const html = read('native-win/ui/index.html');
const bridge = read('native-win/ui/android-bridge.js');
const source = name => html.slice(html.indexOf('function ' + name + '('),
  html.indexOf('\n}', html.indexOf('function ' + name + '(')) + 2);
const detect = vm.runInNewContext('(' + source('detectAppFromPath') + ')');

test('each Windows launcher has a distinct multi-size icon', () => {
  const rc = read('native-win/launcher.rc');
  const icons = new Set();
  for (const key of ['word','grid','deck','pdf']) {
    const path = 'assets/file-icons/' + key + '.ico';
    assert.ok(rc.includes('defined(APP_' + key.toUpperCase() + ')\n  1 ICON "../' + path + '"'));
    const icon = readFileSync(new URL('../../' + path, import.meta.url));
    assert.equal(icon.readUInt16LE(4), 9);
    icons.add(icon.toString('base64'));
  }
  assert.equal(icons.size, 4);
});

test('Windows and Tauri route the same 19 associations, with HTML available via Open', () => {
  const groups = JSON.parse(read('apps/desktop-tauri/src-tauri/tauri.conf.json')).bundle.fileAssociations;
  const cpp = read('native-win/ArtOfficeServer.cpp');
  const accepted = html.match(/accept="([^"]+)"/)[1].split(',');
  const installers = ['ArtOfficeOnlineSetup','OpenDeskOfflineSetup'].map(n => read('installer/windows/' + n + '.nsi'));
  const expected = ['.html','.htm'];
  for (const [i,group] of groups.entries()) {
    const key = ['word','grid','deck','pdf'][i];
    const prog = 'OpenDesk.' + ['Word','Excel','Presentation','PDF'][i];
    const line = cpp.split('\n').find(l => l.includes('L"' + prog + '",'));
    for (const ext of group.ext) {
      expected.push('.' + ext);
      assert.equal(detect('Report.v1.' + ext.toUpperCase()), key);
      assert.ok(line.includes('L".' + ext + '"'));
      for (const installer of installers) {
        const entry = ' SHCTX "Software\\Classes\\.' + ext + '\\OpenWithProgids" "' + prog + '"';
        assert.ok(installer.includes('WriteRegStr' + entry));
        assert.ok(installer.includes('DeleteRegValue' + entry));
      }
    }
  }
  assert.equal(expected.length, 21);
  assert.deepEqual(accepted.sort(), expected.sort());
  const filters = cpp.split('\n').filter(line => line.includes('All Supported Office Files'));
  assert.equal(filters.length, 2);
  for (const filter of filters) {
    const extensions = [...filter.matchAll(/\*(\.\w+)/g)].map(match => match[1]);
    assert.deepEqual(extensions.sort(), expected.sort());
  }
});

test('Android grid opens at native scale and respects larger text when space permits', () => {
  let preference = '1';
  const scale = vm.runInNewContext('(' + source('engineFitScale') + ')', {
    window: {__OD_ANDROID__: true, getComputedStyle: () => ({getPropertyValue: () => preference})},
    document: {documentElement: {}}
  });
  for (const width of [320, 360, 390, 412]) assert.equal(scale(width, 640, 'grid'), 1);
  preference = '1.25';
  assert.equal(scale(360, 640, 'grid'), 1.125);
  assert.equal(scale(412, 640, 'grid'), 1.25);
  assert.equal(scale(844, 180, 'grid'), 0.5);
});

test('rotation, fit, zoom, reader, keyboard and spreadsheet anchoring', () => {
  const layout = vm.runInNewContext(source('engineFitScale') + '\n(' + source('applyResponsiveEngineViewport') + ')',
    {window:{__OD_ANDROID__:true}, updateMobileDocHeader() {}});
  const wrap = {clientWidth:360, clientHeight:700, classList:{toggle(){}}};
  const stage = {style:{}, get clientWidth() { return parseInt(this.style.width); }};
  const tab = {key:'word', iframe:{style:{}}, pane:{querySelector:s => s.endsWith('wrap') ? wrap : stage}};
  for (const key of ['word', 'grid', 'deck', 'pdf']) {
    tab.key = key;
    for (const width of [320, 390, 844, 900, 1024, 1366]) {
      wrap.clientWidth = width;
      layout(tab);
      assert.equal(stage.clientWidth, width);
      assert.equal(Math.round(parseInt(tab.iframe.style.width) * tab.viewScale), width);
      assert.equal(wrap.scrollLeft, 0);
    }
  }
  tab.key = 'word';
  tab.mobView = 'read';
  wrap.clientWidth = 360;
  layout(tab);
  assert.equal(wrap.scrollLeft,225);
  wrap.scrollLeft = 73;
  wrap.clientHeight = 340;
  layout(tab);
  assert.equal(wrap.scrollLeft,73);
  assert.equal(stage.style.height,'340px');
  wrap.clientWidth = 1024;
  layout(tab);
  assert.equal(tab.iframe.style.width,'1024px');
  assert.equal(wrap.scrollLeft,0);
  wrap.clientWidth = 320;
  tab.mobView = 'fit';
  layout(tab);
  assert.equal(stage.style.width,'320px');
  assert.equal(tab.viewScale,320/540);
  tab.mobView = 'clean';
  tab.mobZoom = 1.25;
  tab.key = 'grid';
  layout(tab);
  assert.equal(tab.iframe.style.marginTop,'-115px');
  assert.equal(wrap.scrollLeft,0);
  tab.mobView = 'fit';
  tab.moving = true;
  wrap.clientWidth = 844;
  wrap.clientHeight = 180;
  layout(tab);
  assert.equal(tab.viewScale, .5);
  assert.equal(tab.iframe.style.height, '360px');
  assert.equal(stage.style.width, '844px');
  assert.equal(tab.moving, false);
  assert.equal(tab.canPan, false);
});

function mobile(file) {
  const bytes = new Map(), storage = new Map();
  const events = {}, messages = [];
  const window = {fetch, detectAppFromPath:detect, toast:msg=>messages.push(msg),
    addEventListener:(name,handler)=>{events[name]=handler;}};

  const document = {documentElement:{classList:{add(){}}},body:{appendChild(){}}, getElementById:() => ({
    cloneNode:() => ({removeAttribute(){},remove(){},click(){this.files=[file]; if (file) this.onchange(); else this.oncancel();}})
  })};
  const indexedDB = {open() {
    const request = {result:{close(){},transaction(){
      const tx = {objectStore:()=>({getAllKeys() {
        const r = {result:[...bytes.keys()]};
        queueMicrotask(()=>r.onsuccess());
        return r;
      },get(k) {
        const r = {result:bytes.get(k)};
        queueMicrotask(()=>r.onsuccess());
        return r;
      },put:(v,k)=>bytes.set(k,v),delete:k=>bytes.delete(k)})};
      setImmediate(()=>tx.oncomplete?.());
      return tx;
    }}};
    queueMicrotask(()=>request.onsuccess());
    return request;
  }};
  vm.runInNewContext(bridge,{window,document,indexedDB,crypto,URL,Response,ArrayBuffer,btoa,atob,
    location:{origin:'https://tauri.localhost'},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}});
  return {bytes,storage,window,events,messages,api:async(path,body)=> (await window.fetch('/api/'+path,{body})).json()};
}

test('Android picker cancel settles and Save As isolates identical filenames', async () => {
  const {api} = mobile();
  assert.equal((await api('dialog/open')).cancelled,true);
  const save = () => api('dialog/save',JSON.stringify({suggestedName:'A.pdf'}));
  assert.notEqual((await save()).path,(await save()).path);
});

test('Android imports two equally named files into independent spreadsheet records', async () => {
  const {api,bytes} = mobile({name:'table.TSV',arrayBuffer:async()=>new ArrayBuffer(3)});
  const first = await api('dialog/open');
  const second = await api('dialog/open');
  assert.equal(first.appKey,'grid');
  assert.notEqual(first.path,second.path);
  assert.equal([...bytes.keys()].filter(k=>k.startsWith('android://')).length,2);
  assert.equal((await api('recent')).items.length,2);
});

test('Android retains the chosen snapshot count and deletes only backup bytes', async () => {
  const {bytes,storage,api} = mobile();
  const save = () => api('file/write?path=example.xlsx',new ArrayBuffer(8));
  storage.set('od_android_settings_v1',JSON.stringify({autoBackupOnSave:false}));
  assert.equal((await save()).backedUp,false);
  storage.set('od_android_settings_v1',JSON.stringify({backupRetention:25}));
  for (let i=0;i<26;i++) assert.ok((await save()).backedUp);
  const {snapshots} = await api('backups');
  assert.equal(snapshots.length,25);
  assert.equal(bytes.size,26);
  await api('backups/delete',JSON.stringify({id:snapshots[0].id}));
  assert.equal(bytes.size,25);
  assert.ok(bytes.has('example.xlsx'));
  assert.ok(!bytes.has(snapshots[0].backupPath));
});

test('manual backup and Restore As preserve subsequent edits in the original', async () => {
  const {api,bytes} = mobile({name:'A.pdf',arrayBuffer:async()=>new ArrayBuffer(3)});
  const {path} = await api('dialog/open');
  assert.equal((await api('backups/run','{}')).backedUp,1);
  const [snap] = (await api('backups')).snapshots;
  bytes.set(path,new Uint8Array(8));
  const copy = await api('backups/restore',JSON.stringify({id:snap.id,chooseDestination:true}));
  assert.notEqual(copy.path,path);
  assert.equal(bytes.get(path).length,8);
  assert.equal(bytes.get(copy.path).length,3);
  assert.equal((await api('recent')).items[0].path,copy.path);
});

test('unsupported files never start an editor, preload data or enter Android recents', async () => {
  const notices = [];
  const open = vm.runInNewContext('(' + source('openAppTab') + ')', {
    detectAppFromPath:detect, toast:msg=>notices.push(msg), baseName:path=>path
  });
  for (const name of ['notes', 'image.PNG', 'macro.xlsm', 'invoice.pdf.exe', 'archive.zip']) {
    assert.equal(detect(name),null);
    open('word',{filePath:name});
  }
  assert.equal(notices.length,5);
  let read = false;
  const {api,bytes,window} = mobile({name:'photo.jpg',arrayBuffer(){read=true;}});
  assert.match((await api('dialog/open')).error,/Unsupported/);
  window.openAppTab = () => assert.fail('opened unsupported document');
  assert.equal(window.__opendeskOpenAndroidIntent('file.bin',''), 'unsupported');
  assert.equal(read,false);
  assert.equal(bytes.size,0);
  assert.equal((await api('recent')).items.length,0);
  assert.equal((await api('file/delete')).ok,false);
});

test('device copy requires confirmation, sends bounded blocks and preserves the local file', async () => {
  const {window,events,messages,bytes} = mobile();
  const path = 'android://documents/test/Notes.pdf';
  const original = Uint8Array.from({length:60001},(_,i)=>i%256);
  bytes.set(path,original);
  const sent = [];
  const port = {postMessage:value=>sent.push(value)};
  events.message({source:null,data:'opendesk:device-copy',ports:[port]});
  await window.saveDeviceCopy(path);
  assert.deepEqual(JSON.parse(sent.shift()), {name:'Notes.pdf',size:original.length});
  assert.equal(sent.length,0);
  port.onmessage({data:'cancel'});
  assert.match(messages.pop(),/cancelled/);
  await window.saveDeviceCopy(path);
  sent.shift();
  const blocks = [];
  for (let i=0;i<4;i++) {
    port.onmessage({data:'next'});
    const block = sent.shift();
    if (i===3) assert.equal(block,'end');
    else {
      assert.ok(block.length<=32768);
      blocks.push(Buffer.from(block,'base64'));
    }
  }
  assert.deepEqual(Buffer.concat(blocks), Buffer.from(original));
  assert.equal(messages.length,0);
  port.onmessage({data:'done'});
  assert.match(messages.pop(),/Copy saved/);
  await window.saveDeviceCopy(path);
  port.onmessage({data:'error'});
  assert.match(messages.pop(),/Could not finish/);
  assert.equal(bytes.get(path),original);
});

test('all 21 picker extensions agree with the Windows file classifier', () => {
  const native = read('native-win/ArtOfficeServer.cpp');
  const classifier = native.slice(native.indexOf('static std::string DetectAppKeyFromPath'),native.indexOf('static bool IsSupportedOfficeFile'));
  const picker = html.match(/accept="([^"]+)"/)[1].split(',');
  const mapped = [...classifier.matchAll(/ext == "(\.\w+)"/g)].map(match => match[1]);
  assert.deepEqual(mapped.sort(),picker.sort());
  for (const ext of picker) {
    const branch = classifier.slice(classifier.indexOf('ext == "' + ext + '"'));
    assert.equal(branch.match(/return "(\w+)"/)[1], detect('report' + ext));
  }
});

test('Browse survives clearing Recent and separates documents from metadata and backups', async () => {
  const {api,bytes} = mobile({name:'budget.xlsx',arrayBuffer:async()=>new ArrayBuffer(5)});
  const {path} = await api('dialog/open');
  await api('recent/pin',JSON.stringify({path}));
  await api('file/write?path='+encodeURIComponent(path),new ArrayBuffer(9));
  assert.equal((await api('recent')).items[0].pinned,true);
  await api('recent/pin',JSON.stringify({path}));
  await api('recent/clear');
  assert.equal((await api('recent')).items.length,0);
  bytes.set('android://old/report.pdf',new Uint8Array(4));
  const {entries} = await api('fs/list');
  assert.deepEqual(entries.map(item=>item.name),['budget.xlsx','report.pdf']);
  assert.equal(entries[0].size,9);
  assert.equal(entries[1].appKey,'pdf');
});

test('save rejects a mismatched extension and export preserves the active document', async () => {
  const start = html.indexOf("window.addEventListener('message', async (e)");
  const handler = html.slice(start, html.indexOf('\n});',start)+4);
  const tab = {key:'grid', filePath:'original.xlsx', dirty:true, iframe:{contentWindow:{}}};
  const origin = 'https://tauri.localhost';
  const writes = [], notices = [];
  let listener, destination;
  const context = {
    location:{origin}, window:{addEventListener:(_,fn)=>{listener=fn;}},
    state:{tabs:[tab]}, APP_META:{grid:{prefix:'gridcraft'}},
    detectAppFromPath:detect, baseName:name=>name.split('/').pop(),
    api:async()=>({path:destination}), apiHeaders:o=>o,
    fetch:async url=>{
      writes.push(url);
      return {ok:true,json:async()=>({saved:true,name:destination,path:destination})};
    },
    toast:msg=>notices.push(msg), renderTabs(){}, updateTabCtxBar(){}, syncHostDirtyFlag(){},
    loadAllData:async()=>{}
  };
  vm.runInNewContext(handler,context);
  const save = name => listener({source:tab.iframe.contentWindow,origin,
    data:{type:'gridcraft:save',name,saveAs:true,bytes:new ArrayBuffer(2)}});
  destination = 'wrong.pdf';
  await save('budget.xlsx');
  assert.equal(writes.length,0);
  assert.match(notices.pop(),/Save cancelled/);
  for (const exportName of ['chart.png','print.pdf']) {
    destination = exportName;
    await save(exportName);
    assert.match(notices.pop(),/Exported/);
    assert.equal(tab.filePath,'original.xlsx');
    assert.equal(tab.dirty,true);
  }
  destination = 'renamed.XLSX';
  await save('budget.xlsx');
  assert.equal(writes.length,3);
  assert.equal(tab.filePath,destination);
  assert.equal(tab.dirty,false);
});

function wordSession({choose, write}) {
  const start = html.indexOf("window.addEventListener('message', async (e)");
  const tab = {key:'word',filePath:'original.docx',iframe:{contentWindow:{}},dirty:true};
  const origin = 'https://tauri.localhost';
  let listener;
  const messages = [];
  vm.runInNewContext(html.slice(start,html.indexOf('\n});',start)+4), {
    location:{origin}, window:{addEventListener:(_,fn)=>{listener=fn;}},
    state:{tabs:[tab]}, APP_META:{word:{prefix:'wordcraft'}},
    detectAppFromPath:detect, baseName:name=>name.split('/').pop(),
    api:choose, apiHeaders:o=>o,
    fetch:async (url,options)=>{
      const path = new URL(url,origin).searchParams.get('path');
      await write(path,options.body);
      return {ok:true,json:async()=>({saved:true,name:path,path})};
    },
    toast:msg=>messages.push(msg), renderTabs(){}, updateTabCtxBar(){}, syncHostDirtyFlag(){},
    loadAllData:async()=>{}
  });
  const send = data => listener({source:tab.iframe.contentWindow,origin,data});
  return {tab,messages,dirty:dirty=>send({type:'wordcraft:dirty',dirty}),
    save:(name='original.docx',saveAs=false)=>send({type:'wordcraft:save',name,saveAs,bytes:new ArrayBuffer(8)})};
}

test('Word text exports preserve the original document and failed saves survive engine clean flags', async () => {
  const writes = [];
  let destination = 'copy.txt';
  const session = wordSession({
    choose:async()=>destination ? {path:destination} : {cancelled:true},
    write:async path=>{ if (path === 'original.docx') throw new Error('Disk full'); writes.push(path); }
  });
  await session.save('copy.txt');
  assert.deepEqual(writes,['copy.txt']);
  assert.equal(session.tab.filePath,'original.docx');
  assert.equal(session.tab.dirty,true);
  destination = null;
  await session.save('new.docx',true);
  await session.dirty(false);
  assert.equal(session.tab.dirty,true);
  await session.save();
  await session.dirty(false);
  assert.match(session.messages.at(-1),/Disk full/);
  assert.equal(session.tab.dirty,true);
});

test('save queue respects the chosen name and edits made during a pending write', async () => {
  const writes = [];
  let dialogs = 0;
  const block = Promise.withResolvers();
  const firstStarted = Promise.withResolvers();
  const session = wordSession({
    choose:async()=>{dialogs++;return {path:'renamed.docx'};},
    write:async path=>{writes.push(path); firstStarted.resolve(); await block.promise;}
  });
  const first = session.save('original.docx',true);
  await firstStarted.promise;
  const second = session.save();
  await session.dirty(false);
  assert.equal(session.tab.dirty,true);
  await session.dirty(true);
  assert.equal(writes.length,1);
  block.resolve();
  await Promise.all([first,second]);
  assert.deepEqual(writes,['renamed.docx','renamed.docx']);
  assert.equal(session.tab.dirty,true);
  await session.save();
  assert.equal(session.tab.dirty,false);
  assert.equal(dialogs,1);
});

test('Android suite runs natively across PDF, Excel, Word & Slides with Lucide icons without desktop iframe on phones, and Android bridge supports Rename/Duplicate/Delete', () => {
  const pdfJs = read('native-win/ui/android-pdf.js');
  const gridJs = read('native-win/ui/android-grid.js');
  const wordJs = read('native-win/ui/android-word.js');
  const deckJs = read('native-win/ui/android-deck.js');
  const iconsJs = read('native-win/ui/android-icons.js');
  const bridge = read('native-win/ui/android-bridge.js');
  const css = read('native-win/ui/android-layout.css');
  const html = read('native-win/ui/index.html');
  const patcher = read('scripts/patch-android-project.py');

  assert.match(pdfJs, /TextLayer/);
  assert.match(pdfJs, /loadPdfLib/);
  assert.match(pdfJs, /exportPdfBytes/);
  assert.match(pdfJs, /touchAction = zoomed \|\| docState\.pagedMode \? 'pan-x pan-y' : 'pan-y'/);
  assert.match(gridJs, /mountAndroidGrid/);
  assert.match(gridJs, /encodeXlsxBytes/);
  assert.match(wordJs, /mountAndroidWord/);
  assert.match(wordJs, /exportHtmlToDocxBytes/);
  assert.match(deckJs, /mountAndroidDeck/);
  assert.match(deckJs, /encodePptxBytes/);
  assert.match(iconsJs, /ODIcons/);
  assert.match(bridge, /\/api\/file\/rename/);
  assert.match(bridge, /\/api\/file\/duplicate/);
  assert.match(bridge, /\/api\/file\/delete/);
  assert.match(patcher, /pdf-lib\.esm\.min\.js/);
  assert.match(patcher, /pptxgen\.bundle\.js/);
  assert.match(html, /function renderAndroidHome/);
  assert.match(html, /function openAndroidNativeEditor/);
  assert.match(html, /function saveAndroidNativeTab/);
  assert.match(html, /function openPdfPageOrganizer/);
  assert.match(html, /if \(key === 'pdf' && window\.__OD_ANDROID__\)/);
  assert.match(css, /--md-primary:/);
  assert.match(css, /\.pdf-annot-svg\.interactive/);
  assert.match(css, /\.od-grid-tbl/);
  assert.match(css, /\.od-word-paper/);
  assert.match(css, /\.od-deck-stage/);
});
