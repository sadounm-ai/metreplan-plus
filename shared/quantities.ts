// Calcul des quantités. L'utilisateur choisit librement l'outil (E1 à E4) et le
// mode de mesure (longueur, surface, volume, nombre) avec ses extensions
// (hauteur, épaisseur, longueur par objet). La quantité obtenue est ensuite
// confrontée à l'unité de l'article DPGF : identique, elle est retenue ; en kg
// ou en t, le ratio d'armatures la convertit ; sinon la mesure est signalée.

import { polygonArea, polylineLength } from './geometry';
import { MODE_LABELS, MODE_UNITS, type DpgfLine, type Measure, type MeasureMode, type MeasureParams, type PlanPage, type ToolId } from './types';
import { displayUnit, normalizeUnit, unitDimension } from './units';

export type QtyStatus = 'ok' | 'incoherent' | 'incomplet' | 'non-calibre';

export interface MeasureResult {
  value: number;
  status: QtyStatus;
  /** Mode de mesure effectivement appliqué */
  mode: MeasureMode;
  /** Quantité dans l'unité du mode, avant conversion vers l'article (après coef. et chute) */
  base?: number;
  /** Grandeurs géométriques de base, en unités réelles */
  longueur?: number;
  surface?: number;
  nombre?: number;
  formula: string;
  message?: string;
}

type Num = keyof MeasureParams;

export function effectiveParams(m: Pick<Measure, 'params'>, article?: Pick<DpgfLine, 'defaults'>): Required<MeasureParams> {
  const d = article?.defaults ?? {};
  const p = m.params ?? {};
  const pick = (k: Num, fallback: number) => {
    const v = p[k] ?? d[k];
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  };
  return {
    hauteur: pick('hauteur', NaN),
    epaisseur: pick('epaisseur', NaN),
    longueur: pick('longueur', NaN),
    ratio: pick('ratio', NaN),
    coef: pick('coef', 1),
    chute: pick('chute', 0),
    parUnite: pick('parUnite', NaN),
  };
}

const f = (n: number, d = 2) => n.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });

/** Modes disponibles pour chaque outil, le premier étant le mode par défaut. */
export const TOOL_MODES: Record<ToolId, MeasureMode[]> = {
  E1: ['longueur', 'surface', 'volume'],
  E2: ['surface', 'volume'],
  E3: ['longueur', 'surface', 'volume'],
  E4: ['nombre', 'longueur', 'surface', 'volume'],
};

/** Extensions à renseigner pour chaque couple outil / mode. */
export const MODE_PARAMS: Record<ToolId, Record<MeasureMode, Num[]>> = {
  E1: { longueur: [], surface: ['hauteur'], volume: ['hauteur', 'epaisseur'], nombre: [] },
  E3: { longueur: [], surface: ['hauteur'], volume: ['hauteur', 'epaisseur'], nombre: [] },
  E2: { longueur: [], surface: [], volume: ['epaisseur'], nombre: [] },
  E4: { nombre: [], longueur: ['longueur'], surface: ['longueur', 'hauteur'], volume: ['longueur', 'hauteur', 'epaisseur'] },
};

export const PARAM_LABELS: Record<Num, string> = {
  hauteur: 'Hauteur',
  epaisseur: 'Épaisseur',
  longueur: 'Longueur / objet',
  ratio: 'Ratio armatures',
  coef: 'Coefficient',
  chute: 'Chute',
  parUnite: 'Qté / objet',
};

export const defaultMode = (tool: ToolId): MeasureMode => TOOL_MODES[tool][0];

/** Unité du ratio d'armatures pour un mode (kg/m³, kg/m², kg/ml, kg/u). */
export const ratioUnit = (mode: MeasureMode) => `kg/${MODE_UNITS[mode]}`;

const MODE_OF_DIM: Partial<Record<string, MeasureMode>> = { longueur: 'longueur', surface: 'surface', volume: 'volume', nombre: 'nombre' };

/** Mode d'une mesure : celui choisi par l'utilisateur, ou, pour les mesures
 *  antérieures à ce choix, celui qui correspond à l'unité de leur article. */
export function measureMode(m: Pick<Measure, 'tool' | 'mode'>, article?: Pick<DpgfLine, 'unit'>): MeasureMode {
  const modes = TOOL_MODES[m.tool];
  if (m.mode && modes.includes(m.mode)) return m.mode;
  const legacy = MODE_OF_DIM[unitDimension(article?.unit)];
  return legacy && modes.includes(legacy) ? legacy : modes[0];
}

/** L'unité de l'article attend-elle un ratio (kg, t) ? */
export const isMassUnit = (unit: string | undefined) => ['kg', 't'].includes(normalizeUnit(unit));

const fx3 = (n: number) => f(n, 3).replace(/,?0+$/, '');

export function computeMeasure(
  m: Pick<Measure, 'tool' | 'points' | 'holes' | 'params'> & { mode?: MeasureMode },
  article: Pick<DpgfLine, 'unit' | 'defaults'> | undefined,
  page: Pick<PlanPage, 'scale'> | undefined,
): MeasureResult {
  const unit = article?.unit ?? '';
  const dim = unitDimension(unit);
  const u = displayUnit(unit);
  const mode = measureMode(m, article);
  const mu = MODE_UNITS[mode];
  const p = effectiveParams(m, article);
  const mpp = page?.scale?.metersPerPoint;
  const geo: Partial<MeasureResult> = {};

  const fail = (status: QtyStatus, message: string): MeasureResult => ({ value: 0, status, mode, formula: '—', message, ...geo });

  // 1. Grandeur géométrique
  let g: number;
  let formula: string;
  if (m.tool === 'E4') {
    g = m.points.length;
    geo.nombre = g;
    formula = `${g} u`;
  } else {
    if (!mpp) return fail('non-calibre', 'Page non calibrée : définir l’échelle');
    if (m.tool === 'E2') {
      const s = Math.max(0, polygonArea(m.points) - m.holes.reduce((a, h) => a + polygonArea(h), 0)) * mpp * mpp;
      geo.surface = s;
      geo.longueur = polylineLength(m.points, true) * mpp;
      g = s;
      const n = m.holes.length;
      formula = `${f(s)} m²${n ? ` (${n} trou${n > 1 ? 's' : ''} déduit${n > 1 ? 's' : ''})` : ''}`;
    } else {
      g = polylineLength(m.points, m.tool === 'E1') * mpp;
      geo.longueur = g;
      formula = `${f(g)} m`;
    }
  }

  // 2. Extensions du mode choisi
  const need = MODE_PARAMS[m.tool][mode];
  let q = g;
  const legacyE4 = m.tool === 'E4' && mode !== 'nombre' && Number.isFinite(p.parUnite) && need.some((k) => !Number.isFinite(p[k]));
  if (legacyE4) {
    q = g * p.parUnite;
    formula += ` × ${fx3(p.parUnite)} ${mu}/u`;
  } else {
    const missing = need.filter((k) => !Number.isFinite(p[k]));
    if (missing.length)
      return fail('incomplet', `Mode ${MODE_LABELS[mode]} : saisir ${missing.map((k) => PARAM_LABELS[k].toLowerCase()).join(', ')}`);
    for (const k of need) {
      q *= p[k];
      formula += ` × ${fx3(p[k])} m`;
    }
  }

  // 3. Coefficient et chute
  const k = p.coef * (1 + p.chute / 100);
  if (p.coef !== 1) formula += ` × ${fx3(p.coef)}`;
  if (p.chute) formula += ` × (1 + ${f(p.chute, 1)} %)`;
  q *= k;
  geo.base = q;

  // 4. Confrontation à l'unité de l'article
  const done = (value: number, fx: string): MeasureResult => ({ value, status: 'ok', mode, formula: `${fx} = ${f(value)} ${u || mu}`, ...geo });
  if (isMassUnit(unit)) {
    if (!Number.isFinite(p.ratio)) return fail('incomplet', `Article en ${u} : saisir le ratio d’armatures (${ratioUnit(mode)})`);
    const t = normalizeUnit(unit) === 't';
    return done((q * p.ratio) / (t ? 1000 : 1), `${formula} → ${f(q)} ${mu} × ${fx3(p.ratio)} ${ratioUnit(mode)}${t ? ' / 1 000' : ''}`);
  }
  const target = MODE_OF_DIM[dim];
  if (target === mode || dim === 'autre') return done(q, formula);
  if (dim === 'forfait') return fail('incoherent', 'Article au forfait (ens) : saisir une quantité manuelle plutôt qu’une mesure');
  return fail('incoherent', `Mesure en ${mu} (mode ${MODE_LABELS[mode]}) rattachée à un article en ${u} : changer le mode de mesure ou l’article`);
}

export interface ArticleTotals {
  measured: number;
  /** Quantité retenue = métré + quantité manuelle */
  qty: number;
  amount: number;
  count: number;
  /** Mesures non retenues (unité incohérente, extension manquante ou page sans échelle) */
  incoherent: number;
}

export function articleTotals(
  line: DpgfLine,
  measures: Measure[],
  pagesById: Map<string, PlanPage>,
): ArticleTotals {
  let measured = 0;
  let incoherent = 0;
  let count = 0;
  for (const m of measures) {
    if (m.articleId !== line.id) continue;
    count++;
    const r = computeMeasure(m, line, pagesById.get(m.pageId));
    if (r.status === 'ok') measured += r.value;
    else incoherent++;
  }
  const qty = round(measured + (line.manualQty ?? 0), 3);
  const amount = line.unitPrice != null ? round(round(qty, 2) * line.unitPrice, 2) : 0;
  return { measured, qty, amount, count, incoherent };
}

export const round = (n: number, d = 2) => {
  const k = 10 ** d;
  return Math.round((n + Number.EPSILON) * k) / k;
};
