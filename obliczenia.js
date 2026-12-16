"use strict";
// Dane i obliczenia (bez wyglądu). Kwoty prywatne NIE są zapisane w tym pliku.
const Budzet = (() => {
  const VERSION = 5; // wersja zapisu danych
  // Daty bez limitu: sto lat od startu budżetu, więc mieści się każdy kredyt
  const MONTHS = [], YEARS = [];
  for (let y = 2027; y < 2127; y++) { YEARS.push(String(y)); for (let m = 1; m <= 12; m++) MONTHS.push(y + "-" + String(m).padStart(2, "0")); }
  const LAST = MONTHS[MONTHS.length - 1], KNOWN = new Map(MONTHS.map((m, i) => [m, i]));
  // Prognozy („wynik na koniec…”) sięgają końca przyszłego roku, ale nie krócej niż do grudnia 2028
  const planEnd = () => Math.min(2126, Math.max(2028, new Date().getFullYear() + 1)) + "-12";
  // Dalsze miesiące liczą się dopiero, gdy ktoś je otworzy. true: trzeba policzyć od nowa.
  let far = "";
  function reach(m) { if (!KNOWN.has(m) || m <= far) return false; far = m.slice(0, 4) + "-12"; return true; }
  // Ostatni liczony miesiąc: prognoza, otwarte miesiące i wszystko, co już wpisano
  function lastRow(s, to) {
    let a = planEnd();
    const see = m => { if (m > a && KNOWN.has(m)) a = m; };
    see(to === undefined ? far : to);
    for (const m in s.months) see(m);
    for (const m in s.openings) see(m);
    for (const l of [s.expenses, s.incomes, s.moves]) for (const e of l) if (e.date > a) see(e.date.slice(0, 7));
    return KNOWN.get(a.slice(0, 4) + "-12");
  }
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

  /* Przychody wpisywane na bieżąco. Wpłata „z planu” zalicza się do planowanej kwoty (np. pensja w dwóch ratach),
     a „dodatkowa” zawsze się do niej dolicza. W kategorii bez planu wszystkie wpłaty po prostu się sumują. */
  const inSums = new WeakMap();
  const NONE = { part: 0, extra: 0, all: 0, n: 0 };
  function income(s, c, m) {
    let t = inSums.get(s);
    if (!t) {
      t = {};
      for (const e of s.incomes) {
        const k = e.date.slice(0, 7) + " " + e.cat, x = t[k] || (t[k] = { ...NONE });
        x[e.extra ? "extra" : "part"] = round(x[e.extra ? "extra" : "part"] + e.amount);
        x.all = round(x.all + e.amount); x.n++;
      }
      inSums.set(s, t);
    }
    return t[m + " " + c.id] || NONE;
  }
  const fromIncomes = (s, c, m) => c.group === "przychody" && income(s, c, m).n > 0;
  function value(s, c, m) {
    if (fromExpenses(s, c, m)) return spent(s, c, m);
    if (!fromIncomes(s, c, m)) return plan(s, c, m);
    const x = income(s, c, m);
    return round(Math.max(plan(s, c, m), x.part) + x.extra);
  }
  function putIncome(s, e) {
    const i = s.incomes.findIndex(x => x.id === e.id);
    if (i < 0) s.incomes.push(e); else s.incomes[i] = e;
    inSums.delete(s);
  }
  function removeIncome(s, id) { s.incomes = s.incomes.filter(x => x.id !== id); inSums.delete(s); }
  // Po bezpośredniej zmianie list trzeba policzyć sumy od nowa
  function touch(s) { sums.delete(s); inSums.delete(s); }

  /* Stan początkowy: wpisany dla miesiąca albo przeniesiony z końca poprzedniego */
  const hasOpening = s => Object.keys(s.openings).length > 0;
  const openAt = (s, m, before) => own(s.openings, m) ? s.openings[m] : before;
  // Ile miesięcznie brakuje do zera. Liczą się tylko miesiące po ostatnim wpisanym stanie.
  function needOf(s, rows, cum) {
    const last = Object.keys(s.openings).sort().pop() || "";
    const open = rows.filter(r => !r.closed && r.m >= last && r.m <= planEnd()).length;
    return cum < 0 && open ? Math.ceil(-cum / open) : 0;
  }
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
    for (const r of rows.filter(r => r.m <= planEnd())) {
      const extra = r.closed ? 0 : s.ideas.reduce((a, x) => x.on && (x.once ? r.m === x.from : r.m >= x.from) ? a + x.amount : a, 0);
      const left = round(r.left + extra);
      cum = round(openAt(s, r.m, cum) + left);
      if (left < 0) negative++;
    }
    return { total: cum, negative, need: needOf(s, rows, cum) };
  }

  function month(s, m) {
    return s.months[m] || (s.months[m] = { ov: {}, note: "", closed: false, snap: {}, live: [], paid: [] });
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
    for (const [c, p, v] of was) if ((c.extras || []).some(x => x.m === m)) month(s, m).ov[c.id] = v;
    else setValue(s, c, m, fromExpenses(s, c, m) || fromIncomes(s, c, m) ? p : v);
  }

  // to: tabela do pliku ma stały zakres, niezależny od tego, które lata ktoś wcześniej oglądał
  function calc(s, to) {
    const rows = [], end = planEnd();
    let cum = 0, total = 0;
    for (const m of MONTHS.slice(0, lastRow(s, to) + 1)) {
      const sum = { przychody: 0, mieszkanie: 0, zycie: 0, raty: 0 };
      for (const c of s.categories) sum[c.group] += (c.minus ? -1 : 1) * value(s, c, m);
      for (const g in sum) sum[g] = round(sum[g]);
      const life = round(sum.mieszkanie + sum.zycie);
      const put = saved(s, m);
      const left = round(sum.przychody - life - sum.raty - put);
      const start = openAt(s, m, cum);
      cum = round(start + left);
      if (m <= end) total = cum;
      const prev = rows[rows.length - 1];
      rows.push({ m, sum, life, saved: put, left, start, cum, diff: prev ? round(left - prev.left) : null, closed: !!(s.months[m] && s.months[m].closed) });
    }
    const near = rows.filter(r => r.m <= end), worst = Math.min(...near.map(r => r.left));
    const open = near.filter(r => !r.closed).length;
    return {
      rows, end, total, worst, worstMonths: near.filter(r => r.left === worst).map(r => r.m),
      negative: near.filter(r => r.left < 0).length, open,
      need: needOf(s, near, total)
    };
  }

  function debts(s) {
    const list = [];
    for (const c of s.categories) {
      if (c.group !== "raty" || c.minus || (c.gone && c.gone === c.to)) continue; // gone: zdjęta z Długów razem z ratami
      const byPlan = c.debt === null;
      if (byPlan && !c.to) continue;
      let paid = 0, planned = 0;
      for (const m of MONTHS) {
        if (c.to && m > c.to && !s.months[m]) continue;
        const v = value(s, c, m);
        if (s.months[m] && s.months[m].closed) paid += v; else planned += v;
      }
      const start = byPlan ? round(paid + planned) : c.debt;
      // Rata obowiązująca teraz; gdy teraz jej nie ma, najbliższa. Jednorazowe zmiany kwoty się tu nie liczą.
      const t = new Date(), now = t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0"), open = MONTHS.filter(m => !(s.months[m] && s.months[m].closed));
      const next = open.find(m => m >= now && defaultValue(c, m) > 0) || open.find(m => defaultValue(c, m) > 0), only = open.find(m => value(s, c, m) > 0 && !extras(s, c).some(x => x.m === m)); // nadpłata to nie rata
      list.push({ c, byPlan, start, paid: round(paid), planned: round(planned), left: Math.max(0, round(start - paid)), rate: next ? defaultValue(c, next) : only ? value(s, c, only) : 0 });
    }
    return list;
  }

  // Rozkłada resztę długu na raty od pierwszego otwartego miesiąca; ostatnia rata wyrównuje
  // keep: zmiany wysokości raty zostają, dopasowuje się tylko koniec
  // exact: ręcznie wpisane kwoty ponad dług też znikają, żeby raty dały dokładnie tyle, ile zostało
  function replan(s, c, keep, exact) {
    const d = debts(s).find(x => x.c === c);
    const shut = m => !!(s.months[m] && s.months[m].closed);
    const months = MONTHS.filter(m => !shut(m) && (m >= c.from || isOver(s, c, m))); // także kwoty wpisane ręcznie przed początkiem raty
    if (!d || !months.length || (d.left && !c.amount && !(keep && c.changes.some(x => x.amount > 0)))) return;
    if (d.byPlan) c.debt = d.start;
    if (!keep) c.changes = [];
    else c.changes = c.changes.filter(x => !x.last); // dawne wyrównanie ostatniej raty liczy się od nowa
    c.was = c.end = ""; // od teraz koniec policzony, nie wpisany z umowy
    c.before = null;
    let rem = d.left;
    const clear = end => { if (exact) for (const m of months) if (m > end && isOver(s, c, m)) delete s.months[m].ov[c.id];
      if (exact && c.extras) c.extras = c.extras.filter(x => x.m <= end || shut(x.m)); };
    if (!rem) {
      clear("");
      const i = MONTHS.indexOf(months[0]);
      if (i && shut(MONTHS[i - 1])) { c.to = MONTHS[i - 1]; if (c.from > c.to) c.from = ""; } else { c.amount = 0; c.changes = []; }
      return;
    }
    c.to = "";
    for (const m of months) {
      const over = isOver(s, c, m), v = over ? s.months[m].ov[c.id] : defaultValue(c, m);
      if (v >= rem) {
        c.to = m;
        if (c.from > m) c.from = m;
        clear(m);
        if (over && v > rem && exact) {
          s.months[m].ov[c.id] = rem;
          for (const x of extras(s, c)) if (x.m === m) x.amount = Math.min(x.amount, rem);
        }
        if (!over && v > rem) c.changes = [...c.changes.filter(x => x.from < m), { from: m, amount: rem, last: true }]; // last: wyrównanie ostatniej raty, nie zmiana wpisana przez użytkowniczkę
        return;
      }
      rem = round(rem - v);
    }
  }

  // Kredyt od pierwszego otwartego miesiąca do wybranego: ile zostanie wtedy do spłaty.
  // Odsetki wynikają z rat i końca wpisanego z umowy: szukam oprocentowania, przy którym raty spłacają dokładnie cały dług.
  function loan(s, c, m) {
    const d = debts(s).find(x => x.c === c), open = MONTHS.filter(x => !(s.months[x] && s.months[x].closed));
    const pays = open.map(x => [x, value(s, c, x)]).filter(([x, v]) => v || x <= (c.to || LAST));
    const interest = !!c.end && c.end === c.to && !c.was && !d.byPlan && d.planned > d.left + .004;
    let i = 0;
    if (interest) {
      let a = 0, b = .1;
      for (let k = 0; k < 60; k++) {
        i = (a + b) / 2;
        let x = 0; // dzisiejsza wartość wszystkich rat
        for (let j = pays.length - 1; j >= 0; j--) x = (x + pays[j][1]) / (1 + i);
        if (x > d.left) a = i; else b = i;
      }
    }
    let left = d.left;
    for (const [x, v] of pays) if (x < m) left = Math.max(0, left * (1 + i) - v);
    const pay = value(s, c, m), rest = Math.max(0, round(left * (1 + i) - pay));
    const had = round(extras(s, c).reduce((a, x) => x.m === m ? a + x.amount : a, 0)); // nadpłaty już wpisane w tym miesiącu
    return { d, i, interest, left: round(left), had, due: Math.max(0, round(left - had)), pay, rest, later: pays.filter(([x, v]) => x > m && v > 0) };
  }
  // Rata bez wyrównania na końcu i bez miesięcy wyłączonych
  const rateAt = (c, m) => c.changes.reduce((a, x) => !x.last && x.from <= m ? x.amount : a, c.amount);
  // Podpowiedź po nadpłacie: nowa rata przy tym samym końcu albo nowy koniec przy tej samej racie
  function afterExtra(s, c, m, amount) {
    const L = loan(s, c, m), old = rateAt(c, MONTHS[KNOWN.get(m) + 1] || m);
    const rate = L.rest ? Math.ceil(old * Math.max(0, L.rest - amount) / L.rest * 100 - 1e-6) / 100 : 0;
    let left = Math.max(0, L.rest - amount), end = m, spare = 0;
    for (const [x, v] of L.later) {
      if (left <= .005) break;
      left = left * (1 + L.i) - v; end = x;
      if (left < 0) spare = round(-left); // o tyle mniejsza będzie ostatnia rata
    }
    return { ...L, old, rate, end, spare };
  }
  const RULES = ["amount", "changes", "from", "to", "end", "was", "debt"];
  // Nadpłata (how: "krotszy" okres albo "nizsza" rata) lub spłata całości ("calosc") w wybranym otwartym miesiącu
  function overpay(s, c, { m, amount, how, rate, end }) {
    const A = afterExtra(s, c, m, amount), shut = x => !!(s.months[x] && s.months[x].closed), before = { ov: {} };
    for (const k of RULES) before[k] = k === "changes" ? c.changes.map(x => ({ ...x })) : c[k];
    for (const x in s.months) if (!shut(x) && isOver(s, c, x)) before.ov[x] = s.months[x].ov[c.id];
    const cut = after => { for (const x in s.months) if (x > after && !shut(x)) delete s.months[x].ov[c.id]; };
    if (c.debt === null) c.debt = A.d.start;
    c.before = null;
    if (how === "calosc") {
      cut(m);
      if (!c.was && (!c.to || c.to > m)) {
        c.to = c.end = m;
        if (c.from > m) c.from = m;
        c.changes = c.changes.filter(x => !x.last && x.from <= m);
      }
      month(s, m).ov[c.id] = round(amount + A.had);
      // Bank chce mniej, niż wynika z rachunku: dług zmniejsza się do tego, co naprawdę zapłacisz
      const d = debts(s).find(x => x.c === c);
      if (d.planned < d.left) c.debt = round(d.paid + d.planned);
    } else {
      month(s, m).ov[c.id] = round(A.pay + amount);
      if (A.later.length && how === "nizsza") {
        const next = MONTHS[KNOWN.get(m) + 1], now = rate || A.rate, k = A.old ? now / A.old : 1;
        if (!A.interest) c.changes = c.changes.filter(x => !x.last); // przy odsetkach niepełna ostatnia rata zmniejsza się razem z pozostałymi
        c.changes = [...c.changes.filter(x => x.from <= m), { from: next, amount: now, last: false },
          ...c.changes.filter(x => x.from > next).map(x => ({ ...x, amount: round(x.amount * k) }))];
        const to = before.to;
        if (!A.interest) replan(s, c, true, true);
        if (!A.interest && to && c.to > to && now === A.rate) { // koniec bez zmian: resztka z dodatkowego miesiąca dochodzi do ostatniej raty
          c.to = to;
          cut(to);
          c.changes = c.changes.filter(x => !x.last && x.from <= to);
          const d = debts(s).find(x => x.c === c), miss = round(d.left - d.planned);
          if (isOver(s, c, to)) setValue(s, c, to, round(value(s, c, to) + miss));
          else c.changes = [...c.changes.filter(x => x.from < to), { from: to, amount: round(value(s, c, to) + miss), last: true }];
        }
      } else if (A.later.length) {
        const own = c.end;
        if (A.interest) {
          c.to = c.end = end || A.end;
          c.changes = c.changes.filter(x => !x.last && x.from <= c.to);
          cut(c.to);
          if (c.to === A.end && A.spare && !isOver(s, c, c.to)) c.changes = [...c.changes.filter(x => x.from < c.to), { from: c.to, amount: round(value(s, c, c.to) - A.spare), last: true }];
        } else {
          replan(s, c, true, true);
          if (own && (!c.to || c.to > own)) { c.to = c.end = own; c.changes = c.changes.filter(x => !x.last); }
        }
      }
    }
    c.extras = [...(c.extras || []), { m, amount, all: how === "calosc", debt: c.debt, before }];
  }
  // Nadpłaty, które są w budżecie
  const extras = (s, c) => (c.extras || []).filter(x => isOver(s, c, x.m) || !!(s.months[x.m] && s.months[x.m].closed));
  // Ile w tej kwocie jest ponad zwykłą ratę
  const extraAt = (s, c, m) => extras(s, c).some(x => x.m === m) ? Math.max(0, round(value(s, c, m) - baseValue(s, c, m))) : 0;
  // Bank policzył inną kwotę całkowitej spłaty niż wpisana: v to cała kwota tego miesiąca
  function fixPayoff(s, c, m, v) {
    const x = extras(s, c).find(x => x.m === m && x.all), rest = extras(s, c).reduce((a, y) => y !== x && y.m === m ? a + y.amount : a, 0);
    if (!x || v <= rest) return false;
    if (c.debt === x.debt && x.before && x.before.debt !== null) c.debt = x.before.debt;
    month(s, m).ov[c.id] = v;
    x.amount = round(v - rest);
    const d = debts(s).find(x => x.c === c);
    if (d.planned < d.left) c.debt = round(d.paid + d.planned);
    x.debt = c.debt;
    return true;
  }
  // Usuwa ostatnią nadpłatę: raty wracają do stanu sprzed niej
  function undoExtra(s, c) {
    const x = extras(s, c).pop();
    if (!x || !x.before || (s.months[x.m] && s.months[x.m].closed)) return false;
    const { ov, debt, ...rules } = x.before, same = c.debt === x.debt;
    Object.assign(c, rules, { changes: rules.changes.map(y => ({ ...y })) });
    if (same) c.debt = debt;
    for (const y of MONTHS) if (!(s.months[y] && s.months[y].closed)) {
      if (Object.prototype.hasOwnProperty.call(ov, y)) month(s, y).ov[c.id] = ov[y];
      else if (s.months[y]) delete s.months[y].ov[c.id];
    }
    c.extras = c.extras.slice(0, c.extras.indexOf(x));
    if (!same) refit(s, c); // dług wpisany w międzyczasie zostaje
    return true;
  }

  // Dane z wersji 1 nie mają przełącznika „liczona z wydatków”: stałe kwoty i wpisy jednorazowe zostają bez zmian
  const defaultTrack = c => c.group === "zycie" && !(c.from && c.from === c.to) &&
    !["komunikacja", "kieszonkowe", "skladki"].includes(c.id) && !/^\s*(komunikacja|kieszonkowe|zwrot)/i.test(c.name);
  const isDate = t => {
    if (typeof t !== "string" || !/^\d{4}-\d\d-\d\d$/.test(t)) return false;
    const x = new Date(t + "T00:00:00Z");
    return !isNaN(x) && x.toISOString().slice(0, 10) === t;
  };

  // Dług wpisany jako 0 zł: raty znikają, ale ich zasady zostają zapamiętane na wypadek pomyłki
  const RATES = ["amount", "changes", "from", "to", "end"];
  function payOff(s, c) {
    const before = c.before || { ...Object.fromEntries(RATES.map(k => [k, c[k]])), extras: c.extras || [], ov: {} };
    if (!c.before) for (const m in s.months) if (!s.months[m].closed && isOver(s, c, m)) before.ov[m] = s.months[m].ov[c.id];
    replan(s, c, true, true);
    c.before = before;
  }
  // Nowa kwota długu albo raty: koniec wpisany z umowy zostaje, policzony liczy się od nowa
  function refit(s, c) {
    const d = debts(s).find(x => x.c === c), own = () => c.changes.some(x => !x.last);
    if (!d || !d.left || c.was) return;
    const back = !!c.before;
    if (back) {
      const { ov, ...rules } = c.before;
      Object.assign(c, rules);
      c.before = null;
      for (const m in ov || {}) if (!(s.months[m] && s.months[m].closed)) month(s, m).ov[c.id] = ov[m];
      c.extras = (c.extras || []).filter(x => (s.months[x.m] && s.months[x.m].closed) || isOver(s, c, x.m));
    }
    const open = MONTHS.find(m => !(s.months[m] && s.months[m].closed));
    if (c.end && c.end >= open) { c.to = c.end; c.changes = c.changes.filter(x => !x.last); return; }
    replan(s, c, own());
  }

  // Sprawdza i porządkuje dane z pliku lub pamięci; błędny plik zgłasza wyjątkiem.
  // Starsze dane (bez wydatków albo bez oszczędności) uzupełnia do bieżącej wersji.
  function normalize(d) {
    if (!d || d.app !== "budzet-domowy" || !Array.isArray(d.categories)) throw new Error("To nie jest kopia z tej aplikacji.");
    if (d.v > VERSION) throw new Error("Te dane pochodzą z nowszej wersji aplikacji. Zamknij ją i otwórz ponownie, żeby się zaktualizowała.");
    const num = v => typeof v === "number" && isFinite(v) && v >= 0;
    const mon = v => KNOWN.has(v) ? v : "";
    const ids = new Set();
    const list0 = x => (Array.isArray(x) ? x : []).filter(x => x && mon(x.from) && num(x.amount))
      .map(x => ({ from: x.from, amount: x.amount, last: x.last })).sort((a, b) => a.from < b.from ? -1 : 1);
    const readOv = o => { const ov = {}; for (const k in o || {}) if (mon(k) && num(o[k])) ov[k] = o[k]; return ov; };
    const readExtras = l => (Array.isArray(l) ? l : []).filter(x => x && mon(x.m) && num(x.amount)).map(x => {
      const y = x.before;
      return { m: x.m, amount: x.amount, all: !!x.all, debt: num(x.debt) ? x.debt : null, before: y && num(y.amount) ? { amount: y.amount, changes: list0(y.changes).map(z => ({ ...z, last: !!z.last })),
        from: mon(y.from), to: mon(y.to), end: mon(y.end), was: mon(y.was), debt: num(y.debt) ? y.debt : null, ov: readOv(y.ov) } : null };
    });
    const categories = d.categories.map(c => {
      if (!c || typeof c.id !== "string" || !/^[a-z0-9-]+$/i.test(c.id) || ids.has(c.id) ||
          !GROUPS.some(g => g.id === c.group) || typeof c.name !== "string" || !num(c.amount))
        throw new Error("Plik jest uszkodzony (błędna kategoria).");
      ids.add(c.id);
      const changes = list0(c.changes), b = c.before;
      // Dane sprzed wersji 14 nie mają znacznika: wyrównanie to niższa kwota dokładnie w ostatnim miesiącu raty
      changes.forEach((x, i) => {
        if (typeof x.last !== "boolean") x.last = c.group === "raty" && num(c.debt) && x.from === (mon(c.was) || mon(c.to)) && x.amount < (i ? changes[i - 1].amount : c.amount);
      });
      return {
        id: c.id, group: c.group, name: c.name, amount: c.amount, gone: mon(c.gone), was: mon(c.was), est: !!c.est, minus: !!c.minus,
        hint: typeof c.hint === "string" ? c.hint : "", from: mon(c.from), to: mon(c.to),
        end: mon(c.end), // ostatnia rata wpisana przez użytkowniczkę, np. z umowy; "" = policzona
        before: b && num(b.amount) ? { amount: b.amount, changes: list0(b.changes).map(x => ({ ...x, last: !!x.last })), from: mon(b.from), to: mon(b.to), end: mon(b.end), extras: readExtras(b.extras), ov: readOv(b.ov) } : null,
        off: (Array.isArray(c.off) ? c.off : []).filter(x => Number.isInteger(x) && x >= 1 && x <= 12),
        changes, debt: num(c.debt) ? c.debt : null,
        extras: readExtras(c.extras), day: Number.isInteger(c.day) && c.day >= 1 && c.day <= 31 ? c.day : 0,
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
        live: (Array.isArray(x.live) ? x.live : []).filter(id => ids.has(id)),
        paid: (Array.isArray(x.paid) ? x.paid : []).filter((id, i, a) => ids.has(id) && a.indexOf(id) === i) };
    }
    const eids = new Set();
    const expenses = (Array.isArray(d.expenses) ? d.expenses : []).map(e => {
      if (!e || typeof e.id !== "string" || eids.has(e.id) || !isDate(e.date) || !num(e.amount) || !ids.has(e.cat))
        throw new Error("Plik jest uszkodzony (błędny wydatek).");
      eids.add(e.id);
      return { id: e.id, date: e.date, amount: round(e.amount), cat: e.cat, note: typeof e.note === "string" ? e.note : "" };
    });
    const incomes = (Array.isArray(d.incomes) ? d.incomes : []).map(e => {
      if (!e || typeof e.id !== "string" || eids.has(e.id) || !isDate(e.date) || !num(e.amount) || !categories.some(c => c.id === e.cat && c.group === "przychody"))
        throw new Error("Plik jest uszkodzony (błędny przychód).");
      eids.add(e.id);
      return { id: e.id, date: e.date, amount: round(e.amount), cat: e.cat, note: typeof e.note === "string" ? e.note : "", extra: !!e.extra };
    });
    // Przychód dodany wcześniej „tylko w jednym miesiącu” staje się wpłatą w swojej kategorii, żeby kolejne się z nim sumowały
    if (!(d.v >= 4)) for (const c of categories) {
      const mo = months[c.from];
      if (c.group !== "przychody" || c.minus || !c.from || c.from !== c.to || !c.amount || c.changes.length || c.off.length || (mo && (mo.closed || own(mo.ov, c.id)))) continue;
      incomes.push({ id: "p-" + c.id, date: c.from + "-01", amount: round(c.amount), cat: c.id, note: "", extra: false });
      Object.assign(c, { amount: 0, from: "", to: "", est: false });
    }
    const openings = {};
    for (const m of MONTHS) if (d.openings && typeof d.openings[m] === "number" && isFinite(d.openings[m])) openings[m] = round(d.openings[m]);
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
    const out = { app: "budzet-domowy", v: VERSION, hidden, categories, months, expenses, incomes, openings, goals, moves, ideas, saved: num(d.saved) ? d.saved : 0, lastBackup: typeof d.lastBackup === "string" ? d.lastBackup : "" };
    for (const c of categories) c.extras = extras(out, c); // nadpłata bez kwoty w miesiącu nie ma czego opisywać
    // Do wersji 4 budżet kończył się w grudniu 2028. Raty, które się w nim nie mieściły, dostają prawdziwy koniec; kwoty do 2028 zostają.
    if (!(d.v >= 5)) for (const c of categories) {
      if (c.was === "2028-12") c.was = LAST;
      if (c.group !== "raty" || c.minus || c.debt === null || c.was) continue;
      const x = debts(out).find(x => x.c === c);
      // Koniec dalej, niż wychodzi z długu, albo bez raty: ktoś go wpisał, więc zostaje
      if (c.to) { if (x && x.left && (x.planned > x.left + .004 || !x.planned) && !c.changes.some(y => y.last)) c.end = c.to; continue; }
      const near = MONTHS.slice(0, 24).filter(m => !(months[m] && months[m].closed)).reduce((a, m) => a + value(out, c, m), 0);
      if (x && x.left && near <= x.left + .004) replan(out, c, true);
    }
    return out;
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
  return { VERSION, MONTHS, YEARS, LAST, planEnd, reach, GROUPS, defaultValue, baseValue, isOver, plan, value, tracked, spent, started, fromExpenses, putExpense, removeExpense, income, fromIncomes, putIncome, removeIncome, touch, hasOpening, openAt, needOf, isDate, balance, saved, savings, simulate, month, setValue, close, reopen, calc, debts, replan, payOff, refit, loan, afterExtra, overpay, extras, undoExtra, extraAt, fixPayoff, normalize, template };
})();
