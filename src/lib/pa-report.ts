/**
 * Laporan Hasil Pemeriksaan Patologi Anatomik (PA)
 * - buildPaPrintHtml : dokumen formal siap cetak (kop surat, A4, teks rata kanan-kiri)
 * - printPaReport    : buka jendela cetak (fallback iframe bila popup diblokir)
 * - exportPaReportPdf: unduh file PDF (html-to-image + jsPDF, paginasi per blok agar tidak terpotong)
 */
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";

export interface PaLetterhead {
  pemda: string | null;
  hospitalName: string | null;
  hospitalAddress: string | null;
  hospitalEmail: string | null;
  hospitalPhone: string | null;
  logoLeft: string | null;
  logoRight: string | null;
}

export interface PaReportData {
  noRm?: string | null;
  noPa?: string | null;
  name: string;
  dateOfBirth?: string | null;
  age?: string | null;
  gender?: string | null;
  address?: string | null;
  asalRuangan?: string | null;
  birthPlace?: string | null;
  nik?: string | null;
  phone?: string | null;
  sampleLocation?: string | null;
  malignant?: boolean | null;
  receiveDate?: string | null;
  reportDate?: string | null;
  referralSource?: string | null;
  paymentStatus?: string | null;
  doctorName?: string | null;
  examinationType?: string | null;
  diagnosis?: string | null;
  makroskopis?: string | null;
  mikroskopis?: string | null;
  kesan?: string | null;
  saran?: string | null;
  catatan?: string | null;
  topografi?: string | null;
  morfologi?: string | null;
  selectedTemplates?: string | null;
  createdAt?: string;
}

/** Aset tanda tangan elektronik (QR) untuk blok bawah laporan */
export interface PaQrAssets {
  /** Data URL QR penanggung jawab laboratorium */
  doctorDataUrl: string;
  /** Data URL QR ATLM / petugas laboratorium yang login */
  atlmDataUrl: string;
  /** Nama lengkap dan gelar penanggung jawab (tampil di bawah QR kiri) */
  doctorName: string;
  /** Nama lengkap dan gelar ATLM/petugas (tampil di bawah QR kanan) */
  atlmName: string;
  /** Baris atas kolom kanan: <Nama Pasien>, <tanggal cetak> */
  patientLine: string;
}

export interface PaReportOptions {
  /**
   * true  = cetak/PDF lengkap (Tempat Lahir, NIK, No. Telp, Lokasi Jaringan/Sampel, Ganas/Tidak Ganas ikut tampil)
   * false = cetak/PDF tanpa identitas tambahan
   */
  includeExtraIdentity?: boolean;
  /** Blok QR tanda tangan elektronik (2 QR) — bila null/undefined blok QR dilewati */
  qr?: PaQrAssets | null;
}

/** Isi teks QR ATLM/petugas lab (format tanda tangan elektronik RSUD) */
export function buildAtlmQrText(o: {
  patientName: string;
  hospitalName: string;
  atlmName: string;
  noRm?: string | null;
  printedAt?: Date;
}): string {
  const stamp = o.printedAt ? format(o.printedAt, "dd-MM-yyyy HH:mm:ss") : format(new Date(), "dd-MM-yyyy HH:mm:ss");
  return [
    `Hasil pasien ini (${o.patientName || "-"}), Dikeluarkan di ${o.hospitalName || "-"}`,
    `Ditandatangani secara elektronik oleh ${o.atlmName || "-"}`,
    o.noRm ? String(o.noRm) : "-",
    stamp,
  ].join("\n");
}

/** Isi teks QR dokter penanggung jawab laboratorium */
export function buildDoctorQrText(o: {
  patientName: string;
  hospitalName: string;
  doctorName: string;
  noRm?: string | null;
  printedAt?: Date;
}): string {
  const stamp = o.printedAt ? format(o.printedAt, "dd-MM-yyyy HH:mm:ss") : format(new Date(), "dd-MM-yyyy HH:mm:ss");
  return [
    `Hasil pasien ini (${o.patientName || "-"}), Dikeluarkan di ${o.hospitalName || "-"}`,
    `Ditandatangani dan diverifikasi secara elektronik oleh ${o.doctorName || "-"}`,
    o.noRm ? String(o.noRm) : "-",
    stamp,
  ].join("\n");
}

// Template laporan PA — urutan ceklis mengikuti screenshot "Pilih Template"
export const PA_TEMPLATES = [
  { key: "makroskopis", label: "Makroskopis", placeholder: "Deskripsi makroskopis..." },
  { key: "mikroskopis", label: "Mikroskopis", placeholder: "Deskripsi Mikroskopis..." },
  { key: "kesan", label: "Kesan", placeholder: "Deskripsi kesimpulan..." },
  { key: "saran", label: "Saran", placeholder: "Saran/Rekomendasi..." },
  { key: "catatan", label: "Catatan", placeholder: "Catatan tambahan..." },
  { key: "topografi", label: "Topografi", placeholder: "Topografi (kode ICD-O atau uraian bebas)..." },
  { key: "morfologi", label: "Morfologi", placeholder: "Morfologi (kode ICD-O atau uraian bebas)..." },
] as const;

export type PaTemplateKey = (typeof PA_TEMPLATES)[number]["key"];

// Urutan bagian pada dokumen cetak/PDF
const REPORT_ORDER: PaTemplateKey[] = [
  "makroskopis",
  "mikroskopis",
  "topografi",
  "morfologi",
  "kesan",
  "saran",
  "catatan",
];

const esc = (v: unknown) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const dash = (v?: string | null) => {
  const s = String(v ?? "").trim();
  return s ? esc(s) : "-";
};

function fmtShort(v?: string | null): string {
  const s = String(v ?? "").trim();
  if (!s) return "-";
  const d = new Date(s);
  if (isNaN(d.getTime())) return esc(s);
  return format(d, "dd/MM/yyyy");
}

function genderLabel(v?: string | null): string {
  if (v === "male") return "Laki-laki";
  if (v === "female") return "Perempuan";
  return "-";
}

function malignantLabel(v?: boolean | null): string {
  if (v === true) return "Ganas";
  if (v === false) return "Tidak Ganas";
  return "-";
}

const PB_AVOID = "page-break-inside:avoid; break-inside:avoid;";

function kopHtml(lh: PaLetterhead | null): string {
  const logoImg = (src: string | null | undefined, right?: boolean) =>
    src
      ? `<img src="${esc(src)}" alt="Logo" style="max-height:105px; max-width:112px; object-fit:contain;${right ? " margin-left:auto;" : ""}" />`
      : "";
  const contact = [
    lh?.hospitalEmail ? `Email: ${esc(lh.hospitalEmail)}` : "",
    lh?.hospitalPhone ? `Telp: ${esc(lh.hospitalPhone)}` : "",
  ]
    .filter(Boolean)
    .join(" | ");

  return `<div data-block style="${PB_AVOID} padding-bottom:12px;">
    <table style="width:100%; border-collapse:collapse;">
      <tbody><tr>
        <td style="width:120px; vertical-align:middle;">${logoImg(lh?.logoLeft)}</td>
        <td style="text-align:center; vertical-align:middle; padding:0 10px;">
          ${lh?.pemda ? `<div style="font-size:13px; font-weight:600; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:3px;">${esc(lh.pemda)}</div>` : ""}
          <div style="font-size:20px; font-weight:bold; text-transform:uppercase; letter-spacing:1px; margin-bottom:4px;">${esc(lh?.hospitalName || "LABORATORIUM PATOLOGI ANATOMI")}</div>
          ${lh?.hospitalAddress ? `<div style="font-size:10.5px; color:#333; margin-bottom:2px;">${esc(lh.hospitalAddress)}</div>` : ""}
          ${contact ? `<div style="font-size:10.5px; color:#333;">${contact}</div>` : ""}
        </td>
        <td style="width:120px; vertical-align:middle; text-align:right;">${logoImg(lh?.logoRight, true)}</td>
      </tr></tbody>
    </table>
    <div style="border-bottom:3px double #333; margin-top:8px;"></div>
  </div>`;
}

function titleHtml(): string {
  return `<div data-block style="${PB_AVOID} padding-bottom:6px; text-align:center;">
    <div style="font-size:16px; font-weight:bold; text-decoration:underline; letter-spacing:1px;">HASIL PEMERIKSAAN PATOLOGI ANATOMI</div>
  </div>`;
}

function identityHtml(p: PaReportData, includeExtra: boolean): string {
  const tdL = "font-size:12px; padding:3px 0; vertical-align:top; width:150px; white-space:nowrap;";
  const tdC = "font-size:12px; padding:3px 0; vertical-align:top; width:10px;";
  const tdV = "font-size:12px; padding:3px 28px 3px 0; vertical-align:top;";
  const row = (l1: string, v1: string, l2: string, v2: string) => `
    <tr>
      <td style="${tdL}">${l1}</td><td style="${tdC}">:</td><td style="${tdV}">${v1}</td>
      ${l2 ? `<td style="${tdL}">${l2}</td><td style="${tdC}">:</td><td style="${tdV}">${v2}</td>` : "<td style=\"width:150px;\"></td><td></td><td></td>"}
    </tr>`;

  // No. PA diletakkan tepat di bawah No. RM
  const rows = [
    row("No. RM", dash(p.noRm), "Tgl Lahir / Umur", `${fmtShort(p.dateOfBirth)} / ${dash(p.age)}`),
    row("No. PA", dash(p.noPa), "", ""),
    row("Nama Pasien", `<b>${dash(p.name)}</b>`, "Jenis Kelamin", genderLabel(p.gender)),
    ...(includeExtra ? [row("Tempat Lahir", dash(p.birthPlace), "NIK", dash(p.nik))] : []),
    row("Asal Ruangan", dash(p.asalRuangan), "Asal Pasien (Rujukan)", dash(p.referralSource)),
    ...(includeExtra ? [row("No. Telepon", dash(p.phone), "Alamat", dash(p.address))] : [row("Alamat", dash(p.address), "", "")]),
    ...(includeExtra ? [row("Lokasi Jaringan/Sampel", dash(p.sampleLocation), "Sifat Tumor", malignantLabel(p.malignant))] : []),
    row("Tgl Terima Specimen", fmtShort(p.receiveDate), "Tgl Jawab Hasil", fmtShort(p.reportDate)),
    row("Status Pembayaran", dash(p.paymentStatus), "Dokter Pengirim", dash(p.doctorName)),
    row("Jenis Pemeriksaan", dash(p.examinationType), "", ""),
  ].join("");

  const diagRow = p.diagnosis && p.diagnosis.trim()
    ? `<tr>
        <td style="${tdL}">Diagnosis / Klinis</td><td style="${tdC}">:</td>
        <td colspan="4" style="${tdV} padding-right:0; font-style:italic;">${esc(p.diagnosis.trim())}</td>
      </tr>`
    : "";

  return `<div data-block style="${PB_AVOID} padding-top:8px; padding-bottom:12px;">
    <table style="width:100%; border-collapse:collapse;">${rows}${diagRow}</table>
    <div style="border-bottom:1px solid #94a3b8; margin-top:8px;"></div>
  </div>`;
}

function sectionBlocksHtml(key: PaTemplateKey, label: string, content: string): string {
  const paras = String(content ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (paras.length === 0) return "";

  const pStyle =
    "margin:0; font-size:12.5px; line-height:1.6; text-align:justify; white-space:pre-wrap; overflow-wrap:break-word; word-break:break-word; color:#111;";
  const header = `<div style="font-size:13px; font-weight:bold; text-transform:uppercase; letter-spacing:0.5px; border-bottom:1.5px solid #333; padding-bottom:3px; margin-bottom:6px;">${esc(label)}</div>`;

  let html = `<div data-block style="${PB_AVOID} padding-bottom:8px;">${header}<p style="${pStyle}">${esc(paras[0])}</p></div>`;
  for (let i = 1; i < paras.length; i++) {
    html += `<div data-block style="${PB_AVOID} padding-bottom:8px;"><p style="${pStyle}">${esc(paras[i])}</p></div>`;
  }
  return html;
}

function qrSignatureHtml(qr: PaQrAssets | null | undefined): string {
  if (!qr) {
    // Fallback: tanda tangan sederhana tanpa QR (bila aset QR belum siap)
    return `<div data-block style="${PB_AVOID} padding-top:30px; display:flex; justify-content:flex-end;">
      <div style="text-align:center; width:260px;">
        <div style="font-size:12px;">${format(new Date(), "dd MMMM yyyy", { locale: idLocale })}</div>
        <div style="font-size:12px; margin-bottom:58px;">Penanggung Jawab,</div>
        <div style="border-top:1px solid #000; padding-top:4px; font-size:12px; font-weight:600;"></div>
      </div>
    </div>`;
  }

  const qrImg = (dataUrl: string) =>
    dataUrl
      ? `<img src="${dataUrl}" alt="QR Tanda Tangan Elektronik" style="width:96px; height:96px; object-fit:contain; margin-top:10px;" />`
      : `<div style="width:96px; height:96px; margin-top:10px;"></div>`;

  return `<div data-block style="${PB_AVOID} padding-top:26px;">
    <table style="width:100%; border-collapse:collapse;">
      <tbody><tr>
        <td style="width:50%; text-align:center; vertical-align:top; padding:0 8px;">
          <div style="font-size:12px; font-weight:600;">Penanggung Jawab</div>
          ${qrImg(qr.doctorDataUrl)}
          <div style="font-size:12px; font-weight:600; margin-top:6px; line-height:1.4;">${esc(qr.doctorName || "-")}</div>
        </td>
        <td style="width:50%; text-align:center; vertical-align:top; padding:0 8px;">
          <div style="font-size:12px;">${esc(qr.patientLine)}</div>
          <div style="font-size:12px; font-weight:600;">Petugas Laboratorium</div>
          ${qrImg(qr.atlmDataUrl)}
          <div style="font-size:12px; font-weight:600; margin-top:6px; line-height:1.4;">${esc(qr.atlmName || "-")}</div>
        </td>
      </tr></tbody>
    </table>
  </div>`;
}

function footerHtml(lh: PaLetterhead | null): string {
  const parts = [
    `Dicetak pada: ${format(new Date(), "dd/MM/yyyy HH:mm:ss")}`,
    lh?.hospitalName?.trim() ? esc(lh.hospitalName.trim()) : "",
    "Sistem Informasi Laboratorium Klinik (LIS)",
  ].filter(Boolean);
  return `<div data-block style="padding-top:20px;">
    <div style="border-top:1px solid #cbd5e1; padding-top:6px; font-size:9px; color:#64748b;">
      ${parts.join(" &nbsp;•&nbsp; ")}
    </div>
  </div>`;
}

/** Susun isi dokumen (blok-blok ber-data-block, gaya inline agar identik saat cetak & PDF) */
export function buildPaReportBodyHtml(p: PaReportData, lh: PaLetterhead | null, opts?: PaReportOptions): string {
  const data = p as unknown as Record<string, unknown>;
  const parts: string[] = [kopHtml(lh), titleHtml(), identityHtml(p, opts?.includeExtraIdentity === true)];

  for (const key of REPORT_ORDER) {
    const tpl = PA_TEMPLATES.find((t) => t.key === key);
    if (!tpl) continue;
    const content = String(data[key] ?? "");
    if (content.trim()) {
      parts.push(sectionBlocksHtml(key, tpl.label, content));
    }
  }

  parts.push(qrSignatureHtml(opts?.qr), footerHtml(lh));
  return parts.join("");
}

/** Dokumen lengkap untuk jendela cetak (A4, margin aman, auto-print) */
export function buildPaPrintHtml(p: PaReportData, lh: PaLetterhead | null, opts?: PaReportOptions): string {
  const body = buildPaReportBodyHtml(p, lh, opts);
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>Hasil PA ${esc(p.noPa || p.name)}</title>
<style>
  @page { size: A4 portrait; margin: 14mm 12mm; }
  html, body { margin: 0; padding: 0; background: #ffffff; }
  body { font-family: Arial, Helvetica, sans-serif; color: #000; }
  * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  [data-block] { page-break-inside: avoid; break-inside: avoid; }
  table { border-collapse: collapse; }
</style>
</head>
<body>
${body}
<script>
  window.onload = function () {
    setTimeout(function () { window.focus(); window.print(); }, 350);
  };
<\/script>
</body>
</html>`;
}

/** Cetak via jendela baru; fallback iframe tersembunyi bila popup diblokir */
export function printPaReport(p: PaReportData, lh: PaLetterhead | null, opts?: PaReportOptions): boolean {
  const html = buildPaPrintHtml(p, lh, opts);
  try {
    const w = window.open("", "_blank");
    if (w) {
      w.document.open();
      w.document.write(html);
      w.document.close();
      return true;
    }
  } catch {
    /* popup gagal, lanjut ke fallback */
  }
  try {
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed; right:0; bottom:0; width:1px; height:1px; border:0; visibility:hidden;";
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    if (!doc) throw new Error("iframe kosong");
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      if (frame.parentNode) frame.parentNode.removeChild(frame);
    }, 60_000);
    return true;
  } catch {
    return false;
  }
}

/** Unduh PDF: paginasi per blok (kop, identitas, tiap paragraf laporan) agar tidak ada bagian terpotong */
export async function exportPaReportPdf(
  p: PaReportData,
  lh: PaLetterhead | null,
  filename: string,
  opts?: PaReportOptions
): Promise<void> {
  const [{ toPng }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);

  const PAGE_W = 794; // 210mm @96dpi
  const PAGE_H = 1123; // 297mm @96dpi
  const M = 42; // margin ±11mm

  const holder = document.createElement("div");
  holder.setAttribute("aria-hidden", "true");
  holder.style.cssText = `position:fixed; left:-20000px; top:0; width:${PAGE_W}px; background:#ffffff; z-index:-1;`;
  const inner = document.createElement("div");
  inner.style.cssText = `width:${PAGE_W}px; box-sizing:border-box; padding:${M}px; background:#ffffff; font-family:Arial, Helvetica, sans-serif; color:#000;`;
  inner.innerHTML = buildPaReportBodyHtml(p, lh, opts);
  holder.appendChild(inner);
  document.body.appendChild(holder);

  try {
    const pdf = new jsPDF({ unit: "px", format: [PAGE_W, PAGE_H], orientation: "portrait", compress: true });
    const CW = PAGE_W - 2 * M;
    const CH = PAGE_H - 2 * M;
    const blocks = Array.from(inner.querySelectorAll("[data-block]")) as HTMLElement[];
    let y = M;

    for (const b of blocks) {
      if (b.offsetHeight < 2) continue;
      const dataUrl = await toPng(b, { pixelRatio: 2, backgroundColor: "#ffffff", skipFonts: true });
      const img = new Image();
      img.src = dataUrl;
      await new Promise<void>((resolve) => {
        img.onload = () => resolve();
        img.onerror = () => resolve();
      });
      if (!img.naturalWidth) continue;

      const w = CW;
      const h = img.naturalHeight * (w / img.naturalWidth);
      const remaining = PAGE_H - M - y;

      if (h <= remaining) {
        pdf.addImage(dataUrl, "PNG", M, y, w, h);
        y += h;
      } else if (h <= CH) {
        pdf.addPage();
        y = M;
        pdf.addImage(dataUrl, "PNG", M, y, w, h);
        y += h;
      } else {
        const slices = Math.ceil(h / CH);
        for (let s = 0; s < slices; s++) {
          if (s > 0) pdf.addPage();
          pdf.addImage(dataUrl, "PNG", M, M - s * CH, w, h);
        }
        y = M + (h - (slices - 1) * CH);
      }
    }

    const total = pdf.getNumberOfPages();
    for (let i = 1; i <= total; i++) {
      pdf.setPage(i);
      pdf.setFontSize(8);
      pdf.setTextColor(130, 130, 130);
      pdf.text(`Halaman ${i} dari ${total}`, PAGE_W - M, PAGE_H - 10, { align: "right" });
    }
    pdf.save(filename);
  } finally {
    if (holder.parentNode) holder.parentNode.removeChild(holder);
  }
}
