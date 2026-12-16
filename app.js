"use strict";
(() => {
const { MONTHS, YEARS, LAST, GROUPS } = Budzet;
// Zapisy z poprzednich wersji (najnowszy pierwszy) zostają nietknięte
const OLD_KEY = "budzet-domowy", OLD_KEYS = ["budzet-domowy-3", "budzet-domowy-2", OLD_KEY];
const KEY = "budzet-domowy-4";
const FULL = ["styczeń","luty","marzec","kwiecień","maj","czerwiec","lipiec","sierpień","wrzesień","październik","listopad","grudzień"];
const SHORT = ["sty","lut","mar","kwi","maj","cze","lip","sie","wrz","paź","lis","gru"];
const mi = m => Number(m.slice(5)) - 1;
const full = m => FULL[mi(m)] + " " + m.slice(0, 4);
const short = m => SHORT[mi(m)] + " " + m.slice(0, 4);
const NB = " ";

let S = null;             // wszystkie dane
let R = null;             // wyniki obliczeń
let view = "start";
let cur = startMonth();
const opened = new Set(); // rozwinięte zasady kategorii
const openedDebts = new Set(); // rozwinięte poprawianie długów
const openedSpent = new Set(); // rozwinięte listy wydatków w widoku miesiąca
let lastDay = "";              // dzień, dla którego narysowano ekran
let fMonth = null, fCat = "";  // filtry listy wydatków (fMonth: null = bieżący miesiąc, "" = wszystkie)

function startMonth() {
  const d = new Date(), k = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  return k < MONTHS[0] ? MONTHS[0] : k > LAST ? LAST : k;
}

/* ---------- Liczby ---------- */
function plain(n) {
  const a = Math.abs(n), dec = Number.isInteger(a) ? "" : "," + a.toFixed(2).split(".")[1];
  return (n < 0 ? "−" : "") + String(Math.floor(a)).replace(/\B(?=(\d{3})+$)/g, NB) + dec;
}
const zl = n => plain(n) + NB + "zł";
const signed = n => (n > 0 ? "+" : "") + zl(n);
const sign = n => n < 0 ? "neg" : n > 0 ? "pos" : "";
function parse(t) {
  const x = t.replace(/[\s  ]|zł/g, "").replace(",", ".");
  return /^\d{1,9}(\.\d{0,2})?$/.test(x) ? Number(x) : NaN;
}

/* ---------- Budowanie strony ---------- */
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const k in props || {}) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), props[k]);
    else if (k in e) e[k] = props[k];
    else e.setAttribute(k, props[k]);
  }
  e.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false));
  return e;
}
function svg(tag, at, ...kids) {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const k in at) e.setAttribute(k, at[k]);
  e.append(...kids);
  return e;
}
// Powiązania: po każdej zmianie odświeżają się same liczby, bez gubienia kursora
let binds = [];
function bind(f) { binds.push(f); f(); }
function live(tag, cls, text, val) {
  const e = h(tag);
  bind(() => { e.textContent = text(); e.className = (cls + " " + (val ? sign(val()) : "")).trim(); });
  return e;
}
function patch() { if (!S) return; R = Budzet.calc(S); binds.forEach(f => f()); }
// Zatwierdza kwotę, która jest właśnie wpisywana
function flush() { const a = document.activeElement; if (a && a.matches("input")) a.blur(); }
function render(keepScroll) {
  // Po przerysowaniu wraca zaznaczenie na ten sam przycisk (ważne dla klawiatury)
  const a = document.activeElement, tag = a && a.matches("main button, main select, main summary, main input[type=checkbox]") && a.tagName;
  const label = e => e.getAttribute("data-key") || e.getAttribute("aria-label") || e.textContent;
  const was = tag && label(a), nth = tag && [...document.querySelectorAll("main " + tag)].filter(e => label(e) === was).indexOf(a);
  flush();
  // Nowy dzień albo miesiąc: ekran przechodzi na bieżący miesiąc
  const was0 = lastDay.slice(0, 7), now0 = today().slice(0, 7);
  if (lastDay && was0 !== now0) { if (cur === was0 || was0 < MONTHS[0]) cur = startMonth(); if (fMonth === was0) fMonth = now0; }
  lastDay = today();
  const y = scrollY, main = document.getElementById("main");
  // Przycisk „Wstecz” w telefonie wraca do poprzedniej zakładki zamiast zamykać aplikację
  if (shown && shown !== view && !goingBack) {
    if (history.state && history.state.dlg) history.replaceState({ v: view }, ""); // krok po zamkniętym oknie zajmuje nowa zakładka
    else { history.replaceState({ v: shown, y }, ""); history.pushState({ v: view }, ""); }
  }
  shown = view;
  binds = [];
  Budzet.reach(view === "tabela" ? (tabYear || startMonth().slice(0, 4)) + "-12" : cur); // daleki miesiąc, np. z końca kredytu
  R = Budzet.calc(S);
  main.className = view === "tabela" ? "wide" : view === "start" ? "duo" : "";
  main.replaceChildren(...VIEWS[view].draw().filter(Boolean));
  document.querySelectorAll("#nav button").forEach(b => {
    const v = b.getAttribute("data-v");
    v === view || (v === "wiecej" && VIEWS[view].about) ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
  });
  scrollTo(0, keepScroll ? y : 0);
  if (tag && keepScroll) {
    const e = [...main.querySelectorAll(tag)].filter(e => label(e) === was)[nth];
    if (e) e.focus({ preventScroll: true });
  }
}

let shown = "", goingBack = false, skipPop = false;
const topDialog = () => [...document.querySelectorAll("dialog[open]")].pop();
const dialogStep = () => {
  if (history.state && history.state.dlg) return;
  history.replaceState({ v: shown, y: scrollY }, ""); // miejsce na ekranie pod oknem
  history.pushState({ v: shown, dlg: true }, "");
};
// Otwarte okno ma własny krok w historii, żeby „Wstecz” zamknął najpierw okno, także na pierwszym ekranie
function openDialog(dlg) {
  dlg.showModal();
  if (!S || !shown) return;
  dialogStep();
  dlg.addEventListener("close", () => { if (!skipPop && !topDialog() && history.state && history.state.dlg) { skipPop = true; history.back(); } });
}
history.scrollRestoration = "manual";
addEventListener("popstate", e => {
  const v = e.state && e.state.v;
  // Cofnięcie po zamknięciu okna dociera z opóźnieniem. Jeśli w tym czasie otwarto następne, dostaje własny krok.
  if (skipPop) { skipPop = false; if (topDialog()) dialogStep(); return; }
  if (!S || !shown) return;
  const dlg = topDialog();
  if (dlg) {
    // Tak samo jak „Anuluj”: okno z niezapisanym wpisem najpierw pyta
    if (dlg.dispatchEvent(new Event("cancel", { cancelable: true }))) dlg.close();
    if (topDialog()) dialogStep();
    return;
  }
  if (e.state && e.state.dlg) return history.back(); // krok po oknie, którego już nie ma
  goingBack = true; fBack = null; view = VIEWS[v] ? v : "start"; render(); goingBack = false;
  scrollTo(0, (e.state && e.state.y) || 0);
});

let toastTimer;
function toast(text, action, fn) {
  const t = document.getElementById("toast");
  t.replaceChildren(text, action ? h("button", { onclick: () => { flush(); t.className = ""; fn(); } }, action) : "");
  t.className = "on";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.className = "", action || String(text).length > 70 ? 9000 : 4000);
}

/* ---------- Automatyczne kopie (IndexedDB) ----------
   Druga pamięć w tym urządzeniu: jedna kopia na dzień ze zmianami plus kopie sprzed ryzykownych kroków.
   S.saved to chwila ostatniej zmiany: po niej wiadomo, który zapis jest nowszy. */
const DAYS = 14, EXTRA = 5;
let dbOpen = null;
function db() {
  if (!dbOpen) {
    const p = dbOpen = new Promise((ok, bad) => {
      const q = indexedDB.open("budzet-domowy-kopie", 1);
      q.onupgradeneeded = () => q.result.createObjectStore("kopie", { keyPath: "id" });
      q.onsuccess = () => {
        q.result.onclose = q.result.onversionchange = () => { q.result.close(); if (dbOpen === p) dbOpen = null; };
        ok(q.result);
      };
      q.onerror = () => bad(q.error);
    });
  }
  return dbOpen;
}
async function store(mode, work, again) {
  let timer;
  try {
    return await Promise.race([
      db().then(d => new Promise((ok, bad) => {
        const t = d.transaction("kopie", mode), q = work(t.objectStore("kopie"));
        t.oncomplete = () => ok(q && q.result);
        t.onerror = t.onabort = () => bad(t.error);
      })),
      new Promise((_, bad) => { timer = setTimeout(() => bad(new Error("brak odpowiedzi")), 4000); })
    ]);
  } catch (e) {
    dbOpen = null; // zerwane połączenie: jedna ponowna próba na nowym
    if (again) throw e;
    return store(mode, work, true);
  } finally { clearTimeout(timer); }
}
// Lista od najnowszej; null = pamięć kopii nie działa
const autoList = () => store("readonly", s => s.getAll()).then(l => l.sort((a, b) => b.time - a.time)).catch(() => null);
async function putCopy(rec) {
  await store("readwrite", s => { s.put(rec); });
  const all = await autoList() || [];
  const old = [...all.filter(r => !r.why).slice(DAYS), ...all.filter(r => r.why).slice(EXTRA)];
  if (old.length) await store("readwrite", s => { old.forEach(r => s.delete(r.id)); }).catch(() => {});
}
// Bez „why”: kopia dnia. Z „why”: osobna kopia sprzed ryzykownego kroku. Zwraca, czy dane są bezpieczne.
async function keep(why) {
  if (!S && !why) return true;
  const rec = { id: why ? "przed-" + Date.now() : today(), time: Date.now(), why: why || "", saved: S ? S.saved : 0, text: S && JSON.stringify(S) };
  try {
    if (!rec.text) { // ekran powitalny: ocal dzisiejszą kopię, zanim zastąpią ją nowe dane
      const list = await autoList();
      if (!list) return false;
      const last = list.find(r => r.id === today());
      if (!last) return true;
      rec.text = last.text; rec.time = last.time; rec.saved = last.saved;
    }
    await putCopy(rec);
    return true;
  } catch (e) { return false; }
}
const safeToReplace = async why => await keep(why) ||
  confirm("Nie udało się odłożyć obecnych danych na listę automatycznych kopii.\n\nNajbezpieczniej kliknąć „Anuluj” i najpierw zapisać kopię do pliku. Kontynuować mimo to?");
let keepTimer = 0;
function keepSoon() { clearTimeout(keepTimer); keepTimer = setTimeout(() => { keepTimer = 0; keep(); }, 800); }
function keepNow() { if (!keepTimer) return Promise.resolve(); clearTimeout(keepTimer); keepTimer = 0; return keep(); }
// Przed pierwszą zmianą dnia odkłada stan z początku dnia, jeśli nie ma go jeszcze w żadnej kopii
let startedDay = "";
function keepDayStart(text) {
  const day = today();
  if (startedDay === day || !text) return;
  startedDay = day;
  let saved;
  try { saved = JSON.parse(text).saved || 0; } catch (e) { return; }
  autoList().then(l => {
    if (l && !l.some(r => r.id === "start-" + day || (r.id !== day && r.saved === saved))) return putCopy({ id: "start-" + day, time: Date.now(), why: "stan sprzed pierwszej zmiany tego dnia", saved, text });
  }).catch(() => {});
}
// Po otwarciu: uzupełnia kopię, gdy jest starsza, a gdy jest nowsza niż główny zapis, pyta
async function compareCopies() {
  const data = S, list = await autoList();
  if (!list || S !== data) return;
  const best = list.reduce((a, r) => !a || (r.saved || 0) > (a.saved || 0) ? r : a, null);
  if (!best || (best.saved || 0) < S.saved) return keep();
  if (best.saved === S.saved || !best.saved) return;
  // Najpierw osobna kopia, żeby nowsze dane nie przepadły niezależnie od odpowiedzi
  try { await putCopy({ ...best, id: "przed-" + Date.now(), why: "nowsza niż główny zapis" }); } catch (e) { return; }
  if (confirm("Ostatnim razem główny zapis się nie udał, ale w automatycznej kopii z " + when(best.time) + " są nowsze dane.\n\nPrzywrócić je?")) restore(best, true);
  else save();
}
const when = t => new Date(t).toLocaleString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
async function restore(rec, sure) {
  let data;
  try { data = Budzet.normalize(JSON.parse(rec.text)); }
  catch (e) { return alert("Tej kopii nie da się odczytać. Wybierz inną."); }
  if (S && !sure && !confirm("Przywrócić dane z " + when(rec.time) + "?\n\nZastąpią obecne dane. Obecne zostaną odłożone na tę listę, więc będzie można do nich wrócić.")) return;
  if (!await safeToReplace("przed przywróceniem innej kopii")) return;
  S = data; fMonth = null; fCat = "";
  if (save()) { view = "start"; start(); toast("Przywrócono dane z " + when(rec.time) + "."); }
}
const copyRow = r => h("div", { className: "exp auto" },
  h("div", { className: "nm" }, when(r.time), h("div", { className: "sub" }, r.why || "ostatni stan z tego dnia")),
  h("button", { className: "btn", type: "button", "aria-label": "Przywróć dane z " + when(r.time), onclick: () => restore(r) }, "Przywróć"));
function autoCard() {
  const box = h("div", null, h("p", { className: "soft" }, "Wczytuję listę…"));
  keepNow().then(autoList).then(list => box.replaceChildren(...(!list
    ? [h("p", { className: "neg" }, "Automatyczne kopie teraz nie działają w tej przeglądarce. Zapisuj kopię do pliku.")]
    : list.length ? list.map(copyRow)
    : [h("p", { className: "soft" }, "Nie ma jeszcze automatycznych kopii. Pierwsza powstanie po najbliższej zmianie.")])));
  return h("section", { className: "card" }, h("h2", null, "Automatyczne kopie w tym urządzeniu"),
    h("p", { className: "soft" }, "Aplikacja sama zapisuje kopię w każdym dniu, w którym coś zmienisz, i trzyma " + DAYS + " ostatnich dni. Po pomyłce możesz wrócić do stanu z wcześniejszego dnia."),
    h("p", { className: "small soft" }, "Nie zastępują pliku: zgubienie telefonu albo wyczyszczenie danych przeglądarki usunie też te kopie."), box);
}

/* ---------- Zapis ---------- */
const localText = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
function save() {
  if (!S) return false;
  keepDayStart(localText());
  S.saved = Math.max(Date.now(), (S.saved || 0) + 1);
  keepSoon();
  try { localStorage.setItem(KEY, JSON.stringify(S)); return true; }
  catch (e) { alert("Nie udało się zapisać danych w tym urządzeniu. Zrób kopię zapasową (zakładka Kopia), zanim zamkniesz aplikację."); return false; }
}
function commit(redraw) { save(); redraw ? render(true) : patch(); }

/* ---------- Pole kwoty ---------- */
function money(o) {
  const raw = () => { const v = o.get(); return v === null ? "" : String(v).replace(".", ","); };
  const i = h("input", { type: "text", inputMode: "decimal", autocomplete: "off", "aria-label": o.label });
  let before = "", active = false;
  bind(() => {
    i.disabled = !!(o.locked && o.locked());
    if (!active) { const v = o.get(); i.value = v === null ? "" : plain(v); }
  });
  i.addEventListener("focus", () => { active = true; before = i.value = raw(); i.select(); });
  i.addEventListener("blur", () => {
    if (!active) return;
    active = false;
    const t = i.value.trim();
    if (t !== before) {
      if (t === "" && o.empty) { o.empty(); return commit(); }
      const v = parse(t);
      if (Number.isNaN(v)) toast("Wpisz samą kwotę, np. 1450 albo 99,50 (bez minusa).");
      else { o.set(v); return commit(); }
    }
    patch();
  });
  i.addEventListener("keydown", e => {
    if (e.key === "Escape") { i.value = before; i.blur(); }
    else if (o.keys && o.keys(e)) e.preventDefault();
    else if (e.key === "Enter") i.blur();
  });
  return i;
}
const moneyBox = o => h("span", { className: "money" }, money(o));
const isClosed = m => !!(S.months[m] && S.months[m].closed);
const row = m => R.rows[MONTHS.indexOf(m)];

/* Pole kwoty w konkretnym miesiącu */
const cellOpts = (c, m, keys) => ({
  label: c.name + ", " + full(m), keys,
  get: () => Budzet.value(S, c, m),
  set: v => { if (!putValue(c, m, v)) toast(HAS_EXTRA, "Otwórz Długi", () => go("dlugi")); },
  empty: () => { if (!putValue(c, m, null)) toast(HAS_EXTRA, "Otwórz Długi", () => go("dlugi")); },
  locked: () => isClosed(m)
});
// Miesiąc z nadpłatą: zmiana samej kwoty zgubiłaby nadpłatę, a raty zostałyby przeliczone. Kwotę spłaty całości można poprawić wprost.
const HAS_EXTRA = "W tym miesiącu jest nadpłata. Usuń ją w „Długach” i wpisz od nowa.";
const extrasIn = (c, m) => Budzet.extras(S, c).filter(x => x.m === m);
function putValue(c, m, v) {
  if (!extrasIn(c, m).length) { Budzet.setValue(S, c, m, v); return true; }
  return v === Budzet.value(S, c, m) || !!v && Budzet.fixPayoff(S, c, m, v);
}
const undoBtn = (c, m, tab) => h("button", {
  className: "undo", type: "button", tabIndex: tab, title: "Przywróć kwotę domyślną",
  "aria-label": "Przywróć kwotę domyślną: " + c.name + ", " + full(m),
  onclick: () => { if (isClosed(m)) return; if (extrasIn(c, m).length) return removeExtra(c.id, m); Budzet.setValue(S, c, m, null); commit(); }
}, "↺");

/* ---------- Dodawanie pozycji ---------- */
function addCategory(props) {
  const id = "wlasna-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const c = { id, group: "", name: "", amount: 0, est: false, minus: false, hint: "", from: "", to: "", off: [], changes: [], debt: null, day: 0, end: "", before: null, extras: [], track: props.group === "zycie", ...props };
  // „Mniej na ratach…” ma zostać na końcu swojej grupy
  const i = S.categories.findIndex(x => x.group === c.group && x.minus);
  S.categories.splice(i < 0 ? S.categories.length : i, 0, c);
  return c;
}
// Przycisk, który rozwija formularz i zwija go po „Anuluj”
function folded(label, cls, build) {
  const box = h("div", { className: "addbox" });
  const close = () => box.replaceChildren(h("button", { className: "btn " + cls, type: "button", onclick: () => {
    box.replaceChildren(build(close));
    box.querySelector("input").focus();
  } }, label));
  close();
  return box;
}
const formBtns = (label, add, close) => h("div", { className: "btns" },
  h("button", { className: "btn main", type: "button", onclick: () => { flush(); add(); } }, label),
  h("button", { className: "btn", type: "button", onclick: close }, "Anuluj"));
const draftMoney = (d, key, label) => moneyBox({ label, get: () => d[key], set: v => { d[key] = v; }, empty: () => { d[key] = null; } });

const ADD_LABEL = { przychody: "+ Stały przychód co miesiąc", mieszkanie: "+ Dodaj rachunek", zycie: "+ Dodaj kategorię", raty: "+ Dodaj ratę" };
// Kategoria o tej samej nazwie w grupie (wielkość liter bez znaczenia)
// Zmiana kwoty „od miesiąca”, która obowiązuje teraz (jeśli jest); inaczej liczy się kwota podstawowa
const amountNow = c => c.changes.filter(x => x.from <= startMonth() && !x.last).pop(); // bez wyrównania ostatniej raty
const sameName = (group, n, m) => S.categories.find(c => c.group === group && !(m && isEnded(c, m)) && c.name.trim().toLocaleLowerCase("pl") === n.toLocaleLowerCase("pl"));
function addEntry(g, m) {
  const life = g.id === "zycie", inc = g.id === "przychody";
  return folded(ADD_LABEL[g.id], "", close => {
    const d = { amount: null };
    const name = h("input", { type: "text", maxLength: 60, placeholder: inc ? "Np. pensja, korepetycje" : life ? "Np. zwierzęta, rozrywka" : "" });
    const track = h("input", { type: "checkbox", checked: true });
    const when = h("select", { onchange: () => { track.checked = when.value !== "raz"; } },
      !inc && h("option", { value: "raz" }, "tylko " + full(m)),
      h("option", { value: "stale", selected: life || inc }, "co miesiąc, od: " + full(m)));
    return h("div", { className: "rules" },
      h("label", null, "Nazwa", name),
      h("div", { className: "field" }, life ? "Planowana kwota na miesiąc (możesz zostawić puste)" : "Kwota", h("div", null, draftMoney(d, "amount", "Kwota nowej pozycji"))),
      h("label", null, "Kiedy", when),
      life && h("label", { className: "check" }, track, "Liczona z wydatków bieżących"),
      formBtns("Dodaj", () => {
        const n = name.value.trim();
        if (!n) return toast("Najpierw wpisz nazwę.");
        if (!d.amount && !life) return toast("Wpisz kwotę większą niż 0.");
        const twin = sameName(g.id, n, m);
        if (twin && (life || inc || Budzet.value(S, twin, m))) return toast("Kategoria „" + n + "” już istnieje. Kwotę możesz w niej zmienić.");
        const c = addCategory({ group: g.id, name: n, amount: d.amount || 0, from: m, to: when.value === "raz" ? m : "", track: life && track.checked });
        if (!d.amount) openEmpty.add(m + g.id); // pozycja z 0 zł nie może od razu zniknąć w zwiniętej liście
        commit(true);
        toast("Dodano: " + n + (d.amount ? ", " + zl(d.amount) : "") + ".", "Cofnij", () => {
          if (!catOf(c.id) || S.expenses.some(e => e.cat === c.id) || S.incomes.some(e => e.cat === c.id) || isClosed(m)) return toast("Nie można już cofnąć. Usuń pozycję przyciskiem ⋯.");
          S.categories = S.categories.filter(x => x.id !== c.id);
          for (const x in S.months) delete S.months[x].ov[c.id];
          commit(true);
        });
      }, close));
  });
}

/* ---------- Wydatki bieżące ---------- */
const isoDay = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const today = () => isoDay(new Date());
const okDate = t => Budzet.isDate(t) && t >= "2020" && t.slice(0, 7) <= LAST;
const catOf = id => S.categories.find(c => c.id === id);
const inPlan = m => MONTHS.includes(m);
const byNewest = (a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : a.id.slice(2) < b.id.slice(2) ? 1 : -1; // w id jest czas dodania
const total = list => Math.round(list.reduce((a, e) => a + e.amount, 0) * 100) / 100;

// Wydatki i przychody mają to samo okno, tę samą listę i te same zasady. inc: true = przychód.
const isEnded = (c, m) => !!c.to && m > c.to;
const listOf = inc => inc ? S.incomes : S.expenses;
const isIncome = e => S.incomes.some(x => x.id === e.id);
const putEntry = (e, inc) => inc ? Budzet.putIncome(S, e) : Budzet.putExpense(S, e);
const dropEntry = (id, inc) => inc ? Budzet.removeIncome(S, id) : Budzet.removeExpense(S, id);
const KIND = {
  out: { title: "Dodaj wydatek", edit: "Popraw wydatek", name: "Np. zwierzęta, rozrywka", note: "Np. Biedronka, buty dla syna" },
  in: { title: "Dodaj przychód", edit: "Popraw przychód", name: "Np. sprzedaż rzeczy, zlecenia", note: "Np. rower z ogłoszenia" }
};
// edit: poprawiany wpis; like: kwota, kategoria, opis i data do podpowiedzenia w nowym
function entryForm(edit, like, income) {
  const from = edit || like;
  let inc = !!income;
  const date = h("input", { type: "date", required: true, value: from && from.date ? from.date : today() });
  const amount = h("input", { type: "text", inputMode: "decimal", autocomplete: "off", placeholder: "0,00", value: from && from.amount ? String(from.amount).replace(".", ",") : "" });
  const NEW = "+", newName = h("input", { type: "text", maxLength: 60, autocomplete: "off" });
  const newBox = h("label", { hidden: true }, "Nazwa nowej kategorii", newName);
  const chips = h("div", { className: "chips pick", role: "group", "aria-label": "Kategoria" });
  const cat = { value: "", focus: () => chips.firstChild.focus() };
  const note = h("input", { type: "text", maxLength: 120, autocomplete: "off", value: from && from.note || "" });
  const head = h("h2"), info = h("p", { className: "small soft" }), msg = h("p", { className: "msg", role: "status" });
  // Przychód w kategorii z planem: część planu (np. pensja) czy coś ponad plan
  const extra = h("select", null, h("option", { value: "" }, "część planu"), h("option", { value: "1" }, "dodatkowo, ponad plan"));
  const extraBox = h("label", { hidden: true }, "Ta wpłata to", extra);
  let extraFor = edit ? edit.cat : "";
  if (edit && edit.extra) extra.value = "1";
  const say = (text, bad) => { msg.textContent = text; msg.className = "msg " + (bad ? "neg" : "pos"); };
  const check = () => {
    const m = date.value.slice(0, 7), c = catOf(cat.value), plan = inc && c && inPlan(m) ? Budzet.plan(S, c, m) : 0, t = [];
    if (inPlan(m) && m !== today().slice(0, 7)) t.push("Ten wpis trafi do miesiąca: " + full(m) + ".");
    if (date.value && !inPlan(m)) t.push("Budżet zaczyna się w styczniu 2027. Ten wpis zapisze się na liście, ale nie zmieni budżetu.");
    extraBox.hidden = !plan;
    // Kwota wpisana ręcznie w pustej kategorii to zwykle wcześniejsza wpłata, więc nowa ma się doliczyć
    if (plan && extraFor !== c.id) { extra.value = Budzet.baseValue(S, c, m) ? "" : "1"; extraFor = c.id; }
    if (plan) t.push("Plan w kategorii „" + c.name + "” (" + full(m) + "): " + zl(plan) + ". „Część planu” go wypełnia, np. pensja. „Dodatkowo” dolicza się do niego.");
    info.textContent = t.join(" ");
  };
  const pickCat = id => {
    cat.value = id; newBox.hidden = id !== NEW;
    for (const b of chips.children) b.setAttribute("aria-pressed", String(b.value === id));
    check();
    if (id === NEW) newName.focus();
  };
  const chipOf = (id, text) => h("button", { type: "button", value: id, "aria-pressed": String(cat.value === id), onclick: () => pickCat(id) }, text);
  const setKind = (x, keepCat) => {
    inc = x;
    const k = inc ? KIND.in : KIND.out, m = date.value.slice(0, 7);
    for (const b of seg.children) b.setAttribute("aria-pressed", String((b.value === "in") === inc));
    head.textContent = edit ? k.edit : k.title;
    newName.placeholder = k.name; note.placeholder = k.note;
    const cats = S.categories.filter(c => ((inc ? c.group === "przychody" && !c.minus : c.track) && !isEnded(c, m)) || (edit && c.id === edit.cat));
    // Kategorie jako przyciski: jedno dotknięcie zamiast dwóch. Najczęściej używane są pierwsze.
    const uses = {}; listOf(inc).slice(-60).forEach(e => { uses[e.cat] = (uses[e.cat] || 0) + 1; });
    cats.sort((a, b) => (uses[b.id] || 0) - (uses[a.id] || 0));
    cat.value = keepCat && cats.some(c => c.id === keepCat) ? keepCat : "";
    newBox.hidden = true; say("");
    chips.replaceChildren(...cats.map(c => chipOf(c.id, c.name)), chipOf(NEW, "+ Nowa"));
    check();
  };
  const seg = h("div", { className: "chips pick seg", role: "group", "aria-label": "Co dodajesz" },
    h("button", { type: "button", value: "out", onclick: () => { if (inc) setKind(false); } }, "Wydatek"),
    h("button", { type: "button", value: "in", onclick: () => { if (!inc) setKind(true); } }, "Przychód"));
  let lastM = date.value.slice(0, 7);
  date.addEventListener("input", () => {
    const m = date.value.slice(0, 7);
    if (m && m !== lastM && cat.value !== NEW) { lastM = m; setKind(inc, cat.value); } else check();
  });
  const submit = (e, next) => {
    e.preventDefault();
    const v = parse(amount.value), m = date.value.slice(0, 7);
    if (!v) { say("Wpisz kwotę większą niż 0, np. 49,90.", true); return amount.focus(); }
    if (!okDate(date.value)) { say("Wybierz datę z roku 2020 lub późniejszą.", true); return date.focus(); }
    if (cat.value && cat.value !== NEW && !catOf(cat.value)) { // usunięta w międzyczasie, np. w drugiej karcie
      for (const b of [...chips.children]) if (b.value === cat.value) b.remove();
      cat.value = "";
    }
    if (!cat.value) { say("Wybierz kategorię.", true); return cat.focus(); }
    const closed = [m, edit && edit.date.slice(0, 7)].find(x => x && isClosed(x));
    if (closed) return say("Miesiąc " + full(closed) + " jest zamknięty. Otwórz go ponownie w zakładce Miesiąc.", true);
    if (cat.value === NEW) {
      const n = newName.value.trim(), group = inc ? "przychody" : "zycie";
      if (!n) { say("Wpisz nazwę nowej kategorii.", true); return newName.focus(); }
      let c = sameName(group, n, m);
      if (c && !inc && !c.track) return say("Kategoria „" + c.name + "” już istnieje, ale ma stałą kwotę. Możesz to zmienić w: Kwoty domyślne, Zasady.", true);
      if (!c) c = addCategory({ group, name: n });
      if (![...chips.children].some(b => b.value === c.id)) chips.lastChild.before(chipOf(c.id, c.name));
      newName.value = ""; pickCat(c.id);
      if (inc && !extraBox.hidden) return say("Kategoria „" + c.name + "” już jest i ma plan. Wybierz, czym jest ta wpłata, i zapisz jeszcze raz.", true);
    }
    const x = { id: edit ? edit.id : (inc ? "p-" : "w-") + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      date: date.value, amount: v, cat: cat.value, note: note.value.trim() };
    const was = inc;
    if (was) x.extra = !extraBox.hidden && !!extra.value;
    putEntry(x, was);
    // Zapisany wpis ma być od razu widoczny na liście
    if (view === "wydatki" && fIn === was) {
      if (fMonth && fMonth !== m) fMonth = m;
      if (fCat && fCat !== x.cat) fCat = "";
      if (!edit) fText = "";
    } else { fMonth = m; fCat = fText = ""; fIn = was; } // lista otworzy się na miesiącu ostatniego wpisu
    // Okno zamyka się przed przerysowaniem, żeby zaznaczenie wróciło na ten sam wiersz
    if (!next) dlg.close();
    commit(true);
    if (edit) return toast("Zapisano zmiany.", "Cofnij", () => {
      if (!listOf(was).some(y => y.id === edit.id) || !catOf(edit.cat) || isClosed(m) || isClosed(edit.date.slice(0, 7))) return toast("Nie można już cofnąć.");
      putEntry(edit, was); commit(true);
    });
    const c = catOf(x.cat);
    let text = "Zapisano " + zl(v) + ". ";
    if (!inPlan(m)) text = "Zapisano " + zl(v) + " na liście. Miesiąc " + full(m) + " nie liczy się do budżetu.";
    else if (was) {
      const plan = Budzet.plan(S, c, m), got = Budzet.income(S, c, m);
      text += c.name + ", " + full(m) + ": " + (plan && !x.extra ? "wpłynęło " + zl(got.part) + " z planu " + zl(plan) + "." : "razem " + zl(Budzet.value(S, c, m)) + ".");
    } else {
      const plan = inPlan(m) && Budzet.tracked(S, c, m) && Budzet.plan(S, c, m), left = plan ? Math.round((plan - Budzet.spent(S, c, m)) * 100) / 100 : null;
      text += left === null ? "" : left < 0 ? c.name + ": ponad plan o " + zl(-left) + "." : c.name + ": zostało " + zl(left) + ".";
    }
    if (!next) return toast(text, "Cofnij", () => { if (!isClosed(m)) { dropEntry(x.id, was); commit(true); } });
    check();
    say("✓ " + text);
    amount.value = note.value = "";
    amount.focus();
  };
  const leave = () => edit || !(amount.value.trim() || note.value.trim()) || confirm("Ten wpis nie jest jeszcze zapisany. Zamknąć bez zapisywania?");
  const dlg = h("dialog", { className: "dlg", "aria-label": edit ? "Popraw wpis" : "Dodaj wydatek lub przychód",
    onclose: () => dlg.remove(), oncancel: e => { if (!leave()) e.preventDefault(); } },
    h("form", { className: "rules", noValidate: true, onsubmit: submit },
      head, !edit && seg,
      h("div", { className: "two" },
        h("label", null, "Kwota", h("span", { className: "money sum" }, amount)),
        h("label", null, "Data", date)),
      h("div", { className: "field" }, "Kategoria", chips),
      newBox, extraBox, info,
      h("label", null, "Opis (opcjonalnie)", note),
      msg,
      h("div", { className: "btns" },
        h("button", { className: "btn main", type: "submit" }, "Zapisz"),
        !edit && h("button", { className: "btn", type: "button", onclick: e => submit(e, true) }, "Zapisz i dodaj następny"),
        edit && h("button", { className: "btn danger", type: "button", onclick: () => { dlg.close(); removeEntry(edit, inc); } }, "Usuń"),
        h("button", { className: "btn", type: "button", onclick: () => { if (leave()) dlg.close(); } }, "Anuluj"))));
  document.body.append(dlg);
  setKind(inc, from && from.cat);
  openDialog(dlg);
  amount.focus();
}

// Jeden wpis w jednym wierszu. Dotknięcie otwiera poprawianie i usuwanie.
const countOf = (n, one, few, many) => n + " " + (n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);
const countText = n => countOf(n, "wydatek", "wydatki", "wydatków");
function entryItem(e, dated, inc) {
  const m = e.date.slice(0, 7), c = catOf(e.cat), locked = isClosed(m);
  const sub = [dated && (e.date === today() ? "dziś" : e.date === dayAgo(1) ? "wczoraj" : e.date.slice(8) + "." + e.date.slice(5, 7)), e.note && c.name, e.extra && "ponad plan",
    !inc && inPlan(m) && !Budzet.tracked(S, c, m) && "nie wlicza się do budżetu", locked && "miesiąc zamknięty"].filter(Boolean).join(" · ");
  return h(locked ? "div" : "button", { className: "item", "data-key": e.id, ...(locked ? {} : { type: "button", "aria-label": "Popraw: " + c.name + (e.note ? ", " + e.note : "") + ", " + zl(e.amount) + ", " + e.date.split("-").reverse().join("."), onclick: () => entryForm(e, null, inc) }) },
    ico(iconOf(c)), h("span", { className: "nm" }, e.note || c.name, sub && h("span", { className: "sub" }, sub)), h("b", { className: inc ? "pos" : "" }, (inc ? "+" : "") + zl(e.amount)));
}
// Ten sam wiersz z widocznym koszem. Pytanie jest zbędne, bo po usunięciu jest „Cofnij”.
const entryLine = (e, dated, inc) => isClosed(e.date.slice(0, 7)) ? entryItem(e, dated, inc) : h("div", { className: "line" }, entryItem(e, dated, inc),
  h("button", { className: "gear bare", type: "button", title: "Usuń", "aria-label": "Usuń: " + (e.note || catOf(e.cat).name) + ", " + zl(e.amount), "data-key": "d" + e.id, onclick: () => removeEntry(e, inc) }, viewIcon(DRAW.bin)));
function removeEntry(e, inc) {
  dropEntry(e.id, inc);
  commit(true);
  toast("Usunięto " + (inc ? "przychód" : "wydatek") + ": " + zl(e.amount) + ".", "Cofnij", () => {
    if (!catOf(e.cat) || isClosed(e.date.slice(0, 7))) return toast("Nie można już cofnąć.");
    putEntry(e, inc); commit(true);
  });
}
let fText = "", fIn = false; // fIn: lista pokazuje przychody
// Szukanie działa też bez polskich znaków: „zab” znajdzie „Żabka”
const bare = t => t.toLocaleLowerCase("pl").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l");
function drawEntries() {
  const now = today().slice(0, 7), src = listOf(fIn);
  if (fMonth === null) fMonth = now;
  if (fCat && !catOf(fCat)) fCat = "";
  const oneMonth = fMonth.length === 7; // filtr: miesiąc, cały rok albo wszystko
  const months = [...new Set([...R.rows.filter(r => r.m <= R.end).map(r => r.m), now, ...src.map(e => e.date.slice(0, 7)), ...(oneMonth ? [fMonth] : [])])].sort();
  const years = [...new Set([...src.map(e => e.date.slice(0, 4)), ...(fMonth && !oneMonth ? [fMonth] : [])])].sort();
  const inMonth = src.filter(e => !fMonth || e.date.startsWith(fMonth)).sort(byNewest);
  const used = S.categories.map(c => ({ c, sum: total(inMonth.filter(e => e.cat === c.id)) })).filter(x => x.sum || x.c.id === fCat).sort((a, b) => b.sum - a.sum);
  const sumBox = h("b"), box = h("div");
  const wait = fIn && inPlan(fMonth) && !fCat ? Math.round(S.categories.reduce((a, c) => c.group === "przychody" && !c.minus ? a + Math.max(0, Budzet.plan(S, c, fMonth) - Budzet.income(S, c, fMonth).part) : a, 0) * 100) / 100 : 0;
  let limit = 150;
  const fill = () => {
    const q = bare(fText.trim()), list = inMonth.filter(e => (!fCat || e.cat === fCat) && (!q || bare(e.note + " " + catOf(e.cat).name).includes(q)));
    sumBox.textContent = zl(total(list));
    const days = [...new Set(list.slice(0, limit).map(e => e.date))];
    box.replaceChildren(...(list.length ? [h("section", { className: "card list" }, days.map(d => {
      const l = list.filter(e => e.date === d);
      return h("div", null, h("div", { className: "dayhead" }, h("span", null, dayName(d) + (fMonth ? "" : " " + d.slice(0, 4))), h("span", null, zl(total(l)))), l.map(e => entryLine(e, false, fIn)));
    })), list.length > limit && h("button", { className: "btn", type: "button", onclick: () => { limit += 300; fill(); } }, "Pokaż starsze")].filter(Boolean)
      : [h("section", { className: "card soft" }, q || fCat ? "Nic nie pasuje do wyszukiwania." : fIn ? "Nie ma tu jeszcze wpisanych przychodów. Stałe, zaplanowane przychody są w zakładce Miesiąc." : "Nie ma tu jeszcze wydatków. Kliknij „Dodaj” w menu.")]));
  };
  const search = h("input", { type: "text", autocomplete: "off", placeholder: fIn ? "np. rower" : "np. Biedronka", value: fText, oninput: () => { fText = search.value; limit = 150; fill(); } });
  const kind = (x, text) => h("button", { type: "button", "aria-pressed": String(fIn === x), onclick: () => { if (fIn === x) return; fIn = x; fCat = fText = ""; render(true); } }, text);
  fill();
  return [
    fBack !== null && h("button", { className: "link", type: "button", onclick: () => { const y = fBack; go("podsumowanie"); scrollTo(0, y); } }, "‹ Wróć do podsumowania"),
    h("h1", null, fIn ? "Przychody" : "Wydatki"),
    h("div", { className: "chips pick seg", role: "group", "aria-label": "Co pokazać" }, kind(false, "Wydatki"), kind(true, "Przychody")),
    h("div", { className: "two filters" },
      h("label", null, "Miesiąc", h("select", { onchange: e => { fMonth = e.target.value; render(true); } },
        h("option", { value: "", selected: !fMonth }, "Wszystkie"), years.map(y => h("option", { value: y, selected: y === fMonth }, "cały rok " + y)), months.map(m => h("option", { value: m, selected: m === fMonth }, full(m))))),
      h("label", null, "Szukaj", search)),
    used.length > 0 && h("div", { className: "chips pick slide", role: "group", "aria-label": "Filtr kategorii" }, used.map(({ c, sum }) => h("button", { type: "button", "aria-pressed": String(c.id === fCat), "data-key": "f" + c.id,
      onclick: () => { fCat = fCat === c.id ? "" : c.id; render(true); } }, c.name + " ", h("b", null, zl(sum))))),
    h("div", { className: "sec" }, h("h2", null, fIn ? "Razem wpisane" : "Razem"), sumBox),
    wait > 0 && h("p", { className: "small soft" }, "Zaplanowane, jeszcze niewpisane: " + zl(wait) + ". Budżet już je liczy."),
    box,
    oneMonth && !inPlan(fMonth) && h("p", { className: "small soft" }, "Budżet zaczyna się w styczniu 2027. Wpisy z wcześniejszych miesięcy są tylko na tej liście i w podpowiedziach.")
  ];
}
let fBack = null; // miejsce w Podsumowaniu, z którego otwarto listę
function showEntries(m, id, inc, back) { fMonth = m; fCat = id; fText = ""; fIn = !!inc; fBack = back === undefined ? null : back; view = "wydatki"; render(); }

/* ---------- Zmiana nazwy i usuwanie pozycji ---------- */
const moreBtn = (c, m) => h("button", { className: "more-b", type: "button", title: "Zmień nazwę lub usuń", "aria-label": "Zmień nazwę lub usuń: " + c.name, "data-key": "m" + c.id, onclick: () => itemForm(c, m) }, "⋯");
function itemForm(c, m) {
  const name = h("input", { type: "text", maxLength: 60, value: c.name });
  const leave = (e, fn) => { e.target.closest("dialog").close(); fn(); };
  const rules = h("button", { className: "btn", type: "button", onclick: e => leave(e, () => {
    opened.add(c.id); go("domyslne");
    const b = document.querySelector('[data-key="z' + c.id + '"]'); if (b) { const d = b.closest("details"); if (d) d.open = true; b.scrollIntoView({ block: "center" }); }
  }) }, "Daty i zasady");
  // Rachunki i raty: od razu także kwota w tym miesiącu
  const term = isBill(c) && daySelect(c.day);
  const bill = isBill(c) && m && !isClosed(m), sum = bill && moneyIn(Budzet.value(S, c, m)), id = c.id, sum0 = bill && sum.value, term0 = term && term.value;
  smallForm(c.name, [h("label", null, "Nazwa", name),
    bill && h("label", null, "Kwota: " + full(m), boxed(sum)),
    bill && h("p", { className: "small soft" }, "Kwota zmieni się tylko w tym miesiącu. Na stałe zmienisz ją w „Daty i zasady”."),
    term && h("label", null, "Termin, w każdym miesiącu", term),
    h("div", { className: "btns" },
      h("button", { className: "btn danger", type: "button", onclick: e => leave(e, () => deleteForm(c, m)) }, "Usuń…"),
      rules)],
    bill ? "Zapisz" : "Zapisz nazwę", () => {
      const c = catOf(id), n = name.value.trim(), other = c && n && sameName(c.group, n, m); // po id, bo druga karta mogła wczytać dane od nowa
      if (!c) return "Tej pozycji już nie ma. Zamknij okno.";
      if (bill && isClosed(m)) return "Ten miesiąc jest już zamknięty.";
      if (!n) return "Wpisz nazwę.";
      if (other && other !== c) return "Taka nazwa już jest w tej grupie.";
      if (bill && sum.value !== sum0) {
        const v = sum.value.trim() || Budzet.value(S, c, m) ? parse(sum.value) : 0; // puste pole przy 0 zł: kwota bez zmian
        if (Number.isNaN(v)) return "Wpisz kwotę, np. 120,50.";
        if (v !== Budzet.value(S, c, m)) {
          // Przypominam o przeliczeniu tylko wtedy, gdy raty dotąd zgadzały się z długiem (kredyt z odsetkami się nie zgadza)
          const d0 = c.group === "raty" && c.debt !== null && Budzet.debts(S).find(x => x.c === c), fits = d0 && Math.abs(d0.planned - d0.left) < .005;
          if (!putValue(c, m, v)) return HAS_EXTRA;
          const d = fits && Budzet.debts(S).find(x => x.c === c);
          if (d && Math.abs(d.planned - d.left) > .004) setTimeout(() => {
            const data = S, stamp = S.saved;
            toast("Raty dają teraz razem " + zl(d.planned) + ", a do spłaty jest " + zl(d.left) + ".", "Przelicz raty", () => {
              if (S !== data || S.saved !== stamp) return toast("W międzyczasie coś się zmieniło. Raty przeliczysz w „Długach”.");
              recount(c, true);
            });
          });
        }
      }
      if (term && term.value !== term0) c.day = Number(term.value);
      c.name = n;
    }, rules); // bez kursora w nazwie, żeby telefon nie wysuwał klawiatury
}
// Zakończona pozycja wraca od bieżącego miesiąca, najwyżej do swojego dawnego końca. W przerwie zostaje 0 zł.
const backMonth = () => [startMonth(), MONTHS.find(x => !isClosed(x))].find(x => x && !isClosed(x));
function canReturn(c) {
  const m = backMonth();
  if (!m || !isEnded(c, m)) return false;
  if (c.group !== "raty" || c.debt === null || c.gone) return true;
  const d = Budzet.debts(S).find(x => x.c === c);
  return d.left - d.planned > .004; // dług, na który raty już wystarczą, nie ma czego przywracać
}
function bringBack(c) {
  const m = backMonth(), end = c.to, copy = JSON.stringify(S);
  if (!canReturn(c)) return toast("Tej pozycji nie można teraz przywrócić.");
  const once = !c.was && c.from && c.from === c.to;
  // Zmiany wysokości raty zostają. Wyrównanie w dawnym ostatnim miesiącu policzy się od nowa.
  c.to = c.was >= m ? (c.was === LAST ? "" : c.was) : once ? m : "";
  c.was = c.gone = "";
  for (const x of MONTHS) if (x > end && x < m && !isClosed(x) && !Budzet.isOver(S, c, x)) Budzet.setValue(S, c, x, 0);
  if (c.group === "raty" && c.debt !== null) {
    c.changes = c.changes.filter(x => !x.last);
    if (c.end >= m) c.to = c.end; // koniec z umowy zostaje
    else Budzet.replan(S, c, true); // raty tylko do spłaty długu
  }
  commit(true);
  const data = S, stamp = S.saved;
  toast("Przywrócono: " + c.name + ". " + (once ? "Tylko miesiąc: " + full(m) : "Od: " + full(m) + (c.to ? ", do: " + full(c.to) : ", bez daty końca")) + ".", "Cofnij", () => {
    if (S !== data || S.saved !== stamp) return toast("W międzyczasie coś się zmieniło, więc nie mogę już cofnąć.");
    S = Budzet.normalize(JSON.parse(copy)); commit(true);
  });
}
// Usuwa pozycję z jednego miesiąca, od wybranego miesiąca albo w całości. Zamknięte miesiące się nie zmieniają.
function deleteForm(c, month) {
  const inc = c.group === "przychody", k = inc ? ["przychód", "przychody", "przychodów"] : ["wydatek", "wydatki", "wydatków"];
  const mine = listOf(inc).filter(e => e.cat === c.id);
  const inClosed = MONTHS.some(m => isClosed(m) && (Budzet.value(S, c, m) || mine.some(e => e.date.startsWith(m))));
  const m = [month, startMonth(), MONTHS.find(x => !isClosed(x))].find(x => x && !isClosed(x));
  if (!m) return alert("Wszystkie miesiące są zamknięte. Otwórz miesiąc ponownie, żeby coś usunąć.");
  const ended = isEnded(c, m), prev = MONTHS[MONTHS.indexOf(m) - 1];
  // Czy przed tym miesiącem pozycja ma coś, czego nie wolno ruszyć
  const before = MONTHS.some(x => x < m && (Budzet.value(S, c, x) || Budzet.isOver(S, c, x))) || mine.some(e => e.date.slice(0, 7) < m);
  const opts = [
    (Budzet.value(S, c, m) || Budzet.plan(S, c, m)) && ["raz", "tylko z miesiąca " + full(m)],
    prev && before && !ended && !MONTHS.some(x => x > m && isClosed(x)) && ["od", "od miesiąca " + full(m) + " do końca"],
    !inClosed && ["all", "ze wszystkich miesięcy"]].filter(Boolean);
  const first = ["od", "all", "raz"].find(x => opts.some(o => o[0] === x));
  const scope = h("select", { onchange: () => show() }, opts.map(([v, t]) => h("option", { value: v, selected: v === first }, t)));
  const hit = () => listOf(inc).filter(e => e.cat === c.id && (scope.value === "all" || (scope.value === "raz" ? e.date.startsWith(m) : e.date.slice(0, 7) >= m)));
  const to = h("select", { onchange: () => showPlan() }), what = h("span"), toBox = h("label", null, what, to), info = h("p", { className: "small soft" });
  // Rata z długiem: razem z ratami znika dług albo zostaje sama kwota do spłaty
  const debt = c.group === "raty" && c.debt !== null ? Budzet.debts(S).find(d => d.c === c) : null;
  const debtTo = h("select", null, h("option", { value: "" }, "wybierz…"), h("option", { value: "-" }, "usuń też z zakładki Długi"), h("option", { value: "+" }, "zostaw dług, usuń tylko raty"));
  const debtBox = h("label", null, debt ? "Co zrobić z długiem (zostało " + zl(debt.left) + ")" : "", debtTo);
  // Wpłaty przenoszone do kategorii z planem: to samo pytanie co przy dodawaniu przychodu
  const asWhat = h("span"), as = h("select", null, h("option", { value: "+" }, "dodatkowo, ponad plan"), h("option", { value: "-" }, "część planu")), asBox = h("label", null, asWhat, as);
  const showPlan = () => {
    const t = catOf(to.value);
    asBox.hidden = !inc || !t || !hit().some(e => inPlan(e.date.slice(0, 7)) && Budzet.plan(S, t, e.date.slice(0, 7)));
    asWhat.textContent = t ? "Przeniesione wpłaty w kategorii „" + t.name + "” to" : "";
  };
  const show = () => {
    const n = hit().length, was = to.value;
    toBox.hidden = !n;
    debtBox.hidden = !debt || !debt.left || scope.value !== "od";
    what.textContent = "Co zrobić z wpisami (" + countOf(n, ...k) + ")";
    to.replaceChildren(h("option", { value: "" }, "wybierz…"),
      ...S.categories.filter(x => x !== c && (inc ? x.group === "przychody" && !x.minus : x.track) && !isEnded(x, m)).map(x => h("option", { value: x.id }, "przenieś do: " + x.name)),
      h("option", { value: "-" }, "usuń razem z pozycją"));
    to.value = was; showPlan();
    info.textContent = [scope.value === "raz" ? "W tym miesiącu pozycja będzie miała 0 zł. W innych nic się nie zmieni." : scope.value === "od" ? "Wcześniejsze miesiące zostają bez zmian." : scope.value === "all" ? "Zniknie z całego budżetu" + (debt ? " i z zakładki Długi" : "") + "." : "",
      ended && "Ta pozycja jest już zakończona (do: " + full(c.to) + ").",
      inClosed && "W zamkniętych miesiącach zostaje, bo są już rozliczone."].filter(Boolean).join(" ");
  };
  show();

  if (!opts.length) {
    const dlg = h("dialog", { className: "dlg", "aria-label": c.name, onclose: () => dlg.remove() }, h("div", { className: "rules" }, h("h2", null, c.name), info,
      h("div", { className: "btns" }, h("button", { className: "btn", type: "button", onclick: () => dlg.close() }, "Zamknij"))));
    document.body.append(dlg);
    return openDialog(dlg);
  }
  smallForm("Usuń: " + c.name, [h("label", null, "Skąd usunąć", scope), toBox, asBox, debtBox, info], "Usuń", () => {
    const list = hit(), how = scope.value;
    if (list.length && !to.value) return "Wybierz, co zrobić z wpisami.";
    if (list.length && to.value !== "-" && !catOf(to.value)) return "Tej kategorii już nie ma. Wybierz inną.";
    if (!debtBox.hidden && !debtTo.value) return "Wybierz, co zrobić z długiem.";
    if (how === "raz" && extrasIn(c, m).length) return HAS_EXTRA.replace(" i wpisz od nowa", "");
    const copy = JSON.stringify(S), ids = new Set(list.map(e => e.id)), key = inc ? "incomes" : "expenses";
    if (to.value === "-") S[key] = S[key].filter(e => !ids.has(e.id));
    else for (const e of list) {
      const x = e.date.slice(0, 7), t = catOf(to.value);
      if (inc) e.extra = inPlan(x) && !!Budzet.plan(S, t, x) && as.value === "+";
      e.cat = t.id;
    }
    Budzet.touch(S);
    if (how === "all") {
      S.categories = S.categories.filter(x => x !== c);
      for (const x in S.months) { const mo = S.months[x]; delete mo.ov[c.id]; delete mo.snap[c.id]; mo.live = mo.live.filter(id => id !== c.id); }
    } else if (how === "raz") Budzet.setValue(S, c, m, 0);
    else {
      // Nadpłaty z usuwanych miesięcy znikają razem ze swoimi skutkami
      for (let x; (x = Budzet.extras(S, c).pop()) && x.m >= m && Budzet.undoExtra(S, c););
      const gone = c.gone && c.gone === c.to; // dług już wcześniej zdjęty z listy na nią nie wraca
      if (!c.to || c.to > prev) { c.was = c.was || c.to || LAST; c.to = prev; }
      for (const x in S.months) if (x >= m) delete S.months[x].ov[c.id];
      c.extras = (c.extras || []).filter(x => x.m < m);
      if (gone || !debtBox.hidden && debtTo.value === "-") c.gone = c.to;
    }
    // Ostatnie zabezpieczenie: danych, których nie dałoby się potem odczytać, nie zapisujemy
    try { Budzet.normalize(JSON.parse(JSON.stringify(S))); }
    catch (e) { S = Budzet.normalize(JSON.parse(copy)); return "Nie udało się usunąć tej pozycji. Nic się nie zmieniło."; }
    // Po zapisie. „Cofnij” działa, dopóki nic innego się nie zmieniło.
    setTimeout(() => {
      const data = S, stamp = S.saved;
      toast(how === "all" ? "Usunięto: " + c.name + "." : how === "raz" ? c.name + ": 0 zł w miesiącu " + full(m) + "." : "Usunięto " + c.name + " od: " + full(m) + ". Wcześniejsze miesiące zostają.", "Cofnij", () => {
        if (S !== data || S.saved !== stamp) return toast("W międzyczasie coś się zmieniło, więc nie mogę już cofnąć.");
        S = Budzet.normalize(JSON.parse(copy)); commit(true);
      });
    });
  }, scope, "danger");
}

/* ---------- Stan początkowy ---------- */
function openingForm(m) {
  const set = m in S.openings, now = forecast().rows[MONTHS.indexOf(m)].start;
  const i = moneyIn(set || now ? Math.abs(now) : null), minus = h("input", { type: "checkbox", checked: now < 0 });
  smallForm("Stan na początku: " + full(m), [
    h("label", null, "Ile masz pieniędzy", boxed(i)),
    h("label", { className: "check" }, minus, "To minus na koncie (debet)"),
    h("p", { className: "small soft" }, "Wpisz razem konto i gotówkę, bez pieniędzy odłożonych na cele. " + (m === MONTHS[0] ? "Kolejne miesiące policzą się same." : "Od tego miesiąca aplikacja liczy od tej kwoty. Wcześniejsze miesiące zostają bez zmian.")),
    set && h("button", { className: "btn", type: "button", onclick: e => { e.target.closest("dialog").close(); delete S.openings[m]; commit(true); toast("Usunięto wpisany stan."); } }, m === MONTHS[0] ? "Usuń stan początkowy" : "Wróć do kwoty wyliczonej")
  ], "Zapisz", () => {
    if (!i.value.trim()) return "Wpisz kwotę. Jeśli nic nie masz, wpisz 0.";
    const v = parse(i.value);
    if (Number.isNaN(v)) return "Wpisz samą kwotę, np. 1450 albo 99,50.";
    S.openings[m] = minus.checked ? -v : v;
    toast("Zapisano stan: " + zl(S.openings[m]) + ".");
  }, i);
}

// Pasek „wydane / zaplanowane”: zielony do 80%, żółty do 100%, czerwony powyżej
function progress(c, m) {
  const fill = h("i"), text = h("span");
  const box = h("div", { className: "prog" }, h("div", { className: "bar" }, fill), text);
  bind(() => {
    const s = Budzet.spent(S, c, m), p = Budzet.plan(S, c, m), pct = p ? s / p * 100 : 0;
    fill.style.width = Math.min(100, pct) + "%";
    box.className = "prog " + (pct > 100 ? "red" : pct > 80 ? "yellow" : "green");
    text.textContent = !p ? "wydane " + zl(s) + " · plan nieustalony" : "wydane " + zl(s) + " z " + zl(p) + (pct > 100 ? " · ponad plan o " + zl(Math.round((s - p) * 100) / 100) : " · " + Math.floor(pct + 1e-9) + "%");
  });
  return box;
}
// Data nowego wpisu w danym miesiącu: dziś, a w innym miesiącu jego pierwszy dzień
const dayIn = m => today().startsWith(m) ? today() : m + "-01";
// Przychód z wpisanymi wpłatami: suma z listą, a przy planie także to, ile jeszcze ma wpłynąć
function incomeRow(c, m, normal) {
  if (!Budzet.fromIncomes(S, c, m)) return normal;
  const key = m + c.id, open = openedSpent.has(key), closed = isClosed(m), x = Budzet.income(S, c, m), plan = Budzet.plan(S, c, m), wait = Math.round((plan - x.part) * 100) / 100;
  const list = S.incomes.filter(e => e.cat === c.id && e.date.startsWith(m)).sort(byNewest);
  const sub = countOf(x.n, "wpłata", "wpłaty", "wpłat") + (plan ? ", razem " + zl(x.all) + (wait > 0 ? " · z planu jeszcze " + zl(wait) : "") : "");
  return h("div", { className: "trk" },
    h("div", { className: "row" },
      ico(iconOf(c)), h("div", { className: "nm" }, c.name, h("div", { className: "sub" }, sub)),
      h("button", { className: "spent", type: "button", "data-key": "s" + c.id, "aria-expanded": String(open), "aria-label": c.name + ": " + zl(Budzet.value(S, c, m)) + ". Pokaż wpłaty.",
        onclick: () => { open ? openedSpent.delete(key) : openedSpent.add(key); render(true); } },
        zl(Budzet.value(S, c, m)), h("span", { className: "arr" }, open ? "▴" : "▾")),
      !closed && moreBtn(c, m)),
    open && h("div", { className: "rules" },
      list.map(e => entryLine(e, true, true)),
      (plan > 0 || Budzet.isOver(S, c, m)) && planRow(c, m),
      !closed && h("div", { className: "btns" },
        h("button", { className: "btn", type: "button", onclick: () => entryForm(null, { cat: c.id, date: dayIn(m) }, true) }, "+ Dodaj wpłatę"),
        wait > 0 && x.part > 0 && h("button", { className: "btn", type: "button", onclick: () => {
          const was = Budzet.isOver(S, c, m) ? plan : null;
          Budzet.setValue(S, c, m, x.part); commit(true);
          toast("Liczę tylko to, co wpłynęło.", "Cofnij", () => { if (!isClosed(m)) { Budzet.setValue(S, c, m, was); commit(true); } });
        } }, "Więcej nie wpłynie"))));
}
function trackedRow(c, m, normal) {
  if (!Budzet.fromExpenses(S, c, m)) return h("div", { className: "trk" }, normal, progress(c, m));
  const key = m + c.id, open = openedSpent.has(key);
  const list = S.expenses.filter(e => e.cat === c.id && e.date.startsWith(m)).sort(byNewest);
  return h("div", { className: "trk" },
    h("div", { className: "row" },
      ico(iconOf(c)), h("div", { className: "nm" }, c.name, h("div", { className: "sub" }, countText(list.length))),
      h("button", { className: "spent", type: "button", "aria-expanded": String(open), "aria-label": c.name + ": " + zl(Budzet.spent(S, c, m)) + " z wydatków. Pokaż listę.",
        onclick: () => { open ? openedSpent.delete(key) : openedSpent.add(key); render(true); } },
        zl(Budzet.spent(S, c, m)), h("span", { className: "arr" }, open ? "▴" : "▾")),
      !isClosed(m) && moreBtn(c, m)),
    progress(c, m),
    open && h("div", { className: "rules" },
      list.length ? list.map(e => entryLine(e, true)) : h("p", { className: "small soft" }, "W tym miesiącu nie ma wydatków w tej kategorii, dlatego jest 0 zł."),
      planRow(c, m)));
}
function planRow(c, m) {
  const r = h("div", null, h("div", { className: "nm" }, "Plan na ten miesiąc"), undoBtn(c, m, 0),
    moneyBox({ ...cellOpts(c, m), label: "Plan: " + c.name + ", " + full(m), get: () => Budzet.plan(S, c, m) }));
  bind(() => { r.className = "row" + (Budzet.isOver(S, c, m) ? " over" : "") + (isClosed(m) ? " locked" : ""); });
  return r;
}

/* ---------- Widok: Oszczędzanie ---------- */
const newId = p => p + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const num2text = n => n ? String(n).replace(".", ",") : "";
const moneyIn = v => h("input", { type: "text", inputMode: "decimal", autocomplete: "off", placeholder: "0,00", value: num2text(v) });
const boxed = i => h("span", { className: "money" }, i);
const toPut = (list, x) => { const i = list.findIndex(y => y.id === x.id); if (i < 0) list.push(x); else list[i] = x; };
// Małe okno z formularzem. save() zwraca tekst błędu albo nic, gdy zapisano.
function smallForm(title, fields, saveLabel, saveFn, first, look) {
  const msg = h("p", { className: "msg neg", role: "status" });
  const dlg = h("dialog", { className: "dlg", "aria-label": title, onclose: () => dlg.remove() },
    h("form", { className: "rules", noValidate: true, onsubmit: e => {
      e.preventDefault();
      const bad = saveFn();
      if (bad) { msg.textContent = bad; return; }
      dlg.close();
      commit(true);
    } }, h("h2", null, title), fields, msg,
      h("div", { className: "btns" }, h("button", { className: "btn " + (look || "main"), type: "submit" }, saveLabel),
        h("button", { className: "btn", type: "button", onclick: () => dlg.close() }, "Anuluj"))));
  document.body.append(dlg);
  openDialog(dlg);
  first.focus();
}
function goalForm(g, price) {
  const name = h("input", { type: "text", maxLength: 60, value: g ? g.name : "", placeholder: "Np. wakacje, poduszka bezpieczeństwa" });
  const target = moneyIn(g ? g.target : price), start = moneyIn(g && g.start);
  let by = g ? g.by : "";
  smallForm(g ? "Popraw cel" : "Nowy cel", [
    h("label", null, "Nazwa", name),
    h("div", { className: "two" }, h("label", null, "Ile chcesz uzbierać", boxed(target)), h("label", null, "Mam już odłożone", boxed(start))),
    h("label", null, "Do kiedy", monthSelect(by, "bez terminu", "Do kiedy", v => { by = v; }, startMonth)),
    h("p", { className: "small soft" }, "Kwota „Mam już odłożone” nie zmienia budżetu. Zmieniają go dopiero wpłaty i wypłaty.")
  ], g ? "Zapisz zmiany" : "Dodaj cel", () => {
    const n = name.value.trim(), t = parse(target.value), s = start.value.trim() ? parse(start.value) : 0;
    if (!n) return "Wpisz nazwę celu.";
    if (!t) return "Wpisz, ile chcesz uzbierać, np. 3000.";
    if (Number.isNaN(s)) return "Popraw kwotę w polu „Mam już odłożone”.";
    const x = { id: g ? g.id : newId("cel"), name: n, target: t, start: s, by, done: !!g && g.done };
    if (g && Budzet.balance(S, x) < 0) return "Na tym celu byłoby mniej niż 0 zł. Sprawdź wypłaty.";
    toPut(S.goals, x);
  }, name);
}
function moveForm(g, out, edit) {
  if (edit) out = edit.amount < 0;
  const amount = moneyIn(edit && Math.abs(edit.amount));
  const date = h("input", { type: "date", value: edit ? edit.date : today() });
  const note = h("input", { type: "text", maxLength: 120, autocomplete: "off", value: edit ? edit.note : "" });
  const info = h("p", { className: "small soft" });
  const check = () => { info.textContent = date.value && !inPlan(date.value.slice(0, 7))
    ? "Budżet zaczyna się w styczniu 2027. Ta kwota zmieni stan celu, ale nie zmieni budżetu."
    : out ? "Wypłata zwiększy „Zostaje w miesiącu”. Jeśli wydasz te pieniądze, wpisz też wydatek." : "Wpłata zmniejszy „Zostaje w miesiącu”."; };
  date.addEventListener("input", check); check();
  smallForm((edit ? "Popraw: " : "") + (out ? "Wypłata" : "Wpłata") + " – " + g.name, [
    h("div", { className: "two" }, h("label", null, "Kwota", boxed(amount)), h("label", null, "Data", date)),
    info, h("label", null, "Opis (opcjonalnie)", note)
  ], "Zapisz", () => {
    const v = parse(amount.value);
    if (!v) return "Wpisz kwotę większą niż 0, np. 100.";
    if (!okDate(date.value)) return "Wybierz datę z roku 2020 lub późniejszą.";
    const closed = [date.value.slice(0, 7), edit && edit.date.slice(0, 7)].find(x => x && isClosed(x));
    if (closed) return "Miesiąc " + full(closed) + " jest zamknięty. Otwórz go ponownie w zakładce Miesiąc.";
    const x = { id: edit ? edit.id : newId("w"), goal: g.id, date: date.value, amount: out ? -v : v, note: note.value.trim() };
    const after = Budzet.balance(S, g) - (edit ? edit.amount : 0) + x.amount;
    if (after < -0.004) return "Na tym celu nie ma tyle pieniędzy. Masz odłożone " + zl(Budzet.balance(S, g)) + ".";
    toPut(S.moves, x);
  }, amount);
}
function ideaForm(x) {
  const name = h("input", { type: "text", maxLength: 80, value: x ? x.name : "", placeholder: "Np. tańszy abonament" });
  const amount = moneyIn(x && x.amount);
  const kind = h("select", null, h("option", { value: "" }, "co miesiąc"), h("option", { value: "1", selected: !!x && x.once }, "jednorazowo"));
  let from = x ? x.from : startMonth();
  smallForm(x ? "Popraw pomysł" : "Nowy pomysł", [
    h("label", null, "Na czym zaoszczędzisz", name),
    h("div", { className: "two" }, h("label", null, "Ile", boxed(amount)), h("label", null, "Jak często", kind)),
    h("label", null, "Od miesiąca", monthSelect(from, null, "Od miesiąca", v => { from = v; }))
  ], x ? "Zapisz zmiany" : "Dodaj pomysł", () => {
    const n = name.value.trim(), v = parse(amount.value);
    if (!n) return "Wpisz, na czym zaoszczędzisz.";
    if (!v) return "Wpisz kwotę większą niż 0.";
    toPut(S.ideas, { id: x ? x.id : newId("p"), name: n, amount: v, from, once: !!kind.value, on: x ? x.on : true });
  }, name);
}
const openedGoals = new Set();
function goalCard(g) {
  const have = Budzet.balance(S, g), left = Math.max(0, Math.round((g.target - have) * 100) / 100), now = today().slice(0, 7);
  const list = S.moves.filter(x => x.goal === g.id).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : S.moves.indexOf(b) - S.moves.indexOf(a));
  const count = g.by ? (g.by.slice(0, 4) - now.slice(0, 4)) * 12 + (g.by.slice(5) - now.slice(5)) + 1 : 0;
  // Gdy w tym miesiącu już coś odłożono, reszta rozkłada się na następne miesiące
  const put = count > 1 && list.filter(x => x.date.startsWith(now)).reduce((a, x) => a + x.amount, 0) > 0;
  const open = openedGoals.has(g.id), pct = g.target ? have / g.target * 100 : 100;
  const poor = left > 0 && !g.done && Doradca.state(S, R, today()).expected < 0;
  const hint = !left ? "Cel osiągnięty!" : !g.by ? "Brakuje " + zl(left) + "."
    : count < 1 ? "Brakuje " + zl(left) + ". Termin minął (" + full(g.by) + ")."
    : "Brakuje " + zl(left) + ". " + (put ? "Od następnego miesiąca odkładaj" : "Odkładaj") + " po " + zl(Math.ceil(left / (put ? count - 1 : count))) + " miesięcznie, żeby zdążyć do: " + full(g.by) + ".";
  return h("section", { className: "card debt" },
    h("div", { className: "top" }, h("h2", null, g.name), h("b", { className: "num" }, zl(have))),
    h("div", { className: "bar" }, h("i", { style: "width:" + Math.min(100, pct) + "%" })),
    h("div", { className: "small soft" }, "z " + zl(g.target) + " · " + Math.floor(pct + 1e-9) + "%"),
    h("p", null, g.done ? "Cel zakończony." : hint),
    poor && h("p", { className: "small soft" }, "Prognoza miesiąca jest na minusie, więc wpłata go powiększy. Jeśli możesz, wydłuż termin albo odłóż dopiero z dodatkowego przychodu."),
    h("div", { className: "btns" },
      !g.done && h("button", { className: "btn main", type: "button", onclick: () => moveForm(g, false) }, "+ Wpłać"),
      !g.done && h("button", { className: "btn", type: "button", disabled: have <= 0, onclick: () => moveForm(g, true) }, "− Wypłać"),
      h("button", { className: "btn", type: "button", "aria-expanded": String(open), onclick: () => { open ? openedGoals.delete(g.id) : openedGoals.add(g.id); render(true); } }, open ? "Zwiń" : "Historia i zmiany")),
    open && h("div", { className: "rules" },
      !list.length && h("p", { className: "small soft" }, "Nie ma jeszcze wpłat."),
      list.map(x => {
        const m = x.date.slice(0, 7), label = (x.amount < 0 ? "wypłata " : "wpłata ") + zl(Math.abs(x.amount)) + ", " + x.date.split("-").reverse().join(".");
        return h("div", { className: "exp" }, h("div", { className: "day" }, x.date.split("-").reverse().join(".")),
          h("div", { className: "nm" }, x.note || (x.amount < 0 ? "wypłata" : "wpłata")), h("b", null, signed(x.amount)),
          !isClosed(m) && h("button", { className: "gear", type: "button", title: "Popraw", "aria-label": "Popraw: " + label, onclick: () => moveForm(g, false, x) }, viewIcon(DRAW.pen)),
          !isClosed(m) && h("button", { className: "gear", type: "button", title: "Usuń", "aria-label": "Usuń: " + label, onclick: () => {
            if (Budzet.balance(S, g) - x.amount < -0.004) return alert("Nie można usunąć tej wpłaty, bo część tych pieniędzy została już wypłacona. Najpierw usuń wypłatę.");
            if (!confirm("Usunąć: " + label + "?")) return;
            S.moves = S.moves.filter(y => y !== x); commit(true); toast("Usunięto.");
          } }, viewIcon(DRAW.close)));
      }),
      h("div", { className: "btns" },
        h("button", { className: "btn", type: "button", onclick: () => goalForm(g) }, "Popraw cel"),
        h("button", { className: "btn", type: "button", onclick: () => { g.done = !g.done; commit(true); } }, g.done ? "Wznów cel" : "Zakończ cel"),
        h("button", { className: "btn danger", type: "button", onclick: () => {
          if (list.length) return alert("Ten cel ma wpłaty lub wypłaty, które liczą się w budżecie, więc nie można go usunąć. Kliknij „Zakończ cel”, a przesunie się na koniec listy.");
          if (!confirm("Usunąć cel „" + g.name + "”?")) return;
          S.goals = S.goals.filter(y => y !== g); commit(true); toast("Usunięto cel.");
        } }, "Usuń cel"))));
}
function drawSavings() {
  const now = today().slice(0, 7), all = Budzet.savings(S);
  // Trwający miesiąc nie jest jeszcze oszczędnością: reszta planu dopiero będzie wydana
  const ended = all.filter(x => isClosed(x.m) || (x.m < now && !Doradca.incomplete(S, x.m, today()))), running = all.filter(x => !ended.includes(x));
  const sumEnded = Math.round(ended.reduce((a, x) => a + x.sum, 0) * 100) / 100;
  const monthBox = (x, live) => h("details", { className: "savem" },
    h("summary", null, h("span", null, full(x.m) + (live ? (x.m === now ? " (trwa)" : x.m < now ? " (niepełne wpisy)" : " (nie zaczął się)") : "")), h("b", { className: live ? "" : sign(x.sum) }, live ? "zostało z planu: " + zl(x.sum) : signed(x.sum))),
    x.cats.map(({ c, diff }) => h("div", { className: "savec" }, h("span", null, c.name), h("b", { className: sign(diff) }, signed(diff)))));
  const F = forecast(), sim = Budzet.simulate(S, F.rows), on = S.ideas.filter(x => x.on);
  const cmp = (label, a, b) => h("div", null, h("span", null, label), h("span", null, a + " → ", h("b", null, b)));
  return [
    h("h1", null, "Oszczędzanie"),
    h("section", { className: "card debt" }, "Razem masz odłożone",
      h("div", null, h("b", { className: "num" }, zl(Math.round(S.goals.reduce((a, g) => a + Budzet.balance(S, g), 0) * 100) / 100))),
      h("div", { className: "small soft" }, "Wpłaty na cele zmniejszają „Zostaje w miesiącu”, a wypłaty je zwiększają."),
      h("div", { className: "btns" }, h("button", { className: "btn main", type: "button", onclick: () => goalForm() }, "+ Nowy cel"))),
    ...[...S.goals].sort((a, b) => a.done - b.done).map(goalCard),
    h("section", { className: "card" },
      h("div", { className: "ghead" }, h("h2", null, "Plan a wydatki"), ended.length > 0 && h("b", { className: sign(sumEnded) }, signed(sumEnded))),
      h("p", { className: "small soft" }, all.length
        ? "Plan minus prawdziwe wydatki. Plus to oszczędność, minus to wydatki ponad plan. Suma obejmuje tylko zakończone miesiące. Kliknij miesiąc, żeby zobaczyć kategorie."
        : "Pojawi się tu porównanie z planem, gdy wpiszesz pierwsze wydatki w miesiącu od stycznia 2027."),
      running.map(x => monthBox(x, true)), [...ended].reverse().map(x => monthBox(x))),
    h("section", { className: "card" }, h("h2", null, "Pomysły na cięcie kosztów"),
      h("p", { className: "small soft" }, "Zaznacz pomysł, żeby zobaczyć, o ile poprawiłby wynik. Budżet się przez to nie zmienia. Gdy wprowadzisz pomysł w życie, popraw kwotę w „Kwotach domyślnych”, a tu go usuń."),
      S.ideas.map(x => h("div", { className: "exp idea" },
        h("label", null, h("input", { type: "checkbox", checked: x.on, onchange: e => { x.on = e.target.checked; commit(true); } }),
          h("span", null, x.name, h("span", { className: "sub" }, (x.once ? "jednorazowo, " : "co miesiąc od: ") + full(x.from) + (x.from > F.end ? " · zacznie działać po okresie prognozy" : "")))),
        h("b", null, zl(x.amount)),
        h("button", { className: "gear", type: "button", title: "Popraw", "aria-label": "Popraw pomysł: " + x.name, onclick: () => ideaForm(x) }, viewIcon(DRAW.pen)),
        h("button", { className: "gear", type: "button", title: "Usuń", "aria-label": "Usuń pomysł: " + x.name, onclick: () => {
          if (!confirm("Usunąć pomysł „" + x.name + "”?")) return;
          S.ideas = S.ideas.filter(y => y !== x); commit(true);
        } }, viewIcon(DRAW.close)))),
      on.length > 0 && h("div", { className: "sim" },
        cmp("Wynik na koniec " + F.end.slice(0, 4), zl(F.total), zl(sim.total)),
        cmp("Miesiące na minusie", F.negative, String(sim.negative)),
        cmp("Brakuje miesięcznie", zl(F.need), zl(sim.need)),
        on.length > 1 && h("p", { className: "small soft" }, "Niektóre pomysły mogą dotyczyć tych samych zakupów. Wtedy prawdziwy efekt będzie mniejszy.")),
      h("div", { className: "btns" }, h("button", { className: "btn", type: "button", onclick: () => ideaForm() }, "+ Dodaj pomysł")))
  ];
}

/* ---------- Ikony (liniowe, rysowane w kodzie) ---------- */
const DRAW = {
  box: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8", cart: "M3 4h2l3 11h10l2-8H6M9 19.5h.01M17 19.5h.01", cup: "M5 8h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 9h2a2 2 0 0 1 0 5h-2M8 3v2M12 3v2",
  bottle: "M10 3h4v4l2 3v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10l2-3zM8 13h8", shirt: "M8 4l-5 3 2 4 2-1v10h10V10l2 1 2-4-5-3a4 4 0 0 1-8 0z", phone: "M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2",
  bolt: "M13 3L5 14h6l-1 7 8-11h-6z", flame: "M12 3c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 1-3-1-6 1-10z", drop: "M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z", home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
  building: "M5 21V4h10v17M15 9h4v12M3 21h18M8 8h.01M12 8h.01M8 12h.01M12 12h.01M8 16h.01M12 16h.01", bus: "M5 4h14v13H5zM5 11h14M8 17v3M16 17v3M8 14h.01M16 14h.01", car: "M4 16v-4l2-6h12l2 6v4zM4 12h16M7 16v2M17 16v2",
  purse: "M4 8h16v11H4zM8 8V6a4 4 0 0 1 8 0v2", pill: "M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z", bag: "M6 9a6 6 0 0 1 12 0v11H6zM9 20v-5h6v5M10 3h4", book: "M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z",
  heart: "M12 20s-8-5-8-11a4 4 0 0 1 8-2 4 4 0 0 1 8 2c0 6-8 11-8 11z", film: "M4 5h16v14H4zM8 5v14M16 5v14M4 12h16", gift: "M4 10h16v10H4zM4 10V7h16v3M12 7v13M12 7c-4 0-5-4-2-4 2 0 2 4 2 4s0-4 2-4c3 0 2 4-2 4z", sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1 1M18 18l1 1M19 5l-1 1M5 19l1-1",
  umbrella: "M3 12a9 9 0 0 1 18 0zM12 12v6a2 2 0 0 0 4 0", run: "M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10", work: "M4 8h16v11H4zM9 8V5h6v3M4 13h16", coins: "M12 4c4 0 7 1 7 3s-3 3-7 3-7-1-7-3 3-3 7-3zM5 7v5c0 2 3 3 7 3s7-1 7-3V7M5 12v5c0 2 3 3 7 3s7-1 7-3v-5",
  bill: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6", card: "M3 6h18v12H3zM3 10h18M7 15h4", alert: "M12 4l9 16H3zM12 10v4M12 17h.01", info: "M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10c1 1 1 2 1 3h6c0-1 0-2 1-3a6 6 0 0 0-4-10z", good: "M4 12l5 5L20 6",
  again: "M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5", close: "M6 6l12 12M18 6L6 18", plus: "M12 5v14M5 12h14", pen: "M4 20l1-5L16 4l4 4L9 19zM14 6l4 4", bin: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"
};
const ICONS = [[/pensj|wypłat|etat/i, "work"], [/korepet|kurs|lekcj/i, "book"], [/jedz|spoż|żywn/i, "cart"], [/restaur|na mieście|kawa|kawiar/i, "cup"], [/chemi|kosmet|higien/i, "bottle"], [/ubra|but|odzie/i, "shirt"],
  [/telefon|internet|abonam/i, "phone"], [/prąd|energia/i, "bolt"], [/gaz|ogrzew/i, "flame"], [/wod[ay]/i, "drop"], [/czynsz/i, "building"], [/najem|mieszkan|dom/i, "home"], [/komunik|bilet|autobus/i, "bus"], [/paliw|samoch|auto/i, "car"],
  [/kieszonk/i, "purse"], [/(^|[^a-ząćęłńóśźż])lek|zdrow|dentyst/i, "pill"], [/szko|przedszk|składk/i, "bag"], [/zwierz|pies|kot/i, "heart"], [/rozryw|kino|hobby|stream|netflix/i, "film"], [/prezent|święt|urodz/i, "gift"], [/wakac|wyjazd|urlop/i, "sun"], [/ubezp/i, "umbrella"], [/sport|siłown/i, "run"]];
const GROUP_ICON = { przychody: "coins", mieszkanie: "bill", zycie: "box", raty: "card" };
const viewIcon = d => svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d }));
const ico = (key, cls) => h("span", { className: "ico" + (cls ? " " + cls : ""), "aria-hidden": "true" }, viewIcon(DRAW[key]));
const iconOf = c => c.group === "raty" ? "card" : (ICONS.find(x => x[0].test(c.name)) || [0, GROUP_ICON[c.group]])[1];
const round0 = n => zl(Math.round(n));
const daysText = n => n === 1 ? "1 dzień" : n + " dni";
const go = v => { view = v; fBack = null; render(); };
const forecast = () => Doradca.forecast(S, R, today());
const section = (title, label, act) => h("div", { className: "sec" }, h("h2", null, title), label && h("button", { className: "link", type: "button", onclick: act }, label + (label.startsWith("+") ? "" : " ›")));

/* ---------- Podpowiedzi ---------- */
const TIP_ICON = { zle: "alert", uwaga: "alert", dobrze: "good", info: "info" };
const allTips = () => Doradca.tips(S, R, today(), { zl, full });
const addIdea = x => {
  if (S.ideas.some(y => y.name === x.name)) return toast("Ten pomysł jest już na liście w zakładce Oszczędzanie.");
  S.ideas.push({ id: newId("p"), name: x.name, amount: x.amount, from: startMonth(), once: false, on: true });
  commit(true);
  toast("Dodano do pomysłów.", "Zobacz", () => go("oszczedzanie"));
};
function runTip(a) {
  if (a.expense) return entryForm();
  if (a.opening) return openingForm(a.opening);
  if (a.spent) return showEntries(...a.spent);
  if (a.month) cur = a.month;
  if (a.idea) return addIdea(a.idea);
  go(a.month ? "miesiac" : a.go);
}
function hideTip(t) {
  const d = new Date(); d.setDate(d.getDate() + 30);
  S.hidden[t.id] = isoDay(d);
  commit(true);
  toast("Ukryto na 30 dni.", "Cofnij", () => { delete S.hidden[t.id]; commit(true); });
}
const tipCard = t => h("section", { className: "card tip" }, ico(TIP_ICON[t.level], t.level),
  h("div", null, h("h3", null, t.title), h("p", null, t.text),
    t.why && h("details", { className: "why" }, h("summary", null, "Skąd to wiem"), h("p", null, t.why)),
    t.action && t.action.go !== view && h("button", { className: "link", type: "button", onclick: () => runTip(t.action) }, t.action.label + " ›")),
  h("button", { className: "x", type: "button", title: "Ukryj na 30 dni", "aria-label": "Ukryj na 30 dni: " + t.title, onclick: () => hideTip(t) }, viewIcon(DRAW.close)));

/* ---------- Do zapłaty ---------- */
// Rachunki i raty miesiąca do odhaczania. Niczego nie dolicza: budżet już ma te kwoty.
const isBill = c => (c.group === "mieszkanie" || c.group === "raty") && !c.minus;
function toPay(m) {
  const paid = (S.months[m] || {}).paid || [];
  const list = S.categories.filter(c => isBill(c) && Budzet.value(S, c, m) > 0).map(c => ({ c, v: Budzet.value(S, c, m), done: paid.includes(c.id) }));
  return { list, urgent: list.filter(x => !x.done && dueText(x.c, m, false)[1]).length, next: list.filter(x => !x.done && x.c.day).sort((a, b) => a.c.day - b.c.day)[0], done: list.filter(x => x.done).length, left: Math.round(list.reduce((a, x) => x.done ? a : a + x.v, 0) * 100) / 100 };
}
// Termin płatności w danym miesiącu. Dzień 31 w krótszym miesiącu oznacza ostatni dzień.
function dueText(c, m, done) {
  if (!c.day) return ["", ""];
  const last = new Date(Number(m.slice(0, 4)), mi(m) + 1, 0).getDate(), day = Math.min(c.day, last), date = m + "-" + String(day).padStart(2, "0"), text = "do " + day + " " + OF[mi(m)];
  if (done || m < today().slice(0, 7)) return [text, ""]; // w minionych miesiącach bez czerwonych ostrzeżeń
  const n = Math.round((new Date(date + "T12:00") - new Date(today() + "T12:00")) / 864e5);
  return n < 0 ? ["po terminie, było " + text, "neg"] : n === 0 ? ["dziś ostatni dzień", "due"] : n === 1 ? ["do jutra", "due"] : n <= 3 ? [text + ", za " + n + " dni", "due"] : [text, ""];
}
const daySelect = day => h("select", null, h("option", { value: "0" }, "bez terminu"), Array.from({ length: 31 }, (_, i) => h("option", { value: String(i + 1), selected: day === i + 1 }, "do " + (i + 1) + ". dnia miesiąca")));
function payCard(m) {
  const count = h("span", { className: "sub" }), left = h("b");
  // Wiersze powstają raz i tylko się zmieniają, bo podmiana w trakcie dotknięcia gubiła odhaczenie
  // Najpierw według terminu, na końcu płatności bez terminu
  const lines = S.categories.filter(isBill).sort((a, b) => (a.day || 99) - (b.day || 99)).map(c => {
    const box = h("input", { type: "checkbox", "aria-label": "Zapłacone: " + c.name, "data-key": "pay" + c.id, onchange: e => {
      const mo = Budzet.month(S, m), was = mo.paid || [];
      mo.paid = e.target.checked ? [...was, c.id] : was.filter(id => id !== c.id); commit(true);
    } }), sum = h("b"), due = h("span", { className: "sub" });
    const more = moreBtn(c, m);
    more.setAttribute("data-key", "q" + c.id);
    more.title = "Zmień kwotę lub usuń";
    more.setAttribute("aria-label", "Zmień kwotę lub usuń płatność: " + c.name);
    return { id: c.id, c, box, sum, due, row: h("div", { className: "payline", hidden: !Budzet.value(S, c, m) }, h("label", { className: "payrow" }, box, h("span", null, h("span", { className: "pname" }, c.name), due), sum), more) };
  });
  const card = h("details", { className: "card grp pay", open: openGroups.has("pay"), ontoggle: e => { e.target.open ? openGroups.add("pay") : openGroups.delete("pay"); } },
    h("summary", { className: "ghead", "data-key": "pay" }, h("h2", null, "Do zapłaty", count), left), lines.map(x => x.row),
    h("button", { className: "btn", type: "button", "data-key": "payadd", onclick: () => { flush(); paymentForm(m); } }, "+ Dodaj płatność"),
    h("p", { className: "small soft" }, "Odhacz, gdy zapłacisz. Sumy się nie zmienią, bo budżet już liczy te kwoty. Przycisk ⋯ zmienia kwotę albo usuwa płatność."));
  // Odświeża się razem z kwotami zmienianymi niżej na tym samym ekranie
  bind(() => {
    const p = toPay(m);
    count.textContent = p.list.length ? "zapłacone " + p.done + " z " + p.list.length : "nie ma jeszcze płatności";
    left.textContent = p.left || !p.list.length ? zl(p.left) : "✓ 0" + NB + "zł";
    for (const x of lines) {
      const now = p.list.find(y => y.c.id === x.id);
      // Wiersz z 0 zł znika dopiero przy następnym rysowaniu, żeby lista nie uciekła spod palca
      if (now) { x.row.hidden = false; x.box.checked = now.done; }
      x.sum.textContent = zl(now ? now.v : 0);
      const [t, cls] = dueText(x.c, m, !!now && now.done);
      const extra = Budzet.extras(S, x.c).filter(e => e.m === m);
      x.due.textContent = [t, extra.length && (extra.some(e => e.all) ? "spłata całości" : "w tym nadpłata " + zl(total(extra)))].filter(Boolean).join(" · "); x.due.className = "sub " + cls;
    }
  });
  return card;
}
function paymentForm(m) {
  const name = h("input", { type: "text", maxLength: 60, placeholder: "Np. ubezpieczenie, rata za telefon" }), sum = moneyIn(null);
  const day = daySelect(0), left = moneyIn(null), leftBox = h("label", { hidden: true }, "Ile zostało razem do spłaty", boxed(left), h("span", { className: "small soft" }, "Dzięki temu raty skończą się same, a dług pojawi się w „Długach”. Przy kredycie z odsetkami ustaw tam potem datę końca z umowy. Nie znasz kwoty? Zostaw puste, wtedy rata będzie co miesiąc, aż ją usuniesz."));
  const show = () => { leftBox.hidden = kind.value !== "raty" || when.value !== "stale"; };
  const kind = h("select", { onchange: show }, h("option", { value: "mieszkanie" }, "rachunek lub opłata"), h("option", { value: "raty" }, "rata"));
  const when = h("select", { onchange: show }, h("option", { value: "raz" }, "tylko " + full(m)), h("option", { value: "stale" }, "co miesiąc, od: " + full(m)));
  smallForm("Dodaj płatność", [
    h("label", null, "Nazwa", name), h("label", null, "Kwota", boxed(sum)),
    h("label", null, "Rodzaj", kind), h("label", null, "Kiedy", when), leftBox, h("label", null, "Termin", day),
    h("p", { className: "small soft" }, "Płatność doliczy się do budżetu i pojawi się też w grupie „Mieszkanie i rachunki” albo „Raty”.")
  ], "Dodaj", () => {
    const n = name.value.trim(), v = parse(sum.value);
    if (!n) return "Wpisz nazwę.";
    if (!v) return "Wpisz kwotę, np. 120,50.";
    if (isClosed(m)) return "Ten miesiąc jest już zamknięty.";
    const always = when.value === "stale", old = sameName(kind.value, n, m), debt = leftBox.hidden || !left.value.trim() ? null : parse(left.value);
    if (old && Budzet.value(S, old, m)) return "Taka płatność już jest. Jej kwotę zmienisz przyciskiem ⋯.";
    if (Number.isNaN(debt)) return "Popraw kwotę w polu „Ile zostało razem do spłaty”.";
    if (debt !== null && debt < v) return "Do spłaty nie może być mniej niż jedna rata.";
    if (old && always && old.group === "raty") return "Rata o tej nazwie już jest, ale ma teraz 0 zł. Zmień ją w zakładce Długi albo wpisz inną nazwę.";
    const copy = JSON.stringify(S);
    if (old) {
      // Pozycja już była, tylko z kwotą 0 zł: dostaje wpisaną kwotę, a wcześniejsze miesiące się nie zmieniają
      if (always) {
        // Dawne kwoty (także przerwy, czyli 0 zł) zapisane jako zmiany od miesiąca, żeby „było…” i ↺ zostały prawdziwe
        const steps = MONTHS.filter(x => x < m && x >= old.from).map(x => ({ from: x, amount: Budzet.defaultValue(old, x) }));
        old.changes = [...steps, { from: m, amount: v }].map(x => ({ ...x, last: false })).filter((x, i, a) => x.amount !== (i ? a[i - 1].amount : old.amount));
        if (old.from > m) old.from = m;
        // „Co miesiąc” znaczy do końca budżetu: bez dawnego końca, przerw i wyzerowanych miesięcy
        old.to = old.was = old.gone = old.end = "";
        old.before = null; old.extras = [];
        old.off = [];
        for (const x of MONTHS) if (x >= m && !isClosed(x) && S.months[x] && S.months[x].ov[old.id] === 0) Budzet.setValue(S, old, x, null);

      }
      if (Budzet.value(S, old, m) !== v) Budzet.setValue(S, old, m, v);
      old.day = Number(day.value);
      const mo = S.months[m];
      if (mo && mo.paid) mo.paid = mo.paid.filter(id => id !== old.id); // dodana od nowa, więc jeszcze niezapłacona
    } else {
      const c = addCategory({ group: kind.value, name: n, amount: v, from: m, to: always ? "" : m, debt, day: Number(day.value) });
      if (debt !== null) Budzet.replan(S, c);
    }
    openGroups.add("pay");
    setTimeout(() => { // po zapisie, żeby „Cofnij” wiedziało, czy coś się jeszcze zmieniło
      const data = S, stamp = S.saved;
      toast("Dodano: " + n + ", " + zl(v) + ".", "Cofnij", () => {
        if (S !== data || S.saved !== stamp) return toast("W międzyczasie coś się zmieniło. Płatność usuniesz przyciskiem ⋯.");
        S = Budzet.normalize(JSON.parse(copy)); commit(true);
      });
    });
  }, name);
}

/* ---------- Kolejność okienek ---------- */
// Zapamiętana w tym urządzeniu razem z wyglądem. Nowe okienka z kolejnych wersji trafiają na swoje domyślne miejsce.
const BOXES = {
  start: [["dzis", "Do wydania dziś"], ["rada", "Podpowiedź na teraz"], ["koniec", "Koniec miesiąca"], ["pay", "Do zapłaty"], ["wpisy", "Ostatnie wpisy"], ["tydzien", "Wydatki z 7 dni"], ["cel", "Cel oszczędzania"]],
  miesiac: [["stan", "Stan na początku miesiąca"], ["pay", "Do zapłaty"], ["przychody", "Przychody"], ["mieszkanie", "Mieszkanie i rachunki"], ["zycie", "Codzienne życie"], ["raty", "Raty"], ["sumy", "Wynik miesiąca"], ["notatki", "Notatki"]],
  podsumowanie: [["razem", "Razem"], ["wykres", "Przychody i wydatki na wykresie"], ["naj", "Najlepszy i najgorszy miesiąc"], ["in", "Co przynosi najwięcej"], ["out", "Na co wydajesz najwięcej"], ["lista", "Miesiąc po miesiącu"]]
};
function boxOrder(v) {
  const ids = BOXES[v].map(x => x[0]), mine = Wyglad.get("order")[v], list = (Array.isArray(mine) ? mine : []).filter((id, i, a) => ids.includes(id) && a.indexOf(id) === i);
  ids.forEach((id, i) => { if (!list.includes(id)) list.splice(i ? list.indexOf(ids[i - 1]) + 1 : 0, 0, id); });
  return list;
}
const arrange = (v, parts) => {
  const list = boxOrder(v).map(id => [id, [parts[id]].flat().filter(Boolean)]).filter(x => x[1].length);
  onScreen[v] = list.map(x => x[0]);
  return list.map(x => x[1]);
};
const orderLink = v => h("button", { className: "link", type: "button", "data-key": "order", onclick: () => { flush(); orderForm(v); } }, "Zmień kolejność okienek");
// Dlaczego okienka teraz nie widać i kiedy się pojawi
const WHY_HIDDEN = {
  koniec: () => today() < MONTHS[0] ? "pojawi się 1 stycznia 2027" : "pojawi się w miesiącu z budżetem",
  pay: () => view !== "miesiac" && today() < MONTHS[0] ? "pojawi się 1 stycznia 2027" : "nie ma go w zamkniętym miesiącu",
  tydzien: () => "pojawi się, gdy dodasz wydatek", cel: () => "pojawi się, gdy dodasz cel", lista: () => "pojawi się po drugim miesiącu z wpisami"
};
const onScreen = {}; // które okienka mają teraz co pokazać
// „Przelicz raty”: po przeliczeniu mówi prawdę o wyniku i daje się cofnąć
function recount(c, keep) {
  const copy = JSON.stringify(S);
  Budzet.replan(S, c, keep, true); commit(true);
  const d = Budzet.debts(S).find(x => x.c === c), data = S, stamp = S.saved;
  toast(!d || Math.abs(d.planned - d.left) < .005 ? "Raty przeliczone." : d.planned < d.left ? "Przy tej racie dług nie skończy się nawet za sto lat. Wpisz wyższą ratę." : "Raty nadal dają więcej niż dług. Sprawdź kwotę raty.", "Cofnij", () => {
    if (S !== data || S.saved !== stamp) return toast("W międzyczasie coś się zmieniło, więc nie mogę już cofnąć.");
    S = Budzet.normalize(JSON.parse(copy)); commit(true);
  });
}
function orderForm(v) {
  const was = binds; VIEWS[v].draw(); binds = was;
  const rows = h("div"), name = id => BOXES[v].find(x => x[0] === id)[1];
  const set = list => { if (!Wyglad.set("order", { ...Wyglad.get("order"), [v]: list })) toast("Nie udało się zapamiętać kolejności."); draw(); };
  const draw = () => {
    const list = boxOrder(v);
    rows.replaceChildren(...list.map((id, i) => {
      const move = (d, sign, word) => h("button", { className: "btn", type: "button", disabled: i + d < 0 || i + d >= list.length, "aria-label": name(id) + ": " + word, "data-move": id + d, onclick: () => {
        const l = [...list]; l.splice(i, 1); l.splice(i + d, 0, id); set(l);
        const b = [id + d, id + -d].map(k => rows.querySelector('[data-move="' + k + '"]')).find(x => x && !x.disabled); if (b) b.focus();
      } }, sign);
      return h("div", { className: "ord" }, h("span", null, i + 1 + ". " + name(id), !onScreen[v].includes(id) && h("span", { className: "sub" }, "Teraz niewidoczne, " + (WHY_HIDDEN[id] ? WHY_HIDDEN[id]() : "pojawi się, gdy będą dane") + ".")), move(-1, "↑", "wyżej"), move(1, "↓", "niżej"));
    }));
  };
  draw();
  const dlg = h("dialog", { className: "dlg", "aria-label": "Kolejność okienek", onclose: () => { dlg.remove(); if (view === v) render(true); } }, h("div", { className: "rules" },
    h("h2", null, "Kolejność okienek: " + VIEWS[v].name), h("p", { className: "small soft" }, "Strzałkami przesuń okienko wyżej lub niżej. Zapisuje się od razu, w tym urządzeniu."), rows,
    h("div", { className: "btns" }, h("button", { className: "btn main", type: "button", onclick: () => dlg.close() }, "Gotowe"),
      h("button", { className: "btn", type: "button", onclick: () => set([]) }, "Przywróć domyślną"))));
  document.body.append(dlg);
  openDialog(dlg);
}

/* ---------- Widok: Start ---------- */
// Wydatki z ostatnich 7 dni i porównanie z poprzednimi 7
function weekCard() {
  const from = dayAgo(6), prev = dayAgo(13), now = today();
  const a = S.expenses.filter(e => e.date >= from && e.date <= now), b = S.expenses.filter(e => e.date >= prev && e.date < from), sum = total(a), was = total(b);
  if (!a.length) return null;
  const top = S.categories.map(c => ({ c, v: total(a.filter(e => e.cat === c.id)) })).sort((x, y) => y.v - x.v)[0], d = Math.round(sum - was);
  return h("section", { className: "card" }, h("div", { className: "ghead plain" }, h("h2", null, "Wydatki z 7 dni"), h("b", null, zl(sum))),
    h("p", { className: "small soft" }, "Najwięcej: " + top.c.name + ", " + zl(top.v) + "." + (was ? Math.abs(d) < 1 ? " Tyle samo co w poprzednich 7 dniach." : " To o " + zl(Math.abs(d)) + (d > 0 ? " więcej" : " mniej") + " niż w poprzednich 7 dniach." : "")));
}
const WEEK = ["niedziela", "poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota"];
const OF = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];
const dayAgo = n => { const x = new Date(); x.setDate(x.getDate() - n); return isoDay(x); };
const dayName = t => {
  const base = Number(t.slice(8)) + " " + OF[Number(t.slice(5, 7)) - 1];
  return t === today() ? "Dziś, " + base : t === dayAgo(1) ? "Wczoraj, " + base : WEEK[new Date(t + "T12:00:00").getDay()] + ", " + base;
};
// Start liczy tylko kategorie z wydatkami. Stałe pozycje (np. kieszonkowe) są w zakładce Miesiąc doliczone osobno.
const fixedNote = m => {
  const f = S.categories.filter(c => c.group === "zycie" && !c.minus && !Budzet.tracked(S, c, m) && Budzet.value(S, c, m) > 0);
  return f.length ? " Bez stałych kwot (" + f.slice(0, 3).map(c => c.name).join(", ") + (f.length > 3 ? " i inne" : "") + ")." : "";
};
function hero(st) {
  const box = (...k) => h("section", { className: "card hero" }, ...k);
  const big = t => h("b", { className: "big" }, t);

  if (st.before) {
    const n = Math.round((Date.parse(MONTHS[0] + "-01T00:00:00Z") - Date.parse(today() + "T00:00:00Z")) / 864e5);
    const now = total(S.expenses.filter(e => e.date.startsWith(st.real)));
    return box("Budżet rusza 1 stycznia 2027", big("za " + daysText(n)),
      h("p", null, st.plan ? "Plan na codzienne życie w styczniu: " + zl(st.plan) + "." + fixedNote(st.m) : "Wpisz najpierw, ile miesięcznie chcesz wydawać na codzienne życie."),
      h("p", null, now > 0 ? "Na próbę: w tym miesiącu wpisałaś " + zl(now) + "." : "Wydatki możesz wpisywać już teraz, na próbę. Nie zmienią budżetu."));
  }
  if (!st.plan) return box(big("Ustal plan"), h("p", null, "Wpisz, ile miesięcznie chcesz wydawać na codzienne życie. Wtedy zobaczysz tu kwotę na każdy dzień."),
    h("div", { className: "btns" }, h("button", { className: "btn", type: "button", onclick: () => go("domyslne") }, "Wpisz kwoty")));
  if (st.closed) return box("Ten miesiąc jest już zamknięty. Zostało", big(zl(st.row.left)), h("p", null, "Kwota na dziś wróci 1. dnia następnego miesiąca."));
  const fill = h("i"), mark = h("u"); fill.style.width = Math.min(100, st.spent / st.plan * 100) + "%"; mark.style.left = Math.min(99, st.d / st.dim * 100) + "%";
  const over = st.left < 0, used = !over && st.todayLeft < .5, tomorrow = st.daysLeft > 1 ? Math.max(0, Math.floor(Math.min(2 * st.plan / st.dim, st.left / (st.daysLeft - 1)))) : 0;
  // Ostatnie dni: nie zachęcaj do wydania całej reszty
  const last = !over && st.daysLeft <= 3 && st.left > 0, final = st.row.left;
  return box(over ? "Plan na codzienne życie przekroczony o" : last ? "Zostało z planu na ten miesiąc" : "Do wydania dziś",
    big(over ? zl(-st.left) : last ? zl(st.left) : used ? zl(0) : "ok. " + round0(Math.floor(st.todayLeft))),
    last && h("p", null, st.started ? (final < 0 ? "Czego nie wydasz, zmniejszy minus: nawet do " + zl(-final) + "." : "Czego nie wydasz, zostanie: nawet " + zl(final) + ".") : "W tym miesiącu nie ma jeszcze żadnych wydatków. Dopisz je, żeby ta kwota była prawdziwa."),
    used && !last && h("p", null, "Dzisiejsza pula wykorzystana." + (st.daysLeft > 4 ? " Od jutra ok. " + zl(tomorrow) + " dziennie." : st.row.left < 0 ? " Czego nie wydasz do końca miesiąca, zmniejszy minus." : " Czego nie wydasz do końca miesiąca, zostanie.")),
    h("div", { className: "bar", role: "img", "aria-label": "Wydane " + Math.round(st.spent / st.plan * 100) + "% planu, minęło " + Math.round(st.d / st.dim * 100) + "% miesiąca" }, fill, mark),
    h("p", null, "Wydane " + zl(st.spent) + " z " + zl(st.plan) + (over ? "." : ". Zostało " + zl(st.left) + " na " + daysText(st.daysLeft) + ".") + (over ? " Do końca miesiąca: " + daysText(st.daysLeft) + "." : "")),
    h("details", null, h("summary", null, "Skąd ta kwota"),
      fixedNote(st.m) && h("p", null, "Codzienne życie." + fixedNote(st.m)),
      h("p", null, over || last ? "Wydatki z tego miesiąca (" + zl(st.spent) + ") porównane z planem kategorii, które liczą się z wydatków (" + zl(st.plan) + "). Kreska na pasku pokazuje dzisiejszy dzień."
        : "Plan kategorii liczonych z wydatków minus wszystkie wpisane wydatki z tego miesiąca, oprócz dzisiejszych. Dzielę to na " + daysText(st.daysLeft) + " do końca miesiąca (z dzisiejszym) i odejmuję dzisiejsze wydatki: " + zl(st.todaySpent) + ". Jeden dzień dostaje najwyżej dwie zwykłe dzienne części planu. Kreska na pasku pokazuje dzisiejszy dzień.")));
}
function endCard(st, fast) {
  const diff = Math.round((st.expected - st.planned) * 100) / 100;
  const text = st.closed ? "Miesiąc zamknięty." : diff < -1 ? "To o " + zl(-diff) + " gorzej, niż zakłada plan." : st.expected < 0 ? "Plan zakłada taki minus." : "Plan nie jest przekroczony.";
  const pace = fast && diff >= -1 && !st.closed ? " Zmieścisz się w nim, jeśli trochę zwolnisz." : "";
  if (Budzet.hasOpening(S)) {
    const r = forecast().rows[MONTHS.indexOf(st.m)], sum = x => zl(Math.round((r.start + x) * 100) / 100);
    return h("section", { className: "card" }, h("div", { className: "ghead plain" }, h("h2", null, "Na koniec miesiąca będziesz mieć"), h("b", null, zl(r.cum))),
      h("p", { className: "small soft" }, "Na początku miesiąca: " + zl(r.start) + ". W tym miesiącu: " + signed(st.expected) + ". " + text + pace),
      st.rest > 0 && h("div", { className: "ends" }, h("div", null, h("span", null, "Gdy wydasz resztę planu"), h("b", null, zl(r.cum))), h("div", null, h("span", null, "Gdy nic już nie wydasz"), h("b", null, sum(st.started ? st.row.left : st.row.left + st.plan)))));
  }
  return h("section", { className: "card" }, h("div", { className: "ghead plain" }, h("h2", null, "Koniec miesiąca"), h("b", null, zl(st.expected))), h("p", { className: "small soft" }, text + pace),
    st.rest > 0 && h("div", { className: "ends" }, h("div", null, h("span", null, "Gdy wydasz resztę planu"), h("b", null, zl(st.expected))), h("div", null, h("span", null, "Gdy nic już nie wydasz"), h("b", null, zl(st.started ? st.row.left : Math.round((st.row.left + st.plan) * 100) / 100)))));
}
function drawStart() {
  const d = new Date(), st = Doradca.state(S, R, today()), list = allTips(), hour = d.getHours();
  const recent = [...S.expenses, ...S.incomes].filter(e => e.date <= today()).sort(byNewest).slice(0, 3);
  const goal = S.goals.find(g => !g.done), fill = h("i");
  if (goal) fill.style.width = Math.min(100, Budzet.balance(S, goal) / goal.target * 100) + "%";
  const recentCard = [
    section("Ostatnie wpisy", recent.length > 0 && "Wszystkie", () => go("wydatki")),
    h("section", { className: "card" }, recent.length ? recent.map(e => h("div", { className: "line" }, entryItem(e, true, isIncome(e)),
      h("button", { className: "gear bare", type: "button", title: "Dodaj podobny", "aria-label": "Dodaj podobny wpis: " + (e.note || catOf(e.cat).name), onclick: () => entryForm(null, { amount: e.amount, cat: e.cat, note: e.note }, isIncome(e)) }, viewIcon(DRAW.again))))
      : h("p", { className: "soft" }, "Nie ma jeszcze wpisów. Wydatek albo przychód dodasz przyciskiem „Dodaj” w menu."))];
  const bills = st.live && !st.closed && toPay(st.m);
  const boxes = arrange("start", {
    dzis: hero(st),
    rada: [section("Podpowiedź na teraz", list.length > 1 ? "Wszystkie (" + list.length + ")" : "Doradca", () => go("doradca")),
      list.length ? tipCard(list[0]) : h("section", { className: "card" }, "Wszystko w porządku. Nowe podpowiedzi pojawią się, gdy dopiszesz wydatki.")],
    koniec: st.live && endCard(st, list.some(t => t.id.startsWith("tempo-"))),
    pay: bills && [section("Do zapłaty", "+ Dodaj płatność", () => paymentForm(st.m)), h("button", { className: "card topay", type: "button", onclick: () => { cur = st.m; openGroups.add("pay"); go("miesiac"); const p = document.querySelector(".pay"); if (p) p.scrollIntoView({ block: "center" }); } },
      bills.left ? h("span", null, h("b", null, "Zostało w tym miesiącu"), h("span", { className: "small soft" }, "zapłacone " + bills.done + " z " + bills.list.length), bills.next && (([t, cls]) => h("span", { className: "small " + (cls || "soft") }, bills.next.c.name + ": " + t + (bills.urgent > 1 ? " (pilne: " + bills.urgent + ")" : "")))(dueText(bills.next.c, st.m, false))) : h("span", null, h("b", null, bills.list.length ? "✓ Rachunki i raty opłacone" : "Nie ma jeszcze płatności")),
      h("b", null, (bills.left ? zl(bills.left) + " " : "") + "›"))],
    wpisy: recentCard,
    tydzien: weekCard(),
    cel: goal && [section("Cel: " + goal.name, "Oszczędzanie", () => go("oszczedzanie")), h("section", { className: "card" }, zl(Budzet.balance(S, goal)) + " z " + zl(goal.target), h("div", { className: "bar" }, fill))]
  });
  const half = Math.ceil(boxes.length / 2); // na szerokim ekranie dwie kolumny: najpierw lewa, potem prawa
  return [
    h("div", { className: "hello" }, h("h1", null, hour < 5 || hour >= 18 ? "Dobry wieczór" : "Dzień dobry"), h("span", { className: "soft" }, WEEK[d.getDay()] + ", " + d.getDate() + " " + OF[d.getMonth()])),
    h("div", { className: "cols" }, h("div", null, boxes.slice(0, half).flat()), h("div", null, boxes.slice(half).flat())),
    orderLink("start")
  ];
}

/* ---------- Widok: Doradca ---------- */
let buy = { price: null, m: null, cat: "" };
function buyCard() {
  const open = MONTHS.filter(m => m >= startMonth() && m <= R.end && !isClosed(m)), out = h("div", { role: "status" });
  if (!open.length) return null;
  if (!open.includes(buy.m)) buy.m = open[0];
  const price = h("input", { type: "text", inputMode: "decimal", autocomplete: "off", placeholder: "0,00", "aria-label": "Cena", value: num2text(buy.price) });
  const show = () => {
    const v = parse(price.value), c = catOf(buy.cat) || null;
    buy.price = v || null;
    if (!price.value.trim()) return out.replaceChildren();
    if (!v) return out.replaceChildren(h("p", { className: "small neg" }, "Wpisz samą kwotę, np. 149,90."));
    const r = Doradca.canBuy(S, R, today(), buy.m, c, v), facts = [];
    const title = { tak: "Mieści się w planie", plan: "Mieści się w planie, ale to nie są wolne pieniądze", przesun: "Ponad plan kategorii, ale mieści się w całym planie", uwaga: "Pogorszy koniec miesiąca o " + zl(r.over), nie: "Pogorszy koniec miesiąca o " + zl(r.over) }[r.verdict];
    if (c && r.room !== null) facts.push("Kategoria „" + c.name + "”: " + (r.room - v >= 0 ? "zostanie " + zl(Math.round((r.room - v) * 100) / 100) : "razem ponad plan będzie " + zl(Math.round((v - r.room) * 100) / 100)) + ".");
    if (r.over && !r.catOver && c && r.room !== null) facts.push("W tej kategorii jeszcze coś jest, ale cały plan na codzienne życie już się kończy.");
    if (r.daily !== null) facts.push("Na codzienne życie zostanie ok. " + round0(Math.floor(r.daily)) + " dziennie (teraz ok. " + round0(Math.floor(r.dailyNow)) + ").");
    facts.push((Budzet.hasOpening(S) ? "Wynik miesiąca: " : "Koniec miesiąca: ") + (r.over ? "ok. " + zl(r.after) + " zamiast " + zl(r.before) + "." : "bez zmian, ok. " + zl(r.after) + "."));
    if (Budzet.hasOpening(S)) {
      facts.push("Na koniec miesiąca będziesz mieć ok. " + zl(r.end) + (r.over ? " zamiast " + zl(Math.round((r.end + r.over) * 100) / 100) : "") + ".");
      if (r.over && r.after < 0 && r.end >= 0) facts.push("Pokryją to pieniądze, które już masz.");
      if (r.end >= 0 && r.dry) facts.push("Według planu pieniądze skończą się w miesiącu: " + full(r.dry) + (r.over ? r.dryNow === r.dry ? ", tak samo jak bez tego zakupu" : r.dryNow ? ". Bez tego zakupu: " + full(r.dryNow) : ". Bez tego zakupu wystarczą" : "") + ".");
    }
    if (r.from) facts.push((r.over ? "Żeby to wyrównać, możesz" : "To się uda, jeśli o tyle mniej wydasz gdzie indziej. Możesz na przykład") + " wydać mniej w kategorii „" + r.from.c.name + "” (zostało tam " + zl(r.from.left) + ").");
    if (r.verdict === "nie") facts.push(r.later ? "Pierwszy miesiąc z taką nadwyżką w planie: " + full(r.later) + "." : "W planie nie ma teraz miesiąca z taką nadwyżką. Żeby na to odłożyć, trzeba najpierw wydać mniej gdzie indziej albo mieć dodatkowy przychód.");
    out.replaceChildren(h("div", { className: "verdict " + r.verdict }, h("b", null, title), h("ul", null, facts.map(f => h("li", null, f))),
      h("div", { className: "btns" }, r.over > 0 && h("button", { className: "btn", type: "button", onclick: () => goalForm(null, v) }, "Utwórz cel"),
        buy.m === today().slice(0, 7) && h("button", { className: "btn", type: "button", onclick: () => entryForm(null, { amount: v, cat: buy.cat, note: "" }) }, "Zapisz jako wydatek"))));
  };
  price.addEventListener("input", show);
  const card = h("section", { className: "card" }, h("h2", null, "Czy mogę to kupić?"), h("p", { className: "small soft" }, "Wpisz cenę, a pokażę, co zakup zmieni w budżecie. Niczego nie zapisuję."),
    h("div", { className: "two filters" }, h("label", null, "Cena", boxed(price)),
      h("label", null, "Kiedy", h("select", { onchange: e => { buy.m = e.target.value; show(); } }, open.map(m => h("option", { value: m, selected: m === buy.m }, full(m)))))),
    h("div", { className: "filters" }, h("label", null, "Z jakiej kategorii", h("select", { onchange: e => { buy.cat = e.target.value; show(); } },
      h("option", { value: "" }, "Nie ma tego w planie"), S.categories.filter(c => c.track).map(c => h("option", { value: c.id, selected: c.id === buy.cat }, c.name))))), out);
  show();
  return card;
}
let moreTips = false;
function drawAdvisor() {
  const st = Doradca.state(S, R, today()), list = allTips(), ways = Doradca.ways(S, R, today()), per = Doradca.hundred(S, R, today()), need = forecast().need, scale = Doradca.scale(S, R, today());
  const hidden = Object.values(S.hidden).some(x => x >= today()), sum = ways.reduce((a, w) => a + w.eff, 0);
  return [
    h("h1", null, "Doradca"),
    h("p", { className: "soft" }, "Liczę tylko z kwot, które wpisujesz. Nic nie opuszcza tego urządzenia."),
    section("Co warto zrobić", hidden && "Pokaż ukryte", () => { S.hidden = {}; commit(true); }),
    ...(list.length ? list.slice(0, moreTips ? list.length : 3).map(tipCard) : [h("section", { className: "card" }, "Nic pilnego. Wróć, gdy dopiszesz wydatki.")]),
    list.length > 3 && h("button", { className: "btn", type: "button", "aria-expanded": String(moreTips), "data-key": "moretips", onclick: () => { moreTips = !moreTips; render(true); } }, moreTips ? "Pokaż tylko najważniejsze" : "Pokaż pozostałe (" + (list.length - 3) + ")"),
    buyCard(),
    ways.length > 0 && h("section", { className: "card" }, h("h2", null, "Gdzie przyoszczędzić"),
      h("p", { className: "small soft" }, ways.some(w => w.real) ? "Przykłady liczone od Twojej średniej z ostatnich miesięcy, a gdy jej brak, od planu." : "Przykłady liczone od planu. Po pierwszym miesiącu z wydatkami policzę je z prawdziwych kwot."),
      ways.map(w => { const has = S.ideas.some(x => x.name === w.name);
        return h("div", { className: "way" }, ico(iconOf(w.c)), h("div", null,
          h("div", { className: "top" }, h("b", null, w.c.name), h("b", null, zl(w.save) + " / mies.")),
          h("p", { className: "small soft" }, "To " + w.pct + "% z " + round0(w.base) + (w.real ? " (średnia)" : " (plan)") + ". Rocznie " + zl(w.save * 12) + "."),
          h("p", null, w.how),
          w.eff < w.save && h("p", { className: "small soft" }, w.eff < 5 ? "Teraz wydajesz tu więcej niż plan, więc oszczędność najpierw pomoże do niego wrócić. Prognozy nie poprawi." : "Teraz wydajesz tu więcej niż plan, dlatego do prognozy liczy się tylko " + zl(w.eff) + "."),
          w.eff < 5 ? null : has ? h("p", { className: "small pos" }, "✓ Jest na liście pomysłów") : h("button", { className: "link", type: "button", "aria-label": "Dodaj do pomysłów: " + w.name, onclick: () => addIdea({ name: w.name, amount: w.eff }) }, "+ Dodaj do pomysłów"))); }),
      h("div", { className: "sim" }, h("div", null, h("span", null, "Razem poprawi prognozę o"), h("b", null, zl(sum) + " / mies.")),
        need > 0 && h("div", null, h("span", null, "Brakuje do wyjścia na zero"), h("b", null, zl(need) + " / mies."))),
      need > sum && h("p", null, "Same mniejsze zakupy pomogą, ale tej luki nie zamkną. Więcej zmieniają duże pozycje: rachunki, raty i przychody. Skalę widać niżej.")),
    per && h("section", { className: "card" }, h("h2", null, "Na co idzie każde 100 zł"), h("p", { className: "small soft" }, full(st.m) + ", przychody " + zl(per.income) + (st.started && !st.closed ? ". Codzienne życie: plan, a gdzie już przekroczony, to wydane." : st.closed ? "." : ". Według planu.")),
      per.list.map(x => { const fill = h("i"); fill.style.width = Math.min(100, x.per) + "%";
        return h("div", { className: "per" }, h("div", null, h("span", null, x.name), h("b", null, x.per < .5 ? "mniej niż 1 zł" : round0(x.per))), h("div", { className: "bar" }, fill)); }),
      h("p", null, h("b", null, per.all > 100.5 ? "Razem " + round0(per.all) + " na każde 100 zł przychodu, czyli o " + round0(per.all - 100) + " za dużo." : "Z każdych 100 zł zostaje ok. " + round0(Math.max(0, 100 - per.all)) + "."))),
    scale.length > 1 && h("section", { className: "card" }, h("h2", null, "Co zmienia najwięcej"), h("p", { className: "small soft" }, "Dla porównania: ile dałaby zmiana największych pozycji o 5%. To skala, a nie zalecenie."),
      scale.map(x => h("div", { className: "savec" }, h("span", null, x.name + ": " + x.text), h("b", null, zl(x.v) + " / mies.")))),
    h("p", { className: "small soft" }, "To proste obliczenia, a nie porada specjalisty. Gdy raty stają się za duże, możesz skorzystać z bezpłatnego poradnictwa obywatelskiego. O najbliższy punkt zapytaj w urzędzie gminy lub starostwie.")
  ];
}

/* ---------- Widok: Wygląd, Więcej ---------- */
function drawLook() {
  const set = (k, v) => { if (!Wyglad.set(k, v)) toast("Nie udało się zapamiętać wyglądu."); render(true); };
  const pick = (k, list, swatch) => h("div", { className: "sw" }, list.map(([id, name]) => h("button", { type: "button", "aria-pressed": String(Wyglad.get(k) === id), onclick: () => set(k, id) },
    swatch && h("i", { "data-theme": id }), name)));
  return [
    h("h1", null, "Wygląd"),
    h("section", { className: "card" }, h("h2", null, "Kolor"), pick("theme", Wyglad.THEMES, true)),
    h("section", { className: "card" }, h("h2", null, "Jasny czy ciemny"), pick("mode", Wyglad.MODES)),
    h("section", { className: "card" }, h("h2", null, "Styl"), h("p", { className: "small soft" }, "Miękki ma zaokrąglone karty z cieniem, a Prosty cienkie ramki."), pick("shape", Wyglad.SHAPES)),
    h("section", { className: "card" }, h("h2", null, "Kolejność okienek"), h("p", { className: "small soft" }, "Wybierz zakładkę i ustaw, co ma być pierwsze."),
      h("div", { className: "btns" }, Object.keys(BOXES).map(v => h("button", { className: "btn", type: "button", "data-key": "ord" + v, onclick: () => orderForm(v) }, VIEWS[v].name)))),
    h("p", { className: "small soft" }, "Wygląd zapamiętuje się w tym urządzeniu i nie zmienia Twoich danych.")
  ];
}
const drawMore = () => [h("h1", null, "Więcej"), h("div", { className: "menu" }, Object.entries(VIEWS).filter(([, v]) => v.about).map(([k, v]) =>
  h("button", { className: "card", type: "button", onclick: () => go(k) }, h("span", { className: "ico" }, viewIcon(v.icon)), h("span", null, h("b", null, v.name), h("span", { className: "small" }, v.about)))))];

/* ---------- Widok: Miesiąc ---------- */
// Ile z planu na codzienne życie jeszcze zostało (przekroczenia są odjęte). Miniony miesiąc nie ma już reszty planu.
const rest = m => { const st = Doradca.state(S, R, today(), m); return st.started ? st.rest : 0; };
const afterRest = m => Doradca.state(S, R, today(), m).expected;
// Gdy jest stan początkowy, „koniec miesiąca” to pieniądze, które zostaną, a nie sam wynik miesiąca
const monthEnd = m => Budzet.hasOpening(S) ? forecast().rows[MONTHS.indexOf(m)].cum : afterRest(m);
function restNote(m) {
  const p = h("p", { className: "note" }, m < today().slice(0, 7) && "Wpisy z tego miesiąca wyglądają na niepełne. Dopisz brakujące albo zamknij miesiąc. ", "Z planu na codzienne życie zostało ", live("b", "", () => zl(rest(m))),
    Budzet.hasOpening(S) ? ". Jeśli tyle wydasz, na koniec miesiąca będziesz mieć " : ". Jeśli tyle wydasz, miesiąc skończy się kwotą ", live("b", "", () => zl(monthEnd(m)), () => monthEnd(m)), ".");
  bind(() => { p.hidden = !rest(m); });
  return p;
}
const openGroups = new Set(["zycie"]), openEmpty = new Set();
const monthState = m => { const now = today().slice(0, 7); return isClosed(m) ? ["Zamknięty", " closed"] : m === now ? ["Trwa", " now"] : m < now ? ["Do zamknięcia", " now"] : ["Przyszły", ""]; };
// Zamykanie krok po kroku: najpierw pokazuje, co jeszcze sprawdzić
function closeForm(m) {
  const now = today().slice(0, 7), r = row(m), est = S.categories.filter(c => c.est && Budzet.value(S, c, m) && !Budzet.isOver(S, c, m) && !Budzet.fromExpenses(S, c, m) && !Budzet.fromIncomes(S, c, m));
  const less = S.categories.filter(c => Budzet.fromIncomes(S, c, m) && Budzet.income(S, c, m).part > 0 && Budzet.income(S, c, m).part < Budzet.plan(S, c, m));
  const early = m >= now, st = Budzet.started(S, m);
  const bills = toPay(m), unpaid = bills.done ? bills.list.filter(x => !x.done) : []; // przypomina tylko, gdy ktoś odhacza
  const step = (n, title, ...text) => h("li", null, h("b", null, title), h("div", { className: "small soft" }, text));
  const dlg = h("dialog", { className: "dlg", "aria-label": "Zamknij miesiąc", onclose: () => dlg.remove() }, h("div", { className: "rules" },
    h("h2", null, "Zamknij: " + full(m)),
    early && h("p", { className: "warn" }, m === now ? "Ten miesiąc jeszcze trwa. Najlepiej zamknąć go po ostatnim dniu." : "Ten miesiąc jeszcze się nie zaczął. Zamknięcie odejmie jego raty od długów."),
    h("ol", { className: "steps" },
      step(1, "Przychody: " + zl(r.sum.przychody), less.length ? "Wpisane wpłaty są mniejsze niż plan: " + less.map(c => c.name).join(", ") + ". Dopisz resztę albo w zakładce Miesiąc rozwiń tę pozycję i wybierz „Więcej nie wpłynie”." : "Czy tyle naprawdę wpłynęło?"),
      step(2, "Rachunki i raty: " + zl(Math.round((r.sum.mieszkanie + r.sum.raty) * 100) / 100), est.length ? "To wciąż szacunki: " + est.map(c => c.name).join(", ") + "." : "Czy kwoty zgadzają się z rachunkami?", unpaid.length > 0 && " Nieodhaczone: " + unpaid.map(x => x.c.name).join(", ") + "."),
      step(3, "Codzienne życie: " + zl(r.sum.zycie), st ? "Czy wszystkie wydatki są dopisane?" : "Nie ma wpisanych wydatków, więc liczy się plan.")),
    h("p", null, "Zostaje: ", h("b", { className: sign(r.left) }, zl(r.left))),
    h("div", { className: "btns" },
      h("button", { className: "btn main", type: "button", onclick: () => {
        dlg.close(); Budzet.close(S, m); commit(true);
        toast("Zamknięto: " + full(m) + ".", "Cofnij", () => { if (isClosed(m)) { Budzet.reopen(S, m); commit(true); } });
      } }, "Zamknij miesiąc"),
      h("button", { className: "btn", type: "button", onclick: () => dlg.close() }, "Jeszcze nie"))));
  document.body.append(dlg);
  openDialog(dlg);
}
function drawMonth() {
  const m = cur, i = MONTHS.indexOf(m), closed = isClosed(m), part = rest(m) > 0, [word, cls] = monthState(m);
  const jump = k => { cur = MONTHS[k]; render(); };
  const line = (label, f, color, big) => h("div", { className: big ? "big" : "" },
    h("span", null, label), live("b", "", () => { const v = f(); return v === null ? "—" : color === 2 ? signed(v) : zl(v); }, color ? () => f() || 0 : null));
  const note = h("textarea", { id: "note", value: (S.months[m] || {}).note || "", placeholder: "Np. wyższy rachunek za prąd, premia…",
    oninput: e => { Budzet.month(S, m).note = e.target.value; save(); } });
  const rowOf = c => {
    const sub = h("div", { className: "sub" });
    const r = h("div", null, ico(iconOf(c)), h("div", { className: "nm" }, (c.minus ? "− " : "") + c.name, sub), undoBtn(c, m, 0), moneyBox(cellOpts(c, m)), !closed && moreBtn(c, m));
    bind(() => {
      const over = Budzet.isOver(S, c, m);
      r.className = "row" + (over ? " over" : "") + (closed ? " locked" : "");
      sub.textContent = over ? "było " + zl(Budzet.baseValue(S, c, m)) : [c.est && "szacunek", c.hint].filter(Boolean).join(" · ");
    });
    return Budzet.tracked(S, c, m) ? trackedRow(c, m, r) : c.group === "przychody" ? incomeRow(c, m, r) : r;
  };
  const group = g => {
    // Wpis jednorazowy widać tylko w jego miesiącu, żeby nie zaśmiecał pozostałych
    const all = S.categories.filter(c => c.group === g.id && (!c.from || c.from !== c.to || c.from === m || Budzet.value(S, c, m)) && (!isEnded(c, m) || Budzet.value(S, c, m)));
    const empty = all.filter(c => !Budzet.value(S, c, m) && !Budzet.plan(S, c, m)), some = all.filter(c => !empty.includes(c));
    const key = m + g.id;
    return h("details", { className: "card grp", open: openGroups.has(g.id), ontoggle: e => { if (e.target === e.currentTarget) e.target.open ? openGroups.add(g.id) : openGroups.delete(g.id); } },
      h("summary", { className: "ghead", "data-key": g.id }, h("h2", null, g.name), live("b", "", () => zl(row(m).sum[g.id]))),
      some.map(rowOf),
      empty.length > 0 && h("details", { className: "empty", open: openEmpty.has(key), ontoggle: e => { e.target.open ? openEmpty.add(key) : openEmpty.delete(key); } },
        h("summary", { "data-key": "e" + g.id }, "Pozycje z kwotą 0 zł (" + empty.length + ")"), empty.map(rowOf)),
      g.id === "zycie" && !closed && !Budzet.started(S, m) && S.categories.some(c => Budzet.tracked(S, c, m)) && h("p", { className: "small soft" }, "Kategorie z paskiem pokazują plan. Po pierwszym wydatku w tym miesiącu pokażą to, co naprawdę wydałaś."),
      !closed && g.id === "przychody" && h("button", { className: "btn main", type: "button", onclick: () => entryForm(null, { date: dayIn(m) }, true) }, "+ Dodaj przychód"),
      !closed && addEntry(g, m));
  };
  // Stan liczony z prognozy, czyli z resztą planu. Wiersz w tabeli liczy tylko to, co wpisane.
  const F = () => forecast().rows[i], has = Budzet.hasOpening(S);
  return [
    h("div", { className: "mhead" },
      h("div", { className: "mnav" },
        h("button", { className: "btn", disabled: i === 0, "aria-label": "Poprzedni miesiąc", onclick: () => jump(i - 1) }, "‹"),
        monthSelect(m, null, "Wybierz miesiąc", v => { cur = v; render(); }),
        h("button", { className: "btn", disabled: m === LAST, "aria-label": "Następny miesiąc", onclick: () => jump(i + 1) }, "›")),
      h("div", { className: "mstat" }, h("span", { className: "badge" + cls }, (closed ? "✓ " : "") + word),
        h("span", null, live("span", "", () => Budzet.hasOpening(S) ? "Na koniec: " : rest(m) ? "Prognoza: " : "Zostaje: "), live("b", "", () => zl(monthEnd(m)), () => monthEnd(m))))),
    !closed && restNote(m),
    closed && h("p", { className: "small soft" }, "Ten miesiąc jest zamknięty, więc kwoty są zablokowane. Żeby coś poprawić, otwórz go ponownie na dole strony."),
    ...arrange("miesiac", { stan: h("section", { className: "card openc" }, h("div", null, h("b", null, i ? "Stan na początku miesiąca" : "Stan początkowy"),
        h("div", { className: "small soft" }, m in S.openings ? "wpisany przez Ciebie" : has && i ? "przeniesiony z poprzedniego miesiąca" : "ile masz pieniędzy na start")),
      h("button", { className: "spent", type: "button", "data-key": "stan", "aria-label": "Zmień stan na początku miesiąca", onclick: () => { flush(); openingForm(m); } }, has ? live("span", "", () => zl(F().start)) : "Wpisz")),
    pay: !closed && payCard(m),
    ...Object.fromEntries(GROUPS.map(g => [g.id, group(g)])),
    sumy: h("section", { className: "card sums" },
      line("Przychody", () => row(m).sum.przychody),
      line("Rachunki i życie", () => row(m).life),
      line("Raty", () => row(m).sum.raty),
      (S.goals.length > 0) && line("Odłożone na cele", () => row(m).saved),
      line(part ? "Zostaje na dziś, przed wydaniem reszty planu" : "Zostaje w miesiącu", () => row(m).left, 1, true),
      part && line(has ? "Wynik miesiąca (prognoza)" : "Prognoza na koniec miesiąca", () => afterRest(m), 1),
      line(has ? "Stan na koniec miesiąca" + (part ? " (prognoza)" : "") : "Narastająco od stycznia 2027", () => has ? F().cum : row(m).cum, 1),
      !part && line("Różnica względem poprzedniego miesiąca", () => row(m).diff, 2)),
    notatki: h("section", { className: "card" },
      h("h2", null, h("label", { htmlFor: "note" }, "Notatki: co się zmieniło")), h("p"), note) }).flat(),
    closed
      ? h("button", { className: "btn", onclick: () => {
        const was = S.categories.map(c => [c, Budzet.value(S, c, m)]);
        Budzet.reopen(S, m); commit(true);
        // Po przełączeniu „Liczona z wydatków” w zamkniętym miesiącu kwota może teraz wynikać z wpisów
        const moved = was.filter(([c, v]) => Math.abs(Budzet.value(S, c, m) - v) > .004).map(([c, v]) => c.name + " (było " + zl(v) + ", jest " + zl(Budzet.value(S, c, m)) + ")");
        toast(moved.length ? "Miesiąc jest otwarty. Zmieniły się kwoty: " + moved.join(", ") + "." : "Miesiąc jest otwarty, kwoty się nie zmieniły. Mocniejszym kolorem są oznaczone te, które różnią się od domyślnych.");
      } }, "Otwórz miesiąc ponownie")
      : h("div", null,
          h("button", { className: "btn main", onclick: () => { flush(); closeForm(m); } }, "Zamknij miesiąc"),
          h("p", { className: "small soft" }, "Zamknij miesiąc, gdy się skończy. Późniejsze zmiany kwot domyślnych już go nie ruszą.")),
    orderLink("miesiac")
  ];
}

/* ---------- Widok: Tabela ---------- */
let tabYear = ""; // rok pokazany w tabeli ("" = bieżący)
function drawTable() {
  let r = 0;
  const year = tabYear || startMonth().slice(0, 4), cols = MONTHS.filter(m => m.startsWith(year)), k = YEARS.indexOf(year);
  const turn = y => { tabYear = y; render(); };
  const focusCell = (a, b) => {
    const e = document.querySelector(`td[data-p="${a}-${b}"] :is(input,.fromexp)`);
    if (e && !e.disabled) { e.focus(); return true; }
    return false;
  };
  const sumRow = (label, f, cls, color) => h("tr", { className: cls }, h("th", { scope: "row" }, label),
    cols.map(m => live("td", "", () => { const v = f(row(m)); return v === null ? "—" : plain(v); }, color ? () => f(row(m)) || 0 : null)));
  const body = GROUPS.flatMap(g => [
    sumRow(g.name, x => x.sum[g.id], "g"),
    ...S.categories.filter(c => c.group === g.id).map(c => {
      const a = r++;
      return h("tr", null, h("th", { scope: "row" }, (c.minus ? "− " : "") + c.name), cols.map((m, b) => {
        if (Budzet.fromExpenses(S, c, m) || Budzet.fromIncomes(S, c, m)) return h("td", { className: "cell exp" + (isClosed(m) ? " closed" : ""), "data-p": a + "-" + b },
          h("button", { className: "fromexp", type: "button", "aria-label": c.name + ", " + full(m) + ": " + zl(Budzet.value(S, c, m)) + " z wpisów. Pokaż listę.",
            onclick: () => showEntries(m, c.id, c.group === "przychody"),
            onkeydown: e => { if (e.key === "ArrowDown" ? focusCell(a + 1, b) : e.key === "ArrowUp" && focusCell(a - 1, b)) e.preventDefault(); } },
            viewIcon(DRAW.bill), plain(Budzet.value(S, c, m))));
        const td = h("td", { "data-p": a + "-" + b }, undoBtn(c, m, -1), money(cellOpts(c, m, e =>
          (e.key === "Enter" || e.key === "ArrowDown") ? focusCell(a + 1, b) : e.key === "ArrowUp" ? focusCell(a - 1, b) : false)));
        bind(() => td.className = "cell" + (Budzet.isOver(S, c, m) ? " over" : "") + (isClosed(m) ? " closed" : ""));
        return td;
      }));
    })
  ]);
  return [
    h("h1", null, "Tabela roczna"),
    h("div", { className: "mnav year" },
      h("button", { className: "btn", type: "button", disabled: !k, "data-key": "rok-", "aria-label": "Poprzedni rok", onclick: () => turn(YEARS[k - 1]) }, "‹"),
      h("select", { "aria-label": "Wybierz rok", onchange: e => turn(e.target.value) }, YEARS.map(y => h("option", { value: y, selected: y === year }, y))),
      h("button", { className: "btn", type: "button", disabled: k === YEARS.length - 1, "data-key": "rok+", "aria-label": "Następny rok", onclick: () => turn(YEARS[k + 1]) }, "›")),
    h("div", { className: "legend" },
      h("span", null, h("i", { className: "lg-over" }), "kwota zmieniona ręcznie (↺ przywraca domyślną)"),
      h("span", null, viewIcon(DRAW.bill), " suma wpisów (kliknij, żeby zobaczyć listę)"),
      h("span", null, h("i", { className: "lg-closed" }), "✓ miesiąc zamknięty"),
      h("span", null, "Kwoty w zł. Kliknij komórkę, żeby wpisać kwotę.")),
    h("div", { className: "tscroll", tabIndex: 0, role: "region", "aria-label": "Tabela, rok " + year }, h("table", null,
      h("thead", null, h("tr", null, h("th", null, "Kategoria"), cols.map(m => h("th", { className: isClosed(m) ? "closed" : "", scope: "col" }, (isClosed(m) ? "✓ " : "") + short(m))))),
      h("tbody", null, ...body,
        sumRow("Razem przychody", x => x.sum.przychody, "s"),
        sumRow("Razem rachunki i życie", x => x.life, "s"),
        sumRow("Razem raty", x => x.sum.raty, "s"),
        S.goals.length > 0 && sumRow("Odłożone na cele", x => x.saved, "s"),
        Budzet.hasOpening(S) && sumRow("Stan na początku miesiąca", x => x.start, "s", true),
        sumRow("Zostaje w miesiącu", x => x.left, "s", true),
        sumRow(Budzet.hasOpening(S) ? "Stan na koniec miesiąca" : "Narastająco od stycznia 2027", x => x.cum, "s", true),
        sumRow("Różnica wzgl. poprzedniego miesiąca", x => x.diff, "s", true))))
  ];
}

/* ---------- Widok: Podsumowanie ---------- */
let sumP = "", sumG = "";      // okres ("" = wszystkie wpisane, rok albo miesiąc) i grupa wydatków
const sumMore = new Set();     // rozwinięte pełne listy
function rankList(key, list, all, o) {
  const top = list.length ? list[0].v : 0, few = list.length > 7 && !sumMore.has(key) ? list.slice(0, 6) : list;
  return [...few.map(x => {
    const fill = h("i"), per = all > 0 ? x.v / all * 100 : 0;
    fill.style.width = Math.max(1, x.v / top * 100) + "%";
    const sub = [(per < 1 ? "mniej niż 1" : Math.round(per)) + "% " + o.of, o.avg && o.avg.get(x.c) ? "średnio " + round0(o.avg.get(x.c)) + " / mies." : "", o.was ? changeText(x.v, o.was, x.c) : ""].filter(Boolean).join(" · ");
    const body = [ico(iconOf(x.c)), h("span", { className: "rk" },
      h("span", { className: "top" }, h("span", null, x.c.name), h("b", null, zl(x.v))), h("span", { className: "bar", "aria-hidden": "true" }, fill), h("span", { className: "sub" }, sub))];
    return x.n ? h("button", { className: "rank", type: "button", "data-key": "s" + x.c.id, onclick: () => showEntries(o.month, x.c.id, key === "in", scrollY) }, body, h("span", { className: "soft", "aria-hidden": "true" }, "›"))
      : h("div", { className: "rank" }, body, h("span", { className: "gap" }));
  }), list.length > 7 && h("button", { className: "link", type: "button", "data-key": "more" + key, "aria-expanded": String(sumMore.has(key)), onclick: () => { sumMore.has(key) ? sumMore.delete(key) : sumMore.add(key); render(true); } },
    sumMore.has(key) ? "Pokaż tylko największe" : "Pokaż wszystkie (" + list.length + ")")];
}
const IN = ["styczniu", "lutym", "marcu", "kwietniu", "maju", "czerwcu", "lipcu", "sierpniu", "wrześniu", "październiku", "listopadzie", "grudniu"];
const inMonthText = m => (mi(m) === 8 ? "we " : "w ") + IN[mi(m)];
function changeText(v, was, c) {
  const x = was.list.find(y => y.c === c), d = Math.round((v - (x ? x.v : 0)) * 100) / 100;
  return !x ? "0 zł " + inMonthText(was.m) : Math.abs(d) < 1 ? "" : round0(Math.abs(d)) + (d > 0 ? " więcej" : " mniej") + " niż " + inMonthText(was.m);
}
// Dwa słupki w jednej skali: przychody i wydatki, każdy podzielony kolorami na kategorie
let mixAll = false, mixSel = null; // wszystkie wydatki czy tylko codzienne; wybrany kolor { side, id }
const REST = "reszta";
function mixChart(r, all, month, prev) {
  const add = list => Math.round(list.reduce((a, x) => a + x.v, 0) * 100) / 100, life = list => list.filter(x => x.c.group === "zycie");
  // Kategoria dostaje kolor raz i już go nie zmienia (zapamiętany z wyglądem). Przychody zaczynają od zielonego, wydatki od niebieskiego.
  const build = (side, now, ever) => {
    const order = [...ever, ...now.filter(x => !ever.some(y => y.c === x.c))].map(x => x.c), keep = order.length > 8 ? order.slice(0, 7) : order;
    const saved = (Wyglad.get("colors") || {})[side] || {}, slot = {}, used = new Set();
    for (const c of keep) { const s = saved[c.id]; if (Number.isInteger(s) && s >= 0 && s < 8 && !used.has(s)) { slot[c.id] = s; used.add(s); } }
    for (const c of keep) if (!(c.id in slot)) { let s = side === "in" ? 5 : 0; while (used.has(s)) s = (s + 1) % 8; slot[c.id] = s; used.add(s); }
    if (JSON.stringify(slot) !== JSON.stringify(saved)) Wyglad.set("colors", { ...Wyglad.get("colors"), [side]: slot });
    const turn = c => (slot[c.id] + (side === "in" ? 3 : 0)) % 8; // stała kolejność w słupku: sąsiednie kolory dobrze się odróżniają
    const parts = now.filter(x => keep.includes(x.c)).sort((a, b) => turn(a.c) - turn(b.c)).map(x => ({ id: x.c.id, name: x.c.name, color: "var(--c" + (slot[x.c.id] + 1) + ")", v: x.v, n: x.n }));
    const rest = now.filter(x => !keep.includes(x.c));
    if (rest.length) parts.push({ id: REST, name: "Pozostałe", color: "var(--c0)", v: add(rest), rest });
    return { side, parts };
  };
  const sides = [build("in", r.inc, all.inc), build("out", life(r.out), life(all.out))];
  // Rachunki i raty jako dwie całości, dzięki temu codzienne kategorie zachowują swoje kolory
  if (mixAll) sides[1].parts.unshift(...[["mieszkanie", "Mieszkanie i rachunki", "var(--cm)"], ["raty", "Raty", "var(--cr)"]].map(([g, name, color]) => {
    const rest = r.out.filter(x => x.c.group === g);
    return rest.length && { id: "g-" + g, name, color, v: add(rest), rest };
  }).filter(Boolean));
  for (const s of sides) s.sum = add(s.parts);
  const top = Math.max(sides[0].sum, sides[1].sum), minus = r.minus.filter(x => x.c.group === "przychody" || x.c.group === "zycie" || mixAll);
  const outName = mixAll ? "Wszystkie wydatki" : "Codzienne wydatki";
  const info = h("div", { className: "vinfo", role: "status" }), others = h("p", { className: "small soft" }), marks = [], keys = [];
  const bars = h("div", { className: "vbars" }, sides.map(s => {
    const col = h("div", { className: "vcol", "aria-hidden": "true", onclick: e => {
      // Cienki pasek trudno trafić palcem, więc każdy łapie dotknięcie co najmniej na 24 px wysokości
      const near = marks.filter(k => k.side === s.side).map(k => { const b = k.el.getBoundingClientRect(), mid = (b.top + b.bottom) / 2, half = Math.max(12, b.height / 2); return { k, b, far: Math.abs(e.clientY - mid), half }; })
        .filter(x => x.far <= x.half).sort((a, b) => a.far / a.half - b.far / b.half)[0];
      pick(near ? { side: s.side, id: near.k.id } : null);
    } });
    const stack = h("div", { className: "vstack" });
    stack.style.height = (top ? s.sum / top * 100 : 0) + "%"; col.append(stack);
    // Największa kategoria stoi na dole, jak fundament
    for (const p of [...s.parts].reverse()) {
      const el = h("i", { title: p.name + ": " + zl(p.v) });
      el.style.flexGrow = p.v; el.style.background = p.color;
      marks.push({ side: s.side, id: p.id, el }); stack.append(el);
    }
    return col;
  }));
  const legend = h("div", { className: "vkeys" }, sides.map(s => h("div", null, s.parts.length ? [...s.parts].sort((a, b) => (a.id === REST) - (b.id === REST) || b.v - a.v).map(p => {
    const dot = h("span", { className: "dot" }); dot.style.background = p.color;
    const b = h("button", { type: "button", "data-key": "v" + s.side + p.id, onclick: () => pick({ side: s.side, id: p.id }) }, dot, h("span", null, p.name, h("b", null, zl(p.v))));
    keys.push({ side: s.side, id: p.id, b });
    return b;
  }) : h("p", { className: "small soft" }, s.side === "in" ? "Nie ma tu przychodów." : "Nie ma tu wydatków."))));
  function show() {
    const s = mixSel && sides.find(x => x.side === mixSel.side), p = s && s.parts.find(x => x.id === mixSel.id);
    if (!p) mixSel = null;
    const hit = k => !!p && k.side === mixSel.side && k.id === mixSel.id;
    bars.classList.toggle("vsel", !!p);
    marks.forEach(k => k.el.classList.toggle("on", hit(k)));
    keys.forEach(k => k.b.setAttribute("aria-pressed", String(hit(k))));
    others.hidden = !p || !p.rest;
    if (p && p.rest) others.textContent = p.name + ": " + p.rest.map(x => x.c.name + " " + zl(x.v)).join(", ") + ".";
    if (!p) return info.replaceChildren(h("span", { className: "soft" }, "Dotknij koloru, żeby zobaczyć kategorię i kwotę."));
    const dot = h("span", { className: "dot" }), per = p.v / s.sum * 100; dot.style.background = p.color;
    const list = prev && (s.side === "in" ? prev.r.inc : prev.r.out), change = prev && !p.rest ? changeText(p.v, { m: prev.m, list }, catOf(p.id)) : "";
    info.replaceChildren(dot, h("div", null, p.name, h("b", null, zl(p.v)), h("span", { className: "small soft" }, (per < 1 ? "mniej niż 1" : Math.round(per)) + "% " + (s.side === "in" ? "przychodów" : mixAll ? "wydatków" : "codziennych wydatków") + (p.rest ? " · lista pod wykresem" : "") + (change ? " · " + change : ""))),
      ...(p.n ? [h("button", { className: "link", type: "button", onclick: () => showEntries(month, p.id, s.side === "in", scrollY) }, "Wpisy ›")] : []));
  }
  // Drugie dotknięcie tego samego koloru wraca do całości
  function pick(x) { mixSel = x && mixSel && x.side === mixSel.side && x.id === mixSel.id ? null : x; show(); }
  show();
  return h("section", { className: "card" }, h("h2", null, mixAll ? "Przychody i wszystkie wydatki" : "Przychody i codzienne wydatki"),
    h("div", { className: "chips pick", role: "group", "aria-label": "Jakie wydatki pokazać" }, [[false, "Codzienne"], [true, "Wszystkie wydatki"]].map(([v, t]) =>
      h("button", { type: "button", "aria-pressed": String(mixAll === v), "data-key": "mix" + v, onclick: () => { mixAll = v; mixSel = null; render(true); } }, t))),
    info,
    h("div", { className: "vhead" }, sides.map(s => h("div", null, h("span", null, s.side === "in" ? "Przychody" : outName), h("b", null, zl(s.sum))))),
    bars, legend, others,
    minus.length > 0 && h("p", { className: "small soft" }, "Wykres nie odejmuje: " + minus.map(x => x.c.name + " " + zl(x.v)).join(", ") + ". Karta „" + BOXES.podsumowanie[0][1] + "” już to uwzględnia."),
    h("p", { className: "small soft" }, "Wysokość słupków pokazuje kwoty." + (mixAll ? "" : " Rachunki i raty zobaczysz po wybraniu „Wszystkie wydatki”.")));
}
const sumFold = (key, title, ...kids) => h("details", { className: "card grp", open: openGroups.has(key), ontoggle: e => { if (e.target === e.currentTarget) e.target.open ? openGroups.add(key) : openGroups.delete(key); } },
  h("summary", { className: "ghead", "data-key": key }, h("h2", null, title)), ...kids);
function drawSummary() {
  const day = today(), now = day.slice(0, 7), done = Doradca.entered(S, day), isPlan = !done.length;
  // Miesiąc, który dopiero będzie, ma w budżecie cały plan. Można go wybrać osobno, ale nie wchodzi do sum.
  const past = done.filter(m => m <= now || isClosed(m)), years = [...new Set(past.map(m => m.slice(0, 4)))];
  if (sumP && !done.includes(sumP) && !(years.length > 1 && years.includes(sumP))) sumP = "";
  if (!sumP && !isPlan && !past.length) sumP = done[0];
  const months = isPlan ? [startMonth()] : done.includes(sumP) ? [sumP] : past.filter(m => m.startsWith(sumP));
  const one = months.length === 1 ? months[0] : "", r = Doradca.report(S, R, months);
  const whole = m => Doradca.complete(S, m, day), ready = months.filter(whole);
  // Średnia tylko z zakończonych miesięcy, bo trwający by ją zaniżał
  const base = ready.length > 1 && Doradca.report(S, R, ready);
  const avg = list => base && new Map(list.map(x => [x.c, x.v / ready.length]));
  const before = one && whole(one) && MONTHS[MONTHS.indexOf(one) - 1], prev = before && done.includes(before) && whole(before) && Doradca.report(S, R, [before]);

  // Najlepszy i najgorszy miesiąc z ostatniego roku. Dopóki nie ma dwóch zakończonych, pokazuję plan.
  const ago = Number(now.slice(0, 4)) - 1 + now.slice(4), year = done.filter(m => m >= ago && m <= now);
  const real = year.filter(whole), gaps = year.filter(m => m < now && !whole(m)), fromPlan = real.length < 2;
  const rows = fromPlan ? MONTHS.slice(MONTHS.indexOf(startMonth())).slice(0, 12).map(m => forecast().rows[MONTHS.indexOf(m)]) : real.map(row);
  const best = rows.reduce((a, x) => x.left > a.left ? x : a), worst = rows.reduce((a, x) => x.left < a.left ? x : a);
  const tile = (title, x) => h("button", { className: "card", type: "button", "data-key": "t" + title, onclick: () => { cur = x.m; go("miesiac"); } },
    h("span", null, title), h("b", { className: sign(x.left) }, signed(x.left)), h("span", { className: "small soft" }, full(x.m) + " ›"));

  const groups = GROUPS.filter(g => r.out.some(x => x.c.group === g.id));
  if (!groups.some(g => g.id === sumG)) sumG = "";
  const out = r.out.filter(x => !sumG || x.c.group === sumG), outSum = Math.round(out.reduce((a, x) => a + x.v, 0) * 100) / 100;
  const allIn = r.inc.reduce((a, x) => a + x.v, 0), allOut = r.out.reduce((a, x) => a + x.v, 0);
  const noSpend = isPlan ? [] : months.filter(m => !isClosed(m) && !Budzet.started(S, m));
  // Wynik jest pewny, gdy wszystkie miesiące są zakończone. W pozostałych pokazuję też prognozę z resztą planu.
  const guess = m => Doradca.state(S, R, day, m).expected, hope = Math.round(months.reduce((a, m) => a + guess(m), 0) * 100) / 100;
  const sure = months.every(whole), same = !sure && Math.abs(hope - r.left) < .005, lack = isPlan ? [] : months.filter(m => Doradca.incomplete(S, m, day));
  const opt = { month: one || sumP || (years.length === 1 ? years[0] : "") }, open = isPlan ? [] : months.filter(m => m >= now && !isClosed(m));
  return [
    h("h1", null, "Podsumowanie"),
    isPlan ? h("div", { className: "note" }, now < MONTHS[0] ? "Podsumowanie zacznie liczyć Twoje wpisy od stycznia 2027. Na razie pokazuję plan na ten miesiąc."
      : "Nie ma jeszcze miesiąca z Twoimi wpisami, więc na razie pokazuję plan na " + full(months[0]) + ". Gdy dodasz wydatek lub przychód, policzę to z wpisanych kwot.")
      : h("div", { className: "filters" }, h("label", null, "Za jaki okres", h("select", { "data-key": "okres", onchange: e => { sumP = e.target.value; render(true); } },
        past.length > 0 && h("option", { value: "", selected: !sumP }, "wszystkie wpisane miesiące (" + past.length + ")"),
        years.length > 1 && years.map(y => h("option", { value: y, selected: y === sumP }, "rok " + y)),
        [...done].reverse().map(m => h("option", { value: m, selected: m === sumP }, full(m)))))),

    ...arrange("podsumowanie", { razem: h("section", { className: "card" }, h("div", { className: "ghead plain" }, h("h2", null, isPlan ? "Plan: " + full(months[0]) : one ? full(one) : "Razem, miesiące: " + months.length), one && !isPlan && h("span", { className: "badge" + monthState(one)[1] }, monthState(one)[0])),
      h("div", { className: "sums" },
        h("div", null, h("span", null, "Przychody"), h("b", null, zl(r.income))),
        h("div", null, h("span", null, "Wydatki"), h("b", null, zl(r.spend))),
        r.saved !== 0 && h("div", null, h("span", null, r.saved > 0 ? "Odłożone na cele" : "Wypłacone z celów"), h("b", null, zl(Math.abs(r.saved)))),
        h("div", { className: "big" }, h("span", null, isPlan ? (r.left < 0 ? "Zabraknie" : "Zostanie") : same ? (months.every(m => !isClosed(m) && !Budzet.started(S, m) && !S.incomes.some(e => e.date.startsWith(m))) ? "Wynik według planu" : one && one >= now ? "Prognoza na koniec miesiąca" : "Wynik z wpisów i prognozy") : sure ? (r.left < 0 ? "Zabrakło" : "Zostało") : "Zostaje według wpisów"),
          h("b", { className: isPlan || sure || same ? sign(r.left) : "" }, isPlan || sure ? zl(Math.abs(r.left)) : zl(r.left))),
        !sure && !isPlan && !same && h("div", null, h("span", null, one && one >= now ? "Prognoza na koniec miesiąca" : "Z prognozą reszty wydatków"), h("b", { className: sign(hope) }, zl(hope)))),
      lack.length > 0 && h("div", { className: "warn" }, "Wygląda na to, że brakuje wydatków: " + lack.map(full).join(", ") + ". Wynik z wpisów może być za wysoki."),
      !isPlan && h("p", { className: "small soft" }, "Rachunki, raty i stałe przychody liczę z kwot w budżecie, a codzienne życie z wpisanych wydatków." + (noSpend.length ? " Bez wydatków, więc według planu: " + noSpend.map(full).join(", ") + "." : "") + (open.length ? " Jeszcze niezakończone, więc kwoty się zmienią: " + open.map(full).join(", ") + "." : ""))),

    wykres: mixChart(r, past.length ? Doradca.report(S, R, past) : r, opt.month, prev && { m: before, r: prev }),

    in: sumFold("sin", "Co przynosi najwięcej",
      r.inc.length ? rankList("in", r.inc, allIn, { ...opt, of: "przychodów", avg: base && avg(base.inc), was: prev && { m: before, list: prev.inc } }) : h("p", { className: "soft" }, "Nie ma tu przychodów.")),

    out: sumFold("sout", "Na co wydajesz najwięcej",
      groups.length > 1 && h("div", { className: "chips pick", role: "group", "aria-label": "Które wydatki" },
        [{ id: "", name: "Wszystkie" }, ...groups].map(g => h("button", { type: "button", "aria-pressed": String(sumG === g.id), "data-key": "g" + g.id, onclick: () => { sumG = g.id; render(true); } }, g.id === "mieszkanie" ? "Rachunki" : g.name))),
      sumG && h("p", { className: "small soft" }, "Razem: " + zl(outSum) + ", czyli " + Math.round(allOut ? outSum / allOut * 100 : 0) + "% wszystkich wydatków."),
      out.length ? rankList("out", out, allOut, { ...opt, of: "wydatków", avg: base && avg(base.out), was: prev && { m: before, list: prev.out } }) : h("p", { className: "soft" }, "Nie ma tu wydatków."),
      r.minus.length > 0 && h("p", { className: "small soft" }, "Od sumy odejmuję: " + r.minus.map(x => x.c.name + " " + zl(x.v)).join(", ") + ".")),

    naj: [h("div", { className: "sec" }, h("h2", null, fromPlan ? "Najlepszy i najgorszy miesiąc w planie" : "Najlepszy i najgorszy miesiąc")),
    best.left === worst.left ? h("section", { className: "card" }, "Wszystkie miesiące wychodzą tak samo: ", h("b", { className: sign(best.left) }, signed(best.left)), ".")
      : h("div", { className: "mini" }, tile("Najlepszy", best), tile("Najgorszy", worst)),
    h("p", { className: "small soft" }, fromPlan ? "Według planu na 12 miesięcy. Gdy zakończą się dwa miesiące z wpisami, porównam prawdziwe wyniki."
      : "Z ostatniego roku, tylko zakończone miesiące." + (gaps.length ? " Pominięte, bo brakuje w nich wydatków: " + gaps.map(full).join(", ") + "." : ""))],

    lista: done.length > 1 && h("section", { className: "card" }, h("h2", null, "Miesiąc po miesiącu"), [...done].reverse().map(m => {
      const x = Doradca.report(S, R, [m]);
      return h("button", { className: "item", type: "button", "data-key": "m" + m, "aria-pressed": String(sumP === m), onclick: () => { sumP = m; render(); const p = document.querySelector('[data-key="okres"]'); if (p) p.focus({ preventScroll: true }); } },
        h("span", { className: "nm" }, full(m) + (isClosed(m) ? "" : m === now ? " (trwa)" : m > now ? " (przed Tobą)" : Doradca.incomplete(S, m, day) ? " (brakuje wpisów)" : ""), h("span", { className: "sub" }, "przychody " + zl(x.income) + " · wydatki " + zl(x.spend) + (whole(m) || Math.abs(guess(m) - x.left) < .005 ? "" : " · prognoza " + signed(guess(m))))), h("b", { className: whole(m) ? sign(x.left) : "" }, signed(x.left)));
    })) }).flat(),
    orderLink("podsumowanie")
  ];
}

/* ---------- Widok: Długi ---------- */
function drawDebts() {
  let list;
  bind(() => { list = Budzet.debts(S); });
  const closed = Object.keys(S.months).filter(isClosed).length;
  return [
    h("h1", null, "Długi"),
    h("div", { className: "card debt" }, "Razem zostało do spłaty",
      h("div", null, live("b", "num", () => zl(Math.round(list.reduce((a, d) => a + d.left, 0) * 100) / 100))),
      h("div", { className: "small soft" }, closed ? "Zamknięte miesiące, z których odjęto raty: " + closed : "Kwoty zaczną maleć, gdy zamkniesz pierwszy miesiąc.")),
    folded("+ Dodaj dług", "main", addDebt),
    ...list.map(({ c }) => {
      const D = () => list.find(d => d.c === c);
      const fill = h("i");
      bind(() => { const d = D(); fill.style.width = (d.start ? Math.min(100, d.paid / d.start * 100) : 0) + "%"; });
      const open = openedDebts.has(c.id);
      const rules = open && h("div", null, drawRules(c, true));
      // Kredyt z odsetkami: raty do wpisanego końca dają więcej niż kwota do spłaty, więc koniec zostaje taki, jak w banku
      const credit = d => !!d.c.end && d.c.end === d.c.to && !d.c.was && !d.byPlan && d.planned > d.left + .004;
      // Zapowiedziana zmiana raty, np. niższa rata po nadpłacie
      const nextOf = c => c.changes.find(x => !x.last && x.from > startMonth() && (!c.to || x.from <= c.to)), since = m => "od " + OF[mi(m)] + " " + m.slice(0, 4);
      const next = () => { const x = nextOf(c); return x && since(x.from) + " rata: " + zl(x.amount); };
      const fresh = () => Budzet.debts(S).find(x => x.c.id === c.id); // po id, bo druga karta mogła wczytać dane od nowa
      // Usunięte raty (c.was) wracają tylko przez „Przywróć” albo „Przelicz raty”
      const again = it => {
        Budzet.refit(S, it);
        if (it === c) rules.replaceChildren(drawRules(c, true));
      };
      const fix = h("button", { className: "btn", type: "button", onclick: () => recount(c, true) }, "Przelicz raty");
      const warn = h("div", { className: "warn" }, live("span", "", () => {
        const d = D();
        return credit(d) && !d.left ? "Zapłacone raty pokryły już wpisany dług, ale w planie są dalsze. Sprawdź w banku, ile zostało, i wpisz to w „Popraw”. Jeśli wszystko jest spłacone, przelicz raty, a dalsze znikną."
          : !c.to && d.planned < d.left ? "Przy tej racie dług nie skończy się nawet za sto lat. Wpisz wyższą ratę w „Popraw”."
          : !c.to && d.planned > d.left ? "Raty nie mają w planie końca. Przelicz je, a policzę ostatnią ratę."
          : credit(d) ? "Raty do wybranego końca dają razem " + zl(d.planned) + ", czyli o " + zl(Math.round((d.planned - d.left) * 100) / 100) + " więcej, niż zostało do spłaty. Przy kredycie z odsetkami to normalne. Jeśli to pomyłka, przelicz raty, a koniec wypadnie wcześniej."
          : "Raty w budżecie dają razem " + zl(d.planned) + ", a do spłaty zostało " + zl(d.left) + "."; }),
        fix);
      bind(() => { const d = D(); warn.className = credit(d) ? "note" : "warn"; warn.hidden = d.byPlan || !d.rate && !c.was && d.planned <= d.left + .004 || !(d.planned > d.left + .004 || d.planned < d.left - .004); fix.hidden = !c.to && d.planned < d.left; });
      return h("section", { className: "card debt" },
        h("div", { className: "top" }, h("h2", null, c.name), live("b", "num", () => zl(D().left))),
        h("div", { className: "bar" }, fill),
        live("div", "small soft", () => { const d = D(); return (d.left && !d.rate ? "Wpisz ratę w „Popraw”" : "Rata: " + zl(d.rate)) + " · spłacono " + zl(d.paid) + " z " + zl(d.start); }),
        live("div", "small soft", () => {
          const d = D();
          if (!d.left) return credit(d) ? "ostatnia rata w planie: " + full(c.to) : "Spłacone";
          return [d.rate && credit(d) ? "Liczba rat do końca: " + MONTHS.filter(m => m <= c.to && !isClosed(m) && Budzet.value(S, c, m) > 0).length : d.rate && !d.byPlan && "Liczba rat do końca, bez odsetek: około " + (c.to && Math.abs(d.planned - d.left) < .005 ? MONTHS.filter(m => m <= c.to && !isClosed(m) && Budzet.value(S, c, m) > 0).length : Math.ceil(d.left / d.rate)),
            c.to && d.rate && "ostatnia rata w planie: " + full(c.to), next(), d.byPlan && "kwota to suma zaplanowanych rat"].filter(Boolean).join(" · ");
        }),
        warn, extraList(c),
        h("div", { className: "btns" }, h("button", { className: "btn", type: "button", "aria-expanded": String(open),
          onclick: () => { open ? openedDebts.delete(c.id) : openedDebts.add(c.id); render(true); } }, open ? "Gotowe" : "Popraw"),
          D().left > 0 && h("button", { className: "btn", type: "button", "data-key": "ex" + c.id, onclick: () => { flush(); extraForm(c.id); } }, "Nadpłać lub spłać")),
        open && h("div", { className: "fix" },
          h("div", { className: "two" },
            h("div", { className: "field" }, "Zostało do spłaty teraz", h("div", null,
              // Od tej kwoty będą odejmowane raty z miesięcy zamkniętych później
              moneyBox({ label: "Zostało do spłaty: " + c.name, get: () => D().left, set: v => {
                const d = fresh();
                if (!d) return;
                const copy = JSON.stringify(S);
                d.c.debt = Math.round((v + d.paid) * 100) / 100;
                if (!v) Budzet.payOff(S, d.c); // spłacone: znikają wszystkie dalsze raty, także wpisane ręcznie
                again(d.c);
                // 0 zł kończy raty, więc pomyłkę można od razu cofnąć razem z ratą
                if (!v) setTimeout(() => {
                  const data = S, stamp = S.saved;
                  toast(c.name + ": spłacone, dalszych rat nie ma w budżecie.", "Cofnij", () => {
                    if (S !== data || S.saved !== stamp) return toast("W międzyczasie coś się zmieniło, więc nie mogę już cofnąć.");
                    S = Budzet.normalize(JSON.parse(copy)); commit(true);
                  });
                });
              } }))),
            h("div", { className: "field" }, "Rata miesięczna", h("div", null,
              moneyBox({ label: "Rata: " + c.name, get: () => { const b = c.before || c; return (amountNow(b) || b).amount; }, set: v => {
                const d = fresh(), it = d && d.c;
                if (!d) return;
                if (d.byPlan) { it.debt = d.start; it.end = ""; } // dług zostaje ten sam, zmienia się tylko liczba rat
                const b = it.before || it;
                (amountNow(b) || b).amount = v; again(it);
              } }))),
            // Niższa rata po nadpłacie zaczyna się później, więc ma własne pole
            nextOf(c) && h("div", { className: "field" }, "Rata " + since(nextOf(c).from), h("div", null,
              moneyBox({ label: "Rata " + since(nextOf(c).from) + ": " + c.name, get: () => (nextOf(c) || c).amount, set: v => {
                const d = fresh(), x = d && nextOf(d.c);
                if (x) { x.amount = v; again(d.c); }
              } })))),
          h("p", { className: "small soft" }, "Wpisz kwotę z banku. Ostatnia rata policzy się sama, a przy kredycie z odsetkami zostaje data wpisana w „Do (włącznie)”. Kolejne raty odejmą się od długu, gdy zamkniesz następne miesiące."),
          rules));
    }),
    h("p", { className: "small soft" }, "To proste odejmowanie wpłaconych rat. Bank może podać inną kwotę, bo liczy odsetki. Wtedy kliknij „Popraw” i wpisz kwotę z banku. Pozycja odejmowana od sumy rat nie zmienia tych kwot.")
  ];
}
/* ---------- Nadpłata i wcześniejsza spłata ---------- */
function extraForm(id) {
  const c = catOf(id), first = backMonth();
  if (!c) return;
  if (!first) return toast("Wszystkie miesiące są zamknięte. Najpierw otwórz miesiąc, w którym płacisz.");
  // Kolejne nadpłaty tylko po kolei: wcześniejsza zmieniłaby kwoty, z których policzono późniejszą
  const planned = () => { const k = catOf(id); return k && Budzet.extras(S, k).filter(x => !isClosed(x.m)).reduce((a, x) => !a || x.m >= a.m ? x : a, null); };
  let m = planned() && planned().m > first ? planned().m : first, end = "", touched = ""; // touched: pole poprawione ręcznie, nie nadpisuję go podpowiedzią
  const what = h("select", { onchange: () => { amount.value = ""; touched = ""; show(); } }, h("option", { value: "" }, "nadpłacam część"), h("option", { value: "calosc" }, "spłacam całość"));
  const amount = moneyIn(null), rate = moneyIn(null), amountName = h("span");
  const how = h("select", { onchange: () => { touched = ""; show(); } }, h("option", { value: "krotszy" }, "krótszy okres, rata bez zmian"), h("option", { value: "nizsza" }, "niższa rata, podobny koniec"));
  const howBox = h("label", null, "Co zmieni się po nadpłacie", how), rateBox = h("label", null, "Nowa rata od następnego miesiąca", boxed(rate));
  const endPick = h("span"), endBox = h("div", { className: "field" }, "Nowa ostatnia rata", endPick), tip = h("p", { className: "small soft" }), out = h("div", { className: "sim" });
  const drawEnd = v => { end = v; endPick.replaceChildren(monthSelect(v, null, "Nowa ostatnia rata", x => { end = x; touched = "end"; show(); })); };
  const value = () => amount.value.trim() ? parse(amount.value) : 0;
  // Przy odsetkach dług w aplikacji maleje o całe raty, więc z czasem różni się od banku. Od tej kwoty zależy podpowiedź.
  const D0 = Budzet.debts(S).find(d => d.c === c), withBank = Budzet.loan(S, c, m).interest;
  const bank = moneyIn(D0.left), bankBox = h("label", { hidden: !withBank }, "Ile teraz zostało do spłaty (sprawdź w banku)", boxed(bank));
  const setBank = (s, k) => { const n = parse(bank.value), d = Budzet.debts(s).find(d => d.c === k); if (withBank && n > 0 && n !== d.left) k.debt = Math.round((n + d.paid) * 100) / 100; };
  const base = () => { const s = Budzet.normalize(JSON.parse(JSON.stringify(S))), k = s.categories.find(x => x.id === id); setBank(s, k); return [s, k]; };
  const opts = v => ({ m, amount: v, how: what.value || how.value, rate: parse(rate.value) || 0, end });
  // Próba na kopii danych: pokazuje skutek, zanim cokolwiek się zapisze
  const test = (v, guess) => {
    const [s, k] = base();
    Budzet.overpay(s, k, guess ? { ...opts(v), rate: 0, end: "" } : opts(v));
    return { k, d: Budzet.debts(s).find(x => x.c === k), row: Budzet.calc(s, m).rows.find(r => r.m === m) };
  };
  const bad = () => {
    if (!catOf(id)) return "Tego długu już nie ma.";
    if (isClosed(m)) return "Miesiąc " + full(m) + " jest zamknięty. Wybierz inny albo najpierw go otwórz.";
    const old = planned();
    if (old && old.all) return "Masz już zaplanowaną spłatę całości (" + full(old.m) + "). Najpierw usuń ją koszem w „Długach”.";
    if (old && m < old.m) return "Masz już zaplanowaną " + (old.all ? "spłatę całości" : "nadpłatę") + " na później (" + full(old.m) + "). Najpierw usuń ją koszem w „Długach”, zapisz tę, a potem wpisz tamtą od nowa.";
    if (withBank && !(parse(bank.value) > 0)) return "Wpisz, ile teraz zostało do spłaty.";
    const v = value(), [s, k] = base(), L = Budzet.afterExtra(s, k, m, v || 0), at = x => MONTHS.indexOf(x);
    if (!L.due) return "W tym miesiącu dług będzie już spłacony. Wybierz wcześniejszy miesiąc.";
    if (Number.isNaN(v)) return "Popraw kwotę, np. 5000.";
    if (!v) return what.value ? "Wpisz kwotę całkowitej spłaty." : "Wpisz kwotę nadpłaty, np. 5000.";
    if (what.value) return v < L.due / 2 ? "To dużo mniej, niż zostało do spłaty (około " + zl(L.due) + "). Jeśli płacisz część, wybierz „nadpłacam część”." : "";
    if (v >= L.rest) return L.rest ? "Po racie z tego miesiąca zostanie około " + zl(L.rest) + ", więc to wystarczy na wszystko. Wybierz „spłacam całość”." : "Rata z tego miesiąca i tak kończy spłatę. Wybierz wcześniejszy miesiąc.";
    if (!L.later.length) return "";
    if (how.value === "nizsza") {
      const r = parse(rate.value);
      if (!(r > 0)) return "Wpisz nową ratę.";
      if (r > L.old) return "Nowa rata nie może być wyższa niż dotychczasowa (" + zl(L.old) + ").";
      if (r < L.rate * .8) return "Przy takiej racie dług nie spłaciłby się na czas. Wychodzi około " + zl(L.rate) + ". Sprawdź kwotę w banku.";
    }
    if (how.value === "krotszy" && L.interest && (end <= m || end > catOf(id).to)) return "Nowa ostatnia rata musi wypaść po miesiącu nadpłaty i nie później niż teraz (" + full(catOf(id).to) + ").";
    if (how.value === "krotszy" && L.interest && at(end) - at(m) < (at(L.end) - at(m)) * .8) return "Przy tej racie dług nie spłaci się tak szybko. Wychodzi około: " + full(L.end) + ". Sprawdź datę w banku.";
    return "";
  };
  const line = (a, b, cls) => h("div", null, h("span", null, a), h("b", { className: cls || "" }, b));
  const show = () => {
    const all = !!what.value;
    if (!catOf(id)) return;
    const [s, now] = base(), L = Budzet.loan(s, now, m);
    if (all && touched !== "amount") amount.value = num2text(L.due);
    amountName.textContent = all ? "Kwota całkowitej spłaty" : "Kwota nadpłaty";
    const v = value() || 0, A = Budzet.afterExtra(s, now, m, v), part = !all && A.later.length > 0;
    howBox.hidden = !part;
    rateBox.hidden = !part || how.value !== "nizsza";
    endBox.hidden = !part || how.value !== "krotszy" || !A.interest;
    if (touched !== "rate") rate.value = v ? num2text(A.rate) : "";
    if (touched !== "end") drawEnd(A.end);
    tip.textContent = all ? "To zamiast zwykłej raty w tym miesiącu. Dokładną kwotę na dzień spłaty poda bank, więc wpisz ją tutaj."
      : "Nadpłata jest dodatkiem do zwykłej raty." + (part && A.interest ? " Podpowiedź liczę z Twoich rat i daty końca, więc jest przybliżona. Gdy bank poda " + (how.value === "nizsza" ? "nową ratę" : "nową datę") + ", popraw ją tutaj." : "");
    if (!A.interest) tip.textContent += " Liczę bez odsetek. Jeśli bank je dolicza, najpierw ustaw w „Popraw” datę końca z umowy.";
    const why = bad();
    out.hidden = !!why && !v && !(planned() && (planned().all || m < planned().m));
    out.className = why ? "warn" : "sim";
    if (why) return out.replaceChildren(why);
    const T = test(v), saved = Math.round((A.d.planned - test(v, true).d.planned) * 100) / 100, near = A.interest ? "około " : "";
    out.replaceChildren(...[
      line("Do zapłaty w miesiącu " + full(m), zl(Math.round((all ? A.had + v : A.pay + v) * 100) / 100)),
      T.k.to && line("Ostatnia rata", now.to && now.to !== T.k.to ? full(now.to) + " → " + full(T.k.to) : full(T.k.to)),
      part && how.value === "nizsza" && line("Rata", zl(A.old) + " → " + zl(parse(rate.value))),
      A.interest && saved > 0 && line("Mniej odsetek, około", zl(Math.round(saved)), "pos"),
      line("Do spłaty po tym miesiącu", all ? zl(0) : near + zl(near ? Math.round(A.rest - v) : Math.round((A.rest - v) * 100) / 100)),
      line("Zostanie w budżecie w tym miesiącu", zl(T.row.left), sign(T.row.left)),
      T.row.left < 0 && h("p", { className: "small soft" }, "W tym miesiącu wydasz więcej, niż wpłynie. " + (S.goals.some(g => Budzet.balance(S, g) > 0) ? "Jeśli bierzesz pieniądze z odłożonych, wpisz też wypłatę z celu w „Oszczędzaniu”." : "Sprawdź, czy masz na to odłożone pieniądze."))
    ].filter(Boolean));
  };
  amount.oninput = () => { touched = what.value ? "amount" : touched; show(); };
  rate.oninput = () => { touched = "rate"; show(); };
  bank.oninput = show;
  show();
  smallForm("Nadpłać lub spłać: " + c.name, [
    h("label", null, "Co robisz", what), bankBox, withBank && D0.paid > 0 && h("p", { className: "small soft" }, "Aplikacja odejmuje od długu całe raty, razem z odsetkami, więc w banku może być więcej."),
    h("label", null, amountName, boxed(amount)),
    h("div", { className: "field" }, "Kiedy", monthSelect(m, null, "Miesiąc nadpłaty", v => { m = v; touched = touched === "amount" ? touched : ""; show(); })),
    howBox, rateBox, endBox, tip, out
  ], "Zapisz", () => {
    const b = bad();
    if (b && !out.hidden && out.textContent === b) { out.scrollIntoView({ block: "center" }); return " "; } // powód już widać w ramce
    if (b) return b;
    const copy = JSON.stringify(S), v = value(), all = !!what.value, k = catOf(id);
    setBank(S, k);
    Budzet.overpay(S, k, opts(v));
    setTimeout(() => { // po zapisie, żeby „Cofnij” wiedziało, czy coś się jeszcze zmieniło
      const data = S, stamp = S.saved;
      toast((all ? "Zapisano spłatę całości: " : "Zapisano nadpłatę: ") + k.name + ", " + zl(v) + ", " + full(m) + ".", "Cofnij", () => {
        if (S !== data || S.saved !== stamp) return toast("W międzyczasie coś się zmieniło, więc nie mogę już cofnąć.");
        S = Budzet.normalize(JSON.parse(copy)); commit(true);
      });
    });
  }, what);
}
function removeExtra(id, m) {
  const k = catOf(id), x = k && Budzet.extras(S, k).pop();
  if (!x || isClosed(x.m)) return;
  if (m && x.m !== m) return toast("Po tej nadpłacie są następne. Najpierw usuń je w „Długach”.", "Otwórz Długi", () => go("dlugi"));
  if (!confirm("Usunąć " + (x.all ? "spłatę całości" : "nadpłatę") + " (" + zl(x.amount) + ", " + full(x.m) + ")?\n\nRaty wrócą do stanu sprzed jej wpisania. Zmiany rat tego długu zrobione później też znikną.")) return;
  if (Budzet.undoExtra(S, k)) { commit(true); toast("Usunięto. Raty są takie jak wcześniej."); }
}
function extraList(c) {
  const list = Budzet.extras(S, c), last = list[list.length - 1], many = list.filter(x => !isClosed(x.m)).length > 1;
  return list.length > 0 && h("div", { className: "extras" }, list.map(x => h("div", { className: "exp auto" },
    h("div", { className: "nm" }, (x.all ? "Spłata całości: " : "Nadpłata: ") + full(x.m), h("div", { className: "sub" }, isClosed(x.m) ? "odjęta od długu" : "odejmie się od długu, gdy zamkniesz ten miesiąc")),
    h("b", null, zl(x.amount)),
    x === last && x.before && !isClosed(x.m) && h("button", { className: "gear", type: "button", title: "Usuń", "aria-label": "Usuń: " + (x.all ? "spłata całości" : "nadpłata") + ", " + c.name + ", " + full(x.m), onclick: () => removeExtra(c.id) }, viewIcon(DRAW.bin)))),
    many && h("p", { className: "small soft" }, "Usuwa się je po kolei, od ostatniej."));
}
function addDebt(close) {
  const d = { debt: null, rate: null };
  const name = h("input", { type: "text", maxLength: 60, placeholder: "Np. karta kredytowa, pożyczka" });
  let from = MONTHS.find(m => !isClosed(m)), to = "";
  return h("div", { className: "rules" },
    h("label", null, "Nazwa", name),
    h("div", { className: "two" },
      h("div", { className: "field" }, "Zostało do spłaty", h("div", null, draftMoney(d, "debt", "Zostało do spłaty"))),
      h("div", { className: "field" }, "Rata miesięczna", h("div", null, draftMoney(d, "rate", "Rata miesięczna")))),
    h("div", { className: "two" },
      h("label", null, "Pierwsza rata", monthSelect(from, null, "Pierwsza rata", v => { from = v; })),
      h("label", null, "Ostatnia rata", monthSelect(to, "policz za mnie", "Ostatnia rata", v => { to = v; }, () => from))),
    h("p", { className: "small soft" }, "Kredyt może trwać dowolnie długo, np. do 2055 roku. Jeśli ma odsetki, wybierz ostatnią ratę z umowy z bankiem."),
    formBtns("Dodaj dług", () => {
      const n = name.value.trim();
      if (!n) return toast("Najpierw wpisz nazwę.");
      if (!d.debt) return toast("Wpisz, ile zostało do spłaty.");
      if (to && to < from) return toast("Ostatnia rata nie może być przed pierwszą.");
      const c = addCategory({ group: "raty", name: n, amount: d.rate || 0, debt: d.debt, from, to, end: to });
      if (!to) Budzet.replan(S, c);
      commit(true);
      toast("Dodano: " + n + (d.rate ? ". Rata jest już w budżecie." : ". Ratę możesz dopisać później."));
    }, close));
}

/* ---------- Widok: Kwoty domyślne ---------- */
function rulesText(c) {
  const t = [];
  if (c.from || c.to) t.push([c.from && "od " + short(c.from), c.to && "do " + short(c.to)].filter(Boolean).join(" "));
  if (c.off.length) t.push("bez: " + c.off.map(x => SHORT[x - 1]).join(", "));
  c.changes.forEach(x => t.push("od " + short(x.from) + ": " + zl(x.amount)));
  if (c.track) t.push("liczona z wydatków");
  if (c.est) t.push("szacunek");
  if (c.hint) t.push(c.hint);
  return t.join(" · ");
}
// Osobno miesiąc i rok, żeby daleka data, np. koniec kredytu, była o dwa dotknięcia. near: miesiąc, od którego zaczyna się rok nowej daty
function monthSelect(val, empty, label, on, near) {
  const mon = h("select", { "aria-label": label + ", miesiąc", onchange: () => send(true) },
    empty !== null && h("option", { value: "", selected: !val }, empty),
    FULL.map((n, i) => h("option", { value: String(i + 1).padStart(2, "0"), selected: !!val && mi(val) === i }, n)));
  const year = h("select", { "aria-label": label + ", rok", onchange: () => send() }, YEARS.map(y => h("option", { value: y, selected: !!val && val.startsWith(y) }, y)));
  const send = first => {
    if (first && mon.value && year.hidden) {
      const a = near ? near() : startMonth();
      year.value = near && mon.value < a.slice(5) && Number(a.slice(0, 4)) < Number(LAST.slice(0, 4)) ? String(Number(a.slice(0, 4)) + 1) : a.slice(0, 4);
    }
    year.hidden = !mon.value;
    on(mon.value && year.value + "-" + mon.value);
  };
  year.hidden = !val;
  return h("span", { className: "mpick" }, mon, year);
}
// Ten sam miesiąc w najbliższym roku, w którym pasuje do drugiej daty
function fitYear(v, ok, step) {
  let y = Number(v.slice(0, 4));
  while (!ok(y + v.slice(4)) && YEARS.includes(String(y + step))) y += step;
  return ok(y + v.slice(4)) ? y + v.slice(4) : "";
}
function drawRules(c, inDebts) {
  const redo = () => commit(true);
  return h("div", { className: "rules" },
    h("label", null, "Nazwa", h("input", { type: "text", value: c.name, maxLength: 60, onchange: e => { c.name = e.target.value.trim() || c.name; redo(); } })),
    h("div", { className: "two" },
      h("label", null, "Od miesiąca", monthSelect(c.from, "od początku", "Od miesiąca", v => {
        const x = v && c.to ? fitYear(v, a => a <= c.to, -1) : v;
        if (x !== v) toast(x ? "Początek nie może być po końcu, więc ustawiłam rok " + x.slice(0, 4) + ". Na późniejszą datę najpierw zmień „Do”." : "Początek nie może być po końcu. Najpierw zmień „Do”.");
        if (x || !v) { c.from = x; c.was = ""; c.before = null; } redo(); })),
      h("label", null, "Do (włącznie)", monthSelect(c.to, "do końca", "Do miesiąca", v => {
        const x = v && c.from ? fitYear(v, a => a >= c.from, 1) : v;
        if (x !== v) toast("Koniec nie może być przed początkiem, więc ustawiłam rok " + x.slice(0, 4) + ".");
        if (x !== c.to) c.changes = c.changes.filter(y => !y.last); // wyrównanie pasowało tylko do dawnej ostatniej raty
        c.to = c.end = x; c.was = ""; c.before = null; redo(); }, () => c.from > startMonth() ? c.from : startMonth()))),
    h("div", { className: "field" }, "Miesiące wyłączone (co roku 0 zł)",
      h("div", { className: "chips" }, SHORT.map((n, k) => h("button", { type: "button", "aria-pressed": String(c.off.includes(k + 1)), "aria-label": FULL[k],
        onclick: () => { c.off = c.off.includes(k + 1) ? c.off.filter(x => x !== k + 1) : [...c.off, k + 1].sort((a, b) => a - b); redo(); } }, n)))),
    h("div", { className: "field" }, "Zmiana kwoty od wybranego miesiąca",
      c.changes.map(ch => h("div", { className: "change" },
        monthSelect(ch.from, null, "Zmiana od miesiąca", v => {
          if (c.changes.some(x => x !== ch && x.from === v)) toast("Na ten miesiąc jest już zmiana kwoty.");
          else { ch.from = v; ch.last = false; c.changes.sort((a, b) => a.from < b.from ? -1 : 1); }
          redo();
        }),
        moneyBox({ label: "Nowa kwota od " + full(ch.from), get: () => ch.amount, set: v => { ch.amount = v; ch.last = false; } }),
        h("button", { className: "gear", type: "button", "aria-label": "Usuń tę zmianę kwoty", onclick: () => { c.changes = c.changes.filter(x => x !== ch); redo(); } }, viewIcon(DRAW.close)))),
      h("div", null, h("button", { className: "btn", type: "button", onclick: () => {
        const free = MONTHS.find(m => m > startMonth() && m > c.from && !c.changes.some(x => x.from === m));
        if (!free) return toast("Nie ma już wolnych miesięcy.");
        c.changes.push({ from: free, amount: (amountNow(c) || c).amount, last: false });
        c.changes.sort((a, b) => a.from < b.from ? -1 : 1); redo();
      } }, "+ Dodaj zmianę kwoty"))),
    !inDebts && c.group === "raty" && !c.minus && h("div", { className: "field" }, "Do spłaty na początku stycznia 2027 (puste = brak)", h("div", null,
      moneyBox({ label: "Kwota do spłaty: " + c.name, get: () => c.debt, set: v => { c.debt = v; }, empty: () => { c.debt = null; } }))),
    c.group === "zycie" && h("label", { className: "check" }, h("input", { type: "checkbox", checked: c.track, onchange: e => { c.track = e.target.checked; redo(); } }), "Liczona z wydatków bieżących"),
    h("label", { className: "check" }, h("input", { type: "checkbox", checked: c.est, onchange: e => { c.est = e.target.checked; redo(); } }), "To tylko szacunek"),
    h("button", { className: "btn danger", type: "button", onclick: () => deleteForm(c) }, "Usuń…"));
}
function drawDefaults() {
  return [
    h("h1", null, "Kwoty domyślne"),
    h("section", { className: "card openc" }, h("div", null, h("b", null, "Stan początkowy"), h("div", { className: "small soft" }, "ile masz pieniędzy na początku stycznia 2027")),
      h("button", { className: "spent", type: "button", "data-key": "stan", "aria-label": "Zmień stan początkowy", onclick: () => openingForm(MONTHS[0]) }, MONTHS[0] in S.openings ? zl(S.openings[MONTHS[0]]) : "Wpisz")),
    h("p", { className: "soft" }, "Zmiana kwoty działa we wszystkich miesiącach, w których nic nie wpisałaś ręcznie. Zamknięte miesiące zostają bez zmian. Gdy kwota zmienia się od wybranego miesiąca, widzisz i zmieniasz tę, która obowiązuje teraz. Pozostałe są w „Zasadach”."),
    ...GROUPS.map(g => {
      const name = h("input", { type: "text", placeholder: "Nowa kategoria", maxLength: 60, "aria-label": "Nowa kategoria w grupie " + g.name });
      const add = () => {
        const n = name.value.trim();
        if (!n) { toast("Najpierw wpisz nazwę kategorii."); return name.focus(); }
        if ((g.id === "zycie" || g.id === "przychody") && sameName(g.id, n, startMonth())) return toast("Kategoria „" + n + "” już istnieje.");
        addCategory({ group: g.id, name: n });
        commit(true);
        toast("Dodano: " + n + ". Wpisz teraz kwotę.");
      };
      name.addEventListener("keydown", e => { if (e.key === "Enter") add(); });
      const all = S.categories.filter(c => c.group === g.id), past = all.filter(c => isEnded(c, startMonth()));
      const item = c => h("div", null,
          h("div", { className: "row" }, h("div", { className: "nm" }, (c.minus ? "− " : "") + c.name, live("div", "sub", () => rulesText(c))),
            h("button", { className: "gear", type: "button", "aria-expanded": String(opened.has(c.id)), "aria-label": "Zasady: " + c.name, "data-key": "z" + c.id,
              onclick: () => { opened.has(c.id) ? opened.delete(c.id) : opened.add(c.id); render(true); } }, "Zasady"),
            h("button", { className: "gear", type: "button", title: "Usuń", "aria-label": "Usuń: " + c.name, "data-key": "u" + c.id, onclick: () => deleteForm(c) }, viewIcon(DRAW.bin)),
            !past.includes(c) ? moneyBox({ label: "Kwota domyślna: " + c.name, get: () => (amountNow(c) || c).amount, set: v => {
                const it = catOf(c.id), b = it && (it.before || it);
                if (!it) return;
                (amountNow(b) || b).amount = v;
                if (it.group !== "raty" || it.minus || it.debt === null) return;
                // Rata spłaca dług, więc razem z nią zmienia się ostatnia rata
                const to = it.to;
                Budzet.refit(S, it);
                if (it.to !== to) setTimeout(() => { toast(it.to ? "Ostatnia rata wypada teraz: " + full(it.to) + "." : "Przy tej racie dług nie skończy się nawet za sto lat. Wpisz wyższą ratę."); if (view === "domyslne" && opened.has(it.id)) render(true); });
              } })
              : canReturn(c) && h("button", { className: "gear", type: "button", "aria-label": "Przywróć: " + c.name, "data-key": "r" + c.id, onclick: () => bringBack(c) }, "Przywróć")),
          opened.has(c.id) && drawRules(c));
      return h("section", { className: "card" }, h("div", { className: "ghead" }, h("h2", null, g.name)),
        all.filter(c => !past.includes(c)).map(item),
        past.length > 0 && h("details", { className: "empty", open: openEmpty.has("past" + g.id), ontoggle: e => { e.target.open ? openEmpty.add("past" + g.id) : openEmpty.delete("past" + g.id); } },
          h("summary", { "data-key": "p" + g.id }, "Zakończone (" + past.length + ")"), past.map(item)),
        h("div", { className: "change" }, name, h("button", { className: "btn", type: "button", onclick: add }, "+ Dodaj")));
    })
  ];
}

/* ---------- Widok: Kopia zapasowa ---------- */
async function giveFile(name, type, text) {
  const file = new File([text], name, { type });
  // iPhone i iPad: okno „Udostępnij” z opcją „Zachowaj w Plikach”; gdzie indziej zwykłe pobranie
  const ios = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (ios && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e.name === "AbortError") return false; }
  }
  const url = URL.createObjectURL(file), a = h("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}
async function exportJson() {
  const old = S.lastBackup;
  S.lastBackup = today();
  if (!await giveFile("budzet-kopia-" + today() + ".json", "application/json", JSON.stringify(S, null, 1))) S.lastBackup = old;
  commit(true);
}
// Średnik, przecinek dziesiętny i BOM: tak polski Excel otwiera plik poprawnie
const csvNum = v => v === null ? "" : String(v).replace(".", ",");
const csvText = v => '"' + (/^\s*[=+\-@\t]/.test(v) ? "'" : "") + v.replace(/"/g, '""') + '"';
function csvExpenses() {
  const list = [...S.expenses, ...S.incomes].sort((a, b) => -byNewest(a, b));
  return "﻿" + ["Data;Rodzaj;Kwota;Kategoria;Opis", ...list.map(e => [e.date, isIncome(e) ? "przychód" : "wydatek", csvNum(e.amount.toFixed(2)), csvText(catOf(e.cat).name), csvText(e.note)].join(";"))].join("\r\n");
}
// Tabela sięga końca prognozy, a gdy trwa kredyt, do jego ostatniej raty
const csvEnd = () => S.categories.reduce((a, c) => c.group === "raty" && c.to > a ? c.to : a, Budzet.planEnd()).slice(0, 4) + "-12";
function csv() {
  const n = csvNum, t = csvText, R = Budzet.calc(S, csvEnd());
  const months = R.rows.map(r => r.m);
  const out = [["Kategoria", ...months.map(short)].map(t), ["Stan", ...months.map(m => isClosed(m) ? "zamknięty" : "plan")].map(t)];
  const sum = (label, f) => out.push([t(label), ...R.rows.map(r => n(f(r)))]);
  for (const g of GROUPS) {
    for (const c of S.categories.filter(c => c.group === g.id))
      out.push([t(c.name + (c.minus ? " (odejmowane)" : "")), ...months.map(m => n((c.minus ? -1 : 1) * Budzet.value(S, c, m) || 0))]);
    sum("Suma: " + g.name, r => r.sum[g.id]);
  }
  sum("Razem przychody", r => r.sum.przychody);
  sum("Razem rachunki i życie", r => r.life);
  sum("Razem raty", r => r.sum.raty);
  if (S.goals.length) sum("Odłożone na cele", r => r.saved);
  if (Budzet.hasOpening(S)) sum("Stan na początku miesiąca", r => r.start);
  sum("Zostaje w miesiącu", r => r.left);
  sum(Budzet.hasOpening(S) ? "Stan na koniec miesiąca" : "Narastająco od stycznia 2027", r => r.cum);
  sum("Różnica względem poprzedniego miesiąca", r => r.diff);
  out.push(["Notatki", ...months.map(m => (S.months[m] || {}).note || "")].map(t));
  return "﻿" + out.map(r => r.join(";")).join("\r\n");
}
function importButton(label, cls) {
  const f = h("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: async () => {
    const file = f.files[0];
    if (!file) return;
    let data;
    try { data = Budzet.normalize(JSON.parse(await file.text())); }
    catch (e) { f.value = ""; return alert("Nie udało się wczytać pliku. " + (e instanceof SyntaxError ? "To nie jest plik kopii zapasowej." : e.message) + "\n\nTwoje obecne dane nie zostały zmienione."); }
    f.value = "";
    if (S && !confirm("Wczytać kopię „" + file.name + "”?\n\nZastąpi ona wszystkie dane, które są teraz w tym urządzeniu.")) return;
    if (!await safeToReplace("przed wczytaniem pliku")) return;
    S = data; fMonth = null; fCat = "";
    if (save()) { view = "start"; start(); toast("Wczytano dane z kopii."); }
  } });
  return h("span", null, f, h("button", { className: "btn " + cls, type: "button", onclick: () => f.click() }, label));
}
function drawBackup() {
  return [
    h("h1", null, "Kopia zapasowa"),
    h("p", { className: "soft" }, "Dane są tylko w tym urządzeniu i w tej przeglądarce. Jeśli wyczyścisz dane przeglądarki albo zgubisz telefon, odzyskasz je tylko z kopii. Rób ją np. po każdym zamkniętym miesiącu."),
    h("section", { className: "card" }, h("h2", null, "Wszystkie dane (plik JSON)"),
      h("p", { className: "soft" }, S.lastBackup ? "Ostatnia kopia: " + S.lastBackup.split("-").reverse().join(".") : "Nie masz jeszcze kopii w pliku."),
      h("div", { className: "btns" }, h("button", { className: "btn main", onclick: exportJson }, "Zapisz kopię"), importButton("Wczytaj kopię", "")),
      h("p", { className: "small soft" }, "Tym samym plikiem przeniesiesz dane między komputerem a telefonem. Plik nie ma hasła, więc trzymaj go w bezpiecznym miejscu.")),
    autoCard(),
    h("section", { className: "card" }, h("h2", null, "Pliki do Excela (CSV)"),
      h("p", { className: "small soft" }, "Tabela ma miesiące od stycznia 2027 do: " + full(csvEnd()) + "."),
      h("div", { className: "btns" },
        h("button", { className: "btn", onclick: () => giveFile("budzet-tabela-" + today() + ".csv", "text/csv", csv()) }, "Zapisz tabelę CSV"),
        h("button", { className: "btn", disabled: !S.expenses.length && !S.incomes.length, onclick: () => giveFile("budzet-wpisy-" + today() + ".csv", "text/csv", csvExpenses()) }, "Zapisz wydatki i przychody CSV"))),
    h("section", { className: "card" }, h("h2", null, "Usuwanie danych"),
      h("div", { className: "btns" }, h("button", { className: "btn danger", onclick: async () => {
        if (!confirm("Usunąć wszystkie dane i ustawienia z tego urządzenia, razem z automatycznymi kopiami?\n\nTego nie da się cofnąć bez kopii zapisanej w pliku.")) return;
        clearTimeout(keepTimer); keepTimer = 0;
        try { if (window.indexedDB) await store("readwrite", s => { s.clear(); }); }
        catch (e) { if (!confirm("Nie udało się usunąć automatycznych kopii. Mogą zostać w tym urządzeniu.\n\nUsunąć mimo to resztę danych? Kopie usuniesz wtedy w ustawieniach przeglądarki: „Pliki cookie i dane witryn”.")) return; }
        S = null;
        localStorage.removeItem(KEY);
        OLD_KEYS.forEach(k => localStorage.removeItem(k));
        localStorage.removeItem(OLD_KEY + "-uszkodzone");
        localStorage.removeItem(Wyglad.KEY);
        location.reload();
      } }, "Usuń wszystkie dane z urządzenia")))
  ];
}

/* ---------- Start ---------- */
// about: opis na ekranie „Więcej”; widoki bez opisu są w dolnym menu telefonu
const VIEWS = {
  start: { name: "Start", icon: DRAW.home, draw: drawStart },
  miesiac: { name: "Miesiąc", icon: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4", draw: drawMonth },
  doradca: { name: "Doradca", icon: DRAW.info, draw: drawAdvisor },
  wydatki: { name: "Wydatki i przychody", about: "Lista, szukanie i poprawianie", icon: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6", draw: drawEntries },
  oszczedzanie: { name: "Oszczędzanie", about: "Cele, pomysły i plan a wydatki", icon: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8M12 12h.01", draw: drawSavings },
  dlugi: { name: "Długi", about: "Ile zostało do spłaty i raty", icon: DRAW.card, draw: drawDebts },
  podsumowanie: { name: "Podsumowanie", about: "Co przynosi i co pochłania najwięcej", icon: "M5 20V10M11 20V4M17 20v-8M21 20H2", draw: drawSummary },
  tabela: { name: "Tabela roczna", about: "Wszystkie kwoty i miesiące naraz", icon: "M3 5h18v14H3zM3 10h18M9 5v14M15 5v14", draw: drawTable },
  domyslne: { name: "Kwoty domyślne", about: "Plan: stałe kwoty, kategorie i zasady", icon: "M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6", draw: drawDefaults },
  kopia: { name: "Kopia zapasowa", about: "Zapis do pliku i przywracanie", icon: "M12 4v11M8 11l4 4 4-4M4 20h16", draw: drawBackup },
  wyglad: { name: "Wygląd", about: "Kolory, tryb ciemny i styl", icon: "M12 3a9 9 0 1 0 0 18c2 0 2-1 1-2-1-2 0-3 2-3h3a3 3 0 0 0 3-3c0-6-4-10-9-10zM7 12h.01M10 8h.01M15 8h.01", draw: drawLook },
  wiecej: { name: "Więcej", icon: "M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z", draw: drawMore }
};
function start() {
  const item = k => h("button", { type: "button", "data-v": k, className: VIEWS[k].about ? "side" : k === "wiecej" ? "more" : "", onclick: () => go(k) }, viewIcon(VIEWS[k].icon), h("span", null, VIEWS[k].name));
  const plus = h("button", { type: "button", className: "plus", "aria-label": "Dodaj wydatek lub przychód", onclick: () => {
    flush();
    // Przed startem budżetu dzisiejsza data się nie liczy, więc w „Miesiącu” podpowiadam oglądany miesiąc
    entryForm(null, view === "miesiac" && !inPlan(today().slice(0, 7)) && !isClosed(cur) ? { date: dayIn(cur) } : null);
  } }, viewIcon(DRAW.plus), h("span", null, "Dodaj"));
  document.getElementById("nav").replaceChildren(item("start"), item("miesiac"), plus, item("doradca"), ...Object.keys(VIEWS).filter(k => VIEWS[k].about).map(item), item("wiecej"));
  render();
}
// Danych nie trzeba ratować, wystarczy nowsza wersja programu: bez przycisków, które by je zastąpiły
function needUpdate(text) {
  document.getElementById("nav").replaceChildren();
  document.getElementById("main").replaceChildren(h("section", { className: "card" }, h("h1", null, "Budżet domowy"), h("p", null, text),
    h("div", { className: "btns" }, h("button", { className: "btn main", type: "button", onclick: () => location.reload() }, "Otwórz ponownie"))));
}
function welcome(problem, damaged) {
  document.getElementById("nav").replaceChildren();
  const auto = h("div"), none = h("p", null, "Na tym urządzeniu nie ma jeszcze danych. Wczytaj plik kopii zapisany na komputerze (zakładka Kopia zapasowa, przycisk Zapisz kopię).");
  autoList().then(list => { if (!list || !list.length) return; none.textContent = "Możesz też wczytać plik kopii zapisany wcześniej przyciskiem „Zapisz kopię”."; auto.replaceChildren(h("div", { className: "note" }, "W tym urządzeniu są automatyczne kopie Twoich danych. Zacznij od najnowszej:", list.slice(0, 3).map(copyRow))); });
  document.getElementById("main").replaceChildren(h("section", { className: "card" },
    h("h1", null, "Budżet domowy"),
    problem && h("p", { className: "neg" }, problem),
    auto,
    damaged && h("p", null, "Nic nie zostało skasowane. Możesz zapisać uszkodzone dane do pliku i pokazać go osobie, która pomaga Ci z aplikacją."),
    !problem && none,
    h("p", { className: "soft" }, "Wszystko zostaje w tym urządzeniu. Nic nie jest wysyłane do internetu."),
    h("div", { className: "btns" }, importButton("Wczytaj plik z danymi", "main"),
      damaged && h("button", { className: "btn", onclick: () => giveFile("budzet-uszkodzone-" + today() + ".json", "application/json", damaged) }, "Zapisz uszkodzone dane do pliku"),
      h("button", { className: "btn", onclick: async () => {
        if (problem && !confirm("Zacząć od pustego szablonu?\n\nZastąpi on dane zapisane w tym urządzeniu.")) return; if (!await safeToReplace("przed rozpoczęciem od pustego szablonu")) return; S = Budzet.template(); save(); start(); } }, "Zacznij od pustego szablonu"))));
}
async function boot() {
  // Aktualizacja w toku: część plików może być jeszcze ze starej wersji
  if (Budzet.VERSION !== 5 || typeof Doradca === "undefined" || typeof Wyglad === "undefined") return needUpdate("Aplikacja właśnie się aktualizuje. Zamknij ją i otwórz ponownie. Twoje dane są bezpieczne.");
  let text = null, old = "";
  try {
    text = localStorage.getItem(KEY);
    for (const k of OLD_KEYS) if (!text) { text = localStorage.getItem(k); old = text ? k : ""; }
  }
  catch (e) { return welcome("Przeglądarka blokuje zapis danych. Wyłącz tryb prywatny i otwórz aplikację ponownie."); }
  if (text) {
    try { S = Budzet.normalize(JSON.parse(text)); }
    catch (e) {
      if (/nowszej wersji/.test(e.message)) return needUpdate(e.message);
      localStorage.setItem(OLD_KEY + "-uszkodzone", text);
      return welcome("Nie udało się odczytać zapisanych danych. Wczytaj ostatnią kopię zapasową.", text);
    }
    // Zniknął tylko nowy zapis: automatyczne kopie są nowsze niż dane z dawnej wersji.
    // Zapis „-3” miał już własne kopie, więc o zniknięciu świadczą dopiero kopie w nowym układzie.
    if (old) {
      const copies = (await autoList()) || [];
      if (old === "budzet-domowy-3" ? copies.some(r => /"v":[45]\b/.test(r.text)) : copies.length) { S = null; return welcome(); }
    }
    if (old) save(); // przejście na nowy zapis; stary zostaje pod OLD_KEYS
    start();
    return compareCopies();
  }
  if (location.protocol !== "file:") return welcome();
  // Główny zapis zniknął, ale jest automatyczna kopia: zaproponuj ją zamiast kwot startowych
  if (((await autoList()) || []).length) return welcome();
  // Na komputerze (otwarte z dysku): pierwsze uruchomienie z prywatnymi kwotami startowymi
  const s = h("script", { src: "../prywatne/moje-kwoty.js" });
  s.onload = () => {
    try { S = Budzet.normalize(window.MOJE_KWOTY); } catch (e) { return welcome("Nie udało się odczytać pliku z kwotami startowymi."); }
    save(); start();
  };
  s.onerror = () => welcome();
  document.head.append(s);
}

const leaving = () => { flush(); keepNow(); };
addEventListener("pagehide", leaving);
// Telefon trzyma aplikację w tle całymi dniami: po powrocie policz wszystko dla dzisiejszej daty
function newDay() {
  const before = lastDay;
  if (!S || !before || before === today() || document.querySelector("dialog[open]")) return;
  const a = document.activeElement;
  if (a && a.matches("main input, main textarea")) return;
  render(true);
}
document.addEventListener("visibilitychange", () => { document.hidden ? leaving() : newDay(); });
addEventListener("focus", newDay);
// Ta sama aplikacja otwarta w drugiej karcie: wczytaj zmiany zamiast je nadpisać
addEventListener("storage", e => {
  // Dane usunięte w drugiej karcie: ta nie może ich po cichu przywrócić
  if (S && !localText() && (e.key === KEY || e.key === null)) { clearTimeout(keepTimer); keepTimer = 0; S = null; return welcome(); }
  if (e.key !== KEY || !e.newValue) return;
  try { S = Budzet.normalize(JSON.parse(e.newValue)); } catch (x) { return; }
  binds = []; // pola na ekranie należą do starych danych, zaraz narysują się od nowa
  document.querySelector("#nav button") ? render(true) : start();
});


if (location.protocol !== "file:" && "serviceWorker" in navigator) {
  if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener("controllerchange", () =>
    toast("Jest nowa wersja aplikacji.", "Odśwież", () => { flush(); location.reload(); }));
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
boot();
})();
