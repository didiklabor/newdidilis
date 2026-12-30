import {
  pgTable,
  serial,
  varchar,
  text,
  timestamp,
  integer,
  numeric,
  boolean,
  pgEnum,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// Enums
export const userRoleEnum = pgEnum("user_role", [
  "superadmin",
  "admin",
  "doctor",
  "analyst",
  "receptionist",
]);

export const genderEnum = pgEnum("gender", ["male", "female"]);

export const orderStatusEnum = pgEnum("order_status", [
  "registered",
  "sample_collected",
  "in_progress",
  "completed",
  "validated",
  "reported",
]);

export const sampleTypeEnum = pgEnum("sample_type", [
  "blood",
  "urine",
  "serum",
  "plasma",
  "csf",
  "stool",
  "swab",
  "other",
]);

export const resultStatusEnum = pgEnum("result_status", [
  "pending",
  "entered",
  "validated",
  "abnormal",
]);

// Users table
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  username: varchar("username", { length: 100 }).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: userRoleEnum("role").notNull().default("analyst"),
  phone: varchar("phone", { length: 50 }),
  active: boolean("active").notNull().default(true),
  approved: boolean("approved").notNull().default(true),
  tenantId: integer("tenant_id"),
  parentId: integer("parent_id"),
  masaAktif: varchar("masa_aktif", { length: 10 }),
  imgAccess: boolean("img_access").notNull().default(false),
  // Hak akses Import Data pasien (tombol Import pada menu Daftar Pasien PA) —
  // diberikan oleh superadmin melalui menu Users; superadmin selalu memiliki akses
  importAccess: boolean("import_access").notNull().default(false),
  // Nama lengkap beserta gelar (cth: Ana Nurjanah, S.Tr.Kes) — dipakai untuk tanda tangan elektronik QR
  fullNameTitle: varchar("full_name_title", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Patients table
export const patients = pgTable(
  "patients",
  {
  id: serial("id").primaryKey(),
  medicalRecordNo: varchar("medical_record_no", { length: 50 })
    .notNull()
    .unique(),
  noLab: varchar("no_lab", { length: 50 }),
  noPermintaan: varchar("no_permintaan", { length: 50 }),
  name: varchar("name", { length: 255 }).notNull(),
  gender: genderEnum("gender").notNull(),
  dateOfBirth: varchar("date_of_birth", { length: 10 }).notNull(),
  age: varchar("age", { length: 50 }),
  phone: varchar("phone", { length: 50 }),
  email: varchar("email", { length: 255 }),
  address: text("address"),
  bloodType: varchar("blood_type", { length: 5 }),
  insuranceNo: varchar("insurance_no", { length: 100 }),
  paymentStatus: varchar("payment_status", { length: 100 }).default("UMUM"),
  doctorId: integer("doctor_id").references(() => doctors.id),
  room: varchar("room", { length: 100 }),
  diagnosis: text("diagnosis"),
  // Multi-tenant: owner account (tenant root user id)
  tenantId: integer("tenant_id"),
  createdBy: integer("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
},
  (table) => [
    index("idx_patients_doctor_id").on(table.doctorId),
    index("idx_patients_created_by").on(table.createdBy),
    index("idx_patients_created_at").on(table.createdAt),
    index("idx_patients_no_lab").on(table.noLab),
    index("idx_patients_no_permintaan").on(table.noPermintaan),
    index("idx_patients_tenant_id").on(table.tenantId),
  ]
);

// Doctors (referring physicians)
export const doctors = pgTable(
  "doctors",
  {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  specialization: varchar("specialization", { length: 255 }),
  phone: varchar("phone", { length: 50 }),
  email: varchar("email", { length: 255 }),
  hospital: varchar("hospital", { length: 255 }),
  licenseNo: varchar("license_no", { length: 100 }),
  active: boolean("active").notNull().default(true),
  // Multi-tenant: owner account (tenant root user id)
  tenantId: integer("tenant_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
},
  (table) => [index("idx_doctors_tenant_id").on(table.tenantId)]
);

// Poli master data (poliklinik / ruangan pelayanan)
export const polis = pgTable(
  "polis",
  {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  active: boolean("active").notNull().default(true),
  tenantId: integer("tenant_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
},
  (table) => [index("idx_polis_tenant_id").on(table.tenantId)]
);

// Status pembayaran master data
export const paymentStatuses = pgTable(
  "payment_statuses",
  {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  active: boolean("active").notNull().default(true),
  tenantId: integer("tenant_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
},
  (table) => [index("idx_payment_statuses_tenant_id").on(table.tenantId)]
);

// Pasien Patologi Anatomik (PA)
export const paPatients = pgTable(
  "pa_patients",
  {
  id: serial("id").primaryKey(),
  noRm: varchar("no_rm", { length: 50 }),
  noPa: varchar("no_pa", { length: 50 }),
  name: varchar("name", { length: 255 }).notNull(),
  dateOfBirth: varchar("date_of_birth", { length: 10 }),
  age: varchar("age", { length: 50 }),
  gender: varchar("gender", { length: 20 }),
  address: text("address"),
  asalRuangan: varchar("asal_ruangan", { length: 255 }),
  birthPlace: varchar("birth_place", { length: 255 }),
  nik: varchar("nik", { length: 30 }),
  phone: varchar("phone", { length: 50 }),
  sampleLocation: varchar("sample_location", { length: 255 }),
  malignant: boolean("malignant"),
  receiveDate: varchar("receive_date", { length: 10 }),
  reportDate: varchar("report_date", { length: 10 }),
  referralSource: varchar("referral_source", { length: 255 }),
  paymentStatus: varchar("payment_status", { length: 255 }),
  doctorId: integer("doctor_id"),
  doctorName: varchar("doctor_name", { length: 255 }),
  examinationType: varchar("examination_type", { length: 255 }),
  diagnosis: text("diagnosis"),
  // Laporan PA — teks bebas (tampil sesuai ceklis "Pilih Template")
  makroskopis: text("makroskopis"),
  mikroskopis: text("mikroskopis"),
  kesan: text("kesan"),
  saran: text("saran"),
  catatan: text("catatan"),
  topografi: text("topografi"),
  morfologi: text("morfologi"),
  selectedTemplates: text("selected_templates"),
  tenantId: integer("tenant_id"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
},
  (table) => [
    index("idx_pa_patients_tenant_id").on(table.tenantId),
    index("idx_pa_patients_no_pa").on(table.noPa),
    index("idx_pa_patients_no_rm").on(table.noRm),
    index("idx_pa_patients_created_at").on(table.createdAt),
  ]
);

// Test categories
export const testCategories = pgTable(
  "test_categories",
  {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  sortOrder: integer("sort_order").default(0),
  // Multi-tenant: owner account (tenant root user id)
  tenantId: integer("tenant_id"),
},
  (table) => [index("idx_test_categories_tenant_id").on(table.tenantId)]
);

// Test catalog (master list of available tests)
export const testCatalog = pgTable(
  "test_catalog",
  {
  id: serial("id").primaryKey(),
  code: varchar("code", { length: 50 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  categoryId: integer("category_id").references(() => testCategories.id),
  sampleType: sampleTypeEnum("sample_type").notNull().default("blood"),
  unit: varchar("unit", { length: 50 }),
  referenceMin: numeric("reference_min"),
  referenceMax: numeric("reference_max"),
  referenceText: text("reference_text"),
  // Nilai kritis — hasil di luar batas ini ditandai "↑↑ krit" (merah) pada menu Input
  // dan wajib dilaporkan pada "Laporan Nilai Kritis"
  criticalMin: numeric("critical_min"),
  criticalMax: numeric("critical_max"),
  // Target TAT nilai kritis (menit) — diinput pada form Tambah Pemeriksaan Baru
  criticalTatMinutes: integer("critical_tat_minutes"),
  price: numeric("price", { precision: 12, scale: 2 }).default("0"),
  turnaroundHours: integer("turnaround_hours").default(24),
  // Authoritative TAT in minutes (supports values below 60 minutes)
  turnaroundMinutes: integer("turnaround_minutes"),
  active: boolean("active").notNull().default(true),
  // Multi-tenant: owner account (tenant root user id)
  tenantId: integer("tenant_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
},
  (table) => [
    index("idx_test_catalog_category_id").on(table.categoryId),
    index("idx_test_catalog_tenant_id").on(table.tenantId),
    uniqueIndex("idx_test_catalog_tenant_code").on(table.tenantId, table.code),
  ]
);

// Lab orders
export const labOrders = pgTable(
  "lab_orders",
  {
  id: serial("id").primaryKey(),
  orderNo: varchar("order_no", { length: 50 }).notNull().unique(),
  noPermintaan: varchar("no_permintaan", { length: 50 }),
  noLab: varchar("no_lab", { length: 50 }),
  patientId: integer("patient_id")
    .references(() => patients.id)
    .notNull(),
  doctorId: integer("doctor_id").references(() => doctors.id),
  room: varchar("room", { length: 100 }),
  age: varchar("age", { length: 50 }),
  status: orderStatusEnum("status").notNull().default("registered"),
  priority: varchar("priority", { length: 20 }).notNull().default("normal"),
  clinicalNotes: text("clinical_notes"),
  diagnosis: varchar("diagnosis", { length: 500 }),
  totalPrice: numeric("total_price", { precision: 12, scale: 2 }).default("0"),
  requestDate: timestamp("request_date").defaultNow(),
  resultDate: timestamp("result_date"),
  collectedAt: timestamp("collected_at"),
  completedAt: timestamp("completed_at"),
  validatedAt: timestamp("validated_at"),
  validatedBy: integer("validated_by").references(() => users.id),
  createdBy: integer("created_by").references(() => users.id),
  // Dicatat otomatis saat tombol Cetak/Simpan PDF pertama kali diklik pada menu Cetak Hasil
  // (dasar perhitungan TAT: dari input hasil sampai klik cetak)
  printedAt: timestamp("printed_at"),
  // Multi-tenant: owner account (tenant root user id)
  tenantId: integer("tenant_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
},
  (table) => [
    index("idx_lab_orders_patient_id").on(table.patientId),
    index("idx_lab_orders_doctor_id").on(table.doctorId),
    index("idx_lab_orders_created_by").on(table.createdBy),
    index("idx_lab_orders_validated_by").on(table.validatedBy),
    index("idx_lab_orders_status").on(table.status),
    index("idx_lab_orders_created_at").on(table.createdAt),
    index("idx_lab_orders_request_date").on(table.requestDate),
    index("idx_lab_orders_no_lab").on(table.noLab),
    index("idx_lab_orders_no_permintaan").on(table.noPermintaan),
    index("idx_lab_orders_tenant_id").on(table.tenantId),
  ]
);

// Order items (tests within an order)
export const orderItems = pgTable(
  "order_items",
  {
  id: serial("id").primaryKey(),
  orderId: integer("order_id")
    .references(() => labOrders.id, { onDelete: "cascade" })
    .notNull(),
  testId: integer("test_id")
    .references(() => testCatalog.id)
    .notNull(),
  result: varchar("result", { length: 500 }),
  resultNumeric: numeric("result_numeric"),
  resultStatus: resultStatusEnum("result_status")
    .notNull()
    .default("pending"),
  unit: varchar("unit", { length: 50 }),
  referenceMin: numeric("reference_min"),
  referenceMax: numeric("reference_max"),
  referenceText: text("reference_text"),
  flag: varchar("flag", { length: 10 }),
  notes: text("notes"),
  enteredBy: integer("entered_by").references(() => users.id),
  enteredAt: timestamp("entered_at"),
  validatedBy: integer("validated_by").references(() => users.id),
  validatedAt: timestamp("validated_at"),
},
  (table) => [
    index("idx_order_items_order_id").on(table.orderId),
    index("idx_order_items_test_id").on(table.testId),
    index("idx_order_items_result_status").on(table.resultStatus),
    index("idx_order_items_entered_by").on(table.enteredBy),
    index("idx_order_items_validated_by").on(table.validatedBy),
  ]
);

// Audit log
export const auditLog = pgTable(
  "audit_log",
  {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id),
  action: varchar("action", { length: 100 }).notNull(),
  entity: varchar("entity", { length: 100 }).notNull(),
  entityId: integer("entity_id"),
  details: text("details"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
},
  (table) => [index("idx_audit_log_user_id").on(table.userId)]
);

// Test Packages (Paket Pemeriksaan)
export const testPackages = pgTable(
  "test_packages",
  {
  id: serial("id").primaryKey(),
  code: varchar("code", { length: 50 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  price: numeric("price", { precision: 12, scale: 2 }).default("0"),
  active: boolean("active").notNull().default(true),
  // Multi-tenant: owner account (tenant root user id)
  tenantId: integer("tenant_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
},
  (table) => [
    index("idx_test_packages_tenant_id").on(table.tenantId),
    uniqueIndex("idx_test_packages_tenant_code").on(table.tenantId, table.code),
  ]
);

export const testPackageItems = pgTable(
  "test_package_items",
  {
  id: serial("id").primaryKey(),
  packageId: integer("package_id").references(() => testPackages.id, { onDelete: "cascade" }).notNull(),
  testId: integer("test_id").references(() => testCatalog.id).notNull(),
},
  (table) => [
    index("idx_test_package_items_package_id").on(table.packageId),
    index("idx_test_package_items_test_id").on(table.testId),
  ]
);

// Pengaturan aplikasi (superadmin): dokter penanggung jawab, auto logout, tampilan sidebar
export const appSettings = pgTable("app_settings", {
  id: serial("id").primaryKey(),
  dokterPjKlinik: varchar("dokter_pj_klinik", { length: 255 }),
  dokterPjPa: varchar("dokter_pj_pa", { length: 255 }),
  // Auto logout setelah tidak ada aktivitas (menit); 0/null = nonaktif
  autoLogoutMinutes: integer("auto_logout_minutes"),
  // Warna sidebar (hex, cth: #1e3a8a); null = default gradien biru
  sidebarColor: varchar("sidebar_color", { length: 20 }),
  // Ukuran font sidebar (px); null = default
  sidebarFontSize: integer("sidebar_font_size"),
  // Ketebalan font sidebar: normal | medium | semibold | bold
  sidebarFontWeight: varchar("sidebar_font_weight", { length: 20 }),
  // Alamat surat — tampil pada baris "<alamat surat>, <tanggal>" di blok tanda tangan
  // hasil cetak/PDF laboratorium (menggantikan nama pasien)
  alamatSurat: varchar("alamat_surat", { length: 255 }),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Laporan Nilai Kritis — diisi otomatis muncul pada menu Input Hasil ketika
// nilai parameter berada di luar batas nilai kritis (katalog tes).
// jam_lapor dicatat otomatis oleh sistem saat user klik tombol Simpan.
export const criticalValueReports = pgTable(
  "critical_value_reports",
  {
  id: serial("id").primaryKey(),
  orderId: integer("order_id"),
  orderNo: varchar("order_no", { length: 50 }),
  noLab: varchar("no_lab", { length: 50 }),
  patientId: integer("patient_id"),
  patientName: varchar("patient_name", { length: 255 }),
  patientMrn: varchar("patient_mrn", { length: 50 }),
  // Parameter pemeriksaan yang bernilai kritis (otomatis dari sistem)
  parameter: varchar("parameter", { length: 255 }).notNull(),
  // Nilai kritis yang diisi/dikonfirmasi user
  nilai: varchar("nilai", { length: 100 }).notNull(),
  satuan: varchar("satuan", { length: 50 }),
  // tinggi (di atas nilai kritis maksimum) | rendah (di bawah nilai kritis minimum)
  jenis: varchar("jenis", { length: 20 }),
  pelapor: varchar("pelapor", { length: 255 }).notNull(),
  penerima: varchar("penerima", { length: 255 }).notNull(),
  // Otomatis oleh sistem, dicatat saat tombol Simpan diklik
  jamLapor: timestamp("jam_lapor").defaultNow().notNull(),
  tenantId: integer("tenant_id"),
  reportedBy: integer("reported_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
},
  (table) => [
    index("idx_critical_reports_tenant_id").on(table.tenantId),
    index("idx_critical_reports_order_id").on(table.orderId),
  ]
);

// Letterhead settings (Kop Surat) — per tenant
export const letterheadSettings = pgTable(
  "letterhead_settings",
  {
  id: serial("id").primaryKey(),
  pemda: varchar("pemda", { length: 255 }),
  hospitalName: varchar("hospital_name", { length: 255 }),
  hospitalAddress: text("hospital_address"),
  hospitalEmail: varchar("hospital_email", { length: 255 }),
  hospitalPhone: varchar("hospital_phone", { length: 100 }),
  // Alamat surat per-tenant (diinput pada menu Kop Surat) — tampil pada baris
  // "<alamat surat>, <tanggal>" di atas tulisan "Petugas Laboratorium" hasil cetak/PDF
  alamatSurat: varchar("alamat_surat", { length: 255 }),
  logoLeft: text("logo_left"),
  logoRight: text("logo_right"),
  // Multi-tenant: owner account (tenant root user id)
  tenantId: integer("tenant_id"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
},
  (table) => [index("idx_letterhead_settings_tenant_id").on(table.tenantId)]
);
