// Propriétés de la mesure sélectionnée : article, calque, paramètres
// d'extension, classement surfacique, origine et formule de calcul.

import { computeMeasure, isMassUnit, MODE_PARAMS, PARAM_LABELS, ratioUnit, TOOL_MODES } from '../../shared/quantities';
import { MODE_LABELS, MODE_UNITS, TOOL_LABELS, type MeasureMode, type MeasureParams, type SurfaceTag } from '../../shared/types';
import { displayUnit } from '../../shared/units';
import { fmt, parseNum } from '../format';
import { useApp } from '../store';
import { modeFormula, num3 } from './ExtensionBar';
import { Icon } from './Icons';

export function MeasureInspector() {
  const data = useApp((s) => s.data)!;
  const id = useApp((s) => s.selectedMeasureId);
  const { updateMeasure, deleteMeasure, setUi, selectArticle, duplicateMeasure } = useApp.getState();
  const m = data.measures.find((x) => x.id === id);
  if (!m) return null;
  const line = data.lines.find((l) => l.id === m.articleId);
  const page = data.pages.find((p) => p.id === m.pageId);
  const layer = data.layers.find((l) => l.id === m.layerId);
  const r = computeMeasure(m, line, page);
  const mode = r.mode;
  const fields: (keyof MeasureParams)[] = [...MODE_PARAMS[m.tool][mode], 'ratio', 'coef', 'chute'];
  if (m.params.parUnite != null) fields.push('parUnite');
  const unitOf = (k: keyof MeasureParams) =>
    k === 'ratio' ? ratioUnit(mode) : k === 'coef' ? '×' : k === 'chute' ? '%' : k === 'parUnite' ? `${MODE_UNITS[mode]}/u` : 'm';
  const setParam = (k: keyof MeasureParams, v: string) => {
    const n = parseNum(v);
    const params = { ...m.params };
    if (n == null) delete params[k];
    else params[k] = n;
    updateMeasure(m.id, { params });
  };
  const toggleTag = (t: SurfaceTag) => {
    const tags = new Set(m.surfaceTags ?? []);
    if (tags.has(t)) tags.delete(t);
    else tags.add(t);
    updateMeasure(m.id, { surfaceTags: [...tags] });
  };
  const articles = data.lines.filter((l) => l.kind === 'article');

  return (
    <div className="inspector">
      <div className="panel-head">
        <span>
          Mesure {m.tool} — {TOOL_LABELS[m.tool]}
        </span>
        <button className="icon" title="Fermer" onClick={() => setUi({ selectedMeasureId: null })}>
          <Icon.fermer size={14} />
        </button>
      </div>
      <div className="insp-body">
        <label className="field">
          <span>Article DPGF</span>
          <select
            value={m.articleId}
            onChange={(e) => {
              updateMeasure(m.id, { articleId: e.target.value });
              selectArticle(e.target.value);
            }}
          >
            {articles.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} — {a.designation.slice(0, 60)} ({displayUnit(a.unit)})
              </option>
            ))}
          </select>
        </label>
        <div className="field-row">
          <label className="field">
            <span>Libellé</span>
            <input defaultValue={m.label} key={m.id + 'l'} placeholder="ex. Façade nord" onBlur={(e) => e.target.value !== m.label && updateMeasure(m.id, { label: e.target.value })} />
          </label>
          <label className="field">
            <span>Calque</span>
            <select value={m.layerId} onChange={(e) => updateMeasure(m.id, { layerId: e.target.value })}>
              {data.layers.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="field">
          <span>
            Mode de mesure <span className="muted">({modeFormula(m.tool, mode)})</span>
          </span>
          <div className="seg" role="group" aria-label="Mode de mesure de la mesure sélectionnée">
            {TOOL_MODES[m.tool].map((md: MeasureMode) => (
              <button key={md} className={md === mode ? 'on' : ''} onClick={() => updateMeasure(m.id, { mode: md })}>
                {MODE_LABELS[md]} <small>{MODE_UNITS[md]}</small>
              </button>
            ))}
          </div>
        </div>
        <div className="params">
          {fields.map((k) => {
            const own = m.params[k];
            const def = line?.defaults?.[k];
            const req = MODE_PARAMS[m.tool][mode].includes(k) || (k === 'ratio' && isMassUnit(line?.unit));
            return (
              <label key={k} className={`field small${req ? ' req' : ''}`}>
                <span>
                  {k === 'ratio' ? 'Ratio armatures' : PARAM_LABELS[k]} ({unitOf(k)})
                </span>
                <input
                  key={`${m.id}-${k}-${own}`}
                  defaultValue={num3(own)}
                  placeholder={def != null ? `${num3(def)} (article)` : k === 'coef' ? '1' : k === 'chute' ? '0' : req ? 'à saisir' : '—'}
                  onBlur={(e) => setParam(k, e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                />
              </label>
            );
          })}
        </div>
        {m.tool === 'E2' && (
          <div className="field">
            <span>Classement surfacique (tableau de bord)</span>
            <div className="tags">
              {(['SHO', 'SP', 'SH'] as SurfaceTag[]).map((t) => (
                <label key={t} className="chk">
                  <input type="checkbox" checked={!!m.surfaceTags?.includes(t)} onChange={() => toggleTag(t)} /> {t}
                </label>
              ))}
              <input className="room" defaultValue={m.room ?? ''} key={m.id + 'r'} placeholder="Pièce" onBlur={(e) => updateMeasure(m.id, { room: e.target.value || undefined })} />
            </div>
          </div>
        )}
        <div className={`result ${r.status}`}>
          <div className="result-value">
            {r.status === 'ok'
              ? `${fmt(r.value)} ${displayUnit(line?.unit) || MODE_UNITS[mode]}`
              : r.status === 'non-calibre'
                ? 'Échelle manquante'
                : r.status === 'incomplet'
                  ? 'Extension à compléter'
                  : 'Unité incohérente'}
          </div>
          <div className="result-formula">{r.status === 'ok' ? r.formula : r.message}</div>
          <div className="result-geo muted small">
            {r.longueur != null && `${m.tool === 'E2' ? 'Périmètre' : 'Longueur'} ${fmt(r.longueur)} m`}
            {r.surface != null && ` · Surface ${fmt(r.surface)} m²`}
            {r.nombre != null && `${r.nombre} objet(s)`}
            {r.base != null && ` · ${MODE_LABELS[mode]} ${fmt(r.base)} ${MODE_UNITS[mode]}`}
          </div>
        </div>
        <div className="origin muted small">
          {m.objectName && (
            <>
              Objet : <b>{m.objectName}</b> ·{' '}
            </>
          )}
          Origine : {page?.name ?? '?'} ({page?.level || 'niveau non renseigné'}) · calque {layer?.name} · {m.tool} · {m.points.length} point(s)
          {m.holes.length ? ` · ${m.holes.length} trou(s)` : ''} · {new Date(m.createdAt).toLocaleString('fr-FR')}
        </div>
        <div className="insp-actions">
          {m.tool === 'E2' && (
            <button className="btn" onClick={() => setUi({ holeMode: true, tool: 'E2' })} title="Tracer un contour à déduire (trémie, gaine, trou)">
              <Icon.trou size={15} /> Déduire un trou
            </button>
          )}
          {m.holes.length > 0 && (
            <button className="btn" onClick={() => updateMeasure(m.id, { holes: m.holes.slice(0, -1) })}>
              Retirer le dernier trou
            </button>
          )}
          <select
            className="dup"
            value=""
            title="Copier la même géométrie vers un autre article (ex. béton m³, coffrage m², armatures kg)"
            onChange={(e) => e.target.value && duplicateMeasure(m.id, e.target.value)}
          >
            <option value="">Dupliquer vers…</option>
            {articles
              .filter((a) => a.id !== m.articleId)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.designation.slice(0, 50)} ({displayUnit(a.unit)})
                </option>
              ))}
          </select>
          <button className="btn" title="Enregistrer l’outil, le mode et les extensions de cette mesure comme objet de bibliothèque" onClick={() => setUi({ dialog: { type: 'objet', payload: { tool: m.tool, mode, params: m.params } } })}>
            <Icon.enregistrer size={15} /> Objet
          </button>
          <button className="btn danger" onClick={() => deleteMeasure(m.id)}>
            <Icon.corbeille size={15} /> Supprimer
          </button>
        </div>
      </div>
    </div>
  );
}
