"use client";

import { useEffect, useRef, useState } from "react";

type Sample = { type: string; at: number; duration?: number; value?: number; y?: number };

// No observers or frame sampling until the user explicitly starts a recording.
export function PerformanceRecorder() {
  const [visible, setVisible] = useState(false);
  const [recording, setRecording] = useState(false);
  const exportRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const activate = (event: KeyboardEvent) => {
      if (event.altKey && event.shiftKey && event.code === "KeyP") {
        event.preventDefault();
        setVisible(true);
      }
    };
    window.addEventListener("keydown", activate);
    return () => window.removeEventListener("keydown", activate);
  }, []);

  useEffect(() => {
    if (!recording) return;
    const started = performance.now();
    const samples: Sample[] = [];
    const counts: Record<string, number> = {};
    const observers: PerformanceObserver[] = [];
    let stopped = false;
    let elapsed = 0;
    let frame = 0;
    let previousFrame = 0;
    let lastScroll = 0;
    const add = (sample: Sample) => {
      if (stopped) return;
      counts[sample.type] = (counts[sample.type] || 0) + 1;
      if (samples.length < 3000) samples.push(sample);
    };
    if (typeof PerformanceObserver !== "undefined") {
      for (const type of ["longtask", "long-animation-frame", "layout-shift", "event"]) {
        if (!PerformanceObserver.supportedEntryTypes?.includes(type)) continue;
        try {
          const observer = new PerformanceObserver(list => {
            for (const entry of list.getEntries()) {
              const detail = entry as PerformanceEntry & { value?: number; processingStart?: number };
              add({ type: entry.entryType === "event" ? `event:${entry.name}` : entry.entryType,
                at: entry.startTime - started, duration: entry.duration, value: detail.value });
              if (detail.processingStart !== undefined) add({ type: "input-delay", at: entry.startTime - started, duration: detail.processingStart - entry.startTime });
            }
          });
          observers.push(observer);
          observer.observe({ type, buffered: false, ...(type === "event" ? { durationThreshold: 16 } : {}) });
        } catch { /* Unsupported entry types must not affect the application. */ }
      }
    }
    const tick = (now: number) => {
      if (previousFrame && now - previousFrame > 50) add({ type: "frame-gap", at: now - started, duration: now - previousFrame });
      previousFrame = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const events = ["wheel", "scroll", "pointerdown", "pointerup", "selectionchange", "visibilitychange"];
    const onInput = (event: Event) => {
      const now = performance.now();
      if (event.type === "scroll") {
        if (now - lastScroll < 100) return;
        lastScroll = now;
      }
      add({ type: event.type, at: now - started, y: window.scrollY });
    };
    for (const event of events) document.addEventListener(event, onInput, { passive: true, capture: true });
    const stop = () => {
      if (stopped) return;
      elapsed = performance.now() - started;
      stopped = true;
      cancelAnimationFrame(frame);
      for (const observer of observers) observer.disconnect();
      for (const event of events) document.removeEventListener(event, onInput, true);
    };
    const timeout = setTimeout(stop, 60_000);
    exportRef.current = () => {
      stop();
      const data = { version: 1, duration: elapsed, browser: navigator.userAgent,
        viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
        nodes: document.getElementsByTagName("*").length, counts, samples };
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "interview-performance.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setRecording(false);
      setVisible(false);
    };
    return () => { clearTimeout(timeout); stop(); exportRef.current = null; };
  }, [recording]);

  if (!visible) return null;
  return <div style={{ position: "fixed", right: 16, bottom: 16, zIndex: 10000, padding: 10, background: "#fff", color: "#18312d", border: "1px solid #94a3b8", borderRadius: 8 }}>
    <button type="button" onClick={() => { if (recording) exportRef.current?.(); else setRecording(true); }}>{recording ? "导出性能记录（最多采样 60 秒）" : "开始性能采样"}</button>
    {!recording && <button type="button" onClick={() => setVisible(false)}>关闭</button>}
  </div>;
}
