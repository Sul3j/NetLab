/* Konto ucznia w narzędziach Szybkich Kursików. Źródło: szybkie-kursiki/students/client/sk-konto.js
   Ten plik jest KOPIOWANY do narzędzi (students/client/README.md), a nie ładowany ze strony głównej:
   jej awaria nie może zatrzymać narzędzia. Bez zależności.

   Zasady:
   - gość: moduł niczego nie zapisuje w przeglądarce i nic nie wysyła poza pytaniem „kto jest zalogowany”,
   - w localStorage są tylko login i dane konta pod kluczami „sk:acc:<login>:…”, nigdy tokeny,
   - każda kolejka należy do jednego loginu, a serwer odrzuca ją, gdy zalogowany jest ktoś inny,
   - brak odpowiedzi API na starcie = tryb gościa. */

const ACTIVE = 'sk:active'
const PREFIX = 'sk:acc:'
const CARRY = 'sk:carry'
const VERSION = 1
const MAX_QUEUE = 500
const BATCH = 50

const store = {
  get(key) { try { return localStorage.getItem(key) } catch { return null } },
  set(key, value) { try { localStorage.setItem(key, value) } catch { /* tryb prywatny lub brak miejsca */ } },
  json(key, fallback) { try { return JSON.parse(this.get(key)) ?? fallback } catch { return fallback } },
}

/** Usuwa z przeglądarki dane kont. Z loginem: zostawia dane tego konta. */
export function clearAccounts(exceptLogin = null) {
  try {
    const keep = exceptLogin && `${PREFIX}${exceptLogin}:`
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(PREFIX) && !(keep && key.startsWith(keep))) localStorage.removeItem(key)
    }
    if (!exceptLogin) localStorage.removeItem(ACTIVE)
  } catch { /* brak dostępu do localStorage */ }
}

export class Account {
  /**
   * tool: identyfikator narzędzia, portal: adres strony głównej,
   * guest: { read: () => [{ task, status?, score?, maxScore?, check? }], clear: () => void } – postępy bez konta
   */
  constructor({ tool, portal = 'https://szybkie-kursiki.pl', guest = null, timeout = 5000 }) {
    Object.assign(this, { tool, portal, guest, timeout })
    /** status: 'unknown' | 'guest' | 'student' | 'offline' (API nie odpowiada albo konta są wyłączone, działamy jak dla gościa) */
    this.state = { status: 'unknown', login: null, tasks: {}, pending: 0, offer: [] }
    this.listeners = new Set()
    this.retryDelay = 5000
  }

  // --- stan ---
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  update(patch) { this.state = { ...this.state, ...patch }; this.listeners.forEach((fn) => fn(this.state)) }
  key(name, login = this.state.login) { return `${PREFIX}${login}:${name}` }
  /** Prefiks kluczy narzędzia (szkice, kod): osobny dla konta, pusty dla gościa. */
  get scope() { return this.state.login ? this.key('data:') : '' }
  /** Czy warto chwilę poczekać na odpowiedź, zanim narzędzie się narysuje. Dla zwykłego gościa zawsze false. */
  get expected() { return Boolean(store.get(ACTIVE)) || this.carry() !== null }

  async request(path, body) {
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), this.timeout)
    try {
      const response = await fetch(`${this.portal}/api/v1/${path}`, {
        method: body ? 'POST' : 'GET', credentials: 'include', cache: 'no-store', signal: abort.signal,
        ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      })
      return { status: response.status, data: await response.json().catch(() => ({})) }
    } catch {
      return { status: 0, data: {} }
    } finally {
      clearTimeout(timer)
    }
  }

  start() {
    const refresh = () => { if (document.visibilityState === 'visible') this.refresh() }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    // wylogowanie w innej karcie tego narzędzia albo na stronie wylogowania
    window.addEventListener('storage', (e) => { if (e.key === ACTIVE || e.key === null) this.refresh() })
    return this.refresh()
  }

  refresh() {
    this.refreshing ??= this.load().finally(() => { this.refreshing = null })
    return this.refreshing
  }

  async load() {
    const { status, data } = await this.request('me')
    if (status !== 200 || !('student' in data)) {
      // Trwa praca zalogowanego ucznia: zostaje na koncie, a wyniki czekają w jego kolejce.
      if (this.state.status !== 'student') this.update({ status: 'offline' })
      return
    }
    const login = data.student?.login ?? null
    if (!login) return this.leave()
    clearAccounts(login)
    if (login === this.state.login) return this.flush()
    store.set(ACTIVE, login)
    const cached = store.json(this.key('tasks', login), {})
    const progress = await this.request('progress')
    const fresh = progress.status === 200 && progress.data.login === login
    if (progress.status === 401 || (progress.status === 200 && !fresh)) return this.leave()
    const tasks = fresh ? progress.data.tasks : cached
    for (const e of store.json(this.key('queue', login), [])) merge(tasks, e) // jeszcze niewysłane
    store.set(this.key('tasks', login), JSON.stringify(tasks))
    const asked = store.get(this.key('asked', login))
    this.update({ status: 'student', login, tasks, pending: this.queue(login).length,
      offer: fresh && !asked ? this.guestTasks().filter((t) => tasks[t.task]?.status !== 'completed') : [] })
    return this.flush()
  }

  leave() {
    clearAccounts()
    clearTimeout(this.retry)
    this.takeCarry() // wrócił bez zalogowania: edytor gościa i tak ma swoją treść
    this.update({ status: 'guest', login: null, tasks: {}, pending: 0, offer: [] })
  }

  // --- wyniki ---
  queue(login = this.state.login) { return store.json(this.key('queue', login), []) }
  setQueue(login, items) {
    store.set(this.key('queue', login), JSON.stringify(items.slice(-MAX_QUEUE)))
    if (login === this.state.login) this.update({ pending: items.length })
  }

  event({ task, status = 'completed', score = null, maxScore = null, check = 'auto' }, extra) {
    return { v: VERSION, id: crypto.randomUUID(), tool: this.tool, task, status, score, maxScore, check, ...extra }
  }

  /** Podejście albo ukończenie zadania. Dla gościa nic nie robi: jego postępy zapisuje samo narzędzie. */
  report(result) {
    const { login } = this.state
    if (!login || store.get(ACTIVE) !== login) return // konto wylogowane w innej karcie
    const event = this.event(result)
    const tasks = { ...this.state.tasks }
    merge(tasks, event)
    store.set(this.key('tasks'), JSON.stringify(tasks))
    this.update({ tasks })
    this.setQueue(login, [...this.queue(login), event])
    this.flush()
  }

  flush() {
    this.flushing ??= this.sendQueue().finally(() => { this.flushing = null })
    return this.flushing
  }

  /** true = kolejka pusta */
  async sendQueue() {
    clearTimeout(this.retry)
    const { login } = this.state
    while (login && login === this.state.login) {
      const batch = this.queue(login).slice(0, BATCH)
      if (!batch.length) { this.retryDelay = 5000; return true }
      const { status } = await this.request('events', { account: login, events: batch })
      if (status === 200 || status === 400 || status === 413) { // odrzuconych nie ponawiamy, bo zawsze będą błędne
        const sent = new Set(batch.map((e) => e.id))
        this.setQueue(login, this.queue(login).filter((e) => !sent.has(e.id)))
      } else if (status === 401 || status === 409) {
        setTimeout(() => this.refresh()) // sesja wygasła albo zalogował się ktoś inny
        return false
      } else {
        this.retry = setTimeout(() => this.flush(), this.retryDelay)
        this.retryDelay = Math.min(this.retryDelay * 2, 5 * 60_000)
        return false
      }
    }
    return !login
  }

  // --- postępy zapisane bez konta ---
  guestTasks() { try { return this.guest?.read() ?? [] } catch { return [] } }

  declineOffer() {
    store.set(this.key('asked'), '1')
    this.update({ offer: [] })
  }

  /** Dołącza je dopiero po zgodzie ucznia. Z trybu gościa znikają po potwierdzeniu zapisu przez serwer. */
  async acceptOffer() {
    const { login, offer } = this.state
    for (let i = 0; i < offer.length; i += BATCH) {
      const events = offer.slice(i, i + BATCH).map((t) => this.event(t, { imported: true }))
      const { status } = await this.request('events', { account: login, events })
      if (status !== 200 || login !== this.state.login) return false
    }
    const tasks = { ...this.state.tasks }
    offer.forEach((t) => merge(tasks, { status: 'completed', ...t }))
    store.set(this.key('tasks'), JSON.stringify(tasks))
    this.guest.clear()
    this.update({ tasks, offer: [] })
    return true
  }

  // --- logowanie ---
  /** carry: to, co uczeń ma właśnie w edytorze; wróci po zalogowaniu w tej samej karcie. */
  login(carry = null) {
    try { sessionStorage.setItem(CARRY, JSON.stringify(carry)) } catch { /* trudno */ }
    location.assign(`${this.portal}/konto/logowanie/?next=${encodeURIComponent(location.href)}`)
  }
  carry() { try { return sessionStorage.getItem(CARRY) } catch { return null } }
  takeCarry() {
    const raw = this.carry()
    try { sessionStorage.removeItem(CARRY) } catch { /* trudno */ }
    try { return JSON.parse(raw) } catch { return null }
  }

  /** 'ok' | 'unsent' (są niewysłane wyniki) | 'error' (serwer nie odpowiada, sesja nadal trwa) */
  async logout({ force = false } = {}) {
    if (!force) { await this.flush(); if (this.queue().length) return 'unsent' }
    const { status } = await this.request('logout', {})
    if (status !== 200) return 'error'
    this.leave()
    location.assign(`${this.portal}/konto/wylogowano/?next=${encodeURIComponent(location.href)}`)
    return 'ok'
  }
}

function merge(tasks, { task, status, score = null, maxScore = null }) {
  const old = tasks[task]
  tasks[task] = {
    status: old?.status === 'completed' ? 'completed' : status,
    attempts: (old?.attempts ?? 0) + 1,
    score: score === null ? old?.score ?? null : Math.max(score, old?.score ?? 0),
    maxScore: maxScore ?? old?.maxScore ?? null,
  }
}

// ---------------------------------------------------------------- przycisk w nagłówku i okna
const STYLE = `
:host { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; line-height: 1.4; }
:host([hidden]) { display: none; }
button { padding: 4px 6px; border: 0; border-radius: 6px; background: none; color: inherit; font: inherit; cursor: pointer; opacity: .8; }
button:hover { opacity: 1; text-decoration: underline; text-underline-offset: 3px; }
button:focus-visible { outline: 2px solid #4361ee; outline-offset: 1px; opacity: 1; }
b { font-weight: 600; }
small { font-size: 12px; opacity: .75; }
dialog { max-width: min(440px, calc(100vw - 32px)); padding: 22px; border: 1px solid #cbd3e1; border-radius: 14px; background: #fff; color: #172033; font-size: 15px; line-height: 1.5; }
dialog::backdrop { background: rgb(12 19 34 / .5); }
h2 { margin: 0 0 8px; font-size: 18px; }
p { margin: 0 0 14px; }
.row { display: flex; flex-wrap: wrap; gap: 10px; }
.row button { padding: 9px 15px; border: 1px solid #b9c3d6; border-radius: 9px; opacity: 1; }
.row button.main { border-color: #4361ee; background: #4361ee; color: #fff; }
`

/** <sk-konto>: wstaw w nagłówku i wywołaj element.connect(account, () => zawartość edytora). */
export class AccountElement extends (globalThis.HTMLElement ?? class {}) {
  connect(account, getCarry = () => null) {
    if (!this.shadowRoot) {
      const root = this.attachShadow({ mode: 'open' })
      root.innerHTML = `<style>${STYLE}</style><span part="bar"></span><dialog aria-labelledby="t"></dialog>`
      this.bar = root.querySelector('span')
      this.dialog = root.querySelector('dialog')
    }
    this.account = account
    this.getCarry = getCarry
    this.disconnect()
    this.unsubscribe = account.subscribe(() => this.render())
    this.render()
  }

  disconnect() { this.unsubscribe?.(); this.unsubscribe = null }

  render() {
    const { status, login, pending, offer } = this.account.state
    this.hidden = status === 'unknown' || status === 'offline' // konta wyłączone na serwerze = też 'offline'
    this.bar.replaceChildren()
    if (status === 'student') {
      const name = document.createElement('b')
      name.textContent = login
      this.bar.append(name)
      if (pending) {
        const note = document.createElement('small')
        note.textContent = ` (niewysłane: ${pending})`
        this.bar.append(note)
      }
      this.bar.append(this.button('Wyloguj', () => this.logout()))
    } else {
      this.bar.append(this.button('Zaloguj się, aby zapisać postępy', () => this.account.login(this.getCarry())))
    }
    if (offer.length && !this.dialog.open) this.askToJoin(login, offer.length)
    if (status !== 'student' && this.dialog.open) this.dialog.close()
  }

  button(text, onClick, main = false) {
    const el = document.createElement('button')
    el.type = 'button'
    el.textContent = text
    if (main) el.className = 'main'
    el.addEventListener('click', onClick)
    return el
  }

  ask(title, text, buttons, onCancel = () => {}) {
    const h = document.createElement('h2')
    h.id = 't'
    h.textContent = title
    const p = document.createElement('p')
    p.textContent = text
    const row = document.createElement('div')
    row.className = 'row'
    row.append(...buttons)
    this.dialog.replaceChildren(h, p, row)
    this.dialog.oncancel = onCancel
    if (!this.dialog.open) this.dialog.showModal()
  }

  askToJoin(login, count) {
    const no = () => { this.dialog.close(); this.account.declineOffer() }
    this.ask('Czy to Twoje postępy?',
      `W tej przeglądarce są postępy zapisane bez konta (zadania: ${count}). Mogą należeć do innej osoby. ` +
      `Jeśli są Twoje, dołącz je do konta ${login}. Wtedy znikną z trybu bez konta.`,
      [this.button('Nie są moje', no, true), this.button('Są moje, dołącz', async () => {
        if (await this.account.acceptOffer()) this.dialog.close()
        else this.ask('Nie udało się dołączyć', 'Postępy bez konta zostały na swoim miejscu. Spróbuj ponownie po odświeżeniu strony.',
          [this.button('Zamknij', () => { this.dialog.close(); this.account.update({ offer: [] }) }, true)])
      })], no)
  }

  async logout(force = false) {
    const close = this.button(force ? 'Zamknij' : 'Anuluj', () => this.dialog.close(), true)
    const result = await this.account.logout({ force })
    if (result === 'unsent') {
      this.ask('Są niewysłane wyniki', `Nie udało się jeszcze zapisać wyników na koncie (${this.account.queue().length}). Po wylogowaniu przepadną.`,
        [close, this.button('Wyloguj mimo to', () => this.logout(true))])
    } else if (result === 'error') {
      this.ask('Nie udało się wylogować', 'Serwer nie odpowiada, więc sesja nadal trwa. Spróbuj ponownie. Na wspólnym komputerze zamknij całą przeglądarkę.', [close])
    }
  }
}

if (globalThis.customElements && !customElements.get('sk-konto')) customElements.define('sk-konto', AccountElement)
