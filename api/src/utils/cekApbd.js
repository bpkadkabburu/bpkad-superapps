// Katalog checklist "Cek Kunci APBD": dana yang penggunaannya sudah ditentukan
// (DAK, DAU SG, Dana Desa) dan kewajiban daerah (ADD, bagi hasil ke desa,
// earmark pajak/retribusi). Tiap item dicocokkan ke baris anggaran_rekap, lalu
// totalnya dibandingkan dengan nilai acuan yang diinput manual (alokasi TKD /
// hitungan kewajiban — angkanya berubah-ubah, jadi tidak di-hardcode di sini).
//
// Pencocokan sumber dana sengaja lewat NAMA, bukan kode: SIPD menyimpan dua
// generasi kode untuk dana yang sama (mis. BOS Reguler = 2.2.01.09.002.00001
// dan 2.2.01.09.002.00026 "Dana BOSP-BOS Reguler"), dan penomorannya pernah
// berubah antar tahun (lihat catatan sumber dana 2024). Nama yang diawali
// "DAK Non Fisik" dsb. juga otomatis menolak "Sisa DAK ..." (SiLPA), yang
// memang bukan bagian dari alokasi tahun berjalan.
//
// Pencocokan rekening (DD/ADD/BHP/BHR) hanya memakai empat segmen pertama
// kode + nama rekening — empat segmen pertama aman lintas format 2025/2026
// (lihat utils/kodeRekening.js).

import { segmenKode } from './kodeRekening.js'

// aturan: 'sama' = terinput harus persis sama dengan acuan (dana transfer yang
// tidak boleh kurang/lebih); 'minimal' = terinput minimal sebesar acuan
// (kewajiban/earmark — boleh lebih).
export const GRUP = [
  { kunci: 'dak_nf', label: 'DAK Non Fisik', aturan: 'sama' },
  { kunci: 'dak_fisik', label: 'DAK Fisik', aturan: 'sama' },
  { kunci: 'dau_sg', label: 'DAU yang Ditentukan Penggunaannya', aturan: 'sama' },
  { kunci: 'dd', label: 'Dana Desa', aturan: 'sama' },
  { kunci: 'kewajiban', label: 'Kewajiban Daerah', aturan: 'minimal' },
]

const DAK_NF = /^DAK Non Fisik\b/i
const DAK_FISIK = /^DAK Fisik\b/i
const DAU_SG = /^DAU (yang Ditentukan|Tambahan)\b/i

const sd = (awal, nama) => ({ sd: { awal, nama } })
const rek = (objek, nama) => ({ rek: { objek, nama } })

function tigaKomponen(awal, dasar) {
  return [
    { kunci: 'reguler', label: 'Reguler', cocok: sd(awal, new RegExp(`${dasar} Reguler`, 'i')) },
    { kunci: 'kinerja', label: 'Kinerja', cocok: sd(awal, new RegExp(`${dasar} Kinerja`, 'i')) },
    { kunci: 'afirmasi', label: 'Afirmasi', cocok: sd(awal, new RegExp(`${dasar} Afirmasi`, 'i')) },
  ]
}

// Urutan di dalam satu grup penting: satu baris anggaran hanya masuk ke item
// PERTAMA yang cocok di grupnya (supaya tidak terhitung dobel dalam grup).
// Antar grup independen — mis. ADD yang didanai DAU SG Siltap Kades tetap
// terhitung di dua-duanya, karena itu dua pemeriksaan yang berbeda.
export const ITEM = [
  // ---- DAK Non Fisik ----
  { grup: 'dak_nf', kunci: 'tpg', label: 'TPG (Tunjangan Profesi Guru)', cocok: sd(DAK_NF, /Tunjangan Profesi Guru|\bTPG\b/i) },
  { grup: 'dak_nf', kunci: 'tkg', label: 'TKG (Tunjangan Khusus Guru)', cocok: sd(DAK_NF, /Tunjangan Khusus Guru|\bTKG\b/i) },
  { grup: 'dak_nf', kunci: 'tamsil', label: 'Tamsil (Tambahan Penghasilan Guru)', cocok: sd(DAK_NF, /Tambahan Penghasilan Guru|Tamsil/i) },
  { grup: 'dak_nf', kunci: 'bos_reguler', label: 'BOS Reguler', cocok: sd(DAK_NF, /BOS Reguler/i) },
  { grup: 'dak_nf', kunci: 'bos_afirmasi', label: 'BOS Afirmasi', cocok: sd(DAK_NF, /BOS Afirmasi/i) },
  { grup: 'dak_nf', kunci: 'bos_kinerja', label: 'BOS Kinerja', cocok: sd(DAK_NF, /BOS Kinerja/i) },
  {
    grup: 'dak_nf', kunci: 'bop_paud', label: 'BOP PAUD', cocok: sd(DAK_NF, /BOP PAUD/i),
    komponen: tigaKomponen(DAK_NF, 'PAUD'),
  },
  {
    grup: 'dak_nf', kunci: 'bop_kesetaraan', label: 'BOP Kesetaraan', cocok: sd(DAK_NF, /Kesetaraan/i),
    komponen: tigaKomponen(DAK_NF, 'Kesetaraan'),
  },
  { grup: 'dak_nf', kunci: 'bok_puskesmas', label: 'BOK Puskesmas', cocok: sd(DAK_NF, /BOK Puskesmas/i) },
  { grup: 'dak_nf', kunci: 'bok_kab', label: 'BOK Dinas Kab/Kota', cocok: sd(DAK_NF, /BOK Kabupaten/i) },
  { grup: 'dak_nf', kunci: 'bok_prov', label: 'BOK Dinas Provinsi', cocok: sd(DAK_NF, /BOK Provinsi/i) },
  { grup: 'dak_nf', kunci: 'bok_tunsus', label: 'BOK Tunjangan Khusus (Dokter Spesialis DTPK)', cocok: sd(DAK_NF, /Tunjangan Khusus Bagi Dokter/i) },
  { grup: 'dak_nf', kunci: 'bok_pom', label: 'BOK Pengawasan Obat dan Makanan', cocok: sd(DAK_NF, /Pengawasan Obat dan Makanan/i) },
  { grup: 'dak_nf', kunci: 'bokb', label: 'BOKB (Bantuan Operasional KB)', cocok: sd(DAK_NF, /\bBOKB\b|Keluarga Berencana/i) },
  { grup: 'dak_nf', kunci: 'perpusda', label: 'BPP Perpusda', cocok: sd(DAK_NF, /Perpustakaan/i) },
  { grup: 'dak_nf', kunci: 'bop_museum', label: 'BOP Museum', cocok: sd(DAK_NF, /Museum$/i) },
  { grup: 'dak_nf', kunci: 'bop_taman_budaya', label: 'BOP Taman Budaya', cocok: sd(DAK_NF, /Taman Budaya$/i) },
  { grup: 'dak_nf', kunci: 'pppa', label: 'Pelayanan Perlindungan Perempuan dan Anak (PPPA)', cocok: sd(DAK_NF, /Perempuan dan Anak/i) },
  { grup: 'dak_nf', kunci: 'dkpp', label: 'Ketahanan Pangan dan Pertanian (DKPP)', cocok: sd(DAK_NF, /Ketahanan Pangan|Pertanian/i) },
  { grup: 'dak_nf', kunci: 'blps', label: 'Bantuan BLPS', cocok: sd(DAK_NF, /BLPS/i) },
  { grup: 'dak_nf', kunci: 'adminduk', label: 'Pelayanan Administrasi Kependudukan', cocok: sd(DAK_NF, /Administrasi Kependudukan/i) },
  { grup: 'dak_nf', kunci: 'pariwisata', label: 'Pelayanan Kepariwisataan', cocok: sd(DAK_NF, /Kepariwisataan/i) },
  { grup: 'dak_nf', kunci: 'ikm', label: 'Penguatan Kapasitas Sentra IKM', cocok: sd(DAK_NF, /\bIKM\b/i) },
  { grup: 'dak_nf', kunci: 'penanaman_modal', label: 'Fasilitasi Penanaman Modal', cocok: sd(DAK_NF, /Penanaman Modal/i) },
  { grup: 'dak_nf', kunci: 'pk2ukm', label: 'PK2UKM', cocok: sd(DAK_NF, /PK2U(KM|MK)/i) },

  // ---- DAK Fisik (per bidang; bidangnya berganti tiap tahun, sisanya jatuh ke "lainnya") ----
  { grup: 'dak_fisik', kunci: 'fisik_kesehatan', label: 'Bidang Kesehatan dan KB', cocok: sd(DAK_FISIK, /Bidang Kesehatan/i) },
  { grup: 'dak_fisik', kunci: 'fisik_air_minum', label: 'Bidang Air Minum', cocok: sd(DAK_FISIK, /Bidang Air Minum/i) },
  { grup: 'dak_fisik', kunci: 'fisik_sanitasi', label: 'Bidang Sanitasi', cocok: sd(DAK_FISIK, /Bidang Sanitasi/i) },
  { grup: 'dak_fisik', kunci: 'fisik_pendidikan', label: 'Bidang Pendidikan', cocok: sd(DAK_FISIK, /Bidang Pendidikan/i) },
  { grup: 'dak_fisik', kunci: 'fisik_jalan', label: 'Bidang Jalan', cocok: sd(DAK_FISIK, /Bidang Jalan/i) },
  { grup: 'dak_fisik', kunci: 'fisik_transportasi', label: 'Bidang Transportasi Perdesaan', cocok: sd(DAK_FISIK, /Bidang Transportasi/i) },
  { grup: 'dak_fisik', kunci: 'fisik_perumahan', label: 'Bidang Perumahan dan Permukiman', cocok: sd(DAK_FISIK, /Bidang Perumahan/i) },
  { grup: 'dak_fisik', kunci: 'fisik_irigasi', label: 'Bidang Irigasi', cocok: sd(DAK_FISIK, /Bidang Irigasi/i) },
  { grup: 'dak_fisik', kunci: 'fisik_lain', label: 'Bidang lainnya', cocok: sd(DAK_FISIK, /./) },

  // ---- DAU yang Ditentukan Penggunaannya ----
  { grup: 'dau_sg', kunci: 'dau_pendidikan', label: 'Bidang Pendidikan', cocok: sd(DAU_SG, /Pendidikan/i) },
  { grup: 'dau_sg', kunci: 'dau_kesehatan', label: 'Bidang Kesehatan', cocok: sd(DAU_SG, /Kesehatan/i) },
  { grup: 'dau_sg', kunci: 'dau_pu', label: 'Bidang Pekerjaan Umum', cocok: sd(DAU_SG, /Pekerjaan Umum/i) },
  { grup: 'dau_sg', kunci: 'dau_kelurahan', label: 'Pendanaan Kelurahan', cocok: sd(DAU_SG, /Kelurahan/i) },
  { grup: 'dau_sg', kunci: 'dau_pppk', label: 'Penggajian PPPK', cocok: sd(DAU_SG, /Perjanjian Kerja/i) },
  { grup: 'dau_sg', kunci: 'dau_siltap', label: 'Penyetaraan Siltap Kepala Desa dan Perangkat Desa', cocok: sd(DAU_SG, /Kepala Desa/i) },

  // ---- Dana Desa ----
  {
    grup: 'dd', kunci: 'dd', label: 'Dana Desa (Bantuan Keuangan Khusus ke Desa)',
    cocok: { ...rek('5.4.02.05', /bersumber dari Dana Desa/i), ...sd(/^Dana Desa$/i, /./) },
    // Belanja DD harus didanai sumber dana Dana Desa, bukan DAU dsb.
    harapSd: /^Dana Desa$/i,
  },

  // ---- Kewajiban daerah ----
  { grup: 'kewajiban', kunci: 'add', label: 'ADD (Alokasi Dana Desa)', cocok: rek('5.4.02.05', /Alokasi Dana Desa/i) },
  { grup: 'kewajiban', kunci: 'bhp', label: 'BHP (Bagi Hasil Pajak Daerah ke Desa)', cocok: rek('5.4.01.01', /Bagi Hasil Pajak/i) },
  { grup: 'kewajiban', kunci: 'bhr', label: 'BHR (Bagi Hasil Retribusi Daerah ke Desa)', cocok: rek('5.4.01.02', /Bagi Hasil Retribusi/i) },
  { grup: 'kewajiban', kunci: 'opsen_pkb', label: 'Opsen PKB', cocok: sd(/Opsen PKB|Opsen Pajak Kendaraan/i, /./) },
  { grup: 'kewajiban', kunci: 'pbjt_tl', label: 'PBJT Tenaga Listrik', cocok: sd(/^PBJT.*Tenaga Listrik/i, /./) },
  { grup: 'kewajiban', kunci: 'pajak_rokok', label: 'Pajak Rokok', cocok: sd(/Pajak Rokok/i, /./) },
  { grup: 'kewajiban', kunci: 'retribusi_puskesmas', label: 'Retribusi Pelayanan Kesehatan di Puskesmas', cocok: sd(/^Retribusi Pelayanan Kesehatan di Puskesmas/i, /./) },
  { grup: 'kewajiban', kunci: 'retribusi_rsud', label: 'Retribusi Pelayanan Kesehatan di RSUD', cocok: sd(/^Retribusi Pelayanan Kesehatan di Rumah Sakit/i, /./) },
]

// Sumber dana bebas (tidak di-earmark) yang tidak perlu dilaporkan sebagai
// "belum terpetakan" — kalau ikut, daftar itu tenggelam oleh ribuan baris DAU.
export const SD_BEBAS = /^Dana Alokasi Umum( \(DAU\))?$/i

const bersih = (s) => String(s ?? '').trim()

function objekRekening(kode) {
  return segmenKode(kode).slice(0, 4).join('.')
}

function cocokSd(aturan, namaSd) {
  return aturan.awal.test(namaSd) && aturan.nama.test(namaSd)
}

/** Apakah satu baris anggaran cocok dengan pola `cocok` sebuah item/komponen. */
export function cocokBaris(cocok, baris) {
  const namaSd = bersih(baris.nama_sumber_dana)
  if (cocok.sd && cocokSd(cocok.sd, namaSd)) return true
  if (cocok.rek && objekRekening(baris.kode_rekening) === cocok.rek.objek
      && cocok.rek.nama.test(bersih(baris.nama_rekening))) return true
  return false
}

/**
 * Petakan satu baris anggaran ke item checklist.
 * @returns {Array<{ item, komponen: string|null }>} paling banyak satu per grup
 */
export function petakanBaris(baris) {
  const hasil = []
  const grupTerisi = new Set()
  for (const item of ITEM) {
    if (grupTerisi.has(item.grup) || !cocokBaris(item.cocok, baris)) continue
    grupTerisi.add(item.grup)
    const komp = item.komponen?.find(k => cocokBaris(k.cocok, baris))
    hasil.push({ item, komponen: komp?.kunci ?? null })
  }
  return hasil
}

/**
 * Sumber dana yang sudah diperiksa di salah satu checklist (item berbasis
 * sumber dana, atau kolom menu Puskesmas), atau memang dana bebas.
 */
export function sdTerpetakan(namaSd) {
  const nama = bersih(namaSd)
  return SD_BEBAS.test(nama)
    || ITEM.some(item => item.cocok.sd && cocokSd(item.cocok.sd, nama))
    || KOLOM_PUSKESMAS.some(k => cocokSd(k.cocok.sd, nama))
}

/**
 * Status satu baris checklist.
 * @param {number|null} acuan  null = belum diinput
 */
export function statusItem(aturan, acuan, terinput) {
  if (acuan == null) return terinput ? 'belum_acuan' : 'kosong'
  if (!acuan && !terinput) return 'kosong'
  if (aturan === 'minimal') return terinput >= acuan ? 'sesuai' : 'kurang'
  if (terinput === acuan) return 'sesuai'
  return terinput < acuan ? 'kurang' : 'lebih'
}

// ---- Puskesmas: pagu per puskesmas per sumber dana ----
// Kolom yang punya nilai acuan; urutannya juga urutan kolom saat menempel dari
// Excel. Pola Kapitasi sengaja "Dana Kapitasi" supaya tidak menyambar
// "Klaim Pelayanan Kesehatan/Nonkapitasi".
export const KOLOM_PUSKESMAS = [
  { kunci: 'bok', label: 'BOK Puskesmas', cocok: sd(DAK_NF, /BOK Puskesmas/i) },
  { kunci: 'kapitasi', label: 'JKN Kapitasi', cocok: sd(/Dana Kapitasi/i, /./) },
  { kunci: 'nonkapitasi', label: 'JKN Non Kapitasi', cocok: sd(/Non ?kapitasi/i, /./) },
  { kunci: 'retribusi', label: 'Retribusi Puskesmas', cocok: sd(/^Retribusi Pelayanan Kesehatan di Puskesmas/i, /./) },
]

export const POLA_PUSKESMAS = /puskesmas/i

/** Kolom puskesmas untuk satu baris, atau null kalau masuk "sumber dana lain". */
export function kolomPuskesmas(baris) {
  return KOLOM_PUSKESMAS.find(k => cocokBaris(k.cocok, baris))?.kunci ?? null
}
