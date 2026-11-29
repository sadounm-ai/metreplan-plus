import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDb, getLibrary, getProjectState, listProjects, saveLibrary, saveProjectState } from '../server/db';
import { computeMeasure } from '../shared/quantities';
import { seedDemo } from '../server/seed';
import { analyseCoherence } from '../shared/coherence';

describe('base de données et projet de démonstration', () => {
  it('crée la démo, la relit et enregistre une modification', async () => {
    const db = openDb(':memory:');
    const id = await seedDemo(db, mkdtempSync(join(tmpdir(), 'mp-')));
    expect(listProjects(db)[0].isDemo).toBe(true);
    const s = getProjectState(db, id)!;
    expect(s.pages).toHaveLength(3);
    expect(s.measures.length).toBeGreaterThan(10);
    const kinds = new Set(analyseCoherence(s).map((i) => i.kind));
    expect(kinds).toContain('cctp-absent-dpgf');
    expect(kinds).toContain('unite-incoherente');
    expect(kinds).toContain('ecart-quantite');
    expect(kinds).toContain('mesure-incomplete');
    // Armatures des refends au ratio : 2 × 10,6 m × 2,70 × 0,18 × 40 kg/m³
    const acier = s.lines.find((l) => l.code === '01-3-6-2 2')!;
    const kg = s.measures.filter((m) => m.articleId === acier.id).reduce((a, m) => a + computeMeasure(m, acier, s.pages.find((p) => p.id === m.pageId)).value, 0);
    expect(kg).toBeCloseTo(2 * 10.6 * 2.7 * 0.18 * 40, 0);
    expect(s.measures.find((m) => m.articleId === acier.id)?.mode).toBe('volume');
    saveProjectState(db, id, { ...s, measures: s.measures.slice(1), project: { ...s.project, name: 'Renommé' } });
    const s2 = getProjectState(db, id)!;
    expect(s2.measures).toHaveLength(s.measures.length - 1);
    expect(s2.project.name).toBe('Renommé');
  });
});

describe('bibliothèque d’objets', () => {
  it('propose des exemples puis enregistre les objets de l’utilisateur', () => {
    const db = openDb(':memory:');
    const lib = getLibrary(db);
    expect(lib.some((o) => /Poteau/.test(o.name))).toBe(true);
    saveLibrary(db, [{ id: 'o1', name: 'Mur 15', category: 'GO', tool: 'E3', mode: 'surface', params: { hauteur: 2.5 } }]);
    expect(getLibrary(db)).toEqual([{ id: 'o1', name: 'Mur 15', category: 'GO', tool: 'E3', mode: 'surface', params: { hauteur: 2.5 } }]);
  });
});
