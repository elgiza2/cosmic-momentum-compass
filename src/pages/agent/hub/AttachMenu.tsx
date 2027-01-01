import { useEffect, useRef, useState } from "react";
import { Camera, Image as ImageIcon, Paperclip, PlayCircle, Plus } from "lucide-react";
import { toast } from "sonner";
import { recentPhotosForSheet, recentPhotoToFile, rememberPhotos, type RecentPhoto } from "@/lib/chat/recentPhotos";
import "@/styles/composer-sheet.css";

/** The composer's + control: clean anchored menu above the composer (Camera / Photos / Videos / Files). */
export function AttachMenu({ ar, disabled, onFiles, label, accept }: {
  ar: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  label?: string;
  accept?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [photos, setPhotos] = useState<RecentPhoto[]>([]);
  const fileIn = useRef<HTMLInputElement>(null);
  const camIn = useRef<HTMLInputElement>(null);
  const mediaIn = useRef<HTMLInputElement>(null);
  const videoIn = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const addFiles = (list: FileList | null) => {
    if (!list?.length) return;
    const picked = Array.from(list);
    onFiles(picked);
    void rememberPhotos(picked).then(setPhotos);
  };
  const pick = (input: React.RefObject<HTMLInputElement | null>) => { input.current?.click(); setOpen(false); };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); setOpen(false); btnRef.current?.focus(); return; }
      if (!popRef.current) return;
      const items = Array.from(popRef.current.querySelectorAll<HTMLButtonElement>("button"));
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const n = e.key === "ArrowDown" ? (i + 1) % items.length : (i - 1 + items.length) % items.length; items[n]?.focus(); }
      else if (e.key === "Home") { e.preventDefault(); items[0]?.focus(); }
      else if (e.key === "End") { e.preventDefault(); items[items.length - 1]?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    requestAnimationFrame(() => popRef.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus());
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    // Listen only after the opening tap has fully finished, so that tap can never close it.
    const close = (e: Event) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (target instanceof Element && target.closest(".cx-attachment-backdrop")) return;
      if (btnRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setOpen(false);
    };
    const timer = window.setTimeout(() => document.addEventListener("pointerdown", close, true), 0);
    return () => { window.clearTimeout(timer); document.removeEventListener("pointerdown", close, true); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    void recentPhotosForSheet().then((rows) => { if (active) setPhotos(rows); }).catch(() => { if (active) setPhotos([]); });
    return () => { active = false; };
  }, [open]);

  const attachPhoto = async (photo: RecentPhoto) => {
    try { onFiles([await recentPhotoToFile(photo)]); setOpen(false); }
    catch { toast.error(ar ? "مش قادر يضيف الصورة دي" : "Could not attach that photo"); }
  };

  return (
    <div className="cx-plus-wrap" ref={wrapRef}>
      <input ref={fileIn} type="file" multiple hidden {...(accept ? { accept } : {})} onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
      <input ref={camIn} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
      <input ref={mediaIn} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
      <input ref={videoIn} type="file" accept="video/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
      <button ref={btnRef} type="button" className="cx-circle cx-plus-bare" aria-label={label || "More"} aria-haspopup="menu" aria-expanded={open} data-pressed={pressed || undefined} disabled={disabled} onPointerDown={() => setPressed(true)} onPointerUp={() => setPressed(false)} onPointerLeave={() => setPressed(false)} onPointerCancel={() => setPressed(false)} onClick={() => setOpen((o) => !o)}><Plus size={18} /></button>
      {open && (
        <div ref={popRef} className="cx-plus-pop" role="menu" aria-label={ar ? "إرفاق" : "Attach"}>
          <button type="button" role="menuitem" className="cx-pop-row" onClick={() => pick(camIn)}><i><Camera size={20} /></i><span>{ar ? "الكاميرا" : "Camera"}</span></button>
          <button type="button" role="menuitem" className="cx-pop-row" onClick={() => pick(mediaIn)}><i><ImageIcon size={20} /></i><span>{ar ? "الصور" : "Photos"}</span></button>
          <button type="button" role="menuitem" className="cx-pop-row" onClick={() => pick(videoIn)}><i><PlayCircle size={20} /></i><span>{ar ? "الفيديوهات" : "Videos"}</span></button>
          <button type="button" role="menuitem" className="cx-pop-row" onClick={() => pick(fileIn)}><i><Paperclip size={20} /></i><span>{ar ? "الملفات" : "Files"}</span></button>
          {photos.length > 0 && <div className="cx-pop-thumbs cx-pop-recent">{photos.slice(0, 6).map((p) => <button type="button" role="menuitem" key={p.id} aria-label={p.name} onClick={() => void attachPhoto(p)}><img src={p.dataUrl} alt="" /></button>)}</div>}
        </div>
      )}
    </div>
  );
}
