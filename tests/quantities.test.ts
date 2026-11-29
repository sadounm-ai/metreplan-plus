import { describe, expect, it } from 'vitest';
import { computeMeasure } from '../shared/quantities';
import type { Pt } from '../shared/types';
import { displayUnit, normalizeUnit, unitDimension } from '../shared/units';

const page = { scale: { method: 'normalisee' as const, metersPerPoint: 0.01, label: 'test' } }; // 1 pt = 1 cm
const sq = (s: number, o = 0): Pt[] => [[o, o], [o + s, o], [o + s, o + s], [o, o + s]];
const art = (unit: string, defaults = {}) => ({ unit, defaults });

describe('unités', () => {
  it('normalise les unités usuelles de DPGF', () => {
    expect(normalizeUnit("l'Ens")).toBe('ens');
    expect(normalizeUnit('ml')).toBe('m');
    expect(normalizeUnit('m²')).toBe('m2');
    expect(normalizeUnit('M3')).toBe('m3');
    expect(normalizeUnit('U')).toBe('u');
    expect(normalizeUnit('F')).toBe('ens');
    expect(unitDimension('m²')).toBe('surface');
    expect(displayUnit('m3')).toBe('m³');
  });
});

describe('calcul des quantités pilotées par l’unité de l’article', () => {
  it('E2 surface avec trou déduit', () => {
    const r = computeMeasure({ tool: 'E2', points: sq(1000), holes: [sq(200, 100)], params: {} }, art('m²'), page);
    expect(r.status).toBe('ok');
    expect(r.value).toBeCloseTo(100 - 4, 6);
  });
  it('E2 vers m³ avec épaisseur par défaut de l’article, coefficient et chute', () => {
    const r = computeMeasure({ tool: 'E2', points: sq(1000), holes: [], params: { coef: 2, chute: 10 } }, art('m3', { epaisseur: 0.2 }), page);
    expect(r.value).toBeCloseTo(100 * 0.2 * 2 * 1.1, 6);
  });
  it('E1 périmètre en ml puis en m² avec hauteur', () => {
    expect(computeMeasure({ tool: 'E1', points: sq(1000), holes: [], params: {} }, art('ml'), page).value).toBeCloseTo(40);
    expect(computeMeasure({ tool: 'E1', points: sq(1000), holes: [], params: { hauteur: 2.5 } }, art('m2'), page).value).toBeCloseTo(100);
  });
  it('E3 longueur ouverte', () => {
    const r = computeMeasure({ tool: 'E3', points: [[0, 0], [300, 400], [300, 1400]], holes: [], params: {} }, art('ml'), page);
    expect(r.value).toBeCloseTo(15);
  });
  it('E4 comptage, et extension par objet', () => {
    const pts: Pt[] = [[0, 0], [1, 1], [2, 2]];
    expect(computeMeasure({ tool: 'E4', points: pts, holes: [], params: {} }, art('u'), undefined).value).toBe(3);
    expect(computeMeasure({ tool: 'E4', points: pts, holes: [], params: { parUnite: 1.5 } }, art('ml'), undefined).value).toBeCloseTo(4.5);
  });
  it('signale les unités incohérentes', () => {
    expect(computeMeasure({ tool: 'E3', mode: 'longueur', points: sq(10), holes: [], params: {} }, art('m²'), page).status).toBe('incoherent');
    expect(computeMeasure({ tool: 'E2', points: sq(10), holes: [], params: {} }, art('ml'), page).status).toBe('incoherent');
    expect(computeMeasure({ tool: 'E1', points: sq(10), holes: [], params: {} }, art('u'), page).status).toBe('incoherent');
  });
  it('page non calibrée', () => {
    expect(computeMeasure({ tool: 'E2', points: sq(10), holes: [], params: {} }, art('m²'), { scale: null }).status).toBe('non-calibre');
  });
});

describe('mode de mesure choisi par l’utilisateur et extensions', () => {
  const lin: Pt[] = [[0, 0], [1000, 0]]; // 10 m
  it('le mode prime sur l’unité de l’article', () => {
    const r = computeMeasure({ tool: 'E3', mode: 'longueur', points: lin, holes: [], params: { hauteur: 2.5 } }, art('m2'), page);
    expect(r.status).toBe('incoherent');
    expect(r.mode).toBe('longueur');
  });
  it('E1 / E3 : surface (hauteur) et volume (hauteur × épaisseur)', () => {
    expect(computeMeasure({ tool: 'E3', mode: 'surface', points: lin, holes: [], params: { hauteur: 2.5 } }, art('m2'), page).value).toBeCloseTo(25);
    expect(computeMeasure({ tool: 'E1', mode: 'volume', points: sq(1000), holes: [], params: { hauteur: 2.5, epaisseur: 0.2 } }, art('m3'), page).value).toBeCloseTo(20);
  });
  it('E2 : volume avec épaisseur', () => {
    expect(computeMeasure({ tool: 'E2', mode: 'volume', points: sq(1000), holes: [], params: { epaisseur: 0.2 } }, art('m3'), page).value).toBeCloseTo(20);
  });
  it('E4 : longueur, surface (L × H) et volume (L × H × ép.) par objet', () => {
    const pts: Pt[] = [[0, 0], [1, 1], [2, 2], [3, 3]];
    expect(computeMeasure({ tool: 'E4', mode: 'longueur', points: pts, holes: [], params: { longueur: 2.7 } }, art('ml'), undefined).value).toBeCloseTo(10.8);
    expect(computeMeasure({ tool: 'E4', mode: 'surface', points: pts, holes: [], params: { longueur: 0.9, hauteur: 2.1 } }, art('m2'), undefined).value).toBeCloseTo(4 * 0.9 * 2.1);
    expect(computeMeasure({ tool: 'E4', mode: 'volume', points: pts, holes: [], params: { longueur: 0.25, hauteur: 2.7, epaisseur: 0.25 } }, art('m3'), undefined).value).toBeCloseTo(4 * 0.25 * 2.7 * 0.25);
  });
  it('signale une extension manquante', () => {
    const r = computeMeasure({ tool: 'E4', mode: 'surface', points: [[0, 0]], holes: [], params: { longueur: 1 } }, art('m2'), undefined);
    expect(r.status).toBe('incomplet');
    expect(r.message).toMatch(/hauteur/);
  });
  it('extensions par défaut de l’article', () => {
    expect(computeMeasure({ tool: 'E3', mode: 'volume', points: lin, holes: [], params: {} }, art('m3', { hauteur: 0.4, epaisseur: 0.2 }), page).value).toBeCloseTo(0.8);
  });
});

describe('ratios d’armatures', () => {
  const lin: Pt[] = [[0, 0], [1000, 0]];
  it('au m³, au m² et au ml selon le mode, vers un article en kg', () => {
    expect(computeMeasure({ tool: 'E2', mode: 'volume', points: sq(1000), holes: [], params: { epaisseur: 0.2, ratio: 90 } }, art('kg'), page).value).toBeCloseTo(1800);
    expect(computeMeasure({ tool: 'E2', mode: 'surface', points: sq(1000), holes: [], params: { ratio: 12 } }, art('kg'), page).value).toBeCloseTo(1200);
    expect(computeMeasure({ tool: 'E3', mode: 'longueur', points: lin, holes: [], params: { ratio: 8.5 } }, art('kg'), page).value).toBeCloseTo(85);
  });
  it('conversion en tonnes', () => {
    expect(computeMeasure({ tool: 'E2', mode: 'volume', points: sq(1000), holes: [], params: { epaisseur: 0.2, ratio: 90 } }, art('t'), page).value).toBeCloseTo(1.8);
  });
  it('ratio obligatoire pour un article en kg, ignoré sinon', () => {
    expect(computeMeasure({ tool: 'E2', mode: 'volume', points: sq(1000), holes: [], params: { epaisseur: 0.2 } }, art('kg'), page).status).toBe('incomplet');
    expect(computeMeasure({ tool: 'E2', mode: 'volume', points: sq(1000), holes: [], params: { epaisseur: 0.2, ratio: 90 } }, art('m3'), page).value).toBeCloseTo(20);
  });
});
