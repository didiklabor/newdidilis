"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { apiGet, apiMutate } from "@/lib/api-client";

interface Test {
  id: number;
  code: string;
  name: string;
  categoryId: number | null;
  categoryName: string | null;
  sampleType: string;
  unit: string | null;
  referenceMin: string | null;
  referenceMax: string | null;
  referenceText: string | null;
  criticalMin: string | null;
  criticalMax: string | null;
  criticalTatMinutes: number | null;
  price: string | null;
  turnaroundHours: number | null;
  turnaroundMinutes: number | null;
  active: boolean;
}

interface Category {
  id: number;
  name: string;
}

const sampleLabels: Record<string, string> = {
  blood: "Darah",
  urine: "Urine",
  serum: "Serum",
  plasma: "Plasma",
  csf: "CSF",
  stool: "Feses",
  swab: "Swab",
  other: "Lainnya",
};

const sampleTypes = ["blood", "serum", "plasma", "urine", "csf", "stool", "swab", "other"];

// Decode JWT payload locally to know the viewer's role (API still re-verify server-side)
function decodeJwtRole(token: string): string | null {
  try {
    const base64Url = token.split(".")[1];
    if (!base64Url) return null;
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const json = decodeURIComponent(
      atob(padded)
        .split("")
        .map((c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0"))
        .join("")
    );
    const payload = JSON.parse(json);
    return typeof payload?.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

export default function TestsPage() {
  const [tests, setTests] = useState<Test[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Test | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [isSuperadmin, setIsSuperadmin] = useState(false);
  const [showCatForm, setShowCatForm] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [addingCategory, setAddingCategory] = useState(false);
  const newCategoryInputRef = useRef<HTMLInputElement | null>(null);
  // Kelola kategori: edit (ganti nama) & hapus permanen kategori dropdown
  const [showCatManage, setShowCatManage] = useState(false);
  const [editingCatId, setEditingCatId] = useState<number | null>(null);
  const [editingCatName, setEditingCatName] = useState("");
  const [catSaving, setCatSaving] = useState(false);
  const [catDeletingId, setCatDeletingId] = useState<number | null>(null);
  const [form, setForm] = useState({
    code: "",
    name: "",
    categoryId: "",
    sampleType: "blood",
    unit: "",
    referenceMin: "",
    referenceMax: "",
    referenceText: "",
    criticalMin: "",
    criticalMax: "",
    criticalTatMinutes: "",
    price: "",
    turnaroundMinutes: "",
  });

  const fetchTests = useCallback(async () => {
    setLoading(true);
    try {
      const [testsData, catsData] = await Promise.all([
        apiGet<{ tests?: Test[] }>("/api/tests?all=true", 60_000),
        apiGet<{ categories?: Category[] }>("/api/tests/categories", 60_000),
      ]);
      setTests(testsData.tests || []);
      setCategories(catsData.categories || []);
    } catch {
      setTests([]);
    }
    setLoading(false);
  }, []);

  // Always-fresh category fetch (bypasses the 10-minute master-data cache)
  const fetchCategories = useCallback(async (bypassCache = false) => {
    try {
      const catsData = await apiGet<{ categories?: Category[] }>(
        "/api/tests/categories",
        60_000,
        { bypassCache }
      );
      if (catsData.categories) setCategories(catsData.categories);
    } catch {
      // keep existing categories on failure
    }
  }, []);

  useEffect(() => {
    fetchTests();
    // Detect superadmin from token for the category management UI
    const token =
      typeof window !== "undefined" ? window.localStorage.getItem("lis_token") : null;
    setIsSuperadmin(!!token && decodeJwtRole(token) === "superadmin");
  }, [fetchTests]);

  // While the Tambah/Edit modal is open, poll categories so newly added
  // categories (e.g. added by a superadmin on another device) appear
  // automatically and quickly for every logged-in account.
  useEffect(() => {
    if (!showModal) return;
    const interval = setInterval(() => {
      fetchCategories(true);
    }, 15_000);
    return () => clearInterval(interval);
  }, [showModal, fetchCategories]);

  const handleAddCategory = async () => {
    const name = newCategoryName.trim();
    if (!name) {
      alert("Nama kategori wajib diisi");
      newCategoryInputRef.current?.focus();
      return;
    }
    setAddingCategory(true);
    try {
      const res = await apiMutate<{ category?: Category }>(
        "/api/tests/categories",
        "POST",
        { name }
      );
      if (res.category) {
        const created = res.category;
        setCategories((prev) => {
          if (prev.some((c) => c.id === created.id)) return prev;
          return [...prev, created].sort((a, b) => a.id - b.id);
        });
        // Auto-select the newly added category in the dropdown
        setForm((f) => ({ ...f, categoryId: created.id.toString() }));
        setNewCategoryName("");
        setShowCatForm(false);
      }
    } catch (err: any) {
      alert(err.message || "Gagal menambah kategori");
    }
    setAddingCategory(false);
  };

  // === Kelola kategori: edit (ganti nama) & hapus permanen ===

  const startEditCategory = (c: Category) => {
    setEditingCatId(c.id);
    setEditingCatName(c.name);
  };

  const cancelEditCategory = () => {
    setEditingCatId(null);
    setEditingCatName("");
  };

  const handleEditCategory = async () => {
    if (editingCatId == null) return;
    const name = editingCatName.trim();
    if (!name) {
      alert("Nama kategori wajib diisi");
      return;
    }
    setCatSaving(true);
    try {
      await apiMutate("/api/tests/categories", "PUT", { id: editingCatId, name });
      setCategories((prev) =>
        prev.map((c) => (c.id === editingCatId ? { ...c, name } : c))
      );
      cancelEditCategory();
    } catch (err: any) {
      alert(err.message || "Gagal mengubah kategori");
    }
    setCatSaving(false);
  };

  const handleDeleteCategory = async (c: Category) => {
    const inUse = tests.some((t) => t.categoryId === c.id);
    const msg = inUse
      ? `Hapus PERMANEN kategori "${c.name}"? Tes yang masih memakai kategori ini akan menjadi tanpa kategori. Tindakan ini tidak dapat dibatalkan.`
      : `Hapus PERMANEN kategori "${c.name}"? Tindakan ini tidak dapat dibatalkan.`;
    if (!confirm(msg)) return;

    setCatDeletingId(c.id);
    try {
      await apiMutate(`/api/tests/categories?id=${c.id}`, "DELETE");
      setCategories((prev) => prev.filter((x) => x.id !== c.id));
      // Jika kategori yang dihapus sedang dipilih pada form, kosongkan pilihannya
      setForm((f) =>
        f.categoryId === String(c.id) ? { ...f, categoryId: "" } : f
      );
    } catch (err: any) {
      alert(err.message || "Gagal menghapus kategori");
    }
    setCatDeletingId(null);
  };

  const filtered = tests.filter(
    (t) =>
      t.name.toLowerCase().includes(search.toLowerCase()) ||
      t.code.toLowerCase().includes(search.toLowerCase()) ||
      (t.categoryName || "").toLowerCase().includes(search.toLowerCase())
  );

  // Group by category
  const grouped: Record<string, Test[]> = {};
  filtered.forEach((t) => {
    const c = t.categoryName || "Lainnya";
    if (!grouped[c]) grouped[c] = [];
    grouped[c].push(t);
  });

  const openCreate = () => {
    setEditing(null);
    setForm({
      code: "",
      name: "",
      categoryId: "",
      sampleType: "blood",
      unit: "",
      referenceMin: "",
      referenceMax: "",
      referenceText: "",
      criticalMin: "",
      criticalMax: "",
      criticalTatMinutes: "",
      price: "",
      turnaroundMinutes: "",
    });
    setShowCatForm(false);
    setShowCatManage(false);
    setNewCategoryName("");
    setShowModal(true);
    // Fresh categories every time the form opens so new categories show up fast
    fetchCategories(true);
  };

  const openEdit = (t: Test) => {
    setEditing(t);
    const tatMinutes =
      t.turnaroundMinutes ?? (t.turnaroundHours != null ? t.turnaroundHours * 60 : null);
    setForm({
      code: t.code,
      name: t.name,
      categoryId: t.categoryId?.toString() || "",
      sampleType: t.sampleType,
      unit: t.unit || "",
      referenceMin: t.referenceMin || "",
      referenceMax: t.referenceMax || "",
      referenceText: t.referenceText || "",
      criticalMin: t.criticalMin || "",
      criticalMax: t.criticalMax || "",
      criticalTatMinutes: t.criticalTatMinutes != null ? t.criticalTatMinutes.toString() : "",
      price: t.price || "",
      turnaroundMinutes: tatMinutes != null ? tatMinutes.toString() : "",
    });
    setShowCatForm(false);
    setShowCatManage(false);
    setNewCategoryName("");
    setShowModal(true);
    // Fresh categories every time the form opens so new categories show up fast
    fetchCategories(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);

    try {
      const url = editing ? `/api/tests/${editing.id}` : "/api/tests";
      const method = editing ? "PUT" : "POST";

      const payload = {
        code: form.code,
        name: form.name,
        categoryId: form.categoryId ? parseInt(form.categoryId) : null,
        sampleType: form.sampleType,
        unit: form.unit || null,
        referenceMin: form.referenceMin || null,
        referenceMax: form.referenceMax || null,
        referenceText: form.referenceText || null,
        criticalMin: form.criticalMin || null,
        criticalMax: form.criticalMax || null,
        criticalTatMinutes: form.criticalTatMinutes ? parseInt(form.criticalTatMinutes) : null,
        price: form.price || "0",
        turnaroundMinutes: form.turnaroundMinutes ? parseInt(form.turnaroundMinutes) : null,
      };

      await apiMutate(url, method, payload);
      setShowModal(false);
      fetchTests();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Gagal menyimpan");
    }

    setSaving(false);
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Yakin ingin menghapus tes ini?")) return;

    setDeleting(id);
    try {
      await apiMutate(`/api/tests/${id}`, "DELETE");
      fetchTests();
    } catch (err: any) {
      alert(err.message || "Gagal menghapus");
    }
    setDeleting(null);
  };

  // TAT is stored/displayed in minutes — exact value as entered by the user
  const testTatMinutes = (t: Test): number | null =>
    t.turnaroundMinutes ?? (t.turnaroundHours != null ? t.turnaroundHours * 60 : null);

  const formatTat = (minutes: number | null) => {
    if (minutes == null) return "-";
    if (minutes < 60) return `${minutes} mnt`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m > 0 ? `${h} j ${m} mnt` : `${h} jam`;
  };

  return (
    <div className="p-6 lg:p-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Katalog Pemeriksaan</h1>
          <p className="text-gray-500 text-sm mt-1">
            Daftar pemeriksaan laboratorium yang tersedia ({tests.length} tes)
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-lg text-sm font-medium transition-colors"
        >
          + Tambah Tes
        </button>
      </div>

      <div className="mb-6">
        <div className="relative max-w-md">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">🔍</span>
          <input
            type="text"
            placeholder="Cari pemeriksaan (nama atau kode)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
          />
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
          <div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full mx-auto mb-3" />
          <p className="text-gray-500 text-sm">Memuat data...</p>
        </div>
      ) : Object.keys(grouped).length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
          <p className="text-4xl mb-3">🧪</p>
          <h3 className="font-medium text-gray-900 mb-1">Tidak ditemukan</h3>
          <p className="text-gray-500 text-sm">Coba ubah kata kunci pencarian atau tambah tes baru</p>
        </div>
      ) : (
        <div className="space-y-6">
          {Object.entries(grouped).map(([category, catTests]) => (
            <div key={category} className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="px-6 py-4 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
                <h3 className="font-semibold text-gray-900">🧪 {category}</h3>
                <span className="text-xs text-gray-500">{catTests.length} tes</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <th className="text-left py-3 px-4 font-medium text-gray-500">Kode</th>
                      <th className="text-left py-3 px-4 font-medium text-gray-500">Nama</th>
                      <th className="text-left py-3 px-4 font-medium text-gray-500">Sampel</th>
                      <th className="text-left py-3 px-4 font-medium text-gray-500">Satuan</th>
                      <th className="text-left py-3 px-4 font-medium text-gray-500">Nilai Rujukan</th>
                      <th className="text-right py-3 px-4 font-medium text-gray-500">Harga</th>
                      <th className="text-center py-3 px-4 font-medium text-gray-500">TAT</th>
                      <th className="text-right py-3 px-4 font-medium text-gray-500">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {catTests.map((t) => (
                      <tr key={t.id} className="border-b border-gray-50 hover:bg-gray-50/50">
                        <td className="py-3 px-4 font-mono text-xs text-blue-600 font-medium">{t.code}</td>
                        <td className="py-3 px-4 font-medium text-gray-900">{t.name}</td>
                        <td className="py-3 px-4">
                          <span className="inline-flex px-2 py-0.5 rounded text-xs bg-gray-100 text-gray-600">
                            {sampleLabels[t.sampleType] || t.sampleType}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-gray-600">{t.unit || "-"}</td>
                        <td className="py-3 px-4 text-gray-600 text-xs">
                          {t.referenceText ||
                            (t.referenceMin && t.referenceMax
                              ? `${t.referenceMin} - ${t.referenceMax}`
                              : "-")}
                        </td>
                        <td className="py-3 px-4 text-right text-gray-600">
                          Rp {parseInt(t.price || "0").toLocaleString("id-ID")}
                        </td>
                        <td className="py-3 px-4 text-center text-gray-500 text-xs">
                          {formatTat(testTatMinutes(t))}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            onClick={() => openEdit(t)}
                            className="text-blue-600 hover:text-blue-800 text-xs font-medium mr-3"
                          >
                            ✏️ Edit
                          </button>
                          <button
                            onClick={() => handleDelete(t.id)}
                            disabled={deleting === t.id}
                            className="text-red-500 hover:text-red-700 text-xs font-medium disabled:opacity-50"
                          >
                            {deleting === t.id ? "..." : "🗑️ Hapus"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Tambah/Edit */}
      {showModal && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => setShowModal(false)}
        >
          <div
            className="bg-white rounded-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <div>
                <h2 className="text-lg font-semibold">
                  {editing ? "Edit Pemeriksaan" : "Tambah Pemeriksaan Baru"}
                </h2>
                <p className="text-xs text-gray-400 mt-0.5">Form pemeriksaan laboratorium</p>
              </div>
              <button onClick={() => setShowModal(false)} className="text-gray-400 hover:text-gray-600 text-xl">
                ✕
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Kode Tes</label>
                  <input
                    type="text"
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                    placeholder="Otomatis jika kosong"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                  <p className="text-[10px] text-blue-500 mt-1">Kosongkan untuk kode otomatis</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Kategori</label>
                  <select
                    value={form.categoryId}
                    onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  >
                    <option value="">-- Pilih Kategori --</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  {isSuperadmin && !showCatForm && (
                    <div className="flex flex-wrap items-center gap-3 mt-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setShowCatForm(true);
                          setShowCatManage(false);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800"
                      >
                        + Tambah Kategori
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowCatManage((v) => !v);
                          setShowCatForm(false);
                          cancelEditCategory();
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800"
                      >
                        ✏️ Edit / Hapus Kategori
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {isSuperadmin && showCatManage && (
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                  <label className="block text-sm font-medium text-blue-800 mb-1">
                    Kelola Kategori (Edit / Hapus Permanen)
                  </label>
                  <p className="text-[11px] text-blue-500 mb-3">
                    ✏️ Edit mengganti nama kategori pada dropdown. 🗑️ Hapus menghapus kategori secara
                    permanen — tes yang memakainya menjadi tanpa kategori.
                  </p>
                  {categories.length === 0 ? (
                    <p className="text-xs text-gray-500">Belum ada kategori.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-52 overflow-y-auto">
                      {categories.map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center justify-between gap-2 bg-white border border-blue-100 rounded-lg px-3 py-2"
                        >
                          {editingCatId === c.id ? (
                            <>
                              <input
                                type="text"
                                value={editingCatName}
                                onChange={(e) => setEditingCatName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    handleEditCategory();
                                  }
                                }}
                                maxLength={100}
                                autoFocus
                                className="flex-1 px-2 py-1 border border-blue-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                              />
                              <button
                                type="button"
                                onClick={handleEditCategory}
                                disabled={catSaving}
                                className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-medium disabled:opacity-50 whitespace-nowrap"
                              >
                                {catSaving ? "..." : "💾 Simpan"}
                              </button>
                              <button
                                type="button"
                                onClick={cancelEditCategory}
                                className="px-3 py-1 border border-gray-300 bg-white text-gray-600 rounded-lg text-xs font-medium hover:bg-gray-50 whitespace-nowrap"
                              >
                                Batal
                              </button>
                            </>
                          ) : (
                            <>
                              <span className="text-sm text-gray-800 font-medium truncate">{c.name}</span>
                              <span className="flex items-center gap-3 flex-shrink-0">
                                <button
                                  type="button"
                                  onClick={() => startEditCategory(c)}
                                  className="text-blue-600 hover:text-blue-800 text-xs font-medium"
                                >
                                  ✏️ Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCategory(c)}
                                  disabled={catDeletingId === c.id}
                                  className="text-red-500 hover:text-red-700 text-xs font-medium disabled:opacity-50"
                                >
                                  {catDeletingId === c.id ? "..." : "🗑️ Hapus Permanen"}
                                </button>
                              </span>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {isSuperadmin && showCatForm && (
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                  <label className="block text-sm font-medium text-blue-800 mb-2">Tambah Kategori Baru</label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      ref={newCategoryInputRef}
                      type="text"
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddCategory();
                        }
                      }}
                      placeholder="Nama kategori baru"
                      maxLength={100}
                      autoFocus
                      className="flex-1 min-w-[200px] px-3 py-2 border border-blue-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                    />
                    <button
                      type="button"
                      onClick={handleAddCategory}
                      disabled={addingCategory}
                      className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium disabled:opacity-50 whitespace-nowrap shadow-sm"
                    >
                      {addingCategory ? "Menyimpan..." : "💾 Simpan"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowCatForm(false);
                        setNewCategoryName("");
                      }}
                      className="px-4 py-2 border border-gray-300 bg-white text-gray-600 rounded-lg text-sm font-medium hover:bg-gray-50 whitespace-nowrap"
                    >
                      Batal
                    </button>
                  </div>
                  <p className="text-[11px] text-blue-500 mt-2">
                    Kategori baru langsung tersedia di dropdown untuk semua akun user.
                  </p>
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Nama Pemeriksaan *</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g., Hemoglobin (Hb)"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Jenis Sampel *</label>
                  <select
                    value={form.sampleType}
                    onChange={(e) => setForm({ ...form, sampleType: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    required
                  >
                    {sampleTypes.map((st) => (
                      <option key={st} value={st}>
                        {sampleLabels[st]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Satuan</label>
                  <input
                    type="text"
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                    placeholder="e.g., g/dL, mg/dL"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Nilai Rujukan Min</label>
                  <input
                    type="text"
                    value={form.referenceMin}
                    onChange={(e) => setForm({ ...form, referenceMin: e.target.value })}
                    placeholder="e.g., 12.0"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Nilai Rujukan Max</label>
                  <input
                    type="text"
                    value={form.referenceMax}
                    onChange={(e) => setForm({ ...form, referenceMax: e.target.value })}
                    placeholder="e.g., 16.0"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
              </div>

              {/* Nilai Kritis — hasil di luar batas ini otomatis ditandai "↑↑ krit" (merah) pada menu Input
                  dan wajib dilaporkan pada Laporan Nilai Kritis */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-red-700 mb-1">Nilai Kritis Minimum</label>
                  <input
                    type="text"
                    value={form.criticalMin}
                    onChange={(e) => setForm({ ...form, criticalMin: e.target.value })}
                    placeholder="e.g., 7.0"
                    className="w-full px-3 py-2 border border-red-200 rounded-lg text-sm focus:ring-2 focus:ring-red-500 outline-none"
                  />
                  <p className="text-[10px] text-gray-400 mt-1">Hasil di bawah nilai ini = nilai kritis rendah</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-red-700 mb-1">Nilai Kritis Maksimum</label>
                  <input
                    type="text"
                    value={form.criticalMax}
                    onChange={(e) => setForm({ ...form, criticalMax: e.target.value })}
                    placeholder="e.g., 20.0"
                    className="w-full px-3 py-2 border border-red-200 rounded-lg text-sm focus:ring-2 focus:ring-red-500 outline-none"
                  />
                  <p className="text-[10px] text-gray-400 mt-1">Hasil di atas nilai ini = nilai kritis tinggi</p>
                </div>
              </div>

              {/* TAT nilai kritis (menit) — target waktu penanganan hasil bernilai kritis */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-red-700 mb-1">TAT nilai kritis (menit)</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={form.criticalTatMinutes}
                    onChange={(e) => setForm({ ...form, criticalTatMinutes: e.target.value })}
                    placeholder="e.g., 60"
                    className="w-full px-3 py-2 border border-red-200 rounded-lg text-sm focus:ring-2 focus:ring-red-500 outline-none"
                  />
                  <p className="text-[10px] text-gray-400 mt-1">Target waktu TAT sejak hasil bernilai kritis diinput (satuan menit)</p>
                </div>
                <div />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Teks Rujukan (opsional)</label>
                <input
                  type="text"
                  value={form.referenceText}
                  onChange={(e) => setForm({ ...form, referenceText: e.target.value })}
                  placeholder="e.g., Negatif, Non-Reaktif"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                />
                <p className="text-xs text-gray-400 mt-1">Gunakan jika nilai rujukan bukan angka</p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Harga (Rp)</label>
                  <input
                    type="number"
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                    placeholder="e.g., 50000"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">TAT (menit)</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={form.turnaroundMinutes}
                    onChange={(e) => setForm({ ...form, turnaroundMinutes: e.target.value })}
                    placeholder="e.g., 30"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                  <p className="text-xs text-gray-400 mt-1">
                    Tersimpan persis seperti diinput — bebas di bawah 60 menit (30 = 30 menit, 120 = 2 jam)
                  </p>
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium disabled:opacity-50"
                >
                  {saving ? "Menyimpan..." : editing ? "Simpan Perubahan" : "Tambah Tes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
