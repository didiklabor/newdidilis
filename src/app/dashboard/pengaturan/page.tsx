"use client";

import { useEffect, useState } from "react";
import { apiGet, clearApiCache } from "@/lib/api-client";

interface AppSettings {
  dokterPjKlinik: string | null;
  dokterPjPa: string | null;
  autoLogoutMinutes: number | null;
  sidebarColor: string | null;
  sidebarFontSize: number | null;
  sidebarFontWeight: string | null;
  alamatSurat: string | null;
}

const WEIGHT_OPTIONS = [
  { value: "normal", label: "Normal (400)" },
  { value: "medium", label: "Medium (500)" },
  { value: "semibold", label: "Semi Bold (600)" },
  { value: "bold", label: "Bold (700)" },
];

const COLOR_PRESETS = [
  { value: "", label: "Default (gradien biru)" },
  { value: "#1e3a8a", label: "Biru Tua" },
  { value: "#0f766e", label: "Teal Tua" },
  { value: "#166534", label: "Hijau Tua" },
  { value: "#7c2d12", label: "Cokelat Tua" },
  { value: "#4c1d95", label: "Ungu Tua" },
  { value: "#312e81", label: "Indigo Tua" },
  { value: "#334155", label: "Abu Gelap" },
  { value: "#7f1d1d", label: "Merah Tua" },
];

export default function PengaturanPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [role, setRole] = useState<string>("");

  const [dokterPjKlinik, setDokterPjKlinik] = useState("");
  const [dokterPjPa, setDokterPjPa] = useState("");
  const [autoLogoutMinutes, setAutoLogoutMinutes] = useState("");
  const [sidebarColor, setSidebarColor] = useState("");
  const [sidebarFontSize, setSidebarFontSize] = useState("");
  const [sidebarFontWeight, setSidebarFontWeight] = useState("");
  const [alamatSurat, setAlamatSurat] = useState("");

  useEffect(() => {
    const token = localStorage.getItem("lis_token");
    try {
      const base64Url = (token || "").split(".")[1];
      if (base64Url) {
        const json = decodeURIComponent(
          atob(base64Url.replace(/-/g, "+").replace(/_/g, "/"))
            .split("")
            .map((c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0"))
            .join("")
        );
        const payload = JSON.parse(json);
        setRole(payload?.role || "");
        if (payload?.role !== "superadmin") {
          setLoading(false);
          return;
        }
      }
    } catch {
      /* diabaikan — API tetap memvalidasi */
    }

    apiGet<{ settings: AppSettings | null }>("/api/settings", 30_000)
      .then((d) => {
        const s = d.settings;
        setDokterPjKlinik(s?.dokterPjKlinik || "");
        setDokterPjPa(s?.dokterPjPa || "");
        setAutoLogoutMinutes(s?.autoLogoutMinutes ? String(s.autoLogoutMinutes) : "");
        setSidebarColor(s?.sidebarColor || "");
        setSidebarFontSize(s?.sidebarFontSize ? String(s.sidebarFontSize) : "");
        setSidebarFontWeight(s?.sidebarFontWeight || "");
        setAlamatSurat(s?.alamatSurat || "");
      })
      .catch(() => setMsg({ type: "err", text: "Gagal memuat pengaturan" }))
      .finally(() => setLoading(false));
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dokterPjKlinik: dokterPjKlinik.trim() || null,
          dokterPjPa: dokterPjPa.trim() || null,
          autoLogoutMinutes: autoLogoutMinutes === "" ? null : Number(autoLogoutMinutes),
          sidebarColor: sidebarColor || null,
          sidebarFontSize: sidebarFontSize === "" ? null : Number(sidebarFontSize),
          sidebarFontWeight: sidebarFontWeight || null,
          alamatSurat: alamatSurat.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ type: "err", text: data.error || "Gagal menyimpan pengaturan" });
      } else {
        setMsg({ type: "ok", text: "Pengaturan berhasil disimpan. Perubahan sidebar & auto logout langsung berlaku." });
        clearApiCache();
        // Terapkan langsung ke sidebar tanpa reload penuh
        window.dispatchEvent(new CustomEvent("app-settings-updated"));
      }
    } catch {
      setMsg({ type: "err", text: "Terjadi kesalahan koneksi" });
    }
    setSaving(false);
  }

  const inputCls =
    "w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white";
  const labelCls = "block text-sm font-medium text-gray-700 mb-1.5";

  if (loading) {
    return (
      <div className="p-6 lg:p-8">
        <div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full mx-auto mt-12" />
        <p className="text-center text-gray-500 text-sm mt-3">Memuat pengaturan...</p>
      </div>
    );
  }

  if (role !== "superadmin") {
    return (
      <div className="p-6 lg:p-8">
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-8 text-center max-w-lg mx-auto mt-8">
          <p className="text-4xl mb-3">🔒</p>
          <h1 className="font-bold text-lg mb-1">Akses Ditolak</h1>
          <p className="text-sm">Menu Pengaturan hanya dapat diakses oleh akun superadmin.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 lg:p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Pengaturan</h1>
        <p className="text-gray-500 text-sm mt-1">
          Konfigurasi penanggung jawab laboratorium, auto logout, dan tampilan sidebar aplikasi
        </p>
      </div>

      {msg && (
        <div
          className={`mb-6 rounded-lg px-4 py-3 text-sm font-medium border ${
            msg.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-700"
              : "bg-red-50 border-red-200 text-red-700"
          }`}
        >
          {msg.text}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6 max-w-3xl">
        {/* Penanggung Jawab Laboratorium */}
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h2 className="text-sm font-bold uppercase tracking-wider text-gray-700 mb-4">
            🩺 Dokter Penanggung Jawab Laboratorium
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Penanggung Jawab Laboratorium Klinik</label>
              <input
                type="text"
                value={dokterPjKlinik}
                onChange={(e) => setDokterPjKlinik(e.target.value)}
                placeholder="cth: dr. Ruri Rizki Anriani, Sp.PK"
                className={inputCls}
              />
              <p className="text-[11px] text-gray-400 mt-1">
                Nama ini otomatis dipakai pada QR &quot;Penanggung Jawab&quot; di hasil cetak/PDF laboratorium klinik.
              </p>
            </div>
            <div>
              <label className={labelCls}>Penanggung Jawab Laboratorium PA</label>
              <input
                type="text"
                value={dokterPjPa}
                onChange={(e) => setDokterPjPa(e.target.value)}
                placeholder="cth: dr. Budi Santoso, Sp.PA"
                className={inputCls}
              />
              <p className="text-[11px] text-gray-400 mt-1">
                Nama ini otomatis dipakai pada QR &quot;Penanggung Jawab&quot; di hasil cetak/PDF Patologi Anatomik (PA).
              </p>
            </div>
          </div>
        </div>

        {/* Alamat Surat */}
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h2 className="text-sm font-bold uppercase tracking-wider text-gray-700 mb-4">
            📬 Alamat Surat Hasil Laboratorium
          </h2>
          <div className="max-w-xl">
            <label className={labelCls}>Alamat Surat</label>
            <textarea
              rows={2}
              maxLength={255}
              value={alamatSurat}
              onChange={(e) => setAlamatSurat(e.target.value)}
              placeholder="cth: Jln.Raya Belitang-Rasuan No.1, Ogan Komering Ulu Timur"
              className={inputCls}
            />
            <p className="text-[11px] text-gray-400 mt-1">
              Ditampilkan pada kalimat "&lt;Alamat Surat&gt;, &lt;tanggal&gt;" di blok tanda tangan Petugas
              Laboratorium pada setiap hasil cetak/PDF laboratorium (menggantikan nama pasien).
            </p>
          </div>
        </div>

        {/* Auto Logout */}
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h2 className="text-sm font-bold uppercase tracking-wider text-gray-700 mb-4">
            ⏱️ Auto Logout (Tidak Ada Aktivitas)
          </h2>
          <div className="max-w-xs">
            <label className={labelCls}>Durasi tidak aktif (menit)</label>
            <input
              type="number"
              min={0}
              max={1440}
              value={autoLogoutMinutes}
              onChange={(e) => setAutoLogoutMinutes(e.target.value)}
              placeholder="cth: 15"
              className={inputCls}
            />
            <p className="text-[11px] text-gray-400 mt-1">
              Aplikasi otomatis keluar bila tidak ada aktivitas selama durasi ini. Kosongkan atau 0 untuk menonaktifkan.
            </p>
          </div>
        </div>

        {/* Tampilan Sidebar */}
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h2 className="text-sm font-bold uppercase tracking-wider text-gray-700 mb-4">
            🎨 Tampilan Sidebar
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-1">
              <label className={labelCls}>Warna Sidebar</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(sidebarColor) ? sidebarColor : "#1e40af"}
                  onChange={(e) => setSidebarColor(e.target.value)}
                  className="w-10 h-10 rounded border border-gray-300 cursor-pointer bg-white p-0.5"
                  title="Pilih warna sidebar"
                />
                <input
                  type="text"
                  value={sidebarColor}
                  onChange={(e) => setSidebarColor(e.target.value)}
                  placeholder="kosongkan = default"
                  className={inputCls + " flex-1"}
                />
              </div>
              <select
                value={COLOR_PRESETS.some((c) => c.value === sidebarColor) ? sidebarColor : ""}
                onChange={(e) => setSidebarColor(e.target.value)}
                className={inputCls + " mt-2"}
                title="Preset warna"
              >
                {COLOR_PRESETS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Ukuran Font Sidebar (px)</label>
              <input
                type="number"
                min={10}
                max={24}
                value={sidebarFontSize}
                onChange={(e) => setSidebarFontSize(e.target.value)}
                placeholder="kosongkan = default (14px)"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Ketebalan Font Sidebar</label>
              <select
                value={sidebarFontWeight}
                onChange={(e) => setSidebarFontWeight(e.target.value)}
                className={inputCls + " bg-white"}
              >
                <option value="">- Default (500) -</option>
                {WEIGHT_OPTIONS.map((w) => (
                  <option key={w.value} value={w.value}>
                    {w.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div
            className="mt-4 rounded-lg p-3 text-white text-sm"
            style={{
              backgroundColor: sidebarColor || "#1e3a8a",
              fontSize: sidebarFontSize ? `${sidebarFontSize}px` : "14px",
              fontWeight: mapWeight(sidebarFontWeight),
            }}
          >
            Pratinjau tampilan menu sidebar
          </div>
        </div>

        <div className="flex items-center gap-3 pb-4">
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 shadow-sm flex items-center gap-2"
          >
            {saving ? (
              <>
                <div className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
                Menyimpan...
              </>
            ) : (
              "💾 Simpan Pengaturan"
            )}
          </button>
        </div>
      </form>
    </div>
  );
}

function mapWeight(w: string): number {
  switch (w) {
    case "normal":
      return 400;
    case "medium":
      return 500;
    case "semibold":
      return 600;
    case "bold":
      return 700;
    default:
      return 500;
  }
}
