"use client";

import { useSyncExternalStore } from "react";

export type Lang = "en" | "es";
const KEY = "orbital.lang";
const listeners = new Set<() => void>();

function current(): Lang {
  return typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "es" ? "es" : "en";
}

export function setLang(lang: Lang) {
  localStorage.setItem(KEY, lang);
  listeners.forEach((notify) => notify());
}

/** The visitor's language, kept in localStorage and shared by every component. */
export function useLang(): Lang {
  return useSyncExternalStore((notify) => { listeners.add(notify); return () => listeners.delete(notify); }, current, () => "en");
}

/** Pick the string for the active language. */
export function useT() {
  const lang = useLang();
  return (en: string, es: string) => (lang === "es" ? es : en);
}
