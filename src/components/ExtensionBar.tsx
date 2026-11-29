// Barre des extensions : l'utilisateur choisit librement, pour l'outil actif,
// le mode de mesure (longueur, surface, volume, nombre), les extensions
// (hauteur, épaisseur, longueur par objet), le ratio d'armatures, ou un objet
// de sa bibliothèque (mur, poteau, poutre…) qui règle tout d'un coup.

import { isMassUnit, MODE_PARAMS, PARAM_LABELS, ratioUnit, TOOL_MODES } from '../../shared/quantities';
import { MODE_LABELS, MODE_UNITS, TOOL_LABELS, type LibraryObject, type MeasureMode, type MeasureParams, type ToolId } from '../../shared/types';
import { displayUnit, unitDimension } from '../../shared/units';
import { fmt, parseNum } from '../format';
import { useApp } from '../store';
import { Icon } from './Icons';

const isTool = (t: string): t is ToolId => t === 'E1' || t === 'E2' || t === 'E3' || t === 'E4';

export const num3 = (v: number | undefined) => (v != null && Number.isFinite(v) ? fmt(v, 3).replace(/,?0+$/, '') : '');

/** Explication d'un couple outil / mode, ex. « Longueur × Hauteur × Épaisseur ». */
export function modeFormula(tool: ToolId, mode: MeasureMode) {
  const base = tool === 'E4' ? 'Nombre' : tool === 'E2' ? 'Surface' : tool === 'E1' ? 'Périmètre' : 'Longueur';
  return [base, ...MODE_PARAMS[tool][mode].map((k) => PARAM_LABELS[k].replace(' / objet', ''))].join(' × ');
}

/** Objets de la bibliothèque groupés par catégorie, pour un <select>. */
export function ObjectOptions({ library, tool }: { library: LibraryObject[]; tool?: ToolId }) {
  const cats = [...new Set(library.map((o) => o.category || 'Divers'))].sort((a, b) => a.localeCompare(b, 'fr'));
  return (
    <>
      {cats.map((c) => (
        <optgroup key={c} label={c}>
          {library
            .filter((o) => (o.category || 'Divers') === c && (!tool || o.tool === tool))
            .map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.tool} · {MODE_LABELS[o.mode]})
              </option>
            ))}
        </optgroup>
      ))}
    </>
  );
}

export function ExtensionBar() {
  const tool = useApp((s) => s.tool);
  const drawModes = useApp((s) => s.drawModes);
  const drawParams = useApp((s) => s.drawParams);
  const activeObjectId = useApp((s) => s.activeObjectId);
  const library = useApp((s) => s.library);
  const activeArticleId = useApp((s) => s.activeArticleId);
  const line = useApp((s) => s.data?.lines.find((l) => l.id === activeArticleId));
  const { setDrawMode, setDrawParam, applyObject, setUi } = useApp.getState();

  const objectSelect = (
    <label className="ext-field ext-obj" title="Objet de bibliothèque : outil, mode et extensions pré-réglés">
      <Icon.bibliotheque size={15} />
      <select value={activeObjectId ?? ''} onChange={(e) => applyObject(e.target.value || null)}>
        <option value="">— Objet de bibliothèque —</option>
        <ObjectOptions library={library} />
      </select>
    </label>
  );
  const libBtn = (
    <button className="mini" onClick={() => setUi({ dialog: { type: 'bibliotheque' } })} title="Gérer la bibliothèque d’objets">
      Bibliothèque…
    </button>
  );

  if (!isTool(tool))
    return (
      <div className="extbar">
        {objectSelect}
        {libBtn}
        <span className="muted small">Choisissez un outil E1 à E4, puis le mode de mesure et ses extensions.</span>
      </div>
    );

  const mode = drawModes[tool];
  const need = MODE_PARAMS[tool][mode];
  const fields: (keyof MeasureParams)[] = [...need, 'ratio', 'coef', 'chute'];
  const mass = isMassUnit(line?.unit);
  const dim = unitDimension(line?.unit);
  const mismatch = line && !mass && dim !== 'autre' && dim !== (mode === 'nombre' ? 'nombre' : mode);
  const unitOf = (k: keyof MeasureParams) => (k === 'ratio' ? ratioUnit(mode) : k === 'coef' ? '×' : k === 'chute' ? '%' : 'm');

  return (
    <div className="extbar">
      {objectSelect}
      <span className="ext-sep" />
      <span className="ext-label">
        {tool} {TOOL_LABELS[tool]} — mode
      </span>
      <div className="seg" role="group" aria-label="Mode de mesure">
        {TOOL_MODES[tool].map((m) => (
          <button key={m} className={m === mode ? 'on' : ''} onClick={() => setDrawMode(tool, m)} title={`${modeFormula(tool, m)} → ${MODE_UNITS[m]}`}>
            {MODE_LABELS[m]} <small>{MODE_UNITS[m]}</small>
          </button>
        ))}
      </div>
      {fields.map((k) => {
        const def = line?.defaults?.[k];
        const required = need.includes(k);
        const highlight = required || (k === 'ratio' && mass);
        return (
          <label key={k} className={`ext-field${highlight ? ' req' : ''}${k === 'ratio' && !mass ? ' opt' : ''}`} title={k === 'ratio' ? 'Ratio d’armatures : appliqué si l’article de DPGF est en kg ou en t' : undefined}>
            <span>
              {k === 'ratio' ? 'Ratio' : PARAM_LABELS[k].replace(' / objet', '/obj.')} <small>{unitOf(k)}</small>
            </span>
            <input
              key={`${k}-${drawParams[k] ?? ''}-${activeObjectId ?? ''}`}
              defaultValue={num3(drawParams[k])}
              placeholder={def != null ? `${num3(def)} art.` : required ? 'à saisir' : k === 'coef' ? '1' : k === 'chute' ? '0' : '—'}
              onBlur={(e) => setDrawParam(k, parseNum(e.target.value))}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
          </label>
        );
      })}
      <button
        className="mini"
        title="Enregistrer l’outil, le mode et les extensions comme objet de bibliothèque"
        onClick={() => setUi({ dialog: { type: 'objet', payload: { tool, mode, params: drawParams } } })}
      >
        <Icon.enregistrer size={13} /> Objet
      </button>
      {libBtn}
      {mismatch && (
        <span className="ext-warn" title="La quantité ne sera pas retenue tant que l’unité du mode et celle de l’article diffèrent">
          ⚠ {MODE_UNITS[mode]} ≠ article en {displayUnit(line!.unit)}
        </span>
      )}
      {mass && <span className="ext-info">Article en {displayUnit(line!.unit)} : quantité × ratio ({ratioUnit(mode)})</span>}
    </div>
  );
}
