// api/src/routes/mapping.js
// Rekap PMK: kompilasi (read-only) dari Referensi Subkegiatan PMK (bidang)
// digabung dengan Anggaran Rekap (pagu, sumber dana, OPD) dan realisasinya
// (Dokumen Realisasi SPP/SP2D + Dokumen AKLAP). Tidak menyimpan apa pun.
//
// Sumber dana HANYA ada di sisi anggaran. Realisasi (SPP/SP2D/AKLAP) tidak
// membawa sumber dana, jadi diatribusikan lewat anggarannya per baris terkecil
// (Unit SKPD + Sub Kegiatan + kode rekening) — aturan yang sama dengan Rekap
// Realisasi Per Sumber Dana:
//   - anggaran baris itu cuma satu sumber dana -> realisasi jatuh utuh ke sana;
//   - anggaran dipecah ke beberapa sumber dana -> dibagi proporsional terhadap
//     pagu, dan bagian itu dicatat di field `estimasi*`;
//   - realisasi tanpa pasangan anggaran -> sumber dana "-" supaya total tidak bocor.
import { Hono } from 'hono'
import db from '../db.js'
import { requireAuth } from '../middleware/auth.js'

const router = new Hono()
router.use('*', requireAuth)

const KODE_TANPA_SD = '-'
const NAMA_TANPA_SD = 'Tanpa Sumber Dana (tidak ada di anggaran)'
const FIELDS = ['realisasiSpp', 'realisasiSp2d', 'realisasiAklap']

const num = (v) => Number(v) || 0
const bulat = (v) => Math.round(v * 100) / 100

function bulanValid(raw) {
  const n = Number(raw)
  return Number.isInteger(n) && n >= 1 && n <= 12 ? n : null
}

// Aturan lama dipertahankan: bidang "kesehatan" pada OPD "puskesmas" dikecualikan.
function dikecualikan(bidang, namaOPD) {
  return String(bidang || '').toLowerCase().includes('kesehatan')
    && String(namaOPD || '').toLowerCase().includes('puskesmas')
}

router.get('/', async (c) => {
  const tahun = c.req.query('tahun')
  if (!tahun) return c.json({ results: [] })

  const [taRows] = await db.query('SELECT id FROM tahun_anggaran WHERE tahun = ?', [tahun])
  const tahun_id = taRows[0]?.id
  if (!tahun_id) return c.json({ results: [] })

  // Batas bulan (s.d. bulan) hanya berlaku untuk dokumen_realisasi; AKLAP
  // disimpan sebagai potret setahun tanpa rincian bulan.
  const bulanSampai = bulanValid(c.req.query('bulanSampai'))
  const fBulan = bulanSampai ? { sql: ' AND dr.bulan <= ?', params: [bulanSampai] } : { sql: '', params: [] }

  const [pmkRows] = await db.query(
    'SELECT kode_sub_kegiatan, bidang FROM subkegiatan_pmk WHERE tahun_id = ?',
    [tahun_id]
  )
  const bidangBySubKeg = new Map()
  for (const r of pmkRows) {
    if (r.kode_sub_kegiatan) bidangBySubKeg.set(r.kode_sub_kegiatan, r.bidang || '-')
  }
  if (!bidangBySubKeg.size) return c.json({ results: [] })

  // Anggaran per baris terkecil × sumber dana, hanya sub kegiatan PMK.
  const [paguRows] = await db.query(
    `SELECT
       ar.kode_sub_unit, MAX(ar.nama_sub_unit) AS nama_sub_unit,
       ar.kode_sub_kegiatan, MAX(ar.nama_sub_kegiatan) AS nama_sub_kegiatan,
       ar.kode_rekening,
       ar.kode_sumber_dana, MAX(ar.nama_sumber_dana) AS nama_sumber_dana,
       SUM(ar.pagu) AS pagu
     FROM anggaran_rekap ar
     INNER JOIN subkegiatan_pmk pmk
       ON pmk.tahun_id = ar.tahun_id AND pmk.kode_sub_kegiatan = ar.kode_sub_kegiatan
     WHERE ar.tahun_id = ?
     GROUP BY ar.kode_sub_unit, ar.kode_sub_kegiatan, ar.kode_rekening, ar.kode_sumber_dana`,
    [tahun_id]
  )

  const [realisasiRows] = await db.query(
    `SELECT
       dr.kode_sub_skpd, MAX(dr.nama_sub_skpd) AS nama_sub_skpd,
       dr.kode_sub_kegiatan, MAX(dr.nama_sub_kegiatan) AS nama_sub_kegiatan,
       dr.kode_rekening,
       SUM(dr.nilai_realisasi) AS realisasi_spp,
       SUM(CASE WHEN dr.nomor_sp2d IS NOT NULL AND LOWER(TRIM(dr.nomor_sp2d)) NOT IN ('', 'null', '-')
                THEN dr.nilai_realisasi ELSE 0 END) AS realisasi_sp2d
     FROM dokumen_realisasi dr
     INNER JOIN subkegiatan_pmk pmk
       ON pmk.tahun_id = dr.tahun_id AND pmk.kode_sub_kegiatan = dr.kode_sub_kegiatan
     WHERE dr.tahun_id = ?${fBulan.sql}
     GROUP BY dr.kode_sub_skpd, dr.kode_sub_kegiatan, dr.kode_rekening`,
    [tahun_id, ...fBulan.params]
  )

  const [aklapRows] = await db.query(
    `SELECT
       da.kode_sub_skpd, MAX(da.nama_sub_skpd) AS nama_sub_skpd,
       da.kode_sub_kegiatan, MAX(da.nama_sub_kegiatan) AS nama_sub_kegiatan,
       da.kode_rekening,
       SUM(da.nilai_realisasi) AS realisasi_aklap
     FROM dokumen_aklap da
     INNER JOIN subkegiatan_pmk pmk
       ON pmk.tahun_id = da.tahun_id AND pmk.kode_sub_kegiatan = da.kode_sub_kegiatan
     WHERE da.tahun_id = ?
     GROUP BY da.kode_sub_skpd, da.kode_sub_kegiatan, da.kode_rekening`,
    [tahun_id]
  )

  const lineKey = (subUnit, subKeg, rek) => `${subUnit ?? ''}||${subKeg ?? ''}||${rek ?? ''}`

  // Nama OPD diseragamkan memakai nama di anggaran (nama di dokumen realisasi
  // kadang beda ejaan untuk unit yang sama).
  const namaOpdByKode = new Map()
  const namaSubKegByKode = new Map()

  // Baris terkecil -> daftar sumber dana + pagu (dasar pembagian realisasi).
  const anggaran = new Map()
  for (const r of paguRows) {
    if (r.kode_sub_unit && r.nama_sub_unit && !namaOpdByKode.has(r.kode_sub_unit)) {
      namaOpdByKode.set(r.kode_sub_unit, r.nama_sub_unit)
    }
    if (r.nama_sub_kegiatan && !namaSubKegByKode.has(r.kode_sub_kegiatan)) {
      namaSubKegByKode.set(r.kode_sub_kegiatan, r.nama_sub_kegiatan)
    }
    const key = lineKey(r.kode_sub_unit, r.kode_sub_kegiatan, r.kode_rekening)
    let a = anggaran.get(key)
    if (!a) {
      a = new Map()
      anggaran.set(key, a)
    }
    const kode = r.kode_sumber_dana || KODE_TANPA_SD
    const sd = a.get(kode) || { kode, nama: r.nama_sumber_dana || NAMA_TANPA_SD, pagu: 0 }
    sd.pagu += num(r.pagu)
    a.set(kode, sd)
  }

  // Baris output: OPD × Sub Kegiatan × Sumber Dana.
  const out = new Map()
  function ambil(namaOPD, kodeSubKeg, namaSubKeg, sd) {
    const key = `${namaOPD}||${kodeSubKeg}||${sd.kode}`
    let row = out.get(key)
    if (!row) {
      row = {
        kode: kodeSubKeg,
        subKegiatan: namaSubKegByKode.get(kodeSubKeg) || namaSubKeg || '-',
        kodeSumberDana: sd.kode,
        sumberDana: sd.nama,
        paguIndikatif: 0,
        realisasiSpp: 0,
        realisasiSp2d: 0,
        realisasiAklap: 0,
        estimasiSpp: 0,
        estimasiSp2d: 0,
        estimasiAklap: 0,
        namaOPD,
        kodePMK: kodeSubKeg,
        bidang: bidangBySubKeg.get(kodeSubKeg) || '-',
      }
      out.set(key, row)
    }
    return row
  }

  for (const r of paguRows) {
    const namaOPD = namaOpdByKode.get(r.kode_sub_unit) || r.nama_sub_unit || '-'
    const sd = { kode: r.kode_sumber_dana || KODE_TANPA_SD, nama: r.nama_sumber_dana || NAMA_TANPA_SD }
    ambil(namaOPD, r.kode_sub_kegiatan, r.nama_sub_kegiatan, sd).paguIndikatif += num(r.pagu)
  }

  const estimasiField = {
    realisasiSpp: 'estimasiSpp',
    realisasiSp2d: 'estimasiSp2d',
    realisasiAklap: 'estimasiAklap',
  }

  function sebar(r, field, nilai) {
    if (!nilai) return
    const namaOPD = namaOpdByKode.get(r.kode_sub_skpd) || r.nama_sub_skpd || '-'
    const a = anggaran.get(lineKey(r.kode_sub_skpd, r.kode_sub_kegiatan, r.kode_rekening))
    const daftar = a ? [...a.values()].sort((x, y) => y.pagu - x.pagu) : []

    if (daftar.length <= 1) {
      const sd = daftar[0] || { kode: KODE_TANPA_SD, nama: NAMA_TANPA_SD }
      ambil(namaOPD, r.kode_sub_kegiatan, r.nama_sub_kegiatan, sd)[field] += nilai
      return
    }

    const totalPagu = daftar.reduce((t, sd) => t + sd.pagu, 0)
    let sisa = nilai
    daftar.forEach((sd, i) => {
      const bagian = i === daftar.length - 1
        ? bulat(sisa)
        : bulat(totalPagu > 0 ? nilai * (sd.pagu / totalPagu) : nilai / daftar.length)
      sisa -= bagian
      const row = ambil(namaOPD, r.kode_sub_kegiatan, r.nama_sub_kegiatan, sd)
      row[field] += bagian
      row[estimasiField[field]] += bagian
    })
  }

  for (const r of realisasiRows) {
    sebar(r, 'realisasiSpp', num(r.realisasi_spp))
    sebar(r, 'realisasiSp2d', num(r.realisasi_sp2d))
  }
  for (const r of aklapRows) {
    sebar(r, 'realisasiAklap', num(r.realisasi_aklap))
  }

  const results = [...out.values()]
    .filter(r => !dikecualikan(r.bidang, r.namaOPD))
    .map(r => {
      for (const f of FIELDS) r[f] = bulat(r[f])
      return r
    })
    .sort((a, b) =>
      String(a.bidang).localeCompare(String(b.bidang), 'id')
      || String(a.namaOPD).localeCompare(String(b.namaOPD), 'id')
      || String(a.kode).localeCompare(String(b.kode), 'id', { numeric: true })
      || String(a.kodeSumberDana).localeCompare(String(b.kodeSumberDana), 'id'))

  return c.json({ results, bulanSampai })
})

export default router
