"use client";

import { useEffect, useState, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { apiGet, buildHeaders } from "@/lib/api-client";
import { buildAtlmQrText, buildDoctorQrText } from "@/lib/pa-report";
import OrderFilterBar from "@/components/OrderFilterBar";

interface LetterheadSettings {
  pemda: string | null;
  hospitalName: string | null;
  hospitalAddress: string | null;
  hospitalEmail: string | null;
  hospitalPhone: string | null;
  alamatSurat?: string | null;
  logoLeft: string | null;
  logoRight: string | null;
}

interface Order {
  id: number;
  orderNo: string;
  noPermintaan: string | null;
  noLab: string | null;
  status: string;
  priority: string;
  createdAt: string;
  patientName: string;
  patientMrn: string;
}

interface OrderDetail {
  id: number;
  orderNo: string;
  noPermintaan: string | null;
  noLab: string | null;
  room: string | null;
  age: string | null;
  status: string;
  createdAt: string;
  requestDate: string | null;
  resultDate: string | null;
  patientName: string;
  patientMrn: string;
  patientGender: string;
  patientDob: string;
  patientBloodType: string | null;
  patientAge: string | null;
  patientRoom: string | null;
  doctorId: number | null;
  doctorName: string | null;
  doctorSpecialization: string | null;
  diagnosis: string | null;
  clinicalNotes: string | null;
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
  flag: string | null;
  // Batas nilai kritis dari Katalog Tes — marker "↑↑ krit" pada kolom Keterangan
  criticalMin?: string | null;
  criticalMax?: string | null;
}

/** Baris Laporan Nilai Kritis yang telah diisi lengkap oleh user pada menu Input */
interface CriticalReportRow {
  id: number;
  parameter: string;
  nilai: string;
  satuan: string | null;
  jenis: string | null; // "tinggi" | "rendah"
  pelapor: string;
  penerima: string;
  jamLapor: string;
}

/** Deteksi nilai kritis: hasil di luar batas Nilai Kritis (Katalog Tes) */
function criticalOfResult(
  result: string | null,
  criticalMin: string | null | undefined,
  criticalMax: string | null | undefined
): "tinggi" | "rendah" | null {
  const n = parseFloat(String(result ?? ""));
  if (!Number.isFinite(n)) return null;
  const min = criticalMin != null ? String(criticalMin).trim() : "";
  const max = criticalMax != null ? String(criticalMax).trim() : "";
  if (min && n < parseFloat(min)) return "rendah";
  if (max && n > parseFloat(max)) return "tinggi";
  return null;
}

export interface LabQrAssets {
  doctorDataUrl: string;
  atlmDataUrl: string;
  doctorName: string;
  atlmName: string;
  /** Baris atas kolom kanan: <Alamat Surat>, <tanggal cetak> */
  letterLine: string;
}

function LabResultDocument({
  order,
  items,
  letterhead,
  qrAssets,
  criticalReports = [],
}: {
  order: OrderDetail;
  items: OrderItem[];
  letterhead: LetterheadSettings | null;
  qrAssets: LabQrAssets | null;
  criticalReports?: CriticalReportRow[];
}) {
  // Group items by category (preserve selection order, put routine blood at top)
  const groupedItems: Record<string, OrderItem[]> = {};
  [...items]
    .sort((a, b) => a.id - b.id)
    .forEach((item) => {
      const cat = item.categoryName || "Pemeriksaan Lainnya";
      if (!groupedItems[cat]) groupedItems[cat] = [];
      groupedItems[cat].push(item);
    });

  const categoryOrder = Object.keys(groupedItems).sort((a, b) => {
    const isRoutine = (c: string) => /hematologi|darah\s*rutin/i.test(c);
    return (isRoutine(a) ? 0 : 1) - (isRoutine(b) ? 0 : 1);
  });

  const displayAge = order.age || order.patientAge || "-";
  const displayRoom = order.room || order.patientRoom || "Poli Umum";
  const displayNoLab = order.noLab || order.orderNo;
  const displayNoPermintaan = order.noPermintaan || order.orderNo;

  const tglPermintaan = order.requestDate || order.createdAt;
  const tglHasil = order.resultDate || order.createdAt;

  return (
    <div style={{ fontFamily: "Arial, sans-serif", fontSize: "13px", color: "#000", lineHeight: 1.45 }}>
      {/* KOP SURAT */}
      <table style={{ width: "100%", marginBottom: "12px", borderBottom: "3px double #333", paddingBottom: "10px" }}>
        <tbody>
          <tr>
            <td style={{ width: "120px", verticalAlign: "middle" }}>
              {letterhead?.logoLeft ? (
                <img src={letterhead.logoLeft} alt="Logo Kiri" style={{ maxHeight: "110px", maxWidth: "115px", objectFit: "contain" }} />
              ) : (
                <div style={{ width: "90px", height: "90px", background: "#eee", borderRadius: "6px", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "10px", color: "#888" }}>
                  LOGO
                </div>
              )}
            </td>
            <td style={{ textAlign: "center", verticalAlign: "middle", padding: "0 10px" }}>
              {letterhead?.pemda && (
                <div style={{ fontSize: "13px", fontWeight: 600, marginBottom: "3px", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                  {letterhead.pemda}
                </div>
              )}
              <div style={{ fontSize: "20px", fontWeight: "bold", marginBottom: "4px", textTransform: "uppercase", letterSpacing: "1px" }}>
                {letterhead?.hospitalName || "LABORATORIUM KLINIK RUMAH SAKIT"}
              </div>
              {letterhead?.hospitalAddress && (
                <div style={{ fontSize: "10.5px", color: "#333", marginBottom: "2px" }}>{letterhead.hospitalAddress}</div>
              )}
              <div style={{ fontSize: "10.5px", color: "#333" }}>
                {letterhead?.hospitalEmail && `Email: ${letterhead.hospitalEmail}`}
                {letterhead?.hospitalEmail && letterhead?.hospitalPhone && " | "}
                {letterhead?.hospitalPhone && `Telp: ${letterhead.hospitalPhone}`}
              </div>
            </td>
            <td style={{ width: "120px", verticalAlign: "middle", textAlign: "right" }}>
              {letterhead?.logoRight ? (
                <img src={letterhead.logoRight} alt="Logo Kanan" style={{ maxHeight: "110px", maxWidth: "115px", objectFit: "contain", marginLeft: "auto" }} />
              ) : (
                <div style={{ width: "90px", height: "90px", background: "#eee", borderRadius: "6px", marginLeft: "auto", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "10px", color: "#888" }}>
                  LOGO
                </div>
              )}
            </td>
          </tr>
        </tbody>
      </table>

      {/* JUDUL HASIL */}
      <div style={{ textAlign: "center", marginBottom: "14px" }}>
        <div style={{ fontSize: "17px", fontWeight: "bold", textDecoration: "underline", letterSpacing: "1px" }}>
          HASIL PEMERIKSAAN LABORATORIUM
        </div>
      </div>

      {/* TABEL IDENTITAS LENGKAP */}
      <table style={{ width: "100%", fontSize: "12px", marginBottom: "16px", borderCollapse: "collapse" }}>
        <tbody>
          <tr>
            <td style={{ width: "150px", padding: "3px 0", verticalAlign: "top" }}>No. Lab</td>
            <td style={{ width: "8px", verticalAlign: "top" }}>:</td>
            <td style={{ fontWeight: "bold", fontFamily: "monospace", verticalAlign: "top" }}>{displayNoLab}</td>
            
            <td style={{ width: "150px", padding: "3px 0", verticalAlign: "top" }}>Tgl / Jam Permintaan</td>
            <td style={{ width: "8px", verticalAlign: "top" }}>:</td>
            <td style={{ verticalAlign: "top" }}>
              {tglPermintaan ? format(new Date(tglPermintaan), "dd/MM/yyyy HH:mm:ss", { locale: idLocale }) : "-"}
            </td>
          </tr>

          <tr>
            <td style={{ padding: "2.5px 0", verticalAlign: "top" }}>No. Permintaan Lab</td>
            <td style={{ verticalAlign: "top" }}>:</td>
            <td style={{ fontWeight: "bold", fontFamily: "monospace", verticalAlign: "top" }}>{displayNoPermintaan}</td>

            <td style={{ padding: "2.5px 0", verticalAlign: "top" }}>Tgl / Jam Keluar Hasil</td>
            <td style={{ verticalAlign: "top" }}>:</td>
            <td style={{ verticalAlign: "top", fontWeight: "bold", color: "#047857" }}>
              {tglHasil ? format(new Date(tglHasil), "dd/MM/yyyy HH:mm:ss", { locale: idLocale }) : "-"}
            </td>
          </tr>

          <tr>
            <td style={{ padding: "2.5px 0", verticalAlign: "top" }}>No. Rekam Medis (RM)</td>
            <td style={{ verticalAlign: "top" }}>:</td>
            <td style={{ fontWeight: "bold", fontFamily: "monospace", verticalAlign: "top" }}>{order.patientMrn}</td>

            <td style={{ padding: "2.5px 0", verticalAlign: "top" }}>Ruang / Unit Perawatan</td>
            <td style={{ verticalAlign: "top" }}>:</td>
            <td style={{ verticalAlign: "top" }}>{displayRoom}</td>
          </tr>

          <tr>
            <td style={{ padding: "2.5px 0", verticalAlign: "top" }}>Nama Pasien</td>
            <td style={{ verticalAlign: "top" }}>:</td>
            <td style={{ fontWeight: "bold", verticalAlign: "top" }}>{order.patientName}</td>

            <td style={{ padding: "2.5px 0", verticalAlign: "top" }}>Dokter Pengirim</td>
            <td style={{ verticalAlign: "top" }}>:</td>
            <td style={{ verticalAlign: "top" }}>
              {order.doctorName ? `${order.doctorName}${order.doctorSpecialization ? ` (${order.doctorSpecialization})` : ""}` : "-"}
            </td>
          </tr>

          <tr>
            <td style={{ padding: "2.5px 0", verticalAlign: "top" }}>Jenis Kelamin / Umur</td>
            <td style={{ verticalAlign: "top" }}>:</td>
            <td style={{ verticalAlign: "top" }}>
              {order.patientGender === "male" ? "Laki-laki" : "Perempuan"} / {displayAge}
            </td>

            <td style={{ padding: "2.5px 0", verticalAlign: "top" }}>Golongan Darah</td>
            <td style={{ verticalAlign: "top" }}>:</td>
            <td style={{ verticalAlign: "top" }}>{order.patientBloodType || "-"}</td>
          </tr>

          {(order.diagnosis || order.clinicalNotes) && (
            <tr>
              <td style={{ padding: "2.5px 0", verticalAlign: "top" }}>Diagnosis / Ket. Klinis</td>
              <td style={{ verticalAlign: "top" }}>:</td>
              <td colSpan={4} style={{ verticalAlign: "top", fontStyle: "italic" }}>
                {order.diagnosis || order.clinicalNotes || "-"}
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {/* HASIL PEMERIKSAAN PER KATEGORI */}
      {categoryOrder.map((category) => {
        const catItems = groupedItems[category];
        return (
          <div key={category} style={{ marginBottom: "12px" }}>
            <div style={{ fontSize: "12px", fontWeight: "bold", background: "#e2e8f0", padding: "6px 10px", borderLeft: "3px solid #2563eb", marginBottom: "5px", textTransform: "uppercase" }}>
              {category}
            </div>
            <table style={{ width: "100%", fontSize: "12px", borderCollapse: "collapse", border: "1px solid #cbd5e1" }}>
              <thead>
                <tr style={{ background: "#f8fafc" }}>
                  <th style={{ textAlign: "left", padding: "8px 10px", borderBottom: "1px solid #cbd5e1", fontWeight: 600, width: "32%" }}>Parameter Pemeriksaan</th>
                  <th style={{ textAlign: "center", padding: "8px 10px", borderBottom: "1px solid #cbd5e1", fontWeight: 600, width: "18%" }}>Hasil</th>
                  <th style={{ textAlign: "center", padding: "8px 10px", borderBottom: "1px solid #cbd5e1", fontWeight: 600, width: "12%" }}>Satuan</th>
                  <th style={{ textAlign: "center", padding: "8px 10px", borderBottom: "1px solid #cbd5e1", fontWeight: 600, width: "28%" }}>Nilai Rujukan</th>
                  <th style={{ textAlign: "center", padding: "8px 10px", borderBottom: "1px solid #cbd5e1", fontWeight: 600, width: "10%" }}>Keterangan</th>
                </tr>
              </thead>
              <tbody>
                {catItems.map((item, idx) => (
                  <tr key={item.id} style={{ background: idx % 2 === 0 ? "#ffffff" : "#f8fafc" }}>
                    <td style={{ padding: "7px 10px", borderBottom: "1px solid #e2e8f0" }}>{item.testName}</td>
                    <td
                      style={{
                        textAlign: "center",
                        padding: "7px 10px",
                        borderBottom: "1px solid #e2e8f0",
                        fontWeight: item.flag ? "bold" : "normal",
                        color: item.flag === "H" ? "#dc2626" : item.flag === "L" ? "#2563eb" : "#000000",
                      }}
                    >
                      {item.result}
                    </td>
                    <td style={{ textAlign: "center", padding: "7px 10px", borderBottom: "1px solid #e2e8f0" }}>{item.unit || "-"}</td>
                    <td style={{ textAlign: "center", padding: "7px 10px", borderBottom: "1px solid #e2e8f0" }}>
                      {item.referenceText || (item.referenceMin && item.referenceMax ? `${item.referenceMin} - ${item.referenceMax}` : "-")}
                    </td>
                    <td
                      style={{
                        textAlign: "center",
                        padding: "7px 10px",
                        borderBottom: "1px solid #e2e8f0",
                        fontWeight: "bold",
                        color:
                          criticalOfResult(item.result, item.criticalMin, item.criticalMax) || item.flag === "H"
                            ? "#dc2626"
                            : item.flag === "L"
                            ? "#2563eb"
                            : "#000000",
                        fontSize: "13px",
                      }}
                    >
                      {/* Marker nilai kritis "↑↑ krit" / "↓↓ krit" (merah) — tetap tampil saat dicetak & PDF */}
                      {criticalOfResult(item.result, item.criticalMin, item.criticalMax) === "tinggi"
                        ? "↑↑ krit"
                        : criticalOfResult(item.result, item.criticalMin, item.criticalMax) === "rendah"
                        ? "↓↓ krit"
                        : item.flag === "H"
                        ? "↑ High"
                        : item.flag === "L"
                        ? "↓ Low"
                        : "Normal"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}

      {/* TANDA TANGAN ELEKTRONIK (2 QR — sejajar rapi, QR di tengah antara label dan nama) */}
      <div className="print-signature" style={{ marginTop: "36px", pageBreakInside: "avoid" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <tbody>
            <tr>
              <td style={{ width: "50%", textAlign: "center", verticalAlign: "bottom", padding: "0 8px 10px 8px" }}>
                <div style={{ fontSize: "12px", fontWeight: 600, lineHeight: 1.45 }}>Penanggung Jawab</div>
              </td>
              <td style={{ width: "50%", textAlign: "center", verticalAlign: "bottom", padding: "0 8px 10px 8px" }}>
                <div style={{ fontSize: "12px", lineHeight: 1.45 }}>{qrAssets?.letterLine || "-"}</div>
                <div style={{ fontSize: "12px", fontWeight: 600, lineHeight: 1.45 }}>Petugas Laboratorium</div>
              </td>
            </tr>
            <tr>
              <td style={{ textAlign: "center", verticalAlign: "top", padding: "0 8px" }}>
                {qrAssets?.doctorDataUrl ? (
                  <img src={qrAssets.doctorDataUrl} alt="QR Penanggung Jawab" style={{ width: "96px", height: "96px", objectFit: "contain" }} />
                ) : (
                  <div style={{ width: "96px", height: "96px" }} />
                )}
              </td>
              <td style={{ textAlign: "center", verticalAlign: "top", padding: "0 8px" }}>
                {qrAssets?.atlmDataUrl ? (
                  <img src={qrAssets.atlmDataUrl} alt="QR Petugas Laboratorium" style={{ width: "96px", height: "96px", objectFit: "contain" }} />
                ) : (
                  <div style={{ width: "96px", height: "96px" }} />
                )}
              </td>
            </tr>
            <tr>
              <td style={{ textAlign: "center", verticalAlign: "top", padding: "10px 8px 0 8px" }}>
                <div style={{ fontSize: "12px", fontWeight: 600, lineHeight: 1.4 }}>{qrAssets?.doctorName || "-"}</div>
              </td>
              <td style={{ textAlign: "center", verticalAlign: "top", padding: "10px 8px 0 8px" }}>
                <div style={{ fontSize: "12px", fontWeight: 600, lineHeight: 1.4 }}>{qrAssets?.atlmName || "-"}</div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* LAPORAN NILAI KRITIS — tampil otomatis di atas blok "Keterangan Flag" bila
          terdapat hasil bernilai kritis. Semua kolom yang telah diisi lengkap oleh user
          (Parameter, Nilai, Pelapor, Penerima) beserta Jam Lapor otomatis sistem. */}
      {criticalReports.length > 0 && (
        <div className="print-section" style={{ marginTop: "26px", pageBreakInside: "avoid" }}>
          <div
            style={{
              fontSize: "12px",
              fontWeight: "bold",
              background: "#fee2e2",
              padding: "6px 10px",
              borderLeft: "3px solid #dc2626",
              marginBottom: "5px",
              textTransform: "uppercase",
            }}
          >
            Laporan Nilai Kritis
          </div>
          <table
            style={{
              width: "100%",
              fontSize: "11px",
              borderCollapse: "collapse",
              border: "1px solid #fca5a5",
            }}
          >
            <thead>
              <tr style={{ background: "#fef2f2" }}>
                <th style={{ textAlign: "center", padding: "6px 8px", borderBottom: "1px solid #fca5a5", width: "5%" }}>No</th>
                <th style={{ textAlign: "left", padding: "6px 8px", borderBottom: "1px solid #fca5a5", width: "22%" }}>Parameter</th>
                <th style={{ textAlign: "center", padding: "6px 8px", borderBottom: "1px solid #fca5a5", width: "12%" }}>Nilai Kritis</th>
                <th style={{ textAlign: "center", padding: "6px 8px", borderBottom: "1px solid #fca5a5", width: "12%" }}>Keterangan</th>
                <th style={{ textAlign: "left", padding: "6px 8px", borderBottom: "1px solid #fca5a5", width: "17%" }}>Pelapor</th>
                <th style={{ textAlign: "left", padding: "6px 8px", borderBottom: "1px solid #fca5a5", width: "17%" }}>Penerima</th>
                <th style={{ textAlign: "center", padding: "6px 8px", borderBottom: "1px solid #fca5a5", width: "15%" }}>Jam Lapor</th>
              </tr>
            </thead>
            <tbody>
              {criticalReports.map((r, i) => (
                <tr key={r.id} style={{ background: i % 2 === 0 ? "#ffffff" : "#fef2f2" }}>
                  <td style={{ textAlign: "center", padding: "6px 8px", borderBottom: "1px solid #fde68a" }}>{i + 1}</td>
                  <td style={{ padding: "6px 8px", borderBottom: "1px solid #fde68a", fontWeight: "bold" }}>{r.parameter}</td>
                  <td style={{ textAlign: "center", padding: "6px 8px", borderBottom: "1px solid #fde68a", fontWeight: "bold", color: "#dc2626" }}>
                    {r.nilai}
                    {r.satuan ? ` ${r.satuan}` : ""}
                  </td>
                  <td style={{ textAlign: "center", padding: "6px 8px", borderBottom: "1px solid #fde68a", fontWeight: "bold", color: "#dc2626" }}>
                    {r.jenis === "rendah" ? "↓↓ krit (rendah)" : "↑↑ krit (tinggi)"}
                  </td>
                  <td style={{ padding: "6px 8px", borderBottom: "1px solid #fde68a" }}>{r.pelapor}</td>
                  <td style={{ padding: "6px 8px", borderBottom: "1px solid #fde68a" }}>{r.penerima}</td>
                  <td style={{ textAlign: "center", padding: "6px 8px", borderBottom: "1px solid #fde68a" }}>
                    {r.jamLapor ? format(new Date(r.jamLapor), "dd/MM/yyyy HH:mm:ss", { locale: idLocale }) : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* FOOTER KETERANGAN & CATATAN */}
      <div style={{ marginTop: "30px", paddingTop: "12px", borderTop: "1px solid #e2e8f0", fontSize: "10px", color: "#64748b" }}>
        <div><strong>Keterangan Flag:</strong> ↑ High = Nilai di atas batas normal &nbsp;&nbsp;|&nbsp;&nbsp; ↓ Low = Nilai di bawah batas normal</div>
        <div style={{ marginTop: "2px" }}>Hasil pemeriksaan laboratorium ini telah tervalidasi secara sistem informasi laboratorium (LIS).</div>
        <div style={{ marginTop: "2px", fontStyle: "italic" }}>
          Dicetak pada: {format(new Date(), "dd/MM/yyyy HH:mm:ss", { locale: idLocale })}
        </div>
      </div>
    </div>
  );
}

function PrintContent() {
  const searchParams = useSearchParams();
  const preselectedOrderId = searchParams.get("orderId");

  const [orders, setOrders] = useState<Order[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(
    preselectedOrderId ? parseInt(preselectedOrderId) : null
  );
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [letterhead, setLetterhead] = useState<LetterheadSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingOrder, setLoadingOrder] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [recentOnly, setRecentOnly] = useState(true);

  // QR tanda tangan elektronik (Penanggung Jawab + Petugas Laboratorium yang login)
  const [dokterPjKlinik, setDokterPjKlinik] = useState("");
  const [atlmFullName, setAtlmFullName] = useState("");
  const [alamatSurat, setAlamatSurat] = useState("");
  const [qrAssets, setQrAssets] = useState<LabQrAssets | null>(null);

  // Laporan Nilai Kritis yang telah diisi lengkap oleh user pada menu Input —
  // tampil pada print out / PDF hasil laboratorium di atas blok "Keterangan Flag"
  const [criticalReports, setCriticalReports] = useState<CriticalReportRow[]>([]);

  useEffect(() => {
    apiGet<{ settings: LetterheadSettings | null }>("/api/settings/letterhead", 60_000)
      .then((lh) => setLetterhead(lh.settings))
      .catch(() => {});
    // Nama dokter penanggung jawab laboratorium klinik + alamat surat (menu Pengaturan)
    apiGet<{ settings: { dokterPjKlinik?: string | null; alamatSurat?: string | null } | null }>("/api/settings", 60_000)
      .then((d) => {
        setDokterPjKlinik(String(d?.settings?.dokterPjKlinik || ""));
        setAlamatSurat(String(d?.settings?.alamatSurat || ""));
      })
      .catch(() => {});
    // Nama lengkap dan gelar ATLM/petugas yang login
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setAtlmFullName(String(d?.user?.fullNameTitle || d?.user?.name || "")))
      .catch(() => {});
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

  const loadOrderDetail = useCallback(async (orderId: number) => {
    setSelectedOrderId(orderId);
    setLoadingOrder(true);
    const data = await apiGet<{ order: any; items: OrderItem[] }>(`/api/orders/${orderId}`, 10_000);
    setOrder(data.order);
    setItems(data.items.filter((i: OrderItem) => i.result));
    setLoadingOrder(false);

    // Muat Laporan Nilai Kritis order ini (bila ada hasil bernilai kritis)
    apiGet<{ reports: CriticalReportRow[] }>(
      `/api/critical-reports?orderId=${orderId}`,
      10_000,
      { bypassCache: true }
    )
      .then((d) => setCriticalReports(d.reports || []))
      .catch(() => setCriticalReports([]));
  }, []);

  useEffect(() => {
    if (preselectedOrderId) {
      loadOrderDetail(parseInt(preselectedOrderId));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const regenerateQr = useCallback(async () => {
    if (!order) return;
    try {
      const QRCode = (await import("qrcode")).default;
      const printedAt = new Date();
      const hospitalName = (letterhead?.hospitalName || "").trim();
      const doctorName = (dokterPjKlinik || "").trim();
      const atlmName = (atlmFullName || "").trim();
      // Baris atas kolom kanan: "<Alamat Surat>, <tanggal>" (di atas tulisan "Petugas Laboratorium").
      // Prioritas sumber: Alamat Surat per-tenant dari menu Kop Surat → Alamat Surat menu Pengaturan →
      // fallback nama pasien bila alamat belum diisi.
      const letterLine = `${((letterhead?.alamatSurat || "").trim() || alamatSurat || order.patientName || "-").trim()}, ${format(printedAt, "dd MMMM yyyy", { locale: idLocale })}`;

      const doctorText = buildDoctorQrText({
        patientName: order.patientName || "-",
        hospitalName,
        doctorName,
        noRm: order.patientMrn,
        printedAt,
      });
      const atlmText = buildAtlmQrText({
        patientName: order.patientName || "-",
        hospitalName,
        atlmName,
        noRm: order.patientMrn,
        printedAt,
      });

      const [doctorDataUrl, atlmDataUrl] = await Promise.all([
        QRCode.toDataURL(doctorText, { width: 320, margin: 1, errorCorrectionLevel: "M" }),
        QRCode.toDataURL(atlmText, { width: 320, margin: 1, errorCorrectionLevel: "M" }),
      ]);
      setQrAssets({ doctorDataUrl, atlmDataUrl, doctorName, atlmName, letterLine });
    } catch (err) {
      console.error("Gagal membuat QR:", err);
    }
  }, [order, letterhead, dokterPjKlinik, atlmFullName, alamatSurat]);

  // Buat QR otomatis setiap order hasil dimuat
  useEffect(() => {
    regenerateQr();
  }, [regenerateQr]);

  // Hasil hanya boleh dicetak setelah status order pada menu Order Pemeriksaan
  // berstatus "Dilaporkan" (reported)
  const canPrint = order?.status === "reported";

  const handlePrint = async () => {
    if (order && order.status !== "reported") {
      alert(
        'Hasil belum dapat dicetak. Ubah status order pada menu "Order Pemeriksaan" menjadi "Dilaporkan" terlebih dahulu.'
      );
      return;
    }
    // Perbarui QR (waktu cetak & data terbaru) lalu cetak
    await regenerateQr();
    // Catat waktu cetak pertama (dasar perhitungan TAT pada menu Laporan & Laporan Parameter)
    if (selectedOrderId) {
      fetch(`/api/orders/${selectedOrderId}/print-log`, {
        method: "POST",
        headers: buildHeaders(),
      }).catch(() => {});
    }
    setTimeout(() => window.print(), 450);
  };

  return (
    <>
      {/* SCREEN CONTENT */}
      <div className="no-print p-6 lg:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Cetak Hasil Laboratorium</h1>
            <p className="text-gray-500 text-sm mt-1">
              Pilih order pemeriksaan untuk mencetak hasil atau menyimpannya sebagai PDF
            </p>
          </div>
          {order && items.length > 0 && (
            <div className="flex gap-3">
              <button
                onClick={handlePrint}
                disabled={!canPrint}
                title={
                  canPrint
                    ? "Cetak hasil laboratorium"
                    : 'Hasil dapat dicetak setelah status order "Dilaporkan" pada menu Order Pemeriksaan'
                }
                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium shadow-sm transition-colors ${
                  canPrint
                    ? "bg-blue-600 hover:bg-blue-700 text-white"
                    : "bg-gray-300 text-gray-500 cursor-not-allowed"
                }`}
              >
                🖨️ Cetak Hasil
              </button>
              <button
                onClick={handlePrint}
                disabled={!canPrint}
                title={
                  canPrint
                    ? "Simpan hasil laboratorium sebagai PDF"
                    : 'Hasil dapat disimpan PDF setelah status order "Dilaporkan" pada menu Order Pemeriksaan'
                }
                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium shadow-sm transition-colors ${
                  canPrint
                    ? "bg-red-600 hover:bg-red-700 text-white"
                    : "bg-gray-300 text-gray-500 cursor-not-allowed"
                }`}
              >
                📄 Simpan PDF
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* Peringatan: cetak diblokir sampai status order "Dilaporkan" */}
          {order && items.length > 0 && !canPrint && (
            <div className="lg:col-span-4 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-4 py-3 text-sm">
              ⚠️ Hasil belum dapat dicetak / disimpan PDF. Ubah kolom <strong>Status</strong> pada menu{" "}
              <strong>Order Pemeriksaan</strong> menjadi <strong>"Dilaporkan"</strong> terlebih dahulu.
            </div>
          )}
          {/* Order List */}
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
                  <div className="p-8 text-center text-sm text-gray-500">Tidak ada order ditemukan</div>
                ) : (
                  orders.map((o) => (
                    <button
                      key={o.id}
                      onClick={() => loadOrderDetail(o.id)}
                      className={`w-full text-left px-4 py-3 hover:bg-blue-50 transition-colors ${
                        selectedOrderId === o.id ? "bg-blue-50 border-l-4 border-l-blue-600" : ""
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-semibold text-blue-600">
                          {o.noLab || o.orderNo}
                        </span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded font-medium ${
                            o.status === "validated"
                              ? "bg-green-100 text-green-800"
                              : o.status === "completed"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {o.status === "validated" ? "Valid" : o.status === "completed" ? "Selesai" : "Proses"}
                        </span>
                      </div>
                      <div className="text-sm font-medium text-gray-900 mt-1">{o.patientName}</div>
                      <div className="text-xs text-gray-400 font-mono mt-0.5">
                        {o.patientMrn} {o.noPermintaan ? `· ${o.noPermintaan}` : ""}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Document Preview */}
          <div className="lg:col-span-3">
            {!selectedOrderId ? (
              <div className="bg-white rounded-xl border border-gray-200 p-12 text-center shadow-sm">
                <p className="text-5xl mb-4">🖨️</p>
                <h3 className="font-semibold text-gray-900 mb-2 text-lg">Pilih Order Pemeriksaan</h3>
                <p className="text-gray-500 text-sm max-w-md mx-auto">
                  Pilih order dari daftar di sebelah kiri untuk melihat dokumen hasil laboratorium lengkap dengan kop surat dan identitas pasien.
                </p>
              </div>
            ) : loadingOrder ? (
              <div className="bg-white rounded-xl border border-gray-200 p-12 text-center shadow-sm">
                <div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full mx-auto mb-3" />
                <p className="text-gray-500 text-sm">Memuat dokumen hasil laboratorium...</p>
              </div>
            ) : items.length === 0 ? (
              <div className="bg-white rounded-xl border border-gray-200 p-12 text-center shadow-sm">
                <p className="text-5xl mb-4">📋</p>
                <h3 className="font-semibold text-gray-900 mb-2">Hasil Belum Diinput</h3>
                <p className="text-gray-500 text-sm mb-4">
                  Order ini belum memiliki nilai hasil pemeriksaan yang tersimpan.
                </p>
                <a
                  href={`/dashboard/results?orderId=${selectedOrderId}`}
                  className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg font-medium text-sm transition-colors"
                >
                  📝 Input Hasil Sekarang →
                </a>
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
                <div className="bg-gray-50 px-4 py-2.5 border-b border-gray-200 flex items-center justify-between text-xs text-gray-600">
                  <span>📄 Preview Dokumen Hasil Lab (Format Cetak A4)</span>
                  <span>Siap Dicetak / Disimpan sebagai PDF</span>
                </div>
                <div className="p-4 bg-gray-200/70 overflow-auto" style={{ maxHeight: "75vh" }}>
                  <div
                    className="bg-white mx-auto shadow-2xl rounded-sm"
                    style={{ width: "210mm", minHeight: "297mm", padding: "10mm" }}
                  >
                    {order && (
                      <LabResultDocument order={order} items={items} letterhead={letterhead} qrAssets={qrAssets} criticalReports={criticalReports} />
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* PRINT AREA - Active during window.print() */}
      <div className="print-area">
        {order && items.length > 0 && (
          <LabResultDocument order={order} items={items} letterhead={letterhead} qrAssets={qrAssets} criticalReports={criticalReports} />
        )}
      </div>
    </>
  );
}

export default function PrintPage() {
  return (
    <Suspense fallback={<div className="p-6"><div className="skeleton h-96 rounded-xl" /></div>}>
      <PrintContent />
    </Suspense>
  );
}
