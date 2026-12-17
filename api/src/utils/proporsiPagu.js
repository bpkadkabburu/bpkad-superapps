// Proporsi pagu per Unit SKPD (sub unit — bukan SKPD induk, supaya mis.
// bagian-bagian Setda atau RSUD di bawah Dinkes terlihat sendiri-sendiri).
// Kebijakan TA berjalan: tiap unit mendapat pagu
// operasional dari dana umum (DAU) sebesar 400 jt — kecamatan 350 jt — di luar
// belanja pegawai. Dari pagu itu paling banyak 40% untuk Program Penunjang
// Urusan Pemerintahan Daerah ("kesekretariatan", kode program X.XX.01) dan
// minimal 60% untuk program teknis ("tugas dan fungsi"). Sekretariat Daerah
// dikecualikan (hak prerogatif kepala daerah).
//
// Angka acuan, persentase, dan kelas belanja yang dikecualikan diatur di
// halaman; di sini hanya merangkum pagu per unit → program → kegiatan → sub
// kegiatan, dipecah
// per kelas belanja. Pengelompokan rekening cukup sampai jenis belanja (tiga
// segmen pertama), yang aman lintas format 2025/2026 (lihat kodeRekening.js).

import { jenisRekening, segmenKode } from './kodeRekening.js'
import { isPppkParuhWaktu } from './kategoriPegawai.js'
import { SD_BEBAS } from './cekApbd.js'

// kecualikan = bawaan halaman; pengguna bisa mengubahnya. Urutan penting:
// baris masuk ke kelas PERTAMA yang cocok.
//  - PPPK Paruh Waktu dianggarkan di Barang dan Jasa (5.1.02.02) tapi
//    hakikatnya belanja pegawai; belum punya kode sendiri, jadi lewat nama.
//  - Dana earmark (DAK, DAU SG, BOK, Kapitasi, opsen, dst.) berada di luar
//    pagu 400 jt — hanya sumber dana umum yang dihitung.
export const KELAS_BELANJA = [
  { kunci: 'pegawai', label: 'Belanja Pegawai (5.1.01)', kecualikan: true },
  { kunci: 'pppk_pw', label: 'PPPK Paruh Waktu (di 5.1.02)', kecualikan: true },
  { kunci: 'earmark', label: 'Dana earmark (DAK, DAU SG, BOK, Kapitasi, dll.)', kecualikan: true },
  { kunci: 'btt', label: 'Belanja Tidak Terduga (5.3)', kecualikan: true },
  { kunci: 'transfer', label: 'Belanja Transfer (5.4)', kecualikan: true },
  { kunci: 'barjas', label: 'Belanja Barang dan Jasa (5.1.02)', kecualikan: false },
  { kunci: 'hibah', label: 'Bunga, Subsidi, Hibah, Bansos (5.1.03–5.1.06)', kecualikan: false },
  { kunci: 'modal', label: 'Belanja Modal (5.2)', kecualikan: false },
  { kunci: 'lain', label: 'Lainnya', kecualikan: false },
]

export function kelasBelanja({ kode_rekening, nama_rekening, nama_sumber_dana }) {
  const jenis = jenisRekening(kode_rekening)
  if (jenis === '5.1.01') return 'pegawai'
  if (isPppkParuhWaktu(nama_rekening)) return 'pppk_pw'
  if (!SD_BEBAS.test(String(nama_sumber_dana ?? '').trim())) return 'earmark'
  if (/^5\.3\./.test(jenis)) return 'btt'
  if (/^5\.4\./.test(jenis)) return 'transfer'
  if (jenis === '5.1.02') return 'barjas'
  if (/^5\.1\.0[3-6]$/.test(jenis)) return 'hibah'
  if (/^5\.2\./.test(jenis)) return 'modal'
  return 'lain'
}

/** Program Penunjang Urusan: segmen program = 01, atau namanya memang "Penunjang Urusan". */
export function programPenunjang(kodeProgram, namaProgram) {
  const s = segmenKode(kodeProgram)
  return s.length >= 3 && s[2] === '01'
    || /penunjang urusan/i.test(String(namaProgram ?? ''))
}

/** Kecamatan (urusan 7.01) memakai pagu acuan tersendiri. */
export function opdKecamatan(kodeUnit, namaUnit) {
  return String(kodeUnit ?? '').startsWith('7.01.') || /^kecamatan\b/i.test(String(namaUnit ?? ''))
}

/** Unit yang secara bawaan tidak diperiksa: Sekretariat Daerah (4.01) dan bagian-bagiannya. */
export function opdDikecualikanBawaan(kodeUnit) {
  return String(kodeUnit ?? '').startsWith('4.01.')
}

const num = (v) => Number(v) || 0
const urutKode = (a, b) => String(a.kode).localeCompare(String(b.kode), 'id', { numeric: true })

function tambahKelas(target, kelas, pagu) {
  target[kelas] = (target[kelas] || 0) + pagu
}

/**
 * Rangkum baris anggaran (unit × program × kegiatan × rekening × sumber dana)
 * menjadi per Unit SKPD → program → kegiatan → sub kegiatan, dengan pagu dipecah per kelas belanja.
 * Persentase sengaja dihitung di halaman, supaya pengaturan bisa diubah tanpa
 * memuat ulang.
 */
export function rangkumProporsi(rows) {
  const opd = new Map()
  for (const r of rows) {
    const pagu = num(r.pagu)
    const kodeUnit = r.kode_sub_unit || r.kode_skpd
    let o = opd.get(kodeUnit)
    if (!o) {
      const nama = r.nama_sub_unit || r.nama_skpd
      o = {
        kode: kodeUnit, nama,
        kodeSkpd: r.kode_skpd, namaSkpd: r.nama_skpd,
        kecamatan: opdKecamatan(kodeUnit, nama),
        dikecualikanBawaan: opdDikecualikanBawaan(kodeUnit),
        program: new Map(),
      }
      opd.set(kodeUnit, o)
    }
    let p = o.program.get(r.kode_program)
    if (!p) {
      p = {
        kode: r.kode_program, nama: r.nama_program,
        penunjang: programPenunjang(r.kode_program, r.nama_program),
        kelas: {}, kegiatan: new Map(),
      }
      o.program.set(r.kode_program, p)
    }
    let k = p.kegiatan.get(r.kode_kegiatan)
    if (!k) {
      k = { kode: r.kode_kegiatan, nama: r.nama_kegiatan, kelas: {}, subKegiatan: new Map() }
      p.kegiatan.set(r.kode_kegiatan, k)
    }
    let sk = k.subKegiatan.get(r.kode_sub_kegiatan)
    if (!sk) {
      sk = { kode: r.kode_sub_kegiatan, nama: r.nama_sub_kegiatan, kelas: {} }
      k.subKegiatan.set(r.kode_sub_kegiatan, sk)
    }
    const kelas = kelasBelanja(r)
    tambahKelas(p.kelas, kelas, pagu)
    tambahKelas(k.kelas, kelas, pagu)
    tambahKelas(sk.kelas, kelas, pagu)
  }

  return [...opd.values()]
    .map(o => ({
      ...o,
      program: [...o.program.values()]
        .map(p => ({
          ...p,
          kegiatan: [...p.kegiatan.values()]
            .map(k => ({ ...k, subKegiatan: [...k.subKegiatan.values()].sort(urutKode) }))
            .sort(urutKode),
        }))
        .sort(urutKode),
    }))
    .sort(urutKode)
}
