"use strict";
// Motyw, tryb i styl. Wczytywany w nagłówku, żeby strona nie mignęła innym kolorem. Zapis tylko w tym urządzeniu.
const Wyglad = (() => {
  const KEY = "budzet-domowy-wyglad", root = document.documentElement;
  const THEMES = [["morski", "Morski"], ["granat", "Granatowy"], ["lawenda", "Lawendowy"], ["malina", "Malinowy"], ["terakota", "Terakota"], ["lesny", "Leśny"]];
  const MODES = [["auto", "Jak w urządzeniu"], ["jasny", "Jasny"], ["ciemny", "Ciemny"]];
  const SHAPES = [["miekki", "Miękki"], ["prosty", "Prosty"]];
  const dark = matchMedia("(prefers-color-scheme: dark)");
  let v = {};
  try { v = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* wygląd domyślny */ }
  const ok = (list, x) => list.some(y => y[0] === x) ? x : list[0][0];
  v = { theme: ok(THEMES, v.theme), mode: ok(MODES, v.mode), shape: ok(SHAPES, v.shape), order: v.order && typeof v.order === "object" ? v.order : {}, colors: v.colors && typeof v.colors === "object" ? v.colors : {} };
  function apply() {
    root.dataset.theme = v.theme;
    root.dataset.shape = v.shape;
    root.dataset.mode = v.mode === "auto" ? (dark.matches ? "ciemny" : "jasny") : v.mode;
    const meta = document.querySelector("meta[name=theme-color]"), bg = getComputedStyle(root).getPropertyValue("--bg").trim();
    if (meta && bg) meta.content = bg;
  }
  function set(k, x) {
    v[k] = x; apply();
    try { localStorage.setItem(KEY, JSON.stringify(v)); return true; } catch (e) { return false; }
  }
  if (dark.addEventListener) dark.addEventListener("change", apply);
  addEventListener("load", apply);
  apply();
  return { KEY, THEMES, MODES, SHAPES, get: k => v[k], set };
})();
