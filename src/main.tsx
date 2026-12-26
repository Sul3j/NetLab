import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { account } from './konto';

const RELOADED = 'sk:zmiana-konta';
const session = {
  get: () => { try { return sessionStorage.getItem(RELOADED) !== null; } catch { return false; } },
  set: (on: boolean) => { try { if (on) sessionStorage.setItem(RELOADED, '1'); else sessionStorage.removeItem(RELOADED); } catch { /* tryb prywatny */ } },
};

async function main() {
  // Gość nie czeka na nic. Czekamy (najwyżej 2 s), gdy uczeń właśnie się logował albo był tu zalogowany.
  // Po przeładowaniu z powodu zmiany konta czekamy na odpowiedź do końca, żeby nie przeładowywać w kółko.
  const wait = account.expected;
  const reloaded = session.get();
  session.set(false);
  const started = account.start();
  if (reloaded) await started;
  else if (wait) await Promise.race([started, new Promise((r) => setTimeout(r, 2000))]);

  const [{ default: App }, { LOGIN }] = await Promise.all([import('./App'), import('./konto/storage')]);
  const root = createRoot(document.getElementById('root')!);
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );

  // Zmiana konta: nowa strona, żeby w pamięci nie zostało nic po poprzedniej osobie
  let gone = false;
  const check = () => {
    if (gone || account.state.login === LOGIN) return;
    gone = true;
    root.unmount();
    // Przycisk „Wyloguj” sam przechodzi zaraz na stronę główną; wtedy przeładowanie tylko by przeszkodziło
    if (!leaving) restart();
  };
  const restart = () => {
    session.set(true);
    location.reload();
  };
  // „Wstecz” po wylogowaniu: przeglądarka przywraca z pamięci starą, już pustą stronę
  window.addEventListener('pageshow', (e) => { if (e.persisted && gone) restart(); });
  let leaving = false;
  const logout = account.logout.bind(account);
  account.logout = async (o) => {
    leaving = true;
    try {
      return await logout(o);
    } finally {
      leaving = false;
    }
  };
  account.subscribe(check);
  check();
}

void main();
