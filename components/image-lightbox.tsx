"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface ImageLightboxProps {
  src: string;
  alt: string;
  title?: string;
  onClose: () => void;
}

export function ImageLightbox({ src, alt, title, onClose }: ImageLightboxProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [fitScale, setFitScale] = useState(1);
  const [scale, setScale] = useState("fit");
  const [loaded, setLoaded] = useState(false);
  const imageName = title || alt || "图片";

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus();
    };
  }, [onClose]);

  useEffect(() => {
    const area = areaRef.current;
    if (!area || !dimensions.width || !dimensions.height) return;
    const updateFit = () => setFitScale(Math.min(1, (area.clientWidth - 32) / dimensions.width, (area.clientHeight - 32) / dimensions.height));
    updateFit();
    const observer = new ResizeObserver(updateFit);
    observer.observe(area);
    return () => observer.disconnect();
  }, [dimensions]);

  const imageScale = scale === "fit" ? fitScale : Number(scale);

  const handleDownload = async () => {
    let url = src;
    try {
      const response = await fetch(src);
      if (!response.ok) throw new Error("Download failed");
      url = URL.createObjectURL(await response.blob());
    } catch {
      url = src;
    }
    const link = document.createElement("a");
    link.href = url;
    link.download = imageName;
    link.click();
    if (url !== src) setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return createPortal(
    <div className="image-lightbox" role="dialog" aria-modal="true" aria-label={imageName} onClick={onClose}>
      <div className="image-lightbox-toolbar" onClick={event => event.stopPropagation()}>
        <span className="image-lightbox-kind">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 17 5-5 3 3 3-3 5 5"/></svg>
          图片
        </span>
        <div className="image-lightbox-actions">
          <select aria-label="图片缩放比例" value={scale} onChange={event => setScale(event.target.value)}>
            <option value="fit">{Math.round(fitScale * 100)}%（适应）</option>
            <option value="0.5">50%</option>
            <option value="1">100%</option>
            <option value="1.5">150%</option>
            <option value="2">200%</option>
          </select>
          <button type="button" className="image-lightbox-icon-button" onClick={handleDownload} aria-label="下载图片" title="下载图片">
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m-4-4 4 4 4-4M4 20h16"/></svg>
          </button>
          <button ref={closeRef} type="button" className="image-lightbox-icon-button" onClick={onClose} aria-label="关闭">
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
      </div>
      <div className="image-lightbox-image-area" ref={areaRef} onClick={event => event.stopPropagation()}>
        {!loaded && <span className="image-lightbox-placeholder">加载中…</span>}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} className={loaded ? "is-loaded" : ""} style={dimensions.width ? { width: dimensions.width * imageScale, height: dimensions.height * imageScale } : undefined} onClick={() => setScale(scale === "fit" ? "1" : "fit")} onLoad={event => { setDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight }); setLoaded(true); }} />
      </div>
      <div className="image-lightbox-caption">{imageName}</div>
    </div>,
    document.body,
  );
}
