import { Hono } from 'hono'
import db from '../db.js'
import { requireAuth } from '../middleware/auth.js'
import { syncDokumenRealisasi } from './sync.js'
import { daftarAwalanRekening, klausaAwalanRekeningBanyak, normalKodeRekening } from '../utils/kodeRekening.js'

const router = new Hono()
router.use('*', requireAuth)

// Upload manual dari dashboard (JWT). Extension pakai POST /api/sync/dokumen-realisasi.
router.post('/', syncDokumenRealisasi)

const SP2D_ADA = `dr.nomor_sp2d IS NOT NULL AND LOWER(TRIM(dr.nomor_sp2d)) NOT IN ('', 'null', '-')`

// Filter rekening boleh berisi beberapa kode sekaligus: dikirim sebagai satu
// query dipisah koma (kodeRekening=5.1.01,5.1.02) atau query yang berulang.
// Tiap kode tetap dipakai sebagai AWALAN — 5.1.01.01 mencakup seluruh rinciannya.
function kodeRekeningFilter(c) {
  return daftarAwalanRekening(c.req.queries('kodeRekening'))
}

function escapeLike(raw) {
  return String(raw).replace(/[\\%_]/g, m => '\\' + m)
}

// Batas tanggal hanya diterima dalam bentuk YYYY-MM-DD; selain itu diabaikan.
function tanggalIso(raw) {
  const s = String(raw || '').trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null
}

// Filter yang dipakai bareng oleh daftar dokumen dan matriks kelengkapan.
// abaikanBulan: matriks memakai bulan sebagai kolom, jadi filter bulan tidak
// boleh ikut memotong datanya. Batas tanggal tetap ikut — justru itu gunanya.
function bangunFilter(c, { abaikanBulan = false } = {}) {
  const klausa = []
  const params = []

  const bulan = Number(c.req.query('bulan'))
  if (!abaikanBulan && bulan >= 1 && bulan <= 12) {
    klausa.push('dr.bulan = ?')
    params.push(bulan)
  }

  // Batas tanggal SP2D — dipakai untuk memotong di tengah bulan berjalan
  // ("realisasi s.d. tanggal sekian"), jadi tetap berlaku walau bulan diabaikan.
  // Dasarnya tanggal SP2D (kas keluar), bukan tanggal dokumen; dokumen yang
  // belum ber-SP2D (tanggal_sp2d NULL) otomatis tidak lolos selama batas aktif.
  // Perbandingannya pada rentang waktu, bukan DATE(), supaya jam pada
  // tanggal_sp2d (kalau ada) tidak ikut memotong hari terakhir.
  const tanggalDari = tanggalIso(c.req.query('tanggalDari'))
  if (tanggalDari) {
    klausa.push('dr.tanggal_sp2d >= ?')
    params.push(`${tanggalDari} 00:00:00`)
  }
  const tanggalSampai = tanggalIso(c.req.query('tanggalSampai'))
  if (tanggalSampai) {
    klausa.push('dr.tanggal_sp2d < ? + INTERVAL 1 DAY')
    params.push(`${tanggalSampai} 00:00:00`)
  }

  // Disaring di level Unit SKPD (sub SKPD), bukan SKPD induk — kalau tidak,
  // RSUD dan tiap puskesmas melebur ke dalam Dinas Kesehatan dan tidak bisa
  // dilihat sendiri, padahal anggarannya dikelola terpisah.
  const kodeSubSkpd = c.req.query('kodeSubSkpd')
  if (kodeSubSkpd) {
    klausa.push('dr.kode_sub_skpd = ?')
    params.push(kodeSubSkpd)
  }

  // Baris lolos kalau cocok dengan salah satu rekening yang dipilih. Semua
  // varian lebar digit ikut dicocokkan (format 2026+ vs 2024–2025).
  const awalan = klausaAwalanRekeningBanyak('dr.kode_rekening', kodeRekeningFilter(c))
  if (awalan) {
    klausa.push(awalan.sql)
    params.push(...awalan.params)
  }

  const jenisDokumen = c.req.query('jenisDokumen')
  if (jenisDokumen) {
    klausa.push('dr.jenis_dokumen = ?')
    params.push(jenisDokumen)
  }

  const sp2d = c.req.query('sp2d')
  if (sp2d === 'ada') klausa.push(`(${SP2D_ADA})`)
  else if (sp2d === 'belum') klausa.push(`NOT (${SP2D_ADA})`)

  const q = String(c.req.query('q') || '').trim()
  if (q) {
    const kolom = [
      'dr.nomor_dokumen', 'dr.nomor_sp2d', 'dr.kode_sub_kegiatan', 'dr.nama_sub_kegiatan',
      'dr.kode_rekening', 'dr.nama_rekening', 'dr.keterangan_dokumen', 'dr.nama_sub_skpd',
    ]
    klausa.push(`(${kolom.map(k => `${k} LIKE ? ESCAPE '\\\\'`).join(' OR ')})`)
    for (let i = 0; i < kolom.length; i++) params.push(`%${escapeLike(q)}%`)
  }

  return { sql: klausa.length ? ' AND ' + klausa.join(' AND ') : '', params }
}

// Urutan hanya boleh dari daftar ini — nama kolomnya masuk langsung ke SQL.
const KOLOM_URUT = {
  nilai_realisasi: 'dr.nilai_realisasi',
  nilai_sp2d: 'dr.nilai_sp2d',
  tanggal_dokumen: 'dr.tanggal_dokumen',
  tanggal_sp2d: 'dr.tanggal_sp2d',
  bulan: 'dr.bulan',
  kode_rekening: 'dr.kode_rekening',
  nomor_dokumen: 'dr.nomor_dokumen',
}
const URUT_BAWAAN = 'dr.bulan, dr.kode_sub_skpd, dr.tanggal_dokumen, dr.id'

function klausaUrut(c) {
  const kolom = KOLOM_URUT[String(c.req.query('sortBy') || '')]
  if (!kolom) return URUT_BAWAAN
  const arah = String(c.req.query('sortDir') || '').toLowerCase() === 'asc' ? 'ASC' : 'DESC'
  // dr.id sebagai pemecah seri, supaya paginasi tidak mengacak baris bernilai sama.
  return `${kolom} ${arah}, dr.id`
}

async function ringkasanDokumen(tahun_id, f) {
  const [[agg]] = await db.query(
    `SELECT COUNT(*) AS total,
       COALESCE(SUM(dr.nilai_realisasi), 0) AS nilai,
       COALESCE(SUM(CASE WHEN ${SP2D_ADA} THEN dr.nilai_realisasi ELSE 0 END), 0) AS nilai_sp2d,
       COALESCE(SUM(CASE WHEN ${SP2D_ADA} THEN 1 ELSE 0 END), 0) AS dokumen_sp2d
     FROM dokumen_realisasi dr
     WHERE dr.tahun_id = ?${f.sql}`,
    [tahun_id, ...f.params]
  )
  return agg
}

function bentukRingkasan(agg) {
  return {
    dokumen: Number(agg.total) || 0,
    nilai: Number(agg.nilai) || 0,
    nilaiSp2d: Number(agg.nilai_sp2d) || 0,
    dokumenSp2d: Number(agg.dokumen_sp2d) || 0,
  }
}

async function idTahun(tahun) {
  if (!tahun) return null
  const [rows] = await db.query('SELECT id FROM tahun_anggaran WHERE tahun = ?', [tahun])
  return rows[0]?.id || null
}

// Daftar dokumen — disaring dan dipaginasi di server, karena satu tahun bisa
// lebih dari 20 ribu baris dan tidak sanggup lagi disaring di browser.
router.get('/', async (c) => {
  const tahun_id = await idTahun(c.req.query('tahun'))
  if (!tahun_id) return c.json({ data: [], total: 0, page: 1, pageSize: 50, ringkasan: null })

  const f = bangunFilter(c)
  const page = Math.max(1, Number(c.req.query('page')) || 1)
  const pageSize = Math.min(500, Math.max(1, Number(c.req.query('pageSize')) || 50))

  const agg = await ringkasanDokumen(tahun_id, f)

  // Kolom DATETIME diformat di SQL: kalau dikirim mentah, driver mengubahnya
  // jadi Date zona lokal (WIT, +09:00) lalu JSON menulisnya dalam UTC — tanggal
  // 3 Agustus 00:00 tampil sebagai "2026-08-02T15:00:00.000Z". Alias ditaruh
  // setelah dr.* supaya menimpa nilai mentahnya.
  const [rows] = await db.query(
    `SELECT dr.*,
       DATE_FORMAT(dr.tanggal_dokumen, '%Y-%m-%d') AS tanggal_dokumen,
       DATE_FORMAT(dr.tanggal_sp2d, '%Y-%m-%d') AS tanggal_sp2d
     FROM dokumen_realisasi dr
     WHERE dr.tahun_id = ?${f.sql}
     ORDER BY ${klausaUrut(c)}
     LIMIT ? OFFSET ?`,
    [tahun_id, ...f.params, pageSize, (page - 1) * pageSize]
  )

  return c.json({
    data: rows,
    total: Number(agg.total) || 0,
    page,
    pageSize,
    ringkasan: bentukRingkasan(agg),
  })
})

// Satu baris per nomor SP2D. Nilai realisasi dijumlah dari baris yang lolos
// filter; nilai SP2D diambil apa adanya (SIPD mengulang nilai SP2D utuh di
// setiap baris rekening, jadi MAX, bukan SUM). Untuk LS keduanya sama kalau
// tidak ada filter rekening/sub kegiatan. Untuk UP/GU/TU, baris di bawah satu
// SP2D adalah TBP yang dibelanjakan dari uang SP2D itu — bisa lintas bulan
// dan lintas unit, dan jumlahnya tidak harus sama dengan nilai SP2D.
const KOLOM_URUT_SP2D = {
  nomor_sp2d: 'nomor_sp2d',
  tanggal_sp2d: 'tanggal_sp2d',
  dokumen: 'dokumen',
  baris: 'baris',
  nilai: 'nilai',
  nilai_sp2d: 'nilai_sp2d',
}

router.get('/per-sp2d', async (c) => {
  const tahun_id = await idTahun(c.req.query('tahun'))
  if (!tahun_id) return c.json({ data: [], total: 0, page: 1, pageSize: 50, ringkasan: null })

  const f = bangunFilter(c)
  const page = Math.max(1, Number(c.req.query('page')) || 1)
  const pageSize = Math.min(500, Math.max(1, Number(c.req.query('pageSize')) || 50))

  const kolom = KOLOM_URUT_SP2D[String(c.req.query('sortBy') || '')]
  const arah = String(c.req.query('sortDir') || '').toLowerCase() === 'asc' ? 'ASC' : 'DESC'
  const urut = kolom ? `${kolom} ${arah}, nomor_sp2d` : 'tanggal_sp2d, nomor_sp2d'

  const where = `WHERE dr.tahun_id = ? AND (${SP2D_ADA})${f.sql}`
  const [[jumlah]] = await db.query(
    `SELECT COUNT(*) AS total, COALESCE(SUM(nilai_sp2d), 0) AS nilai_sp2d
     FROM (
       SELECT MAX(dr.nilai_sp2d) AS nilai_sp2d
       FROM dokumen_realisasi dr ${where}
       GROUP BY dr.nomor_sp2d
     ) x`,
    [tahun_id, ...f.params]
  )

  const [rows] = await db.query(
    `SELECT dr.nomor_sp2d,
       DATE_FORMAT(MAX(dr.tanggal_sp2d), '%Y-%m-%d') AS tanggal_sp2d,
       GROUP_CONCAT(DISTINCT dr.jenis_transaksi ORDER BY dr.jenis_transaksi SEPARATOR ', ') AS jenis_transaksi,
       GROUP_CONCAT(DISTINCT dr.jenis_dokumen ORDER BY dr.jenis_dokumen SEPARATOR ', ') AS jenis_dokumen,
       COUNT(DISTINCT dr.kode_sub_skpd) AS unit,
       MIN(dr.kode_sub_skpd) AS kode_sub_skpd,
       MIN(COALESCE(dr.nama_sub_skpd, dr.nama_skpd)) AS nama_sub_skpd,
       COUNT(DISTINCT dr.nomor_dokumen) AS dokumen,
       COUNT(*) AS baris,
       COALESCE(SUM(dr.nilai_realisasi), 0) AS nilai,
       MAX(dr.nilai_sp2d) AS nilai_sp2d,
       CASE WHEN COUNT(DISTINCT dr.nomor_dokumen) = 1 THEN MAX(dr.keterangan_dokumen) END AS keterangan
     FROM dokumen_realisasi dr ${where}
     GROUP BY dr.nomor_sp2d
     ORDER BY ${urut}
     LIMIT ? OFFSET ?`,
    [tahun_id, ...f.params, pageSize, (page - 1) * pageSize]
  )

  // Ringkasan tetap per dokumen (semua baris yang lolos filter, termasuk yang
  // belum SP2D), supaya angka di kartu filter tidak berubah saat ganti tampilan.
  const agg = await ringkasanDokumen(tahun_id, f)

  return c.json({
    data: rows.map(r => ({
      ...r,
      unit: Number(r.unit),
      dokumen: Number(r.dokumen),
      baris: Number(r.baris),
      nilai: Number(r.nilai) || 0,
      nilai_sp2d: Number(r.nilai_sp2d) || 0,
    })),
    total: Number(jumlah.total) || 0,
    totalNilaiSp2d: Number(jumlah.nilai_sp2d) || 0,
    page,
    pageSize,
    ringkasan: bentukRingkasan(agg),
  })
})

// Pilihan isi filter, diambil dari data yang benar-benar ada.
router.get('/opsi', async (c) => {
  const tahun_id = await idTahun(c.req.query('tahun'))
  if (!tahun_id) return c.json({ skpd: [], rekening: [], jenisDokumen: [], bulan: [] })

  const [skpd] = await db.query(
    `SELECT kode_sub_skpd AS kode, MAX(nama_sub_skpd) AS nama, COUNT(*) AS jumlah
     FROM dokumen_realisasi WHERE tahun_id = ? AND kode_sub_skpd IS NOT NULL
     GROUP BY kode_sub_skpd ORDER BY kode_sub_skpd`,
    [tahun_id]
  )
  const [rekening] = await db.query(
    `SELECT kode_rekening AS kode, MAX(nama_rekening) AS nama, COUNT(*) AS jumlah
     FROM dokumen_realisasi WHERE tahun_id = ? AND kode_rekening IS NOT NULL
     GROUP BY kode_rekening ORDER BY kode_rekening`,
    [tahun_id]
  )
  const [jenis] = await db.query(
    `SELECT jenis_dokumen AS kode, COUNT(*) AS jumlah
     FROM dokumen_realisasi WHERE tahun_id = ? AND jenis_dokumen IS NOT NULL
     GROUP BY jenis_dokumen ORDER BY jenis_dokumen`,
    [tahun_id]
  )
  const [bulan] = await db.query(
    `SELECT bulan, COUNT(*) AS jumlah,
       DATE_FORMAT(MIN(tanggal_sp2d), '%Y-%m-%d') AS tanggal_min,
       DATE_FORMAT(MAX(tanggal_sp2d), '%Y-%m-%d') AS tanggal_max
     FROM dokumen_realisasi WHERE tahun_id = ? AND bulan IS NOT NULL
     GROUP BY bulan ORDER BY bulan`,
    [tahun_id]
  )

  return c.json({
    skpd: skpd.map(r => ({ ...r, jumlah: Number(r.jumlah) })),
    rekening: rekening.map(r => ({ ...r, jumlah: Number(r.jumlah) })),
    jenisDokumen: jenis.map(r => ({ ...r, jumlah: Number(r.jumlah) })),
    // tanggalMin/Max per bulan: satu bulan import bisa memuat dokumen bertanggal
    // akhir bulan sebelumnya, jadi rentangnya tidak boleh ditebak dari nomor bulan.
    bulan: bulan.map(r => ({
      bulan: Number(r.bulan),
      jumlah: Number(r.jumlah),
      tanggalMin: r.tanggal_min,
      tanggalMax: r.tanggal_max,
    })),
  })
})

// Rekap per kode rekening untuk filter yang sedang aktif (termasuk batas bulan
// dan tanggal). Pagu diambil dari anggaran_rekap dan selalu setahun penuh —
// disandingkan supaya kelihatan rekening mana yang serapannya jomplang.
router.get('/rekap-rekening', async (c) => {
  const tahun_id = await idTahun(c.req.query('tahun'))
  if (!tahun_id) return c.json({ data: [], ringkasan: null })

  const f = bangunFilter(c)
  const [selRows] = await db.query(
    `SELECT dr.kode_rekening AS kode, MAX(dr.nama_rekening) AS nama,
       COUNT(*) AS dokumen,
       COUNT(DISTINCT dr.kode_sub_skpd) AS skpd,
       COALESCE(SUM(dr.nilai_realisasi), 0) AS nilai,
       COALESCE(SUM(CASE WHEN ${SP2D_ADA} THEN dr.nilai_realisasi ELSE 0 END), 0) AS nilai_sp2d,
       COALESCE(SUM(CASE WHEN ${SP2D_ADA} THEN 1 ELSE 0 END), 0) AS dokumen_sp2d
     FROM dokumen_realisasi dr
     WHERE dr.tahun_id = ?${f.sql}
     GROUP BY dr.kode_rekening`,
    [tahun_id, ...f.params]
  )

  // Pagu hanya ikut disaring oleh hal yang memang punya arti di sisi anggaran.
  const paguKlausa = []
  const paguParams = [tahun_id]
  const awalanPagu = klausaAwalanRekeningBanyak('kode_rekening', kodeRekeningFilter(c))
  if (awalanPagu) {
    paguKlausa.push(awalanPagu.sql)
    paguParams.push(...awalanPagu.params)
  }
  const kodeSubSkpd = c.req.query('kodeSubSkpd')
  if (kodeSubSkpd) { paguKlausa.push('kode_sub_unit = ?'); paguParams.push(kodeSubSkpd) }

  const [paguRows] = await db.query(
    `SELECT kode_rekening AS kode, MAX(nama_rekening) AS nama, SUM(pagu) AS pagu
     FROM anggaran_rekap
     WHERE tahun_id = ?${paguKlausa.length ? ' AND ' + paguKlausa.join(' AND ') : ''}
     GROUP BY kode_rekening`,
    paguParams
  )

  // Digabung lewat kode yang dinormalkan, karena lebar digit anggaran dan
  // realisasi bisa berbeda pada tahun peralihan format.
  const baris = new Map()
  function ambil(kode, nama) {
    const kunci = normalKodeRekening(kode)
    let b = baris.get(kunci)
    if (!b) {
      b = {
        kode, nama: nama || kode, pagu: 0, dokumen: 0, skpd: 0,
        nilai: 0, nilaiSp2d: 0, dokumenSp2d: 0,
      }
      baris.set(kunci, b)
    } else if ((!b.nama || b.nama === b.kode) && nama) {
      b.nama = nama
    }
    return b
  }

  for (const r of paguRows) {
    if (!r.kode) continue
    ambil(r.kode, r.nama).pagu = Number(r.pagu) || 0
  }
  for (const r of selRows) {
    if (!r.kode) continue
    const b = ambil(r.kode, r.nama)
    // Kode dari dokumen yang menang, supaya yang tampil sesuai data realisasi.
    b.kode = r.kode
    if (r.nama) b.nama = r.nama
    b.dokumen = Number(r.dokumen) || 0
    b.skpd = Number(r.skpd) || 0
    b.nilai = Number(r.nilai) || 0
    b.nilaiSp2d = Number(r.nilai_sp2d) || 0
    b.dokumenSp2d = Number(r.dokumen_sp2d) || 0
  }

  const data = Array.from(baris.values())
    .map(b => ({ ...b, sisa: b.pagu - b.nilai, persen: b.pagu > 0 ? (b.nilai / b.pagu) * 100 : null }))
    .sort((a, b) => b.nilai - a.nilai || String(a.kode).localeCompare(String(b.kode), 'id', { numeric: true }))

  const ringkasan = data.reduce((a, r) => ({
    rekening: a.rekening + 1,
    rekeningAdaRealisasi: a.rekeningAdaRealisasi + (r.dokumen > 0 ? 1 : 0),
    dokumen: a.dokumen + r.dokumen,
    nilai: a.nilai + r.nilai,
    nilaiSp2d: a.nilaiSp2d + r.nilaiSp2d,
    pagu: a.pagu + r.pagu,
  }), { rekening: 0, rekeningAdaRealisasi: 0, dokumen: 0, nilai: 0, nilaiSp2d: 0, pagu: 0 })

  return c.json({ data, ringkasan })
})

// Matriks kelengkapan Unit SKPD x bulan: menjawab "dokumen unit ini, bulan ini,
// rekening ini sudah masuk atau belum". Daftar barisnya TIDAK diambil dari
// dokumen_realisasi, melainkan dari unit yang punya pagu pada rekening yang
// disaring — kalau tidak, unit yang dokumennya belum masuk sama sekali justru
// hilang dari tabel, padahal itu justru yang mau dicari.
router.get('/kelengkapan', async (c) => {
  const tahun_id = await idTahun(c.req.query('tahun'))
  if (!tahun_id) return c.json({ skpd: [], perBulan: [], bulanAda: [] })

  const kodeSubSkpd = c.req.query('kodeSubSkpd')

  const paguKlausa = []
  const paguParams = [tahun_id]
  const awalanPagu = klausaAwalanRekeningBanyak('kode_rekening', kodeRekeningFilter(c))
  if (awalanPagu) {
    paguKlausa.push(awalanPagu.sql)
    paguParams.push(...awalanPagu.params)
  }
  if (kodeSubSkpd) { paguKlausa.push('kode_sub_unit = ?'); paguParams.push(kodeSubSkpd) }

  const [paguRows] = await db.query(
    `SELECT kode_sub_unit AS kode, MAX(nama_sub_unit) AS nama, SUM(pagu) AS pagu
     FROM anggaran_rekap
     WHERE tahun_id = ?${paguKlausa.length ? ' AND ' + paguKlausa.join(' AND ') : ''}
     GROUP BY kode_sub_unit`,
    paguParams
  )

  const f = bangunFilter(c, { abaikanBulan: true })
  const [selRows] = await db.query(
    `SELECT dr.kode_sub_skpd AS kode, MAX(dr.nama_sub_skpd) AS nama, dr.bulan,
       COUNT(*) AS dokumen,
       COALESCE(SUM(dr.nilai_realisasi), 0) AS nilai,
       COALESCE(SUM(CASE WHEN ${SP2D_ADA} THEN 1 ELSE 0 END), 0) AS dokumen_sp2d
     FROM dokumen_realisasi dr
     WHERE dr.tahun_id = ?${f.sql}
     GROUP BY dr.kode_sub_skpd, dr.bulan`,
    [tahun_id, ...f.params]
  )

  const baris = new Map()
  function ambil(kode, nama) {
    let b = baris.get(kode)
    if (!b) {
      b = { kodeSubSkpd: kode, namaSubSkpd: nama || kode, pagu: 0, perBulan: {}, dokumen: 0, nilai: 0, dokumenSp2d: 0 }
      baris.set(kode, b)
    } else if ((!b.namaSubSkpd || b.namaSubSkpd === kode) && nama) {
      b.namaSubSkpd = nama
    }
    return b
  }

  for (const r of paguRows) {
    ambil(r.kode, r.nama).pagu = Number(r.pagu) || 0
  }
  for (const r of selRows) {
    // Dokumen tanpa pagu tetap ditampilkan — justru penanda salah kode/rekening.
    const b = ambil(r.kode, r.nama)
    const bulan = Number(r.bulan)
    if (!bulan) continue
    const sel = {
      dokumen: Number(r.dokumen) || 0,
      nilai: Number(r.nilai) || 0,
      dokumenSp2d: Number(r.dokumen_sp2d) || 0,
    }
    b.perBulan[bulan] = sel
    b.dokumen += sel.dokumen
    b.nilai += sel.nilai
    b.dokumenSp2d += sel.dokumenSp2d
  }

  const skpd = Array.from(baris.values())
    .sort((a, b) => String(a.kodeSubSkpd).localeCompare(String(b.kodeSubSkpd), 'id', { numeric: true }))

  const perBulan = []
  for (let b = 1; b <= 12; b++) {
    const total = skpd.reduce((a, s) => ({
      dokumen: a.dokumen + (s.perBulan[b]?.dokumen || 0),
      nilai: a.nilai + (s.perBulan[b]?.nilai || 0),
      skpdAda: a.skpdAda + (s.perBulan[b] ? 1 : 0),
    }), { dokumen: 0, nilai: 0, skpdAda: 0 })
    perBulan.push({ bulan: b, ...total })
  }

  return c.json({
    skpd,
    perBulan,
    bulanAda: perBulan.filter(b => b.dokumen > 0).map(b => b.bulan),
    jumlahSkpd: skpd.length,
  })
})

// Ekspor: baris yang sama persis dengan daftar dokumen (filter + urutan sama),
// hanya tanpa paginasi — worksheet-nya dirakit di browser. Kolomnya dibatasi
// pada yang memang dipakai di Excel, bukan dr.* (40+ kolom), supaya payloadnya
// tidak membengkak. Tanggal dikirim sebagai 'YYYY-MM-DD' agar tidak bergeser
// hari karena konversi zona waktu di JSON.
const BATAS_EKSPOR = 100000

router.get('/ekspor', async (c) => {
  const tahun_id = await idTahun(c.req.query('tahun'))
  if (!tahun_id) return c.json({ data: [], total: 0 })

  const f = bangunFilter(c)
  const [rows] = await db.query(
    `SELECT dr.bulan, dr.kode_skpd, dr.nama_skpd, dr.kode_sub_skpd, dr.nama_sub_skpd,
       dr.kode_sub_kegiatan, dr.nama_sub_kegiatan, dr.kode_rekening, dr.nama_rekening,
       dr.jenis_dokumen, dr.jenis_transaksi, dr.nomor_dokumen,
       DATE_FORMAT(dr.tanggal_dokumen, '%Y-%m-%d') AS tanggal_dokumen,
       dr.keterangan_dokumen, dr.nilai_realisasi, dr.nomor_sp2d,
       DATE_FORMAT(dr.tanggal_sp2d, '%Y-%m-%d') AS tanggal_sp2d,
       dr.nilai_sp2d
     FROM dokumen_realisasi dr
     WHERE dr.tahun_id = ?${f.sql}
     ORDER BY ${klausaUrut(c)}
     LIMIT ?`,
    [tahun_id, ...f.params, BATAS_EKSPOR]
  )

  return c.json({ data: rows, total: rows.length, batas: BATAS_EKSPOR })
})

router.delete('/', async (c) => {
  const tahun = c.req.query('tahun')
  if (!tahun) return c.json({ error: 'tahun diperlukan' }, 400)

  await db.query(
    `DELETE dr FROM dokumen_realisasi dr
     INNER JOIN tahun_anggaran ta ON dr.tahun_id = ta.id
     WHERE ta.tahun = ?`,
    [tahun]
  )
  return c.json({ success: true })
})

export default router
