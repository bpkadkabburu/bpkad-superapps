import { Hono } from 'hono'
import db from '../db.js'
import { requireAuth } from '../middleware/auth.js'
import {
  GRUP, ITEM, petakanBaris, sdTerpetakan, statusItem,
  KOLOM_PUSKESMAS, POLA_PUSKESMAS, kolomPuskesmas,
} from '../utils/cekApbd.js'
import { KELAS_BELANJA, rangkumProporsi, programPenunjang } from '../utils/proporsiPagu.js'

const router = new Hono()
router.use('*', requireAuth)

const JENIS_SAH = ['item', 'puskesmas']
const num = (v) => Number(v) || 0

async function tahunId(tahun) {
  if (!tahun) return null
  const [rows] = await db.query('SELECT id FROM tahun_anggaran WHERE tahun = ?', [tahun])
  return rows[0]?.id ?? null
}

async function ambilAcuan(id, jenis) {
  const [rows] = await db.query(
    'SELECT kunci, sub, nama, nilai, updated_at FROM cek_apbd_acuan WHERE tahun_id = ? AND jenis = ?',
    [id, jenis]
  )
  return rows
}

// Baris anggaran pada tingkat sub kegiatan × sumber dana × rekening — rekening
// dibutuhkan untuk item DD/ADD/BHP/BHR, sesudah dipetakan dirangkum lagi.
async function ambilAnggaran(id) {
  const [rows] = await db.query(
    `SELECT kode_skpd, nama_skpd, kode_sub_unit, nama_sub_unit,
            kode_sub_kegiatan, nama_sub_kegiatan,
            kode_sumber_dana, nama_sumber_dana, kode_rekening, nama_rekening,
            SUM(pagu) AS pagu
     FROM anggaran_rekap
     WHERE tahun_id = ?
     GROUP BY kode_skpd, nama_skpd, kode_sub_unit, nama_sub_unit,
              kode_sub_kegiatan, nama_sub_kegiatan,
              kode_sumber_dana, nama_sumber_dana, kode_rekening, nama_rekening`,
    [id]
  )
  return rows
}

// Rinci per Unit SKPD × sub kegiatan × sumber dana (× komponen), untuk daftar
// dinas dan sub kegiatan yang memakai dana tsb.
function tambahRincian(peta, baris, ekstra) {
  const kunci = [
    baris.kode_sub_unit, baris.kode_sub_kegiatan, baris.kode_sumber_dana, ekstra.komponen ?? '',
  ].join('||')
  let r = peta.get(kunci)
  if (!r) {
    r = {
      kodeSkpd: baris.kode_skpd, namaSkpd: baris.nama_skpd,
      kodeSubUnit: baris.kode_sub_unit, namaSubUnit: baris.nama_sub_unit,
      kodeSubKegiatan: baris.kode_sub_kegiatan, namaSubKegiatan: baris.nama_sub_kegiatan,
      kodeSumberDana: baris.kode_sumber_dana, namaSumberDana: String(baris.nama_sumber_dana ?? '').trim(),
      ...ekstra,
      pagu: 0,
    }
    peta.set(kunci, r)
  }
  r.pagu += num(baris.pagu)
}

router.get('/', async (c) => {
  const id = await tahunId(c.req.query('tahun'))
  if (!id) return c.json({ grup: [], belumTerpetakan: [] })

  const [anggaran, acuanRows] = await Promise.all([ambilAnggaran(id), ambilAcuan(id, 'item')])

  const acuan = new Map(acuanRows.map(r => [`${r.kunci}||${r.sub}`, num(r.nilai)]))
  const diperbarui = acuanRows.reduce((t, r) => (!t || r.updated_at > t ? r.updated_at : t), null)

  const perItem = new Map(ITEM.map(item => [item.kunci, new Map()]))
  const belum = new Map()

  for (const baris of anggaran) {
    for (const { item, komponen } of petakanBaris(baris)) {
      const sdSalah = item.harapSd ? !item.harapSd.test(String(baris.nama_sumber_dana ?? '').trim()) : false
      tambahRincian(perItem.get(item.kunci), baris, { komponen, sdSalah })
    }
    if (!sdTerpetakan(baris.nama_sumber_dana)) {
      const kode = baris.kode_sumber_dana || '-'
      let b = belum.get(kode)
      if (!b) {
        b = { kodeSumberDana: kode, namaSumberDana: String(baris.nama_sumber_dana ?? '').trim() || '(tanpa sumber dana)', pagu: 0, rincian: new Map() }
        belum.set(kode, b)
      }
      b.pagu += num(baris.pagu)
      tambahRincian(b.rincian, baris, {})
    }
  }

  const urutRincian = (a, b) => String(a.kodeSubUnit).localeCompare(String(b.kodeSubUnit), 'id', { numeric: true })
    || String(a.kodeSubKegiatan).localeCompare(String(b.kodeSubKegiatan), 'id', { numeric: true })

  const grup = GRUP.map(g => ({
    ...g,
    item: ITEM.filter(item => item.grup === g.kunci).map(item => {
      const rincian = [...perItem.get(item.kunci).values()].sort(urutRincian)
      const terinput = rincian.reduce((t, r) => t + r.pagu, 0)

      let komponen = null
      let nilaiAcuan
      if (item.komponen) {
        komponen = item.komponen.map(k => {
          const a = acuan.get(`${item.kunci}||${k.kunci}`)
          const t = rincian.filter(r => r.komponen === k.kunci).reduce((s, r) => s + r.pagu, 0)
          return { kunci: k.kunci, label: k.label, acuan: a ?? null, terinput: t }
        })
        const terisi = komponen.filter(k => k.acuan != null)
        nilaiAcuan = terisi.length ? terisi.reduce((s, k) => s + k.acuan, 0) : null
      } else {
        nilaiAcuan = acuan.get(`${item.kunci}||`) ?? null
      }

      // Pagu yang kode sumber dananya gabungan (mis. "DAK Non Fisik-BOP PAUD"
      // tanpa Reguler/Kinerja/Afirmasi) — tidak bisa dipecah per komponen.
      const tanpaKomponen = item.komponen
        ? rincian.filter(r => r.komponen == null).reduce((s, r) => s + r.pagu, 0) : 0
      const sdSalah = rincian.filter(r => r.sdSalah).reduce((s, r) => s + r.pagu, 0)

      return {
        kunci: item.kunci,
        label: item.label,
        acuan: nilaiAcuan,
        terinput,
        selisih: nilaiAcuan == null ? null : terinput - nilaiAcuan,
        status: statusItem(g.aturan, nilaiAcuan, terinput),
        komponen,
        tanpaKomponen,
        sdSalah,
        jumlahDinas: new Set(rincian.map(r => r.kodeSkpd)).size,
        rincian,
      }
    }),
  }))

  const belumTerpetakan = [...belum.values()]
    .map(b => ({ ...b, rincian: [...b.rincian.values()].sort(urutRincian) }))
    .sort((a, b) => b.pagu - a.pagu)

  return c.json({ grup, belumTerpetakan, diperbarui })
})

router.get('/puskesmas', async (c) => {
  const id = await tahunId(c.req.query('tahun'))
  if (!id) return c.json({ kolom: KOLOM_PUSKESMAS.map(({ kunci, label }) => ({ kunci, label })), baris: [] })

  const [[rows], acuanRows] = await Promise.all([
    db.query(
      `SELECT kode_skpd, nama_skpd, kode_sub_unit, nama_sub_unit,
              kode_sub_kegiatan, nama_sub_kegiatan, kode_sumber_dana, nama_sumber_dana,
              SUM(pagu) AS pagu
       FROM anggaran_rekap
       WHERE tahun_id = ?
       GROUP BY kode_skpd, nama_skpd, kode_sub_unit, nama_sub_unit,
                kode_sub_kegiatan, nama_sub_kegiatan, kode_sumber_dana, nama_sumber_dana`,
      [id]
    ),
    ambilAcuan(id, 'puskesmas'),
  ])

  const peta = new Map() // kode_sub_unit -> puskesmas
  function ambil(kode, nama) {
    let p = peta.get(kode)
    if (!p) {
      p = { kodeSubUnit: kode, namaSubUnit: nama, sel: {}, lain: 0, rincian: new Map() }
      for (const k of KOLOM_PUSKESMAS) p.sel[k.kunci] = { acuan: null, terinput: 0 }
      peta.set(kode, p)
    }
    if (!p.namaSubUnit && nama) p.namaSubUnit = nama
    return p
  }

  for (const r of rows) {
    if (!POLA_PUSKESMAS.test(r.nama_sub_unit || '')) continue
    const p = ambil(r.kode_sub_unit, r.nama_sub_unit)
    const kolom = kolomPuskesmas(r)
    if (kolom) p.sel[kolom].terinput += num(r.pagu)
    else p.lain += num(r.pagu)
    tambahRincian(p.rincian, r, { kolom })
  }
  // Puskesmas yang punya acuan tapi belum ada satu pun baris anggaran tetap
  // ditampilkan — justru itu yang paling perlu dikejar.
  for (const a of acuanRows) {
    const p = ambil(a.kunci, a.nama)
    if (p.sel[a.sub]) p.sel[a.sub].acuan = num(a.nilai)
  }

  const baris = [...peta.values()]
    .map(p => {
      const status = {}
      for (const k of KOLOM_PUSKESMAS) {
        const s = p.sel[k.kunci]
        s.selisih = s.acuan == null ? null : s.terinput - s.acuan
        s.status = statusItem('sama', s.acuan, s.terinput)
        status[k.kunci] = s.status
      }
      return {
        ...p,
        rincian: [...p.rincian.values()].sort((a, b) =>
          String(a.kodeSubKegiatan).localeCompare(String(b.kodeSubKegiatan), 'id', { numeric: true })),
        status,
      }
    })
    .sort((a, b) => String(a.kodeSubUnit).localeCompare(String(b.kodeSubUnit), 'id', { numeric: true }))

  return c.json({ kolom: KOLOM_PUSKESMAS.map(({ kunci, label }) => ({ kunci, label })), baris })
})

// Proporsi pagu per Unit SKPD: pagu dana umum dibanding acuan (400 jt / kecamatan
// 350 jt), dan porsi program penunjang (kesekretariatan) vs program teknis
// (tugas dan fungsi). Persentase dihitung di halaman.
router.get('/proporsi', async (c) => {
  const kelas = KELAS_BELANJA.map(({ kunci, label, kecualikan }) => ({ kunci, label, kecualikan }))
  const id = await tahunId(c.req.query('tahun'))
  if (!id) return c.json({ kelas, opd: [] })

  const [rows] = await db.query(
    `SELECT kode_skpd, nama_skpd, kode_sub_unit, nama_sub_unit, kode_program, nama_program,
            kode_kegiatan, nama_kegiatan, kode_sub_kegiatan, nama_sub_kegiatan,
            kode_rekening, nama_rekening, nama_sumber_dana, SUM(pagu) AS pagu
     FROM anggaran_rekap
     WHERE tahun_id = ?
     GROUP BY kode_skpd, nama_skpd, kode_sub_unit, nama_sub_unit, kode_program, nama_program,
              kode_kegiatan, nama_kegiatan, kode_sub_kegiatan, nama_sub_kegiatan,
              kode_rekening, nama_rekening, nama_sumber_dana`,
    [id]
  )
  return c.json({ kelas, opd: rangkumProporsi(rows) })
})

// Belanja modal (5.2) yang masih dianggarkan di Program Penunjang Urusan
// Pemerintahan Daerah (kode program X.XX.01) — per Unit SKPD, semua sumber dana.
// Rincian per sub kegiatan × rekening × sumber dana.
router.get('/modal-penunjang', async (c) => {
  const id = await tahunId(c.req.query('tahun'))
  if (!id) return c.json({ opd: [] })

  const [rows] = await db.query(
    `SELECT kode_skpd, nama_skpd, kode_sub_unit, nama_sub_unit, kode_program, nama_program,
            kode_sub_kegiatan, nama_sub_kegiatan, kode_rekening, nama_rekening,
            kode_sumber_dana, nama_sumber_dana, SUM(pagu) AS pagu
     FROM anggaran_rekap
     WHERE tahun_id = ? AND kode_rekening LIKE '5.2.%'
     GROUP BY kode_skpd, nama_skpd, kode_sub_unit, nama_sub_unit, kode_program, nama_program,
              kode_sub_kegiatan, nama_sub_kegiatan, kode_rekening, nama_rekening,
              kode_sumber_dana, nama_sumber_dana`,
    [id]
  )

  const urut = (a, b) => String(a).localeCompare(String(b), 'id', { numeric: true })
  const opd = new Map()
  for (const r of rows) {
    const pagu = num(r.pagu)
    if (!pagu || !programPenunjang(r.kode_program, r.nama_program)) continue
    const kode = r.kode_sub_unit || r.kode_skpd
    let o = opd.get(kode)
    if (!o) {
      o = { kode, nama: r.nama_sub_unit || r.nama_skpd, kodeSkpd: r.kode_skpd, namaSkpd: r.nama_skpd, pagu: 0, rincian: [] }
      opd.set(kode, o)
    }
    o.pagu += pagu
    o.rincian.push({
      kodeSubKegiatan: r.kode_sub_kegiatan, namaSubKegiatan: r.nama_sub_kegiatan,
      kodeRekening: r.kode_rekening, namaRekening: r.nama_rekening,
      kodeSumberDana: r.kode_sumber_dana, namaSumberDana: String(r.nama_sumber_dana ?? '').trim(),
      pagu,
    })
  }

  const hasil = [...opd.values()]
    .map(o => ({
      ...o,
      jumlahSubKegiatan: new Set(o.rincian.map(r => r.kodeSubKegiatan)).size,
      rincian: o.rincian.sort((a, b) => urut(a.kodeSubKegiatan, b.kodeSubKegiatan) || urut(a.kodeRekening, b.kodeRekening)),
    }))
    .sort((a, b) => urut(a.kode, b.kode))
  return c.json({ opd: hasil })
})

// Simpan sekumpulan nilai acuan sekaligus. nilai null/'' = hapus (kembali ke
// "belum diinput"); 0 tetap disimpan (memang tidak dapat alokasi).
router.put('/acuan', async (c) => {
  const { tahun, jenis, data } = await c.req.json()
  if (!JENIS_SAH.includes(jenis)) return c.json({ error: 'jenis harus item atau puskesmas' }, 400)
  if (!Array.isArray(data)) return c.json({ error: 'data harus berupa array' }, 400)

  const id = await tahunId(tahun)
  if (!id) return c.json({ error: 'Tahun tidak ditemukan' }, 404)

  const conn = await db.getConnection()
  let disimpan = 0
  let dihapus = 0
  try {
    await conn.beginTransaction()
    for (const row of data) {
      const kunci = String(row.kunci ?? '').trim()
      const sub = String(row.sub ?? '').trim()
      if (!kunci) continue
      if (row.nilai == null || row.nilai === '') {
        const [h] = await conn.query(
          'DELETE FROM cek_apbd_acuan WHERE tahun_id = ? AND jenis = ? AND kunci = ? AND sub = ?',
          [id, jenis, kunci, sub]
        )
        dihapus += h.affectedRows
        continue
      }
      const nilai = Math.round(Number(row.nilai))
      if (!Number.isFinite(nilai)) continue
      await conn.query(
        `INSERT INTO cek_apbd_acuan (id, tahun_id, jenis, kunci, sub, nama, nilai)
         VALUES (UUID(), ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE nilai = VALUES(nilai), nama = COALESCE(VALUES(nama), nama)`,
        [id, jenis, kunci, sub, String(row.nama ?? '').trim() || null, nilai]
      )
      disimpan++
    }
    await conn.commit()
  } catch (err) {
    await conn.rollback()
    throw err
  } finally {
    conn.release()
  }
  return c.json({ success: true, disimpan, dihapus })
})

export default router
