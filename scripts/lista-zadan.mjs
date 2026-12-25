// Lista zadań do panelu szybkie-kursiki. Po zmianie zadań (id zadań nie zmieniamy):
// node scripts/lista-zadan.mjs > ~/szybkie-kursiki/students/catalog/net-lab.json
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
const { catalog } = await vite.ssrLoadModule('/src/konto/catalog.ts');
console.log(JSON.stringify(catalog, null, 1));
await vite.close();
