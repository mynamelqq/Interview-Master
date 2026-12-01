"use client";

import { useEffect, useState } from "react";

type Appearance = "system" | "light" | "dark";
const STORAGE_KEY = "im:appearance";

function readAppearance(): Appearance {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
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

export function AppearanceSettings() {
  const [appearance, setAppearance] = useState<Appearance>("system");
  useEffect(() => { queueMicrotask(() => setAppearance(readAppearance())); }, []);

  function select(value: Appearance) {
    setAppearance(value);
    try { window.localStorage.setItem(STORAGE_KEY, value); } catch { /* The choice still applies for this visit. */ }
    applyAppearance(value);
  }

  return <section className="profile-card" aria-labelledby="appearance-heading">
    <h2 id="appearance-heading">外观主题</h2>
    <p>选择适合当前环境的显示方式，设置会保存在这台设备上。</p>
    <div className="appearance-options" role="group" aria-label="外观主题">
      {([ ["system", "跟随系统"], ["light", "浅色"], ["dark", "深色"] ] as const).map(([value, label]) =>
        <button key={value} type="button" aria-pressed={appearance === value} onClick={() => select(value)}>{label}</button>)}
    </div>
  </section>;
}
