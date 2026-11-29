// État de l'application (Zustand) : projet ouvert, historique annuler/rétablir,
// sauvegarde automatique et état de l'interface.

import { create } from 'zustand';
import { colorFor, uid } from '../shared/ids';
import { defaultMode, isMassUnit, MODE_PARAMS, measureMode, TOOL_MODES } from '../shared/quantities';
import type {
  CctpArticle,
  CctpLot,
  DpgfLine,
  EditableState,
  Layer,
  LibraryObject,
  Lot,
  Measure,
  MeasureMode,
  MeasureParams,
  PlanPage,
  ProjectSettings,
  ProjectState,
  ToolId,
} from '../shared/types';
import { api } from './api';

export type Tool = 'select' | 'pan' | 'scale' | ToolId;

type Data = Omit<ProjectState, 'documents'>;
type Snapshot = Pick<Data, 'pages' | 'lots' | 'lines' | 'layers' | 'measures' | 'cctp' | 'cctpLots' | 'settings' | 'project'>;

/** Disposition d'une fenêtre : figée dans l'interface, libérée (flottante),
 *  détachée dans une fenêtre séparée (autre écran) ou masquée. */
export type PanelMode = 'fige' | 'libre' | 'fenetre' | 'masque';
export type PanelId = 'dpgf' | 'plans';
export const PANEL_MODE_LABELS: Record<PanelMode, string> = {
  fige: 'Figée dans l’interface',
  libre: 'Libérée (fenêtre flottante)',
  fenetre: 'Fenêtre séparée (autre écran)',
  masque: 'Masquée',
};

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'erreur' | 'ok';
}

interface UiState {
  tool: Tool;
  currentPageId: string | null;
  activeArticleId: string | null;
  activeLayerId: string | null;
  selectedMeasureId: string | null;
  highlightArticleId: string | null;
  snap: boolean;
  showQuantities: boolean;
  showLegend: boolean;
  /** Ajout d'un trou à la surface sélectionnée */
  holeMode: boolean;
  dialog: null | { type: string; payload?: unknown };
  /** Demande de recadrage du plan (incrémentée) */
  fitRequest: number;
  zoomRequest: { factor: number; n: number };
  /** Mode de mesure retenu pour chaque outil (choix de l'utilisateur) */
  drawModes: Record<ToolId, MeasureMode>;
  /** Extensions appliquées aux prochaines mesures */
  drawParams: MeasureParams;
  /** Objet de bibliothèque en cours d'utilisation */
  activeObjectId: string | null;
}

interface AppState extends UiState {
  data: Data | null;
  documents: ProjectState['documents'];
  past: Snapshot[];
  future: Snapshot[];
  saving: 'idle' | 'pending' | 'saving' | 'error';
  savedAt: string | null;
  toasts: Toast[];
  library: LibraryObject[];
  panels: Record<PanelId, PanelMode>;

  open(id: string): Promise<void>;
  close(): void;
  setUi(p: Partial<UiState>): void;
  toast(text: string, kind?: Toast['kind']): void;
  /** Modification avec historique (annulable) */
  commit(fn: (d: Data) => Partial<Data>, opts?: { history?: boolean }): void;
  undo(): void;
  redo(): void;

  addDocument(doc: ProjectState['documents'][number], pages: PlanPage[]): void;
  removeDocument(docId: string): Promise<void>;
  addMeasure(m: Omit<Measure, 'id' | 'createdAt' | 'layerId'> & { layerId?: string }): string | null;
  updateMeasure(id: string, patch: Partial<Measure>): void;
  deleteMeasure(id: string): void;
  updatePage(id: string, patch: Partial<PlanPage>): void;
  updateLine(id: string, patch: Partial<DpgfLine>): void;
  addLine(lotId: string, afterId: string | null, line?: Partial<DpgfLine>): string;
  deleteLine(id: string): void;
  addLot(code: string, name: string): string;
  updateLot(id: string, patch: Partial<Lot>): void;
  setSettings(patch: Partial<ProjectSettings>): void;
  setProjectInfo(patch: Partial<Data['project']>): void;
  addLayer(name: string): void;
  updateLayer(id: string, patch: Partial<Layer>): void;
  deleteLayer(id: string): void;
  replaceDpgf(lots: Lot[], lines: DpgfLine[], mode: 'remplacer' | 'ajouter'): { relinked: number; orphans: number };
  setCctp(lots: CctpLot[], articles: CctpArticle[]): void;
  generateDpgfFromCctp(): number;
  selectArticle(id: string | null): void;
  /** Mode, extensions et objet à enregistrer sur une nouvelle mesure de l'outil */
  newMeasureFields(tool: ToolId): Pick<Measure, 'mode' | 'params' | 'objectId' | 'objectName'>;
  duplicateMeasure(id: string, articleId: string): void;
  setDrawMode(tool: ToolId, mode: MeasureMode): void;
  setDrawParam(k: keyof MeasureParams, v: number | null): void;
  applyObject(id: string | null): void;
  loadLibrary(): Promise<void>;
  saveLibraryObject(o: LibraryObject): void;
  deleteLibraryObject(id: string): void;
  replaceLibrary(list: LibraryObject[]): void;
  setPanel(id: PanelId, mode: PanelMode): void;
}

const PANEL_KEY = 'metreplan:fenetres';
const loadPanels = (): Record<PanelId, PanelMode> => {
  const def: Record<PanelId, PanelMode> = { dpgf: 'fige', plans: 'fige' };
  try {
    const v = JSON.parse(localStorageSafe.get(PANEL_KEY) ?? '{}') as Partial<Record<PanelId, PanelMode>>;
    // Une fenêtre séparée ne peut pas être rouverte sans action de l'utilisateur
    for (const k of ['dpgf', 'plans'] as PanelId[]) if (v[k] && v[k] !== 'fenetre' && v[k] in PANEL_MODE_LABELS) def[k] = v[k]!;
  } catch {
    /* valeur illisible */
  }
  return def;
};

/** Ne garde que les extensions utiles au couple outil / mode (et coef., chute, ratio). */
export function cleanParams(tool: ToolId, mode: MeasureMode, p: MeasureParams): MeasureParams {
  const keep = new Set<keyof MeasureParams>([...MODE_PARAMS[tool][mode], 'coef', 'chute', 'ratio']);
  const out: MeasureParams = {};
  for (const k of Object.keys(p) as (keyof MeasureParams)[]) if (keep.has(k) && typeof p[k] === 'number' && Number.isFinite(p[k])) out[k] = p[k];
  return out;
}

const snapshot = (d: Data): Snapshot => ({
  pages: d.pages,
  lots: d.lots,
  lines: d.lines,
  layers: d.layers,
  measures: d.measures,
  cctp: d.cctp,
  cctpLots: d.cctpLots,
  settings: d.settings,
  project: d.project,
});

const toEditable = (d: Data): EditableState => ({
  project: { name: d.project.name, address: d.project.address, phase: d.project.phase },
  settings: d.settings,
  pages: d.pages,
  lots: d.lots,
  lines: d.lines,
  layers: d.layers,
  measures: d.measures,
  cctpLots: d.cctpLots,
  cctp: d.cctp,
});

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let toastId = 0;

const initialUi: UiState = {
  tool: 'select',
  currentPageId: null,
  activeArticleId: null,
  activeLayerId: null,
  selectedMeasureId: null,
  highlightArticleId: null,
  snap: true,
  showQuantities: true,
  showLegend: true,
  holeMode: false,
  dialog: null,
  fitRequest: 0,
  zoomRequest: { factor: 1, n: 0 },
  drawModes: { E1: 'longueur', E2: 'surface', E3: 'longueur', E4: 'nombre' },
  drawParams: {},
  activeObjectId: null,
};

let librarySave: ReturnType<typeof setTimeout> | null = null;

export const useApp = create<AppState>((set, get) => {
  const scheduleSave = () => {
    set({ saving: 'pending' });
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      const d = get().data;
      if (!d) return;
      set({ saving: 'saving' });
      try {
        const r = await api.saveState(d.project.id, toEditable(d));
        set({ saving: 'idle', savedAt: r.savedAt });
      } catch (e) {
        set({ saving: 'error' });
        get().toast(`Échec de l’enregistrement : ${(e as Error).message}`, 'erreur');
      }
    }, 700);
  };

  const commit: AppState['commit'] = (fn, opts = { history: true }) => {
    const d = get().data;
    if (!d) return;
    const patch = fn(d);
    const next = { ...d, ...patch };
    set((s) => ({
      data: next,
      past: opts.history === false ? s.past : [...s.past.slice(-99), snapshot(d)],
      future: opts.history === false ? s.future : [],
    }));
    scheduleSave();
  };

  return {
    ...initialUi,
    data: null,
    documents: [],
    past: [],
    future: [],
    saving: 'idle',
    savedAt: null,
    toasts: [],
    library: [],
    panels: loadPanels(),

    async open(id) {
      const s = await api.getProject(id);
      const { documents, ...data } = s;
      // Mesures antérieures au choix du mode : le mode déduit de leur article devient explicite
      const lines = new Map(data.lines.map((l) => [l.id, l]));
      data.measures = data.measures.map((m) => (m.mode ? m : { ...m, mode: measureMode(m, lines.get(m.articleId)) }));
      if (!get().library.length) get().loadLibrary().catch(() => undefined);
      const firstPage = [...data.pages].sort((a, b) => a.order - b.order)[0];
      set({
        ...initialUi,
        drawModes: get().drawModes,
        drawParams: get().drawParams,
        data,
        documents,
        past: [],
        future: [],
        savedAt: s.project.updatedAt,
        currentPageId: firstPage?.id ?? null,
        activeLayerId: data.layers[0]?.id ?? null,
      });
      localStorageSafe.set('metreplan:dernier-projet', id);
    },
    close() {
      set({ ...initialUi, data: null, documents: [], past: [], future: [] });
    },
    setUi(p) {
      set(p);
    },
    toast(text, kind = 'info') {
      const id = ++toastId;
      set((s) => ({ toasts: [...s.toasts, { id, text, kind }] }));
      setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'erreur' ? 7000 : 3500);
    },
    commit,
    undo() {
      const { past, data } = get();
      if (!past.length || !data) return;
      const prev = past[past.length - 1];
      set((s) => ({ data: { ...data, ...prev }, past: s.past.slice(0, -1), future: [snapshot(data), ...s.future] }));
      const sel = get().selectedMeasureId;
      if (sel && !prev.measures.some((m) => m.id === sel)) set({ selectedMeasureId: null });
      scheduleSave();
    },
    redo() {
      const { future, data } = get();
      if (!future.length || !data) return;
      const next = future[0];
      set((s) => ({ data: { ...data, ...next }, future: s.future.slice(1), past: [...s.past, snapshot(data)] }));
      scheduleSave();
    },

    addDocument(doc, pages) {
      set((s) => ({ documents: [...s.documents, doc] }));
      if (pages.length) {
        commit((d) => ({ pages: [...d.pages, ...pages] }), { history: false });
        if (!get().currentPageId) set({ currentPageId: pages[0].id });
      }
    },
    async removeDocument(docId) {
      const d = get().data;
      if (!d) return;
      await api.deleteDocument(d.project.id, docId);
      const pageIds = new Set(d.pages.filter((p) => p.docId === docId).map((p) => p.id));
      set((s) => ({ documents: s.documents.filter((x) => x.id !== docId), past: [], future: [] }));
      commit(
        (dd) => ({ pages: dd.pages.filter((p) => !pageIds.has(p.id)), measures: dd.measures.filter((m) => !pageIds.has(m.pageId)) }),
        { history: false },
      );
      if (get().currentPageId && pageIds.has(get().currentPageId!)) set({ currentPageId: get().data!.pages[0]?.id ?? null });
    },
    addMeasure(m) {
      const s = get();
      const d = s.data;
      if (!d) return null;
      const layerId = m.layerId ?? s.activeLayerId ?? d.layers[0]?.id;
      if (!layerId) return null;
      const id = uid('mes');
      commit((dd) => ({ measures: [...dd.measures, { ...m, layerId, id, createdAt: new Date().toISOString() }] }));
      return id;
    },
    updateMeasure(id, patch) {
      commit((d) => ({ measures: d.measures.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
    },
    deleteMeasure(id) {
      commit((d) => ({ measures: d.measures.filter((m) => m.id !== id) }));
      if (get().selectedMeasureId === id) set({ selectedMeasureId: null });
    },
    updatePage(id, patch) {
      commit((d) => ({ pages: d.pages.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
    },
    updateLine(id, patch) {
      commit((d) => ({ lines: d.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
    },
    addLine(lotId, afterId, line = {}) {
      const id = uid('art');
      commit((d) => {
        const lines = [...d.lines];
        const idx = afterId ? lines.findIndex((l) => l.id === afterId) : lines.map((l) => l.lotId).lastIndexOf(lotId);
        const after = lines[idx];
        const nl: DpgfLine = {
          id,
          lotId,
          kind: 'article',
          code: '',
          designation: 'Nouvel article',
          depth: after ? (after.kind === 'titre' ? after.depth + 1 : after.depth) : 0,
          unit: 'm2',
          unitPrice: null,
          dpgfQty: null,
          manualQty: null,
          defaults: {},
          color: colorFor(lines.length),
          order: 0,
          ...line,
        };
        lines.splice(idx + 1, 0, nl);
        return { lines: lines.map((l, i) => ({ ...l, order: i })) };
      });
      return id;
    },
    deleteLine(id) {
      commit((d) => ({ lines: d.lines.filter((l) => l.id !== id), measures: d.measures.filter((m) => m.articleId !== id) }));
      if (get().activeArticleId === id) set({ activeArticleId: null });
    },
    addLot(code, name) {
      const id = uid('lot');
      commit((d) => ({ lots: [...d.lots, { id, code, name, order: d.lots.length }] }));
      return id;
    },
    updateLot(id, patch) {
      commit((d) => ({ lots: d.lots.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
    },
    setSettings(patch) {
      commit((d) => ({ settings: { ...d.settings, ...patch } }));
    },
    setProjectInfo(patch) {
      commit((d) => ({ project: { ...d.project, ...patch } }));
    },
    addLayer(name) {
      const id = uid('cal');
      commit((d) => ({ layers: [...d.layers, { id, name, visible: true, locked: false, color: colorFor(d.layers.length + 3), order: d.layers.length }] }));
      set({ activeLayerId: id });
    },
    updateLayer(id, patch) {
      commit((d) => ({ layers: d.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
    },
    deleteLayer(id) {
      const d = get().data;
      if (!d || d.layers.length <= 1) return;
      const target = d.layers.find((l) => l.id !== id)!;
      commit((dd) => ({
        layers: dd.layers.filter((l) => l.id !== id),
        measures: dd.measures.map((m) => (m.layerId === id ? { ...m, layerId: target.id } : m)),
      }));
      if (get().activeLayerId === id) set({ activeLayerId: target.id });
    },
    replaceDpgf(lots, lines, mode) {
      const d = get().data!;
      let relinked = 0;
      let orphans = 0;
      if (mode === 'ajouter') {
        commit((dd) => ({ lots: [...dd.lots, ...lots].map((l, i) => ({ ...l, order: i })), lines: [...dd.lines, ...lines].map((l, i) => ({ ...l, order: i })) }));
        return { relinked, orphans };
      }
      // Remplacement : on rattache les mesures existantes par code d'article
      const oldById = new Map(d.lines.map((l) => [l.id, l]));
      const lotCode = new Map(lots.map((l) => [l.id, l.code]));
      const oldLotCode = new Map(d.lots.map((l) => [l.id, l.code]));
      const byKey = new Map(lines.filter((l) => l.kind === 'article').map((l) => [`${lotCode.get(l.lotId)}|${l.code.trim()}`, l]));
      const measures: Measure[] = [];
      for (const m of d.measures) {
        const old = oldById.get(m.articleId);
        const nl = old && byKey.get(`${oldLotCode.get(old.lotId)}|${old.code.trim()}`);
        if (nl) {
          relinked++;
          measures.push({ ...m, articleId: nl.id });
          if (!nl.defaults || !Object.keys(nl.defaults).length) nl.defaults = old.defaults;
          nl.color = old.color || nl.color;
        } else orphans++;
      }
      commit(() => ({ lots, lines, measures }));
      set({ activeArticleId: null, highlightArticleId: null, selectedMeasureId: null });
      return { relinked, orphans };
    },
    setCctp(lots, articles) {
      commit(() => ({ cctpLots: lots, cctp: articles }));
    },
    generateDpgfFromCctp() {
      const d = get().data!;
      const lotsOut: Lot[] = [];
      const lines: DpgfLine[] = [];
      const cl = d.cctpLots.length ? d.cctpLots : [{ code: d.cctp[0]?.lotCode ?? '01', name: 'Lot' }];
      for (const c of cl) {
        const lot: Lot = { id: uid('lot'), code: c.code, name: c.name, order: lotsOut.length };
        lotsOut.push(lot);
        const arts = d.cctp.filter((a) => (a.lotCode || c.code) === c.code);
        // On ne reprend que les titres qui contiennent au moins un article
        const minDepth = Math.min(...arts.filter((a) => a.kind === 'article').map((a) => a.depth), 99);
        arts.forEach((a, i) => {
          if (a.kind === 'titre') {
            let has = false;
            for (let j = i + 1; j < arts.length && arts[j].depth > a.depth; j++) if (arts[j].kind === 'article') has = true;
            if (!has) return;
          }
          lines.push({
            id: uid(a.kind === 'titre' ? 'ttl' : 'art'),
            lotId: lot.id,
            kind: a.kind === 'titre' ? 'titre' : 'article',
            code: a.code,
            designation: a.title,
            depth: Math.max(0, a.depth - Math.max(0, minDepth - 1)),
            unit: a.kind === 'article' ? a.suggestedUnit : '',
            unitPrice: null,
            dpgfQty: null,
            manualQty: null,
            defaults: {},
            color: a.kind === 'article' ? colorFor(lines.length) : '',
            cctpRef: a.id,
            order: lines.length,
          });
        });
      }
      get().replaceDpgf(lotsOut, lines, 'remplacer');
      return lines.filter((l) => l.kind === 'article').length;
    },
    selectArticle(id) {
      // L'article ne choisit plus l'outil : l'utilisateur garde la main sur l'outil et le mode
      set({ activeArticleId: id, highlightArticleId: id });
    },
    newMeasureFields(tool) {
      const s = get();
      const mode = s.drawModes[tool] ?? defaultMode(tool);
      const obj = s.activeObjectId ? s.library.find((o) => o.id === s.activeObjectId) : undefined;
      const fields: Pick<Measure, 'mode' | 'params' | 'objectId' | 'objectName'> = { mode, params: cleanParams(tool, mode, s.drawParams) };
      if (obj && obj.tool === tool) {
        fields.objectId = obj.id;
        fields.objectName = obj.name;
      }
      const line = s.data?.lines.find((l) => l.id === s.activeArticleId);
      if (line && isMassUnit(line.unit) && fields.params.ratio == null && line.defaults?.ratio == null)
        s.toast(`Article en ${line.unit} : saisissez le ratio d’armatures dans la barre des extensions`, 'erreur');
      return fields;
    },
    duplicateMeasure(id, articleId) {
      const m = get().data?.measures.find((x) => x.id === id);
      if (!m) return;
      const nid = uid('mes');
      commit((d) => ({ measures: [...d.measures, { ...m, id: nid, articleId, createdAt: new Date().toISOString() }] }));
      set({ selectedMeasureId: nid, activeArticleId: articleId, highlightArticleId: articleId });
    },
    setDrawMode(tool, mode) {
      if (!TOOL_MODES[tool].includes(mode)) return;
      set((s) => ({ drawModes: { ...s.drawModes, [tool]: mode }, activeObjectId: null }));
    },
    setDrawParam(k, v) {
      set((s) => {
        const p = { ...s.drawParams };
        if (v == null) delete p[k];
        else p[k] = v;
        return { drawParams: p };
      });
    },
    applyObject(id) {
      const o = id ? get().library.find((x) => x.id === id) : undefined;
      if (!o) return set({ activeObjectId: null });
      set((s) => ({ activeObjectId: o.id, tool: o.tool, holeMode: false, drawModes: { ...s.drawModes, [o.tool]: o.mode }, drawParams: { ...o.params } }));
      if (!get().activeArticleId) get().toast(`Objet « ${o.name} » prêt : sélectionnez l’article de DPGF à métrer`, 'info');
    },
    async loadLibrary() {
      set({ library: await api.getLibrary() });
    },
    saveLibraryObject(o) {
      const list = get().library;
      get().replaceLibrary(list.some((x) => x.id === o.id) ? list.map((x) => (x.id === o.id ? o : x)) : [...list, o]);
    },
    deleteLibraryObject(id) {
      get().replaceLibrary(get().library.filter((x) => x.id !== id));
      if (get().activeObjectId === id) set({ activeObjectId: null });
    },
    replaceLibrary(list) {
      set({ library: list });
      if (librarySave) clearTimeout(librarySave);
      librarySave = setTimeout(() => {
        api.saveLibrary(get().library).catch((e) => get().toast(`Bibliothèque non enregistrée : ${(e as Error).message}`, 'erreur'));
      }, 300);
    },
    setPanel(id, mode) {
      set((s) => ({ panels: { ...s.panels, [id]: mode } }));
      localStorageSafe.set(PANEL_KEY, JSON.stringify(get().panels));
    },
  };
});

export const localStorageSafe = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* stockage indisponible */
    }
  },
};
