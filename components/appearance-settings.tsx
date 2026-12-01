"use client";

import { localStorageSafe } from "@/lib/browser-storage";
import { useEffect, useState } from "react";

type Appearance = "system" | "light" | "dark";
const STORAGE_KEY = "im:appearance";

function readAppearance(): Appearance {
  try {
    const value = localStorageSafe.getItem(STORAGE_KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch { return "system"; }
}

function applyAppearance(value: Appearance) {
  const dark = value === "dark" || (value === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function AppearanceInitializer() {
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => applyAppearance(readAppearance());
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return null;
}

export function AppearancePicker() {
  const [appearance, setAppearance] = useState<Appearance>("system");
  useEffect(() => {
    const update = () => setAppearance(readAppearance());
    queueMicrotask(update);
    window.addEventListener("im:appearance-change", update);
    return () => window.removeEventListener("im:appearance-change", update);
  }, []);

  function select(value: Appearance) {
    setAppearance(value);
    try { localStorageSafe.setItem(STORAGE_KEY, value); } catch { /* The choice still applies for this visit. */ }
    applyAppearance(value);
    window.dispatchEvent(new Event("im:appearance-change"));
  }

  return <div className="appearance-options" role="group" aria-label="外观主题">
      {([ ["system", "跟随系统"], ["light", "浅色"], ["dark", "深色"] ] as const).map(([value, label]) =>
        <button key={value} type="button" aria-pressed={appearance === value} onClick={() => select(value)}>{label}</button>)}
    </div>;
}

export function AppearanceSettings() {
  return <section className="profile-card" aria-labelledby="appearance-heading">
    <h2 id="appearance-heading">外观主题</h2>
    <p>选择适合当前环境的显示方式，设置会保存在这台设备上。</p>
    <AppearancePicker />
  </section>;
}
