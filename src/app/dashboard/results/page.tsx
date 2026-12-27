"use client";

import { useEffect, useState, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import AnalysisResultPanel from "@/components/AnalysisResultPanel";
import OrderFilterBar from "@/components/OrderFilterBar";
import { getCanAnalyzeClient } from "@/lib/client-analysis";
import { apiGet, clearApiCache } from "@/lib/api-client";
import {
  computeEgfrCkdEpi2021,
  parseAgeYears,
  normalizeCreatinineMgDl,
  isCreatinineTestCode,
  isEgfrTestCode,
  EGFREPIReferenceMin,
} from "@/lib/egfr";

interface Order {
  id: number;
  orderNo: string;
  noPermintaan: string | null;
  noLab: string | null;
  status: string;
  priority: string;
  patientName: string;
  patientMrn: string;
}

interface OrderItem {
  id: number;
  testCode: string;
  testName: string;
  categoryName: string | null;
  result: string | null;
  resultStatus: string;
  unit: string | null;
  referenceMin: string | null;
  referenceMax: string | null;
  referenceText: string | null;
  // Batas nilai kritis dari Katalog Tes (notifikasi "↑↑ krit")
  criticalMin: string | null;
  criticalMax: string | null;
  flag: string | null;
  notes: string | null;
}

interface OrderHeaderInfo {
  orderNo: string;
  noLab: string | null;
  noPermintaan: string | null;
  patientName: string;
  patientMrn: string;
  patientAge: string | null;
  patientGender: string | null;
  room: string | null;
  doctorName: string | null;
  diagnosis: string | null;
}

function ResultsContent() {
  const searchParams = useSearchParams();
  const preselectedOrderId = searchParams.get("orderId");
  const [orders, setOrders] = useState<Order[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(
    preselectedOrderId ? parseInt(preselectedOrderId) : null
  );
  const [items, setItems] = useState<OrderItem[]>([]);
  const [orderHeader, setOrderHeader] = useState<OrderHeaderInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingItems, setLoadingItems] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [recentOnly, setRecentOnly] = useState(true);
  const [results, setResults] = useState<Record<number, { result: string; flag: string; notes: string }>>({});
  const [previousResults, setPreviousResults] = useState<{ orderNo: string; orderDate: Date; items: { testCode: string; testName: string; result: string; unit: string | null; referenceMin: string | null; referenceMax: string | null; flag: string | null }[] }[]>([]);
  const [showDelta, setShowDelta] = useState(false);
  const [loadingPrevious, setLoadingPrevious] = useState(false);
  const [canAnalyze, setCanAnalyze] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<any>(null);
  const [analysisError, setAnalysisError] = useState("");

  // ===== Nilai kritis: notifikasi "↑↑ krit" + Laporan Nilai Kritis (wajib diisi) =====
  // Baris laporan per parameter kritis: parameter (otomatis), nilai (wajib diisi user),
  // pelapor (user), penerima (user), jam lapor (otomatis oleh sistem saat Simpan)
  interface CriticalRow {
    itemId: number;
    parameter: string;
    satuan: string | null;
    jenis: "tinggi" | "rendah";
    nilai: string;
    pelapor: string;
    penerima: string;
  }
  const [showCriticalModal, setShowCriticalModal] = useState(false);
  const [criticalRows, setCriticalRows] = useState<CriticalRow[]>([]);
  const [criticalSaving, setCriticalSaving] = useState(false);
  const [criticalClock, setCriticalClock] = useState("");
  const [pendingAndPrint, setPendingAndPrint] = useState(false);
  const [currentUserName, setCurrentUserName] = useState("");

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setCurrentUserName(String(d?.user?.fullNameTitle || d?.user?.name || "")))
      .catch(() => {});
  }, []);

  // Jam lapor otomatis (tampilan langsung pada dialog; nilai final dicatat sistem saat Simpan)
  useEffect(() => {
    if (!showCriticalModal) return;
    const tick = () => setCriticalClock(new Date().toLocaleString("id-ID", { hour12: false }));
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [showCriticalModal]);

  useEffect(() => {
    setCanAnalyze(getCanAnalyzeClient());
  }, []);

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (statusFilter) params.set("status", statusFilter);
      if (recentOnly && !search) params.set("recent24", "1");
      params.set("limit", "30");
      const data = await apiGet<{ orders: Order[] }>(`/api/orders?${params}`, 10_000);
      setOrders(data.orders || []);
    } catch {
      setOrders([]);
    }
    setLoading(false);
  }, [search, statusFilter, recentOnly]);

  useEffect(() => {
    const t = setTimeout(() => fetchOrders(), 250);
    return () => clearTimeout(t);
  }, [fetchOrders]);

  const loadOrder = useCallback(
    (orderId: number, silent: boolean = false) => {
      if (!silent) {
        setLoadingItems(true);
        setAnalysis(null);
        setAnalysisError("");
      }

      apiGet<{ order: any; items: OrderItem[] }>(`/api/orders/${orderId}`, 10_000)
        .then((data) => {
          setItems(data.items || []);
          setOrderHeader({
            orderNo: data.order.orderNo,
            noLab: data.order.noLab,
            noPermintaan: data.order.noPermintaan,
            patientName: data.order.patientName,
            patientMrn: data.order.patientMrn,
            patientAge: data.order.age || data.order.patientAge,
            patientGender: data.order.patientGender,
            room: data.order.room || data.order.patientRoom,
            doctorName: data.order.doctorName,
            diagnosis: data.order.diagnosis,
          });
          const rMap: Record<number, { result: string; flag: string; notes: string }> = {};
          (data.items || []).forEach((i: OrderItem) => {
            rMap[i.id] = {
              result: i.result || "",
              flag: i.flag || "",
              notes: i.notes || "",
            };
          });
          setResults(rMap);
          setLoadingItems(false);

          if (data.order?.patientMrn) {
            setLoadingPrevious(true);
            apiGet<{ previousResults: any[] }>(`/api/results/previous?mrn=${data.order.patientMrn}&excludeOrderId=${orderId}`, 10_000)
              .then((prev) => {
                setPreviousResults(prev.previousResults || []);
                setLoadingPrevious(false);
              })
              .catch(() => setLoadingPrevious(false));
          }
        })
        .catch(() => {
          if (!silent) setLoadingItems(false);
        });
    },
    []
  );

  useEffect(() => {
    if (!selectedOrderId) return;
    loadOrder(selectedOrderId);
  }, [selectedOrderId, loadOrder]);

  const autoFlag = (v: string, min: string | null, max: string | null) => {
    const n = parseFloat(v);
    if (isNaN(n)) return "";
    if (min && n < parseFloat(min)) return "L";
    if (max && n > parseFloat(max)) return "H";
    return "";
  };

  /** Deteksi nilai kritis: "tinggi" (di atas Nilai Kritis Maksimum) / "rendah" (di bawah Nilai Kritis Minimum) / null */
  const criticalOf = (item: OrderItem, value: string): "tinggi" | "rendah" | null => {
    const n = parseFloat(value);
    if (value === null || value === undefined || isNaN(n)) return null;
    if (item.criticalMin && String(item.criticalMin).trim() !== "" && n < parseFloat(String(item.criticalMin))) return "rendah";
    if (item.criticalMax && String(item.criticalMax).trim() !== "" && n > parseFloat(String(item.criticalMax))) return "tinggi";
    return null;
  };

  /** Semua item dengan hasil terisi yang bernilai kritis (untuk banner notifikasi otomatis) */
  const criticalItems = items.filter((item) => {
    const r = results[item.id];
    if (!r?.result) return false;
    return criticalOf(item, r.result) !== null;
  });

  const getChoiceOptions = (item: OrderItem): string[] | null => {
    const low = (item.referenceText || "").toLowerCase();
    if (/reaktif/.test(low)) return ["Reaktif", "Non Reaktif"];
    if (/negatif|positif/.test(low)) return ["Negatif", "Positif"];
    return null;
  };

  const updateResult = (itemId: number, field: string, value: string, item: OrderItem) => {
    setResults((prev) => {
      const updated = { ...prev[itemId], [field]: value };
      if (field === "result") updated.flag = autoFlag(value, item.referenceMin, item.referenceMax);
      return { ...prev, [itemId]: updated };
    });

    if (field === "result" && isCreatinineTestCode(item.testCode)) {
      updateLiveEgfr(value, item);
    }

    setSaved(false);
  };

  const updateLiveEgfr = (creatValue: string, creatinineItem: OrderItem) => {
    const egfrItem = items.find((i) => isEgfrTestCode(i.testCode));
    if (!egfrItem) return;
    const creatMgDl = normalizeCreatinineMgDl(creatValue, creatinineItem.unit);
    const ageYears = parseAgeYears(orderHeader?.patientAge);
    const isFemale = orderHeader?.patientGender === "female";
    if (creatMgDl === null || ageYears === null || orderHeader?.patientGender === undefined) return;
    const egfr = computeEgfrCkdEpi2021(creatMgDl, ageYears, isFemale);
    if (egfr === null) return;

    setResults((prev) => ({
      ...prev,
      [egfrItem.id]: {
        result: String(egfr),
        flag: egfr < parseInt(EGFREPIReferenceMin, 10) ? "L" : "",
        notes: prev[egfrItem.id]?.notes || "Dihitung otomatis (CKD-EPI 2021)",
      },
    }));
  };

  const handleDeleteItem = async (itemId: number) => {
    if (!selectedOrderId) return;
    if (!confirm("Yakin ingin menghapus item pemeriksaan ini?")) return;

    try {
      const token = localStorage.getItem("lis_token");
      const res = await fetch(`/api/orders/${selectedOrderId}/items`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ itemId }),
      });

      if (res.ok) {
        clearApiCache();
        setItems((prev) => prev.filter((i) => i.id !== itemId));
        setResults((prev) => {
          const next = { ...prev };
          delete next[itemId];
          return next;
        });
      } else {
        const data = await res.json();
        alert(data.error || "Gagal menghapus item");
      }
    } catch {
      alert("Terjadi kesalahan saat menghapus item");
    }
  };

  const handleSave = async (andPrint: boolean = false) => {
    if (!selectedOrderId) return;

    // Nilai kritis terdeteksi → "Laporan Nilai Kritis" muncul otomatis & WAJIB diisi
    // sebelum hasil dapat disimpan. jam lapor dicatat otomatis oleh sistem saat
    // tombol Simpan pada laporan diklik.
    const critRows: CriticalRow[] = [];
    for (const item of items) {
      const r = results[item.id];
      if (!r?.result) continue;
      const jenis = criticalOf(item, r.result);
      if (!jenis) continue;
      critRows.push({
        itemId: item.id,
        parameter: item.testName,
        satuan: item.unit,
        jenis,
        nilai: String(r.result || "").trim(),
        pelapor: currentUserName,
        penerima: "",
      });
    }

    if (critRows.length > 0) {
      setPendingAndPrint(andPrint);
      setCriticalRows(critRows);
      setShowCriticalModal(true);
      return;
    }

    await doSave(andPrint);
  };

  const updateCriticalRow = (
    itemId: number,
    field: "nilai" | "pelapor" | "penerima",
    value: string
  ) => {
    setCriticalRows((prev) =>
      prev.map((row) => (row.itemId === itemId ? { ...row, [field]: value } : row))
    );
  };

  const handleCriticalSubmit = async () => {
    if (!selectedOrderId) return;

    const invalid = criticalRows.some(
      (r) => !r.nilai.trim() || !r.pelapor.trim() || !r.penerima.trim()
    );
    if (invalid) {
      alert("Kolom Nilai, Pelapor, dan Penerima wajib diisi untuk setiap parameter bernilai kritis.");
      return;
    }

    setCriticalSaving(true);
    try {
      const token = localStorage.getItem("lis_token");
      const viewAsUserId = localStorage.getItem("viewAsUserId");
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers["Authorization"] = `Bearer ${token}`;
      if (viewAsUserId) headers["X-View-As"] = viewAsUserId;

      const res = await fetch("/api/critical-reports", {
        method: "POST",
        headers,
        body: JSON.stringify({
          orderId: selectedOrderId,
          reports: criticalRows.map((r) => ({
            parameter: r.parameter,
            nilai: r.nilai.trim(),
            satuan: r.satuan,
            jenis: r.jenis,
            pelapor: r.pelapor.trim(),
            penerima: r.penerima.trim(),
          })),
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        alert(err.error || "Gagal menyimpan laporan nilai kritis");
        setCriticalSaving(false);
        return;
      }
    } catch {
      alert("Gagal menyimpan laporan nilai kritis");
      setCriticalSaving(false);
      return;
    }
    setCriticalSaving(false);
    setShowCriticalModal(false);

    // Lanjutkan penyimpanan hasil yang tertunda
    await doSave(pendingAndPrint);
  };

  const doSave = async (andPrint: boolean) => {
    if (!selectedOrderId) return;
    setSaving(true);

    const data = Object.entries(results)
      .filter(([, v]) => v.result)
      .map(([id, v]) => {
        const val = String(v.result || "").trim();
        const isNumeric = val !== "" && Number.isFinite(Number(val));
        return {
          itemId: parseInt(id),
          result: v.result,
          resultNumeric: isNumeric ? v.result : undefined,
          flag: v.flag || undefined,
          notes: v.notes || undefined,
        };
      });

    const token = localStorage.getItem("lis_token");
    const viewAsUserId = localStorage.getItem("viewAsUserId");
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;
    if (viewAsUserId) headers["X-View-As"] = viewAsUserId;

    const res = await fetch(`/api/orders/${selectedOrderId}/results`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ results: data }),
    });

    if (!res.ok) {
      let msg = "Gagal menyimpan hasil. Periksa kembali nilai yang dimasukkan.";
      try {
        const err = await res.json();
        if (err.error) msg = err.error;
      } catch {}
      setSaving(false);
      alert(msg);
      return;
    }

    const statusRes = await fetch(`/api/orders/${selectedOrderId}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ status: "completed" }),
    });

    if (!statusRes.ok) {
      setSaving(false);
      alert("Hasil tersimpan, tetapi gagal mengubah status order");
      return;
    }

    clearApiCache();
    setSaving(false);

    if (andPrint) {
      window.location.href = `/dashboard/print?orderId=${selectedOrderId}`;
    } else {
      loadOrder(selectedOrderId, true);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    }
  };

  const handleAnalyze = async () => {
    if (!selectedOrderId) return;
    setAnalyzing(true);
    setAnalysis(null);
    setAnalysisError("");
    try {
      const token = localStorage.getItem("lis_token");
      const viewAsUserId = localStorage.getItem("viewAsUserId");
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers["Authorization"] = `Bearer ${token}`;
      if (viewAsUserId) headers["X-View-As"] = viewAsUserId;

      const currentResults = items
        .map((item) => {
          const r = results[item.id];
          return {
            testName: item.testName,
            result: r?.result || null,
            unit: item.unit,
            referenceMin: item.referenceMin,
            referenceMax: item.referenceMax,
            referenceText: item.referenceText,
            flag: r?.flag || item.flag || null,
          };
        })
        .filter((i) => i.result);

      const res = await fetch("/api/ai/analyze", {
        method: "POST",
        headers,
        body: JSON.stringify({ orderId: selectedOrderId, items: currentResults }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAnalysisError(data.error || "Gagal menganalisis hasil");
        return;
      }
      setAnalysis(data.analysis);
    } catch {
      setAnalysisError("Terjadi kesalahan saat menganalisis hasil");
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="p-6 lg:p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Input Hasil Pemeriksaan Lab</h1>
        <p className="text-gray-500 text-sm mt-1">
          Masukkan nilai hasil pemeriksaan laboratorium pasien dan simpan atau cetak langsung
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Left Column: Order List */}
        <div className="lg:col-span-1">
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm sticky top-6">
            <OrderFilterBar
              search={search}
              onSearchChange={setSearch}
              status={statusFilter}
              onStatusChange={setStatusFilter}
              recentOnly={recentOnly}
              onRecentChange={setRecentOnly}
              onReset={() => {
                setSearch("");
                setStatusFilter("");
                setRecentOnly(true);
              }}
              searchPlaceholder="Cari No. Lab / No. Permintaan / Nama Pasien / No. RM..."
            />
            {recentOnly && !search && !statusFilter && (
              <div className="px-4 py-2 border-b border-gray-100 text-[11px] text-gray-500 bg-blue-50/50">
                Menampilkan data <strong>24 jam terakhir</strong>. Gunakan kolom pencarian/filter untuk mencari data lebih lama.
              </div>
            )}
            <div className="max-h-[65vh] overflow-y-auto divide-y divide-gray-100">
              {loading ? (
                <div className="p-8 text-center">
                  <div className="animate-spin h-6 w-6 border-4 border-blue-500 border-t-transparent rounded-full mx-auto" />
                </div>
              ) : orders.length === 0 ? (
                <div className="p-8 text-center text-sm text-gray-500">Tidak ada order yang siap diinput</div>
              ) : (
                orders.map((o) => (
                  <button
                    key={o.id}
                    onClick={() => setSelectedOrderId(o.id)}
                    className={`w-full text-left px-4 py-3 hover:bg-blue-50 transition-colors ${
                      selectedOrderId === o.id ? "bg-blue-50 border-l-4 border-l-blue-600" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-blue-600">
                        {o.noLab || o.orderNo}
                      </span>
                      {o.priority !== "normal" && (
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            o.priority === "cito" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"
                          }`}
                        >
                          {o.priority === "cito" ? "CITO" : "URG"}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-medium text-gray-900 mt-0.5">{o.patientName}</p>
                    <p className="text-xs text-gray-400 font-mono">
                      {o.patientMrn} {o.noPermintaan ? `· ${o.noPermintaan}` : ""}
                    </p>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Results Input Form */}
        <div className="lg:col-span-3">
          {!selectedOrderId ? (
            <div className="bg-white rounded-xl border border-gray-200 p-12 text-center shadow-sm">
              <p className="text-5xl mb-4">📝</p>
              <h3 className="font-semibold text-gray-900 mb-1 text-lg">Pilih Order Pemeriksaan</h3>
              <p className="text-gray-500 text-sm max-w-md mx-auto">
                Pilih salah satu order dari daftar di sebelah kiri untuk mulai memasukkan nilai hasil pemeriksaan laboratorium.
              </p>
            </div>
          ) : loadingItems ? (
            <div className="bg-white rounded-xl border border-gray-200 p-12 text-center shadow-sm">
              <div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full mx-auto mb-3" />
              <p className="text-gray-500 text-sm">Memuat data pemeriksaan...</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
              {/* Order Patient Header */}
              <div className="px-6 py-4 border-b border-gray-200 bg-gradient-to-r from-blue-50 to-indigo-50/40">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-gray-900 text-base">{orderHeader?.patientName}</span>
                      <span className="font-mono text-xs bg-blue-100 text-blue-800 font-semibold px-2 py-0.5 rounded">
                        {orderHeader?.patientMrn}
                      </span>
                      <span className="font-mono text-xs bg-white text-gray-700 border px-2 py-0.5 rounded">
                        No. Lab: {orderHeader?.noLab || orderHeader?.orderNo}
                      </span>
                    </div>
                    <div className="text-xs text-gray-600 mt-1.5 flex gap-4 flex-wrap">
                      {orderHeader?.patientAge && <span>Umur: <strong>{orderHeader.patientAge}</strong></span>}
                      {orderHeader?.patientGender && (
                        <span>L/P: <strong>{orderHeader.patientGender === "male" ? "L" : "P"}</strong></span>
                      )}
                      {orderHeader?.room && <span>Ruang: <strong>{orderHeader.room}</strong></span>}
                      {orderHeader?.doctorName && <span>Dokter: <strong>{orderHeader.doctorName}</strong></span>}
                    </div>
                    {orderHeader?.diagnosis && (
                      <p className="text-xs text-gray-500 mt-1 italic">
                        Diagnosis: {orderHeader.diagnosis}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0">
                    {saved && <span className="text-xs text-green-700 font-bold bg-green-50 px-2 py-1 rounded border border-green-200">✓ Tersimpan</span>}
                    {canAnalyze && (
                      <button
                        onClick={handleAnalyze}
                        disabled={analyzing}
                        className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 shadow-sm"
                      >
                        {analyzing ? (
                          <>
                            <span className="animate-spin h-3.5 w-3.5 border-2 border-white border-t-transparent rounded-full" />
                            Menganalisa...
                          </>
                        ) : (
                          <>Analisa</>
                        )}
                      </button>
                    )}
                    <button
                      onClick={() => handleSave(false)}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 px-4 py-2 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 shadow-sm"
                    >
                      {saving ? "Menyimpan..." : "💾 Simpan"}
                    </button>
                    <button
                      onClick={() => handleSave(true)}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 shadow-sm"
                    >
                      {saving ? "Memproses..." : "🖨️ Simpan & Cetak Hasil →"}
                    </button>
                  </div>
                </div>
              </div>

              {/* Delta Check - Previous Results */}
              {previousResults.length > 0 && (
                <div className="border-b border-gray-200">
                  <button
                    onClick={() => setShowDelta(!showDelta)}
                    className="w-full flex items-center justify-between px-6 py-3 bg-amber-50 hover:bg-amber-100 transition-colors text-left"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-amber-600 font-semibold text-sm">📊 Hasil Pemeriksaan Sebelumnya (Delta Check)</span>
                      <span className="text-xs bg-amber-200 text-amber-800 px-2 py-0.5 rounded-full font-bold">
                        {previousResults.length} pemeriksaan
                      </span>
                    </div>
                    <span className="text-amber-600 text-lg">{showDelta ? "▲" : "▼"}</span>
                  </button>
                  {showDelta && (
                    <div className="px-6 py-4 bg-amber-50/50 max-h-[40vh] overflow-y-auto">
                      {loadingPrevious ? (
                        <p className="text-amber-600 text-sm">Memuat hasil sebelumnya...</p>
                      ) : (
                        <div className="space-y-4">
                          {previousResults.map((prevOrder, pIdx) => (
                            <div key={pIdx} className="bg-white rounded-lg border border-amber-200 p-3">
                              <div className="flex items-center justify-between mb-2">
                                <span className="text-xs font-bold text-gray-700">
                                  No. Lab: <span className="font-mono">{prevOrder.orderNo}</span>
                                </span>
                                <span className="text-xs text-gray-500">
                                  {new Date(prevOrder.orderDate).toLocaleDateString("id-ID", {
                                    day: "2-digit",
                                    month: "short",
                                    year: "numeric",
                                  })}
                                </span>
                              </div>
                              <table className="w-full text-xs">
                                <thead>
                                  <tr className="text-gray-500 border-b border-gray-200">
                                    <th className="text-left py-1 font-semibold">Parameter</th>
                                    <th className="text-right py-1 font-semibold">Hasil</th>
                                    <th className="text-center py-1 font-semibold">Flag</th>
                                    <th className="text-center py-1 font-semibold">Rujukan</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {prevOrder.items.map((pi, iIdx) => (
                                    <tr key={iIdx} className="border-b border-gray-100 last:border-0">
                                      <td className="py-1 text-gray-700">{pi.testName}</td>
                                      <td className="py-1 text-right font-mono font-bold text-gray-900">
                                        {pi.result}
                                        {pi.unit && <span className="text-gray-500 font-normal ml-1">{pi.unit}</span>}
                                      </td>
                                      <td className="py-1 text-center">
                                        {pi.flag === "H" && <span className="text-red-600 font-bold">↑ High</span>}
                                        {pi.flag === "L" && <span className="text-blue-600 font-bold">↓ Low</span>}
                                        {!pi.flag && <span className="text-green-600">✓</span>}
                                      </td>
                                      <td className="py-1 text-center text-gray-500">
                                        {pi.referenceMin && pi.referenceMax
                                          ? `${pi.referenceMin} - ${pi.referenceMax}`
                                          : pi.referenceMin || pi.referenceMax || "-"}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Notifikasi otomatis nilai kritis */}
              {criticalItems.length > 0 && !showCriticalModal && (
                <div className="px-6 py-3 bg-red-50 border-b border-red-200">
                  <div className="flex items-start gap-2">
                    <span className="text-red-600 text-lg leading-none">⚠</span>
                    <div className="text-sm text-red-800">
                      <span className="font-bold">Nilai Kritis Terdeteksi: </span>
                      {criticalItems.map((item) => {
                        const crit = criticalOf(item, results[item.id]?.result || "");
                        return (
                          <span key={item.id} className="inline-flex items-center gap-1 mr-2 font-semibold">
                            {item.testName} ({results[item.id]?.result}
                            {item.unit ? ` ${item.unit}` : ""}){" "}
                            <span className="font-bold text-red-600">
                              {crit === "tinggi" ? "↑↑ krit" : "↓↓ krit"}
                            </span>
                          </span>
                        );
                      })}
                      <span className="block text-xs mt-0.5 text-red-700">
                        Laporan Nilai Kritis wajib diisi saat menyimpan hasil.
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Items Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-600 uppercase">
                    <tr>
                      <th className="text-left py-3 px-4 w-1/4">Parameter</th>
                      <th className="text-left py-3 px-4 w-1/4">Nilai Hasil</th>
                      <th className="text-center py-3 px-4">Satuan</th>
                      <th className="text-center py-3 px-4">Nilai Rujukan</th>
                      <th className="text-center py-3 px-4 w-20">Flag</th>
                      <th className="text-left py-3 px-4">Catatan</th>
                      <th className="text-center py-3 px-4 w-16">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {items.map((item) => {
                      const r = results[item.id] || { result: "", flag: "", notes: "" };
                      const crit = r.result ? criticalOf(item, r.result) : null;
                      return (
                        <tr key={item.id} className="hover:bg-gray-50/60 transition-colors">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-gray-900">{item.testName}</p>
                            <p className="text-xs text-gray-400 font-mono">
                              {item.testCode} · {item.categoryName || "Umum"}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            {(() => {
                              const options = getChoiceOptions(item);
                              return (
                                <>
                                  <input
                                    type="text"
                                    list={options ? `result-options-${item.id}` : undefined}
                                    value={r.result}
                                    onChange={(e) => updateResult(item.id, "result", e.target.value, item)}
                                    className={`w-full px-3 py-1.5 border rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500 font-medium ${
                                      crit
                                        ? "border-red-400 bg-red-50 text-red-900 font-bold"
                                        : r.flag === "H"
                                        ? "border-red-300 bg-red-50/70 text-red-900 font-bold"
                                        : r.flag === "L"
                                        ? "border-blue-300 bg-blue-50/70 text-blue-900 font-bold"
                                        : "border-gray-300 bg-white"
                                    }`}
                                    placeholder={options ? "Pilih atau ketik manual..." : "Masukkan hasil..."}
                                  />
                                  {options && (
                                    <datalist id={`result-options-${item.id}`}>
                                      {options.map((opt) => (
                                        <option key={opt} value={opt} />
                                      ))}
                                    </datalist>
                                  )}
                                </>
                              );
                            })()}
                          </td>
                          <td className="py-3 px-4 text-center text-gray-500 text-xs">{item.unit || "-"}</td>
                          <td className="py-3 px-4 text-center text-gray-500 text-xs font-mono">
                            {item.referenceText ||
                              (item.referenceMin && item.referenceMax
                                ? `${item.referenceMin} - ${item.referenceMax}`
                                : "-")}
                          </td>
                          <td className="py-3 px-4 text-center">
                            {crit ? (
                              <span
                                className="inline-flex px-2 py-0.5 rounded text-xs font-bold bg-red-600 text-white border border-red-700"
                                title={crit === "tinggi" ? "Nilai kritis tinggi (di atas Nilai Kritis Maksimum)" : "Nilai kritis rendah (di bawah Nilai Kritis Minimum)"}
                              >
                                {crit === "tinggi" ? "↑↑ krit" : "↓↓ krit"}
                              </span>
                            ) : r.flag ? (
                              <span
                                className={`inline-flex px-2 py-0.5 rounded text-xs font-bold ${
                                  r.flag === "H"
                                    ? "bg-red-100 text-red-700 border border-red-200"
                                    : "bg-blue-100 text-blue-700 border border-blue-200"
                                }`}
                              >
                                {r.flag === "H" ? "↑ High" : "↓ Low"}
                              </span>
                            ) : r.result ? (
                              <span className="text-emerald-600 font-bold text-xs">✓ Normal</span>
                            ) : null}
                          </td>
                          <td className="py-3 px-4">
                            <input
                              type="text"
                              value={r.notes}
                              onChange={(e) => updateResult(item.id, "notes", e.target.value, item)}
                              className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                              placeholder="Catatan..."
                            />
                          </td>
                          <td className="py-3 px-4 text-center">
                            <button
                              onClick={() => handleDeleteItem(item.id)}
                              className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                              title="Hapus Item"
                            >
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={1.5}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                              </svg>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {selectedOrderId && canAnalyze && (
            <div className="mt-6">
              {analyzing && (
                <div className="bg-white rounded-2xl border border-indigo-200 shadow-sm p-10 text-center">
                  <div className="animate-spin h-10 w-10 border-4 border-indigo-500 border-t-transparent rounded-full mx-auto mb-4" />
                  <p className="font-semibold text-gray-800">Menganalisa hasil pemeriksaan...</p>
                  <p className="text-gray-500 text-sm mt-1">
                    Sistem sedang menginterpretasi hasil sesuai standar dokter spesialis patologi klinik
                  </p>
                </div>
              )}

              {analysisError && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">
                  {analysisError}
                </div>
              )}

              {analysis && <AnalysisResultPanel analysis={analysis} />}
            </div>
          )}
        </div>
      </div>

      {/* ===== DIALOG LAPORAN NILAI KRITIS (muncul otomatis, wajib diisi) ===== */}
      {showCriticalModal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl w-full max-w-4xl max-h-[90vh] overflow-y-auto shadow-2xl border-t-4 border-red-600">
            {/* Header */}
            <div className="px-6 py-4 border-b border-red-100 bg-red-50">
              <h2 className="text-lg font-bold text-red-800">
                ⚠ Laporan Nilai Kritis
              </h2>
              <p className="text-sm text-red-700 mt-1">
                Nilai parameter di luar batas nilai kritis terdeteksi. Laporan ini{" "}
                <strong>wajib diisi</strong> sebelum hasil pemeriksaan dapat disimpan.
              </p>
              <p className="text-xs text-gray-600 mt-1.5">
                Pasien: <strong>{orderHeader?.patientName || "-"}</strong> · RM:{" "}
                <span className="font-mono">{orderHeader?.patientMrn || "-"}</span> · No. Lab:{" "}
                <span className="font-mono">{orderHeader?.noLab || orderHeader?.orderNo || "-"}</span>
              </p>
            </div>

            {/* Tabel laporan */}
            <div className="p-6">
              <div className="overflow-x-auto">
                <table className="w-full text-sm border border-gray-200 rounded-lg">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-600 uppercase">
                      <th className="text-left py-2.5 px-3">Parameter (otomatis)</th>
                      <th className="text-center py-2.5 px-3 w-28">Flag</th>
                      <th className="text-left py-2.5 px-3 w-36">Nilai *</th>
                      <th className="text-left py-2.5 px-3 w-52">Pelapor *</th>
                      <th className="text-left py-2.5 px-3 w-52">Penerima *</th>
                      <th className="text-left py-2.5 px-3 w-56">Jam Lapor (otomatis)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {criticalRows.map((row) => (
                      <tr key={row.itemId} className="bg-red-50/40">
                        <td className="py-2.5 px-3 font-semibold text-gray-900">
                          {row.parameter}
                          {row.satuan ? <span className="text-xs text-gray-400 ml-1">({row.satuan})</span> : null}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="inline-flex px-2 py-0.5 rounded text-xs font-bold bg-red-600 text-white border border-red-700">
                            {row.jenis === "tinggi" ? "↑↑ krit" : "↓↓ krit"}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="text"
                            value={row.nilai}
                            onChange={(e) => updateCriticalRow(row.itemId, "nilai", e.target.value)}
                            placeholder="Nilai kritis..."
                            className="w-full px-2.5 py-1.5 border border-red-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-red-500 font-semibold"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="text"
                            value={row.pelapor}
                            onChange={(e) => updateCriticalRow(row.itemId, "pelapor", e.target.value)}
                            placeholder="Nama pelapor..."
                            className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="text"
                            value={row.penerima}
                            onChange={(e) => updateCriticalRow(row.itemId, "penerima", e.target.value)}
                            placeholder="Nama penerima laporan..."
                            className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="px-2.5 py-1.5 bg-gray-100 border border-gray-200 rounded-lg text-xs text-gray-700 font-mono whitespace-nowrap">
                            {criticalClock || "-"}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 space-y-1">
                <p className="text-xs text-gray-500">
                  Kolom <strong>Parameter</strong> terisi otomatis oleh sistem dari parameter yang
                  bernilai kritis. Kolom <strong>Nilai</strong>, <strong>Pelapor</strong>, dan{" "}
                  <strong>Penerima</strong> wajib diisi.
                </p>
                <p className="text-xs text-gray-500">
                  <strong>Jam Lapor</strong> dicatat otomatis oleh sistem pada saat tombol{" "}
                  <strong>Simpan</strong> diklik.
                </p>
              </div>
            </div>

            {/* Tombol aksi */}
            <div className="px-6 py-4 border-t border-gray-200 flex flex-col sm:flex-row gap-3 justify-end bg-gray-50">
              <button
                type="button"
                onClick={() => {
                  // Batal = batalkan penyimpanan hasil (laporan wajib)
                  setShowCriticalModal(false);
                  setCriticalRows([]);
                }}
                disabled={criticalSaving}
                className="px-5 py-2.5 border border-gray-300 bg-white text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-50 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleCriticalSubmit}
                disabled={criticalSaving}
                className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-semibold disabled:opacity-50 shadow-sm"
              >
                {criticalSaving ? "Menyimpan..." : "💾 Simpan Laporan & Lanjutkan"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ResultsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 lg:p-8">
          <div className="skeleton h-96 rounded-xl" />
        </div>
      }
    >
      <ResultsContent />
    </Suspense>
  );
}
