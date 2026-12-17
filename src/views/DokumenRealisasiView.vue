<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import ExcelJS from 'exceljs'
import { Upload, Download, Delete, Search, Refresh, Grid, Tickets } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import api from '../utils/api.js'

const route = useRoute()
const tahun = computed(() => route.params.tahun)

const BULAN_OPTIONS = [
  { value: 1, label: 'Januari' }, { value: 2, label: 'Februari' },
  { value: 3, label: 'Maret' }, { value: 4, label: 'April' },
  { value: 5, label: 'Mei' }, { value: 6, label: 'Juni' },
  { value: 7, label: 'Juli' }, { value: 8, label: 'Agustus' },
  { value: 9, label: 'September' }, { value: 10, label: 'Oktober' },
  { value: 11, label: 'November' }, { value: 12, label: 'Desember' },
]
const BULAN_SINGKAT = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

function geserHari(n) {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d
}
const PINTASAN_TANGGAL = [
  { text: 'Bulan berjalan s/d hari ini', value: () => [new Date(new Date().getFullYear(), new Date().getMonth(), 1), new Date()] },
  { text: '7 hari terakhir', value: () => [geserHari(-6), new Date()] },
  { text: '30 hari terakhir', value: () => [geserHari(-29), new Date()] },
]

// Filter aktif — dipakai bersama oleh matriks kelengkapan, rekap rekening, dan
// daftar dokumen. tanggal = [dari, sampai] dalam 'YYYY-MM-DD', boleh kosong.
// kodeRekening = daftar awalan; kosong berarti semua rekening, lebih dari satu
// berarti gabungan (dokumen lolos kalau cocok salah satunya).
const FILTER_KOSONG = () => ({
  kodeSubSkpd: '', bulan: null, kodeRekening: [], jenisDokumen: '', sp2d: '', q: '', tanggal: null,
})
const filter = ref(FILTER_KOSONG())

// Urutan daftar dokumen dikerjakan di server, karena datanya dipaginasi.
const urut = ref({ by: '', dir: '' })

// Tampilan daftar: 'rekening' = satu baris per rekening dokumen (bentuk asli
// SIPD), 'sp2d' = satu baris per nomor SP2D dengan nilainya dijumlahkan.
const modeTabel = ref('rekening')
const totalNilaiSp2d = ref(0)

const rows = ref([])
const total = ref(0)
const ringkasan = ref(null)
const currentPage = ref(1)
const pageSize = ref(50)
const loadingTabel = ref(false)

const opsi = ref({ skpd: [], rekening: [], jenisDokumen: [], bulan: [] })
const kelengkapan = ref({ skpd: [], perBulan: [], bulanAda: [] })
const loadingMatriks = ref(false)
const tampilkanMatriks = ref(true)
const hanyaBelumLengkap = ref(false)

const rekapRekening = ref({ data: [], ringkasan: null })
const loadingRekap = ref(false)
const tampilkanRekap = ref(true)
const tampilkanTanpaRealisasi = ref(false)

const bulanImport = ref(null)
const loadingEkspor = ref(false)

function paramsFilter() {
  const p = { tahun: tahun.value }
  if (filter.value.kodeSubSkpd) p.kodeSubSkpd = filter.value.kodeSubSkpd
  if (filter.value.bulan) p.bulan = filter.value.bulan
  // Beberapa rekening dikirim sebagai satu parameter dipisah koma.
  if (filter.value.kodeRekening.length) p.kodeRekening = filter.value.kodeRekening.join(',')
  if (filter.value.jenisDokumen) p.jenisDokumen = filter.value.jenisDokumen
  if (filter.value.sp2d) p.sp2d = filter.value.sp2d
  if (filter.value.q.trim()) p.q = filter.value.q.trim()
  const [dari, sampai] = filter.value.tanggal || []
  if (dari) p.tanggalDari = dari
  if (sampai) p.tanggalSampai = sampai
  return p
}

async function loadTabel() {
  loadingTabel.value = true
  try {
    const url = modeTabel.value === 'sp2d'
      ? '/sumber-data/dokumen-realisasi/per-sp2d'
      : '/sumber-data/dokumen-realisasi'
    const { data } = await api.get(url, {
      params: {
        ...paramsFilter(),
        page: currentPage.value,
        pageSize: pageSize.value,
        ...(urut.value.by ? { sortBy: urut.value.by, sortDir: urut.value.dir } : {}),
      },
    })
    rows.value = data.data || []
    total.value = data.total || 0
    totalNilaiSp2d.value = data.totalNilaiSp2d || 0
    ringkasan.value = data.ringkasan
  } catch {
    rows.value = []
    total.value = 0
    totalNilaiSp2d.value = 0
    ringkasan.value = null
  } finally {
    loadingTabel.value = false
  }
}

// Matriks tidak ikut memakai filter bulan/pencarian bebas — kolomnya justru bulan.
// Batas tanggal tetap ikut: itu yang membuat kolom bulan berjalan bisa dipotong
// di tengah bulan.
async function loadMatriks() {
  loadingMatriks.value = true
  try {
    const p = { tahun: tahun.value }
    if (filter.value.kodeSubSkpd) p.kodeSubSkpd = filter.value.kodeSubSkpd
    if (filter.value.kodeRekening.length) p.kodeRekening = filter.value.kodeRekening.join(',')
    if (filter.value.jenisDokumen) p.jenisDokumen = filter.value.jenisDokumen
    if (filter.value.sp2d) p.sp2d = filter.value.sp2d
    const [dari, sampai] = filter.value.tanggal || []
    if (dari) p.tanggalDari = dari
    if (sampai) p.tanggalSampai = sampai
    const { data } = await api.get('/sumber-data/dokumen-realisasi/kelengkapan', { params: p })
    kelengkapan.value = data
  } catch {
    kelengkapan.value = { skpd: [], perBulan: [], bulanAda: [] }
  } finally {
    loadingMatriks.value = false
  }
}

// Rekap per rekening mengikuti SELURUH filter yang aktif, termasuk bulan dan
// batas tanggal — jadi angkanya sinkron dengan daftar dokumen di bawahnya.
async function loadRekap() {
  loadingRekap.value = true
  try {
    const { data } = await api.get('/sumber-data/dokumen-realisasi/rekap-rekening', { params: paramsFilter() })
    rekapRekening.value = data
  } catch {
    rekapRekening.value = { data: [], ringkasan: null }
  } finally {
    loadingRekap.value = false
  }
}

async function loadOpsi() {
  try {
    const { data } = await api.get('/sumber-data/dokumen-realisasi/opsi', { params: { tahun: tahun.value } })
    opsi.value = data
  } catch { /* biarkan kosong */ }
}

async function loadSemua() {
  await Promise.all([loadOpsi(), loadMatriks(), loadRekap(), loadTabel()])
}
onMounted(loadSemua)

// Perubahan filter: halaman kembali ke 1, matriks hanya dimuat ulang kalau filter
// yang memengaruhinya berubah (bulan & pencarian bebas tidak).
let timerCari = null
watch(() => [filter.value.kodeSubSkpd, filter.value.kodeRekening, filter.value.jenisDokumen, filter.value.sp2d],
  () => { currentPage.value = 1; loadMatriks(); loadRekap(); loadTabel() })
watch(() => filter.value.bulan, () => { currentPage.value = 1; loadRekap(); loadTabel() })
watch(() => filter.value.tanggal,
  () => { currentPage.value = 1; loadMatriks(); loadRekap(); loadTabel() })
watch(() => filter.value.q, () => {
  clearTimeout(timerCari)
  timerCari = setTimeout(() => { currentPage.value = 1; loadRekap(); loadTabel() }, 350)
})
watch([currentPage, pageSize], loadTabel)

// Kolom urut kedua tampilan berbeda, jadi urutan dikosongkan saat berganti.
// Baris lama juga dikosongkan supaya tabel baru tidak sempat menampilkan
// data berbentuk tampilan sebelumnya.
watch(modeTabel, () => {
  urut.value = { by: '', dir: '' }
  rows.value = []
  if (currentPage.value !== 1) currentPage.value = 1 // watcher halaman yang memuat
  else loadTabel()
})

// Klik satu SP2D: kembali ke tampilan per rekening, disaring nomor SP2D itu.
function lihatRincianSp2d(row) {
  filter.value.q = row.nomor_sp2d
  modeTabel.value = 'rekening'
}

const adaFilter = computed(() => {
  const f = filter.value
  return !!(f.kodeSubSkpd || f.bulan || f.kodeRekening.length || f.jenisDokumen || f.sp2d || f.q.trim()
    || f.tanggal?.[0] || f.tanggal?.[1])
})
function resetFilter() {
  filter.value = FILTER_KOSONG()
}

// Urutan dari el-table -> parameter server. prop harus sama dengan nama kolom
// yang diizinkan di API.
function gantiUrutan({ prop, order }) {
  urut.value = order ? { by: prop, dir: order === 'ascending' ? 'asc' : 'desc' } : { by: '', dir: '' }
  currentPage.value = 1
  loadTabel()
}

// Bulan yang diperiksa = bulan yang sudah ada datanya di minimal satu unit.
// Bulan yang memang belum diimport sama sekali tidak dihitung sebagai kekurangan.
const bulanDiperiksa = computed(() => kelengkapan.value.bulanAda || [])

function selMatriks(row, bulan) {
  return row.perBulan?.[bulan] || null
}
function barisLengkap(row) {
  if (!bulanDiperiksa.value.length) return true
  return bulanDiperiksa.value.every(b => !!row.perBulan?.[b])
}
function bulanKosong(row) {
  return bulanDiperiksa.value.filter(b => !row.perBulan?.[b])
}

const barisMatriks = computed(() => {
  const semua = kelengkapan.value.skpd || []
  return hanyaBelumLengkap.value ? semua.filter(r => !barisLengkap(r)) : semua
})
const jumlahBelumLengkap = computed(() =>
  (kelengkapan.value.skpd || []).filter(r => !barisLengkap(r)).length)

function klikSel(row, bulan) {
  // Bulan yang belum diimport sama sekali tidak bisa diklik — tidak ada yang
  // bisa ditampilkan, dan filternya cuma bikin tabel di bawah jadi kosong.
  if (!bulanDiperiksa.value.includes(bulan)) return
  filter.value.kodeSubSkpd = row.kodeSubSkpd
  filter.value.bulan = bulan
}

// ---------- Rekap per rekening ----------
// Rekening yang punya pagu tapi belum ada realisasi ikut dikirim server; secara
// bawaan disembunyikan supaya tabelnya tidak dipenuhi baris nol.
const barisRekap = computed(() => {
  const semua = rekapRekening.value.data || []
  return tampilkanTanpaRealisasi.value ? semua : semua.filter(r => r.dokumen > 0)
})
const jumlahTanpaRealisasi = computed(() =>
  (rekapRekening.value.data || []).filter(r => r.dokumen === 0).length)

// Klik baris rekap menambah/melepas rekening itu dari pilihan — jadi beberapa
// rekening bisa dikumpulkan langsung dari tabel, bukan cuma dari kotak filter.
// Array selalu diganti baru supaya watcher filter ikut terpicu.
function klikRekening(row) {
  const dipilih = filter.value.kodeRekening
  filter.value.kodeRekening = dipilih.includes(row.kode)
    ? dipilih.filter(k => k !== row.kode)
    : [...dipilih, row.kode]
}

function totalRekap({ columns }) {
  const baris = barisRekap.value
  const jumlah = (kunci) => baris.reduce((a, r) => a + (Number(r[kunci]) || 0), 0)
  return columns.map((col, i) => {
    if (i === 0) return `${baris.length} rekening`
    switch (col.property) {
      case 'dokumen': return jumlah('dokumen').toLocaleString('id-ID')
      case 'nilai': return formatRp(jumlah('nilai'))
      case 'nilaiSp2d': return formatRp(jumlah('nilaiSp2d'))
      case 'pagu': return formatRp(jumlah('pagu'))
      case 'persen': {
        const pagu = jumlah('pagu')
        return pagu > 0 ? (jumlah('nilai') / pagu * 100).toFixed(1) + '%' : '—'
      }
      default: return ''
    }
  })
}

function formatTanggal(iso) {
  if (!iso) return ''
  const [y, m, d] = String(iso).split('-')
  return `${Number(d)} ${BULAN_SINGKAT[Number(m)]} ${y}`
}
// Keterangan periode yang benar-benar dipakai — supaya angka rekap tidak
// disalahartikan sebagai setahun penuh.
const labelPeriode = computed(() => {
  const bagian = []
  if (filter.value.bulan) bagian.push(BULAN_OPTIONS.find(b => b.value === filter.value.bulan)?.label)
  const [dari, sampai] = filter.value.tanggal || []
  if (dari && sampai) bagian.push(`${formatTanggal(dari)} s/d ${formatTanggal(sampai)}`)
  else if (dari) bagian.push(`mulai ${formatTanggal(dari)}`)
  else if (sampai) bagian.push(`s/d ${formatTanggal(sampai)}`)
  return bagian.length ? bagian.join(' · ') : 'seluruh tahun ' + tahun.value
})

function formatRp(val) {
  return 'Rp' + Number(val || 0).toLocaleString('id-ID', { maximumFractionDigits: 0 })
}
function formatMio(val) {
  const n = Number(val || 0)
  if (Math.abs(n) >= 1e9) return (n / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' M'
  if (Math.abs(n) >= 1e6) return (n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 0 }) + ' jt'
  return Number(n).toLocaleString('id-ID')
}
function labelRekening(o) {
  return `${o.kode} — ${o.nama || ''}`
}

// ---------- Import Excel ----------
function getCellText(val) {
  if (val == null) return null
  if (typeof val === 'object' && val.richText) return val.richText.map(r => r.text).join('')
  if (typeof val === 'object' && val.text) return val.text
  return String(val)
}

async function handleFileImport(uploadFile) {
  if (!uploadFile.raw) return false

  if (!bulanImport.value) {
    ElMessage.warning('Pilih bulan terlebih dahulu sebelum import')
    return false
  }

  const buffer = await uploadFile.raw.arrayBuffer()
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer)
  const ws = wb.worksheets[0]
  if (!ws) {
    ElMessage.error('Sheet tidak ditemukan dalam file Excel')
    return false
  }

  // Header ada di row 5, skip rows 1-4 (metadata)
  const colMap = {}
  ws.getRow(5).eachCell((cell, colNum) => {
    const key = String(cell.value ?? '').trim()
    if (key) colMap[key] = colNum
  })

  if (!colMap['Kode Sub Kegiatan']) {
    ElMessage.error('Kolom "Kode Sub Kegiatan" tidak ditemukan. Pastikan file adalah Laporan Realisasi Per Dokumen yang benar.')
    return false
  }

  const baris = []
  ws.eachRow((row, rowNum) => {
    if (rowNum <= 5) return
    const obj = {}
    Object.entries(colMap).forEach(([header, colNum]) => {
      obj[header] = getCellText(row.getCell(colNum).value)
    })
    // Skip baris kosong
    if (!obj['Kode Sub Kegiatan'] && !obj['Nomor Dokumen']) return
    baris.push(obj)
  })

  if (!baris.length) {
    ElMessage.warning('Tidak ada data yang ditemukan dalam file')
    return false
  }

  try {
    await api.post('/sumber-data/dokumen-realisasi', { data: baris, tahun: tahun.value, bulan: bulanImport.value })
    await loadSemua()
    const namaBulan = BULAN_OPTIONS.find(b => b.value === bulanImport.value)?.label ?? ''
    ElMessage.success(`${baris.length} dokumen realisasi bulan ${namaBulan} berhasil diimport`)
  } catch {
    ElMessage.error('Gagal menyimpan data ke server')
  }

  return false
}

// ---------- Ekspor Excel ----------
// Isinya mengikuti filter yang sedang aktif, bukan halaman yang sedang tampil:
// daftar dokumen diambil ulang dari server tanpa paginasi, sedangkan rekap
// rekening dan matriks kelengkapan dipakai apa adanya dari yang sudah dimuat.
const NUM_FMT = '#,##0'
const TGL_FMT = 'dd/mm/yyyy'

// 'YYYY-MM-DD' -> Date untuk sel Excel. ExcelJS menghitung nomor seri tanggal
// dari getTime() (UTC) apa adanya, jadi Date tengah malam waktu lokal WIT/WIB
// akan jatuh ke sore hari sebelumnya dan tampil mundur sehari di Excel.
// Karena itu tanggalnya dipasang sebagai tengah malam UTC.
function keTanggal(iso) {
  if (!iso) return null
  const [y, m, d] = String(iso).split('-').map(Number)
  return y && m && d ? new Date(Date.UTC(y, m - 1, d)) : null
}

// Sama alasannya untuk stempel waktu: digeser supaya jam UTC-nya sama dengan
// jam dinding setempat, jadi yang terbaca di Excel adalah waktu ekspor lokal.
function waktuSekarangExcel() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
}

function rapikanSheet(ws, kolomAngka = [], kolomTanggal = []) {
  ws.getRow(1).font = { bold: true }
  ws.getRow(1).alignment = { vertical: 'middle', wrapText: true }
  ws.views = [{ state: 'frozen', ySplit: 1 }]
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } }
  for (const k of kolomAngka) ws.getColumn(k).numFmt = NUM_FMT
  for (const k of kolomTanggal) ws.getColumn(k).numFmt = TGL_FMT
}

// Sheet pertama: rekaman filter yang dipakai, supaya file yang sudah beredar
// tidak salah dibaca sebagai angka setahun penuh.
function sheetInfo(wb, jumlahDokumen) {
  const ws = wb.addWorksheet('Info Filter')
  ws.columns = [{ width: 24 }, { width: 62 }]
  const namaUnit = opsi.value.skpd.find(o => o.kode === filter.value.kodeSubSkpd)
  const daftarRek = filter.value.kodeRekening
    .map(k => `${k} ${opsi.value.rekening.find(o => o.kode === k)?.nama || ''}`.trim())
  const baris = [
    ['Tahun Anggaran', String(tahun.value)],
    ['Periode', labelPeriode.value],
    ['Unit SKPD', filter.value.kodeSubSkpd
      ? `${namaUnit?.nama || ''} (${filter.value.kodeSubSkpd})`.trim() : 'semua unit'],
    ['Kode Rekening', daftarRek.length ? daftarRek.join('; ') : 'semua rekening'],
    ['Jenis Dokumen', filter.value.jenisDokumen || 'semua jenis'],
    ['Status SP2D', filter.value.sp2d === 'ada' ? 'sudah SP2D'
      : filter.value.sp2d === 'belum' ? 'belum SP2D' : 'semua'],
    ['Pencarian', filter.value.q.trim() || '—'],
    ['Jumlah Dokumen', jumlahDokumen],
    ['Diekspor', waktuSekarangExcel()],
  ]
  for (const [label, nilai] of baris) {
    const row = ws.addRow([label, nilai])
    row.getCell(1).font = { bold: true }
  }
  ws.getCell(`B${baris.length}`).numFmt = 'dd/mm/yyyy hh:mm'
  return ws
}

function sheetDokumen(wb, data) {
  const ws = wb.addWorksheet('Dokumen')
  ws.columns = [
    { header: 'No', key: 'no', width: 7 },
    { header: 'Bulan', key: 'bulan', width: 9 },
    { header: 'Kode Unit SKPD', key: 'kodeUnit', width: 24 },
    { header: 'Nama Unit SKPD', key: 'namaUnit', width: 32 },
    { header: 'Kode Sub Kegiatan', key: 'kodeSubKeg', width: 26 },
    { header: 'Nama Sub Kegiatan', key: 'namaSubKeg', width: 40 },
    { header: 'Kode Rekening', key: 'kodeRek', width: 22 },
    { header: 'Nama Rekening', key: 'namaRek', width: 40 },
    { header: 'Jenis', key: 'jenis', width: 10 },
    { header: 'Nomor Dokumen', key: 'nomorDok', width: 24 },
    { header: 'Tanggal Dokumen', key: 'tglDok', width: 16 },
    { header: 'Keterangan', key: 'keterangan', width: 50 },
    { header: 'Nilai Realisasi', key: 'nilai', width: 18 },
    { header: 'Nomor SP2D', key: 'nomorSp2d', width: 26 },
    { header: 'Tanggal SP2D', key: 'tglSp2d', width: 16 },
    { header: 'Nilai SP2D', key: 'nilaiSp2d', width: 18 },
  ]
  data.forEach((r, i) => {
    ws.addRow({
      no: i + 1,
      bulan: BULAN_SINGKAT[r.bulan] || '',
      kodeUnit: r.kode_sub_skpd, namaUnit: r.nama_sub_skpd || r.nama_skpd,
      kodeSubKeg: r.kode_sub_kegiatan, namaSubKeg: r.nama_sub_kegiatan,
      kodeRek: r.kode_rekening, namaRek: r.nama_rekening,
      jenis: r.jenis_dokumen, nomorDok: r.nomor_dokumen,
      tglDok: keTanggal(r.tanggal_dokumen),
      keterangan: r.keterangan_dokumen,
      nilai: Number(r.nilai_realisasi) || 0,
      nomorSp2d: r.nomor_sp2d || '',
      tglSp2d: keTanggal(r.tanggal_sp2d),
      nilaiSp2d: Number(r.nilai_sp2d) || 0,
    })
  })
  rapikanSheet(ws, ['nilai', 'nilaiSp2d'], ['tglDok', 'tglSp2d'])
  return ws
}

// Satu baris per SP2D. Nilai SP2D diambil sekali per SP2D (SIPD mengulangnya
// di tiap baris rekening), nilai realisasi dijumlah dari baris yang diekspor.
function sheetPerSp2d(wb, data) {
  const grup = new Map()
  for (const r of data) {
    const nomor = String(r.nomor_sp2d || '').trim()
    if (!nomor || ['-', 'null'].includes(nomor.toLowerCase())) continue
    let g = grup.get(nomor)
    if (!g) {
      g = { nomor, tgl: r.tanggal_sp2d, unit: new Map(), trx: new Set(), dok: new Set(),
        ket: new Set(), baris: 0, nilai: 0, nilaiSp2d: 0 }
      grup.set(nomor, g)
    }
    g.unit.set(r.kode_sub_skpd, r.nama_sub_skpd || r.nama_skpd || '')
    if (r.jenis_transaksi) g.trx.add(r.jenis_transaksi)
    g.dok.add(r.nomor_dokumen)
    g.ket.add(r.keterangan_dokumen || '')
    g.baris++
    g.nilai += Number(r.nilai_realisasi) || 0
    g.nilaiSp2d = Math.max(g.nilaiSp2d, Number(r.nilai_sp2d) || 0)
  }

  const ws = wb.addWorksheet('Per SP2D')
  ws.columns = [
    { header: 'No', key: 'no', width: 7 },
    { header: 'Nomor SP2D', key: 'nomor', width: 30 },
    { header: 'Tanggal SP2D', key: 'tgl', width: 14 },
    { header: 'Transaksi', key: 'trx', width: 10 },
    { header: 'Kode Unit SKPD', key: 'kodeUnit', width: 24 },
    { header: 'Nama Unit SKPD', key: 'namaUnit', width: 32 },
    { header: 'Dokumen', key: 'dok', width: 10 },
    { header: 'Baris Rekening', key: 'baris', width: 10 },
    { header: 'Nilai Realisasi', key: 'nilai', width: 18 },
    { header: 'Nilai SP2D', key: 'nilaiSp2d', width: 18 },
    { header: 'Keterangan', key: 'ket', width: 50 },
  ]
  const urutan = [...grup.values()].sort((a, b) =>
    String(a.tgl || '').localeCompare(String(b.tgl || '')) || a.nomor.localeCompare(b.nomor))
  urutan.forEach((g, i) => {
    const [kodeUnit, namaUnit] = g.unit.size === 1 ? [...g.unit.entries()][0] : ['', `${g.unit.size} unit`]
    ws.addRow({
      no: i + 1, nomor: g.nomor, tgl: keTanggal(g.tgl), trx: [...g.trx].join(', '),
      kodeUnit, namaUnit, dok: g.dok.size, baris: g.baris,
      nilai: g.nilai, nilaiSp2d: g.nilaiSp2d,
      ket: g.dok.size === 1 ? [...g.ket][0].trim() : '',
    })
  })
  rapikanSheet(ws, ['nilai', 'nilaiSp2d'], ['tgl'])
  return ws
}

function sheetRekapRekening(wb) {
  const ws = wb.addWorksheet('Rekap Rekening')
  ws.columns = [
    { header: 'Kode Rekening', key: 'kode', width: 22 },
    { header: 'Nama Rekening', key: 'nama', width: 45 },
    { header: 'Unit', key: 'unit', width: 8 },
    { header: 'Dokumen', key: 'dokumen', width: 11 },
    { header: 'Belum SP2D', key: 'belumSp2d', width: 12 },
    { header: 'Nilai Realisasi', key: 'nilai', width: 18 },
    { header: 'Sudah SP2D', key: 'nilaiSp2d', width: 18 },
    { header: 'Pagu Setahun', key: 'pagu', width: 18 },
    { header: 'Sisa', key: 'sisa', width: 18 },
    { header: '% Serap', key: 'persen', width: 10 },
  ]
  for (const r of barisRekap.value) {
    ws.addRow({
      kode: r.kode, nama: r.nama, unit: r.skpd,
      dokumen: r.dokumen, belumSp2d: r.dokumen - r.dokumenSp2d,
      nilai: r.nilai, nilaiSp2d: r.nilaiSp2d, pagu: r.pagu, sisa: r.sisa,
      persen: r.persen == null ? null : Math.round(r.persen * 10) / 10,
    })
  }
  rapikanSheet(ws, ['nilai', 'nilaiSp2d', 'pagu', 'sisa'])
  return ws
}

// Matriks kelengkapan: satu kolom per bulan, isinya jumlah dokumen. Bulan yang
// belum diimport sama sekali dikosongkan, bukan diisi 0 — bedanya penting.
function sheetKelengkapan(wb) {
  const ws = wb.addWorksheet('Kelengkapan')
  ws.columns = [
    { header: 'Kode Unit SKPD', key: 'kode', width: 24 },
    { header: 'Nama Unit SKPD', key: 'nama', width: 34 },
    { header: 'Pagu', key: 'pagu', width: 18 },
    ...BULAN_OPTIONS.map(b => ({ header: BULAN_SINGKAT[b.value], key: `b${b.value}`, width: 8 })),
    { header: 'Total Dokumen', key: 'total', width: 14 },
    { header: 'Bulan Kurang', key: 'kurang', width: 34 },
  ]
  for (const row of barisMatriks.value) {
    const isi = { kode: row.kodeSubSkpd, nama: row.namaSubSkpd, pagu: row.pagu, total: row.dokumen }
    for (const b of BULAN_OPTIONS) {
      isi[`b${b.value}`] = bulanDiperiksa.value.includes(b.value)
        ? (row.perBulan?.[b.value]?.dokumen ?? 0)
        : null
    }
    isi.kurang = bulanKosong(row).map(b => BULAN_SINGKAT[b]).join(', ')
    ws.addRow(isi)
  }
  rapikanSheet(ws, ['pagu', 'total'])
  return ws
}

// Potongan nama file dari filter, supaya beberapa hasil ekspor tidak saling
// menimpa di folder Download.
function namaBerkas() {
  const bagian = ['dokumen-realisasi', tahun.value]
  if (filter.value.kodeSubSkpd) bagian.push(filter.value.kodeSubSkpd)
  // Lebih dari satu rekening diringkas jadi jumlahnya saja, supaya nama file
  // tidak jadi sederet kode panjang.
  const rek = filter.value.kodeRekening
  if (rek.length === 1) bagian.push(rek[0])
  else if (rek.length > 1) bagian.push(`${rek.length}rek`)
  if (filter.value.bulan) bagian.push(BULAN_SINGKAT[filter.value.bulan].toLowerCase())
  const [dari, sampai] = filter.value.tanggal || []
  if (dari || sampai) bagian.push(`${dari || 'awal'}_sd_${sampai || 'akhir'}`)
  return bagian.join('-').replace(/[^\w.\-]/g, '') + '.xlsx'
}

async function exportExcel() {
  loadingEkspor.value = true
  try {
    const p = paramsFilter()
    if (urut.value.by) { p.sortBy = urut.value.by; p.sortDir = urut.value.dir }
    const { data } = await api.get('/sumber-data/dokumen-realisasi/ekspor', { params: p })
    const dokumen = data.data || []
    if (!dokumen.length) {
      ElMessage.warning('Tidak ada dokumen yang cocok dengan filter')
      return
    }

    const wb = new ExcelJS.Workbook()
    sheetInfo(wb, dokumen.length)
    sheetDokumen(wb, dokumen)
    sheetPerSp2d(wb, dokumen)
    if (barisRekap.value.length) sheetRekapRekening(wb)
    if (barisMatriks.value.length) sheetKelengkapan(wb)

    const buf = await wb.xlsx.writeBuffer()
    const url = URL.createObjectURL(new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }))
    const a = document.createElement('a')
    a.href = url
    a.download = namaBerkas()
    a.click()
    URL.revokeObjectURL(url)

    const terpotong = data.total >= data.batas
    ElMessage.success(terpotong
      ? `${dokumen.length.toLocaleString('id-ID')} dokumen diekspor (dibatasi ${data.batas.toLocaleString('id-ID')} baris)`
      : `${dokumen.length.toLocaleString('id-ID')} dokumen diekspor`)
  } catch {
    ElMessage.error('Gagal mengekspor data')
  } finally {
    loadingEkspor.value = false
  }
}

async function clearData() {
  try {
    await ElMessageBox.confirm(
      'Semua data dokumen realisasi akan dihapus. Lanjutkan?',
      'Konfirmasi Hapus',
      { type: 'warning', confirmButtonText: 'Hapus', cancelButtonText: 'Batal' }
    )
  } catch {
    return
  }
  await api.delete('/sumber-data/dokumen-realisasi', { params: { tahun: tahun.value } })
  resetFilter()
  await loadSemua()
  ElMessage.success('Data berhasil dihapus')
}

const adaData = computed(() => total.value > 0 || adaFilter.value || (kelengkapan.value.skpd || []).length > 0)
</script>

<template>
  <div>
    <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:20px; flex-wrap:wrap; gap:12px;">
      <div>
        <h2 style="margin:0; font-size:18px; font-weight:700; color:#303133;">Dokumen Realisasi</h2>
        <p style="margin:4px 0 0; font-size:13px; color:#909399;">
          Sumber: API SIPD Penatausahaan (via extension) atau import Excel
        </p>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
        <el-select v-model="bulanImport" placeholder="Pilih bulan" style="width:150px;">
          <el-option v-for="b in BULAN_OPTIONS" :key="b.value" :label="b.label" :value="b.value" />
        </el-select>
        <el-upload :auto-upload="false" :show-file-list="false" accept=".xlsx,.xls" :on-change="handleFileImport">
          <el-button type="primary" :icon="Upload" :disabled="!bulanImport">Import Excel</el-button>
        </el-upload>
        <el-button
          type="success"
          :icon="Download"
          :loading="loadingEkspor"
          :disabled="!adaData"
          @click="exportExcel"
        >
          Export Excel
        </el-button>
        <el-button type="danger" :icon="Delete" :disabled="!adaData" @click="clearData">
          Hapus Semua
        </el-button>
      </div>
    </div>

    <el-alert v-if="!adaData" type="info" :closable="false" style="margin-bottom:20px;">
      <template #title>Kirim data dari extension SIPD</template>
      <template #default>
        <p style="margin:8px 0 0; font-size:13px; line-height:1.6;">
          Gunakan <strong>browser extension SIPD</strong> untuk menarik Laporan Realisasi Per Dokumen
          dan kirim JSON apa adanya ke endpoint berikut:
        </p>
        <el-tag type="info" style="margin-top:8px; font-family:monospace; font-size:12px;">
          POST /api/sync/dokumen-realisasi
        </el-tag>
        <p style="margin:8px 0 0; font-size:12px; color:#909399;">
          Body: <code>&#123; "tahun": {{ tahun }}, "bulan": 3, "data": [ ...baris JSON SIPD... ] &#125;</code>
          &nbsp;&bull;&nbsp; X-API-Key: &lt;api key&gt;
        </p>
        <p style="margin:6px 0 0; font-size:12px; color:#e6a23c;">
          <strong>bulan</strong> (1-12) wajib dikirim &mdash; menentukan periode data, tidak lagi diambil dari tanggal dokumen.
        </p>
        <p style="margin:6px 0 0; font-size:12px; color:#909399;">
          Alternatif: tombol <strong>Import Excel</strong> di kanan atas untuk file Laporan Realisasi Per Dokumen.
        </p>
      </template>
    </el-alert>

    <el-empty
      v-if="!adaData"
      description="Belum ada data. Kirim dari extension SIPD atau import Excel untuk memulai."
      :image-size="120"
    />

    <template v-else>
      <!-- Filter -->
      <el-card style="margin-bottom:16px;">
        <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
          <el-select
            v-model="filter.kodeSubSkpd"
            placeholder="Semua Unit SKPD"
            clearable filterable
            style="width:250px;"
          >
            <el-option
              v-for="o in opsi.skpd"
              :key="o.kode"
              :label="o.nama || o.kode"
              :value="o.kode"
            >
              <span>{{ o.nama || o.kode }}</span>
              <span style="float:right; color:#c0c4cc; font-size:11px;">{{ o.jumlah }}</span>
            </el-option>
          </el-select>

          <el-select v-model="filter.bulan" placeholder="Semua bulan" clearable style="width:150px;">
            <el-option
              v-for="b in BULAN_OPTIONS"
              :key="b.value"
              :label="b.label"
              :value="b.value"
              :disabled="!opsi.bulan.some(x => x.bulan === b.value)"
            >
              <span>{{ b.label }}</span>
              <span style="float:right; color:#c0c4cc; font-size:11px;">
                {{ opsi.bulan.find(x => x.bulan === b.value)?.jumlah ?? 'belum ada' }}
              </span>
            </el-option>
          </el-select>

          <el-date-picker
            v-model="filter.tanggal"
            type="daterange"
            unlink-panels
            value-format="YYYY-MM-DD"
            format="DD MMM YYYY"
            range-separator="s/d"
            start-placeholder="Tgl SP2D awal"
            end-placeholder="Tgl SP2D akhir"
            :shortcuts="PINTASAN_TANGGAL"
            clearable
            style="width:260px;"
          />

          <el-select
            v-model="filter.kodeRekening"
            placeholder="Semua rekening"
            multiple collapse-tags collapse-tags-tooltip
            clearable filterable
            :max-collapse-tags="1"
            style="width:300px;"
          >
            <el-option
              v-for="o in opsi.rekening"
              :key="o.kode"
              :label="labelRekening(o)"
              :value="o.kode"
            />
          </el-select>

          <el-select v-model="filter.jenisDokumen" placeholder="Semua jenis" clearable style="width:130px;">
            <el-option v-for="o in opsi.jenisDokumen" :key="o.kode" :label="o.kode" :value="o.kode" />
          </el-select>

          <el-select v-model="filter.sp2d" placeholder="SP2D: semua" clearable style="width:160px;">
            <el-option label="Sudah ada SP2D" value="ada" />
            <el-option label="Belum ada SP2D" value="belum" />
          </el-select>

          <el-input
            v-model="filter.q"
            placeholder="Cari nomor dokumen / SP2D / sub kegiatan / keterangan..."
            :prefix-icon="Search"
            clearable
            style="width:320px;"
          />

          <el-button v-if="adaFilter" text type="primary" @click="resetFilter">Reset</el-button>
          <el-button :icon="Refresh" :loading="loadingTabel || loadingMatriks" @click="loadSemua" style="margin-left:auto;">
            Muat ulang
          </el-button>
        </div>

        <div v-if="ringkasan" style="margin-top:12px; display:flex; gap:22px; flex-wrap:wrap; font-size:12px; color:#606266;">
          <span>Periode: <strong>{{ labelPeriode }}</strong></span>
          <span>Dokumen: <strong>{{ ringkasan.dokumen.toLocaleString('id-ID') }}</strong></span>
          <span>Nilai: <strong>{{ formatRp(ringkasan.nilai) }}</strong></span>
          <span>Sudah SP2D: <strong>{{ ringkasan.dokumenSp2d.toLocaleString('id-ID') }}</strong> dokumen &bull; {{ formatRp(ringkasan.nilaiSp2d) }}</span>
          <span v-if="ringkasan.dokumen - ringkasan.dokumenSp2d > 0" style="color:#e6a23c;">
            Belum SP2D: <strong>{{ (ringkasan.dokumen - ringkasan.dokumenSp2d).toLocaleString('id-ID') }}</strong> dokumen
          </span>
        </div>
      </el-card>

      <!-- Matriks kelengkapan -->
      <el-card v-loading="loadingMatriks" style="margin-bottom:16px;">
        <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:10px;">
          <el-icon :size="18" style="color:#409eff;"><Grid /></el-icon>
          <span style="font-size:14px; font-weight:700; color:#303133;">Kelengkapan Dokumen per Unit SKPD &times; Bulan</span>
          <el-tag v-if="jumlahBelumLengkap" type="warning" size="small" effect="light">
            {{ jumlahBelumLengkap }} unit belum lengkap
          </el-tag>
          <el-tag v-else-if="bulanDiperiksa.length" type="success" size="small" effect="light">
            Semua unit lengkap untuk {{ bulanDiperiksa.length }} bulan
          </el-tag>
          <el-checkbox v-model="hanyaBelumLengkap" size="small" style="margin-left:6px;">
            Hanya yang belum lengkap
          </el-checkbox>
          <el-button text size="small" @click="tampilkanMatriks = !tampilkanMatriks" style="margin-left:auto;">
            {{ tampilkanMatriks ? 'Sembunyikan' : 'Tampilkan' }}
          </el-button>
        </div>

        <p style="margin:0 0 10px; font-size:12px; color:#909399;">
          Baris = Unit SKPD yang <strong>punya pagu</strong> pada rekening yang disaring — RSUD dan tiap puskesmas
          berdiri sendiri, tidak melebur ke dinas induknya, jadi unit yang dokumennya belum masuk sama sekali tetap
          kelihatan. Angka dalam sel = jumlah dokumen; sel abu = belum ada dokumen.
          Bulan yang sama sekali belum diimport tidak dihitung sebagai kekurangan. Klik sel untuk melihat rinciannya.
          <template v-if="filter.tanggal?.[0] || filter.tanggal?.[1]">
            <br><strong style="color:#e6a23c;">Batas tanggal aktif ({{ labelPeriode }})</strong> — sel hanya menghitung
            dokumen yang tanggal SP2D-nya dalam rentang itu (yang belum SP2D tidak ikut), jadi bulan di luar rentang wajar terlihat kosong.
          </template>
        </p>

        <div v-if="tampilkanMatriks" style="overflow-x:auto;">
          <table class="matriks">
            <thead>
              <tr>
                <th class="lengket kiri">Unit SKPD</th>
                <th
                  v-for="b in BULAN_OPTIONS"
                  :key="b.value"
                  :class="{ mati: !bulanDiperiksa.includes(b.value) }"
                >
                  {{ BULAN_SINGKAT[b.value] }}
                  <div class="jumlah-bulan">
                    {{ bulanDiperiksa.includes(b.value)
                      ? (kelengkapan.perBulan.find(x => x.bulan === b.value)?.skpdAda ?? 0) + ' unit'
                      : '—' }}
                  </div>
                </th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in barisMatriks" :key="row.kodeSubSkpd">
                <td class="lengket kiri nama">
                  <div style="font-weight:600;">{{ row.namaSubSkpd }}</div>
                  <div style="font-size:10px; color:#c0c4cc; font-family:monospace;">
                    {{ row.kodeSubSkpd }}
                    <span v-if="row.pagu" style="color:#909399;"> &bull; pagu {{ formatMio(row.pagu) }}</span>
                    <span v-else style="color:#e6a23c;"> &bull; tanpa pagu</span>
                  </div>
                </td>
                <td
                  v-for="b in BULAN_OPTIONS"
                  :key="b.value"
                  :class="{
                    ada: !!selMatriks(row, b.value),
                    kosong: !selMatriks(row, b.value) && bulanDiperiksa.includes(b.value),
                    mati: !bulanDiperiksa.includes(b.value),
                    aktif: filter.kodeSubSkpd === row.kodeSubSkpd && filter.bulan === b.value,
                  }"
                  @click="klikSel(row, b.value)"
                >
                  <el-tooltip
                    v-if="selMatriks(row, b.value)"
                    :content="`${selMatriks(row, b.value).dokumen} dokumen · ${formatRp(selMatriks(row, b.value).nilai)} · ${selMatriks(row, b.value).dokumenSp2d} sudah SP2D`"
                    placement="top"
                  >
                    <span>{{ selMatriks(row, b.value).dokumen }}</span>
                  </el-tooltip>
                  <span v-else>{{ bulanDiperiksa.includes(b.value) ? '—' : '' }}</span>
                </td>
                <td class="total">
                  <div>{{ row.dokumen.toLocaleString('id-ID') }}</div>
                  <div v-if="bulanKosong(row).length" class="kurang">
                    kurang {{ bulanKosong(row).map(b => BULAN_SINGKAT[b]).join(', ') }}
                  </div>
                </td>
              </tr>
              <tr v-if="!barisMatriks.length">
                <td :colspan="14" style="text-align:center; color:#909399; padding:14px;">
                  {{ hanyaBelumLengkap ? 'Semua unit sudah lengkap' : 'Tidak ada unit yang cocok dengan filter' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </el-card>

      <!-- Rekap per rekening -->
      <el-card v-loading="loadingRekap" style="margin-bottom:16px;">
        <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:10px;">
          <el-icon :size="18" style="color:#67c23a;"><Tickets /></el-icon>
          <span style="font-size:14px; font-weight:700; color:#303133;">Rekap per Rekening</span>
          <el-tag size="small" type="info" effect="light">{{ labelPeriode }}</el-tag>
          <el-checkbox
            v-if="jumlahTanpaRealisasi"
            v-model="tampilkanTanpaRealisasi"
            size="small"
            style="margin-left:6px;"
          >
            Tampilkan {{ jumlahTanpaRealisasi }} rekening tanpa realisasi
          </el-checkbox>
          <el-button text size="small" @click="tampilkanRekap = !tampilkanRekap" style="margin-left:auto;">
            {{ tampilkanRekap ? 'Sembunyikan' : 'Tampilkan' }}
          </el-button>
        </div>

        <p style="margin:0 0 10px; font-size:12px; color:#909399;">
          Mengikuti seluruh filter di atas, termasuk bulan dan batas tanggal. Klik header kolom untuk mengurutkan
          (bawaan: nilai realisasi terbesar). Klik baris untuk menambah/melepas rekening itu dari filter — boleh lebih dari satu.
          <strong>Pagu selalu setahun penuh</strong>, jadi % serap pada periode terpotong memang wajar kecil.
        </p>

        <el-table
          v-if="tampilkanRekap"
          :data="barisRekap"
          border
          stripe
          size="small"
          max-height="420"
          show-summary
          :summary-method="totalRekap"
          :default-sort="{ prop: 'nilai', order: 'descending' }"
          :row-class-name="({ row }) => (filter.kodeRekening.includes(row.kode) ? 'baris-aktif' : '')"
          style="width:100%; cursor:pointer;"
          :header-cell-style="{ background:'#f5f7fa', color:'#606266', fontSize:'12px', fontWeight:'600' }"
          @row-click="klikRekening"
        >
          <el-table-column label="Kode Rekening" prop="kode" width="180" sortable>
            <template #default="{ row }">
              <span style="font-family:monospace; font-size:11px; color:#606266;">{{ row.kode }}</span>
            </template>
          </el-table-column>
          <el-table-column label="Nama Rekening" prop="nama" min-width="240" sortable show-overflow-tooltip />
          <el-table-column label="Unit" prop="skpd" width="80" align="center" sortable />
          <el-table-column label="Dokumen" prop="dokumen" width="100" align="right" sortable>
            <template #default="{ row }">
              <span style="font-variant-numeric:tabular-nums;">{{ row.dokumen.toLocaleString('id-ID') }}</span>
              <div v-if="row.dokumen && row.dokumen !== row.dokumenSp2d" style="font-size:10px; color:#e6a23c;">
                {{ (row.dokumen - row.dokumenSp2d).toLocaleString('id-ID') }} blm SP2D
              </div>
            </template>
          </el-table-column>
          <el-table-column label="Nilai Realisasi" prop="nilai" width="160" align="right" sortable>
            <template #default="{ row }">
              <span style="font-family:monospace; font-size:12px; font-variant-numeric:tabular-nums;">
                {{ Number(row.nilai).toLocaleString('id-ID') }}
              </span>
            </template>
          </el-table-column>
          <el-table-column label="Sudah SP2D" prop="nilaiSp2d" width="160" align="right" sortable>
            <template #default="{ row }">
              <span style="font-family:monospace; font-size:12px; color:#909399; font-variant-numeric:tabular-nums;">
                {{ Number(row.nilaiSp2d).toLocaleString('id-ID') }}
              </span>
            </template>
          </el-table-column>
          <el-table-column label="Pagu Setahun" prop="pagu" width="160" align="right" sortable>
            <template #default="{ row }">
              <span
                style="font-family:monospace; font-size:12px; font-variant-numeric:tabular-nums;"
                :style="{ color: row.pagu ? '#606266' : '#e6a23c' }"
              >
                {{ row.pagu ? Number(row.pagu).toLocaleString('id-ID') : 'tanpa pagu' }}
              </span>
            </template>
          </el-table-column>
          <el-table-column label="% Serap" prop="persen" width="110" align="right" sortable>
            <template #default="{ row }">
              <span v-if="row.persen == null" style="color:#c0c4cc;">—</span>
              <span v-else :style="{ color: row.persen > 100 ? '#f56c6c' : '#606266', fontWeight: 600 }">
                {{ row.persen.toFixed(1) }}%
              </span>
            </template>
          </el-table-column>
        </el-table>
      </el-card>

      <!-- Daftar dokumen -->
      <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:10px;">
        <el-radio-group v-model="modeTabel" size="small">
          <el-radio-button value="rekening">Per rekening</el-radio-button>
          <el-radio-button value="sp2d">Per SP2D</el-radio-button>
        </el-radio-group>
        <span v-if="modeTabel === 'sp2d'" style="font-size:12px; color:#909399;">
          <strong>{{ total.toLocaleString('id-ID') }}</strong> SP2D &bull; nilai SP2D {{ formatRp(totalNilaiSp2d) }}.
          Dokumen yang belum SP2D tidak tampil di sini. Tombol Rincian membuka rekening-rekening di SP2D itu.
        </span>
      </div>

      <el-table
        v-if="modeTabel === 'rekening'"
        v-loading="loadingTabel"
        :data="rows"
        border
        stripe
        size="small"
        style="width:100%;"
        :header-cell-style="{ background:'#f5f7fa', color:'#606266', fontSize:'12px', fontWeight:'600' }"
        @sort-change="gantiUrutan"
      >
        <el-table-column type="index" :index="(currentPage - 1) * pageSize + 1" label="No" width="55" align="center" />
        <el-table-column label="Bulan" prop="bulan" width="80" align="center" sortable="custom">
          <template #default="{ row }">
            <el-tag size="small" type="info" effect="plain">{{ BULAN_SINGKAT[row.bulan] || '—' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="Unit SKPD" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">
            <div style="font-size:12px;">{{ row.nama_sub_skpd || row.nama_skpd }}</div>
            <div style="font-family:monospace; font-size:10px; color:#c0c4cc;">{{ row.kode_sub_skpd }}</div>
          </template>
        </el-table-column>
        <el-table-column label="Kode Sub Kegiatan" prop="kode_sub_kegiatan" width="170">
          <template #default="{ row }">
            <span style="font-family:monospace; font-size:11px; color:#606266;">{{ row.kode_sub_kegiatan }}</span>
          </template>
        </el-table-column>
        <el-table-column label="Nama Sub Kegiatan" prop="nama_sub_kegiatan" min-width="200" show-overflow-tooltip />
        <el-table-column label="Kode Rekening" prop="kode_rekening" width="170" sortable="custom">
          <template #default="{ row }">
            <span style="font-family:monospace; font-size:11px; color:#606266;">{{ row.kode_rekening }}</span>
          </template>
        </el-table-column>
        <el-table-column label="Nama Rekening" prop="nama_rekening" min-width="220" show-overflow-tooltip />
        <el-table-column label="Jenis" prop="jenis_dokumen" width="70" align="center">
          <template #default="{ row }">
            <el-tag size="small" type="info">{{ row.jenis_dokumen }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="Tanggal Dokumen" prop="tanggal_dokumen" width="150" sortable="custom">
          <template #default="{ row }">{{ formatTanggal(row.tanggal_dokumen) || '—' }}</template>
        </el-table-column>
        <el-table-column label="Keterangan" prop="keterangan_dokumen" min-width="200" show-overflow-tooltip />
        <el-table-column label="Nilai Realisasi" prop="nilai_realisasi" width="170" align="right" sortable="custom">
          <template #default="{ row }">
            <span style="font-family:monospace; font-size:12px; font-variant-numeric:tabular-nums;">
              {{ Number(row.nilai_realisasi || 0).toLocaleString('id-ID') }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="Nomor SP2D" prop="nomor_sp2d" width="220" show-overflow-tooltip>
          <template #default="{ row }">
            <span style="font-family:monospace; font-size:11px; color:#606266;">{{ row.nomor_sp2d || '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="Tanggal SP2D" prop="tanggal_sp2d" width="140" sortable="custom">
          <template #default="{ row }">{{ formatTanggal(row.tanggal_sp2d) || '—' }}</template>
        </el-table-column>
      </el-table>

      <!-- Per SP2D: nilai realisasi dijumlah dari baris yang lolos filter, nilai
           SP2D utuh dari SIPD. Untuk LS tanpa filter rekening keduanya sama;
           untuk UP/GU/TU baris di bawahnya adalah TBP yang dibelanjakan dari
           uang SP2D itu, jadi wajar berbeda. -->
      <el-table
        v-else
        v-loading="loadingTabel"
        :data="rows"
        border
        stripe
        size="small"
        style="width:100%;"
        :header-cell-style="{ background:'#f5f7fa', color:'#606266', fontSize:'12px', fontWeight:'600' }"
        @sort-change="gantiUrutan"
      >
        <el-table-column type="index" :index="(currentPage - 1) * pageSize + 1" label="No" width="55" align="center" />
        <el-table-column label="Nomor SP2D" prop="nomor_sp2d" min-width="250" sortable="custom">
          <template #default="{ row }">
            <span style="font-family:monospace; font-size:11px; color:#606266;">{{ row.nomor_sp2d }}</span>
          </template>
        </el-table-column>
        <el-table-column label="Tanggal SP2D" prop="tanggal_sp2d" width="130" sortable="custom">
          <template #default="{ row }">{{ formatTanggal(row.tanggal_sp2d) || '—' }}</template>
        </el-table-column>
        <el-table-column label="Transaksi" prop="jenis_transaksi" width="90" align="center">
          <template #default="{ row }">
            <el-tag size="small" type="info">{{ row.jenis_transaksi || '—' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="Unit SKPD" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">
            <template v-if="row.unit === 1">
              <div style="font-size:12px;">{{ row.nama_sub_skpd }}</div>
              <div style="font-family:monospace; font-size:10px; color:#c0c4cc;">{{ row.kode_sub_skpd }}</div>
            </template>
            <span v-else style="font-size:12px; color:#909399;">{{ row.unit }} unit</span>
          </template>
        </el-table-column>
        <el-table-column label="Dokumen" prop="dokumen" width="95" align="center" sortable="custom" />
        <el-table-column label="Rekening" prop="baris" width="95" align="center" sortable="custom" />
        <el-table-column label="Keterangan" prop="keterangan" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">
            <span v-if="row.keterangan">{{ row.keterangan }}</span>
            <span v-else style="color:#c0c4cc;">{{ row.dokumen }} dokumen</span>
          </template>
        </el-table-column>
        <el-table-column label="Nilai Realisasi" prop="nilai" width="170" align="right" sortable="custom">
          <template #default="{ row }">
            <span style="font-family:monospace; font-size:12px; font-variant-numeric:tabular-nums;">
              {{ Number(row.nilai).toLocaleString('id-ID') }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="Nilai SP2D" prop="nilai_sp2d" width="170" align="right" sortable="custom">
          <template #default="{ row }">
            <el-tooltip v-if="Math.abs(row.nilai - row.nilai_sp2d) >= 1" placement="top"
              :content="`Selisih dengan realisasi yang tampil: ${formatRp(row.nilai_sp2d - row.nilai)}`">
              <span style="font-family:monospace; font-size:12px; font-variant-numeric:tabular-nums; color:#e6a23c;">
                {{ Number(row.nilai_sp2d).toLocaleString('id-ID') }}
              </span>
            </el-tooltip>
            <span v-else style="font-family:monospace; font-size:12px; font-variant-numeric:tabular-nums;">
              {{ Number(row.nilai_sp2d).toLocaleString('id-ID') }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="" width="80" align="center">
          <template #default="{ row }">
            <el-button size="small" text type="primary" @click="lihatRincianSp2d(row)">Rincian</el-button>
          </template>
        </el-table-column>
      </el-table>

      <el-pagination
        v-model:current-page="currentPage"
        v-model:page-size="pageSize"
        :page-sizes="[20, 50, 100, 200]"
        :total="total"
        layout="total, sizes, prev, pager, next"
        background
        style="margin-top:16px; justify-content:flex-end; display:flex;"
      />
    </template>
  </div>
</template>

<style scoped>
.matriks {
  border-collapse: separate;
  border-spacing: 0;
  font-size: 12px;
  width: 100%;
}
.matriks th,
.matriks td {
  border-bottom: 1px solid #ebeef5;
  border-right: 1px solid #ebeef5;
  padding: 5px 6px;
  text-align: center;
  white-space: nowrap;
}
.matriks thead th {
  background: #f5f7fa;
  color: #606266;
  font-weight: 600;
  font-size: 11px;
  position: sticky;
  top: 0;
  z-index: 2;
}
.matriks th.lengket,
.matriks td.lengket {
  position: sticky;
  left: 0;
  z-index: 3;
  background: #fff;
  text-align: left;
  min-width: 240px;
  max-width: 300px;
}
.matriks thead th.lengket {
  background: #f5f7fa;
  z-index: 4;
}
.matriks td.nama {
  white-space: normal;
  line-height: 1.3;
  font-size: 12px;
}
.matriks .jumlah-bulan {
  font-weight: 400;
  font-size: 10px;
  color: #c0c4cc;
}
.matriks td.ada {
  background: #f0f9eb;
  color: #529b2e;
  font-weight: 600;
  cursor: pointer;
}
.matriks td.kosong {
  background: #fef0f0;
  color: #f89898;
  cursor: pointer;
}
.matriks td.mati {
  background: #fafafa;
  color: #dcdfe6;
}
.matriks thead th.mati {
  color: #c0c4cc;
}
.matriks td.aktif {
  outline: 2px solid #409eff;
  outline-offset: -2px;
}
.matriks td.ada:hover,
.matriks td.kosong:hover {
  filter: brightness(0.96);
}
.matriks td.total {
  font-weight: 600;
  color: #303133;
  background: #fafcff;
}
:deep(.baris-aktif) > td {
  background: #ecf5ff !important;
}
.matriks td.total .kurang {
  font-weight: 400;
  font-size: 10px;
  color: #e6a23c;
}
</style>
