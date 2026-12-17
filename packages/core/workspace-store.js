// ArtOffice Core — Settings, Recent/Pinned/Frequent Files & Offline Templates
import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, ensurePrivateDirSync } from './file-safety.js';

export const DEFAULT_SETTINGS = {
  theme: 'light',
  autosaveEnabled: true,
  autosaveIntervalSec: 15,
  defaultSaveDir: '',
  backupDir: '',
  autoUpdateCheck: true,
  updateChannel: 'stable',
  spellcheckEnabled: true,
  preferNativeCraftEngine: false,
  telemetryEnabled: false, // Strict privacy default
  cloudBackup: {
    enabled: false,
    provider: 'none',
    endpoint: '',
    quotaBytes: 500 * 1024 * 1024,
    encryptBeforeUpload: true
  }
};

export const BUILTIN_TEMPLATES = [
  {
    id: 'word-blank',
    moduleType: 'word',
    name: 'Blank Document',
    category: 'General',
    description: 'Clean Letter/A4 document ready for writing.',
    payload: {
      title: 'Untitled Document',
      pageSize: 'Letter',
      orientation: 'portrait',
      margins: { top: 72, right: 72, bottom: 72, left: 72 },
      headerText: '',
      footerText: '',
      showPageNumbers: false,
      html: '<p></p>'
    }
  },
  {
    id: 'word-business-report',
    moduleType: 'word',
    name: 'Executive Report',
    category: 'Business',
    description: 'Structured quarterly or project status report with summary table.',
    payload: {
      title: 'Quarterly Business Report',
      pageSize: 'Letter',
      orientation: 'portrait',
      margins: { top: 72, right: 72, bottom: 72, left: 72 },
      headerText: 'Executive Summary Report',
      footerText: 'Confidential — Internal Distribution',
      showPageNumbers: true,
      html: '<h1>Quarterly Business Report</h1><p><strong>Prepared by:</strong> Operations Team &nbsp;|&nbsp; <strong>Date:</strong> 2026</p><h2>1. Executive Summary</h2><p>Summarize primary milestones, operational KPIs, and strategic decisions for the current review period.</p><h2>2. Key Metrics</h2><table><thead><tr><th>Metric</th><th>Target</th><th>Actual</th><th>Status</th></tr></thead><tbody><tr><td>Customer Retention</td><td>95%</td><td>96.4%</td><td>On Track</td></tr><tr><td>Operating Margin</td><td>22%</td><td>23.1%</td><td>Exceeded</td></tr><tr><td>Support SLA</td><td>99.0%</td><td>99.3%</td><td>On Track</td></tr></tbody></table><h2>3. Next Quarter Priorities</h2><ul><li>Expand product compatibility testing across enterprise file formats.</li><li>Deliver quarterly reliability and performance audit.</li><li>Finalize local backup verification workflow.</li></ul>'
    }
  },
  {
    id: 'word-resume',
    moduleType: 'word',
    name: 'Professional Resume',
    category: 'Personal',
    description: 'Clean, ATS-friendly single-column resume layout.',
    payload: {
      title: 'Resume',
      pageSize: 'Letter',
      orientation: 'portrait',
      margins: { top: 54, right: 64, bottom: 54, left: 64 },
      headerText: '',
      footerText: '',
      showPageNumbers: false,
      html: '<h1>Alex Morgan</h1><p>Senior Product Engineer &bull; alex@example.org &bull; Seattle, WA</p><h2>Professional Summary</h2><p>Results-driven engineer with 8+ years designing fast, accessible, local-first desktop and web software.</p><h2>Experience</h2><p><strong>Principal Engineer — Horizon Systems (2022–Present)</strong></p><ul><li>Led architecture of cross-platform document processing pipeline serving 250k active users.</li><li>Reduced application startup time by 45% through modular lazy loading.</li></ul><h2>Education</h2><p>B.S. in Computer Science — State University</p>'
    }
  },
  {
    id: 'grid-blank',
    moduleType: 'grid',
    name: 'Blank Workbook',
    category: 'General',
    description: 'Fresh multi-sheet workbook with formula bar and charts.',
    payload: {
      title: 'Untitled Workbook',
      activeSheet: 0,
      sheets: [
        { name: 'Sheet1', cells: {}, merges: [], freezeRows: 0, freezeCols: 0, conditionalFormats: [], validations: [], charts: [] }
      ]
    }
  },
  {
    id: 'grid-budget',
    moduleType: 'grid',
    name: 'Monthly Budget Tracker',
    category: 'Finance',
    description: 'Pre-wired SUM, AVERAGE, MIN, MAX, and IF status formulas.',
    payload: {
      title: 'Monthly Budget Tracker',
      activeSheet: 0,
      sheets: [
        {
          name: 'Budget',
          freezeRows: 1,
          freezeCols: 0,
          merges: [],
          conditionalFormats: [{ range: 'E2:E6', type: 'contains', value: 'Over', bg: '#fbe9eb', color: '#b82832' }],
          validations: [],
          charts: [{ id: 'c1', type: 'bar', title: 'Planned vs Actual', labelRange: 'A2:A6', valueRange: 'C2:C6' }],
          cells: {
            A1: { v: 'Category', bold: true, bg: '#eef1f6' },
            B1: { v: 'Planned', bold: true, bg: '#eef1f6' },
            C1: { v: 'Actual', bold: true, bg: '#eef1f6' },
            D1: { v: 'Variance', bold: true, bg: '#eef1f6' },
            E1: { v: 'Status', bold: true, bg: '#eef1f6' },
            A2: { v: 'Infrastructure' }, B2: { v: 1200 }, C2: { v: 1150 }, D2: { f: '=B2-C2' }, E2: { f: '=IF(C2>B2,"Over","OK")' },
            A3: { v: 'Software Tools' }, B3: { v: 450 }, C3: { v: 420 }, D3: { f: '=B3-C3' }, E3: { f: '=IF(C3>B3,"Over","OK")' },
            A4: { v: 'Office Supplies' }, B4: { v: 300 }, C4: { v: 340 }, D4: { f: '=B4-C4' }, E4: { f: '=IF(C4>B4,"Over","OK")' },
            A5: { v: 'Travel' }, B5: { v: 800 }, C5: { v: 620 }, D5: { f: '=B5-C5' }, E5: { f: '=IF(C5>B5,"Over","OK")' },
            A6: { v: 'Training' }, B6: { v: 500 }, C6: { v: 500 }, D6: { f: '=B6-C6' }, E6: { f: '=IF(C6>B6,"Over","OK")' },
            A8: { v: 'Total', bold: true }, B8: { f: '=SUM(B2:B6)', bold: true }, C8: { f: '=SUM(C2:C6)', bold: true }, D8: { f: '=SUM(D2:D6)', bold: true },
            A9: { v: 'Average', bold: true }, B9: { f: '=AVERAGE(B2:B6)' }, C9: { f: '=AVERAGE(C2:C6)' },
            A10: { v: 'Highest Spend', bold: true }, C10: { f: '=MAX(C2:C6)' },
            A11: { v: 'Item Count', bold: true }, C11: { f: '=COUNT(C2:C6)' }
          }
        }
      ]
    }
  },
  {
    id: 'deck-blank',
    moduleType: 'deck',
    name: 'Blank Presentation',
    category: 'General',
    description: '16:9 clean presentation ready for slides, shapes, and charts.',
    payload: {
      title: 'Untitled Presentation',
      theme: 'corporate-light',
      slides: [
        {
          id: 's1',
          layout: 'title',
          background: '#ffffff',
          transition: 'none',
          notes: 'Welcome everyone to the presentation.',
          elements: [
            { id: 'e1', type: 'text', x: 80, y: 150, w: 800, h: 90, text: 'Presentation Title', fontSize: 44, bold: true, color: '#141923', align: 'left' },
            { id: 'e2', type: 'text', x: 80, y: 255, w: 680, h: 50, text: 'Subtitle or presenter name', fontSize: 20, bold: false, color: '#4a5568', align: 'left' }
          ]
        }
      ]
    }
  },
  {
    id: 'deck-pitch',
    moduleType: 'deck',
    name: 'Project Proposal Deck',
    category: 'Business',
    description: '3-slide executive briefing with agenda, key metrics, and roadmap.',
    payload: {
      title: 'Project Proposal',
      theme: 'slate-executive',
      slides: [
        {
          id: 's1',
          layout: 'title',
          background: '#141923',
          transition: 'fade',
          notes: 'Introduce the project scope and primary business goals.',
          elements: [
            { id: 'e1', type: 'text', x: 70, y: 165, w: 820, h: 80, text: 'Q3 Operational Modernization', fontSize: 42, bold: true, color: '#ffffff', align: 'left' },
            { id: 'e2', type: 'text', x: 70, y: 260, w: 720, h: 48, text: 'Executive Proposal & Delivery Plan', fontSize: 20, color: '#b4bfd1', align: 'left' }
          ]
        },
        {
          id: 's2',
          layout: 'content',
          background: '#ffffff',
          transition: 'slide',
          notes: 'Walk through the three core objectives.',
          elements: [
            { id: 'e3', type: 'text', x: 60, y: 40, w: 840, h: 55, text: 'Core Objectives', fontSize: 32, bold: true, color: '#141923', align: 'left' },
            { id: 'e4', type: 'shape', shape: 'rect', x: 60, y: 125, w: 260, h: 240, fill: '#e8f0fe', stroke: '#1d5fd6', text: '1. Speed\nSub-second startup and instant local saves.', color: '#141923', fontSize: 16 },
            { id: 'e5', type: 'shape', shape: 'rect', x: 350, y: 125, w: 260, h: 240, fill: '#e6f4ed', stroke: '#157a4b', text: '2. Privacy\n100% local-first with zero mandatory cloud.', color: '#141923', fontSize: 16 },
            { id: 'e6', type: 'shape', shape: 'rect', x: 640, y: 125, w: 260, h: 240, fill: '#fcece6', stroke: '#c94a1e', text: '3. Compatibility\nReliable DOCX, XLSX, PPTX & PDF round-trip.', color: '#141923', fontSize: 16 }
          ]
        },
        {
          id: 's3',
          layout: 'content',
          background: '#ffffff',
          transition: 'fade',
          notes: 'Review quarterly growth chart.',
          elements: [
            { id: 'e7', type: 'text', x: 60, y: 40, w: 840, h: 55, text: 'Adoption Forecast', fontSize: 32, bold: true, color: '#141923', align: 'left' },
            { id: 'e8', type: 'chart', x: 80, y: 120, w: 780, h: 330, title: 'Active Teams by Quarter', labels: ['Q1', 'Q2', 'Q3', 'Q4'], values: [42, 78, 125, 190], color: '#1d5fd6' }
          ]
        }
      ]
    }
  }
];

export class WorkspaceStore {
  constructor(baseDataDir) {
    this.baseDir = baseDataDir;
    ensurePrivateDirSync(this.baseDir);
    this.settingsPath = path.join(this.baseDir, 'settings.json');
    this.recentPath = path.join(this.baseDir, 'recent.json');
  }

  async getSettings() {
    try {
      const parsed = JSON.parse(await fs.readFile(this.settingsPath, 'utf8'));
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        cloudBackup: { ...DEFAULT_SETTINGS.cloudBackup, ...(parsed.cloudBackup || {}) }
      };
    } catch {
      return { ...DEFAULT_SETTINGS, cloudBackup: { ...DEFAULT_SETTINGS.cloudBackup } };
    }
  }

  async updateSettings(patch) {
    const current = await this.getSettings();
    const next = {
      ...current,
      ...patch,
      cloudBackup: { ...current.cloudBackup, ...(patch.cloudBackup || {}) }
    };
    await atomicWriteFile(this.settingsPath, JSON.stringify(next, null, 2), { mode: 0o600 });
    return next;
  }

  async getRecentFiles() {
    try {
      const list = JSON.parse(await fs.readFile(this.recentPath, 'utf8'));
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  async recordRecentFile({ filePath, title, moduleType, bytes = 0 }) {
    const list = await this.getRecentFiles();
    const resolved = path.resolve(filePath);
    const existing = list.find(i => i.filePath === resolved);
    const now = new Date().toISOString();
    const entry = {
      filePath: resolved,
      title: title || path.basename(resolved),
      moduleType,
      bytes,
      pinned: existing ? Boolean(existing.pinned) : false,
      openCount: (existing?.openCount || 0) + 1,
      lastOpenedAt: now
    };
    const filtered = list.filter(i => i.filePath !== resolved);
    filtered.unshift(entry);
    const capped = filtered.slice(0, 100);
    await atomicWriteFile(this.recentPath, JSON.stringify(capped, null, 2), { mode: 0o600 });
    return entry;
  }

  async togglePin(filePath) {
    const list = await this.getRecentFiles();
    const resolved = path.resolve(filePath);
    const item = list.find(i => i.filePath === resolved);
    if (!item) return null;
    item.pinned = !item.pinned;
    await atomicWriteFile(this.recentPath, JSON.stringify(list, null, 2), { mode: 0o600 });
    return item;
  }

  async removeRecent(filePath) {
    const list = await this.getRecentFiles();
    const resolved = path.resolve(filePath);
    const filtered = list.filter(i => i.filePath !== resolved);
    await atomicWriteFile(this.recentPath, JSON.stringify(filtered, null, 2), { mode: 0o600 });
    return filtered;
  }
}
