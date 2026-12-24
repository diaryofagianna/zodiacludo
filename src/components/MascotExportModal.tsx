import React, { useEffect, useRef, useState } from 'react';
import { Download, Grid2x2, Loader2, X } from 'lucide-react';
import { SEAT_THEMES, type SeatIndex } from '../game/boardGeometry.ts';
import { CHARACTER_IDS, type CharacterId } from '../game/characters.ts';
import { I18N, type Lang } from '../i18n.ts';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';

const DISPLAY_SEATS: SeatIndex[] = [3, 2, 0, 1];
const EXPORT_SIZES = [256, 512, 1024] as const;
type ExportSize = (typeof EXPORT_SIZES)[number];

interface MascotExportModalProps {
  open: boolean;
  lang: Lang;
  initialSeat?: SeatIndex;
  onClose: () => void;
}

function triggerDownload(href: string, filename: string, revoke?: () => void): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  if (revoke) {
    window.setTimeout(revoke, 1000);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export const MascotExportModal: React.FC<MascotExportModalProps> = ({
  open,
  lang,
  initialSeat = 3,
  onClose,
}) => {
  const [seat, setSeat] = useState<SeatIndex>(initialSeat);
  const [size, setSize] = useState<ExportSize>(512);
  const [images, setImages] = useState<Partial<Record<CharacterId, string>>>({});
  const [doneCount, setDoneCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [renderFailed, setRenderFailed] = useState(false);

  const t = I18N[lang];
  const total = CHARACTER_IDS.length;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let session: { dispose: () => void } | null = null;

    setImages({});
    setDoneCount(0);
    setLoading(true);
    setRenderFailed(false);

    const run = async () => {
      try {
        const mod = await import('../scene/characterAvatarSnapshots.ts');
        if (cancelled) return;
        const created = mod.createMascotExportSession(size);
        if (!created) {
          setRenderFailed(true);
          setLoading(false);
          return;
        }
        session = created;

        const next: Partial<Record<CharacterId, string>> = {};
        let completed = 0;
        let anySuccess = false;

        for (const charId of CHARACTER_IDS) {
          if (cancelled) break;
          const url = await created.render(seat, charId, 0.34);
          if (cancelled) break;
          completed += 1;
          setDoneCount(completed);
          if (url) {
            next[charId] = url;
            anySuccess = true;
            setImages({ ...next });
          }
        }

        if (!cancelled) {
          setRenderFailed(!anySuccess);
          setLoading(false);
        }
      } catch {
        if (!cancelled) {
          setRenderFailed(true);
          setLoading(false);
        }
      } finally {
        session?.dispose();
        session = null;
      }
    };

    void run();

    return () => {
      cancelled = true;
      session?.dispose();
    };
  }, [open, seat, size]);

  const containerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(open, containerRef);

  if (!open) return null;

  const seatSlug = t.seatShortNames[seat].replace(/\s+/g, '-');

  const handleDownloadOne = (charId: CharacterId) => {
    const url = images[charId];
    if (!url) return;
    triggerDownload(url, `zodiac-ludo-${charId}-${seatSlug}-${size}.png`);
  };

  const handleDownloadAll = async () => {
    if (exporting || loading) return;
    setExporting(true);
    try {
      for (const charId of CHARACTER_IDS) {
        const url = images[charId];
        if (!url) continue;
        triggerDownload(url, `zodiac-ludo-${charId}-${seatSlug}-${size}.png`);
        await new Promise((r) => window.setTimeout(r, 140));
      }
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadSheet = async () => {
    if (exporting || loading) return;
    setExporting(true);
    try {
      const cols = 4;
      const rows = Math.ceil(CHARACTER_IDS.length / cols);
      const cell = Math.min(size, 512);
      const pad = Math.round(cell * 0.08);
      const labelH = Math.round(cell * 0.14);

      const sheet = document.createElement('canvas');
      sheet.width = cols * cell + (cols + 1) * pad;
      sheet.height = rows * (cell + labelH) + (rows + 1) * pad;
      const ctx = sheet.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, sheet.width, sheet.height);
      ctx.font = `700 ${Math.round(cell * 0.085)}px "Be Vietnam Pro", "Segoe UI", "Noto Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let i = 0; i < CHARACTER_IDS.length; i++) {
        const charId = CHARACTER_IDS[i];
        const url = images[charId];
        if (!url) continue;
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = pad + col * (cell + pad);
        const y = pad + row * (cell + labelH + pad);
        const img = await loadImage(url);
        ctx.drawImage(img, x, y, cell, cell);
        ctx.fillStyle = '#321E14';
        ctx.fillText(t.characterNames[charId].toLowerCase(), x + cell / 2, y + cell + labelH / 2);
      }

      const filename = `zodiac-ludo-mascots-${seatSlug}-${cell}px.png`;
      if (typeof sheet.toBlob === 'function') {
        sheet.toBlob((blob) => {
          if (!blob) {
            triggerDownload(sheet.toDataURL('image/png'), filename);
            return;
          }
          const objectUrl = URL.createObjectURL(blob);
          triggerDownload(objectUrl, filename, () => URL.revokeObjectURL(objectUrl));
        }, 'image/png');
      } else {
        triggerDownload(sheet.toDataURL('image/png'), filename);
      }
    } finally {
      setExporting(false);
    }
  };

  const hasAnyImage = Object.keys(images).length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mascot-export-title"
      ref={containerRef}
      tabIndex={-1}
      className="absolute inset-0 z-50 flex items-center justify-center safe-frame bg-[#321E14]/55 pointer-events-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-full flex flex-col overflow-hidden bg-[#FAF0DC] border-2 border-[#321E14] rounded-3xl shadow-2xl text-[#321E14]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-7 py-3.5 sm:py-4 border-b border-[#321E14]/20 shrink-0">
          <div className="min-w-0">
            <h2
              id="mascot-export-title"
              className="font-display text-lg sm:text-2xl font-extrabold text-[#321E14] truncate"
            >
              {t.mascotExportTitle}
            </h2>
            <p className="text-xs font-medium text-[#5B4435] truncate">
              {t.mascotExportHint}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.rulesCloseAria}
            className="w-10 h-10 flex items-center justify-center rounded-xl bg-[#E8EFCF] border border-[#321E14]/30 text-[#321E14] hover:bg-[#FAD282] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Controls: seat color + resolution */}
        <div className="px-4 sm:px-7 py-3 border-b border-[#321E14]/15 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-[#FFF9ED]">
          <div className="flex items-center gap-1.5 flex-wrap">
            {DISPLAY_SEATS.map((s) => {
              const active = seat === s;
              const theme = SEAT_THEMES[s];
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSeat(s)}
                  aria-pressed={active}
                  className={`h-9 px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#321E14] border-[#321E14] text-[#FAF0DC]'
                      : 'bg-[#FAF0DC] border-[#321E14]/25 text-[#321E14] hover:bg-[#FAD282]'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-[#FAF0DC]/70 shrink-0"
                    style={{ backgroundColor: theme.primary }}
                    aria-hidden="true"
                  />
                  <span>{t.seatShortNames[s]}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-xl bg-[#FAF0DC] border border-[#321E14]/25">
            {EXPORT_SIZES.map((opt) => {
              const active = size === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setSize(opt)}
                  aria-pressed={active}
                  className={`h-8 px-2.5 rounded-[10px] text-xs font-bold font-mono transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#321E14] text-[#FAF0DC]'
                      : 'text-[#321E14]/80 hover:bg-[#FAD282]'
                  }`}
                >
                  {opt}px
                </button>
              );
            })}
          </div>
        </div>

        {/* Grid preview */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-4 sm:px-7 py-4">
          {renderFailed ? (
            <div className="py-12 text-center text-sm font-semibold text-[#5B4435]">
              {t.mascotExportError}
            </div>
          ) : (
            <div className="grid grid-cols-2 min-[420px]:grid-cols-3 sm:grid-cols-4 gap-2.5">
              {CHARACTER_IDS.map((charId) => {
                const url = images[charId];
                const name = t.characterNames[charId];
                return (
                  <button
                    key={charId}
                    type="button"
                    disabled={!url}
                    onClick={() => handleDownloadOne(charId)}
                    aria-label={t.mascotExportOne(name)}
                    title={t.mascotExportOne(name)}
                    className="group relative flex flex-col items-center gap-1.5 p-2 rounded-2xl bg-[#FFF9ED] border border-[#321E14]/20 hover:border-[#321E14] hover:bg-[#FAD282]/35 transition-colors cursor-pointer disabled:cursor-wait"
                  >
                    <div className="w-full aspect-square rounded-xl bg-[repeating-conic-gradient(#EFE5D1_0%_25%,#FAF0DC_0%_50%)] bg-[length:14px_14px] border border-[#321E14]/10 flex items-center justify-center overflow-hidden">
                      {url ? (
                        <img
                          src={url}
                          alt={name}
                          draggable={false}
                          className="w-full h-full object-contain transition-transform group-hover:scale-105"
                        />
                      ) : (
                        <Loader2 className="w-5 h-5 animate-spin text-[#5B4435]/60" />
                      )}
                    </div>
                    <div className="w-full flex items-center justify-between gap-1 px-0.5">
                      <span className="text-[11px] font-bold text-[#321E14] truncate normal-case">
                        {name}
                      </span>
                      <Download className="w-3.5 h-3.5 text-[#5B4435] group-hover:text-[#321E14] shrink-0" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="px-4 sm:px-7 py-3.5 border-t border-[#321E14]/20 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-xs font-semibold text-[#5B4435] flex items-center gap-2">
            {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{loading ? t.mascotExportRendering(doneCount, total) : `${Object.keys(images).length}/${total} png`}</span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={!hasAnyImage || loading || exporting}
              onClick={handleDownloadSheet}
              className="h-10 px-4 rounded-xl bg-[#FAD282] border border-[#321E14]/45 text-[#321E14] font-bold text-xs inline-flex items-center gap-1.5 hover:bg-[#F5C569] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <Grid2x2 className="w-4 h-4" />
              <span>{t.mascotExportSheet}</span>
            </button>
            <button
              type="button"
              disabled={!hasAnyImage || loading || exporting}
              onClick={handleDownloadAll}
              className="h-10 px-4 rounded-xl bg-[#C43C34] border border-[#321E14] text-[#FAF0DC] font-bold text-xs inline-flex items-center gap-1.5 hover:bg-[#A93229] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>{t.mascotExportAll}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MascotExportModal;
