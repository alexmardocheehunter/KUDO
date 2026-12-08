"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { friendlyError, isApiError, uploadPhoto } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Sheet, SheetBody } from "@/components/ui/Sheet";
import { useAsync } from "@/lib/ui/hooks";
import { decodeImage, exportSquare, type DecodedImage } from "@/lib/ui/image";

const V = 280; // côté du cadre de recadrage (px CSS) : tient sur un écran de 320 px

interface Loaded {
  decoded: DecodedImage;
  url: string;
}

/**
 * Recadrage carré + compression sur le téléphone avant l'envoi (canvas) : carré ≤ 512 px, ≤ ~150 Ko.
 * On déplace la photo avec le doigt, on zoome avec le curseur.
 */
export function PhotoCropper({
  file,
  onClose,
  onUploaded,
  onPickAnother,
}: {
  file: File | null;
  onClose: () => void;
  onUploaded: () => void;
  onPickAnother: () => void;
}) {
  return (
    <Sheet open={!!file} onClose={onClose} label="Recadrer ta photo de profil">
      {file && <CropperBody file={file} onClose={onClose} onUploaded={onUploaded} onPickAnother={onPickAnother} />}
    </Sheet>
  );
}

function CropperBody({
  file,
  onClose,
  onUploaded,
  onPickAnother,
}: {
  file: File;
  onClose: () => void;
  onUploaded: () => void;
  onPickAnother: () => void;
}) {
  const loaded = useAsync<Loaded>(async () => {
    const decoded = await decodeImage(file);
    return { decoded, url: URL.createObjectURL(file) };
  }, `${file.name}-${file.size}`);

  useEffect(() => {
    const d = loaded.data;
    return () => {
      if (d) {
        URL.revokeObjectURL(d.url);
        d.decoded.revoke();
      }
    };
  }, [loaded.data]);

  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; rejected: boolean } | null>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  const img = loaded.data?.decoded;
  const base = img ? V / Math.min(img.width, img.height) : 1;
  const dispW = img ? img.width * base * zoom : V;
  const dispH = img ? img.height * base * zoom : V;

  const clamp = (x: number, y: number, z: number) => {
    const mx = img ? Math.max(0, (img.width * base * z - V) / 2) : 0;
    const my = img ? Math.max(0, (img.height * base * z - V) / 2) : 0;
    return { x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) };
  };

  function onDown(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { px: e.clientX, py: e.clientY, x: pos.x, y: pos.y };
  }
  function onMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    setPos(clamp(d.x + (e.clientX - d.px), d.y + (e.clientY - d.py), zoom));
  }
  function onUp() {
    drag.current = null;
  }

  async function onValidate() {
    if (!img) return;
    setBusy(true);
    setError(null);
    try {
      const scale = base * zoom;
      const side = V / scale;
      const sx = Math.min(img.width - side, Math.max(0, img.width / 2 - pos.x / scale - side / 2));
      const sy = Math.min(img.height - side, Math.max(0, img.height / 2 - pos.y / scale - side / 2));
      const blob = await exportSquare(img, sx, sy, side);
      await uploadPhoto(blob);
      onUploaded();
    } catch (e) {
      setError({ message: friendlyError(e, "On n'a pas pu envoyer ta photo. Réessaie."), rejected: isApiError(e) && e.code === "photo_rejected" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetBody
      actions={
        error?.rejected ? (
          <>
            <Button variant="primary" size="lg" fullWidth icon="image" onClick={onPickAnother}>
              Choisir une autre photo
            </Button>
            <Button variant="ghost" size="md" fullWidth onClick={onClose}>
              Annuler
            </Button>
          </>
        ) : (
          <>
            <Button variant="primary" size="lg" fullWidth icon="check" loading={busy} disabled={!img} onClick={onValidate}>
              Valider la photo
            </Button>
            <Button variant="ghost" size="md" fullWidth onClick={onClose}>
              Annuler
            </Button>
          </>
        )
      }
    >
      <h2 className="text-center text-[28px] leading-tight text-fg">Cadre ta photo</h2>
      <p className="mt-2 mb-6 text-center text-[16px] text-muted">Glisse pour centrer ton visage. Elle sera visible par ta promo, en rond.</p>

      <div
        className="relative mx-auto touch-none overflow-hidden rounded-[28px] border border-line bg-surface select-none"
        style={{ width: V, height: V }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        role="img"
        aria-label="Zone de recadrage de la photo, glisse pour la déplacer"
      >
        {loaded.data && (
          // eslint-disable-next-line @next/next/no-img-element -- aperçu local (blob:) de la photo choisie
          <img
            src={loaded.data.url}
            alt=""
            draggable={false}
            style={{
              position: "absolute",
              maxWidth: "none",
              width: dispW / zoom,
              height: dispH / zoom,
              left: V / 2 - dispW / zoom / 2,
              top: V / 2 - dispH / zoom / 2,
              transform: `translate3d(${pos.x}px, ${pos.y}px, 0) scale(${zoom})`,
              transformOrigin: "center",
            }}
          />
        )}
        {/* Guide circulaire : ce qui reste visible dans l'appli */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-3 rounded-full border-2 border-white/90"
          style={{ boxShadow: "0 0 0 400px rgb(0 0 0 / 0.5)" }}
        />
        {loaded.loading && <div className="fl-skeleton absolute inset-0 rounded-none" />}
      </div>

      <div className="mx-auto mt-6 flex max-w-[280px] items-center gap-3">
        <span className="text-[13px] text-muted">Zoom</span>
        <input
          type="range"
          min={1}
          max={3}
          step={0.02}
          value={zoom}
          aria-label="Zoom de la photo"
          onChange={(e) => {
            const z = Number(e.target.value);
            setZoom(z);
            setPos((p) => clamp(p.x, p.y, z));
          }}
          className="h-11 flex-1 accent-[var(--accent)]"
        />
      </div>

      {(error || loaded.error !== undefined) && (
        <p role="alert" className="mx-auto mt-4 max-w-sm rounded-2xl border border-danger px-4 py-3 text-center text-[15px] text-danger">
          {error?.message ?? "Impossible de lire cette image. Essaie une autre photo."}
        </p>
      )}
    </SheetBody>
  );
}
