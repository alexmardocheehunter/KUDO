"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { friendlyError, isApiError } from "@/lib/api";
import { deletePhoto, uploadPhoto } from "@/lib/api/endpoints";
import { Button, IconButton } from "@/components/ui/Button";
import { Sheet, SheetBody } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { useApp } from "./AppProvider";

/** Côté de la zone de recadrage affichée (px CSS) et de la photo envoyée (px). Le serveur accepte 64 à 1024 px, 300 Ko maximum. */
const VIEW = 288;
const OUT_SIZES = [512, 384];
const QUALITIES = [0.86, 0.78, 0.7, 0.6, 0.5];
const TARGET_BYTES = 150 * 1024;
const SERVER_MAX_BYTES = 290 * 1024;
const MIN_SOURCE_SIDE = 200;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_ZOOM = 4;

interface Source {
  bitmap: CanvasImageSource;
  width: number;
  height: number;
}

async function loadSource(file: File): Promise<Source> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) && file.type !== "") {
    throw new Error("Choisis une photo JPEG, PNG ou WebP.");
  }
  if (file.size > MAX_FILE_BYTES) throw new Error("Cette image est trop lourde (20 Mo maximum).");
  let source: Source;
  try {
    // « from-image » applique l'orientation EXIF : une photo prise en portrait n'arrive pas couchée.
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    source = { bitmap: bmp, width: bmp.width, height: bmp.height };
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      source = { bitmap: img, width: img.naturalWidth, height: img.naturalHeight };
    } catch {
      throw new Error("Impossible de lire cette image. Essaie une autre photo.");
    } finally {
      // l'image est décodée : on peut libérer l'URL (le bitmap reste utilisable)
      setTimeout(() => URL.revokeObjectURL(url), 0);
    }
  }
  if (Math.min(source.width, source.height) < MIN_SOURCE_SIDE) throw new Error("Photo trop petite : 200 px minimum de chaque côté.");
  return source;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Dessine la partie visible de la photo dans un carré de `size` px (le même calcul sert à l'écran et à l'export). */
function draw(ctx: CanvasRenderingContext2D, src: Source, size: number, zoom: number, off: { x: number; y: number }) {
  const k = size / VIEW;
  const scale = (VIEW / Math.min(src.width, src.height)) * zoom * k;
  const w = src.width * scale;
  const h = src.height * scale;
  ctx.fillStyle = "#ffffff"; // fond blanc : un PNG transparent ne devient pas noir en JPEG
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src.bitmap, size / 2 + off.x * k - w / 2, size / 2 + off.y * k - h / 2, w, h);
}

function limitOffset(src: Source, zoom: number, off: { x: number; y: number }) {
  const scale = (VIEW / Math.min(src.width, src.height)) * zoom;
  const mx = Math.max(0, (src.width * scale - VIEW) / 2);
  const my = Math.max(0, (src.height * scale - VIEW) / 2);
  return { x: clamp(off.x, -mx, mx), y: clamp(off.y, -my, my) };
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

/** Exporte un JPEG carré, le plus net possible tout en restant léger (~150 Ko). Les métadonnées (GPS…) sont perdues par construction. */
async function exportBlob(src: Source, zoom: number, off: { x: number; y: number }): Promise<Blob> {
  let smallest: Blob | null = null;
  for (const size of OUT_SIZES) {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) break;
    draw(ctx, src, size, zoom, off);
    for (const q of QUALITIES) {
      const blob = await toBlob(canvas, q);
      if (!blob) continue;
      if (blob.size <= TARGET_BYTES) return blob;
      if (!smallest || blob.size < smallest.size) smallest = blob;
    }
  }
  if (smallest && smallest.size <= SERVER_MAX_BYTES) return smallest;
  throw new Error("Impossible de préparer cette photo. Essaie une autre image.");
}

function EditorBody({ hasPhoto, onClose }: { hasPhoto: boolean; onClose: () => void }) {
  const { refreshMe } = useApp();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  const [src, setSrc] = useState<Source | null>(null);
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);

  // Redessine l'aperçu à chaque changement.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !src) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = VIEW * dpr;
    canvas.height = VIEW * dpr;
    const ctx = canvas.getContext("2d");
    if (ctx) draw(ctx, src, VIEW * dpr, zoom, off);
  }, [src, zoom, off]);

  const setZoomClamped = useCallback(
    (z: number) => {
      if (!src) return;
      const next = clamp(z, 1, MAX_ZOOM);
      setZoom(next);
      setOff((o) => limitOffset(src, next, o));
    },
    [src],
  );

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const s = await loadSource(file);
      setSrc(s);
      setZoom(1);
      setOff({ x: 0, y: 0 });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom };
    }
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev || !src) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current.dist > 0) setZoomClamped(pinch.current.zoom * (d / pinch.current.dist));
      return;
    }
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    setOff((o) => limitOffset(src, zoom, { x: o.x + dx, y: o.y + dy }));
  }
  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  }
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!src) return;
    const step = 12;
    const move = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (move) {
      e.preventDefault();
      setOff((o) => limitOffset(src, zoom, { x: o.x + move[0], y: o.y + move[1] }));
    } else if (e.key === "+" || e.key === "=") setZoomClamped(zoom + 0.2);
    else if (e.key === "-") setZoomClamped(zoom - 0.2);
  }

  async function save() {
    if (!src) return;
    setBusy("save");
    setError(null);
    try {
      const blob = await exportBlob(src, zoom, off);
      await uploadPhoto(blob);
      await refreshMe();
      toast("Photo enregistrée");
      onClose();
    } catch (e) {
      setError(isApiError(e) ? friendlyError(e) : e instanceof Error ? e.message : friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy("remove");
    setError(null);
    try {
      await deletePhoto();
      await refreshMe();
      toast("Photo supprimée");
      onClose();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  const input = (
    <input
      ref={fileRef}
      type="file"
      accept="image/jpeg,image/png,image/webp,image/*"
      className="sr-only"
      tabIndex={-1}
      onChange={(e) => {
        void onFile(e.target.files?.[0]);
        e.target.value = ""; // permet de rechoisir le même fichier
      }}
    />
  );

  return (
    <SheetBody
      actions={
        <>
          {src ? (
            <>
              <Button variant="primary" size="lg" fullWidth loading={busy === "save"} disabled={busy !== null} onClick={save}>
                Enregistrer ma photo
              </Button>
              <Button variant="ghost" size="md" fullWidth disabled={busy !== null} onClick={() => fileRef.current?.click()}>
                Choisir une autre photo
              </Button>
            </>
          ) : (
            <Button variant="primary" size="lg" fullWidth onClick={() => fileRef.current?.click()}>
              Choisir une photo
            </Button>
          )}
          {hasPhoto && !src && (
            <Button variant="danger" size="md" fullWidth icon="trash" loading={busy === "remove"} disabled={busy !== null} onClick={remove}>
              Supprimer ma photo
            </Button>
          )}
        </>
      }
    >
      {input}
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-[28px] leading-[1.15] text-fg-strong">{src ? "Recadre ta photo" : "Ta photo de profil"}</h2>
        <IconButton icon="x" label="Fermer" onClick={onClose} />
      </div>

      {src ? (
        <>
          <p className="mt-2 text-[15px] text-muted">Fais glisser pour centrer ton visage, pince ou utilise le zoom pour ajuster.</p>
          <div
            role="group"
            tabIndex={0}
            aria-label="Zone de recadrage : flèches pour déplacer, plus et moins pour zoomer"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onWheel={(e) => setZoomClamped(zoom - e.deltaY * 0.002)}
            onKeyDown={onKeyDown}
            className="relative mx-auto mt-5 touch-none overflow-hidden rounded-[var(--r-lg)] bg-tint outline-offset-4 select-none"
            style={{ width: VIEW, height: VIEW, cursor: "grab" }}
          >
            <canvas ref={canvasRef} aria-hidden="true" style={{ width: VIEW, height: VIEW, display: "block" }} />
            {/* Masque rond : c'est ainsi que la photo s'affichera partout dans Kudo. */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full"
              style={{ boxShadow: "0 0 0 999px rgb(30 18 12 / 0.55)", border: "2px solid rgb(255 255 255 / 0.9)" }}
            />
          </div>
          <label className="mx-auto mt-5 flex items-center gap-3 text-[14px] text-muted" style={{ width: VIEW }}>
            <span>Zoom</span>
            <input
              type="range"
              min={1}
              max={MAX_ZOOM}
              step={0.01}
              value={zoom}
              onChange={(e) => setZoomClamped(Number(e.target.value))}
              className="h-11 flex-1 accent-[var(--acc)]"
            />
          </label>
        </>
      ) : (
        <div className="mt-4 space-y-3 text-[16px] leading-relaxed text-muted">
          <p>Une photo de toi, de face, où l&apos;on voit bien ton visage : c&apos;est elle que ta communauté verra à côté de ton prénom.</p>
          <ul className="list-disc space-y-1 pl-5 text-[15px]">
            <li>Seuls les membres de ta communauté la voient.</li>
            <li>Seulement toi, sur la photo. Rien d&apos;inapproprié : l&apos;équipe vérifie et la communauté peut signaler.</li>
            <li>Tu pourras la changer ou la supprimer quand tu veux.</li>
          </ul>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-4 text-[15px] text-danger">
          {error}
        </p>
      )}
    </SheetBody>
  );
}

/** Fenêtre « Ma photo » : choisir, recadrer (carré, masque rond), enregistrer ou supprimer. */
export function PhotoEditor({ open, onClose, hasPhoto }: { open: boolean; onClose: () => void; hasPhoto: boolean }) {
  return (
    <Sheet open={open} onClose={onClose} label="Ma photo de profil">
      <EditorBody hasPhoto={hasPhoto} onClose={onClose} />
    </Sheet>
  );
}
