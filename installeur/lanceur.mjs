// Lanceur Windows de MétréPlan+ : démarre le serveur local en arrière-plan
// (s'il ne tourne pas déjà) puis ouvre l'application dans le navigateur.
// « lanceur.mjs --arreter » arrête le serveur.

import { spawn, execFile } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3001);
const URL_APP = `http://localhost:${PORT}/`;
const donnees = process.env.METREPLAN_DATA ?? join(process.env.LOCALAPPDATA ?? process.env.HOME ?? ici, 'MetrePlanPlus');
mkdirSync(donnees, { recursive: true });
const fichierPid = join(donnees, 'serveur.pid');

const enMarche = async () => {
  try {
    const r = await fetch(`${URL_APP}api/sante`, { signal: AbortSignal.timeout(800) });
    return r.ok;
  } catch {
    return false;
  }
};

const ouvrir = () => {
  if (process.platform === 'win32') execFile('cmd', ['/c', 'start', '', URL_APP], { windowsHide: true });
  else execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [URL_APP]);
};

if (process.argv.includes('--arreter')) {
  if (existsSync(fichierPid)) {
    try {
      process.kill(Number(readFileSync(fichierPid, 'utf8')));
    } catch {
      /* déjà arrêté */
    }
    rmSync(fichierPid, { force: true });
  }
  process.exit(0);
}

if (!(await enMarche())) {
  const journal = openSync(join(donnees, 'serveur.log'), 'a');
  const p = spawn(process.execPath, [join(ici, 'serveur', 'server.mjs'), '--production'], {
    cwd: ici,
    env: { ...process.env, METREPLAN_DATA: donnees, PORT: String(PORT), NODE_ENV: 'production', NODE_NO_WARNINGS: '1' },
    detached: true,
    stdio: ['ignore', journal, journal],
    windowsHide: true,
  });
  writeFileSync(fichierPid, String(p.pid));
  p.unref();
  // Le premier lancement crée le projet de démonstration : quelques secondes
  for (let i = 0; i < 60 && !(await enMarche()); i++) await new Promise((r) => setTimeout(r, 500));
}
ouvrir();
