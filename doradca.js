"use strict";
// Podpowiedzi liczone wyłącznie z wpisanych kwot. Niczego nie zmienia w danych i niczego nie wysyła.
const Doradca = (() => {
  const { MONTHS } = Budzet;
  const cents = n => Math.round(n * 100) / 100;
  const sum = (list, f) => cents(list.reduce((a, x) => a + f(x), 0));
  const daysIn = m => new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate();
  const dayNo = t => Math.round(Date.parse(t + "T00:00:00Z") / 864e5);
  const isClosed = (s, m) => !!(s.months[m] && s.months[m].closed);

  // Miniony, niezamknięty miesiąc z przerwą we wpisach: brak wydatków pod koniec albo mniej niż połowa planu
  function incomplete(s, m, day) {
    if (m >= day.slice(0, 7) || isClosed(s, m) || !Budzet.started(s, m)) return false;
    const cats = s.categories.filter(c => Budzet.tracked(s, c, m));
    const last = s.expenses.reduce((a, e) => e.date.startsWith(m) && e.date > a ? e.date : a, "");
    return daysIn(m) - Number(last.slice(8)) > 4 || sum(cats, c => Budzet.spent(s, c, m)) < sum(cats, c => Budzet.plan(s, c, m)) / 2;
  }

  // Obraz miesiąca: ile z planu zostało, ile wypada na dzień i jak miesiąc się skończy
  function state(s, R, day, month) {
    const real = day.slice(0, 7), before = real < MONTHS[0], after = real > Budzet.LAST;
    const m = month || (before ? MONTHS[0] : after ? Budzet.LAST : real), live = m === real;
    const row = R.rows[MONTHS.indexOf(m)], started = Budzet.started(s, m);
    const cats = s.categories.filter(c => Budzet.tracked(s, c, m)).map(c => {
      const plan = Budzet.plan(s, c, m), spent = Budzet.spent(s, c, m);
      return { c, plan, spent, left: cents(plan - spent) };
    });
    const plan = sum(cats, x => x.plan), spent = sum(cats, x => x.spent), left = cents(plan - spent);
    const closed = isClosed(s, m), gaps = incomplete(s, m, day);
    // Miniony miesiąc nie ma już reszty planu, chyba że wpisy wyglądają na niepełne: wtedy przyjmuję plan
    const rest = closed || (m < real && !gaps) ? 0 : Math.max(0, left);
    const expected = started ? cents(row.left - rest) : row.left;  // wynik, jeśli reszta planu zostanie wydana
    const planned = started ? cents(row.left + spent - plan) : row.left; // wynik według samego planu
    const dim = daysIn(m), d = live ? Number(day.slice(8)) : 1, daysLeft = dim - d + 1;
    const ids = new Set(cats.map(x => x.c.id));
    const todaySpent = live ? sum(s.expenses.filter(e => e.date === day && ids.has(e.cat)), e => e.amount) : 0;
    // Dzień pod koniec miesiąca nie dostaje całej niewydanej reszty: najwyżej dwie zwykłe dzienne części planu
    const share = x => Math.max(0, Math.min(2 * plan / dim, (x + todaySpent) / daysLeft));
    return { m, real, before, after, live, closed, row, started, gaps, cats, plan, spent, left, rest, expected, planned, dim, d, daysLeft,
      todaySpent, perDay: share(left), todayLeft: cents(share(left) - todaySpent) };
  }

  // Wynik do końca prognozy przy założeniu, że w rozpoczętych miesiącach wydasz też resztę planu
  function forecast(s, R, day) {
    let cum = 0;
    const rows = R.rows.map(r => {
      const left = r.closed || !Budzet.started(s, r.m) ? r.left : state(s, R, day, r.m).expected;
      const start = Budzet.openAt(s, r.m, cum);
      cum = cents(start + left);
      return { ...r, left, start, cum };
    });
    const near = rows.filter(r => r.m <= R.end), worst = Math.min(...near.map(r => r.left)), total = near[near.length - 1].cum;
    return { rows, end: R.end, total, worst, worstMonths: near.filter(r => r.left === worst).map(r => r.m),
      negative: near.filter(r => r.left < 0).length, need: Budzet.needOf(s, near, total) };
  }

  // Zakończone miesiące z kompletem wydatków, od najnowszego
  const ended = (s, day) => MONTHS.filter(m => m < day.slice(0, 7) && Budzet.started(s, m) && !incomplete(s, m, day)).reverse();
  // Miesiące z własnymi wpisami: zamknięte albo z wydatkiem lub wpłatą (bez wpłat przeniesionych z dawnego planu na przyszłość)
  const entered = (s, day) => {
    const has = new Set(s.expenses.map(e => e.date.slice(0, 7)));
    for (const e of s.incomes) if (e.date.slice(0, 7) <= day.slice(0, 7) || e.id !== "p-" + e.cat) has.add(e.date.slice(0, 7));
    return MONTHS.filter(m => isClosed(s, m) || has.has(m));
  };
  // Miesiąc, którego wynik już się nie zmieni przez brak wpisów
  const complete = (s, m, day) => isClosed(s, m) || (m < day.slice(0, 7) && Budzet.started(s, m) && !incomplete(s, m, day));
  // Sumy z wybranych miesięcy i kategorie od największej kwoty. Te same kwoty co w Tabeli.
  function report(s, R, months) {
    const rows = months.map(m => R.rows[MONTHS.indexOf(m)]);
    const list = s.categories.map(c => ({ c, v: sum(months, m => Budzet.value(s, c, m)),
      n: (c.group === "przychody" ? s.incomes : s.expenses).filter(e => e.cat === c.id && months.includes(e.date.slice(0, 7))).length })).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
    return { income: sum(rows, r => r.sum.przychody), spend: sum(rows, r => r.life + r.sum.raty), saved: sum(rows, r => r.saved), left: sum(rows, r => r.left),
      inc: list.filter(x => x.c.group === "przychody" && !x.c.minus), out: list.filter(x => x.c.group !== "przychody" && !x.c.minus), minus: list.filter(x => x.c.minus) };
  }
  const average = (s, c, months) => {
    const l = months.slice(0, 3).filter(m => Budzet.tracked(s, c, m));
    return l.length ? sum(l, m => Budzet.spent(s, c, m)) / l.length : null;
  };

  // Na czym zwykle da się oszczędzić: wzorzec nazwy, o ile mniej (%), konkretny pierwszy krok
  const WAYS = [
    [/jedz|spoż|żywno/i, 10, "Zaplanuj posiłki na kilka dni i idź do sklepu z listą, najlepiej po jedzeniu."],
    [/restaur|na mieście|kawiar|fast/i, 25, "Zamień jedno wyjście w tygodniu na domowe."],
    [/chemi|kosmet|higien/i, 15, "Kupuj większe opakowania i marki własne sklepów. Najpierw zużyj otwarte."],
    [/ubra|but|odzie/i, 20, "Odczekaj dwa dni przed zakupem. Sprawdź też wyprzedaże i rzeczy używane."],
    [/telefon|internet|abonam/i, 15, "Sprawdź, kiedy kończy się umowa, i zapytaj operatora o tańszą ofertę."],
    [/netflix|stream|subskr|spotify/i, 30, "Przejrzyj, z czego naprawdę korzystasz, i wyłącz resztę."],
    [/prąd|energia/i, 10, "Wyłączaj urządzenia z czuwania i pierz w niższej temperaturze."],
    [/rozryw|hobby|kino/i, 20, "Poszukaj darmowych wydarzeń i biletów ulgowych."],
    [/papieros|alkohol|słodycz/i, 25, "Zacznij od jednego dnia w tygodniu bez tego wydatku."],
    [/paliw|samoch|auto/i, 10, "Połącz kilka spraw w jeden wyjazd i porównuj ceny stacji."],
    [/^inne|różne|drobn/i, 20, "Przy każdym wydatku dopisz krótki opis. Po miesiącu zobaczysz, co się powtarza."]
  ];
  const KEEP = /(^|[^a-ząćęłńóśźż])lek|zdrow|dentyst|lekarz|szko|przedszk|korepet|opiek|kieszonk/i; // tu nie namawiamy do cięć
  function ways(s, R, day) {
    const st = state(s, R, day), done = ended(s, day);
    return s.categories.filter(c => (c.group === "zycie" || c.group === "mieszkanie") && !KEEP.test(c.name)).map(c => {
      const w = WAYS.find(x => x[0].test(c.name));
      if (!w) return null;
      const avg = average(s, c, done), base = avg === null ? Budzet.plan(s, c, st.m) : avg;
      const save = Math.round(base * w[1] / 100 / 5) * 5;
      // Prognoza opiera się na planie, więc poprawia ją tylko to, co zejdzie poniżej planu
      const eff = Math.round(Math.min(save, Math.max(0, Budzet.plan(s, c, st.m) - (base - save))));
      return save >= 10 && { c, base: cents(base), real: avg !== null, pct: w[1], save, eff, how: w[2], name: c.name + ": o " + w[1] + "% mniej" };
    }).filter(Boolean).sort((a, b) => b.save - a.save);
  }

  // Na co idzie każde 100 zł przychodu w miesiącu
  function hundred(s, R, day) {
    const st = state(s, R, day), m = st.m, r = st.row, income = r.sum.przychody;
    if (!income) return null;
    const list = [{ name: "Mieszkanie i rachunki", v: r.sum.mieszkanie }, { name: "Raty", v: r.sum.raty }];
    for (const c of s.categories) if (c.group === "zycie") list.push({ name: c.name, c,
      // trwający miesiąc: to, co wydane, ale nie mniej niż plan, bo reszta dopiero będzie wydana
      v: Budzet.fromExpenses(s, c, m) && !st.closed && !st.after ? Math.max(Budzet.spent(s, c, m), Budzet.plan(s, c, m)) : Budzet.value(s, c, m) });
    if (r.saved > 0) list.push({ name: "Odłożone na cele", v: r.saved });
    const all = list.filter(x => x.v > 0).map(x => ({ ...x, per: x.v / income * 100 })).sort((a, b) => b.v - a.v);
    const out = all.filter(x => x.per >= 1.5), tail = all.filter(x => x.per < 1.5);
    if (tail.length === 1) out.push(tail[0]);
    else if (tail.length) out.push({ name: "Pozostałe: " + tail.map(x => x.name).join(", "), v: sum(tail, x => x.v), per: tail.reduce((a, x) => a + x.per, 0) });
    return { income, list: out, all: out.reduce((a, x) => a + x.per, 0) };
  }

  // „Czy mogę to kupić?” – liczy tak, jakby wydatek był już zapisany, więc zgadza się z prognozą na Starcie
  function canBuy(s, R, day, m, c, price) {
    const st = state(s, R, day, m), x = st.cats.find(y => y.c === c);
    const catOver = x ? cents(Math.max(0, price - x.left)) : 0;
    let after = cents(st.expected - price);                       // zakup spoza planu: cała cena ponad plan
    if (x) {
      const s2 = { ...s, expenses: [...s.expenses, { id: "?", date: st.live ? day : m + "-01", amount: price, cat: c.id, note: "" }] };
      after = state(s2, Budzet.calc(s2), day, m).expected;
    }
    const over = cents(Math.max(0, st.expected - after));          // o tyle pogorszy się koniec miesiąca
    // Ze stanem początkowym liczy się to, czy na koniec miesiąca zostaną pieniądze. dry: pierwszy miesiąc, w którym ich zabraknie.
    let end = null, dry = null, dryNow = null;
    if (Budzet.hasOpening(s)) {
      const i = MONTHS.indexOf(m), rows = forecast(s, R, day).rows;
      end = cents(rows[i].cum - over);
      for (let j = i; j < rows.length && rows[j].m <= R.end && !(j > i && rows[j].m in s.openings); j++) {
        if (!dry && cents(rows[j].cum - over) < 0) dry = rows[j].m;
        if (!dryNow && rows[j].cum < 0) dryNow = rows[j].m;
      }
    }
    const short = end === null ? after < 0 : end < 0;
    const later = R.rows.find(r => r.m > m && r.m <= R.end && !r.closed && state(s, R, day, r.m).expected >= price);
    // Skąd można przesunąć brakującą kwotę
    const need = x ? (over ? 0 : catOver) : price;
    const from = need ? st.cats.filter(y => y !== x && y.left >= need && !KEEP.test(y.c.name)).sort((a, b) => b.left - a.left)[0] : null;
    return { end, dry, dryNow, room: x ? x.left : null, over, catOver, before: st.expected, after, from, later: later && later.m,
      dailyNow: st.perDay, daily: x ? Math.max(0, Math.min(2 * st.plan / st.dim, (st.left - price + st.todaySpent) / st.daysLeft)) : null,
      verdict: over ? (short ? "nie" : "uwaga") : catOver ? "przesun" : short ? "plan" : "tak" };
  }

  /* Lista podpowiedzi od najważniejszej. level: zle, uwaga, dobrze, info. f: { zl, full, name }. */
  function tips(s, R, day, f) {
    const out = [], st = state(s, R, day), { m, d, dim, daysLeft } = st;
    const zl = f.zl, zl0 = n => zl(Math.round(n)), add = (id, level, title, text, action, why) => out.push({ id, level, title, text, action, why });
    const days = n => n === 1 ? "1 dzień" : n + " dni";
    const done = ended(s, day), past = s.expenses.filter(e => e.date <= day);
    const live = st.live && !st.closed;

    if (live) {
      for (const x of st.cats) {
        if (!x.plan && x.spent) add("bezplanu-" + x.c.id, "info", x.c.name + ": ustal plan", "Wydałaś już " + zl(x.spent) + ", a plan to 0 zł. Z planem zobaczysz, ile jeszcze możesz wydać.", { go: "domyslne", label: "Ustal plan" });
        if (!x.plan) continue;
        if (x.left < 0) {
          const other = st.cats.filter(y => y.left >= -x.left && y.c !== x.c && !KEEP.test(y.c.name)).sort((a, b) => b.left - a.left)[0];
          add("ponad-" + m + x.c.id, -x.left > x.plan * .2 ? "zle" : "uwaga", x.c.name + ": ponad plan o " + zl(-x.left), "Wydane " + zl(x.spent) + " z " + zl(x.plan) + ". " +
            (other ? "Żeby miesiąc się zgadzał, wydaj o tyle mniej w innej kategorii, np. „" + other.c.name + "” (zostało " + zl(other.left) + ")." : "Zobacz listę i sprawdź, co może poczekać do następnego miesiąca."), { spent: [m, x.c.id], label: "Zobacz wydatki" });
          continue;
        }
        // Tempo: dopiero od 7. dnia, przy kilku zakupach i bez jednego dużego, który zaburza obraz
        const list = past.filter(e => e.cat === x.c.id && e.date.startsWith(m)), top = Math.max(0, ...list.map(e => e.amount));
        const end = x.spent / d * dim;
        if (d >= 7 && list.length >= 5 && top < x.spent / 2 && end > x.plan * 1.1 && end - x.plan >= 30)
          add("tempo-" + m + x.c.id, "uwaga", x.c.name + ": " + Math.round(x.spent / x.plan * 100) + "% planu po " + Math.round(d / dim * 100) + "% miesiąca", "Żeby zmieścić się w planie, wydawaj tu średnio do " + zl0(Math.floor(x.left / daysLeft)) + " dziennie.", { spent: [m, x.c.id], label: "Zobacz wydatki" },
            "Przez " + days(d) + " poszło " + zl(x.spent) + " z " + zl(x.plan) + ". Przy takim tempie do końca miesiąca wyszłoby ok. " + zl0(end) + ". Zostało " + zl(x.left) + " na " + days(daysLeft) + ".");
      }
    }
    // Stały minus w planie to nie alarm: raz w miesiącu, spokojnie i z uczciwą skalą
    if (!st.closed && !st.after && st.expected < 0) {
      const all = sum(ways(s, R, day), w => w.eff), extra = sum(s.categories, c => Budzet.extraAt(s, c, m)), end = forecast(s, R, day).rows[MONTHS.indexOf(m)].cum;
      // Minus miesiąca pokryty pieniędzmi, które już są: spokojniejszy tekst
      if (Budzet.hasOpening(s) && end >= 0) add("minus-" + m, "info", f.full(m) + ": wydasz o " + zl0(-st.expected) + " więcej, niż wpłynie", "Pokryją to pieniądze, które masz na początku miesiąca. Na koniec zostanie ok. " + zl0(end) + ".", { go: "tabela", label: "Zobacz kolejne miesiące" });
      else if (extra > 0) add("minus-" + m, "info", f.full(m) + ": wydasz o " + zl0(-st.expected) + " więcej, niż wpłynie",
        (st.expected + extra >= 0 ? "To przez nadpłatę lub wcześniejszą spłatę długu" : "Część tego to nadpłata lub wcześniejsza spłata długu") + " (" + zl0(extra) + "). Sprawdź, czy masz na nią odłożone pieniądze.", { go: "dlugi", label: "Zobacz długi" });
      else
      add("minus-" + m, "info", f.full(m) + (st.expected < st.planned - 1 ? ": prognoza to minus " + zl0(-st.expected) : ": plan zakłada minus " + zl0(-st.planned)), (all >= -st.expected ? "Da się go pokryć oszczędnościami z listy „Gdzie przyoszczędzić”." : all ? "Drobne oszczędności dałyby ok. " + zl(all) + ", więc same nie wystarczą. Więcej zmienią rachunki, raty albo dodatkowy przychód." : "Sprawdź rachunki, raty i możliwy dodatkowy przychód.") +
        (st.expected < st.planned - 1 ? " Przez wydatki ponad plan minus wzrósł o " + zl0(st.planned - st.expected) + "." : "") + " Jeśli może zabraknąć na ratę, zapytaj wierzyciela o przesunięcie jeszcze przed terminem.", { go: "doradca", label: "Gdzie oszczędzić" },
        "Przychody minus rachunki, raty, wpłaty na cele i codzienne życie: cały plan, a jeśli jest przekroczony, to wydana kwota.");
    }

    const prev = done[0], waiting = MONTHS.find(x => x < st.real && !isClosed(s, x));
    if (waiting) add("zamknij-" + waiting, "uwaga", "Zamknij " + f.full(waiting), "Miesiąc się skończył. " + (incomplete(s, waiting, day) ? "Wpisy wyglądają na niepełne, więc dopisz brakujące wydatki. " : "") + "Sprawdź rachunki i raty, popraw kwoty i zamknij go. Wtedy długi się zmniejszą, a wyniki będą prawdziwe.", { month: waiting, label: "Otwórz miesiąc" });
    if (prev && MONTHS.indexOf(prev) === MONTHS.indexOf(st.real) - 1) {
      const x = Budzet.savings(s).find(y => y.m === prev), worst = x && [...x.cats].sort((a, b) => a.diff - b.diff)[0];
      if (x && x.sum >= 10) add("brawo-" + prev, "dobrze", "Brawo! " + zl(x.sum) + " mniej niż plan", "Tyle mniej poszło na codzienne życie: " + f.full(prev) + ". " +
        (R.rows[MONTHS.indexOf(prev)].left > 0 ? "Część możesz od razu odłożyć na cel." : "Dzięki temu minus w tym miesiącu jest mniejszy."), { go: "oszczedzanie", label: "Zobacz oszczędności" });
      else if (x && x.sum <= -10) add("przekroczone-" + prev, "uwaga", f.full(prev) + ": " + zl(-x.sum) + " ponad plan", "Najbardziej wzrosło: „" + worst.c.name + "” (" + zl(-worst.diff) + " ponad plan). Jeśli to się powtórzy, ustal wyższy plan albo limit na tydzień.", { spent: [prev, worst.c.id], label: "Zobacz wydatki" });
    }
    // Kategoria wyraźnie wyższa niż średnia z trzech wcześniejszych miesięcy
    if (prev && done.length >= 4) for (const c of s.categories.filter(c => c.track)) {
      const avg = average(s, c, done.slice(1)), v = Budzet.spent(s, c, prev);
      if (avg && v > avg * 1.2 && v - avg > 50) add("wzrost-" + prev + c.id, "uwaga", c.name + ": o " + zl0(v - avg) + " więcej niż zwykle", f.full(prev) + " to " + zl(v) + ", a średnia z trzech wcześniejszych miesięcy to " + zl0(avg) + ". Sprawdź, czy to jednorazowe.", { spent: [prev, c.id], label: "Zobacz wydatki" });
    }
    for (const c of s.categories.filter(c => c.track)) {
      const l = done.slice(0, 3).filter(x => Budzet.tracked(s, c, x) && Budzet.plan(s, c, x)), bad = l.filter(x => Budzet.spent(s, c, x) > Budzet.plan(s, c, x) * 1.05);
      if (bad.length >= 2 && average(s, c, done) > Budzet.plan(s, c, m) * 1.05) add("stale-" + c.id, "uwaga", c.name + ": plan się nie sprawdza", "Plan był przekroczony w " + bad.length + " z " + l.length + " ostatnich miesięcy. Masz dwa wyjścia: podnieść plan do ok. " + zl0(average(s, c, done)) + " (tyle średnio wydajesz) albo poszukać, co ograniczyć.", { go: "domyslne", label: "Zmień plan", cat: c.id });
    }

    // Ostatnie 30 dni, także przed startem budżetu
    const last30 = past.filter(e => dayNo(day) - dayNo(e.date) < 30);
    const small = last30.filter(e => e.amount <= 25), smallSum = sum(small, e => e.amount);
    if (small.length >= 8 && smallSum >= 80) {
      const half = Math.round(smallSum / 2 / 5) * 5, all30 = sum(last30.filter(e => st.cats.some(x => x.c.id === e.cat)), e => e.amount);
      const eff = Math.round(Math.min(half, Math.max(0, st.plan - (all30 - half)))); // jak w ways: liczy się tylko część poniżej planu
      add("drobne-" + st.real, "info", "Drobne zakupy: " + zl(smallSum), "Tyle razem kosztowały zakupy do 25 zł z ostatnich 30 dni (" + small.length + "). Gdyby było ich o połowę mniej, zostałoby ok. " + zl(half) + " miesięcznie." + (eff < half ? " Teraz wydajesz więcej, niż zakłada plan, więc najpierw pomoże to do niego wrócić." : ""), eff >= 10 ? { idea: { name: "Mniej drobnych zakupów", amount: eff }, label: "Dodaj do pomysłów" } : { spent: [st.real, ""], label: "Zobacz wydatki" });
    }
    const places = {};
    for (const e of last30) { const k = e.note.trim().toLocaleLowerCase("pl"); if (k) (places[k] || (places[k] = [])).push(e); }
    const often = Object.values(places).filter(l => l.length >= 5 && sum(l, e => e.amount) >= 100).sort((a, b) => sum(b, e => e.amount) - sum(a, e => e.amount))[0];
    if (often) add("czesto-" + st.real, "info", "„" + often[0].note.trim() + "”: " + often.length + " razy w 30 dni", "Razem " + zl(sum(often, e => e.amount)) + ", średnio " + zl(sum(often, e => e.amount) / often.length) + ". Rzadsze, większe zakupy z listą zwykle wychodzą taniej.");

    const lastDate = past.reduce((a, e) => e.date > a ? e.date : a, "");
    if (live && lastDate && dayNo(day) - dayNo(lastDate) >= 4) add("wpisy-" + lastDate, "info", "Dopisz ostatnie wydatki", "Najnowszy wpis jest sprzed " + days(dayNo(day) - dayNo(lastDate)) + ". Przejrzyj paragony lub historię karty, żeby podpowiedzi były trafne.", { expense: true, label: "Dodaj wydatek" });

    // Najbliższe trzy miesiące: uprzedź o droższym
    const i = MONTHS.indexOf(m), F = forecast(s, R, day).rows, soon = F.slice(i + 1, i + 4).filter(r => !r.closed).sort((a, b) => a.left - b.left)[0];
    if (soon && soon.left < 0 && !(Budzet.hasOpening(s) && soon.cum >= 0) && st.expected - soon.left >= 300) {
      const up = s.categories.map(c => ({ c, diff: (c.group === "przychody" ? -1 : 1) * (c.minus ? -1 : 1) * (Budzet.plan(s, c, soon.m) - Budzet.plan(s, c, m)) })).sort((a, b) => b.diff - a.diff)[0];
      add("trudny-" + soon.m, "uwaga", f.full(soon.m) + " będzie trudniejszy", "Zabraknie ok. " + zl0(-soon.left) + (up && up.diff > 0 ? ". Główny powód: „" + up.c.name + "” (" + zl0(up.diff) + (up.c.group === "przychody" ? " mniej" : " więcej") + " niż teraz)" : "") + ". " + (st.expected > 0 ? "Jeśli możesz, odłóż coś już dziś." : "Sprawdź już teraz, które płatności da się przesunąć albo zmniejszyć."), { month: soon.m, label: "Zobacz miesiąc" });
    }
    const ends = Budzet.debts(s).filter(x => x.left && x.rate && x.c.to && x.c.from !== x.c.to && x.c.to >= m && MONTHS.indexOf(x.c.to) - i <= 5).sort((a, b) => a.c.to < b.c.to ? -1 : 1)[0];
    if (ends && !st.after) {
      const next = F[MONTHS.indexOf(ends.c.to) + 1], minus = next && next.left < 0;
      add("rata-" + ends.c.id + ends.c.to, "dobrze", "Koniec raty: " + ends.c.name, "Ostatnia rata: " + f.full(ends.c.to) + ". " + (minus
        ? "Potem miesięczny minus będzie mniejszy o " + zl(ends.rate) + ". W następnym miesiącu (" + f.full(next.m) + ") plan to minus " + zl(-next.left) + "."
        : "Potem co miesiąc zostanie " + zl(ends.rate) + " więcej. Zdecyduj już teraz, na co pójdą: następny dług, poduszka czy rachunki."), { go: "dlugi", label: "Zobacz długi" });
    }
    if (!s.goals.some(g => !g.done) && live && st.expected >= 200) add("cel", "info", "Odłóż coś na czarną godzinę", "W tym miesiącu zostanie ok. " + zl0(st.expected) + ". Nawet mała poduszka chroni przed pożyczką, gdy zepsuje się pralka.", { go: "oszczedzanie", label: "Ustaw cel" });

    if (!Budzet.hasOpening(s) && (st.before || MONTHS.indexOf(m) < 2)) add("stan-poczatkowy", "info", "Wpisz stan początkowy", "Podaj, ile pieniędzy masz na start. Wtedy zobaczysz, ile zostanie Ci na koniec każdego miesiąca.", { opening: st.before ? MONTHS[0] : m, label: "Wpisz stan" });
    const est = s.categories.filter(c => c.est && c.amount);
    // Przed startem to najważniejsze przygotowanie, dlatego trafia na początek
    if (est.length && !st.after && (st.before || d <= 5)) (st.before ? t => out.unshift(t) : t => out.push(t))(((id, level, title, text, action) => ({ id, level, title, text, action }))("szacunki-" + m, st.before ? "uwaga" : "info", "Sprawdź szacunki (" + est.length + ")", "Te kwoty są zgadywane: " + est.slice(0, 4).map(c => c.name).join(", ") + (est.length > 4 ? " i inne" : "") + ". Zajrzyj do ostatnich rachunków i wpisz prawdziwe.", { go: "domyslne", label: "Popraw kwoty" }));

    const changed = s.saved ? new Date(s.saved) : null, since = s.lastBackup ? dayNo(day) - dayNo(s.lastBackup) : null;
    if (since === null ? s.expenses.length >= 3 : since >= 7 && changed && changed.getTime() > Date.parse(s.lastBackup + "T23:59:59"))
      add("kopia-" + (s.lastBackup || "brak"), "uwaga", "Zapisz kopię do pliku", since === null ? "Nie masz jeszcze kopii w pliku. Bez niej zgubiony telefon to zgubiony budżet." : "Ostatnia jest sprzed " + days(since) + ", a od tego czasu coś się zmieniło.", { go: "kopia", label: "Zapisz kopię" });

    const big = t => t.charAt(0).toLocaleUpperCase("pl") + t.slice(1);
    for (const t of out) { t.title = big(t.title); t.text = big(t.text); }
    // Przed startem: porównanie próbnych wydatków z planem na styczeń
    if (st.before) {
      const now = s.expenses.filter(e => e.date.startsWith(st.real) && e.date <= day);
      const x = st.cats.map(y => ({ ...y, now: sum(now.filter(e => e.cat === y.c.id), e => e.amount) })).filter(y => y.plan && y.now > y.plan).sort((a, b) => (b.now - b.plan) - (a.now - a.plan))[0];
      if (x) add("proba-" + st.real + x.c.id, "uwaga", x.c.name + ": plan może być za niski", "W tym miesiącu wydałaś już " + zl(x.now) + ", a plan na styczeń to " + zl(x.plan) + ". Jeśli to zwykły miesiąc, popraw plan, zanim budżet ruszy.", { go: "domyslne", label: "Popraw plan", cat: x.c.id });
    }
    const order = { zle: 0, uwaga: 1, dobrze: 2, info: 3 };
    const seen = s.hidden || {};
    const sorted = out.filter(t => !(seen[t.id] >= day)).map((t, k) => ({ t, k })).sort((a, b) => order[a.t.level] - order[b.t.level] || a.k - b.k).map(x => x.t);
    // Jedna kategoria, jedna podpowiedź: zostaje najważniejsza
    const used = new Set();
    return sorted.filter(t => {
      const c = t.action && !t.id.startsWith("przekroczone-") && (t.action.cat || (t.action.spent && t.action.spent[1]));
      if (!c) return true;
      return !used.has(c) && !!used.add(c);
    });
  }
  // Dla skali: trzy największe pozycje i przychody, każda zmieniona o 5%
  function scale(s, R, day) {
    const st = state(s, R, day), five = v => Math.round(v * .05);
    const big = s.categories.filter(c => c.group !== "przychody" && !c.minus && !KEEP.test(c.name)).map(c => ({ name: c.name, v: Budzet.plan(s, c, st.m) - Budzet.extraAt(s, c, st.m) })).sort((a, b) => b.v - a.v).slice(0, 3).filter(x => five(x.v) >= 10);
    return [...big.map(x => ({ name: x.name, text: "5% mniej", v: five(x.v) })), ...(st.row.sum.przychody ? [{ name: "Przychody", text: "5% więcej", v: five(st.row.sum.przychody) }] : [])];
  }
  return { state, incomplete, entered, complete, report, forecast, tips, ways, hundred, scale, canBuy };
})();
