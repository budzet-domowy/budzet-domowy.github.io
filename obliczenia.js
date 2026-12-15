"use strict";
// Dane i obliczenia (bez wyglądu). Kwoty prywatne NIE są zapisane w tym pliku.
const Budzet = (() => {
  const VERSION = 3; // wersja zapisu danych
  const MONTHS = [];
  for (const y of [2027, 2028]) for (let m = 1; m <= 12; m++) MONTHS.push(y + "-" + String(m).padStart(2, "0"));
  const GROUPS = [
    { id: "przychody", name: "Przychody" },
    { id: "mieszkanie", name: "Mieszkanie i rachunki" },
    { id: "zycie", name: "Codzienne życie" },
    { id: "raty", name: "Raty" }
  ];
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const round = n => Math.round(n * 100) / 100;

  // Kwota domyślna kategorii w danym miesiącu, po uwzględnieniu zasad z datami
  function defaultValue(c, m) {
    if (c.from && m < c.from) return 0;
    if (c.to && m > c.to) return 0;
    if (c.off.includes(Number(m.slice(5)))) return 0;
    let a = c.amount;
    for (const ch of c.changes) if (m >= ch.from) a = ch.amount;
    return a;
  }
  // Kwota, do której wraca „przywróć”: w zamkniętym miesiącu zamrożona w chwili zamknięcia
  function baseValue(s, c, m) {
    const mo = s.months[m];
    if (mo && mo.closed) return own(mo.snap, c.id) ? mo.snap[c.id] : 0;
    return defaultValue(c, m);
  }
  const isOver = (s, c, m) => !!s.months[m] && own(s.months[m].ov, c.id);
  // Plan: kwota wpisana ręcznie w tym miesiącu albo domyślna
  const plan = (s, c, m) => isOver(s, c, m) ? s.months[m].ov[c.id] : baseValue(s, c, m);

  /* Wydatki bieżące. Sumy liczone raz na komplet danych; każda zmiana listy je unieważnia. */
  const sums = new WeakMap();
  function sumsOf(s) {
    let t = sums.get(s);
    if (!t) {
      t = {};
      for (const e of s.expenses) {
        const x = t[e.date.slice(0, 7)] || (t[e.date.slice(0, 7)] = {});
        x[e.cat] = round((x[e.cat] || 0) + e.amount);
      }
      sums.set(s, t);
    }
    return t;
  }
  // Czy kategoria jest w tym miesiącu liczona z wydatków (w zamkniętym: tak jak w chwili zamknięcia)
  function tracked(s, c, m) {
    const mo = s.months[m];
    return c.group === "zycie" && (mo && mo.closed ? mo.live.includes(c.id) : c.track);
  }
  const spent = (s, c, m) => (sumsOf(s)[m] || {})[c.id] || 0;
  // Od pierwszego wydatku w miesiącu wszystkie takie kategorie pokazują prawdziwe sumy
  function started(s, m) {
    const x = sumsOf(s)[m];
    return !!x && s.categories.some(c => own(x, c.id) && tracked(s, c, m));
  }
  const fromExpenses = (s, c, m) => tracked(s, c, m) && started(s, m);
  const value = (s, c, m) => fromExpenses(s, c, m) ? spent(s, c, m) : plan(s, c, m);
  function putExpense(s, e) {
    const i = s.expenses.findIndex(x => x.id === e.id);
    if (i < 0) s.expenses.push(e); else s.expenses[i] = e;
    sums.delete(s);
  }
  function removeExpense(s, id) { s.expenses = s.expenses.filter(x => x.id !== id); sums.delete(s); }

  /* Oszczędzanie: wpłata ma kwotę dodatnią, wypłata ujemną */
  const balance = (s, g) => round(s.moves.reduce((a, x) => x.goal === g.id ? a + x.amount : a, g.start));
  const saved = (s, m) => round(s.moves.reduce((a, x) => x.date.startsWith(m) ? a + x.amount : a, 0));
  // Plan minus prawdziwe wydatki, tylko w miesiącach z wpisanymi wydatkami
  function savings(s) {
    return MONTHS.filter(m => started(s, m)).map(m => {
      const cats = s.categories.filter(c => tracked(s, c, m)).map(c => ({ c, diff: round(plan(s, c, m) - spent(s, c, m)) }));
      return { m, cats, sum: round(cats.reduce((a, x) => a + x.diff, 0)) };
    });
  }
  // Wynik budżetu, gdyby wprowadzić zaznaczone pomysły. Niczego nie zmienia w danych.
  function simulate(s, rows) {
    let cum = 0, negative = 0;
    for (const r of rows) {
      const extra = r.closed ? 0 : s.ideas.reduce((a, x) => x.on && (x.once ? r.m === x.from : r.m >= x.from) ? a + x.amount : a, 0);
      const left = round(r.left + extra);
      cum = round(cum + left);
      if (left < 0) negative++;
    }
    const open = rows.filter(r => !r.closed).length;
    return { total: cum, negative, need: cum < 0 && open ? Math.ceil(-cum / open) : 0 };
  }

  function month(s, m) {
    return s.months[m] || (s.months[m] = { ov: {}, note: "", closed: false, snap: {}, live: [] });
  }
  function setValue(s, c, m, v) {
    const mo = month(s, m);
    if (v === null || v === baseValue(s, c, m)) delete mo.ov[c.id];
    else mo.ov[c.id] = v;
  }
  function close(s, m) {
    const snap = {};
    for (const c of s.categories) snap[c.id] = defaultValue(c, m);
    const live = s.categories.filter(c => tracked(s, c, m)).map(c => c.id);
    Object.assign(month(s, m), { closed: true, snap, live });
  }
  // Po otwarciu kwoty zostają takie, jakie były: różnice od obecnych domyślnych stają się ręcznymi zmianami
  function reopen(s, m) {
    const was = s.categories.map(c => [c, plan(s, c, m), value(s, c, m)]);
    Object.assign(month(s, m), { closed: false, snap: {}, live: [] });
    for (const [c, p, v] of was) setValue(s, c, m, fromExpenses(s, c, m) ? p : v);
  }

  function calc(s) {
    const rows = [];
    let cum = 0;
    for (const m of MONTHS) {
      const sum = { przychody: 0, mieszkanie: 0, zycie: 0, raty: 0 };
      for (const c of s.categories) sum[c.group] += (c.minus ? -1 : 1) * value(s, c, m);
      for (const g in sum) sum[g] = round(sum[g]);
      const life = round(sum.mieszkanie + sum.zycie);
      const put = saved(s, m);
      const left = round(sum.przychody - life - sum.raty - put);
      cum = round(cum + left);
      const prev = rows[rows.length - 1];
      rows.push({ m, sum, life, saved: put, left, cum, diff: prev ? round(left - prev.left) : null, closed: !!(s.months[m] && s.months[m].closed) });
    }
    const worst = Math.min(...rows.map(r => r.left));
    const open = rows.filter(r => !r.closed).length;
    return {
      rows, total: cum, worst, worstMonths: rows.filter(r => r.left === worst).map(r => r.m),
      negative: rows.filter(r => r.left < 0).length, open,
      need: cum < 0 && open ? Math.ceil(-cum / open) : 0
    };
  }

  function debts(s) {
    const list = [];
    for (const c of s.categories) {
      if (c.group !== "raty" || c.minus) continue;
      const byPlan = c.debt === null;
      if (byPlan && !c.to) continue;
      let paid = 0, planned = 0;
      for (const m of MONTHS) {
        const v = value(s, c, m);
        if (s.months[m] && s.months[m].closed) paid += v; else planned += v;
      }
      const start = byPlan ? round(paid + planned) : c.debt;
      const next = MONTHS.find(m => !(s.months[m] && s.months[m].closed));
      list.push({ c, byPlan, start, paid: round(paid), planned: round(planned), left: Math.max(0, round(start - paid)), rate: next ? value(s, c, next) : 0 });
    }
    return list;
  }

  // Rozkłada resztę długu na raty od pierwszego otwartego miesiąca; ostatnia rata wyrównuje
  function replan(s, c) {
    const d = debts(s).find(x => x.c === c);
    const months = MONTHS.filter(m => !(s.months[m] && s.months[m].closed) && m >= c.from);
    if (!d || !months.length || (!c.amount && d.left)) return;
    if (d.byPlan) c.debt = d.start;
    c.changes = [];
    let rem = d.left;
    if (!rem) {
      const i = MONTHS.indexOf(months[0]);
      if (i) { c.to = MONTHS[i - 1]; if (c.from > c.to) c.from = ""; } else c.amount = 0;
      return;
    }
    c.to = "";
    for (const m of months) {
      const over = isOver(s, c, m), v = over ? s.months[m].ov[c.id] : defaultValue(c, m);
      if (v >= rem) {
        c.to = m;
        if (!over && v > rem) c.changes = [{ from: m, amount: rem }];
        return;
      }
      rem = round(rem - v);
    }
  }

  // Dane z wersji 1 nie mają przełącznika „liczona z wydatków”: stałe kwoty i wpisy jednorazowe zostają bez zmian
  const defaultTrack = c => c.group === "zycie" && !(c.from && c.from === c.to) &&
    !["komunikacja", "kieszonkowe", "skladki"].includes(c.id) && !/^\s*(komunikacja|kieszonkowe|zwrot)/i.test(c.name);
  const isDate = t => {
    if (typeof t !== "string" || !/^\d{4}-\d\d-\d\d$/.test(t)) return false;
    const x = new Date(t + "T00:00:00Z");
    return !isNaN(x) && x.toISOString().slice(0, 10) === t;
  };

  // Sprawdza i porządkuje dane z pliku lub pamięci; błędny plik zgłasza wyjątkiem.
  // Starsze dane (bez wydatków albo bez oszczędności) uzupełnia do bieżącej wersji.
  function normalize(d) {
    if (!d || d.app !== "budzet-domowy" || !Array.isArray(d.categories)) throw new Error("To nie jest kopia z tej aplikacji.");
    if (d.v > VERSION) throw new Error("Te dane pochodzą z nowszej wersji aplikacji. Zamknij ją i otwórz ponownie, żeby się zaktualizowała.");
    const num = v => typeof v === "number" && isFinite(v) && v >= 0;
    const mon = v => MONTHS.includes(v) ? v : "";
    const ids = new Set();
    const categories = d.categories.map(c => {
      if (!c || typeof c.id !== "string" || !/^[a-z0-9-]+$/i.test(c.id) || ids.has(c.id) ||
          !GROUPS.some(g => g.id === c.group) || typeof c.name !== "string" || !num(c.amount))
        throw new Error("Plik jest uszkodzony (błędna kategoria).");
      ids.add(c.id);
      const changes = (Array.isArray(c.changes) ? c.changes : []).filter(x => x && mon(x.from) && num(x.amount))
        .map(x => ({ from: x.from, amount: x.amount })).sort((a, b) => a.from < b.from ? -1 : 1);
      return {
        id: c.id, group: c.group, name: c.name, amount: c.amount, est: !!c.est, minus: !!c.minus,
        hint: typeof c.hint === "string" ? c.hint : "", from: mon(c.from), to: mon(c.to),
        off: (Array.isArray(c.off) ? c.off : []).filter(x => Number.isInteger(x) && x >= 1 && x <= 12),
        changes, debt: num(c.debt) ? c.debt : null,
        track: typeof c.track === "boolean" ? c.track && c.group === "zycie" : defaultTrack(c)
      };
    });
    const pick = o => {
      const r = {};
      for (const k in o || {}) if (ids.has(k) && num(o[k])) r[k] = o[k];
      return r;
    };
    const months = {};
    for (const m of MONTHS) {
      const x = d.months && d.months[m];
      if (x) months[m] = { ov: pick(x.ov), note: typeof x.note === "string" ? x.note : "", closed: !!x.closed, snap: pick(x.snap),
        live: (Array.isArray(x.live) ? x.live : []).filter(id => ids.has(id)) };
    }
    const eids = new Set();
    const expenses = (Array.isArray(d.expenses) ? d.expenses : []).map(e => {
      if (!e || typeof e.id !== "string" || eids.has(e.id) || !isDate(e.date) || !num(e.amount) || !ids.has(e.cat))
        throw new Error("Plik jest uszkodzony (błędny wydatek).");
      eids.add(e.id);
      return { id: e.id, date: e.date, amount: round(e.amount), cat: e.cat, note: typeof e.note === "string" ? e.note : "" };
    });
    const list = (x, what, make) => {
      const seen = new Set();
      return (Array.isArray(x) ? x : []).map(e => {
        const r = e && typeof e.id === "string" && !seen.has(e.id) && make(e);
        if (!r) throw new Error("Plik jest uszkodzony (" + what + ").");
        seen.add(e.id);
        return { id: e.id, ...r };
      });
    };
    const text = t => typeof t === "string" ? t : "";
    const goals = list(d.goals, "błędny cel oszczędzania", e => text(e.name) && num(e.target) &&
      { name: e.name, target: e.target, start: num(e.start) ? e.start : 0, by: mon(e.by), done: !!e.done });
    const moves = list(d.moves, "błędna wpłata", e => goals.some(g => g.id === e.goal) && isDate(e.date) && typeof e.amount === "number" && isFinite(e.amount) &&
      { goal: e.goal, date: e.date, amount: round(e.amount), note: text(e.note) });
    const ideas = list(d.ideas, "błędny pomysł", e => text(e.name) && num(e.amount) && mon(e.from) &&
      { name: e.name, amount: e.amount, from: e.from, once: !!e.once, on: !!e.on });
    const hidden = {}; // ukryte podpowiedzi: id i dzień, do którego mają być ukryte
    for (const k in d.hidden || {}) if (isDate(d.hidden[k])) hidden[k] = d.hidden[k];
    return { app: "budzet-domowy", v: VERSION, hidden, categories, months, expenses, goals, moves, ideas, saved: num(d.saved) ? d.saved : 0, lastBackup: typeof d.lastBackup === "string" ? d.lastBackup : "" };
  }

  // Pusty szablon dla urządzenia bez Twoich danych
  function template() {
    const t = {
      przychody: ["Pensja", "Inne wpływy"], mieszkanie: ["Najem", "Czynsz", "Prąd", "Telefon i internet"],
      zycie: ["Jedzenie", "Chemia i kosmetyki", "Ubrania i buty", "Inne"], raty: ["Inne raty"]
    };
    const categories = [];
    for (const g in t) t[g].forEach((name, i) => categories.push({ id: g + "-" + i, group: g, name, amount: 0 }));
    return normalize({ app: "budzet-domowy", categories, months: {} });
  }
  return { VERSION, MONTHS, GROUPS, defaultValue, baseValue, isOver, plan, value, tracked, spent, started, fromExpenses, putExpense, removeExpense, isDate, balance, saved, savings, simulate, month, setValue, close, reopen, calc, debts, replan, normalize, template };
})();
