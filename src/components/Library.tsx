// Bibliothèque d'objets (mur, poteau, poutre…) : création, modification,
// suppression, import / export. Un objet mémorise l'outil, le mode de mesure
// et les extensions ; il est commun à tous les projets.

import { useRef, useState } from 'react';
import { MODE_PARAMS, PARAM_LABELS, ratioUnit, TOOL_MODES } from '../../shared/quantities';
import { uid } from '../../shared/ids';
import { MODE_LABELS, MODE_UNITS, TOOL_LABELS, type LibraryObject, type MeasureMode, type MeasureParams, type ToolId } from '../../shared/types';
import { parseNum } from '../format';
import { cleanParams, useApp } from '../store';
import { Modal } from './Dialogs';
import { modeFormula, num3 } from './ExtensionBar';
import { Icon } from './Icons';

const close = () => useApp.getState().setUi({ dialog: null });
const TOOLS: ToolId[] = ['E1', 'E2', 'E3', 'E4'];

function ObjectForm({ value, onChange }: { value: LibraryObject; onChange: (o: LibraryObject) => void }) {
  const o = value;
  const categories = [...new Set(useApp((s) => s.library).map((x) => x.category).filter(Boolean))];
  const fields: (keyof MeasureParams)[] = [...MODE_PARAMS[o.tool][o.mode], 'ratio', 'coef', 'chute'];
  const unitOf = (k: keyof MeasureParams) => (k === 'ratio' ? ratioUnit(o.mode) : k === 'coef' ? '×' : k === 'chute' ? '%' : 'm');
  return (
    <div className="obj-form">
      <div className="grid2">
        <label className="field">
          <span>Nom de l’objet</span>
          <input autoFocus value={o.name} onChange={(e) => onChange({ ...o, name: e.target.value })} placeholder="ex. Voile BA 18 cm — h 2,70 m" />
        </label>
        <label className="field">
          <span>Catégorie</span>
          <input list="obj-cats" value={o.category} onChange={(e) => onChange({ ...o, category: e.target.value })} placeholder="ex. Gros œuvre" />
          <datalist id="obj-cats">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
      </div>
      <div className="grid2">
        <label className="field">
          <span>Outil</span>
          <select
            value={o.tool}
            onChange={(e) => {
              const tool = e.target.value as ToolId;
              const mode = TOOL_MODES[tool].includes(o.mode) ? o.mode : TOOL_MODES[tool][0];
              onChange({ ...o, tool, mode });
            }}
          >
            {TOOLS.map((t) => (
              <option key={t} value={t}>
                {t} {TOOL_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Mode de mesure</span>
          <select value={o.mode} onChange={(e) => onChange({ ...o, mode: e.target.value as MeasureMode })}>
            {TOOL_MODES[o.tool].map((m) => (
              <option key={m} value={m}>
                {MODE_LABELS[m]} ({MODE_UNITS[m]}) — {modeFormula(o.tool, m)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="params">
        {fields.map((k) => (
          <label key={k} className={`field small${MODE_PARAMS[o.tool][o.mode].includes(k) ? ' req' : ''}`}>
            <span>
              {k === 'ratio' ? 'Ratio armatures' : PARAM_LABELS[k]} ({unitOf(k)})
            </span>
            <input
              defaultValue={num3(o.params[k])}
              key={`${o.id}-${k}`}
              placeholder={k === 'coef' ? '1' : k === 'chute' ? '0' : k === 'ratio' ? 'facultatif' : 'à saisir'}
              onBlur={(e) => {
                const v = parseNum(e.target.value);
                const params = { ...o.params };
                if (v == null) delete params[k];
                else params[k] = v;
                onChange({ ...o, params });
              }}
            />
          </label>
        ))}
      </div>
      <label className="field">
        <span>Notes</span>
        <input value={o.notes ?? ''} onChange={(e) => onChange({ ...o, notes: e.target.value || undefined })} placeholder="ex. tracé à l’axe, ratio selon note de calcul" />
      </label>
    </div>
  );
}

const finalize = (o: LibraryObject): LibraryObject => ({ ...o, name: o.name.trim() || 'Objet sans nom', category: o.category.trim(), params: cleanParams(o.tool, o.mode, o.params) });

/** Création d'un objet à partir des réglages en cours ou d'une mesure. */
export function ObjectDialog({ payload }: { payload: { tool: ToolId; mode: MeasureMode; params: MeasureParams } }) {
  const [o, setO] = useState<LibraryObject>({ id: uid('obj'), name: '', category: 'Gros œuvre', tool: payload.tool, mode: payload.mode, params: { ...payload.params } });
  const { saveLibraryObject, applyObject, toast } = useApp.getState();
  const save = () => {
    const f = finalize(o);
    saveLibraryObject(f);
    applyObject(f.id);
    toast(`Objet « ${f.name} » enregistré dans la bibliothèque`, 'ok');
    close();
  };
  return (
    <Modal
      title="Enregistrer un objet de bibliothèque"
      onClose={close}
      wide
      footer={
        <>
          <span className="grow" />
          <button className="btn" onClick={close}>
            Annuler
          </button>
          <button className="btn primary" onClick={save}>
            Enregistrer
          </button>
        </>
      }
    >
      <ObjectForm value={o} onChange={setO} />
    </Modal>
  );
}

export function LibraryDialog() {
  const library = useApp((s) => s.library);
  const activeObjectId = useApp((s) => s.activeObjectId);
  const { saveLibraryObject, deleteLibraryObject, applyObject, replaceLibrary, toast } = useApp.getState();
  const [editing, setEditing] = useState<LibraryObject | null>(null);
  const [q, setQ] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const filter = q.trim().toLowerCase();
  const list = library.filter((o) => !filter || `${o.name} ${o.category} ${o.notes ?? ''}`.toLowerCase().includes(filter));
  const cats = [...new Set(list.map((o) => o.category || 'Divers'))].sort((a, b) => a.localeCompare(b, 'fr'));

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ format: 'metreplan-bibliotheque', version: 1, objets: library }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'bibliotheque-objets-metreplan.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const importJson = async (file: File) => {
    try {
      const raw = JSON.parse(await file.text());
      const items = (Array.isArray(raw) ? raw : raw?.objets) as LibraryObject[];
      const ok = (items ?? []).filter((o) => o && typeof o.name === 'string' && TOOLS.includes(o.tool) && TOOL_MODES[o.tool].includes(o.mode));
      if (!ok.length) throw new Error('aucun objet reconnu');
      const known = new Set(library.map((o) => o.id));
      replaceLibrary([...library, ...ok.map((o) => finalize({ ...o, id: known.has(o.id) || !o.id ? uid('obj') : o.id, category: o.category ?? '', params: o.params ?? {} }))]);
      toast(`${ok.length} objet(s) importé(s)`, 'ok');
    } catch (e) {
      toast(`Import impossible : ${(e as Error).message}`, 'erreur');
    }
  };

  if (editing)
    return (
      <Modal
        title={library.some((o) => o.id === editing.id) ? 'Modifier l’objet' : 'Nouvel objet'}
        onClose={() => setEditing(null)}
        wide
        footer={
          <>
            <span className="grow" />
            <button className="btn" onClick={() => setEditing(null)}>
              Retour
            </button>
            <button
              className="btn primary"
              onClick={() => {
                saveLibraryObject(finalize(editing));
                setEditing(null);
              }}
            >
              Enregistrer
            </button>
          </>
        }
      >
        <ObjectForm value={editing} onChange={setEditing} />
        <p className="muted small">Les mesures déjà réalisées avec cet objet conservent leurs extensions : la modification ne vaut que pour les prochaines mesures.</p>
      </Modal>
    );

  return (
    <Modal
      title="Bibliothèque d’objets"
      onClose={close}
      wide
      footer={
        <>
          <button className="btn" onClick={exportJson} disabled={!library.length}>
            Exporter…
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            Importer…
          </button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} />
          <span className="grow" />
          <button className="btn" onClick={close}>
            Fermer
          </button>
          <button className="btn primary" onClick={() => setEditing({ id: uid('obj'), name: '', category: 'Gros œuvre', tool: 'E3', mode: 'volume', params: {} })}>
            <Icon.plus size={14} /> Nouvel objet
          </button>
        </>
      }
    >
      <p className="muted">
        Un objet mémorise l’outil, le mode de mesure et les extensions (hauteur, épaisseur, longueur, ratio d’armatures, coefficient, chute). Choisissez-le dans la barre
        des extensions puis mesurez : il s’applique à l’article de DPGF actif. La bibliothèque est commune à tous les projets.
      </p>
      <input className="search" placeholder="Rechercher un objet…" value={q} onChange={(e) => setQ(e.target.value)} />
      {!list.length && <p className="muted">Aucun objet. Créez-en un, ou enregistrez les réglages en cours avec le bouton « Objet » de la barre des extensions.</p>}
      {cats.map((c) => (
        <fieldset key={c}>
          <legend>{c}</legend>
          <table className="simple lib-table">
            <tbody>
              {list
                .filter((o) => (o.category || 'Divers') === c)
                .map((o) => (
                  <tr key={o.id} className={o.id === activeObjectId ? 'on' : ''}>
                    <td>
                      <b>{o.name}</b>
                      {o.notes && <div className="muted small">{o.notes}</div>}
                    </td>
                    <td className="nowrap">
                      {o.tool} {TOOL_LABELS[o.tool]}
                    </td>
                    <td className="nowrap">
                      {MODE_LABELS[o.mode]} ({MODE_UNITS[o.mode]})
                    </td>
                    <td className="small">
                      {(Object.keys(o.params) as (keyof MeasureParams)[])
                        .map((k) => `${k === 'ratio' ? 'Ratio' : PARAM_LABELS[k]} ${num3(o.params[k])}${k === 'ratio' ? ` ${ratioUnit(o.mode)}` : k === 'coef' ? '' : k === 'chute' ? ' %' : ' m'}`)
                        .join(' · ') || '—'}
                    </td>
                    <td className="nowrap r">
                      <button
                        className="mini"
                        onClick={() => {
                          applyObject(o.id);
                          close();
                        }}
                      >
                        Utiliser
                      </button>{' '}
                      <button className="mini" onClick={() => setEditing({ ...o, params: { ...o.params } })}>
                        Modifier
                      </button>{' '}
                      <button className="icon" title="Dupliquer" onClick={() => saveLibraryObject({ ...o, id: uid('obj'), name: `${o.name} (copie)` })}>
                        <Icon.dupliquer size={14} />
                      </button>
                      <button className="icon" title="Supprimer" onClick={() => deleteLibraryObject(o.id)}>
                        <Icon.corbeille size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </fieldset>
      ))}
    </Modal>
  );
}
