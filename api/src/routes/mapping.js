// api/src/routes/mapping.js
// Rekap PMK: kompilasi (read-only) dari Referensi Subkegiatan PMK (bidang)
// digabung dengan Anggaran Rekap (pagu, sumber dana, OPD, paket/kelompok).
// Tidak menyimpan apa pun.
import { Hono } from 'hono'
import db from '../db.js'
import { requireAuth } from '../middleware/auth.js'

const router = new Hono()
router.use('*', requireAuth)

// Sub kegiatan gaji (Penyediaan Gaji dan Tunjangan ASN) hanya dihitung bagian
// yang dibiayai DAU yang Ditentukan Penggunaannya Bidang Pendidikan/Kesehatan
// (termasuk Sisa DAU-nya). Porsi DAU umum, DAK Non Fisik (TPG/TKG/Tamsil), BOK,
// dst. pada sub kegiatan gaji tidak masuk PMK.
const RE_SUBKEG_GAJI = /gaji/i
const RE_SD_DAU_PMK = /DAU yang Ditentukan Penggunaannya Bidang (Pendidikan|Kesehatan)/i

// Sumber dana yang tidak masuk PMK di sub kegiatan mana pun:
//   - DAK Non Fisik (BOS, BOSP, BOK, BOP PAUD, BOKB, dst., termasuk Sisa-nya);
//     DAK Fisik tetap ikut;
//   - Retribusi Pelayanan Kesehatan di Rumah Sakit Umum Daerah;
//   - Pendapatan Bagi Hasil Pajak Rokok;
//   - Pinjaman Daerah (mis. dari Lembaga Keuangan Bank).
const RE_SD_TIDAK_PMK = /DAK Non Fisik|Retribusi Pelayanan Kesehatan di Rumah Sakit Umum Daerah|Bagi Hasil Pajak Rokok|Pinjaman/i

function dikecualikan(row, namaSubKegPmk) {
  // Aturan lama dipertahankan: bidang "kesehatan" pada OPD "puskesmas" dikecualikan.
  if (String(row.bidang || '').toLowerCase().includes('kesehatan')
    && String(row.namaOPD || '').toLowerCase().includes('puskesmas')) return true
  if (RE_SD_TIDAK_PMK.test(row.sumberDana || '')) return true
  const gaji = RE_SUBKEG_GAJI.test(namaSubKegPmk.get(row.kode) || row.subKegiatan || '')
  return gaji && !RE_SD_DAU_PMK.test(row.sumberDana || '')
}

router.get('/', async (c) => {
  const tahun = c.req.query('tahun')
  if (!tahun) return c.json({ results: [] })

  const [taRows] = await db.query('SELECT id FROM tahun_anggaran WHERE tahun = ?', [tahun])
  const tahun_id = taRows[0]?.id
  if (!tahun_id) return c.json({ results: [] })

  const [pmkRows] = await db.query(
    'SELECT kode_sub_kegiatan, sub_kegiatan, bidang FROM subkegiatan_pmk WHERE tahun_id = ?',
    [tahun_id]
  )
  const bidangBySubKeg = new Map()
  const namaSubKegPmk = new Map()
  for (const r of pmkRows) {
    if (!r.kode_sub_kegiatan) continue
    bidangBySubKeg.set(r.kode_sub_kegiatan, r.bidang || '-')
    if (r.sub_kegiatan) namaSubKegPmk.set(r.kode_sub_kegiatan, r.sub_kegiatan)
  }
  if (!bidangBySubKeg.size) return c.json({ results: [] })

  // Satu baris = OPD (sub unit) × sub kegiatan × sumber dana × paket/kelompok.
  const [rows] = await db.query(
    `SELECT
       MAX(ar.nama_sub_unit)           AS namaOPD,
       ar.kode_sub_kegiatan            AS kode,
       MAX(ar.nama_sub_kegiatan)       AS subKegiatan,
       ar.kode_sumber_dana             AS kodeSumberDana,
       MAX(ar.nama_sumber_dana)        AS sumberDana,
       ar.paket_kelompok               AS jenisPaket,
       ar.nama_paket_kelompok          AS namaPaket,
       SUM(ar.pagu)                    AS pagu
     FROM anggaran_rekap ar
     INNER JOIN subkegiatan_pmk pmk
       ON pmk.tahun_id = ar.tahun_id AND pmk.kode_sub_kegiatan = ar.kode_sub_kegiatan
     WHERE ar.tahun_id = ?
     GROUP BY ar.kode_sub_unit, ar.kode_sub_kegiatan, ar.kode_sumber_dana,
       ar.paket_kelompok, ar.nama_paket_kelompok`,
    [tahun_id]
  )

  const results = rows
    .map(r => ({
      kode: r.kode,
      subKegiatan: r.subKegiatan || '-',
      kodeSumberDana: r.kodeSumberDana || '-',
      sumberDana: r.sumberDana || '-',
      jenisPaket: r.jenisPaket || '-',
      namaPaket: r.namaPaket || '-',
      paguIndikatif: Number(r.pagu || 0),
      namaOPD: r.namaOPD || '-',
      kodePMK: r.kode,
      bidang: bidangBySubKeg.get(r.kode) || '-',
    }))
    .filter(r => !dikecualikan(r, namaSubKegPmk))
    .sort((a, b) =>
      String(a.bidang).localeCompare(String(b.bidang), 'id')
      || String(a.namaOPD).localeCompare(String(b.namaOPD), 'id')
      || String(a.kode).localeCompare(String(b.kode), 'id', { numeric: true })
      || String(a.kodeSumberDana).localeCompare(String(b.kodeSumberDana), 'id')
      || String(a.namaPaket).localeCompare(String(b.namaPaket), 'id'))

  return c.json({ results })
})

export default router
