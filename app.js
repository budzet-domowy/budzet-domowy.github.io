"use strict";
(() => {
const { MONTHS, GROUPS } = Budzet;
// Zapisy z poprzednich wersji (najnowszy pierwszy) zostają nietknięte
const OLD_KEY = "budzet-domowy", OLD_KEYS = ["budzet-domowy-2", OLD_KEY];
const KEY = "budzet-domowy-3";
const FULL = ["styczeń","luty","marzec","kwiecień","maj","czerwiec","lipiec","sierpień","wrzesień","październik","listopad","grudzień"];
const SHORT = ["sty","lut","mar","kwi","maj","cze","lip","sie","wrz","paź","lis","gru"];
const mi = m => Number(m.slice(5)) - 1;
const full = m => FULL[mi(m)] + " " + m.slice(0, 4);
const short = m => SHORT[mi(m)] + " " + m.slice(0, 4);
const NB = " ";

let S = null;             // wszystkie dane
let R = null;             // wyniki obliczeń
let view = "miesiac";
let cur = startMonth();
const opened = new Set(); // rozwinięte zasady kategorii
const openedDebts = new Set(); // rozwinięte poprawianie długów
const openedSpent = new Set(); // rozwinięte listy wydatków w widoku miesiąca
let fMonth = null, fCat = "";  // filtry listy wydatków (fMonth: null = bieżący miesiąc, "" = wszystkie)

function startMonth() {
  const d = new Date(), k = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  return k < MONTHS[0] ? MONTHS[0] : k > MONTHS[23] ? MONTHS[23] : k;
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
  const a = document.activeElement, tag = a && a.matches("main button, main select, main summary") && a.tagName;
  const label = e => e.getAttribute("aria-label") || e.textContent;
  const was = tag && label(a), nth = tag && [...document.querySelectorAll("main " + tag)].filter(e => label(e) === was).indexOf(a);
  flush();
  const y = scrollY, main = document.getElementById("main");
  binds = [];
  R = Budzet.calc(S);
  main.className = view === "tabela" ? "wide" : "";
  main.replaceChildren(...VIEWS[view].draw().filter(Boolean));
  document.querySelectorAll("#nav button").forEach(b =>
    b.getAttribute("data-v") === view ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  scrollTo(0, keepScroll ? y : 0);
  if (tag && keepScroll) {
    const e = [...main.querySelectorAll(tag)].filter(e => label(e) === was)[nth];
    if (e) e.focus({ preventScroll: true });
  }
}

let toastTimer;
function toast(text, action, fn) {
  const t = document.getElementById("toast");
  t.replaceChildren(text, action ? h("button", { onclick: () => { t.className = ""; fn(); } }, action) : "");
  t.className = "on";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.className = "", action ? 9000 : 4000);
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
  if (save()) { view = "miesiac"; start(); toast("Przywrócono dane z " + when(rec.time) + "."); }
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
  set: v => Budzet.setValue(S, c, m, v),
  empty: () => Budzet.setValue(S, c, m, null),
  locked: () => isClosed(m)
});
const undoBtn = (c, m, tab) => h("button", {
  className: "undo", type: "button", tabIndex: tab, title: "Przywróć kwotę domyślną",
  "aria-label": "Przywróć kwotę domyślną: " + c.name + ", " + full(m),
  onclick: () => { if (isClosed(m)) return; Budzet.setValue(S, c, m, null); commit(); }
}, "↺");

/* ---------- Dodawanie pozycji ---------- */
function addCategory(props) {
  const id = "wlasna-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const c = { id, group: "", name: "", amount: 0, est: false, minus: false, hint: "", from: "", to: "", off: [], changes: [], debt: null, track: props.group === "zycie", ...props };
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

const ADD_LABEL = { przychody: "+ Dodaj przychód", mieszkanie: "+ Dodaj rachunek", zycie: "+ Dodaj kategorię", raty: "+ Dodaj ratę" };
// Kategoria o tej samej nazwie w grupie (wielkość liter bez znaczenia)
const sameName = (group, n) => S.categories.find(c => c.group === group && c.name.trim().toLocaleLowerCase("pl") === n.toLocaleLowerCase("pl"));
function addEntry(g, m) {
  const life = g.id === "zycie";
  return folded(ADD_LABEL[g.id], "", close => {
    const d = { amount: null };
    const name = h("input", { type: "text", maxLength: 60, placeholder: g.id === "przychody" ? "Np. premia, zwrot podatku" : life ? "Np. zwierzęta, rozrywka" : "" });
    const track = h("input", { type: "checkbox", checked: true });
    const when = h("select", { onchange: () => { track.checked = when.value !== "raz"; } },
      h("option", { value: "raz" }, "tylko " + full(m)),
      h("option", { value: "stale", selected: life }, "co miesiąc, od: " + full(m)));
    return h("div", { className: "rules" },
      h("label", null, "Nazwa", name),
      h("div", { className: "field" }, life ? "Planowana kwota na miesiąc (możesz zostawić puste)" : "Kwota", h("div", null, draftMoney(d, "amount", "Kwota nowej pozycji"))),
      h("label", null, "Kiedy", when),
      life && h("label", { className: "check" }, track, "Liczona z wydatków bieżących"),
      formBtns("Dodaj", () => {
        const n = name.value.trim();
        if (!n) return toast("Najpierw wpisz nazwę.");
        if (!d.amount && !life) return toast("Wpisz kwotę większą niż 0.");
        if (life && sameName(g.id, n)) return toast("Kategoria „" + n + "” już istnieje.");
        addCategory({ group: g.id, name: n, amount: d.amount || 0, from: m, to: when.value === "raz" ? m : "", track: life && track.checked });
        commit(true);
        toast("Dodano: " + n + (d.amount ? ", " + zl(d.amount) : "") + ".");
      }, close));
  });
}

/* ---------- Wydatki bieżące ---------- */
const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const okDate = t => Budzet.isDate(t) && t >= "2020" && t < "2036";
const catOf = id => S.categories.find(c => c.id === id);
const inPlan = m => MONTHS.includes(m);
const byNewest = (a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : S.expenses.indexOf(b) - S.expenses.indexOf(a);
const total = list => Math.round(list.reduce((a, e) => a + e.amount, 0) * 100) / 100;

function expenseForm(edit) {
  const cats = S.categories.filter(c => c.track || (edit && c.id === edit.cat));
  const date = h("input", { type: "date", required: true, value: edit ? edit.date : today() });
  const amount = h("input", { type: "text", inputMode: "decimal", autocomplete: "off", placeholder: "0,00", value: edit ? String(edit.amount).replace(".", ",") : "" });
  const NEW = "+", newName = h("input", { type: "text", maxLength: 60, autocomplete: "off", placeholder: "Np. zwierzęta, rozrywka" });
  const newBox = h("label", { hidden: true }, "Nazwa nowej kategorii", newName);
  const newOpt = h("option", { value: NEW }, "+ Nowa kategoria…");
  const cat = h("select", { onchange: () => { newBox.hidden = cat.value !== NEW; if (!newBox.hidden) newName.focus(); } },
    h("option", { value: "" }, "Wybierz kategorię"),
    cats.map(c => h("option", { value: c.id, selected: !!edit && c.id === edit.cat }, c.name)), newOpt);
  const note = h("input", { type: "text", maxLength: 120, autocomplete: "off", placeholder: "Np. Biedronka, buty dla syna", value: edit ? edit.note : "" });
  const info = h("p", { className: "small soft" }), msg = h("p", { className: "msg", role: "status" });
  const say = (text, bad) => { msg.textContent = text; msg.className = "msg " + (bad ? "neg" : "pos"); };
  const check = () => { info.textContent = date.value && !inPlan(date.value.slice(0, 7))
    ? "Budżet obejmuje styczeń 2027 – grudzień 2028. Ten wydatek zapisze się na liście, ale nie zmieni budżetu." : ""; };
  date.addEventListener("input", check);
  const submit = e => {
    e.preventDefault();
    const v = parse(amount.value), m = date.value.slice(0, 7);
    if (!v) { say("Wpisz kwotę większą niż 0, np. 49,90.", true); return amount.focus(); }
    if (!okDate(date.value)) { say("Wybierz datę z lat 2020–2035.", true); return date.focus(); }
    if (!cat.value) { say("Wybierz kategorię.", true); return cat.focus(); }
    const closed = [m, edit && edit.date.slice(0, 7)].find(x => x && isClosed(x));
    if (closed) return say("Miesiąc " + full(closed) + " jest zamknięty. Otwórz go ponownie w zakładce Miesiąc.", true);
    if (cat.value === NEW) {
      const n = newName.value.trim();
      if (!n) { say("Wpisz nazwę nowej kategorii.", true); return newName.focus(); }
      let c = sameName("zycie", n);
      if (c && !c.track) return say("Kategoria „" + c.name + "” już istnieje, ale ma stałą kwotę. Możesz to zmienić w: Kwoty domyślne, Zasady.", true);
      if (!c) c = addCategory({ group: "zycie", name: n });
      if (![...cat.options].some(o => o.value === c.id)) newOpt.before(h("option", { value: c.id }, c.name));
      cat.value = c.id; newName.value = ""; newBox.hidden = true;
    }
    const x = { id: edit ? edit.id : "w-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      date: date.value, amount: v, cat: cat.value, note: note.value.trim() };
    Budzet.putExpense(S, x);
    // Zapisany wydatek ma być od razu widoczny na liście
    if (view === "wydatki") {
      if (fMonth && fMonth !== m) fMonth = m;
      if (fCat && fCat !== x.cat) fCat = "";
    } else { fMonth = m; fCat = ""; } // lista otworzy się na miesiącu ostatniego wydatku
    commit(true);
    if (edit) { dlg.close(); return toast("Zapisano zmiany."); }
    say("✓ Zapisano: " + catOf(x.cat).name + ", " + zl(v) + ". Możesz wpisać następny.");
    amount.value = note.value = "";
    amount.focus();
  };
  const leave = () => edit || !(amount.value.trim() || note.value.trim()) || confirm("Ten wydatek nie jest jeszcze zapisany. Zamknąć bez zapisywania?");
  const dlg = h("dialog", { className: "dlg", "aria-label": edit ? "Popraw wydatek" : "Dodaj wydatek",
    onclose: () => dlg.remove(), oncancel: e => { if (!leave()) e.preventDefault(); } },
    h("form", { className: "rules", noValidate: true, onsubmit: submit },
      h("h2", null, edit ? "Popraw wydatek" : "Dodaj wydatek"),
      h("div", { className: "two" },
        h("label", null, "Kwota", h("span", { className: "money" }, amount)),
        h("label", null, "Data", date)),
      info,
      h("label", null, "Kategoria", cat),
      newBox,
      h("label", null, "Opis (opcjonalnie)", note),
      msg,
      h("div", { className: "btns" },
        h("button", { className: "btn main", type: "submit" }, edit ? "Zapisz zmiany" : "Zapisz wydatek"),
        h("button", { className: "btn", type: "button", onclick: () => { if (leave()) dlg.close(); } }, edit ? "Anuluj" : "Zakończ"))));
  document.body.append(dlg);
  check();
  dlg.showModal();
  amount.focus();
}

function expenseRows(list, withCat) {
  return list.map(e => {
    const m = e.date.slice(0, 7), c = catOf(e.cat), locked = isClosed(m);
    const name = (withCat ? c.name + ", " : "") + zl(e.amount) + ", " + e.date.split("-").reverse().join(".");
    return h("div", { className: "exp" },
      h("div", { className: "day" }, e.date.slice(8) + "." + e.date.slice(5, 7)),
      h("div", { className: "nm" }, withCat ? c.name : e.note || "bez opisu",
        withCat && e.note && h("div", { className: "sub" }, e.note),
        !(inPlan(m) && Budzet.tracked(S, c, m)) && h("div", { className: "sub" }, "nie wlicza się do budżetu")),
      h("b", null, zl(e.amount)),
      !locked && h("button", { className: "gear", type: "button", title: "Popraw", "aria-label": "Popraw: " + name, onclick: () => expenseForm(e) }, "✎"),
      !locked && h("button", { className: "gear", type: "button", title: "Usuń", "aria-label": "Usuń: " + name, onclick: () => {
        if (!confirm("Usunąć ten wydatek?\n\n" + c.name + (e.note ? " (" + e.note + ")" : "") + "\n" + zl(e.amount) + ", " + e.date.split("-").reverse().join("."))) return;
        Budzet.removeExpense(S, e.id);
        commit(true);
        toast("Usunięto wydatek.");
      } }, "✕"));
  });
}

function drawExpenses() {
  const now = today().slice(0, 7);
  if (fMonth === null) fMonth = now;
  if (fCat && !catOf(fCat)) fCat = "";
  const months = [...new Set([...MONTHS, now, ...S.expenses.map(e => e.date.slice(0, 7)), ...(fMonth ? [fMonth] : [])])].sort();
  const inMonth = S.expenses.filter(e => !fMonth || e.date.startsWith(fMonth));
  const shown = inMonth.filter(e => !fCat || e.cat === fCat).sort(byNewest);
  const groups = [...new Set(shown.map(e => e.date.slice(0, 7)))];
  const used = S.categories.filter(c => c.track || S.expenses.some(e => e.cat === c.id));
  const pick = id => { fCat = fCat === id ? "" : id; render(true); };
  return [
    h("h1", null, "Wydatki bieżące"),
    h("div", { className: "two filters" },
      h("label", null, "Miesiąc", h("select", { onchange: e => { fMonth = e.target.value; render(true); } },
        h("option", { value: "", selected: !fMonth }, "Wszystkie miesiące"),
        months.map(m => h("option", { value: m, selected: m === fMonth }, full(m))))),
      h("label", null, "Kategoria", h("select", { onchange: e => { fCat = e.target.value; render(true); } },
        h("option", { value: "", selected: !fCat }, "Wszystkie kategorie"),
        used.map(c => h("option", { value: c.id, selected: c.id === fCat }, c.name))))),
    h("section", { className: "card" },
      h("div", { className: "ghead" }, h("h2", null, "Razem: " + (fMonth ? full(fMonth) : "wszystkie miesiące")), h("b", null, zl(total(inMonth)))),
      used.map(c => h("button", { className: "catsum", type: "button", "aria-pressed": String(c.id === fCat), onclick: () => pick(c.id) },
        h("span", null, c.name), h("b", null, zl(total(inMonth.filter(e => e.cat === c.id)))))),
      fMonth && !inPlan(fMonth) && h("p", { className: "small soft" }, "Budżet zaczyna się w styczniu 2027 i kończy w grudniu 2028. Wydatki z innych miesięcy są tylko na tej liście.")),
    !shown.length && h("p", { className: "soft" }, "Nie ma tu jeszcze wydatków. Kliknij „+ Dodaj wydatek”."),
    ...groups.map(m => {
      const list = shown.filter(e => e.date.startsWith(m));
      return h("section", { className: "card" },
        h("div", { className: "ghead" }, h("h2", null, full(m) + (isClosed(m) ? " ✓ zamknięty" : "")), h("b", null, zl(total(list)))),
        expenseRows(list, true));
    })
  ];
}
function showExpenses(m, id) { fMonth = m; fCat = id; view = "wydatki"; render(); }

// Pasek „wydane / zaplanowane”: zielony do 80%, żółty do 100%, czerwony powyżej
function progress(c, m) {
  const fill = h("i"), text = h("span");
  const box = h("div", { className: "prog" }, h("div", { className: "bar" }, fill), text);
  bind(() => {
    const s = Budzet.spent(S, c, m), p = Budzet.plan(S, c, m), pct = p ? s / p * 100 : 0;
    fill.style.width = Math.min(100, pct) + "%";
    box.className = "prog " + (pct > 100 ? "red" : pct > 80 ? "yellow" : "green");
    text.textContent = !p ? "wydane " + zl(s) + " · plan nieustalony" : "wydane " + zl(s) + " z " + zl(p) + (pct > 100 ? " · ponad plan o " + zl(Math.round((s - p) * 100) / 100) : " · " + Math.floor(pct) + "%");
  });
  return box;
}
function trackedRow(c, m, normal) {
  if (!Budzet.fromExpenses(S, c, m)) return h("div", { className: "trk" }, normal, progress(c, m));
  const key = m + c.id, open = openedSpent.has(key);
  const list = S.expenses.filter(e => e.cat === c.id && e.date.startsWith(m)).sort(byNewest);
  return h("div", { className: "trk" },
    h("div", { className: "row" },
      h("div", { className: "nm" }, c.name, h("div", { className: "sub" }, "🧾 z wydatków (" + list.length + ")")),
      h("button", { className: "spent", type: "button", "aria-expanded": String(open), "aria-label": c.name + ": " + zl(Budzet.spent(S, c, m)) + " z wydatków. Pokaż listę.",
        onclick: () => { open ? openedSpent.delete(key) : openedSpent.add(key); render(true); } },
        "🧾 " + zl(Budzet.spent(S, c, m)), h("span", { className: "arr" }, open ? "▴" : "▾"))),
    progress(c, m),
    open && h("div", { className: "rules" },
      list.length ? expenseRows(list) : h("p", { className: "small soft" }, "W tym miesiącu nie ma wydatków w tej kategorii, dlatego jest 0 zł."),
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
function smallForm(title, fields, saveLabel, saveFn, first) {
  const msg = h("p", { className: "msg neg", role: "status" });
  const dlg = h("dialog", { className: "dlg", "aria-label": title, onclose: () => dlg.remove() },
    h("form", { className: "rules", noValidate: true, onsubmit: e => {
      e.preventDefault();
      const bad = saveFn();
      if (bad) { msg.textContent = bad; return; }
      dlg.close();
      commit(true);
    } }, h("h2", null, title), fields, msg,
      h("div", { className: "btns" }, h("button", { className: "btn main", type: "submit" }, saveLabel),
        h("button", { className: "btn", type: "button", onclick: () => dlg.close() }, "Anuluj"))));
  document.body.append(dlg);
  dlg.showModal();
  first.focus();
}
function goalForm(g) {
  const name = h("input", { type: "text", maxLength: 60, value: g ? g.name : "", placeholder: "Np. wakacje, poduszka bezpieczeństwa" });
  const target = moneyIn(g && g.target), start = moneyIn(g && g.start);
  let by = g ? g.by : "";
  smallForm(g ? "Popraw cel" : "Nowy cel", [
    h("label", null, "Nazwa", name),
    h("div", { className: "two" }, h("label", null, "Ile chcesz uzbierać", boxed(target)), h("label", null, "Mam już odłożone", boxed(start))),
    h("label", null, "Do kiedy", monthSelect(by, "bez terminu", "Do kiedy", v => { by = v; })),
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
    ? "Budżet obejmuje styczeń 2027 – grudzień 2028. Ta kwota zmieni stan celu, ale nie zmieni budżetu."
    : out ? "Wypłata zwiększy „Zostaje w miesiącu”. Jeśli wydasz te pieniądze, wpisz też wydatek." : "Wpłata zmniejszy „Zostaje w miesiącu”."; };
  date.addEventListener("input", check); check();
  smallForm((edit ? "Popraw: " : "") + (out ? "Wypłata" : "Wpłata") + " – " + g.name, [
    h("div", { className: "two" }, h("label", null, "Kwota", boxed(amount)), h("label", null, "Data", date)),
    info, h("label", null, "Opis (opcjonalnie)", note)
  ], "Zapisz", () => {
    const v = parse(amount.value);
    if (!v) return "Wpisz kwotę większą niż 0, np. 100.";
    if (!okDate(date.value)) return "Wybierz datę z lat 2020–2035.";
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
  const open = openedGoals.has(g.id), pct = g.target ? have / g.target * 100 : 100;
  const hint = !left ? "🎉 Cel osiągnięty!" : !g.by ? "Brakuje " + zl(left) + "."
    : count < 1 ? "Brakuje " + zl(left) + ". Termin minął (" + full(g.by) + ")."
    : "Brakuje " + zl(left) + ". Odkładaj po " + zl(Math.ceil(left / count)) + " miesięcznie, żeby zdążyć do: " + full(g.by) + ".";
  return h("section", { className: "card debt" },
    h("div", { className: "top" }, h("h2", null, g.name), h("b", { className: "num" }, zl(have))),
    h("div", { className: "bar" }, h("i", { style: "width:" + Math.min(100, pct) + "%" })),
    h("div", { className: "small soft" }, "z " + zl(g.target) + " · " + Math.floor(pct) + "%"),
    h("p", null, g.done ? "Cel zakończony." : hint),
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
          !isClosed(m) && h("button", { className: "gear", type: "button", title: "Popraw", "aria-label": "Popraw: " + label, onclick: () => moveForm(g, false, x) }, "✎"),
          !isClosed(m) && h("button", { className: "gear", type: "button", title: "Usuń", "aria-label": "Usuń: " + label, onclick: () => {
            if (Budzet.balance(S, g) - x.amount < -0.004) return alert("Nie można usunąć tej wpłaty, bo część tych pieniędzy została już wypłacona. Najpierw usuń wypłatę.");
            if (!confirm("Usunąć: " + label + "?")) return;
            S.moves = S.moves.filter(y => y !== x); commit(true); toast("Usunięto.");
          } }, "✕"));
      }),
      h("div", { className: "btns" },
        h("button", { className: "btn", type: "button", onclick: () => goalForm(g) }, "✎ Popraw cel"),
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
  const ended = all.filter(x => isClosed(x.m) || x.m < now), running = all.filter(x => !ended.includes(x));
  const sumEnded = Math.round(ended.reduce((a, x) => a + x.sum, 0) * 100) / 100;
  const monthBox = (x, live) => h("details", { className: "savem" },
    h("summary", null, h("span", null, full(x.m) + (live ? (x.m === now ? " (trwa)" : " (jeszcze się nie zaczął)") : "")), h("b", { className: live ? "" : sign(x.sum) }, live ? "zostało z planu: " + zl(x.sum) : signed(x.sum))),
    x.cats.map(({ c, diff }) => h("div", { className: "savec" }, h("span", null, c.name), h("b", { className: sign(diff) }, signed(diff)))));
  const sim = Budzet.simulate(S, R.rows), on = S.ideas.filter(x => x.on);
  const cmp = (label, a, b) => h("div", null, h("span", null, label), h("span", null, a + " → ", h("b", null, b)));
  return [
    h("h1", null, "Oszczędzanie"),
    h("section", { className: "card debt" }, "Razem masz odłożone",
      h("div", null, h("b", { className: "num" }, zl(Math.round(S.goals.reduce((a, g) => a + Budzet.balance(S, g), 0) * 100) / 100))),
      h("div", { className: "small soft" }, "Wpłaty na cele zmniejszają „Zostaje w miesiącu”, a wypłaty je zwiększają."),
      h("div", { className: "btns" }, h("button", { className: "btn main", type: "button", onclick: () => goalForm() }, "+ Nowy cel"))),
    ...[...S.goals].sort((a, b) => a.done - b.done).map(goalCard),
    h("section", { className: "card" },
      h("div", { className: "ghead" }, h("h2", null, "Ile zaoszczędziłam na wydatkach"), ended.length > 0 && h("b", { className: sign(sumEnded) }, signed(sumEnded))),
      h("p", { className: "small soft" }, all.length
        ? "Plan minus prawdziwe wydatki. Plus to oszczędność, minus to wydatki ponad plan. Suma obejmuje tylko zakończone miesiące. Kliknij miesiąc, żeby zobaczyć kategorie."
        : "Pojawi się tu porównanie z planem, gdy wpiszesz pierwsze wydatki w miesiącu objętym budżetem (od stycznia 2027)."),
      running.map(x => monthBox(x, true)), [...ended].reverse().map(x => monthBox(x))),
    h("section", { className: "card" }, h("h2", null, "Pomysły na cięcie kosztów"),
      h("p", { className: "small soft" }, "Zaznacz pomysł, żeby zobaczyć, o ile poprawiłby wynik. Budżet się przez to nie zmienia. Gdy wprowadzisz pomysł w życie, popraw kwotę w „Kwotach domyślnych”, a tu go usuń."),
      S.ideas.map(x => h("div", { className: "exp idea" },
        h("label", null, h("input", { type: "checkbox", checked: x.on, onchange: e => { x.on = e.target.checked; commit(true); } }),
          h("span", null, x.name, h("span", { className: "sub" }, (x.once ? "jednorazowo, " : "co miesiąc od: ") + full(x.from)))),
        h("b", null, zl(x.amount)),
        h("button", { className: "gear", type: "button", title: "Popraw", "aria-label": "Popraw pomysł: " + x.name, onclick: () => ideaForm(x) }, "✎"),
        h("button", { className: "gear", type: "button", title: "Usuń", "aria-label": "Usuń pomysł: " + x.name, onclick: () => {
          if (!confirm("Usunąć pomysł „" + x.name + "”?")) return;
          S.ideas = S.ideas.filter(y => y !== x); commit(true);
        } }, "✕"))),
      on.length > 0 && h("div", { className: "sim" },
        cmp("Wynik po 24 miesiącach", zl(R.total), zl(sim.total)),
        cmp("Miesiące na minusie", R.negative, String(sim.negative)),
        cmp("Brakuje miesięcznie", zl(R.need), zl(sim.need))),
      h("div", { className: "btns" }, h("button", { className: "btn", type: "button", onclick: () => ideaForm() }, "+ Dodaj pomysł")))
  ];
}

/* ---------- Widok: Miesiąc ---------- */
// Ile z planu kategorii liczonych z wydatków jeszcze nie wydano
const rest = m => Math.round(S.categories.reduce((a, c) => a + (Budzet.fromExpenses(S, c, m) ? Math.max(0, Budzet.plan(S, c, m) - Budzet.spent(S, c, m)) : 0), 0) * 100) / 100;
const afterRest = m => Math.round((row(m).left - rest(m)) * 100) / 100;
function restNote(m) {
  const p = h("p", { className: "note" }, "Z planu na codzienne życie zostało do wydania jeszcze ", live("b", "", () => zl(rest(m))),
    ". Jeśli tyle wydasz, w tym miesiącu zostanie ", live("b", "", () => zl(afterRest(m)), () => afterRest(m)), ".");
  bind(() => { p.hidden = !rest(m); });
  return p;
}
function drawMonth() {
  const m = cur, i = MONTHS.indexOf(m), closed = isClosed(m);
  const go = k => { cur = MONTHS[k]; render(); };
  const line = (label, f, color, big) => h("div", { className: big ? "big" : "" },
    h("span", null, label), live("b", "", () => { const v = f(); return v === null ? "—" : color === 2 ? signed(v) : zl(v); }, color ? () => f() || 0 : null));
  const note = h("textarea", { id: "note", value: (S.months[m] || {}).note || "", placeholder: "Np. wyższy rachunek za prąd, premia…",
    oninput: e => { Budzet.month(S, m).note = e.target.value; save(); } });

  return [
    h("div", { className: "mhead" },
      h("div", { className: "mnav" },
        h("button", { className: "btn", disabled: i === 0, "aria-label": "Poprzedni miesiąc", onclick: () => go(i - 1) }, "‹"),
        h("select", { "aria-label": "Wybierz miesiąc", onchange: e => go(e.target.selectedIndex) },
          MONTHS.map(x => h("option", { selected: x === m }, full(x) + (isClosed(x) ? " ✓" : "")))),
        h("button", { className: "btn", disabled: i === 23, "aria-label": "Następny miesiąc", onclick: () => go(i + 1) }, "›")),
      h("div", { className: "mstat" },
        h("span", { className: "badge" + (closed ? " closed" : "") }, closed ? "✓ Zamknięty" : "Planowany"),
        h("span", null, "Zostaje: ", live("b", "", () => zl(row(m).left), () => row(m).left)))),
    !closed && restNote(m),
    closed && h("p", { className: "small soft" }, "Ten miesiąc jest zamknięty, więc kwoty są zablokowane. Żeby coś poprawić, otwórz go ponownie na dole strony."),
    ...GROUPS.map(g => h("section", { className: "card" },
      h("div", { className: "ghead" }, h("h2", null, g.name), live("b", "", () => zl(row(m).sum[g.id]))),
      // Wpis jednorazowy widać tylko w jego miesiącu, żeby nie zaśmiecał pozostałych
      S.categories.filter(c => c.group === g.id && (!c.from || c.from !== c.to || c.from === m || Budzet.value(S, c, m))).map(c => {
        const sub = h("div", { className: "sub" });
        const r = h("div", null, h("div", { className: "nm" }, (c.minus ? "− " : "") + c.name, sub), undoBtn(c, m, 0), moneyBox(cellOpts(c, m)));
        bind(() => {
          const over = Budzet.isOver(S, c, m);
          r.className = "row" + (over ? " over" : "") + (closed ? " locked" : "");
          sub.textContent = over ? "✎ zamiast " + zl(Budzet.baseValue(S, c, m)) : [c.est && "szacunek", c.hint].filter(Boolean).join(" · ");
        });
        return Budzet.tracked(S, c, m) ? trackedRow(c, m, r) : r;
      }),
      g.id === "zycie" && S.categories.some(c => Budzet.tracked(S, c, m)) && h("p", { className: "small soft" }, Budzet.started(S, m)
        ? "🧾 to suma wydatków bieżących. Kliknij kwotę, żeby zobaczyć listę."
        : !closed && "Pozycje z paskiem pokazują plan. Po pierwszym wydatku wpisanym w tym miesiącu pokażą prawdziwe sumy."),
      !closed && addEntry(g, m))),
    h("section", { className: "card sums" },
      line("Razem przychody", () => row(m).sum.przychody),
      line("Razem rachunki i życie", () => row(m).life),
      line("Razem raty", () => row(m).sum.raty),
      (S.goals.length > 0) && line("Odłożone na cele", () => row(m).saved),
      line("Zostaje w miesiącu", () => row(m).left, 1, true),
      line("Narastająco od stycznia 2027", () => row(m).cum, 1),
      line("Różnica względem poprzedniego miesiąca", () => row(m).diff, 2)),
    h("section", { className: "card" },
      h("h2", null, h("label", { htmlFor: "note" }, "Notatki: co się zmieniło")), h("p"), note),
    closed
      ? h("button", { className: "btn", onclick: () => { Budzet.reopen(S, m); commit(true); toast("Miesiąc jest otwarty, kwoty się nie zmieniły. Na żółto są te, które różnią się od domyślnych."); } }, "Otwórz miesiąc ponownie")
      : h("div", null,
          h("button", { className: "btn main", onclick: () => { flush(); Budzet.close(S, m); commit(true); toast("Zamknięto: " + full(m) + "."); } }, "Zamknij miesiąc"),
          h("p", { className: "small soft" }, "Kliknij, gdy wpiszesz już prawdziwe kwoty. Późniejsze zmiany kwot domyślnych nie ruszą zamkniętego miesiąca."))
  ];
}

/* ---------- Widok: Tabela ---------- */
function drawTable() {
  let r = 0;
  const focusCell = (a, b) => {
    const e = document.querySelector(`td[data-p="${a}-${b}"] :is(input,.fromexp)`);
    if (e && !e.disabled) { e.focus(); return true; }
    return false;
  };
  const sumRow = (label, f, cls, color) => h("tr", { className: cls }, h("th", { scope: "row" }, label),
    MONTHS.map((_, k) => live("td", "", () => { const v = f(R.rows[k]); return v === null ? "—" : plain(v); }, color ? () => f(R.rows[k]) || 0 : null)));
  const body = GROUPS.flatMap(g => [
    sumRow(g.name, x => x.sum[g.id], "g"),
    ...S.categories.filter(c => c.group === g.id).map(c => {
      const a = r++;
      return h("tr", null, h("th", { scope: "row" }, (c.minus ? "− " : "") + c.name), MONTHS.map((m, b) => {
        if (Budzet.fromExpenses(S, c, m)) return h("td", { className: "cell exp" + (isClosed(m) ? " closed" : ""), "data-p": a + "-" + b },
          h("button", { className: "fromexp", type: "button", "aria-label": c.name + ", " + full(m) + ": " + zl(Budzet.spent(S, c, m)) + " z wydatków. Pokaż listę.",
            onclick: () => showExpenses(m, c.id),
            onkeydown: e => { if (e.key === "ArrowDown" ? focusCell(a + 1, b) : e.key === "ArrowUp" && focusCell(a - 1, b)) e.preventDefault(); } },
            h("span", null, "🧾"), plain(Budzet.spent(S, c, m))));
        const td = h("td", { "data-p": a + "-" + b }, undoBtn(c, m, -1), money(cellOpts(c, m, e =>
          (e.key === "Enter" || e.key === "ArrowDown") ? focusCell(a + 1, b) : e.key === "ArrowUp" ? focusCell(a - 1, b) : false)));
        bind(() => td.className = "cell" + (Budzet.isOver(S, c, m) ? " over" : "") + (isClosed(m) ? " closed" : ""));
        return td;
      }));
    })
  ]);
  return [
    h("h1", null, "Tabela roczna"),
    h("div", { className: "legend" },
      h("span", null, h("i", { className: "lg-over" }), "kwota zmieniona ręcznie (↺ przywraca domyślną)"),
      h("span", null, "🧾 suma wydatków bieżących (kliknij, żeby zobaczyć listę)"),
      h("span", null, h("i", { className: "lg-closed" }), "✓ miesiąc zamknięty"),
      h("span", null, "Kwoty w zł. Kliknij komórkę, żeby wpisać kwotę.")),
    h("div", { className: "tscroll", tabIndex: 0, role: "region", "aria-label": "Tabela 24 miesięcy" }, h("table", null,
      h("thead", null, h("tr", null, h("th", null, "Kategoria"), MONTHS.map(m => h("th", { className: isClosed(m) ? "closed" : "", scope: "col" }, (isClosed(m) ? "✓ " : "") + short(m))))),
      h("tbody", null, ...body,
        sumRow("Razem przychody", x => x.sum.przychody, "s"),
        sumRow("Razem rachunki i życie", x => x.life, "s"),
        sumRow("Razem raty", x => x.sum.raty, "s"),
        S.goals.length > 0 && sumRow("Odłożone na cele", x => x.saved, "s"),
        sumRow("Zostaje w miesiącu", x => x.left, "s", true),
        sumRow("Narastająco od stycznia 2027", x => x.cum, "s", true),
        sumRow("Różnica wzgl. poprzedniego miesiąca", x => x.diff, "s", true))))
  ];
}

/* ---------- Wykresy ---------- */
function niceTicks(lo, hi) {
  const span = hi - lo || 1000, p = 10 ** Math.floor(Math.log10(span / 4));
  const step = [1, 2, 5, 10].map(x => x * p).find(x => span / x <= 5);
  const t = [];
  for (let v = Math.floor(lo / step); v <= Math.ceil(hi / step); v++) t.push(v * step);
  return t.length > 1 ? t : [0, step];
}
function chart(kind, field, title) {
  const W = Math.min(760, document.documentElement.clientWidth) - (innerWidth < 800 ? 54 : 70), H = 230, L = 58, T = 10, B = 24;
  const vals = R.rows.map(r => r[field]);
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals));
  const lo = ticks[0], hi = ticks[ticks.length - 1], step = (W - L) / 24;
  const y = v => T + (hi - v) / (hi - lo) * (H - T - B), x = i => L + step * (i + .5);
  const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": title + ". Dokładne liczby są w Tabeli rocznej." });
  for (const t of ticks) {
    s.append(svg("line", { x1: L, x2: W, y1: y(t), y2: y(t), stroke: t === 0 ? "#7c8685" : "#e7e6e0" }),
      svg("text", { x: L - 6, y: y(t) + 4, "text-anchor": "end" }, plain(t)));
  }
  MONTHS.forEach((m, i) => { if (i % 6 === 0) s.append(svg("text", { x: x(i), y: H - 6, "text-anchor": i ? "middle" : "start" }, short(m))); });
  if (kind === "bar") {
    const w = Math.min(20, step - 3);
    vals.forEach((v, i) => {
      if (!v) return;
      const len = Math.abs(y(v) - y(0)), q = Math.min(4, len, w / 2), d = v > 0 ? -1 : 1, a = x(i) - w / 2, e = y(v);
      s.append(svg("path", { fill: v < 0 ? "#b93226" : "#1b7a48",
        d: `M${a} ${y(0)}V${e - d * q}Q${a} ${e} ${a + q} ${e}H${a + w - q}Q${a + w} ${e} ${a + w} ${e - d * q}V${y(0)}Z` }));
    });
  } else {
    s.append(svg("polyline", { points: vals.map((v, i) => x(i) + "," + y(v)).join(" "), fill: "none", stroke: "#27615e", "stroke-width": 2, "stroke-linejoin": "round" }));
  }
  const guide = svg("line", { y1: T, y2: H - B, stroke: "#23302f", "stroke-dasharray": "3 3", visibility: "hidden" });
  const dot = svg("circle", { r: 5, fill: "#27615e", stroke: "#fff", "stroke-width": 2, visibility: "hidden" });
  s.append(guide, dot);
  const read = h("div", { className: "read soft" }, "Dotknij wykresu, żeby zobaczyć kwotę.");
  const show = i => {
    read.className = "read";
    read.replaceChildren(full(MONTHS[i]) + ": ", h("span", { className: sign(vals[i]) }, zl(vals[i])), R.rows[i].closed ? " ✓ zamknięty" : " (plan)");
    for (const [k, v] of [["x1", x(i)], ["x2", x(i)], ["visibility", "visible"]]) guide.setAttribute(k, v);
    if (kind === "line") for (const [k, v] of [["cx", x(i)], ["cy", y(vals[i])], ["visibility", "visible"]]) dot.setAttribute(k, v);
  };
  const at = e => {
    const b = s.getBoundingClientRect();
    show(Math.max(0, Math.min(23, Math.floor(((e.clientX - b.left) * W / b.width - L) / step))));
  };
  s.addEventListener("pointermove", at);
  s.addEventListener("pointerdown", at);
  return h("section", { className: "card" }, h("h2", null, title), read, h("div", { className: "chart" }, s));
}

/* ---------- Widok: Podsumowanie ---------- */
function drawSummary() {
  const tile = (label, val, cls, sub, hero) => h("div", { className: "card" + (hero ? " hero" : "") },
    h("div", null, label), h("b", { className: cls }, val), h("div", { className: "small soft" }, sub));
  const closed = 24 - R.open, put = Math.round(R.rows.reduce((a, r) => a + r.saved, 0) * 100) / 100;
  const ahead = Math.round(MONTHS.reduce((a, m) => a + (isClosed(m) ? 0 : rest(m)), 0) * 100) / 100;
  const needSub = R.total >= 0 ? "Plan wychodzi na zero lub na plus"
    : !R.open ? "Wszystkie miesiące są już zamknięte"
    : "żeby wyjść na zero" + (closed ? " (niezamknięte miesiące: " + R.open + ")" : " po 24 miesiącach");
  return [
    h("h1", null, "Podsumowanie"),
    ahead > 0 && h("p", { className: "note" }, "W miesiącach z wpisanymi wydatkami liczą się tylko te wydatki. Z planu na ich resztę zostało jeszcze " + zl(ahead) + ", więc wynik może spaść do " + zl(Math.round((R.total - ahead) * 100) / 100) + "."),
    h("div", { className: "tiles" },
      tile("Wynik po 24 miesiącach", zl(R.total), sign(R.total), "Zamknięte miesiące: " + closed + " z 24, reszta to plan" + (put > 0 ? ". Po odjęciu " + zl(put) + " odłożonych na cele" : put < 0 ? ". Po dodaniu " + zl(-put) + " wypłaconych z celów" : ""), true),
      tile("Najgorszy miesiąc", zl(R.worst), sign(R.worst), R.worstMonths.length > 3 ? "Miesiące z takim wynikiem: " + R.worstMonths.length : R.worstMonths.map(full).join(", ")),
      tile("Miesiące na minusie", String(R.negative), R.negative ? "neg" : "pos", "z 24 miesięcy"),
      tile("Dorobić lub zaoszczędzić miesięcznie", R.total < 0 && !R.open ? "—" : zl(R.need), "", needSub)),
    chart("bar", "left", "Zostaje w miesiącu"),
    chart("line", "cum", "Narastająco od stycznia 2027")
  ];
}

/* ---------- Widok: Długi ---------- */
function drawDebts() {
  let list;
  bind(() => { list = Budzet.debts(S); });
  const closed = 24 - R.open;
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
      // Własnych zmian raty (innych niż wyrównanie na końcu) nie kasujemy bez pytania
      const custom = () => c.changes.some(x => x.from !== c.to);
      const again = () => { if (!custom()) Budzet.replan(S, c); rules.replaceChildren(drawRules(c, true)); };
      const warn = h("div", { className: "warn" }, live("span", "", () => {
        const d = D(); return "Raty w budżecie dają razem " + zl(d.planned) + ", a do spłaty zostało " + zl(d.left) + "."; }),
        h("button", { className: "btn", type: "button", onclick: () => {
          if (custom() && !confirm("Przeliczyć raty?\n\nTwoje zmiany raty od wybranych miesięcy zostaną usunięte.")) return;
          Budzet.replan(S, c); commit(true); toast("Raty przeliczone.");
        } }, "Przelicz raty"));
      bind(() => { const d = D(); warn.hidden = d.byPlan || !d.rate && !d.planned || !(d.planned > d.left + .004 || (c.to && d.planned < d.left - .004)); });
      return h("section", { className: "card debt" },
        h("div", { className: "top" }, h("h2", null, c.name), live("b", "num", () => zl(D().left))),
        h("div", { className: "bar" }, fill),
        live("div", "small soft", () => { const d = D(); return "Rata: " + zl(d.rate) + " · spłacono " + zl(d.paid) + " z " + zl(d.start); }),
        live("div", "small soft", () => {
          const d = D();
          if (!d.left) return "Spłacone";
          return [d.rate && !d.byPlan && "Liczba rat do końca przy tej racie: około " + Math.ceil(d.left / d.rate),
            c.to && "ostatnia rata w planie: " + full(c.to), d.byPlan && "kwota to suma zaplanowanych rat"].filter(Boolean).join(" · ");
        }),
        warn,
        h("div", { className: "btns" }, h("button", { className: "btn", type: "button", "aria-expanded": String(open),
          onclick: () => { open ? openedDebts.delete(c.id) : openedDebts.add(c.id); render(true); } }, open ? "Gotowe" : "✎ Popraw")),
        open && h("div", { className: "fix" },
          h("div", { className: "two" },
            h("div", { className: "field" }, "Zostało do spłaty teraz", h("div", null,
              // Od tej kwoty będą odejmowane raty z miesięcy zamkniętych później
              moneyBox({ label: "Zostało do spłaty: " + c.name, get: () => D().left, set: v => { c.debt = Math.round((v + D().paid) * 100) / 100; again(); } }))),
            h("div", { className: "field" }, "Rata miesięczna", h("div", null,
              moneyBox({ label: "Rata: " + c.name, get: () => c.amount, set: v => {
                const d = D();
                if (d.byPlan) c.debt = d.start; // dług zostaje ten sam, zmienia się tylko liczba rat
                c.amount = v; again();
              } })))),
          h("p", { className: "small soft" }, "Wpisz kwotę z banku. Ostatnia rata policzy się sama. Kolejne raty odejmą się od długu, gdy zamkniesz następne miesiące."),
          rules));
    }),
    h("p", { className: "small soft" }, "To proste odejmowanie wpłaconych rat. Bank może podać inną kwotę, bo liczy odsetki. Wtedy kliknij „Popraw” i wpisz kwotę z banku. Pozycja odejmowana od sumy rat nie zmienia tych kwot.")
  ];
}
function addDebt(close) {
  const d = { debt: null, rate: null };
  const name = h("input", { type: "text", maxLength: 60, placeholder: "Np. karta kredytowa, pożyczka" });
  let from = MONTHS.find(m => !isClosed(m)) || MONTHS[23], to = "";
  return h("div", { className: "rules" },
    h("label", null, "Nazwa", name),
    h("div", { className: "two" },
      h("div", { className: "field" }, "Zostało do spłaty", h("div", null, draftMoney(d, "debt", "Zostało do spłaty"))),
      h("div", { className: "field" }, "Rata miesięczna", h("div", null, draftMoney(d, "rate", "Rata miesięczna")))),
    h("div", { className: "two" },
      h("label", null, "Pierwsza rata", monthSelect(from, null, "Pierwsza rata", v => { from = v; })),
      h("label", null, "Ostatnia rata", monthSelect(to, "policz za mnie", "Ostatnia rata", v => { to = v; }))),
    formBtns("Dodaj dług", () => {
      const n = name.value.trim();
      if (!n) return toast("Najpierw wpisz nazwę.");
      if (!d.debt) return toast("Wpisz, ile zostało do spłaty.");
      if (to && to < from) return toast("Ostatnia rata nie może być przed pierwszą.");
      const c = addCategory({ group: "raty", name: n, amount: d.rate || 0, debt: d.debt, from, to });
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
  if (c.track) t.push("🧾 liczona z wydatków");
  if (c.est) t.push("szacunek");
  if (c.hint) t.push(c.hint);
  return t.join(" · ");
}
function monthSelect(val, empty, label, on) {
  return h("select", { "aria-label": label, onchange: e => on(e.target.value) },
    empty !== null && h("option", { value: "", selected: !val }, empty),
    MONTHS.map(m => h("option", { value: m, selected: m === val }, full(m))));
}
function drawRules(c, inDebts) {
  const redo = () => commit(true);
  return h("div", { className: "rules" },
    h("label", null, "Nazwa", h("input", { type: "text", value: c.name, maxLength: 60, onchange: e => { c.name = e.target.value.trim() || c.name; redo(); } })),
    h("div", { className: "two" },
      h("label", null, "Od miesiąca", monthSelect(c.from, "od początku", "Od miesiąca", v => {
        c.from = v; if (c.to && v > c.to) { c.to = ""; toast("„Do miesiąca” wypadało wcześniej, więc zostało wyczyszczone."); } redo(); })),
      h("label", null, "Do (włącznie)", monthSelect(c.to, "do końca", "Do miesiąca", v => {
        c.to = v; if (v && c.from > v) { c.from = ""; toast("„Od miesiąca” wypadało później, więc zostało wyczyszczone."); } redo(); }))),
    h("div", { className: "field" }, "Miesiące wyłączone (co roku 0 zł)",
      h("div", { className: "chips" }, SHORT.map((n, k) => h("button", { type: "button", "aria-pressed": String(c.off.includes(k + 1)), "aria-label": FULL[k],
        onclick: () => { c.off = c.off.includes(k + 1) ? c.off.filter(x => x !== k + 1) : [...c.off, k + 1].sort((a, b) => a - b); redo(); } }, n)))),
    h("div", { className: "field" }, "Zmiana kwoty od wybranego miesiąca",
      c.changes.map(ch => h("div", { className: "change" },
        monthSelect(ch.from, null, "Zmiana od miesiąca", v => {
          if (c.changes.some(x => x !== ch && x.from === v)) toast("Na ten miesiąc jest już zmiana kwoty.");
          else { ch.from = v; c.changes.sort((a, b) => a.from < b.from ? -1 : 1); }
          redo();
        }),
        moneyBox({ label: "Nowa kwota od " + full(ch.from), get: () => ch.amount, set: v => { ch.amount = v; } }),
        h("button", { className: "gear", type: "button", "aria-label": "Usuń tę zmianę kwoty", onclick: () => { c.changes = c.changes.filter(x => x !== ch); redo(); } }, "✕"))),
      h("div", null, h("button", { className: "btn", type: "button", onclick: () => {
        const free = MONTHS.find(m => m > (c.changes.length ? c.changes[c.changes.length - 1].from : MONTHS[0]));
        if (!free) return toast("Nie ma już wolnych miesięcy.");
        c.changes.push({ from: free, amount: c.amount }); redo();
      } }, "+ Dodaj zmianę kwoty"))),
    !inDebts && c.group === "raty" && !c.minus && h("div", { className: "field" }, "Do spłaty na początku stycznia 2027 (puste = brak)", h("div", null,
      moneyBox({ label: "Kwota do spłaty: " + c.name, get: () => c.debt, set: v => { c.debt = v; }, empty: () => { c.debt = null; } }))),
    c.group === "zycie" && h("label", { className: "check" }, h("input", { type: "checkbox", checked: c.track, onchange: e => { c.track = e.target.checked; redo(); } }), "Liczona z wydatków bieżących"),
    h("label", { className: "check" }, h("input", { type: "checkbox", checked: c.est, onchange: e => { c.est = e.target.checked; redo(); } }), "To tylko szacunek"),
    h("button", { className: "btn danger", type: "button", onclick: () => {
      const n = S.expenses.filter(e => e.cat === c.id).length;
      if (n) return alert("Tej kategorii nie można usunąć, bo ma wpisane wydatki (" + n + "). Najpierw zmień im kategorię albo je usuń w zakładce „Wydatki bieżące”.\n\nJeśli chcesz ją tylko zakończyć, ustaw „Do miesiąca”.");
      if (!confirm("Usunąć kategorię „" + c.name + "”?\n\nZniknie ze wszystkich miesięcy, także zamkniętych, i zmieni ich sumy. Jeśli chcesz ją tylko zakończyć, ustaw „Do miesiąca”.")) return;
      // „Cofnij” przywraca tylko tę kategorię, żeby nie ruszyć niczego, co wpisano później
      const data = S, at = S.categories.indexOf(c), kept = [];
      S.categories = S.categories.filter(x => x !== c);
      for (const m in S.months) {
        const mo = S.months[m];
        kept.push([m, mo.ov[c.id], mo.snap[c.id], mo.live.includes(c.id)]);
        delete mo.ov[c.id]; delete mo.snap[c.id]; mo.live = mo.live.filter(id => id !== c.id);
      }
      commit(true);
      toast("Usunięto: " + c.name, "Cofnij", () => {
        if (S !== data) return toast("Nie można już cofnąć, bo dane zostały wczytane na nowo.");
        S.categories.splice(at, 0, c);
        for (const [m, ov, snap, live] of kept) {
          const mo = S.months[m];
          if (ov !== undefined) mo.ov[c.id] = ov;
          if (snap !== undefined && mo.closed) mo.snap[c.id] = snap;
          if (live && mo.closed) mo.live.push(c.id);
        }
        commit(true);
      });
    } }, "Usuń kategorię"));
}
function drawDefaults() {
  return [
    h("h1", null, "Kwoty domyślne"),
    h("p", { className: "soft" }, "Zmiana kwoty działa we wszystkich miesiącach, w których nic nie wpisałaś ręcznie. Zamknięte miesiące zostają bez zmian."),
    ...GROUPS.map(g => {
      const name = h("input", { type: "text", placeholder: "Nowa kategoria", maxLength: 60, "aria-label": "Nowa kategoria w grupie " + g.name });
      const add = () => {
        const n = name.value.trim();
        if (!n) { toast("Najpierw wpisz nazwę kategorii."); return name.focus(); }
        if (g.id === "zycie" && sameName(g.id, n)) return toast("Kategoria „" + n + "” już istnieje.");
        addCategory({ group: g.id, name: n });
        commit(true);
        toast("Dodano: " + n + ". Wpisz teraz kwotę.");
      };
      name.addEventListener("keydown", e => { if (e.key === "Enter") add(); });
      return h("section", { className: "card" }, h("div", { className: "ghead" }, h("h2", null, g.name)),
        S.categories.filter(c => c.group === g.id).map(c => h("div", null,
          h("div", { className: "row" }, h("div", { className: "nm" }, (c.minus ? "− " : "") + c.name, live("div", "sub", () => rulesText(c))),
            h("button", { className: "gear", type: "button", "aria-expanded": String(opened.has(c.id)), "aria-label": "Zasady: " + c.name,
              onclick: () => { opened.has(c.id) ? opened.delete(c.id) : opened.add(c.id); render(true); } }, "Zasady"),
            moneyBox({ label: "Kwota domyślna: " + c.name, get: () => c.amount, set: v => { c.amount = v; } })),
          opened.has(c.id) && drawRules(c))),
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
  const list = [...S.expenses].sort((a, b) => -byNewest(a, b));
  return "﻿" + ["Data;Kwota;Kategoria;Opis", ...list.map(e => [e.date, csvNum(e.amount.toFixed(2)), csvText(catOf(e.cat).name), csvText(e.note)].join(";"))].join("\r\n");
}
function csv() {
  const n = csvNum, t = csvText;
  const out = [["Kategoria", ...MONTHS.map(short)].map(t), ["Stan", ...MONTHS.map(m => isClosed(m) ? "zamknięty" : "plan")].map(t)];
  const sum = (label, f) => out.push([t(label), ...R.rows.map(r => n(f(r)))]);
  for (const g of GROUPS) {
    for (const c of S.categories.filter(c => c.group === g.id))
      out.push([t(c.name + (c.minus ? " (odejmowane)" : "")), ...MONTHS.map(m => n((c.minus ? -1 : 1) * Budzet.value(S, c, m) || 0))]);
    sum("Suma: " + g.name, r => r.sum[g.id]);
  }
  sum("Razem przychody", r => r.sum.przychody);
  sum("Razem rachunki i życie", r => r.life);
  sum("Razem raty", r => r.sum.raty);
  if (S.goals.length) sum("Odłożone na cele", r => r.saved);
  sum("Zostaje w miesiącu", r => r.left);
  sum("Narastająco od stycznia 2027", r => r.cum);
  sum("Różnica względem poprzedniego miesiąca", r => r.diff);
  out.push(["Notatki", ...MONTHS.map(m => (S.months[m] || {}).note || "")].map(t));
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
    if (save()) { view = "miesiac"; start(); toast("Wczytano dane z kopii."); }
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
      h("div", { className: "btns" },
        h("button", { className: "btn", onclick: () => giveFile("budzet-tabela-" + today() + ".csv", "text/csv", csv()) }, "Zapisz tabelę CSV"),
        h("button", { className: "btn", disabled: !S.expenses.length, onclick: () => giveFile("budzet-wydatki-" + today() + ".csv", "text/csv", csvExpenses()) }, "Zapisz wydatki CSV"))),
    h("section", { className: "card" }, h("h2", null, "Usuwanie danych"),
      h("div", { className: "btns" }, h("button", { className: "btn danger", onclick: async () => {
        if (!confirm("Usunąć wszystkie dane z tego urządzenia, razem z automatycznymi kopiami?\n\nTego nie da się cofnąć bez kopii zapisanej w pliku.")) return;
        clearTimeout(keepTimer); keepTimer = 0;
        try { if (window.indexedDB) await store("readwrite", s => { s.clear(); }); }
        catch (e) { if (!confirm("Nie udało się usunąć automatycznych kopii. Mogą zostać w tym urządzeniu.\n\nUsunąć mimo to resztę danych? Kopie usuniesz wtedy w ustawieniach przeglądarki: „Pliki cookie i dane witryn”.")) return; }
        S = null;
        localStorage.removeItem(KEY);
        OLD_KEYS.forEach(k => localStorage.removeItem(k));
        localStorage.removeItem(OLD_KEY + "-uszkodzone");
        location.reload();
      } }, "Usuń wszystkie dane z urządzenia")))
  ];
}

/* ---------- Start ---------- */
const VIEWS = {
  miesiac: { long: "Miesiąc", short: "Miesiąc", icon: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4", draw: drawMonth },
  wydatki: { long: "Wydatki bieżące", short: "Wydatki", icon: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6", draw: drawExpenses },
  oszczedzanie: { long: "Oszczędzanie", short: "Cele", icon: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8M12 12h.01", draw: drawSavings },
  tabela: { long: "Tabela roczna", short: "Tabela", icon: "M3 5h18v14H3zM3 10h18M9 5v14M15 5v14", draw: drawTable },
  podsumowanie: { long: "Podsumowanie", short: "Wyniki", icon: "M5 20V10M11 20V4M17 20v-8M21 20H2", draw: drawSummary },
  dlugi: { long: "Długi", short: "Długi", icon: "M3 6h18v12H3zM3 10h18M7 15h4", draw: drawDebts },
  domyslne: { long: "Kwoty domyślne", short: "Kwoty", icon: "M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6", draw: drawDefaults },
  kopia: { long: "Kopia zapasowa", short: "Kopia", icon: "M12 4v11M8 11l4 4 4-4M4 20h16", draw: drawBackup }
};
function start() {
  document.getElementById("add").replaceChildren(h("button", { className: "btn main", type: "button", onclick: () => { flush(); expenseForm(); } }, "+ Dodaj wydatek"));
  document.getElementById("nav").replaceChildren(...Object.entries(VIEWS).map(([k, v]) =>
    h("button", { type: "button", "data-v": k, onclick: () => { view = k; render(); } },
      svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d: v.icon })),
      h("span", { className: "long" }, v.long), h("span", { className: "short" }, v.short))));
  render();
}
// Danych nie trzeba ratować, wystarczy nowsza wersja programu: bez przycisków, które by je zastąpiły
function needUpdate(text) {
  document.getElementById("nav").replaceChildren();
  document.getElementById("add").replaceChildren();
  document.getElementById("main").replaceChildren(h("section", { className: "card" }, h("h1", null, "Budżet domowy"), h("p", null, text),
    h("div", { className: "btns" }, h("button", { className: "btn main", type: "button", onclick: () => location.reload() }, "Otwórz ponownie"))));
}
function welcome(problem, damaged) {
  document.getElementById("nav").replaceChildren();
  document.getElementById("add").replaceChildren();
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
  if (Budzet.VERSION !== 3) return needUpdate("Aplikacja właśnie się aktualizuje. Zamknij ją i otwórz ponownie. Twoje dane są bezpieczne.");
  let text = null, old = false;
  try {
    text = localStorage.getItem(KEY);
    for (const k of OLD_KEYS) if (!text) { text = localStorage.getItem(k); old = !!text; }
  }
  catch (e) { return welcome("Przeglądarka blokuje zapis danych. Wyłącz tryb prywatny i otwórz aplikację ponownie."); }
  if (text) {
    try { S = Budzet.normalize(JSON.parse(text)); }
    catch (e) {
      if (/nowszej wersji/.test(e.message)) return needUpdate(e.message);
      localStorage.setItem(OLD_KEY + "-uszkodzone", text);
      return welcome("Nie udało się odczytać zapisanych danych. Wczytaj ostatnią kopię zapasową.", text);
    }
    // Zniknął tylko nowy zapis: automatyczne kopie są nowsze niż dane z dawnej wersji
    if (old && ((await autoList()) || []).length) { S = null; return welcome(); }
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
document.addEventListener("visibilitychange", () => { if (document.hidden) leaving(); });
// Ta sama aplikacja otwarta w drugiej karcie: wczytaj zmiany zamiast je nadpisać
addEventListener("storage", e => {
  // Dane usunięte w drugiej karcie: ta nie może ich po cichu przywrócić
  if (S && !localText() && (e.key === KEY || e.key === null)) { clearTimeout(keepTimer); keepTimer = 0; S = null; return welcome(); }
  if (e.key !== KEY || !e.newValue) return;
  try { S = Budzet.normalize(JSON.parse(e.newValue)); } catch (x) { return; }
  document.querySelector("#nav button") ? render(true) : start();
});
let lastW = innerWidth;
addEventListener("resize", () => { if (S && view === "podsumowanie" && innerWidth !== lastW) render(true); lastW = innerWidth; });
if (location.protocol !== "file:" && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
boot();
})();
