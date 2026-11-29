// Fenêtres de l'espace de travail (DPGF, plans et calques) : figées dans
// l'interface, libérées (flottantes et déplaçables), détachées dans une
// fenêtre séparée du navigateur (pour un second écran) ou masquées.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { localStorageSafe, PANEL_MODE_LABELS, useApp, type PanelId, type PanelMode } from '../store';
import { Icon } from './Icons';

interface Geom {
  x: number;
  y: number;
  w: number;
  h: number;
}

const geomKey = (id: PanelId, kind: 'libre' | 'fenetre') => `metreplan:fenetre-${kind}-${id}`;
const readGeom = (id: PanelId, kind: 'libre' | 'fenetre', def: Geom): Geom => {
  try {
    const g = JSON.parse(localStorageSafe.get(geomKey(id, kind)) ?? 'null') as Geom | null;
    return g && [g.x, g.y, g.w, g.h].every(Number.isFinite) ? g : def;
  } catch {
    return def;
  }
};
const writeGeom = (id: PanelId, kind: 'libre' | 'fenetre', g: Geom) => localStorageSafe.set(geomKey(id, kind), JSON.stringify(g));

// --- Fenêtres séparées ----------------------------------------------------------

const popups = new Map<PanelId, Window>();
const closeTimers = new Map<PanelId, ReturnType<typeof setTimeout>>();

/** Ouvre la fenêtre séparée. Appelée directement depuis le clic (sinon le navigateur bloque l'ouverture). */
export function detachPanel(id: PanelId, title: string) {
  const st = useApp.getState();
  const existing = popups.get(id);
  if (existing && !existing.closed) {
    existing.focus();
    return st.setPanel(id, 'fenetre');
  }
  const g = readGeom(id, 'fenetre', { x: window.screenX + window.outerWidth - 560, y: window.screenY + 80, w: 540, h: Math.min(900, window.outerHeight - 120) });
  const w = window.open('', `metreplan-${id}`, `popup=yes,width=${Math.round(g.w)},height=${Math.round(g.h)},left=${Math.round(g.x)},top=${Math.round(g.y)}`);
  if (!w) {
    st.toast('Le navigateur a bloqué la fenêtre séparée : autorisez les fenêtres pop-up pour ce site. La fenêtre est libérée à la place.', 'erreur');
    return st.setPanel(id, 'libre');
  }
  w.document.title = `${title} — MétréPlan+`;
  popups.set(id, w);
  st.setPanel(id, 'fenetre');
}

function PopoutWindow({ id, children }: { id: PanelId; children: ReactNode }) {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const w = popups.get(id);
    if (!w || w.closed) {
      useApp.getState().setPanel(id, 'fige');
      return;
    }
    const t = closeTimers.get(id);
    if (t) clearTimeout(t);
    const doc = w.document;
    let el = doc.getElementById('popout-root');
    if (!el) {
      // Recopie des feuilles de style de l'application
      doc.head.innerHTML = '<meta charset="utf-8">';
      document.querySelectorAll('style, link[rel="stylesheet"]').forEach((n) => {
        const c = n.cloneNode(true) as HTMLElement;
        if (c instanceof HTMLLinkElement) c.href = (n as HTMLLinkElement).href;
        doc.head.appendChild(c);
      });
      doc.body.className = 'popout';
      el = doc.createElement('div');
      el.id = 'popout-root';
      doc.body.appendChild(el);
    }
    setRoot(el);
    const remember = () => writeGeom(id, 'fenetre', { x: w.screenX, y: w.screenY, w: w.outerWidth, h: w.outerHeight });
    const onClose = () => {
      remember();
      popups.delete(id);
      // Fermeture par l'utilisateur : la fenêtre revient dans l'interface
      if (useApp.getState().panels[id] === 'fenetre') useApp.getState().setPanel(id, 'fige');
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, select')) return;
      const k = e.key.toLowerCase();
      const st = useApp.getState();
      if ((e.ctrlKey || e.metaKey) && k === 'z' && !e.shiftKey) (e.preventDefault(), st.undo());
      else if ((e.ctrlKey || e.metaKey) && (k === 'y' || (k === 'z' && e.shiftKey))) (e.preventDefault(), st.redo());
    };
    const onMainUnload = () => w.close();
    w.addEventListener('pagehide', onClose);
    w.addEventListener('keydown', onKey);
    window.addEventListener('pagehide', onMainUnload);
    return () => {
      w.removeEventListener('pagehide', onClose);
      w.removeEventListener('keydown', onKey);
      window.removeEventListener('pagehide', onMainUnload);
      // Fermeture différée : un remontage immédiat (mode strict de React) la conserve
      closeTimers.set(
        id,
        setTimeout(() => {
          if (useApp.getState().panels[id] === 'fenetre') return;
          remember();
          popups.delete(id);
          w.close();
        }, 60),
      );
    };
  }, [id]);
  return root ? createPortal(children, root) : null;
}

// --- Fenêtres libérées (flottantes) ---------------------------------------------

function FloatingWindow({ id, title, defaultGeom, children }: { id: PanelId; title: ReactNode; defaultGeom: Geom; children: ReactNode }) {
  const [g, setG] = useState(() => clamp(readGeom(id, 'libre', defaultGeom)));
  const gRef = useRef(g);
  gRef.current = g;
  const drag = (e: React.PointerEvent, kind: 'move' | 'resize') => {
    if ((e.target as HTMLElement).closest('button, input, select') && kind === 'move') return;
    e.preventDefault();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const g0 = gRef.current;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      const dy = ev.clientY - y0;
      setG(clamp(kind === 'move' ? { ...g0, x: g0.x + dx, y: g0.y + dy } : { ...g0, w: Math.max(260, g0.w + dx), h: Math.max(200, g0.h + dy) }));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.classList.remove('dragging');
      writeGeom(id, 'libre', gRef.current);
    };
    document.body.classList.add('dragging');
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  useEffect(() => {
    const r = () => setG((v) => clamp(v));
    window.addEventListener('resize', r);
    return () => window.removeEventListener('resize', r);
  }, []);
  return (
    <div className="float-win" style={{ left: g.x, top: g.y, width: g.w, height: g.h }} role="dialog" aria-label={typeof title === 'string' ? title : undefined}>
      <div className="float-title" onPointerDown={(e) => drag(e, 'move')} title="Glisser pour déplacer la fenêtre">
        {title}
      </div>
      <div className="float-body">{children}</div>
      <div className="float-resize" onPointerDown={(e) => drag(e, 'resize')} title="Glisser pour redimensionner" />
    </div>
  );
}

function clamp(g: Geom): Geom {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const w = Math.min(g.w, W - 20);
  const h = Math.min(g.h, H - 20);
  return { w, h, x: Math.max(0, Math.min(g.x, W - 80)), y: Math.max(0, Math.min(g.y, H - 40)) };
}

// --- Boutons de disposition -----------------------------------------------------

export function PanelModeButtons({ id, title }: { id: PanelId; title: string }) {
  const mode = useApp((s) => s.panels[id]);
  const setPanel = useApp.getState().setPanel;
  const btn = (m: PanelMode, icon: ReactNode, onClick = () => setPanel(id, m)) =>
    mode === m && m !== 'masque' ? null : (
      <button key={m} className="icon" title={m === 'fige' ? 'Figer la fenêtre dans l’interface' : m === 'libre' ? 'Libérer la fenêtre (flottante, déplaçable)' : m === 'fenetre' ? 'Ouvrir dans une fenêtre séparée (à placer sur un autre écran)' : 'Masquer la fenêtre'} onClick={onClick}>
        {icon}
      </button>
    );
  return (
    <span className="win-btns">
      {btn('fige', <Icon.epingle size={14} />)}
      {btn('libre', <Icon.flottant size={14} />)}
      {btn('fenetre', <Icon.fenetreExterne size={14} />, () => detachPanel(id, title))}
      {btn('masque', <Icon.fermer size={14} />)}
    </span>
  );
}

/** Entrées de menu « Affichage » pour une fenêtre. */
export function panelMenuItems(id: PanelId, title: string, current: PanelMode) {
  const setPanel = useApp.getState().setPanel;
  return (Object.keys(PANEL_MODE_LABELS) as PanelMode[]).map((m) => ({
    label: `${title} : ${PANEL_MODE_LABELS[m].toLowerCase()}`,
    checked: current === m,
    action: () => (m === 'fenetre' ? detachPanel(id, title) : setPanel(id, m)),
  }));
}

/** Rend le contenu d'une fenêtre selon sa disposition (hors disposition « figée », gérée par la grille). */
export function DetachedPanel({ id, title, head, children, defaultGeom, className }: { id: PanelId; title: string; head: ReactNode; children: ReactNode; defaultGeom: Geom; className: string }) {
  const mode = useApp((s) => s.panels[id]);
  if (mode === 'libre')
    return (
      <FloatingWindow id={id} title={head} defaultGeom={defaultGeom}>
        <div className={`win-content ${className}`}>{children}</div>
      </FloatingWindow>
    );
  if (mode === 'fenetre')
    return (
      <PopoutWindow id={id}>
        <div className={`popout-panel ${className}`} aria-label={title}>
          <div className="popout-head">{head}</div>
          {children}
        </div>
      </PopoutWindow>
    );
  return null;
}
