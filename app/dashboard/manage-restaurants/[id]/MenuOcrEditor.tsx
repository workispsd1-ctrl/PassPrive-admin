"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  Loader2,
  PanelLeft,
  Plus,
  ScanText,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import ImageLightboxModal from "@/components/ImageLightboxModal";
import { showToast } from "@/hooks/useToast";
import {
  MenuItem,
  MenuSection,
  MenuVariant,
  RestaurantMenuJson,
  saveRestaurantMenuJson,
} from "@/lib/restaurantAdmin";

type Props = {
  restaurantId: string;
  apiBase: string;
  menuImages: string[];
  savedMenuJson: RestaurantMenuJson | null;
  onSaved: (updated: RestaurantMenuJson) => void;
};

function makeId(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function cloneSections(sections: MenuSection[]): MenuSection[] {
  return sections.map((s) => ({
    ...s,
    subcategories: [...(s.subcategories || [])],
    items: (s.items || []).map((i) => ({
      ...i,
      variants: [...(i.variants || [])],
      image_urls: [...(i.image_urls || [])],
    })),
  }));
}

function mergeMenuSections(existing: MenuSection[], incoming: MenuSection[]): MenuSection[] {
  const norm = (s: string) => s.trim().toLowerCase();
  const out = cloneSections(existing);

  for (const sec of incoming) {
    const match = out.find(
      (x) => norm(x.name) === norm(sec.name) && (x.group || "Kitchen") === (sec.group || "Kitchen")
    );
    if (match) {
      const subIdRemap = new Map<string, string>();
      const existingSubByName = new Map(match.subcategories.map((sub) => [norm(sub.name), sub]));
      for (const sub of sec.subcategories || []) {
        const found = existingSubByName.get(norm(sub.name));
        if (found) {
          subIdRemap.set(sub.id, found.id);
        } else {
          match.subcategories.push(sub);
          existingSubByName.set(norm(sub.name), sub);
          subIdRemap.set(sub.id, sub.id);
        }
      }

      const existingKeys = new Set(match.items.map((i) => `${norm(i.name)}|${i.subcategory_id || ""}`));
      for (const item of sec.items) {
        const mappedSubId = item.subcategory_id ? subIdRemap.get(item.subcategory_id) || item.subcategory_id : null;
        const key = `${norm(item.name)}|${mappedSubId || ""}`;
        if (!existingKeys.has(key)) {
          match.items.push({ ...item, subcategory_id: mappedSubId });
          existingKeys.add(key);
        }
      }
    } else {
      out.push(cloneSections([sec])[0]);
    }
  }
  return out;
}

export default function MenuOcrEditor({
  restaurantId,
  apiBase,
  menuImages,
  savedMenuJson,
  onSaved,
}: Props) {
  const savedSections = useMemo(() => savedMenuJson?.sections || [], [savedMenuJson]);
  const savedItemCount = useMemo(
    () => savedSections.reduce((acc, s) => acc + (s.items?.length || 0), 0),
    [savedSections]
  );

  const [draftSections, setDraftSections] = useState<MenuSection[]>(() => cloneSections(savedSections));
  const [isOcrDraft, setIsOcrDraft] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showSavedPreview, setShowSavedPreview] = useState(false);
  const [ocrNotes, setOcrNotes] = useState<string[]>([]);
  const [uploadedOcrPreviews, setUploadedOcrPreviews] = useState<string[]>([]);
  const [showSideBySide, setShowSideBySide] = useState(false);
  const [activePreviewIdx, setActivePreviewIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const previewImages = useMemo(
    () => (uploadedOcrPreviews.length > 0 ? uploadedOcrPreviews : menuImages),
    [uploadedOcrPreviews, menuImages]
  );

  useEffect(() => {
    if (activePreviewIdx >= previewImages.length) {
      setActivePreviewIdx(0);
    }
  }, [previewImages.length, activePreviewIdx]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxOpen(false);
      if (e.key === "ArrowLeft" && previewImages.length > 1) {
        setActivePreviewIdx((prev) => (prev - 1 + previewImages.length) % previewImages.length);
      }
      if (e.key === "ArrowRight" && previewImages.length > 1) {
        setActivePreviewIdx((prev) => (prev + 1) % previewImages.length);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxOpen, previewImages.length]);

  useEffect(() => {
    if (!isOcrDraft) {
      setDraftSections(cloneSections(savedSections));
    }
  }, [savedSections, isOcrDraft]);

  const draftItemCount = useMemo(
    () => draftSections.reduce((acc, s) => acc + (s.items?.length || 0), 0),
    [draftSections]
  );

  const runOcr = async (payload: { image_urls?: string[]; files?: { name: string; type: string; data: string }[] }) => {
    setScanning(true);
    setOcrNotes([]);
    try {
      const res = await fetch(`${apiBase}/api/menu-ocr/extract`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          restaurant_id: restaurantId,
          ...payload,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || "Menu OCR failed.");
      }

      const extracted: MenuSection[] = Array.isArray(json.sections) ? json.sections : [];
      setDraftSections(cloneSections(extracted));
      setIsOcrDraft(true);
      setShowSideBySide(true);
      if (Array.isArray(json.errors) && json.errors.length > 0) {
        setOcrNotes(json.errors);
      }

      const count = extracted.reduce((acc, s) => acc + (s.items?.length || 0), 0);
      showToast({
        type: "success",
        title: "Menu OCR complete",
        description: `Extracted ${count} dish${count === 1 ? "" : "es"} across ${extracted.length} section${extracted.length === 1 ? "" : "s"}. Review and save below.`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to run OCR";
      showToast({ type: "error", title: "OCR failed", description: msg });
    } finally {
      setScanning(false);
    }
  };

  const handleScanExistingImages = () => {
    if (!menuImages.length) {
      showToast({
        type: "error",
        title: "No menu images",
        description: "Upload menu images first or pick files directly using Upload for OCR.",
      });
      return;
    }
    setUploadedOcrPreviews([]);
    setActivePreviewIdx(0);
    void runOcr({ image_urls: menuImages });
  };

  const handleUploadFilesForOcr = async (fileList: FileList | null) => {
    const files = Array.from(fileList || []).slice(0, 10);
    if (!files.length) return;
    try {
      const encoded = await Promise.all(
        files.map(async (f) => ({
          name: f.name,
          type: f.type,
          data: await fileToBase64(f),
        }))
      );
      const imagePreviews = encoded
        .filter((f) => f.type.startsWith("image/") || f.data.startsWith("data:image/"))
        .map((f) => f.data);
      setUploadedOcrPreviews(imagePreviews);
      setActivePreviewIdx(0);
      await runOcr({ files: encoded });
    } catch (err: unknown) {
      showToast({
        type: "error",
        title: "File read error",
        description: err instanceof Error ? err.message : "Could not read selected files.",
      });
    }
  };

  const handleSave = async (mode: "replace" | "merge") => {
    const sectionsToSave =
      mode === "merge" && savedSections.length > 0
        ? mergeMenuSections(savedSections, draftSections)
        : draftSections;

    const cleanedSections = sectionsToSave
      .map((sec) => ({
        ...sec,
        name: sec.name.trim() || "Menu",
        items: sec.items
          .map((item) => ({
            ...item,
            name: item.name.trim(),
            price: item.variants.length
              ? Math.min(...item.variants.map((v) => Number(v.price) || 0))
              : Math.max(0, Number(item.price) || 0),
          }))
          .filter((item) => item.name.length > 0),
      }))
      .filter((sec) => sec.items.length > 0);

    setSaving(true);
    try {
      const saved = await saveRestaurantMenuJson(restaurantId, cleanedSections, menuImages);
      setIsOcrDraft(false);
      setDraftSections(cloneSections(saved.sections));
      onSaved(saved);

      // Auto-sync embeddings in background
      fetch(`${apiBase}/api/ai-chat/admin/sync-embeddings`, { method: "POST" }).catch(() => {});

      const totalSaved = saved.sections.reduce((acc, s) => acc + s.items.length, 0);
      showToast({
        type: "success",
        title: "Verified menu saved",
        description: `Saved ${totalSaved} menu item${totalSaved === 1 ? "" : "s"} to restaurants.menu_json and queued embedding sync.`,
      });
    } catch (err: unknown) {
      showToast({
        type: "error",
        title: "Save failed",
        description: err instanceof Error ? err.message : "Could not save menu_json.",
      });
    } finally {
      setSaving(false);
    }
  };

  const updateSection = (secIdx: number, patch: Partial<MenuSection>) => {
    setDraftSections((prev) => prev.map((s, i) => (i === secIdx ? { ...s, ...patch } : s)));
  };

  const removeSection = (secIdx: number) => {
    setDraftSections((prev) => prev.filter((_, i) => i !== secIdx));
  };

  const addSection = () => {
    setDraftSections((prev) => [
      ...prev,
      {
        id: makeId("sec"),
        name: "New Section",
        description: null,
        group: "Kitchen",
        subcategories: [],
        items: [],
      },
    ]);
  };

  const addItem = (secIdx: number) => {
    const newItem: MenuItem = {
      id: makeId("itm"),
      name: "",
      description: null,
      price: 0,
      variants: [],
      is_veg: false,
      is_bestseller: false,
      is_available: true,
      subcategory_id: null,
      image_urls: [],
    };
    setDraftSections((prev) =>
      prev.map((s, i) => (i === secIdx ? { ...s, items: [...s.items, newItem] } : s))
    );
  };

  const updateItem = (secIdx: number, itemIdx: number, patch: Partial<MenuItem>) => {
    setDraftSections((prev) =>
      prev.map((s, si) =>
        si === secIdx
          ? {
              ...s,
              items: s.items.map((it, ii) => (ii === itemIdx ? { ...it, ...patch } : it)),
            }
          : s
      )
    );
  };

  const removeItem = (secIdx: number, itemIdx: number) => {
    setDraftSections((prev) =>
      prev.map((s, si) =>
        si === secIdx ? { ...s, items: s.items.filter((_, ii) => ii !== itemIdx) } : s
      )
    );
  };

  const addVariant = (secIdx: number, itemIdx: number) => {
    const variant: MenuVariant = { id: makeId("var"), name: "Regular", price: 0 };
    const current = draftSections[secIdx]?.items[itemIdx]?.variants || [];
    updateItem(secIdx, itemIdx, { variants: [...current, variant] });
  };

  const updateVariant = (secIdx: number, itemIdx: number, varIdx: number, patch: Partial<MenuVariant>) => {
    const current = draftSections[secIdx]?.items[itemIdx]?.variants || [];
    const next = current.map((v, vi) => (vi === varIdx ? { ...v, ...patch } : v));
    updateItem(secIdx, itemIdx, { variants: next });
  };

  const removeVariant = (secIdx: number, itemIdx: number, varIdx: number) => {
    const current = draftSections[secIdx]?.items[itemIdx]?.variants || [];
    updateItem(secIdx, itemIdx, { variants: current.filter((_, vi) => vi !== varIdx) });
  };

  const addSubcategory = (secIdx: number) => {
    const name = window.prompt("New subsection name (e.g. EXTRAS, COFFEE LOVERS - HOT):");
    if (!name || !name.trim()) return;
    const newSub = { id: makeId("sub"), name: name.trim() };
    setDraftSections((prev) =>
      prev.map((s, i) =>
        i === secIdx ? { ...s, subcategories: [...(s.subcategories || []), newSub] } : s
      )
    );
  };

  const renameSubcategory = (secIdx: number, subId: string, nextName: string) => {
    setDraftSections((prev) =>
      prev.map((s, i) =>
        i === secIdx
          ? {
              ...s,
              subcategories: (s.subcategories || []).map((sub) =>
                sub.id === subId ? { ...sub, name: nextName } : sub
              ),
            }
          : s
      )
    );
  };

  const removeSubcategory = (secIdx: number, subId: string) => {
    setDraftSections((prev) =>
      prev.map((s, i) =>
        i === secIdx
          ? {
              ...s,
              subcategories: (s.subcategories || []).filter((sub) => sub.id !== subId),
              items: s.items.map((it) =>
                it.subcategory_id === subId ? { ...it, subcategory_id: null } : it
              ),
            }
          : s
      )
    );
  };

  return (
    <div className="space-y-4">
      {/* OCR Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Sparkles className="h-4 w-4 text-[#FF4800]" />
            API Menu OCR &amp; Verification
          </div>
          <p className="text-xs text-slate-600">
            Reads menu photos or PDFs and outputs the exact Partner{" "}
            <code className="rounded bg-slate-200/70 px-1 py-0.5 text-[11px]">menu_json</code> format. Review and verify items before saving.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={scanning || saving || menuImages.length === 0}
            onClick={handleScanExistingImages}
            className="gap-1.5 bg-white"
          >
            {scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanText className="h-4 w-4" />}
            Scan Menu Images ({menuImages.length})
          </Button>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 shadow-xs hover:bg-slate-100">
            <Upload className="h-3.5 w-3.5" />
            Upload Photo / PDF for OCR
            <input
              type="file"
              multiple
              accept="image/*,application/pdf"
              disabled={scanning || saving}
              onChange={(e) => {
                void handleUploadFilesForOcr(e.target.files);
                e.target.value = "";
              }}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* Currently Saved Menu Preview (when restaurant already has menu_json) */}
      {savedItemCount > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white">
          <button
            type="button"
            onClick={() => setShowSavedPreview((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            <span>
              Currently Saved Menu ({savedItemCount} item{savedItemCount === 1 ? "" : "s"} across{" "}
              {savedSections.length} section{savedSections.length === 1 ? "" : "s"})
            </span>
            {showSavedPreview ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {showSavedPreview && (
            <div className="border-t border-slate-100 px-4 py-3 space-y-3 max-h-72 overflow-y-auto bg-slate-50/40">
              {savedSections.map((sec) => (
                <div key={sec.id} className="space-y-1">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    {sec.name} ({sec.items.length})
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                    {sec.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <span className="truncate font-medium text-slate-800">
                          {item.is_veg ? "🟢 " : ""}
                          {item.name}
                        </span>
                        <span className="shrink-0 font-semibold text-slate-700 ml-2">
                          MUR {item.price}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Warning banner when OCR draft will replace an existing saved menu */}
      {isOcrDraft && savedItemCount > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-amber-900">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
          <div className="text-xs space-y-1">
            <div className="font-semibold">
              Existing menu detected ({savedItemCount} saved item{savedItemCount === 1 ? "" : "s"})
            </div>
            <p>
              Clicking <strong>Replace &amp; Save Verified Menu</strong> will replace the existing saved menu with this OCR draft. Use <strong>Merge into Saved Menu</strong> if you only scanned missing pages.
            </p>
          </div>
        </div>
      )}

      {ocrNotes.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Notes: {ocrNotes.join(" • ")}
        </div>
      )}

      {/* Editable Verification List */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h4 className="text-sm font-semibold text-slate-800">
              {isOcrDraft ? "OCR Draft — Verify Before Saving" : "Menu Items Editor"} ({draftItemCount} items)
            </h4>
            {isOcrDraft && (
              <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-semibold text-[#FF4800]">
                Unverified Draft
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {previewImages.length > 0 && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowSideBySide((v) => !v)}
                  className={`gap-1.5 ${showSideBySide ? "border-[#FF4800] text-[#FF4800] bg-orange-50/50" : ""}`}
                >
                  <PanelLeft className="h-3.5 w-3.5" />
                  {showSideBySide ? "Hide Side-by-Side" : "Side-by-Side Image"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setLightboxOpen(true)}
                  className="gap-1.5"
                >
                  <Eye className="h-3.5 w-3.5" />
                  View Menu Image ({previewImages.length})
                </Button>
              </>
            )}
            <Button type="button" variant="outline" size="sm" onClick={addSection} className="gap-1">
              <Plus className="h-3.5 w-3.5" />
              Add Section
            </Button>
          </div>
        </div>

        <div className={showSideBySide && previewImages.length > 0 ? "grid grid-cols-1 lg:grid-cols-12 gap-4 items-start" : ""}>
          {showSideBySide && previewImages.length > 0 && (
            <div className="lg:col-span-5 lg:sticky lg:top-4 rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Original Menu Page ({activePreviewIdx + 1} / {previewImages.length})
                </span>
                <div className="flex items-center gap-1">
                  {previewImages.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setActivePreviewIdx((activePreviewIdx - 1 + previewImages.length) % previewImages.length)
                        }
                        className="rounded-md border border-slate-200 bg-white p-1 text-slate-700 hover:bg-slate-100"
                        title="Previous page"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActivePreviewIdx((activePreviewIdx + 1) % previewImages.length)}
                        className="rounded-md border border-slate-200 bg-white p-1 text-slate-700 hover:bg-slate-100"
                        title="Next page"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setLightboxOpen(true)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                    title="Open full size"
                  >
                    <Eye className="h-3 w-3" />
                    Zoom
                  </button>
                </div>
              </div>

              <div
                onClick={() => setLightboxOpen(true)}
                className="cursor-pointer overflow-hidden rounded-lg border border-slate-200 bg-white"
              >
                <img
                  src={previewImages[activePreviewIdx]}
                  alt={`Menu page ${activePreviewIdx + 1}`}
                  className="max-h-[65vh] w-full object-contain"
                />
              </div>

              {previewImages.length > 1 && (
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {previewImages.map((src, idx) => (
                    <button
                      key={`${idx}-${src.slice(0, 32)}`}
                      type="button"
                      onClick={() => setActivePreviewIdx(idx)}
                      className={`h-12 w-12 shrink-0 overflow-hidden rounded-md border transition ${
                        idx === activePreviewIdx ? "border-[#FF4800] ring-2 ring-[#FF4800]/40" : "border-slate-200 opacity-70 hover:opacity-100"
                      }`}
                    >
                      <img src={src} alt={`Thumb ${idx + 1}`} className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className={showSideBySide && previewImages.length > 0 ? "lg:col-span-7 space-y-3 lg:max-h-[75vh] lg:overflow-y-auto lg:pr-2" : "space-y-3"}>
        {draftSections.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            No structured menu items yet. Click <strong>Scan Menu Images</strong> above or add a section manually.
          </div>
        ) : (
          draftSections.map((sec, secIdx) => (
            <div key={sec.id} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5">
                <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                  <Input
                    value={sec.name}
                    onChange={(e) => updateSection(secIdx, { name: e.target.value })}
                    placeholder="Section name (e.g. Starters, Mains)"
                    className="h-8 max-w-xs bg-white text-sm font-semibold"
                  />
                  <select
                    value={sec.group || "Kitchen"}
                    onChange={(e) =>
                      updateSection(secIdx, { group: e.target.value as "Kitchen" | "Drink" | "Bar" })
                    }
                    className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-700"
                  >
                    <option value="Kitchen">Kitchen (Food)</option>
                    <option value="Drink">Drink (Non-Alcoholic)</option>
                    <option value="Bar">Bar (Alcoholic)</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => addSubcategory(secIdx)}
                    className="h-7 gap-1 text-xs"
                  >
                    <Plus className="h-3 w-3" />
                    Subsection
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => addItem(secIdx)}
                    className="h-7 gap-1 text-xs"
                  >
                    <Plus className="h-3 w-3" />
                    Add Dish
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => removeSection(secIdx)}
                    className="h-7 text-red-600 hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              {(sec.subcategories || []).length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 bg-slate-50/50 px-4 py-2">
                  <span className="text-[11px] font-medium text-slate-500 mr-1">Subsections:</span>
                  {sec.subcategories.map((sub) => (
                    <div
                      key={sub.id}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px]"
                    >
                      <input
                        value={sub.name}
                        onChange={(e) => renameSubcategory(secIdx, sub.id, e.target.value)}
                        className="w-28 bg-transparent font-medium text-slate-700 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => removeSubcategory(secIdx, sub.id)}
                        className="text-slate-400 hover:text-red-600"
                        title="Remove subsection (items move to general)"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="divide-y divide-slate-100">
                {sec.items.map((item, itemIdx) => (
                  <div key={item.id} className="p-3.5 space-y-2">
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                      <div className="md:col-span-5">
                        <Input
                          value={item.name}
                          onChange={(e) => updateItem(secIdx, itemIdx, { name: e.target.value })}
                          placeholder="Dish name"
                          className="h-8 text-sm font-medium bg-white"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <Input
                          type="number"
                          min={0}
                          disabled={item.variants.length > 0}
                          value={
                            item.variants.length > 0
                              ? Math.min(...item.variants.map((v) => Number(v.price) || 0))
                              : item.price
                          }
                          onChange={(e) =>
                            updateItem(secIdx, itemIdx, { price: Number(e.target.value) || 0 })
                          }
                          placeholder="MUR Price"
                          className="h-8 text-sm bg-white"
                        />
                      </div>
                      <div className="md:col-span-5 flex flex-wrap items-center gap-1.5 justify-end">
                        <button
                          type="button"
                          onClick={() => updateItem(secIdx, itemIdx, { is_veg: !item.is_veg })}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border transition ${
                            item.is_veg
                              ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                              : "border-slate-200 bg-white text-slate-500"
                          }`}
                        >
                          {item.is_veg ? "Veg" : "Non-Veg"}
                        </button>
                        <button
                          type="button"
                          onClick={() => updateItem(secIdx, itemIdx, { is_bestseller: !item.is_bestseller })}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border transition ${
                            item.is_bestseller
                              ? "border-amber-300 bg-amber-50 text-amber-700"
                              : "border-slate-200 bg-white text-slate-500"
                          }`}
                        >
                          Bestseller
                        </button>
                        <button
                          type="button"
                          onClick={() => updateItem(secIdx, itemIdx, { is_available: !item.is_available })}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border transition ${
                            item.is_available
                              ? "border-blue-200 bg-blue-50 text-blue-700"
                              : "border-red-200 bg-red-50 text-red-600"
                          }`}
                        >
                          {item.is_available ? "Available" : "Sold Out"}
                        </button>
                        <button
                          type="button"
                          onClick={() => addVariant(secIdx, itemIdx)}
                          className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                        >
                          + Variant
                        </button>
                        <button
                          type="button"
                          onClick={() => removeItem(secIdx, itemIdx)}
                          className="p-1 text-red-500 hover:text-red-700"
                          title="Delete dish"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <Input
                        value={item.description || ""}
                        onChange={(e) =>
                          updateItem(secIdx, itemIdx, { description: e.target.value || null })
                        }
                        placeholder="Optional description"
                        className="h-7 text-xs text-slate-600 bg-slate-50/50 flex-1"
                      />
                      {(sec.subcategories || []).length > 0 && (
                        <select
                          value={item.subcategory_id || ""}
                          onChange={(e) =>
                            updateItem(secIdx, itemIdx, {
                              subcategory_id: e.target.value || null,
                            })
                          }
                          className="h-7 rounded-md border border-slate-200 bg-slate-50 px-2 text-xs text-slate-700 sm:w-48"
                        >
                          <option value="">General (No subsection)</option>
                          {sec.subcategories.map((sub) => (
                            <option key={sub.id} value={sub.id}>
                              {sub.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {item.variants.length > 0 && (
                      <div className="flex flex-wrap gap-2 pl-2 pt-1">
                        {item.variants.map((v, vIdx) => (
                          <div
                            key={v.id}
                            className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1"
                          >
                            <Input
                              value={v.name}
                              onChange={(e) =>
                                updateVariant(secIdx, itemIdx, vIdx, { name: e.target.value })
                              }
                              placeholder="Size"
                              className="h-6 w-24 text-xs bg-white"
                            />
                            <Input
                              type="number"
                              min={0}
                              value={v.price}
                              onChange={(e) =>
                                updateVariant(secIdx, itemIdx, vIdx, {
                                  price: Number(e.target.value) || 0,
                                })
                              }
                              placeholder="MUR"
                              className="h-6 w-20 text-xs bg-white"
                            />
                            <button
                              type="button"
                              onClick={() => removeVariant(secIdx, itemIdx, vIdx)}
                              className="text-red-500 hover:text-red-700 text-xs px-1"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
          </div>
        </div>
      </div>

      {/* Verification Save Action Footer */}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
        {isOcrDraft && (
          <Button
            type="button"
            variant="ghost"
            disabled={saving}
            onClick={() => {
              setIsOcrDraft(false);
              setShowSideBySide(false);
              setUploadedOcrPreviews([]);
              setDraftSections(cloneSections(savedSections));
              setOcrNotes([]);
            }}
          >
            Discard OCR Draft
          </Button>
        )}

        {isOcrDraft && savedItemCount > 0 && (
          <Button
            type="button"
            variant="outline"
            disabled={saving || draftItemCount === 0}
            onClick={() => void handleSave("merge")}
            className="gap-1.5"
          >
            Merge into Saved Menu
          </Button>
        )}

        <Button
          type="button"
          disabled={saving || draftSections.length === 0}
          onClick={() => void handleSave("replace")}
          className="gap-1.5 bg-[#FF4800] hover:bg-[#D43B00] text-white"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          {isOcrDraft && savedItemCount > 0
            ? "Replace & Save Verified Menu"
            : "Save Verified Menu"}
        </Button>
      </div>

      {/* Full-size Menu Image Lightbox Modal */}
      <ImageLightboxModal
        open={lightboxOpen}
        title="Menu Image"
        images={previewImages}
        activeIndex={activePreviewIdx}
        onChangeIndex={setActivePreviewIdx}
        onClose={() => setLightboxOpen(false)}
      />
    </div>
  );
}
