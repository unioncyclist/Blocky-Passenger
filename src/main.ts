import { initialLanguage, translate, type Lang, type MessageKey } from './i18n';
import { planPool } from './pool/plan';
import { BlockPreview } from './preview';
import {
  MAX_FILES,
  MAX_FILE_BYTES,
  POOL_SLOTS,
  type GeneratedPatch,
  type NormalizedSkin,
  type PatchSkinInput,
  type PoolPlan,
  type SkinInspection,
  type SkinIssue,
  type SkinIssueCode,
  type WorkerRequest,
  type WorkerResponse,
} from './types';

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

const root = document.documentElement;
const themeColor = byId<HTMLMetaElement>('themeColor');
const themeToggle = byId<HTMLButtonElement>('themeToggle');
const themeToggleLabel = byId<HTMLSpanElement>('themeToggleLabel');
const langToggle = byId<HTMLButtonElement>('langToggle');
const langLabel = byId<HTMLSpanElement>('langLabel');
const metaDescription = byId<HTMLMetaElement>('metaDescription');

const browseButton = byId<HTMLButtonElement>('browseButton');
const fileInput = byId<HTMLInputElement>('fileInput');
const uploadMessage = byId<HTMLDivElement>('uploadMessage');
const fileList = byId<HTMLUListElement>('fileList');
const queueCount = byId<HTMLParagraphElement>('queueCount');
const clearButton = byId<HTMLButtonElement>('clearButton');
const removeInvalidButton = byId<HTMLButtonElement>('removeInvalidButton');

const previewStage = byId<HTMLDivElement>('previewStage');
const previewCanvas = byId<HTMLCanvasElement>('previewCanvas');
const previewFallback = byId<HTMLCanvasElement>('previewFallback');
const previewNoWebgl = byId<HTMLParagraphElement>('previewNoWebgl');
const previewFront = byId<HTMLButtonElement>('previewFront');
const previewBack = byId<HTMLButtonElement>('previewBack');
const previewReset = byId<HTMLButtonElement>('previewReset');

const poolSummary = byId<HTMLParagraphElement>('poolSummary');
const poolNote = byId<HTMLParagraphElement>('poolNote');
const poolList = byId<HTMLUListElement>('poolList');
const poolTip = byId<HTMLParagraphElement>('poolTip');

const generateButton = byId<HTMLButtonElement>('generateButton');
const generateButtonLabel = byId<HTMLSpanElement>('generateButtonLabel');
const buildHint = byId<HTMLSpanElement>('buildHint');
const resultPanel = byId<HTMLDivElement>('resultPanel');
const resultTitle = byId<HTMLHeadingElement>('resultTitle');
const resultMeta = byId<HTMLParagraphElement>('resultMeta');
const downloadLink = byId<HTMLAnchorElement>('downloadLink');

let lang: Lang = initialLanguage();
let revision = 0;
let mutationSerial = 0;
let nextItemId = 1;
let activeDigest: string | null = null;
let reading = false;
let inspectionWorker: Worker | null = null;
let generateWorker: Worker | null = null;
let generating = false;
let invalidatedNotice = false;
let buildError: string | null = null;
let generated: { patch: GeneratedPatch; url: string } | null = null;
let uploadNotice: { key: MessageKey; params?: Record<string, string | number> } | null = null;
let selectionQueue: Promise<void> = Promise.resolve();
let requestSerial = 0;

interface FileItem {
  id: string;
  name: string;
  size: number;
  raw?: Uint8Array;
  pending: boolean;
  inspection?: SkinInspection;
  preIssue?: SkinIssue;
  readFailed?: boolean;
  duplicateOf?: string;
  thumbUrl?: string;
}

const items: FileItem[] = [];

interface UniqueSkin {
  item: FileItem;
  skin: NormalizedSkin;
}

interface DerivedState {
  unique: UniqueSkin[];
  invalid: FileItem[];
  duplicates: number;
  pending: boolean;
}

const ISSUE_KEYS: Record<SkinIssueCode, MessageKey> = {
  'not-png': 'issueNotPng',
  'animated-png': 'issueAnimatedPng',
  'unsupported-png': 'issueUnsupportedPng',
  'invalid-png': 'issueInvalidPng',
  dimensions: 'issueDimensions',
  'incomplete-arms': 'issueIncompleteArms',
  'transparent-base': 'issueTransparentBase',
  'file-too-large': 'issueTooLarge',
};

const preview = new BlockPreview(previewCanvas, previewFallback);
previewNoWebgl.hidden = true;

function t(
  langValue: Lang,
  key: MessageKey,
  params?: Record<string, string | number>,
): string {
  return translate(langValue, key, params);
}

function issueText(issue: SkinIssue): string {
  return t(lang, ISSUE_KEYS[issue.code], {
    width: issue.width ?? '?',
    height: issue.height ?? '?',
  });
}

function formatNumber(value: number, digits = 3): string {
  return new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(value);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kib = bytes / 1024;
  return `${formatNumber(kib, kib >= 100 ? 0 : 1)} KiB`;
}

function showUploadNotice(key: MessageKey, params?: Record<string, string | number>): void {
  uploadNotice = { key, params };
  uploadMessage.textContent = t(lang, key, params);
  uploadMessage.hidden = false;
}

function clearUploadNotice(): void {
  uploadNotice = null;
  uploadMessage.hidden = true;
  uploadMessage.textContent = '';
}

/* ----------------------------------------------------------------- theming -- */

function readStoredTheme(): 'light' | 'dark' | null {
  try {
    const value = localStorage.getItem('wu-theme');
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

function paintStoredTheme(value: string): void {
  try {
    localStorage.setItem('wu-theme', value);
  } catch {
    // Blocked storage still leaves the in-memory theme working.
  }
}

function applyTheme(mode: string, persist: boolean): void {
  const isDark = mode === 'dark';
  root.dataset.theme = isDark ? 'dark' : 'light';
  root.style.colorScheme = isDark ? 'dark' : 'light';
  themeColor.setAttribute('content', isDark ? '#141414' : '#f3f3f3');
  const action = isDark ? t(lang, 'themeToLight') : t(lang, 'themeToDark');
  themeToggle.setAttribute('aria-pressed', String(isDark));
  themeToggle.setAttribute('aria-label', action);
  themeToggle.setAttribute('title', action);
  themeToggleLabel.textContent = isDark
    ? t(lang, 'themeLightLabel')
    : t(lang, 'themeDarkLabel');
  if (persist) paintStoredTheme(root.dataset.theme);
}

themeToggle.addEventListener('click', () => {
  applyTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', true);
});

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
systemDark.addEventListener('change', (event) => {
  if (!readStoredTheme()) applyTheme(event.matches ? 'dark' : 'light', false);
});

/* --------------------------------------------------------------- language --- */

function applyLanguage(): void {
  root.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.title = t(lang, 'pageTitle');
  metaDescription.setAttribute('content', t(lang, 'metaDescription'));
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const key = node.dataset.i18n as MessageKey | undefined;
    if (key) node.textContent = t(lang, key);
  }
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n-aria-label]')) {
    const key = node.dataset.i18nAriaLabel as MessageKey | undefined;
    if (key) node.setAttribute('aria-label', t(lang, key));
  }
  langLabel.textContent = t(lang, 'langSwitch');
  langToggle.setAttribute('aria-label', t(lang, 'langSwitchAria'));
  applyTheme(root.dataset.theme === 'dark' ? 'dark' : 'light', false);
  buildError = null;
  if (uploadNotice) uploadMessage.textContent = t(lang, uploadNotice.key, uploadNotice.params);
  renderAll();
}

langToggle.addEventListener('click', () => {
  lang = lang === 'zh' ? 'en' : 'zh';
  try {
    localStorage.setItem('bp-lang', lang);
  } catch {
    // Preference storage is optional.
  }
  applyLanguage();
});

/* ------------------------------------------------------------ state helpers -- */

function beginMutation(): void {
  revision++;
  mutationSerial++;
  if (inspectionWorker) {
    inspectionWorker.terminate();
    inspectionWorker = null;
  }
  if (generateWorker) {
    generateWorker.terminate();
    generateWorker = null;
  }
  generating = false;
  invalidatedNotice = generated !== null;
  if (generated) {
    URL.revokeObjectURL(generated.url);
    generated = null;
  }
  buildError = null;
}

function deriveState(): DerivedState {
  const unique: UniqueSkin[] = [];
  const invalid: FileItem[] = [];
  const firstByDigest = new Map<string, FileItem>();
  let duplicates = 0;
  let pending = false;
  for (const item of items) item.duplicateOf = undefined;

  for (const item of items) {
    if (item.preIssue || item.readFailed) {
      invalid.push(item);
      continue;
    }
    if (!item.raw || item.pending || !item.inspection) {
      pending = true;
      continue;
    }
    if (!item.inspection.ok) {
      invalid.push(item);
      continue;
    }
    const first = firstByDigest.get(item.inspection.skin.digest);
    if (first) {
      item.duplicateOf = first.id;
      duplicates++;
    } else {
      firstByDigest.set(item.inspection.skin.digest, item);
      unique.push({ item, skin: item.inspection.skin });
    }
  }
  return { unique, invalid, duplicates, pending };
}

function atlasThumbnail(atlas: Uint8Array): string {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (!context) return '';
  const image = context.createImageData(64, 64);
  image.data.set(atlas);
  context.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}

/* -------------------------------------------------------------- file input -- */

function queueSelection(files: FileList | File[]): void {
  const snapshot = Array.from(files);
  if (!snapshot.length) return;
  selectionQueue = selectionQueue
    .then(() => addFiles(snapshot))
    .catch(() => {
      reading = false;
      showUploadNotice('inspectError');
      renderAll();
    });
}

async function addFiles(files: File[]): Promise<void> {
  if (items.length + files.length > MAX_FILES) {
    showUploadNotice('batchTooMany', { count: items.length + files.length });
    renderAll();
    return;
  }
  clearUploadNotice();
  const readEpoch = mutationSerial;
  reading = true;
  renderAll();
  const newItems = await Promise.all(
    files.map(async (file): Promise<FileItem> => {
      const base: FileItem = {
        id: `file-${nextItemId++}`,
        name: file.name || 'PNG',
        size: file.size,
        pending: false,
      };
      if (file.size > MAX_FILE_BYTES) return { ...base, preIssue: { code: 'file-too-large' } };
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        return { ...base, raw: bytes, pending: true };
      } catch {
        return { ...base, readFailed: true };
      }
    }),
  );
  if (mutationSerial !== readEpoch) {
    // The user cleared or changed the queue while these files were being read.
    // Do not resurrect a selection they already moved on from.
    reading = false;
    renderAll();
    return;
  }
  reading = false;
  if (items.length + newItems.length > MAX_FILES) {
    showUploadNotice('batchTooMany', { count: items.length + newItems.length });
    renderAll();
    return;
  }
  beginMutation();
  items.push(...newItems);
  runInspection();
}

function runInspection(): void {
  if (inspectionWorker) {
    inspectionWorker.terminate();
    inspectionWorker = null;
  }
  const files = items.filter(
    (item): item is FileItem & { raw: Uint8Array } => item.raw instanceof Uint8Array,
  );
  for (const item of files) {
    item.pending = true;
    item.inspection = undefined;
  }
  if (!files.length) {
    renderAll();
    return;
  }
  const requestId = `inspect-${revision}-${++requestSerial}`;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./workers/converter.worker.ts', import.meta.url), {
      type: 'module',
    });
  } catch {
    markInspectionFailure();
    return;
  }
  inspectionWorker = worker;
  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    if (inspectionWorker !== worker || event.data.requestId !== requestId) return;
    worker.terminate();
    inspectionWorker = null;
    if (event.data.type === 'error') {
      markInspectionFailure();
      return;
    }
    if (event.data.type !== 'inspected') return;
    const results = new Map(event.data.results.map((result) => [result.id, result.inspection]));
    for (const item of items) {
      if (!item.raw) continue;
      const inspection = results.get(item.id);
      if (inspection) {
        item.inspection = inspection;
        item.pending = false;
        if (inspection.ok) item.thumbUrl = atlasThumbnail(inspection.skin.atlas);
      } else {
        item.inspection = { ok: false, issue: { code: 'invalid-png' } };
        item.pending = false;
      }
    }
    renderAll();
  };
  worker.onerror = () => {
    if (inspectionWorker !== worker) return;
    worker.terminate();
    inspectionWorker = null;
    markInspectionFailure();
  };
  const request: WorkerRequest = {
    type: 'inspect',
    requestId,
    files: files.map((item) => ({ id: item.id, bytes: item.raw })),
  };
  worker.postMessage(request);
  renderAll();
}

function markInspectionFailure(): void {
  for (const item of items) {
    if (!item.raw) continue;
    if (item.pending || !item.inspection) {
      item.inspection = { ok: false, issue: { code: 'invalid-png' } };
    }
    item.pending = false;
  }
  showUploadNotice('inspectError');
  renderAll();
}

fileInput.addEventListener('change', () => {
  if (fileInput.files) queueSelection(fileInput.files);
  fileInput.value = '';
});

browseButton.addEventListener('click', () => fileInput.click());

browseButton.addEventListener('dragenter', (event) => {
  event.preventDefault();
  browseButton.classList.add('is-dragging');
});
browseButton.addEventListener('dragover', (event) => {
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  browseButton.classList.add('is-dragging');
});
browseButton.addEventListener('dragleave', (event) => {
  if (!browseButton.contains(event.relatedTarget as Node | null)) {
    browseButton.classList.remove('is-dragging');
  }
});
browseButton.addEventListener('drop', (event) => {
  event.preventDefault();
  event.stopPropagation();
  browseButton.classList.remove('is-dragging');
  if (event.dataTransfer?.files.length) queueSelection(event.dataTransfer.files);
});
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('drop', (event) => event.preventDefault());

clearButton.addEventListener('click', () => {
  if (!items.length) return;
  beginMutation();
  items.length = 0;
  activeDigest = null;
  clearUploadNotice();
  renderAll();
});

removeInvalidButton.addEventListener('click', () => {
  const state = deriveState();
  if (!state.invalid.length) return;
  const removeIds = new Set(state.invalid.map((item) => item.id));
  beginMutation();
  for (let i = items.length - 1; i >= 0; i--) {
    if (removeIds.has(items[i].id)) items.splice(i, 1);
  }
  runInspection();
});

function removeItem(id: string): void {
  const index = items.findIndex((item) => item.id === id);
  if (index < 0) return;
  beginMutation();
  items.splice(index, 1);
  runInspection();
}

/* -------------------------------------------------------------- rendering ---- */

function addStatus(parent: HTMLElement, text: string, className: string): void {
  const status = document.createElement('p');
  status.className = `file-status ${className}`;
  status.textContent = text;
  parent.append(status);
}

function renderFiles(state: DerivedState): void {
  const invalidIds = new Set(state.invalid.map((item) => item.id));
  clearButton.hidden = items.length === 0;
  removeInvalidButton.hidden = state.invalid.length === 0;

  if (!items.length) {
    queueCount.textContent = t(lang, 'uploadQueueEmpty');
    const empty = document.createElement('li');
    empty.className = 'queue-empty';
    empty.textContent = t(lang, 'uploadQueueEmpty');
    fileList.replaceChildren(empty);
    return;
  }
  queueCount.textContent =
    state.pending || reading
      ? t(lang, 'statusChecking')
      : t(lang, 'uploadQueueCount', {
          valid: state.unique.length,
          invalid: state.invalid.length,
          duplicates: state.duplicates,
        });

  const nodes: HTMLLIElement[] = [];
  for (const item of items) {
    const li = document.createElement('li');
    li.className = `file-item${invalidIds.has(item.id) ? ' is-invalid' : ''}`;
    const row = document.createElement('div');
    row.className = 'file-row';

    const valid = item.inspection?.ok ? item.inspection : null;
    let thumb: HTMLElement;
    if (valid && item.thumbUrl) {
      const image = document.createElement('img');
      image.className = 'file-thumb';
      image.src = item.thumbUrl;
      image.alt = '';
      image.width = 42;
      image.height = 42;
      thumb = image;
    } else {
      const placeholder = document.createElement('span');
      placeholder.className = 'file-thumb';
      placeholder.setAttribute('aria-hidden', 'true');
      placeholder.textContent = 'PNG';
      thumb = placeholder;
    }

    const info = document.createElement('div');
    info.className = 'file-info';
    const name = document.createElement('p');
    name.className = 'file-name';
    name.textContent = item.name;
    const meta = document.createElement('p');
    meta.className = 'file-meta';
    meta.textContent = formatBytes(item.size);
    info.append(name, meta);

    if (item.preIssue) {
      addStatus(info, issueText(item.preIssue), 'is-error');
    } else if (item.readFailed) {
      addStatus(info, t(lang, 'issueRead', { name: item.name }), 'is-error');
    } else if (!item.inspection || item.pending) {
      addStatus(info, t(lang, 'statusChecking'), 'is-pending');
    } else if (!item.inspection.ok) {
      addStatus(info, issueText(item.inspection.issue), 'is-error');
    } else {
      const skin = item.inspection.skin;
      addStatus(info, t(lang, 'statusReady'), 'is-ready');
      if (skin.upgradedLegacy) addStatus(info, t(lang, 'statusLegacy'), 'is-ready');
      if (skin.profile === 'slim64') addStatus(info, t(lang, 'statusSlim'), 'is-warning');
      if (skin.ignoredOutsideBase) {
        addStatus(info, t(lang, 'statusOverlay'), 'is-warning');
      }
      if (item.duplicateOf) {
        const original = items.find((candidate) => candidate.id === item.duplicateOf);
        addStatus(
          info,
          t(lang, 'statusDuplicate', { name: original?.name ?? '?' }),
          'is-warning',
        );
      }
    }

    const remove = document.createElement('button');
    remove.className = 'icon-btn file-remove';
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', t(lang, 'uploadRemove', { name: item.name }));
    remove.addEventListener('click', () => removeItem(item.id));
    row.append(thumb, info, remove);
    li.append(row);
    nodes.push(li);
  }
  fileList.replaceChildren(...nodes);
}

function makePoolThumb(item: FileItem): HTMLImageElement {
  const image = document.createElement('img');
  image.className = 'pool-thumb';
  image.src = item.thumbUrl ?? '';
  image.alt = '';
  image.width = 40;
  image.height = 40;
  return image;
}

function renderPool(state: DerivedState): void {
  if (!state.unique.length) {
    activeDigest = null;
    poolSummary.textContent = t(lang, 'poolEmpty');
    poolNote.hidden = true;
    poolList.replaceChildren();
    poolTip.hidden = true;
    renderPreview(state);
    return;
  }
  const plan: PoolPlan = planPool(
    state.unique.map(({ item, skin }) => ({ id: item.id, digest: skin.digest })),
  );
  if (!activeDigest || !state.unique.some(({ skin }) => skin.digest === activeDigest)) {
    activeDigest = state.unique[0].skin.digest;
  }
  poolSummary.textContent =
    state.unique.length === 1
      ? t(lang, 'poolSingle')
      : t(lang, 'poolSummary', { appearances: state.unique.length });
  const uneven = state.unique.length > 1 && POOL_SLOTS % state.unique.length !== 0;
  poolNote.hidden = !uneven;
  if (uneven) poolNote.textContent = t(lang, 'poolUneven', { appearances: state.unique.length });
  poolTip.hidden = false;

  const nodes: HTMLLIElement[] = [];
  for (const planItem of plan.items) {
    const match = state.unique.find(({ skin }) => skin.digest === planItem.digest);
    if (!match) throw new Error('Pool allocation refers to an unknown appearance');
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pool-item';
    button.dataset.digest = planItem.digest;
    button.setAttribute('aria-pressed', String(activeDigest === planItem.digest));
    button.setAttribute('aria-label', `${match.item.name}, ${t(lang, 'poolProbability', { value: formatNumber(planItem.probability * 100) })}`);
    const copy = document.createElement('span');
    copy.className = 'pool-copy';
    const name = document.createElement('span');
    name.className = 'pool-name';
    name.textContent = match.item.name;
    const slots = document.createElement('span');
    slots.className = 'pool-slots';
    slots.textContent = t(lang, 'poolSlots', { count: planItem.slotCount });
    copy.append(name, slots);
    const probability = document.createElement('strong');
    probability.className = 'pool-prob';
    probability.textContent = t(lang, 'poolProbability', {
      value: formatNumber(planItem.probability * 100),
    });
    button.append(makePoolThumb(match.item), copy, probability);
    button.addEventListener('click', () => {
      activeDigest = planItem.digest;
      for (const other of poolList.querySelectorAll<HTMLButtonElement>('.pool-item')) {
        other.setAttribute('aria-pressed', String(other.dataset.digest === activeDigest));
      }
      renderPreview(state);
    });
    li.append(button);
    nodes.push(li);
  }
  poolList.replaceChildren(...nodes);
  renderPreview(state);
}

function renderPreview(state: DerivedState): void {
  const match = activeDigest
    ? state.unique.find(({ skin }) => skin.digest === activeDigest)
    : undefined;
  if (!match) {
    previewStage.dataset.empty = 'true';
    preview.clear();
    previewNoWebgl.hidden = true;
    return;
  }
  previewStage.dataset.empty = 'false';
  preview.setSkin(match.skin.atlas);
  previewNoWebgl.hidden = preview.webglAvailable;
}

function canGenerate(state: DerivedState): boolean {
  return (
    !reading &&
    !generating &&
    !generated &&
    !state.pending &&
    state.invalid.length === 0 &&
    state.unique.length >= 1
  );
}

function renderBuild(state: DerivedState): void {
  generateButton.disabled = !canGenerate(state);
  generateButton.classList.toggle('is-busy', generating);
  generateButtonLabel.textContent = generating
    ? t(lang, 'generateBusy')
    : t(lang, 'generateButton');
  buildHint.classList.toggle('is-error', Boolean(buildError));
  if (buildError) {
    buildHint.textContent = buildError;
  } else if (reading || state.pending) {
    buildHint.textContent = t(lang, 'generateBlockedPending');
  } else if (state.invalid.length > 0) {
    buildHint.textContent = t(lang, 'generateBlockedInvalid');
  } else if (!state.unique.length) {
    buildHint.textContent = t(lang, 'generateBlockedEmpty');
  } else if (invalidatedNotice) {
    buildHint.textContent = t(lang, 'generateChanged');
  } else {
    buildHint.textContent = '';
  }

  resultPanel.hidden = !generated;
  if (generated) {
    resultTitle.textContent = t(lang, 'generateReady', { filename: generated.patch.filename });
    resultMeta.textContent = t(lang, 'generateMeta', {
      size: formatNumber(generated.patch.bytes.length / (1024 * 1024), 2),
      appearances: generated.patch.appearanceCount,
    });
    downloadLink.href = generated.url;
    downloadLink.download = generated.patch.filename;
  } else {
    resultTitle.textContent = '';
    resultMeta.textContent = '';
    downloadLink.removeAttribute('href');
    downloadLink.removeAttribute('download');
  }
}

function renderAll(): void {
  const state = deriveState();
  renderFiles(state);
  renderPool(state);
  renderBuild(state);
}

/* -------------------------------------------------------------- generation -- */

generateButton.addEventListener('click', () => {
  if (generating) return;
  const state = deriveState();
  if (!canGenerate(state)) return;
  const requestId = `generate-${revision}-${++requestSerial}`;
  const generationRevision = revision;
  const skins: PatchSkinInput[] = state.unique.map(({ item, skin }) => ({
    id: item.id,
    digest: skin.digest,
    atlas: skin.atlas,
  }));
  let worker: Worker;
  try {
    worker = new Worker(new URL('./workers/converter.worker.ts', import.meta.url), {
      type: 'module',
    });
  } catch {
    buildError = t(lang, 'generateError', { message: 'Worker unavailable' });
    renderAll();
    return;
  }
  generateWorker = worker;
  generating = true;
  invalidatedNotice = false;
  buildError = null;
  const fail = (message: string) => {
    if (generateWorker !== worker || revision !== generationRevision) return;
    worker.terminate();
    generateWorker = null;
    generating = false;
    buildError = t(lang, 'generateError', { message });
    renderAll();
  };
  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    if (
      generateWorker !== worker ||
      generationRevision !== revision ||
      event.data.requestId !== requestId
    ) {
      return;
    }
    worker.terminate();
    generateWorker = null;
    generating = false;
    if (event.data.type !== 'generated') {
      buildError = t(lang, 'generateError', {
        message: event.data.type === 'error' ? event.data.message : 'Unexpected worker reply',
      });
      renderAll();
      return;
    }
    const patch = event.data.patch;
    const blob = new Blob([new Uint8Array(patch.bytes)], {
      type: 'application/octet-stream',
    });
    generated = { patch, url: URL.createObjectURL(blob) };
    buildError = null;
    invalidatedNotice = false;
    renderAll();
  };
  worker.onerror = () => fail('Worker error');
  const request: WorkerRequest = { type: 'generate', requestId, skins };
  worker.postMessage(request);
  renderAll();
});

previewFront.addEventListener('click', () => preview.front());
previewBack.addEventListener('click', () => preview.back());
previewReset.addEventListener('click', () => preview.front());

window.addEventListener('beforeunload', () => {
  inspectionWorker?.terminate();
  generateWorker?.terminate();
  preview.dispose();
  if (generated) URL.revokeObjectURL(generated.url);
});

/* ------------------------------------------------------------------ start -- */

applyLanguage();
