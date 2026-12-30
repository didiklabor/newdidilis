"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { apiGet, apiMutate, clearApiCache } from "@/lib/api-client";
import {
  PA_TEMPLATES,
  printPaReport,
  exportPaReportPdf,
  buildDoctorQrText,
  type PaLetterhead,
  type PaQrAssets,
} from "@/lib/pa-report";

interface Patient {
  id: number;
  medicalRecordNo: string;
  noLab: string | null;
  noPermintaan: string | null;
  name: string;
  gender: string;
  dateOfBirth: string;
  age: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  bloodType: string | null;
  insuranceNo: string | null;
  paymentStatus: string | null;
  doctorId: number | null;
  doctorName: string | null;
  doctorSpecialization: string | null;
  room: string | null;
  diagnosis: string | null;
  createdAt: string;
  updatedAt: string;
}

interface Doctor {
  id: number;
  name: string;
  specialization: string | null;
}

interface PoliOption {
  id: number;
  name: string;
}

interface PaymentStatusOption {
  id: number;
  name: string;
}

interface PaPatient {
  id: number;
  noRm: string | null;
  noPa: string | null;
  name: string;
  dateOfBirth: string | null;
  age: string | null;
  gender: string | null;
  address: string | null;
  asalRuangan: string | null;
  birthPlace: string | null;
  nik: string | null;
  phone: string | null;
  sampleLocation: string | null;
  malignant: boolean | null;
  receiveDate: string | null;
  reportDate: string | null;
  referralSource: string | null;
  paymentStatus: string | null;
  doctorId: number | null;
  doctorName: string | null;
  examinationType: string | null;
  diagnosis: string | null;
  makroskopis: string | null;
  mikroskopis: string | null;
  kesan: string | null;
  saran: string | null;
  catatan: string | null;
  topografi: string | null;
  morfologi: string | null;
  selectedTemplates: string | null;
  createdAt: string;
}

interface PaSearchHit {
  source: "pa" | "lab";
  paPatient?: PaPatient;
  labPatient?: Patient;
}

// Jenis pemeriksaan PA standar + opsi "Lainnya" untuk input bebas
const PA_EXAM_TYPES = [
  "Histopatologi",
  "Sitopatologi",
  "Imunohistokimia (IHC)",
  "FNAB (Usir Jarum Halus)",
  "Sitologi Urin",
  "PAP Smear",
];

const COMMON_ROOMS = [
  "IGD (Instalasi Gawat Darurat)",
  "Poli Umum",
  "Poli Penyakit Dalam",
  "Poli Anak",
  "Poli Kebidanan & Kandungan",
  "Poli Jantung",
  "Poli Bedah",
  "Poli Saraf",
  "Rawat Inap Melati",
  "Rawat Inap Mawar",
  "Rawat Inap Dahlia",
  "Rawat Inap Anggrek",
  "ICU / ICCU",
  "NICU / PICU",
  "Ruang Operasi (OK)",
  "Medical Check Up (MCU)",
  "Rujukan Luar",
];

// Helper: hitung umur dari tanggal lahir (dipakai form Lab & form PA)
function calculateAgeFromDob(dobString: string): string {
  if (!dobString) return "";
  const dob = new Date(dobString);
  if (isNaN(dob.getTime())) return "";
  const today = new Date();
  let years = today.getFullYear() - dob.getFullYear();
  let months = today.getMonth() - dob.getMonth();
  if (months < 0 || (months === 0 && today.getDate() < dob.getDate())) {
    years--;
    months += 12;
  }
  if (today.getDate() < dob.getDate()) {
    months--;
  }
  if (years > 0) {
    return `${years} Tahun${months > 0 ? ` ${months} Bulan` : ""}`;
  } else if (months > 0) {
    return `${months} Bulan`;
  } else {
    const days = Math.floor((today.getTime() - dob.getTime()) / (1000 * 60 * 60 * 24));
    return `${Math.max(0, days)} Hari`;
  }
}

export default function PatientsPage() {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [genderFilter, setGenderFilter] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("");
  const [recentOnly, setRecentOnly] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Patient | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);

  // ===== Pencarian pasien & cek No. RM (modal Pendaftaran Pasien & Permintaan Lab) =====
  const [labSearchQuery, setLabSearchQuery] = useState("");
  const [labSearchResults, setLabSearchResults] = useState<Patient[]>([]);
  const [labSearching, setLabSearching] = useState(false);
  const [labSearchOpen, setLabSearchOpen] = useState(false);
  const [rmFound, setRmFound] = useState<Patient | null>(null);
  const selectedExistingRef = useRef<Patient | null>(null);
  const dismissedRmRef = useRef<string | null>(null);
  const labFillingRef = useRef(false);

  // Tab aktif: "lab" = data pasien lab (default), "pa" = Tambah Pasien PA
  const [activeTab, setActiveTab] = useState<"lab" | "pa">("lab");
  // Modal "Input Pasien PA" — dibuka dari tombol header saat tab PA aktif
  const [paModalOpen, setPaModalOpen] = useState(false);

  // Master data Poli & Status Pembayaran (dikelola di menu Dokter Pengirim)
  const [polisOptions, setPolisOptions] = useState<PoliOption[]>([]);
  const [paymentStatusOptions, setPaymentStatusOptions] = useState<PaymentStatusOption[]>([]);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(search);
    }, 300);
    return () => clearTimeout(handler);
  }, [search]);

  // Form State
  const [form, setForm] = useState({
    noLab: "",
    noPermintaan: "",
    medicalRecordNo: "",
    name: "",
    gender: "male",
    dateOfBirth: "",
    age: "",
    phone: "",
    email: "",
    address: "",
    bloodType: "",
    insuranceNo: "",
    paymentStatus: "UMUM",
    customPayment: "",
    doctorId: "",
    room: "",
    diagnosis: "",
  });

  const fetchPatients = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ search: debouncedSearch, page: String(page), limit: "15" });
      if (genderFilter) params.set("gender", genderFilter);
      if (paymentFilter) params.set("paymentStatus", paymentFilter);
      if (recentOnly && !debouncedSearch) params.set("recent24", "1");

      const data = await apiGet<{ patients?: Patient[]; totalPages?: number; total?: number }>(`/api/patients?${params}`);
      setPatients(data.patients || []);
      setTotalPages(data.totalPages || 1);
      setTotal(data.total || 0);
    } catch {
      setPatients([]);
    }
    setLoading(false);
  }, [debouncedSearch, genderFilter, paymentFilter, recentOnly, page]);

  useEffect(() => {
    fetchPatients();
  }, [fetchPatients]);

  useEffect(() => {
    apiGet<{ doctors?: Doctor[] }>("/api/doctors", 60_000)
      .then((d) => setDoctors(d.doctors || []))
      .catch(() => setDoctors([]));

    // Muat master Poli & Status Pembayaran untuk semua dropdown terkait
    apiGet<{ polis?: (PoliOption & { active?: boolean })[] }>("/api/polis", 60_000)
      .then((d) => setPolisOptions((d.polis || []).filter((x) => x.active !== false)))
      .catch(() => setPolisOptions([]));
    apiGet<{ paymentStatuses?: (PaymentStatusOption & { active?: boolean })[] }>(
      "/api/payment-statuses",
      60_000
    )
      .then((d) => setPaymentStatusOptions((d.paymentStatuses || []).filter((x) => x.active !== false)))
      .catch(() => setPaymentStatusOptions([]));
  }, []);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, genderFilter, paymentFilter, recentOnly]);

  // Pencarian pasien terdaftar berdasarkan nama (hanya saat menambah pasien lab baru)
  useEffect(() => {
    if (!showModal || editing) return;
    const q = labSearchQuery.trim();
    if (q.length < 2) {
      setLabSearchResults([]);
      setLabSearchOpen(false);
      return;
    }
    const t = setTimeout(async () => {
      setLabSearching(true);
      try {
        const data = await apiGet<{ patients?: Patient[] }>(
          `/api/patients?search=${encodeURIComponent(q)}&limit=8&page=1`,
          15_000,
          { bypassCache: true }
        );
        setLabSearchResults(data.patients || []);
        setLabSearchOpen(true);
      } catch {
        setLabSearchResults([]);
        setLabSearchOpen(true);
      }
      setLabSearching(false);
    }, 300);
    return () => clearTimeout(t);
  }, [labSearchQuery, showModal, editing]);

  // Cek No. RM ganda saat pendaftaran: tawarkan pakai data pasien yang sudah ada atau RM baru
  useEffect(() => {
    if (!showModal || editing) return;
    const rm = form.medicalRecordNo.trim();
    if (!rm) {
      setRmFound(null);
      return;
    }
    if (labFillingRef.current) return;
    if (dismissedRmRef.current === rm) return;
    const t = setTimeout(async () => {
      try {
        const data = await apiGet<{ patients?: Patient[] }>(
          `/api/patients?search=${encodeURIComponent(rm)}&limit=10&page=1`,
          15_000,
          { bypassCache: true }
        );
        const exact =
          (data.patients || []).find(
            (p) => (p.medicalRecordNo || "").toLowerCase() === rm.toLowerCase()
          ) || null;
        setRmFound(exact);
        if (!exact && selectedExistingRef.current) {
          // No. RM diganti menjadi nomor baru → kembali ke alur pasien baru
          selectedExistingRef.current = null;
        }
      } catch {
        setRmFound(null);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [form.medicalRecordNo, showModal, editing]);

  // Helper function to calculate age from date of birth
  const handleDobChange = (dob: string) => {
    const autoAge = calculateAgeFromDob(dob);
    setForm((prev) => ({
      ...prev,
      dateOfBirth: dob,
      age: autoAge,
    }));
  };

  // Isi kolom identitas pasien lab otomatis dari pasien terpilih (pencarian / cek RM)
  const applyPatientToLabForm = (p: Patient) => {
    labFillingRef.current = true;
    const ps = p.paymentStatus || "UMUM";
    const isCustom = !["BPJS", "UMUM"].includes(ps);
    setForm((prev) => ({
      ...prev,
      medicalRecordNo: p.medicalRecordNo || prev.medicalRecordNo,
      name: p.name || prev.name,
      gender: p.gender || prev.gender,
      dateOfBirth: p.dateOfBirth || prev.dateOfBirth,
      age: p.age || (p.dateOfBirth ? calculateAgeFromDob(p.dateOfBirth) : prev.age),
      phone: p.phone || prev.phone,
      email: p.email || prev.email,
      address: p.address || prev.address,
      bloodType: p.bloodType || prev.bloodType,
      insuranceNo: p.insuranceNo || prev.insuranceNo,
      paymentStatus: isCustom ? "Jaminan Lainnya" : ps,
      customPayment: isCustom ? ps : prev.customPayment,
      doctorId: p.doctorId?.toString() || prev.doctorId,
      room: p.room || prev.room,
      diagnosis: p.diagnosis || prev.diagnosis,
    }));
    selectedExistingRef.current = p;
    dismissedRmRef.current = (p.medicalRecordNo || "").trim();
    setLabSearchOpen(false);
    setLabSearchQuery("");
    setRmFound(null);
    setTimeout(() => {
      labFillingRef.current = false;
    }, 600);
  };

  const useExistingRmPatient = () => {
    if (!rmFound) return;
    applyPatientToLabForm(rmFound);
  };

  const useNewRm = () => {
    dismissedRmRef.current = form.medicalRecordNo.trim();
    selectedExistingRef.current = null;
    setRmFound(null);
  };

  const openCreate = () => {
    setEditing(null);
    setForm({
      noLab: "Otomatis oleh sistem",
      noPermintaan: "Otomatis oleh sistem",
      medicalRecordNo: "",
      name: "",
      gender: "male",
      dateOfBirth: "",
      age: "",
      phone: "",
      email: "",
      address: "",
      bloodType: "",
      insuranceNo: "",
      paymentStatus: "UMUM",
      customPayment: "",
      doctorId: doctors[0]?.id?.toString() || "",
      room: "Poli Umum",
      diagnosis: "",
    });
    setLabSearchQuery("");
    setLabSearchResults([]);
    setLabSearchOpen(false);
    setRmFound(null);
    selectedExistingRef.current = null;
    dismissedRmRef.current = null;
    labFillingRef.current = false;
    setShowModal(true);
  };

  const openEdit = (p: Patient) => {
    setEditing(p);
    const ps = p.paymentStatus || "UMUM";
    const isCustom = !["BPJS", "UMUM"].includes(ps);
    setForm({
      noLab: p.noLab || `LAB-${new Date().getFullYear()}-${String(p.id).padStart(4, "0")}`,
      noPermintaan: p.noPermintaan || `REQ-${new Date().getFullYear()}-${String(p.id).padStart(4, "0")}`,
      medicalRecordNo: p.medicalRecordNo,
      name: p.name,
      gender: p.gender,
      dateOfBirth: p.dateOfBirth,
      age: p.age || calculateAgeFromDob(p.dateOfBirth),
      phone: p.phone || "",
      email: p.email || "",
      address: p.address || "",
      bloodType: p.bloodType || "",
      insuranceNo: p.insuranceNo || "",
      paymentStatus: isCustom ? "Jaminan Lainnya" : ps,
      customPayment: isCustom ? ps : "",
      doctorId: p.doctorId?.toString() || "",
      room: p.room || "",
      diagnosis: p.diagnosis || "",
    });
    setLabSearchQuery("");
    setLabSearchResults([]);
    setLabSearchOpen(false);
    setRmFound(null);
    selectedExistingRef.current = null;
    dismissedRmRef.current = null;
    labFillingRef.current = false;
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);

    try {
      const submitData = {
        ...form,
        paymentStatus: form.paymentStatus === "Jaminan Lainnya" ? form.customPayment : form.paymentStatus,
      };

      // Pasien yang sudah terdaftar dipilih (via pencarian nama / cek No. RM):
      // perbarui identitas pasien tersebut lalu lanjutkan ke order pemeriksaan lab
      if (!editing && selectedExistingRef.current) {
        const existing = selectedExistingRef.current;
        const data = await apiMutate<{ patient: Patient }>(
          `/api/patients/${existing.id}`,
          "PUT",
          submitData
        );
        setShowModal(false);
        window.location.href = `/dashboard/orders/new?patientId=${data?.patient?.id || existing.id}`;
        return;
      }

      const url = editing ? `/api/patients/${editing.id}` : "/api/patients";
      const method = editing ? "PUT" : "POST";

      const data = await apiMutate<{ patient: Patient }>(url, method, submitData);

      setShowModal(false);

      // Jika buat pasien baru, langsung masuk ke menu order pemeriksaan lab
      if (!editing && data?.patient?.id) {
        window.location.href = `/dashboard/orders/new?patientId=${data.patient.id}`;
        return;
      }

      fetchPatients();
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Gagal menyimpan pasien");
    }

    setSaving(false);
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Yakin ingin menghapus data pasien ini?")) return;

    setDeleting(id);
    try {
      await apiMutate(`/api/patients/${id}`, "DELETE");
      fetchPatients();
    } catch (err: any) {
      alert(err.message || "Gagal menghapus pasien. Mungkin masih ada data order terkait.");
    }
    setDeleting(null);
  };

  return (
    <div className="p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Data Pasien</h1>
          <p className="text-gray-500 text-sm mt-1">
            Kelola data identitas pasien laboratorium ({total} pasien terdaftar)
          </p>
        </div>
        <button
          onClick={() => (activeTab === "pa" ? setPaModalOpen(true) : openCreate())}
          className={`inline-flex items-center gap-2 text-white px-4 py-2.5 rounded-lg text-sm font-medium transition-colors shadow-sm ${
            activeTab === "pa" ? "bg-purple-600 hover:bg-purple-700" : "bg-blue-600 hover:bg-blue-700"
          }`}
        >
          {activeTab === "pa" ? "➕ Tambah Pasien baru PA" : "➕ Tambah Pasien Baru"}
        </button>
      </div>

      {/* Tab Bar: Data Pasien Lab | Tambah Pasien PA */}
      <div className="flex flex-wrap gap-2 mb-6 border-b border-gray-200">
        <button
          onClick={() => {
            setActiveTab("lab");
            setPaModalOpen(false);
          }}
          className={`px-4 py-2.5 text-sm font-medium rounded-t-lg border-b-2 transition-colors ${
            activeTab === "lab"
              ? "text-blue-700 border-blue-600 bg-blue-50/60"
              : "text-gray-500 border-transparent hover:text-gray-700 hover:bg-gray-50"
          }`}
        >
          👥 Data Pasien Lab
        </button>
        <button
          onClick={() => {
            setActiveTab("pa");
            setPaModalOpen(false);
          }}
          className={`px-4 py-2.5 text-sm font-medium rounded-t-lg border-b-2 transition-colors ${
            activeTab === "pa"
              ? "text-purple-700 border-purple-600 bg-purple-50/60"
              : "text-gray-500 border-transparent hover:text-gray-700 hover:bg-gray-50"
          }`}
        >
          🧬 Tambah Pasien PA
        </button>
      </div>

      {activeTab === "lab" && (
      <>
      {/* Search Filter */}
      <div className="mb-6 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1 max-w-md">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">🔍</span>
            <input
              type="text"
              placeholder="Cari nama, No. RM, No. Lab, No. Permintaan, telepon..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white"
            />
          </div>
          <select
            value={genderFilter}
            onChange={(e) => setGenderFilter(e.target.value)}
            className="px-3 py-2.5 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500 bg-white"
          >
            <option value="">Semua Jenis Kelamin</option>
            <option value="male">Laki-laki (L)</option>
            <option value="female">Perempuan (P)</option>
          </select>
          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="px-3 py-2.5 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500 bg-white"
          >
            <option value="">Semua Pembayaran</option>
            <option value="BPJS">BPJS</option>
            <option value="UMUM">UMUM</option>
            <option value="Jaminan Lainnya">Jaminan Lainnya</option>
            {paymentStatusOptions
              .filter((ps) => !["BPJS", "UMUM", "Jaminan Lainnya"].includes(ps.name))
              .map((ps) => (
                <option key={ps.id} value={ps.name}>
                  {ps.name}
                </option>
              ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-gray-600">
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={recentOnly}
              onChange={(e) => setRecentOnly(e.target.checked)}
              className="w-4 h-4 rounded border-gray-300 accent-blue-600"
            />
            Hanya pasien 24 jam terakhir
          </label>
          <span className="text-[11px] text-gray-400">
            {recentOnly && !search
              ? "Menampilkan pasien terdaftar 24 jam terakhir. Ketik pencarian untuk mencari data lebih lama."
              : "Pencarian mencakup seluruh data pasien."}
          </span>
          {(search || genderFilter || paymentFilter || !recentOnly) && (
            <button
              onClick={() => {
                setSearch("");
                setGenderFilter("");
                setPaymentFilter("");
                setRecentOnly(true);
              }}
              className="text-blue-600 hover:text-blue-800 font-medium"
            >
              ↺ Reset filter
            </button>
          )}
        </div>
      </div>

      {/* Patients Table */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-12 text-center">
            <div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full mx-auto mb-3" />
            <p className="text-gray-500 text-sm">Memuat data pasien...</p>
          </div>
        ) : patients.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-5xl mb-3">👥</p>
            <h3 className="font-medium text-gray-900 mb-1 text-lg">Belum Ada Data Pasien</h3>
            <p className="text-gray-500 text-sm mb-4">
              Klik tombol &quot;Tambah Pasien Baru&quot; untuk mendaftarkan pasien
            </p>
            <button
              onClick={openCreate}
              className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
            >
              ➕ Tambah Pasien
            </button>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  <tr>
                    <th className="text-left py-3 px-4">No. RM / No. Lab</th>
                    <th className="text-left py-3 px-4">Nama Pasien & Umur</th>
                    <th className="text-left py-3 px-4">L/P</th>
                    <th className="text-left py-3 px-4">Dokter Pengirim</th>
                    <th className="text-left py-3 px-4">Ruang</th>
                    <th className="text-left py-3 px-4">Diagnosis</th>
                    <th className="text-left py-3 px-4">Tgl Daftar</th>
                    <th className="text-right py-3 px-4">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {patients.map((p) => (
                    <tr key={p.id} className="hover:bg-blue-50/40 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs font-semibold text-blue-600">
                          {p.medicalRecordNo}
                        </div>
                        <div className="font-mono text-[11px] text-gray-500 mt-0.5">
                          {p.noLab || "-"}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-gray-900">{p.name}</div>
                        <div className="text-xs text-gray-500">
                          {p.age || p.dateOfBirth}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${
                            p.gender === "male"
                              ? "bg-blue-50 text-blue-700 border border-blue-100"
                              : "bg-pink-50 text-pink-700 border border-pink-100"
                          }`}
                        >
                          {p.gender === "male" ? "L" : "P"}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {p.doctorName ? (
                          <div>
                            <div className="text-gray-900 font-medium">{p.doctorName}</div>
                            <div className="text-[11px] text-gray-500">{p.doctorSpecialization || ""}</div>
                          </div>
                        ) : (
                          <span className="text-gray-400">-</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-flex px-2 py-0.5 rounded text-xs bg-gray-100 text-gray-700 font-medium">
                          {p.room || "Poli Umum"}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-gray-600 max-w-[150px] truncate text-xs" title={p.diagnosis || ""}>
                        {p.diagnosis || "-"}
                      </td>
                      <td className="py-3 px-4 text-gray-500 text-xs whitespace-nowrap">
                        {p.createdAt ? format(new Date(p.createdAt), "dd/MM/yyyy HH:mm", { locale: idLocale }) : "-"}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <Link
                          href={`/dashboard/orders/new?patientId=${p.id}`}
                          className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-1 rounded text-xs font-medium mr-2 transition-colors"
                          title="Buat Order Lab untuk Pasien Ini"
                        >
                          📋 Order Lab
                        </Link>
                        <button
                          onClick={() => openEdit(p)}
                          className="text-blue-600 hover:text-blue-800 text-xs font-medium mr-2"
                        >
                          ✏️ Edit
                        </button>
                        <button
                          onClick={() => handleDelete(p.id)}
                          disabled={deleting === p.id}
                          className="text-red-500 hover:text-red-700 text-xs font-medium disabled:opacity-50"
                        >
                          {deleting === p.id ? "..." : "🗑️ Hapus"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 bg-gray-50">
                <p className="text-sm text-gray-500">
                  Halaman {page} dari {totalPages}
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page === 1}
                    className="px-3 py-1 rounded border border-gray-300 text-sm disabled:opacity-50 bg-white hover:bg-gray-50"
                  >
                    ← Prev
                  </button>
                  <button
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page === totalPages}
                    className="px-3 py-1 rounded border border-gray-300 text-sm disabled:opacity-50 bg-white hover:bg-gray-50"
                  >
                    Next →
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
      </>
      )}

      {activeTab === "pa" && (
        <PaPatientsSection
          polisOptions={polisOptions}
          paymentStatusOptions={paymentStatusOptions}
          doctors={doctors}
          modalOpen={paModalOpen}
          onModalOpenChange={setPaModalOpen}
        />
      )}

      {/* ================= MODAL TAMBAH / EDIT PASIEN ================= */}
      {showModal && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => setShowModal(false)}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 bg-gradient-to-r from-blue-600 to-blue-700 text-white rounded-t-2xl">
              <div>
                <h2 className="text-lg font-bold">
                  {editing ? "✏️ Edit Identitas Pasien" : "➕ Pendaftaran Pasien & Permintaan Lab"}
                </h2>
                <p className="text-xs text-blue-100 mt-0.5">
                  {editing
                    ? "Perbarui informasi identitas pasien laboratorium"
                    : "Lengkapi data identitas pasien lalu lanjutkan ke pemilihan pemeriksaan lab"}
                </p>
              </div>
              <button
                onClick={() => setShowModal(false)}
                className="text-white/80 hover:text-white text-2xl font-light leading-none"
              >
                ✕
              </button>
            </div>

            {/* Modal Body Form */}
            <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* Section 0: Cari Pasien Terdaftar (isi otomatis identitas) — hanya saat tambah pasien baru */}
              {!editing && (
                <div className="bg-blue-50/60 p-4 rounded-xl border border-blue-100">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-blue-900 mb-2">
                    🔍 Cari Pasien Berdasarkan Nama{" "}
                    <span className="text-[10px] font-normal normal-case text-blue-700">
                      (opsional — pilih untuk mengisi otomatis identitas pasien)
                    </span>
                  </h3>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">🔍</span>
                    <input
                      type="text"
                      value={labSearchQuery}
                      onChange={(e) => setLabSearchQuery(e.target.value)}
                      placeholder="Ketik nama pasien yang sudah terdaftar..."
                      className="w-full pl-10 pr-16 py-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white"
                    />
                    {labSearching && (
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">Mencari…</span>
                    )}
                    {labSearchOpen && (
                      <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-56 overflow-y-auto">
                        {labSearchResults.length === 0 ? (
                          <div className="px-4 py-3 text-xs text-gray-500">
                            Tidak ada pasien ditemukan — lanjutkan input pasien baru.
                          </div>
                        ) : (
                          labSearchResults.map((p) => (
                            <button
                              type="button"
                              key={p.id}
                              onClick={() => applyPatientToLabForm(p)}
                              className="w-full text-left px-4 py-2.5 hover:bg-blue-50 border-b border-gray-100 last:border-b-0 transition-colors"
                            >
                              <div className="text-sm font-semibold text-gray-900">{p.name}</div>
                              <div className="text-[11px] text-gray-500 mt-0.5">
                                No. RM: <span className="font-mono">{p.medicalRecordNo}</span> ·{" "}
                                {p.gender === "male" ? "L" : "P"} · {p.age || p.dateOfBirth || "-"}
                                {p.room ? ` · ${p.room}` : ""}
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Section 1: Nomor Identitas & Registrasi Lab */}
              <div className="bg-blue-50/60 p-4 rounded-xl border border-blue-100">
                <h3 className="text-xs font-bold uppercase tracking-wider text-blue-900 mb-3 flex items-center gap-1.5">
                  🏷️ Identitas Registrasi Laboratorium
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* 1. No Lab (Otomatis) */}
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      No. Lab <span className="text-[10px] text-blue-600 font-normal">(Otomatis Sistem)</span>
                    </label>
                    <input
                      type="text"
                      value={form.noLab}
                      readOnly
                      disabled
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-gray-100 text-gray-600 font-mono font-medium cursor-not-allowed"
                    />
                  </div>

                  {/* 2. No Permintaan Lab (Otomatis) */}
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      No. Permintaan Lab <span className="text-[10px] text-blue-600 font-normal">(Otomatis Sistem)</span>
                    </label>
                    <input
                      type="text"
                      value={form.noPermintaan}
                      readOnly
                      disabled
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-gray-100 text-gray-600 font-mono font-medium cursor-not-allowed"
                    />
                  </div>

                  {/* 3. No RM (Bisa Diedit) */}
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      No. Rekam Medis (RM) *
                    </label>
                    <input
                      type="text"
                      value={form.medicalRecordNo}
                      onChange={(e) => setForm({ ...form, medicalRecordNo: e.target.value })}
                      placeholder="RM-2025-0001"
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white font-mono font-medium"
                      required
                    />
                  </div>
                </div>
              </div>

              {/* Kotak pilihan ketika No. RM sudah terdaftar — hanya saat tambah pasien baru */}
              {!editing && rmFound && (
                <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-2">
                  <p className="text-sm font-semibold text-amber-900">
                    ⚠️ Pasien sudah terdaftar — No. RM{" "}
                    <span className="font-mono">{rmFound.medicalRecordNo}</span> sudah ada di data pasien ({rmFound.name}
                    {rmFound.age ? `, ${rmFound.age}` : ""}).
                  </p>
                  <p className="text-xs text-amber-800">
                    Pilih: gunakan data pasien yang sudah terdaftar (identitas terisi otomatis), atau lanjutkan dengan
                    No. RM baru.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={useExistingRmPatient}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors"
                    >
                      ✅ Gunakan Data Pasien Ini
                    </button>
                    <button
                      type="button"
                      onClick={useNewRm}
                      className="bg-white border border-amber-400 text-amber-800 hover:bg-amber-100 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors"
                    >
                      🆕 Lanjut dengan RM Baru
                    </button>
                  </div>
                </div>
              )}

              {/* Section 2: Data Pribadi Pasien */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-3 flex items-center gap-1.5">
                  👤 Data Pribadi Pasien
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Nama Lengkap */}
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Nama Lengkap Pasien *
                    </label>
                    <input
                      type="text"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="Masukkan nama lengkap pasien..."
                      className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white font-medium"
                      required
                    />
                  </div>

                  {/* Jenis Kelamin */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Jenis Kelamin *
                    </label>
                    <select
                      value={form.gender}
                      onChange={(e) => setForm({ ...form, gender: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                      required
                    >
                      <option value="male">Laki-laki (L)</option>
                      <option value="female">Perempuan (P)</option>
                    </select>
                  </div>

                  {/* Golongan Darah */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Golongan Darah
                    </label>
                    <select
                      value={form.bloodType}
                      onChange={(e) => setForm({ ...form, bloodType: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                    >
                      <option value="">-- Pilih Golongan Darah --</option>
                      {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((bt) => (
                        <option key={bt} value={bt}>
                          {bt}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Tanggal Lahir */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Tanggal Lahir *
                    </label>
                    <input
                      type="date"
                      value={form.dateOfBirth}
                      onChange={(e) => handleDobChange(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                      required
                    />
                  </div>

                  {/* Umur (Terhitung Otomatis & Bisa Diinput Manual) */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1 flex items-center justify-between">
                      <span>Umur Pasien</span>
                      <span className="text-[11px] text-emerald-600 font-normal">
                        (Otomatis & Bisa Diedit)
                      </span>
                    </label>
                    <input
                      type="text"
                      value={form.age}
                      onChange={(e) => setForm({ ...form, age: e.target.value })}
                      placeholder="e.g., 35 Tahun / 5 Bulan"
                      className="w-full px-3 py-2 border border-emerald-300 bg-emerald-50/40 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 outline-none font-medium text-gray-800"
                    />
                  </div>

                  {/* No. Telepon */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      No. Telepon / HP
                    </label>
                    <input
                      type="tel"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="0812xxxxxxxx"
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                    />
                  </div>

                  {/* No. BPJS / Asuransi */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      No. BPJS / Asuransi
                    </label>
                    <input
                      type="text"
                      value={form.insuranceNo}
                      onChange={(e) => setForm({ ...form, insuranceNo: e.target.value })}
                      placeholder="000123456789"
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                    />
                  </div>

                  {/* Status Pembayaran */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Status Pembayaran *
                    </label>
                    <select
                      value={form.paymentStatus}
                      onChange={(e) => setForm({ ...form, paymentStatus: e.target.value, customPayment: "" })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                      required
                    >
                      <option value="BPJS">BPJS</option>
                      <option value="UMUM">UMUM (Bayar Sendiri)</option>
                      <option value="Jaminan Lainnya">Jaminan Lainnya</option>
                      {paymentStatusOptions
                        .filter((ps) => !["BPJS", "UMUM", "Jaminan Lainnya"].includes(ps.name))
                        .map((ps) => (
                          <option key={ps.id} value={ps.name}>
                            {ps.name}
                          </option>
                        ))}
                    </select>
                    {form.paymentStatus === "Jaminan Lainnya" && (
                      <input
                        type="text"
                        value={form.customPayment}
                        onChange={(e) => setForm({ ...form, customPayment: e.target.value })}
                        placeholder="Sebutkan jenis jaminan..."
                        className="w-full px-3 py-2 mt-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                        required
                      />
                    )}
                  </div>

                  {/* Alamat */}
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Alamat Pasien
                    </label>
                    <textarea
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                      placeholder="Alamat lengkap pasien..."
                      rows={2}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white resize-none"
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: Informasi Klinis & Permintaan Lab */}
              <div className="border-t border-gray-200 pt-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-3 flex items-center gap-1.5">
                  🩺 Informasi Permintaan & Pelayanan Lab
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Dokter Pengirim */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Dokter Pengirim
                    </label>
                    <select
                      value={form.doctorId}
                      onChange={(e) => setForm({ ...form, doctorId: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                    >
                      <option value="">-- Pilih Dokter Pengirim --</option>
                      {doctors.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} {d.specialization ? `(${d.specialization})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Ruang / Unit Pelayanan */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Ruang / Unit Perawatan
                    </label>
                    <div className="space-y-1">
                      <input
                        type="text"
                        list="rooms-list"
                        value={form.room}
                        onChange={(e) => setForm({ ...form, room: e.target.value })}
                        placeholder="Pilih atau ketik nama ruangan/poli..."
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                      />
                      <datalist id="rooms-list">
                        {Array.from(new Set([...COMMON_ROOMS, ...polisOptions.map((p) => p.name)])).map((r) => (
                          <option key={r} value={r} />
                        ))}
                      </datalist>
                    </div>
                  </div>

                  {/* Diagnosis / Keterangan Klinis */}
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Diagnosis / Keterangan Klinis
                    </label>
                    <input
                      type="text"
                      value={form.diagnosis}
                      onChange={(e) => setForm({ ...form, diagnosis: e.target.value })}
                      placeholder="e.g., Febris H-3, Suspek Demam Tifoid, Kontrol DM Tipe 2..."
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                    />
                  </div>
                </div>
              </div>

              {/* Section 4: Timestamp Info Otomatis */}
              <div className="bg-gray-50 p-3.5 rounded-xl border border-gray-200 text-xs text-gray-600 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-gray-800">⏱️ Tanggal & Jam Permintaan:</span>
                  <span className="text-blue-700 font-medium">
                    {editing
                      ? format(new Date(editing.createdAt), "dd MMMM yyyy HH:mm:ss", { locale: idLocale })
                      : `${format(new Date(), "dd MMMM yyyy HH:mm:ss", { locale: idLocale })} (Otomatis tercatat saat Simpan)`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-gray-800">🏁 Tanggal & Jam Keluar Hasil:</span>
                  <span className="text-gray-500 italic">
                    Otomatis terisi lengkap tanggal & timestamp ketika hasil telah diverifikasi
                  </span>
                </div>
              </div>

              {/* Footer Actions */}
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-5 py-2.5 border border-gray-300 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-100 transition-colors"
                >
                  Batal
                </button>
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
                  ) : editing ? (
                    "💾 Simpan Perubahan"
                  ) : (
                    "💾 Simpan & Lanjut Order Lab →"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

/* ================= TAB PASIEN PATOLOGI ANATOMIK (PA) ================= */
const EMPTY_PA_FORM = {
  noRm: "",
  noPa: "",
  name: "",
  dateOfBirth: "",
  age: "",
  gender: "",
  address: "",
  asalRuangan: "",
  asalRuanganCustom: "",
  birthPlace: "",
  nik: "",
  phone: "",
  sampleLocation: "",
  malignant: null as boolean | null,
  receiveDate: "",
  reportDate: "",
  referralSource: "",
  referralSourceCustom: "",
  paymentStatus: "",
  doctorId: "",
  examinationType: "",
  examinationTypeCustom: "",
  diagnosis: "",
  makroskopis: "",
  mikroskopis: "",
  kesan: "",
  saran: "",
  catatan: "",
  topografi: "",
  morfologi: "",
  paTemplates: [] as string[],
};

function PaPatientsSection({
  polisOptions,
  paymentStatusOptions,
  doctors,
  modalOpen,
  onModalOpenChange,
}: {
  polisOptions: PoliOption[];
  paymentStatusOptions: PaymentStatusOption[];
  doctors: Doctor[];
  modalOpen: boolean;
  onModalOpenChange: (open: boolean) => void;
}) {
  const [paForm, setPaForm] = useState({ ...EMPTY_PA_FORM });
  const [editingPa, setEditingPa] = useState<PaPatient | null>(null);
  const [paList, setPaList] = useState<PaPatient[]>([]);
  const [paLoading, setPaLoading] = useState(true);
  const [paSaving, setPaSaving] = useState(false);
  const [paDeleting, setPaDeleting] = useState<number | null>(null);

  // ===== Pencarian pasien & cek No. RM (modal Input Pasien PA) =====
  const [paSearchQuery, setPaSearchQuery] = useState("");
  const [paSearchResults, setPaSearchResults] = useState<PaSearchHit[]>([]);
  const [paSearching, setPaSearching] = useState(false);
  const [paSearchOpen, setPaSearchOpen] = useState(false);
  const [paRmFound, setPaRmFound] = useState<PaSearchHit | null>(null);
  const dismissedPaRmRef = useRef<string | null>(null);
  const paFillingRef = useRef(false);

  // Kop surat (letterhead) untuk cetak/PDF laporan PA
  const [letterhead, setLetterhead] = useState<PaLetterhead | null>(null);
  const [paPdfPreparing, setPaPdfPreparing] = useState<number | null>(null);
  const [paExporting, setPaExporting] = useState(false);

  // ===== Import Data Pasien PA (template hasil Export Excel) =====
  const [paImporting, setPaImporting] = useState(false);
  const paImportFileRef = useRef<HTMLInputElement>(null);
  // Hak akses tombol Import Data: superadmin selalu bisa; akun lain hanya jika
  // diberi hak akses "Akses Import" oleh superadmin (menu Users)
  const [canImport, setCanImport] = useState(false);

  // Pengaturan penanggung jawab lab (untuk QR tanda tangan elektronik laporan PA)
  const [dokterPjPa, setDokterPjPa] = useState("");
  const [dokterPjKlinik, setDokterPjKlinik] = useState("");
  // Dialog pilihan mode cetak/PDF: lengkap (dengan identitas tambahan) atau tanpa identitas tambahan
  const [paPrintChoice, setPaPrintChoice] = useState<{ p: PaPatient; mode: "print" | "pdf" } | null>(null);
  const [paChoicePreparing, setPaChoicePreparing] = useState(false);

  // Filter Daftar Pasien PA
  const [paSearch, setPaSearch] = useState("");
  const [paDateField, setPaDateField] = useState<"receiveDate" | "reportDate" | "createdAt">("receiveDate");
  const [paDateFrom, setPaDateFrom] = useState("");
  const [paDateTo, setPaDateTo] = useState("");
  const [paRoomFilter, setPaRoomFilter] = useState("");
  const [paReferralFilter, setPaReferralFilter] = useState("");
  const [paPaymentFilter, setPaPaymentFilter] = useState("");
  const [paDoctorFilter, setPaDoctorFilter] = useState("");
  const [paExamFilter, setPaExamFilter] = useState("");
  const [paMalignantFilter, setPaMalignantFilter] = useState<"" | "true" | "false">("");

  useEffect(() => {
    apiGet<{ settings: PaLetterhead | null }>("/api/settings/letterhead", 60_000)
      .then((d) => setLetterhead(d.settings))
      .catch(() => setLetterhead(null));

    // Pengaturan penanggung jawab (untuk QR) — fleksibel terhadap skema yang belum dimigrasi
    apiGet<Record<string, unknown>>("/api/settings", 60_000)
      .then((d) => {
        const s = (d?.settings || {}) as Record<string, unknown>;
        setDokterPjPa(String(s["dokterPjPa"] || ""));
        setDokterPjKlinik(String(s["dokterPjKlinik"] || ""));
      })
      .catch(() => {});
  }, []);

  // Cek hak akses Import Data (superadmin atau akun yang diberi hak oleh superadmin)
  useEffect(() => {
    apiGet<{ user?: { role?: string; importAccess?: boolean } }>("/api/auth/me")
      .then((d) => {
        const u = d?.user;
        setCanImport(u?.role === "superadmin" || u?.importAccess === true);
      })
      .catch(() => setCanImport(false));
  }, []);

  const fetchPaPatients = useCallback(async () => {
    setPaLoading(true);
    try {
      const data = await apiGet<{ paPatients?: PaPatient[] }>("/api/pa-patients", 30_000, {
        bypassCache: true,
      });
      setPaList(data.paPatients || []);
    } catch {
      setPaList([]);
    }
    setPaLoading(false);
  }, []);

  useEffect(() => {
    fetchPaPatients();
  }, [fetchPaPatients]);

  // Pencarian pasien berdasarkan nama (data PA + data Lab) — hanya saat tambah pasien PA baru
  useEffect(() => {
    if (!modalOpen || editingPa) return;
    const q = paSearchQuery.trim();
    if (q.length < 2) {
      setPaSearchResults([]);
      setPaSearchOpen(false);
      return;
    }
    const t = setTimeout(async () => {
      setPaSearching(true);
      const hits: PaSearchHit[] = [];
      const ql = q.toLowerCase();
      (paList || [])
        .filter(
          (p) =>
            (p.name || "").toLowerCase().includes(ql) ||
            (p.noRm || "").toLowerCase().includes(ql) ||
            (p.noPa || "").toLowerCase().includes(ql)
        )
        .slice(0, 8)
        .forEach((p) => hits.push({ source: "pa", paPatient: p }));
      try {
        const data = await apiGet<{ patients?: Patient[] }>(
          `/api/patients?search=${encodeURIComponent(q)}&limit=8&page=1`,
          15_000,
          { bypassCache: true }
        );
        (data.patients || []).forEach((lp) => {
          const dup = hits.some(
            (h) =>
              h.source === "pa" &&
              h.paPatient &&
              ((h.paPatient.noRm &&
                lp.medicalRecordNo &&
                h.paPatient.noRm.toLowerCase() === lp.medicalRecordNo.toLowerCase()) ||
                (h.paPatient.name || "").toLowerCase() === (lp.name || "").toLowerCase())
          );
          if (!dup) hits.push({ source: "lab", labPatient: lp });
        });
      } catch {
        // abaikan — cukup tampilkan hasil dari data PA
      }
      setPaSearchResults(hits.slice(0, 10));
      setPaSearchOpen(true);
      setPaSearching(false);
    }, 300);
    return () => clearTimeout(t);
  }, [paSearchQuery, modalOpen, editingPa, paList]);

  // Cek No. RM ganda saat input pasien PA: tawarkan pakai data pasien yang sudah ada atau RM baru
  useEffect(() => {
    if (!modalOpen || editingPa) return;
    const rm = paForm.noRm.trim();
    if (!rm) {
      setPaRmFound(null);
      return;
    }
    if (paFillingRef.current) return;
    if (dismissedPaRmRef.current === rm) return;
    const t = setTimeout(async () => {
      const ql = rm.toLowerCase();
      const paHit = (paList || []).find((p) => (p.noRm || "").toLowerCase() === ql);
      if (paHit) {
        setPaRmFound({ source: "pa", paPatient: paHit });
        return;
      }
      try {
        const data = await apiGet<{ patients?: Patient[] }>(
          `/api/patients?search=${encodeURIComponent(rm)}&limit=10&page=1`,
          15_000,
          { bypassCache: true }
        );
        const labHit =
          (data.patients || []).find(
            (p) => (p.medicalRecordNo || "").toLowerCase() === ql
          ) || null;
        setPaRmFound(labHit ? { source: "lab", labPatient: labHit } : null);
      } catch {
        setPaRmFound(null);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [paForm.noRm, modalOpen, editingPa, paList]);

  const handlePaDobChange = (dob: string) => {
    const autoAge = calculateAgeFromDob(dob);
    setPaForm((prev) => ({ ...prev, dateOfBirth: dob, age: autoAge }));
  };

  // Reset semua state pencarian & cek RM pada form PA
  const clearPaAux = () => {
    setPaSearchQuery("");
    setPaSearchResults([]);
    setPaSearchOpen(false);
    setPaRmFound(null);
    dismissedPaRmRef.current = null;
    paFillingRef.current = false;
  };

  // Isi kolom identitas pasien PA otomatis dari pasien terpilih (data PA atau data Lab)
  const applyPaIdentity = (hit: PaSearchHit) => {
    paFillingRef.current = true;
    if (hit.source === "pa" && hit.paPatient) {
      const p = hit.paPatient;
      setPaForm((prev) => ({
        ...prev,
        noRm: p.noRm || prev.noRm,
        name: p.name || prev.name,
        gender: p.gender || prev.gender,
        dateOfBirth: p.dateOfBirth || prev.dateOfBirth,
        age: p.age || (p.dateOfBirth ? calculateAgeFromDob(p.dateOfBirth) : prev.age),
        address: p.address || prev.address,
        birthPlace: p.birthPlace || prev.birthPlace,
        nik: p.nik || prev.nik,
        phone: p.phone || prev.phone,
      }));
    } else if (hit.source === "lab" && hit.labPatient) {
      const p = hit.labPatient;
      setPaForm((prev) => ({
        ...prev,
        noRm: p.medicalRecordNo || prev.noRm,
        name: p.name || prev.name,
        gender: p.gender || prev.gender,
        dateOfBirth: p.dateOfBirth || prev.dateOfBirth,
        age: p.age || (p.dateOfBirth ? calculateAgeFromDob(p.dateOfBirth) : prev.age),
        address: p.address || prev.address,
        phone: p.phone || prev.phone,
      }));
    }
    const filledRm = (hit.paPatient?.noRm || hit.labPatient?.medicalRecordNo || "").trim();
    if (filledRm) dismissedPaRmRef.current = filledRm;
    setPaSearchOpen(false);
    setPaSearchQuery("");
    setTimeout(() => {
      paFillingRef.current = false;
    }, 600);
  };

  const useExistingPaRm = () => {
    if (!paRmFound) return;
    applyPaIdentity(paRmFound);
    setPaRmFound(null);
  };

  const useNewPaRm = () => {
    dismissedPaRmRef.current = paForm.noRm.trim();
    setPaRmFound(null);
  };

  // Buka modal "Input Pasien PA" untuk menambah pasien PA baru
  const openPaCreate = () => {
    setEditingPa(null);
    setPaForm({ ...EMPTY_PA_FORM });
    clearPaAux();
    onModalOpenChange(true);
  };

  const openPaEdit = (p: PaPatient) => {
    const inPolis = polisOptions.some((x) => x.name === p.asalRuangan);
    const inReferral = polisOptions.some((x) => x.name === p.referralSource);
    const inExam = PA_EXAM_TYPES.includes(p.examinationType || "");
    // Ceklis template tersimpan (JSON) + fallback: field yang berisi isi otomatis tercentang
    const savedTpl: string[] = (() => {
      try {
        const arr = JSON.parse(p.selectedTemplates || "[]");
        return Array.isArray(arr) ? arr.filter((k: string) => PA_TEMPLATES.some((t) => t.key === k)) : [];
      } catch {
        return [];
      }
    })();
    const autoTpl = PA_TEMPLATES.filter((t) => !!((p as unknown as Record<string, unknown>)[t.key])).map((t) => t.key);
    const paTemplates = Array.from(new Set([...savedTpl, ...autoTpl]));
    setEditingPa(p);
    setPaForm({
      noRm: p.noRm || "",
      noPa: p.noPa || "",
      name: p.name || "",
      dateOfBirth: p.dateOfBirth || "",
      age: p.age || "",
      gender: p.gender || "",
      address: p.address || "",
      asalRuangan: p.asalRuangan ? (inPolis ? p.asalRuangan : "__custom") : "",
      asalRuanganCustom: p.asalRuangan && !inPolis ? p.asalRuangan : "",
      birthPlace: p.birthPlace || "",
      nik: p.nik || "",
      phone: p.phone || "",
      sampleLocation: p.sampleLocation || "",
      malignant: p.malignant === null || p.malignant === undefined ? null : p.malignant,
      receiveDate: p.receiveDate || "",
      reportDate: p.reportDate || "",
      referralSource: p.referralSource ? (inReferral ? p.referralSource : "__custom") : "",
      referralSourceCustom: p.referralSource && !inReferral ? p.referralSource : "",
      paymentStatus: p.paymentStatus || "",
      doctorId: p.doctorId?.toString() || "",
      examinationType: p.examinationType ? (inExam ? p.examinationType : "__custom") : "",
      examinationTypeCustom: p.examinationType && !inExam ? p.examinationType : "",
      diagnosis: p.diagnosis || "",
      makroskopis: p.makroskopis || "",
      mikroskopis: p.mikroskopis || "",
      kesan: p.kesan || "",
      saran: p.saran || "",
      catatan: p.catatan || "",
      topografi: p.topografi || "",
      morfologi: p.morfologi || "",
      paTemplates,
    });
    clearPaAux();
    onModalOpenChange(true);
  };

  const clearPaFields = () => {
    setPaForm({ ...EMPTY_PA_FORM });
    clearPaAux();
  };

  const resetPaForm = () => {
    setEditingPa(null);
    setPaForm({ ...EMPTY_PA_FORM });
    clearPaAux();
    onModalOpenChange(false);
  };

  const closePaModal = () => {
    onModalOpenChange(false);
  };

  const handlePaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (paForm.malignant === null) {
      alert("Pilih status Ganas / Tidak Ganas terlebih dahulu");
      return;
    }
    setPaSaving(true);

    try {
      const payload = {
        ...paForm,
        asalRuangan:
          paForm.asalRuangan === "__custom" ? paForm.asalRuanganCustom : paForm.asalRuangan,
        referralSource:
          paForm.referralSource === "__custom" ? paForm.referralSourceCustom : paForm.referralSource,
        examinationType:
          paForm.examinationType === "__custom"
            ? paForm.examinationTypeCustom
            : paForm.examinationType,
        doctorName: doctors.find((d) => d.id.toString() === paForm.doctorId)?.name || "",
        selectedTemplates: JSON.stringify(paForm.paTemplates),
      };

      if (editingPa) {
        await apiMutate(`/api/pa-patients/${editingPa.id}`, "PUT", payload);
      } else {
        await apiMutate("/api/pa-patients", "POST", payload);
      }
      resetPaForm();
      clearApiCache();
      fetchPaPatients();
    } catch (err: any) {
      alert(err.message || "Gagal menyimpan data pasien PA");
    }

    setPaSaving(false);
  };

  const handlePaDelete = async (id: number) => {
    if (!confirm("Yakin ingin menghapus data pasien PA ini?")) return;
    setPaDeleting(id);
    try {
      await apiMutate(`/api/pa-patients/${id}`, "DELETE");
      if (editingPa?.id === id) resetPaForm();
      clearApiCache();
      fetchPaPatients();
    } catch (err: any) {
      alert(err.message || "Gagal menghapus data pasien PA");
    }
    setPaDeleting(null);
  };

  /* ---------- Filter & Export Daftar Pasien PA ---------- */
  const paRoomOptions = useMemo(
    () => Array.from(new Set([...paList.map((p) => p.asalRuangan).filter(Boolean) as string[], ...polisOptions.map((x) => x.name)])),
    [paList, polisOptions]
  );
  const paReferralOptions = useMemo(
    () => Array.from(new Set([...paList.map((p) => p.referralSource).filter(Boolean) as string[], ...polisOptions.map((x) => x.name)])),
    [paList, polisOptions]
  );
  const paPaymentOptions = useMemo(
    () => Array.from(new Set([...paList.map((p) => p.paymentStatus).filter(Boolean) as string[], ...paymentStatusOptions.map((x) => x.name)])),
    [paList, paymentStatusOptions]
  );
  const paExamOptions = useMemo(
    () => Array.from(new Set([...paList.map((p) => p.examinationType).filter(Boolean) as string[], ...PA_EXAM_TYPES])),
    [paList]
  );

  const paFilterActive = Boolean(
    paSearch || paDateFrom || paDateTo || paRoomFilter || paReferralFilter || paPaymentFilter || paDoctorFilter || paExamFilter || paMalignantFilter
  );

  const resetPaFilters = () => {
    setPaSearch("");
    setPaDateField("receiveDate");
    setPaDateFrom("");
    setPaDateTo("");
    setPaRoomFilter("");
    setPaReferralFilter("");
    setPaPaymentFilter("");
    setPaDoctorFilter("");
    setPaExamFilter("");
    setPaMalignantFilter("");
  };

  const paFiltered = useMemo(() => {
    const q = paSearch.trim().toLowerCase();
    return paList.filter((p) => {
      if (q) {
        const hay = `${p.name || ""} ${p.noPa || ""} ${p.noRm || ""} ${p.nik || ""} ${p.phone || ""} ${p.doctorName || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (paDateFrom || paDateTo) {
        let val = "";
        if (paDateField === "createdAt") val = (p.createdAt || "").slice(0, 10);
        else if (paDateField === "reportDate") val = (p.reportDate || "").slice(0, 10);
        else val = (p.receiveDate || "").slice(0, 10);
        if (!val) return false;
        if (paDateFrom && val < paDateFrom) return false;
        if (paDateTo && val > paDateTo) return false;
      }
      if (paRoomFilter && (p.asalRuangan || "") !== paRoomFilter) return false;
      if (paReferralFilter && (p.referralSource || "") !== paReferralFilter) return false;
      if (paPaymentFilter && (p.paymentStatus || "") !== paPaymentFilter) return false;
      if (paDoctorFilter && (p.doctorId ? String(p.doctorId) : "") !== paDoctorFilter) return false;
      if (paExamFilter && (p.examinationType || "") !== paExamFilter) return false;
      if (paMalignantFilter !== "" && String(p.malignant) !== paMalignantFilter) return false;
      return true;
    });
  }, [paList, paSearch, paDateField, paDateFrom, paDateTo, paRoomFilter, paReferralFilter, paPaymentFilter, paDoctorFilter, paExamFilter, paMalignantFilter]);

  /** Bangun aset QR tanda tangan elektronik laporan PA (1 QR: Dokter Pemeriksa) */
  const buildPaQrAssets = async (p: PaPatient): Promise<PaQrAssets | null> => {
    try {
      const QRCode = (await import("qrcode")).default;
      const printedAt = new Date();
      const hospitalName = (letterhead?.hospitalName || "").trim();
      const doctorName = (dokterPjPa || dokterPjKlinik || "").trim();

      const doctorText = buildDoctorQrText({
        patientName: p.name || "-",
        hospitalName,
        doctorName,
        noRm: p.noRm,
        printedAt,
      });

      const doctorDataUrl = await QRCode.toDataURL(doctorText, {
        width: 320,
        margin: 1,
        errorCorrectionLevel: "M",
      });

      return { doctorDataUrl, doctorName };
    } catch (err) {
      console.error("Gagal membuat QR:", err);
      return null;
    }
  };

  /** Jalankan cetak/PDF sesuai pilihan user: lengkap (dengan identitas tambahan) atau tanpa */
  const runPaPrintChoice = async (includeExtra: boolean) => {
    if (!paPrintChoice) return;
    const { p, mode } = paPrintChoice;
    setPaChoicePreparing(true);
    try {
      const qr = await buildPaQrAssets(p);
      const opts = { includeExtraIdentity: includeExtra, qr };
      if (mode === "print") {
        const ok = printPaReport(p, letterhead, opts);
        if (!ok) alert("Tidak dapat membuka jendela cetak. Periksa pengaturan popup browser Anda.");
      } else {
        setPaPdfPreparing(p.id);
        const stamp = p.noPa ? p.noPa.replace(/[^\w-]+/g, "_") : `ID-${p.id}`;
        await exportPaReportPdf(p, letterhead, `Hasil-PA-${stamp}-${format(new Date(), "yyyyMMdd")}.pdf`, opts);
        setPaPdfPreparing(null);
      }
    } catch (err: any) {
      console.error(err);
      if (mode === "pdf") alert("Gagal membuat PDF: " + (err?.message || "kesalahan tidak diketahui"));
      setPaPdfPreparing(null);
    }
    setPaChoicePreparing(false);
    setPaPrintChoice(null);
  };

  const handlePaExportExcel = async () => {
    if (paFiltered.length === 0) {
      alert("Tidak ada data yang cocok dengan filter untuk diexport");
      return;
    }
    setPaExporting(true);
    try {
      const XLSX = await import("xlsx");
      const rows = paFiltered.map((p, i) => ({
        No: i + 1,
        "No. PA": p.noPa || "-",
        "No. RM": p.noRm || "-",
        "Nama Pasien": p.name || "-",
        JK: p.gender === "male" ? "L" : p.gender === "female" ? "P" : "-",
        Umur: p.age || "-",
        "Tgl Lahir": p.dateOfBirth || "-",
        "Tempat Lahir": p.birthPlace || "-",
        NIK: p.nik || "-",
        Alamat: p.address || "-",
        "Asal Ruangan": p.asalRuangan || "-",
        "Asal Pasien (Rujukan)": p.referralSource || "-",
        "Lokasi Jaringan/Sampel": p.sampleLocation || "-",
        "Sifat Tumor": p.malignant === true ? "Ganas" : p.malignant === false ? "Tidak Ganas" : "-",
        "Tgl Terima": p.receiveDate || "-",
        "Tgl Jawab": p.reportDate || "-",
        "Status Pembayaran": p.paymentStatus || "-",
        "Dokter Pengirim": p.doctorName || "-",
        "Jenis Pemeriksaan": p.examinationType || "-",
        Diagnosis: p.diagnosis || "-",
        Makroskopis: p.makroskopis || "-",
        Mikroskopis: p.mikroskopis || "-",
        Kesan: p.kesan || "-",
        Saran: p.saran || "-",
        Catatan: p.catatan || "-",
        Topografi: p.topografi || "-",
        Morfologi: p.morfologi || "-",
        "Dibuat Pada": p.createdAt ? format(new Date(p.createdAt), "dd/MM/yyyy HH:mm:ss") : "-",
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      ws["!cols"] = [
        { wch: 5 }, { wch: 14 }, { wch: 12 }, { wch: 28 }, { wch: 5 }, { wch: 14 }, { wch: 12 },
        { wch: 16 }, { wch: 18 }, { wch: 38 }, { wch: 20 }, { wch: 20 }, { wch: 22 }, { wch: 12 },
        { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 22 }, { wch: 20 }, { wch: 32 },
        { wch: 50 }, { wch: 50 }, { wch: 42 }, { wch: 42 }, { wch: 42 }, { wch: 26 }, { wch: 26 },
        { wch: 20 },
      ];
      ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { c: 0, r: 0 }, e: { c: 27, r: rows.length } }) };
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Daftar Pasien PA");
      XLSX.writeFile(wb, `Daftar-Pasien-PA-${format(new Date(), "yyyyMMdd-HHmm")}.xlsx`);
    } catch (err: any) {
      console.error(err);
      alert("Gagal export Excel: " + (err?.message || "kesalahan tidak diketahui"));
    }
    setPaExporting(false);
  };

  /* ---------- Import Data Pasien PA — file Excel sesuai template hasil Export Excel ---------- */
  const handlePaImportFile = async (file: File) => {
    setPaImporting(true);
    try {
      const XLSX = await import("xlsx");
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      if (!ws) throw new Error("File Excel tidak memiliki sheet data");
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "", raw: false });
      if (rows.length === 0) {
        alert("File tidak berisi baris data");
        setPaImporting(false);
        return;
      }
      // Validasi sederhana di sisi client: header harus cocok dengan template export
      const keys = Object.keys(rows[0] || {}).map((k) => String(k).toLowerCase().trim());
      if (!keys.includes("nama pasien")) {
        alert(
          'Format file tidak sesuai template export (kolom "Nama Pasien" tidak ditemukan).\nGunakan file hasil tombol "Export Excel" (Daftar-Pasien-PA).'
        );
        setPaImporting(false);
        return;
      }
      const res = await apiMutate<{
        imported: number;
        skipped: number;
        failed: number;
        total: number;
        errors: { row: number; reason: string }[];
        skippedNoPa: string[];
      }>("/api/pa-patients/import", "POST", { rows });

      const lines = [
        "Import selesai",
        `• Data baru ditambahkan: ${res.imported}`,
        `• Dilewati — No. PA sudah ada, tidak menimpa data lama: ${res.skipped}`,
        `• Gagal: ${res.failed}`,
      ];
      if (res.skippedNoPa?.length) {
        lines.push(`No. PA dilewati: ${res.skippedNoPa.join(", ")}`);
      }
      if (res.errors?.length) {
        lines.push(
          `Baris gagal: ${res.errors
            .slice(0, 10)
            .map((e) => `baris ${e.row} (${e.reason})`)
            .join("; ")}${res.errors.length > 10 ? "; ..." : ""}`
        );
      }
      alert(lines.join("\n"));
      await fetchPaPatients();
    } catch (err: any) {
      console.error(err);
      alert("Gagal import: " + (err?.message || "kesalahan tidak diketahui"));
    }
    setPaImporting(false);
  };

  const handlePaImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) handlePaImportFile(file);
  };

  /* ---------- Ceklis Template PA (kolom input tampil sesuai pilihan) ---------- */
  const paTemplateChecked = (key: string) => paForm.paTemplates.includes(key);
  const togglePaTemplate = (key: string, checked: boolean) => {
    setPaForm((f) => ({
      ...f,
      paTemplates: checked ? [...f.paTemplates, key] : f.paTemplates.filter((k) => k !== key),
    }));
  };
  const setPaTemplateValue = (key: string, value: string) => {
    setPaForm((f) => ({ ...f, [key]: value }) as typeof f);
  };

  const inputCls =
    "w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-purple-500 outline-none bg-white";
  const labelCls = "block text-xs font-medium text-gray-600 mb-1";

  return (
    <div className="space-y-6">
      {/* Daftar Pasien PA tersimpan */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
        <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-gray-900 text-sm">
              🧬 Daftar Pasien PA ({paFilterActive ? `${paFiltered.length}/${paList.length}` : paList.length})
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Data terpisah dari pasien lab rutin — hanya tampil untuk akun Anda
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
          {canImport && (
            <button
              onClick={() => paImportFileRef.current?.click()}
              disabled={paImporting}
              className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors shadow-sm"
              title="Import data pasien dari file Excel sesuai template hasil tombol Export Excel (data baru ditambahkan, tidak menimpa data yang sudah ada)"
            >
              {paImporting ? (
                <>
                  <div className="animate-spin h-3.5 w-3.5 border-2 border-white border-t-transparent rounded-full" />
                  Mengimport...
                </>
              ) : (
                "📥 Import Data"
              )}
            </button>
          )}
          <input
            ref={paImportFileRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={handlePaImportFileChange}
          />
          <button
            onClick={handlePaExportExcel}
            disabled={paExporting || paFiltered.length === 0}
            className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors shadow-sm"
          >
            {paExporting ? (
              <>
                <div className="animate-spin h-3.5 w-3.5 border-2 border-white border-t-transparent rounded-full" />
                Menyiapkan...
              </>
            ) : (
              "📊 Export Excel"
            )}
          </button>
            <button
              onClick={openPaCreate}
              className="inline-flex items-center gap-2 bg-purple-600 hover:bg-purple-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors shadow-sm"
            >
              ➕ Tambah Pasien baru PA
            </button>
          </div>
        </div>


        {/* ===== Panel Filter Lengkap ===== */}
        <div className="px-4 py-3 border-b border-gray-200 bg-purple-50/30">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">🔍 Pencarian Bebas</label>
              <input
                type="text"
                value={paSearch}
                onChange={(e) => setPaSearch(e.target.value)}
                placeholder="Nama, No. PA, No. RM, NIK, telepon, dokter..."
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">Berdasarkan Tanggal</label>
              <select
                value={paDateField}
                onChange={(e) => setPaDateField(e.target.value as "receiveDate" | "reportDate" | "createdAt")}
                className={inputCls}
              >
                <option value="receiveDate">Tgl Terima</option>
                <option value="reportDate">Tgl Jawab</option>
                <option value="createdAt">Tgl Dibuat</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">Filter Rentang Tanggal</label>
              <div className="flex items-center gap-1.5">
                <input type="date" value={paDateFrom} onChange={(e) => setPaDateFrom(e.target.value)} className={inputCls + " min-w-0 flex-1"} title="Dari tanggal" />
                <span className="text-gray-400 text-xs shrink-0">s/d</span>
                <input type="date" value={paDateTo} onChange={(e) => setPaDateTo(e.target.value)} className={inputCls + " min-w-0 flex-1"} title="Sampai tanggal" />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">Ruang</label>
              <select value={paRoomFilter} onChange={(e) => setPaRoomFilter(e.target.value)} className={inputCls}>
                <option value="">Semua Ruang</option>
                {paRoomOptions.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">Asal Pasien (Rujukan)</label>
              <select value={paReferralFilter} onChange={(e) => setPaReferralFilter(e.target.value)} className={inputCls}>
                <option value="">Semua Asal Pasien</option>
                {paReferralOptions.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">Status Pembayaran</label>
              <select value={paPaymentFilter} onChange={(e) => setPaPaymentFilter(e.target.value)} className={inputCls}>
                <option value="">Semua Status</option>
                {paPaymentOptions.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">Dokter Pengirim</label>
              <select value={paDoctorFilter} onChange={(e) => setPaDoctorFilter(e.target.value)} className={inputCls}>
                <option value="">Semua Dokter</option>
                {doctors.map((d) => (
                  <option key={d.id} value={String(d.id)}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">Jenis Pemeriksaan</label>
              <select value={paExamFilter} onChange={(e) => setPaExamFilter(e.target.value)} className={inputCls}>
                <option value="">Semua Jenis</option>
                {paExamOptions.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">Sifat Tumor</label>
              <select
                value={paMalignantFilter}
                onChange={(e) => setPaMalignantFilter(e.target.value as "" | "true" | "false")}
                className={inputCls}
              >
                <option value="">Semua</option>
                <option value="true">Ganas</option>
                <option value="false">Tidak Ganas</option>
              </select>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 mt-3 pt-3 border-t border-purple-100">
            <p className="text-xs text-gray-500">
              Menampilkan <span className="font-semibold text-gray-800">{paFiltered.length}</span> dari {paList.length} data
              {paFilterActive ? " (filter aktif)" : ""} — Export Excel mengikuti filter yang dipilih
            </p>
            {paFilterActive && (
              <button
                onClick={resetPaFilters}
                className="text-xs font-medium text-gray-600 border border-gray-300 rounded-lg px-3 py-1.5 hover:bg-gray-50 transition-colors"
              >
                ↺ Reset Filter
              </button>
            )}
          </div>
        </div>



        {paLoading ? (
          <div className="p-12 text-center">
            <div className="animate-spin h-8 w-8 border-4 border-purple-500 border-t-transparent rounded-full mx-auto mb-3" />
            <p className="text-gray-500 text-sm">Memuat data pasien PA...</p>
          </div>
        ) : paList.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-4xl mb-3">🔬</p>
            <h3 className="font-medium text-gray-900 mb-1">Belum Ada Data Pasien PA</h3>
            <p className="text-gray-500 text-sm mb-4">
              Klik tombol &quot;➕ Tambah Pasien baru PA&quot; untuk menginput pasien PA
            </p>
            <button
              onClick={openPaCreate}
              className="inline-flex items-center gap-2 bg-purple-600 hover:bg-purple-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
            >
              ➕ Tambah Pasien baru PA
            </button>
          </div>
        ) : paFiltered.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-4xl mb-3">🔎</p>
            <h3 className="font-medium text-gray-900 mb-1">Tidak Ada Data Sesuai Filter</h3>
            <p className="text-gray-500 text-sm">Ubah atau reset kolom filter untuk menampilkan data</p>
            <button
              onClick={resetPaFilters}
              className="mt-3 text-sm text-purple-600 hover:text-purple-800 font-medium"
            >
              ↺ Reset Filter
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-600 uppercase tracking-wider">
                <tr>
                  <th className="text-left py-3 px-4">No. PA / No. RM</th>
                  <th className="text-left py-3 px-4">Nama & Umur</th>
                  <th className="text-left py-3 px-4">JK</th>
                  <th className="text-left py-3 px-4">Asal Ruangan</th>
                  <th className="text-left py-3 px-4">Status Biaya</th>
                  <th className="text-left py-3 px-4">Dokter Pengirim</th>
                  <th className="text-left py-3 px-4">Tgl Terima / Jawab</th>
                  <th className="text-center py-3 px-4">Ganas</th>
                  <th className="text-right py-3 px-4">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {paFiltered.map((p) => (
                  <tr key={p.id} className="hover:bg-purple-50/40 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-mono text-xs font-semibold text-purple-700">{p.noPa || "-"}</div>
                      <div className="font-mono text-[11px] text-gray-500 mt-0.5">{p.noRm || "-"}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-gray-900">{p.name}</div>
                      <div className="text-xs text-gray-500">{p.age || p.dateOfBirth || "-"}</div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex px-2 py-0.5 rounded text-xs bg-gray-100 text-gray-700 font-medium">
                        {p.gender === "male" ? "L" : p.gender === "female" ? "P" : "-"}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-gray-600 text-xs">{p.asalRuangan || "-"}</td>
                    <td className="py-3 px-4 text-gray-600 text-xs">{p.paymentStatus || "-"}</td>
                    <td className="py-3 px-4 text-gray-600 text-xs">{p.doctorName || "-"}</td>
                    <td className="py-3 px-4 text-gray-500 text-xs whitespace-nowrap">
                      {p.receiveDate || "-"} / {p.reportDate || "-"}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {p.malignant === true ? (
                        <span className="inline-flex px-2 py-0.5 rounded text-xs bg-red-50 text-red-700 border border-red-200 font-medium">Ganas</span>
                      ) : p.malignant === false ? (
                        <span className="inline-flex px-2 py-0.5 rounded text-xs bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">Tidak</span>
                      ) : (
                        <span className="text-gray-400 text-xs">-</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        onClick={() => setPaPrintChoice({ p, mode: "print" })}
                        className="text-gray-600 hover:text-blue-700 text-xs font-medium mr-2"
                        title="Cetak laporan PA formal dengan kop surat"
                      >
                        🖨️ Cetak
                      </button>
                      <button
                        onClick={() => setPaPrintChoice({ p, mode: "pdf" })}
                        disabled={paPdfPreparing === p.id}
                        className="text-red-600 hover:text-red-700 text-xs font-medium mr-2 disabled:opacity-50"
                        title="Unduh laporan PA sebagai PDF"
                      >
                        {paPdfPreparing === p.id ? "⏳..." : "📄 PDF"}
                      </button>
                      <button
                        onClick={() => openPaEdit(p)}
                        className="text-blue-600 hover:text-blue-800 text-xs font-medium mr-2"
                      >
                        ✏️ Edit
                      </button>
                      <button
                        onClick={() => handlePaDelete(p.id)}
                        disabled={paDeleting === p.id}
                        className="text-red-500 hover:text-red-700 text-xs font-medium disabled:opacity-50"
                      >
                        {paDeleting === p.id ? "..." : "🗑️ Hapus"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ================= MODAL INPUT / EDIT PASIEN PA ================= */}
      {modalOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={closePaModal}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 bg-gradient-to-r from-purple-600 to-indigo-600 text-white rounded-t-2xl">
              <div>
                <h2 className="text-lg font-bold">
                  {editingPa ? "✏️ Edit Data Pasien PA" : "➕ Input Pasien PA"}
                </h2>
                <p className="text-xs text-purple-100 mt-0.5">Data Pasien Patologi Anatomik (PA)</p>
              </div>
              <button
                onClick={closePaModal}
                className="text-white/80 hover:text-white text-2xl font-light leading-none"
              >
                ✕
              </button>
            </div>

            {/* Modal Body Form */}
            <form onSubmit={handlePaSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
              {/* Section 0: Cari pasien berdasarkan nama — hanya saat tambah pasien PA baru */}
              {!editingPa && (
                <div className="bg-purple-50/60 p-4 rounded-xl border border-purple-100">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-purple-900 mb-2">
                    🔍 Cari Pasien Berdasarkan Nama{" "}
                    <span className="text-[10px] font-normal normal-case text-purple-700">
                      (opsional — pilih untuk mengisi otomatis identitas pasien)
                    </span>
                  </h3>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">🔍</span>
                    <input
                      type="text"
                      value={paSearchQuery}
                      onChange={(e) => setPaSearchQuery(e.target.value)}
                      placeholder="Ketik nama pasien (data PA atau data Lab)..."
                      className="w-full pl-10 pr-16 py-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-purple-500 focus:border-purple-500 outline-none bg-white"
                    />
                    {paSearching && (
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">Mencari…</span>
                    )}
                    {paSearchOpen && (
                      <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-56 overflow-y-auto">
                        {paSearchResults.length === 0 ? (
                          <div className="px-4 py-3 text-xs text-gray-500">
                            Tidak ada pasien ditemukan — lanjutkan input pasien baru.
                          </div>
                        ) : (
                          paSearchResults.map((hit, idx) => {
                            const nm = hit.source === "pa" ? hit.paPatient?.name : hit.labPatient?.name;
                            const rm = hit.source === "pa" ? hit.paPatient?.noRm : hit.labPatient?.medicalRecordNo;
                            const g = hit.source === "pa" ? hit.paPatient?.gender : hit.labPatient?.gender;
                            const ag =
                              hit.source === "pa"
                                ? hit.paPatient?.age || hit.paPatient?.dateOfBirth
                                : hit.labPatient?.age || hit.labPatient?.dateOfBirth;
                            return (
                              <button
                                type="button"
                                key={`${hit.source}-${hit.paPatient?.id ?? hit.labPatient?.id ?? idx}`}
                                onClick={() => applyPaIdentity(hit)}
                                className="w-full text-left px-4 py-2.5 hover:bg-purple-50 border-b border-gray-100 last:border-b-0 transition-colors"
                              >
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                                      hit.source === "pa" ? "bg-purple-100 text-purple-700" : "bg-sky-100 text-sky-700"
                                    }`}
                                  >
                                    {hit.source === "pa" ? "PA" : "Lab"}
                                  </span>
                                  <span className="text-sm font-semibold text-gray-900">{nm}</span>
                                </div>
                                <div className="text-[11px] text-gray-500 mt-0.5">
                                  No. RM: <span className="font-mono">{rm || "-"}</span> ·{" "}
                                  {g === "male" ? "L" : g === "female" ? "P" : "-"} · {ag || "-"}
                                </div>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Kotak pilihan ketika No. RM sudah terdaftar — hanya saat tambah pasien PA baru */}
              {!editingPa && paRmFound && (
                <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-2">
                  <p className="text-sm font-semibold text-amber-900">
                    ⚠️ Pasien sudah terdaftar — No. RM{" "}
                    <span className="font-mono">
                      {(paRmFound.paPatient?.noRm || paRmFound.labPatient?.medicalRecordNo || "").trim()}
                    </span>{" "}
                    sudah ada di data {paRmFound.source === "pa" ? "pasien PA" : "pasien Lab"} (
                    {paRmFound.paPatient?.name || paRmFound.labPatient?.name}
                    {paRmFound.paPatient?.age || paRmFound.labPatient?.age
                      ? `, ${paRmFound.paPatient?.age || paRmFound.labPatient?.age}`
                      : ""}
                    ).
                  </p>
                  <p className="text-xs text-amber-800">
                    Pilih: gunakan data pasien yang sudah terdaftar (identitas terisi otomatis), atau lanjutkan dengan
                    No. RM baru.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={useExistingPaRm}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors"
                    >
                      ✅ Gunakan Data Pasien Ini
                    </button>
                    <button
                      type="button"
                      onClick={useNewPaRm}
                      className="bg-white border border-amber-400 text-amber-800 hover:bg-amber-100 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors"
                    >
                      🆕 Lanjut dengan RM Baru
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className={labelCls}>No. RM</label>
                  <input type="text" value={paForm.noRm} onChange={(e) => setPaForm({ ...paForm, noRm: e.target.value })} className={inputCls} placeholder="Nomor Rekam Medis" />
                </div>
                <div>
                  <label className={labelCls}>
                    No. PA <span className="text-[10px] text-purple-600 font-normal">(otomatis bila kosong)</span>
                  </label>
                  <input type="text" value={paForm.noPa} onChange={(e) => setPaForm({ ...paForm, noPa: e.target.value })} className={inputCls} placeholder="Nomor Patologi" />
                </div>
                <div>
                  <label className={labelCls}>Nama Pasien *</label>
                  <input type="text" value={paForm.name} onChange={(e) => setPaForm({ ...paForm, name: e.target.value })} className={inputCls} placeholder="Nama lengkap pasien" required />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className={labelCls}>Tgl Lahir</label>
                  <input type="date" value={paForm.dateOfBirth} onChange={(e) => handlePaDobChange(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Umur</label>
                  <input type="text" value={paForm.age} onChange={(e) => setPaForm({ ...paForm, age: e.target.value })} className={inputCls + " bg-gray-50"} placeholder="Auto dari Tgl Lahir" />
                </div>
                <div>
                  <label className={labelCls}>JK</label>
                  <select value={paForm.gender} onChange={(e) => setPaForm({ ...paForm, gender: e.target.value })} className={inputCls}>
                    <option value="">- Pilih -</option>
                    <option value="male">Laki-laki</option>
                    <option value="female">Perempuan</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Alamat</label>
                  <input type="text" value={paForm.address} onChange={(e) => setPaForm({ ...paForm, address: e.target.value })} className={inputCls} placeholder="Alamat pasien" />
                </div>
                <div>
                  <label className={labelCls}>Asal Ruangan</label>
                  <select
                    value={paForm.asalRuangan}
                    onChange={(e) => setPaForm({ ...paForm, asalRuangan: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">- Pilih -</option>
                    {polisOptions.map((p) => (
                      <option key={p.id} value={p.name}>
                        {p.name}
                      </option>
                    ))}
                    <option value="__custom">Lainnya (ketik manual)</option>
                  </select>
                  {paForm.asalRuangan === "__custom" && (
                    <input
                      type="text"
                      value={paForm.asalRuanganCustom}
                      onChange={(e) => setPaForm({ ...paForm, asalRuanganCustom: e.target.value })}
                      className={inputCls + " mt-2"}
                      placeholder="Ketik asal ruangan / poli"
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className={labelCls}>Tempat Lahir</label>
                  <input type="text" value={paForm.birthPlace} onChange={(e) => setPaForm({ ...paForm, birthPlace: e.target.value })} className={inputCls} placeholder="Kota kelahiran" />
                </div>
                <div>
                  <label className={labelCls}>NIK</label>
                  <input type="text" value={paForm.nik} onChange={(e) => setPaForm({ ...paForm, nik: e.target.value })} className={inputCls} placeholder="No. KTP" maxLength={16} />
                </div>
                <div>
                  <label className={labelCls}>No. Telp</label>
                  <input type="tel" value={paForm.phone} onChange={(e) => setPaForm({ ...paForm, phone: e.target.value })} className={inputCls} placeholder="No. telp/HP" />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className={labelCls}>Lokasi Jaringan/Sampel</label>
                  <input
                    type="text"
                    value={paForm.sampleLocation}
                    onChange={(e) => setPaForm({ ...paForm, sampleLocation: e.target.value })}
                    className={inputCls}
                    placeholder="Lokasi pengambilan jaringan/sampel"
                  />
                </div>
                <div className="flex items-end gap-4 pb-1">
                  <label className="inline-flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paForm.malignant === true}
                      onChange={() => setPaForm({ ...paForm, malignant: true })}
                      className="w-4 h-4 accent-purple-600"
                    />
                    Ganas
                  </label>
                  <label className="inline-flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paForm.malignant === false}
                      onChange={() => setPaForm({ ...paForm, malignant: false })}
                      className="w-4 h-4 accent-purple-600"
                    />
                    Tidak Ganas
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className={labelCls}>Tgl Terima</label>
                  <input type="date" value={paForm.receiveDate} onChange={(e) => setPaForm({ ...paForm, receiveDate: e.target.value })} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Tgl Jawab</label>
                  <input type="date" value={paForm.reportDate} onChange={(e) => setPaForm({ ...paForm, reportDate: e.target.value })} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Asal Rujukan</label>
                  <select
                    value={paForm.referralSource}
                    onChange={(e) => setPaForm({ ...paForm, referralSource: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">- Pilih -</option>
                    {polisOptions.map((p) => (
                      <option key={p.id} value={p.name}>
                        {p.name}
                      </option>
                    ))}
                    <option value="__custom">Lainnya (ketik manual)</option>
                  </select>
                  {paForm.referralSource === "__custom" && (
                    <input
                      type="text"
                      value={paForm.referralSourceCustom}
                      onChange={(e) => setPaForm({ ...paForm, referralSourceCustom: e.target.value })}
                      className={inputCls + " mt-2"}
                      placeholder="Ketik asal rujukan"
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className={labelCls}>Status Biaya</label>
                  <select value={paForm.paymentStatus} onChange={(e) => setPaForm({ ...paForm, paymentStatus: e.target.value })} className={inputCls}>
                    <option value="">- Pilih -</option>
                    {paymentStatusOptions.map((ps) => (
                      <option key={ps.id} value={ps.name}>
                        {ps.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Dokter Pengirim</label>
                  <select value={paForm.doctorId} onChange={(e) => setPaForm({ ...paForm, doctorId: e.target.value })} className={inputCls}>
                    <option value="">- Pilih -</option>
                    {doctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                        {d.specialization ? ` (${d.specialization})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Jenis Pemeriksaan</label>
                  <select
                    value={paForm.examinationType}
                    onChange={(e) => setPaForm({ ...paForm, examinationType: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">- Pilih -</option>
                    {PA_EXAM_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                    <option value="__custom">Lainnya (ketik manual)</option>
                  </select>
                  {paForm.examinationType === "__custom" && (
                    <input
                      type="text"
                      value={paForm.examinationTypeCustom}
                      onChange={(e) => setPaForm({ ...paForm, examinationTypeCustom: e.target.value })}
                      className={inputCls + " mt-2"}
                      placeholder="Ketik jenis pemeriksaan"
                    />
                  )}
                </div>
              </div>

              <div>
                <label className={labelCls}>Diagnosis</label>
                <textarea
                  value={paForm.diagnosis}
                  onChange={(e) => setPaForm({ ...paForm, diagnosis: e.target.value })}
                  rows={3}
                  className={inputCls + " resize-none"}
                  placeholder="Diagnosis / kesan klinik"
                />
              </div>

              {/* ===== Pilih Template: kolom input tampil sesuai ceklis yang dipilih user ===== */}
              <div className="border border-purple-200 rounded-xl overflow-hidden bg-white">
                <div className="bg-purple-50/80 border-b border-purple-200 px-4 py-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-purple-900">
                    📋 Pilih Template
                  </h4>
                  <p className="text-[11px] text-purple-600 mt-0.5">
                    Centang template di bawah ini — kolom input akan tampil sesuai template yang dipilih/diceklist
                  </p>
                  <div className="flex flex-wrap gap-x-4 gap-y-2 mt-3">
                    {PA_TEMPLATES.map((t) => {
                      const checked = paTemplateChecked(t.key);
                      return (
                        <label
                          key={t.key}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 cursor-pointer select-none hover:text-purple-700"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => togglePaTemplate(t.key, e.target.checked)}
                            className="w-4 h-4 rounded border-gray-300 accent-purple-600"
                          />
                          {t.label}
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  {PA_TEMPLATES.filter((t) => paTemplateChecked(t.key)).length === 0 && (
                    <p className="text-xs text-gray-400 italic py-2 text-center">
                      Belum ada template yang diceklist — centang template di atas untuk menampilkan kolom input
                    </p>
                  )}

                  {/* Makroskopis & Mikroskopis — textarea lebar */}
                  {PA_TEMPLATES.filter((t) => ["makroskopis", "mikroskopis"].includes(t.key) && paTemplateChecked(t.key)).map((t) => (
                    <div key={t.key}>
                      <label className={labelCls}>
                        {t.label} <span className="text-[10px] text-gray-400 font-normal">(teks bebas — bisa pendek atau panjang)</span>
                      </label>
                      <textarea
                        value={(paForm as unknown as Record<string, string>)[t.key] || ""}
                        onChange={(e) => setPaTemplateValue(t.key, e.target.value)}
                        rows={4}
                        className={inputCls + " resize-y leading-relaxed"}
                        placeholder={t.placeholder}
                      />
                    </div>
                  ))}

                  {/* Topografi & Morfologi — berdampingan */}
                  {PA_TEMPLATES.filter((t) => ["topografi", "morfologi"].includes(t.key) && paTemplateChecked(t.key)).length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {PA_TEMPLATES.filter((t) => ["topografi", "morfologi"].includes(t.key) && paTemplateChecked(t.key)).map((t) => (
                        <div key={t.key}>
                          <label className={labelCls}>
                            {t.label} <span className="text-[10px] text-gray-400 font-normal">(teks bebas)</span>
                          </label>
                          <textarea
                            value={(paForm as unknown as Record<string, string>)[t.key] || ""}
                            onChange={(e) => setPaTemplateValue(t.key, e.target.value)}
                            rows={2}
                            className={inputCls + " resize-y leading-relaxed"}
                            placeholder={t.placeholder}
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Kesan, Saran, Catatan — textarea lebar */}
                  {PA_TEMPLATES.filter((t) => ["kesan", "saran", "catatan"].includes(t.key) && paTemplateChecked(t.key)).map((t) => (
                    <div key={t.key}>
                      <label className={labelCls}>
                        {t.label} <span className="text-[10px] text-gray-400 font-normal">(teks bebas — bisa pendek atau panjang)</span>
                      </label>
                      <textarea
                        value={(paForm as unknown as Record<string, string>)[t.key] || ""}
                        onChange={(e) => setPaTemplateValue(t.key, e.target.value)}
                        rows={4}
                        className={inputCls + " resize-y leading-relaxed"}
                        placeholder={t.placeholder}
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Footer Actions */}
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={editingPa ? resetPaForm : clearPaFields}
                  className="px-5 py-2.5 border border-gray-300 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-100 transition-colors"
                >
                  {editingPa ? "Batal" : "Reset"}
                </button>
                <button
                  type="submit"
                  disabled={paSaving}
                  className="px-6 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 shadow-sm flex items-center gap-2"
                >
                  {paSaving ? (
                    <>
                      <div className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
                      Menyimpan...
                    </>
                  ) : editingPa ? (
                    "💾 Simpan Perubahan"
                  ) : (
                    "💾 Simpan Data PA"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= DIALOG PILIHAN MODE CETAK / PDF ================= */}
      {paPrintChoice && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => !paChoicePreparing && setPaPrintChoice(null)}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-md shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 bg-gradient-to-r from-purple-600 to-indigo-600 text-white rounded-t-2xl">
              <div>
                <h2 className="text-base font-bold">
                  {paPrintChoice.mode === "print" ? "🖨️ Cetak Laporan PA" : "📄 Unduh PDF Laporan PA"}
                </h2>
                <p className="text-xs text-purple-100 mt-0.5">
                  {paPrintChoice.p.name}
                  {paPrintChoice.p.noPa ? ` (${paPrintChoice.p.noPa})` : ""}
                </p>
              </div>
              <button
                onClick={() => setPaPrintChoice(null)}
                className="text-white/80 hover:text-white text-2xl font-light leading-none"
              >
                ×
              </button>
            </div>

            <div className="p-6 space-y-3">
              <p className="text-sm text-gray-600">
                Pilih mode cetak/PDF yang diinginkan:
              </p>

              <button
                type="button"
                disabled={paChoicePreparing}
                onClick={() => runPaPrintChoice(true)}
                className="w-full text-left bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-xl p-4 transition-colors disabled:opacity-50"
              >
                <div className="text-sm font-semibold text-purple-900">
                  ✅ Cetak/PDF Lengkap
                </div>
                <div className="text-xs text-purple-700 mt-1">
                  Semua identitas ditampilkan lengkap dengan identitas tambahan: Tempat Lahir, NIK, No. Telp, Lokasi Jaringan/Sampel, dan ceklis Ganas/Tidak Ganas.
                </div>
              </button>

              <button
                type="button"
                disabled={paChoicePreparing}
                onClick={() => runPaPrintChoice(false)}
                className="w-full text-left bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl p-4 transition-colors disabled:opacity-50"
              >
                <div className="text-sm font-semibold text-gray-900">
                  📄 Cetak/PDF Tanpa Identitas Tambahan
                </div>
                <div className="text-xs text-gray-600 mt-1">
                  Hanya identitas utama — tanpa Tempat Lahir, NIK, No. Telp, Lokasi Jaringan/Sampel, dan Sifat Tumor.
                </div>
              </button>

              {paChoicePreparing && (
                <div className="flex items-center justify-center gap-2 text-xs text-gray-500 pt-1">
                  <div className="animate-spin h-3.5 w-3.5 border-2 border-purple-500 border-t-transparent rounded-full" />
                  Menyiapkan dokumen & QR tanda tangan...
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
