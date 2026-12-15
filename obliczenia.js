"use strict";
// Dane i obliczenia (bez wyglądu). Kwoty prywatne NIE są zapisane w tym pliku.
const Budzet = (() => {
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
  const value = (s, c, m) => isOver(s, c, m) ? s.months[m].ov[c.id] : baseValue(s, c, m);

  function month(s, m) {
    return s.months[m] || (s.months[m] = { ov: {}, note: "", closed: false, snap: {} });
  }
  function setValue(s, c, m, v) {
    const mo = month(s, m);
    if (v === null || v === baseValue(s, c, m)) delete mo.ov[c.id];
    else mo.ov[c.id] = v;
  }
  function close(s, m) {
    const snap = {};
    for (const c of s.categories) snap[c.id] = defaultValue(c, m);
    Object.assign(month(s, m), { closed: true, snap });
  }
  function reopen(s, m) { Object.assign(month(s, m), { closed: false, snap: {} }); }

  function calc(s) {
    const rows = [];
    let cum = 0;
    for (const m of MONTHS) {
      const sum = { przychody: 0, mieszkanie: 0, zycie: 0, raty: 0 };
      for (const c of s.categories) sum[c.group] += (c.minus ? -1 : 1) * value(s, c, m);
      for (const g in sum) sum[g] = round(sum[g]);
      const life = round(sum.mieszkanie + sum.zycie);
      const left = round(sum.przychody - life - sum.raty);
      cum = round(cum + left);
      const prev = rows[rows.length - 1];
      rows.push({ m, sum, life, left, cum, diff: prev ? round(left - prev.left) : null, closed: !!(s.months[m] && s.months[m].closed) });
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
      list.push({ c, byPlan, start, paid: round(paid), left: Math.max(0, round(start - paid)), rate: next ? value(s, c, next) : 0 });
    }
    return list;
  }

  // Sprawdza i porządkuje dane z pliku lub pamięci; błędny plik zgłasza wyjątkiem
  function normalize(d) {
    if (!d || d.app !== "budzet-domowy" || !Array.isArray(d.categories)) throw new Error("To nie jest kopia z tej aplikacji.");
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
        changes, debt: num(c.debt) ? c.debt : null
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
      if (x) months[m] = { ov: pick(x.ov), note: typeof x.note === "string" ? x.note : "", closed: !!x.closed, snap: pick(x.snap) };
    }
    return { app: "budzet-domowy", v: 1, categories, months, lastBackup: typeof d.lastBackup === "string" ? d.lastBackup : "" };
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
  return { MONTHS, GROUPS, defaultValue, baseValue, isOver, value, month, setValue, close, reopen, calc, debts, normalize, template };
})();
