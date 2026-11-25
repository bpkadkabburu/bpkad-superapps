<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import ExcelJS from 'exceljs'
import { ElMessage } from 'element-plus'
import { Search } from '@element-plus/icons-vue'
import api from '../utils/api.js'

const route = useRoute()
const tahun = computed(() => route.params.tahun)

const loading = ref(false)
const results = ref([])
// Batas bulan realisasi SPP/SP2D (null = setahun). AKLAP tidak terpengaruh.
const bulanSampai = ref(null)
const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
const REAL_FIELDS = ['realisasiSpp', 'realisasiSp2d', 'realisasiAklap', 'estimasiSp2d']
const openBidang = ref([])
// Kata kunci pencarian per bidang: { [namaBidang]: string }
const searchByBidang = reactive({})

async function load() {
  loading.value = true
  try {
    const params = { tahun: tahun.value }
    if (bulanSampai.value) params.bulanSampai = bulanSampai.value
    const { data } = await api.get('/mapping-pmk', { params })
    const pertama = !results.value.length
    results.value = data.results || []
    // Buka semua bidang secara default (hanya saat muat pertama, supaya ganti
    // bulan tidak membuka ulang bidang yang sudah ditutup).
    if (pertama) openBidang.value = [...new Set(results.value.map(r => bidangName(r)))]
  } catch {
    results.value = []
  } finally {
    loading.value = false
  }
}

onMounted(load)

function emptyAgg(extra) {
  return { ...extra, totalPagu: 0, realisasiSpp: 0, realisasiSp2d: 0, realisasiAklap: 0, estimasiSp2d: 0 }
}
function addAgg(target, row) {
  target.totalPagu += row.paguIndikatif
  for (const f of REAL_FIELDS) target[f] += row[f] || 0
}

function bidangName(row) {
  return (row.bidang && row.bidang !== '-') ? row.bidang : 'Tidak Terpetakan'
}

// Kelompokkan seluruh baris per bidang (tanpa filter).
const rowsByBidang = computed(() => {
  const map = new Map()
  for (const row of results.value) {
    const b = bidangName(row)
    if (!map.has(b)) map.set(b, [])
    map.get(b).push(row)
  }
  return map
})

// Satu kartu per bidang. Sebaran, breakdown, & total memakai data penuh bidang.
const bidangCards = computed(() => {
  const cards = []
  for (const [bidang, allRows] of rowsByBidang.value) {
    const perSD = new Map()
    const perOPDSD = new Map()
    const sum = emptyAgg({})
    for (const row of allRows) {
      addAgg(sum, row)

      const sdKey = row.kodeSumberDana
      if (!perSD.has(sdKey)) {
        perSD.set(sdKey, emptyAgg({ kodeSumberDana: row.kodeSumberDana, sumberDana: row.sumberDana }))
      }
      addAgg(perSD.get(sdKey), row)

      const opdSDKey = `${row.namaOPD}||${row.kodeSumberDana}`
      if (!perOPDSD.has(opdSDKey)) {
        perOPDSD.set(opdSDKey, emptyAgg({ namaOPD: row.namaOPD, kodeSumberDana: row.kodeSumberDana, sumberDana: row.sumberDana }))
      }
      addAgg(perOPDSD.get(opdSDKey), row)
    }

    cards.push({
      bidang,
      total: sum.totalPagu,
      sum,
      allRows,
      allCount: allRows.length,
      perSDList: Array.from(perSD.values()).sort((a, b) => b.totalPagu - a.totalPagu),
      perOPDSDList: Array.from(perOPDSD.values()).sort((a, b) => {
        const opdCmp = a.namaOPD.localeCompare(b.namaOPD, 'id')
        return opdCmp !== 0 ? opdCmp : b.totalPagu - a.totalPagu
      }),
    })
  }
  return cards.sort((a, b) => a.bidang.localeCompare(b.bidang, 'id'))
})

// Pencarian hanya menyaring tabel Detail per Subkegiatan pada bidang bersangkutan.
function isSearching(info) {
  return !!(searchByBidang[info.bidang] || '').trim()
}
function detailRows(info) {
  const q = (searchByBidang[info.bidang] || '').trim().toLowerCase()
  if (!q) return info.allRows
  return info.allRows.filter(r =>
    r.kode?.toLowerCase().includes(q) ||
    r.subKegiatan?.toLowerCase().includes(q)
  )
}

const grand = computed(() => {
  const g = emptyAgg({})
  for (const r of results.value) addAgg(g, r)
  return g
})

const labelBulan = computed(() => bulanSampai.value ? `s.d. ${NAMA_BULAN[bulanSampai.value - 1]}` : 'Setahun')

// Persentase realisasi SP2D terhadap pagu.
function persen(real, pagu) {
  if (!pagu) return real ? '—' : '0%'
  return (Math.round((real / pagu) * 1000) / 10).toLocaleString('id-ID') + '%'
}
function persenColor(real, pagu) {
  if (!pagu) return '#909399'
  const p = real / pagu
  if (p > 1.0001) return '#f56c6c'
  if (p >= 0.75) return '#67c23a'
  if (p >= 0.4) return '#e6a23c'
  return '#909399'
}

// Footer jumlah untuk tabel ringkasan (kolom berurutan sesuai template).
function summaryOf(firstLabelCols) {
  return ({ columns, data }) => columns.map((col, i) => {
    if (i === 0) return 'Jumlah'
    if (i < firstLabelCols) return ''
    const key = col.property || col.columnKey
    if (key === 'persen') {
      const pagu = data.reduce((s, r) => s + (r.totalPagu ?? r.paguIndikatif ?? 0), 0)
      const real = data.reduce((s, r) => s + (r.realisasiSp2d || 0), 0)
      return persen(real, pagu)
    }
    if (!key) return ''
    return formatRp(data.reduce((s, r) => s + (r[key] || 0), 0))
  })
}
const summarySD = summaryOf(2)
const summaryOPD = summaryOf(3)
const summaryDetail = summaryOf(5)

function formatRp(val) {
  if (!val || isNaN(Number(val))) return 'Rp 0'
  return 'Rp ' + Number(val).toLocaleString('id-ID')
}

async function exportExcelBidang(info) {
  const rows = info.allRows || []
  if (!rows.length) {
    ElMessage.warning('Tidak ada data untuk diekspor')
    return
  }
  loading.value = true
  try {
    const workbook = new ExcelJS.Workbook()
    const headerStyle = (row) => {
      row.font = { bold: true, name: 'Calibri', size: 9 }
      row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } }
    }
    const rasio = (real, pagu) => (pagu ? real / pagu : null)
    const formatBaris = (r, paguKey) => {
      r.font = { name: 'Calibri', size: 9 }
      for (const k of [paguKey, 'realisasiSpp', 'realisasiSp2d', 'realisasiAklap', 'estimasiSp2d']) {
        r.getCell(k).numFmt = '#,##0'
      }
      r.getCell('persen').numFmt = '0.0%'
    }

    // Sheet 1: Sebaran per Sumber Dana
    const sheetSD = workbook.addWorksheet('SEBARAN SUMBER DANA')
    sheetSD.columns = [
      { header: 'Kode Sumber Dana', key: 'kodeSumberDana', width: 22 },
      { header: 'Sumber Dana', key: 'sumberDana', width: 35 },
      { header: 'Total Pagu (Rp)', key: 'totalPagu', width: 22 },
      { header: 'Realisasi SPP (Rp)', key: 'realisasiSpp', width: 22 },
      { header: 'Realisasi SP2D (Rp)', key: 'realisasiSp2d', width: 22 },
      { header: '% SP2D', key: 'persen', width: 10 },
      { header: 'Realisasi AKLAP (Rp)', key: 'realisasiAklap', width: 22 },
      { header: 'Bagian SP2D Estimasi (Rp)', key: 'estimasiSp2d', width: 24 },
    ]
    headerStyle(sheetSD.getRow(1))
    for (const row of info.perSDList) {
      const r = sheetSD.addRow({ ...row, persen: rasio(row.realisasiSp2d, row.totalPagu) })
      formatBaris(r, 'totalPagu')
    }

    // Sheet 2: Breakdown per OPD per SD
    const sheetBreakdown = workbook.addWorksheet('BREAKDOWN OPD')
    sheetBreakdown.columns = [
      { header: 'Nama OPD', key: 'namaOPD', width: 32 },
      { header: 'Kode Sumber Dana', key: 'kodeSumberDana', width: 22 },
      { header: 'Sumber Dana', key: 'sumberDana', width: 35 },
      { header: 'Total Pagu (Rp)', key: 'totalPagu', width: 22 },
      { header: 'Realisasi SPP (Rp)', key: 'realisasiSpp', width: 22 },
      { header: 'Realisasi SP2D (Rp)', key: 'realisasiSp2d', width: 22 },
      { header: '% SP2D', key: 'persen', width: 10 },
      { header: 'Realisasi AKLAP (Rp)', key: 'realisasiAklap', width: 22 },
      { header: 'Bagian SP2D Estimasi (Rp)', key: 'estimasiSp2d', width: 24 },
    ]
    headerStyle(sheetBreakdown.getRow(1))
    for (const row of info.perOPDSDList) {
      const r = sheetBreakdown.addRow({ ...row, persen: rasio(row.realisasiSp2d, row.totalPagu) })
      formatBaris(r, 'totalPagu')
    }

    // Sheet 3: Detail per Subkegiatan
    const sheetDetail = workbook.addWorksheet('DETAIL SUBKEGIATAN')
    sheetDetail.columns = [
      { header: 'Nama OPD', key: 'namaOPD', width: 32 },
      { header: 'Kode', key: 'kode', width: 20 },
      { header: 'Sub Kegiatan', key: 'subKegiatan', width: 45 },
      { header: 'Kode Sumber Dana', key: 'kodeSumberDana', width: 22 },
      { header: 'Sumber Dana', key: 'sumberDana', width: 35 },
      { header: 'Pagu (Rp)', key: 'paguIndikatif', width: 22 },
      { header: 'Realisasi SPP (Rp)', key: 'realisasiSpp', width: 22 },
      { header: 'Realisasi SP2D (Rp)', key: 'realisasiSp2d', width: 22 },
      { header: '% SP2D', key: 'persen', width: 10 },
      { header: 'Realisasi AKLAP (Rp)', key: 'realisasiAklap', width: 22 },
      { header: 'Bagian SP2D Estimasi (Rp)', key: 'estimasiSp2d', width: 24 },
      { header: 'Bidang', key: 'bidang', width: 25 },
    ]
    headerStyle(sheetDetail.getRow(1))
    for (const item of rows) {
      const r = sheetDetail.addRow({ ...item, persen: rasio(item.realisasiSp2d, item.paguIndikatif) })
      formatBaris(r, 'paguIndikatif')
    }

    const buffer = await workbook.xlsx.writeBuffer()
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `REKAP PMK ${tahun.value} - Bidang ${info.bidang} - Realisasi ${labelBulan.value}.xlsx`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    ElMessage.success(`Bidang ${info.bidang} berhasil diekspor (3 sheet)`)
  } catch (err) {
    ElMessage.error('Gagal ekspor: ' + err.message)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div v-loading="loading">
    <div style="margin-bottom: 20px;">
      <h2 style="margin: 0; font-size: 18px; font-weight: 700; color: #303133;">Rekap PMK</h2>
      <p style="margin: 4px 0 0; color: #909399; font-size: 13px;">
        Kompilasi pagu &amp; realisasi per bidang PMK &bull; sumber: Referensi Subkegiatan PMK &times; Anggaran Rekap &times; Dokumen Realisasi &amp; AKLAP
      </p>
    </div>

    <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 12px; flex-wrap: wrap;">
      <span style="font-size: 13px; color: #606266;">Realisasi SPP/SP2D</span>
      <el-select
        v-model="bulanSampai"
        placeholder="Setahun"
        clearable
        size="default"
        style="width: 180px;"
        @change="load"
      >
        <el-option v-for="(nama, i) in NAMA_BULAN" :key="i" :label="`s.d. ${nama}`" :value="i + 1" />
      </el-select>
      <span style="font-size: 12px; color: #909399;">AKLAP selalu setahun (dokumen AKLAP tidak berrincian bulan).</span>
    </div>

    <el-card v-if="results.length" shadow="never" style="margin-bottom: 16px; border: 1px solid #e4e7ed;">
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 16px;">
        <div>
          <div style="font-size: 12px; color: #67c23a; font-weight: 600;">Total Pagu Belanja (masuk PMK)</div>
          <div style="font-size: 20px; font-weight: 700; font-variant-numeric: tabular-nums;">{{ formatRp(grand.totalPagu) }}</div>
        </div>
        <div>
          <div style="font-size: 12px; color: #409eff; font-weight: 600;">Realisasi SPP ({{ labelBulan }})</div>
          <div style="font-size: 20px; font-weight: 700; font-variant-numeric: tabular-nums;">{{ formatRp(grand.realisasiSpp) }}</div>
        </div>
        <div>
          <div style="font-size: 12px; color: #e6a23c; font-weight: 600;">Realisasi SP2D ({{ labelBulan }})</div>
          <div style="font-size: 20px; font-weight: 700; font-variant-numeric: tabular-nums;">
            {{ formatRp(grand.realisasiSp2d) }}
            <span :style="{ fontSize: '13px', color: persenColor(grand.realisasiSp2d, grand.totalPagu) }">{{ persen(grand.realisasiSp2d, grand.totalPagu) }}</span>
          </div>
        </div>
        <div>
          <div style="font-size: 12px; color: #9254de; font-weight: 600;">Realisasi AKLAP (setahun)</div>
          <div style="font-size: 20px; font-weight: 700; font-variant-numeric: tabular-nums;">
            {{ formatRp(grand.realisasiAklap) }}
            <span :style="{ fontSize: '13px', color: persenColor(grand.realisasiAklap, grand.totalPagu) }">{{ persen(grand.realisasiAklap, grand.totalPagu) }}</span>
          </div>
        </div>
        <div>
          <div style="font-size: 12px; color: #909399;">Jumlah Bidang</div>
          <div style="font-size: 20px; font-weight: 700;">{{ bidangCards.length }}</div>
        </div>
      </div>
      <div v-if="grand.estimasiSp2d" style="margin-top: 10px; font-size: 12px; color: #909399; line-height: 1.6;">
        Dokumen realisasi SIPD tidak menyimpan sumber dana, jadi realisasi diatribusikan lewat anggarannya
        (Unit SKPD + Sub Kegiatan + kode rekening). Rekening yang anggarannya dari beberapa sumber dana dibagi
        proporsional terhadap pagu: {{ formatRp(grand.estimasiSp2d) }} dari {{ formatRp(grand.realisasiSp2d) }}
        realisasi SP2D ({{ persen(grand.estimasiSp2d, grand.realisasiSp2d) }}) adalah hasil pembagian ini.
        Total per OPD &amp; per sub kegiatan tetap pasti; yang estimasi hanya pemecahannya per sumber dana.
      </div>
    </el-card>

    <el-empty
      v-if="!loading && !results.length"
      description="Belum ada data. Pastikan Referensi Subkegiatan PMK dan Anggaran Rekap sudah diisi untuk tahun ini."
      :image-size="120"
    />

    <el-collapse v-else v-model="openBidang" style="border: none; background: transparent;">
      <div
        v-for="info in bidangCards"
        :key="info.bidang"
        style="margin-bottom: 16px; border: 1px solid #e4e7ed; border-radius: 4px; overflow: hidden; background: #fff; box-shadow: 0 2px 4px rgba(0,0,0,0.06);"
      >
        <el-collapse-item :name="info.bidang" style="border: none;">
          <template #title>
            <div style="display: flex; align-items: center; justify-content: space-between; width: 100%; padding-right: 12px;">
              <span style="font-size: 15px; font-weight: 700; color: #303133;">
                Bidang {{ info.bidang }}
                <span style="font-size: 13px; font-weight: 500; color: #909399; margin-left: 8px;">{{ formatRp(info.total) }}</span>
                <span style="font-size: 12px; font-weight: 500; color: #909399; margin-left: 10px;">
                  SP2D {{ formatRp(info.sum.realisasiSp2d) }}
                  <b :style="{ color: persenColor(info.sum.realisasiSp2d, info.total) }">{{ persen(info.sum.realisasiSp2d, info.total) }}</b>
                </span>
              </span>
              <div @click.stop>
                <el-button type="success" size="small" :loading="loading" @click.stop="exportExcelBidang(info)">
                  Export Excel
                </el-button>
              </div>
            </div>
          </template>

          <div style="padding: 0 16px 16px;">
            <!-- Sebaran per Sumber Dana -->
            <div style="margin-bottom: 12px;">
              <div style="font-size: 11px; font-weight: 600; margin-bottom: 5px; color: #606266; text-transform: uppercase; letter-spacing: 0.5px;">Sebaran per Sumber Dana</div>
              <el-table :data="info.perSDList" size="small" border max-height="260" show-summary :summary-method="summarySD" style="width: 100%;">
                <el-table-column prop="kodeSumberDana" label="Kode SD" width="165" show-overflow-tooltip />
                <el-table-column prop="sumberDana" label="Sumber Dana" min-width="200" show-overflow-tooltip />
                <el-table-column prop="totalPagu" label="Pagu (Rp)" width="170" align="right">
                  <template #default="{ row }">{{ formatRp(row.totalPagu) }}</template>
                </el-table-column>
                <el-table-column prop="realisasiSpp" label="SPP (Rp)" width="160" align="right">
                  <template #default="{ row }">{{ formatRp(row.realisasiSpp) }}</template>
                </el-table-column>
                <el-table-column prop="realisasiSp2d" label="SP2D (Rp)" width="170" align="right">
                  <template #default="{ row }">
                    {{ formatRp(row.realisasiSp2d) }}
                    <el-tooltip v-if="row.estimasiSp2d" :content="`${formatRp(row.estimasiSp2d)} hasil pembagian proporsional antar sumber dana`" placement="top">
                      <span style="color: #e6a23c; cursor: help;">*</span>
                    </el-tooltip>
                  </template>
                </el-table-column>
                <el-table-column column-key="persen" label="% SP2D" width="80" align="right">
                  <template #default="{ row }">
                    <span :style="{ color: persenColor(row.realisasiSp2d, row.totalPagu), fontWeight: 600 }">{{ persen(row.realisasiSp2d, row.totalPagu) }}</span>
                  </template>
                </el-table-column>
                <el-table-column prop="realisasiAklap" label="AKLAP (Rp)" width="160" align="right">
                  <template #default="{ row }">{{ formatRp(row.realisasiAklap) }}</template>
                </el-table-column>
              </el-table>
            </div>

            <!-- Breakdown per OPD per SD -->
            <div style="margin-bottom: 12px;">
              <div style="font-size: 11px; font-weight: 600; margin-bottom: 5px; color: #606266; text-transform: uppercase; letter-spacing: 0.5px;">Breakdown per OPD per Sumber Dana</div>
              <el-table :data="info.perOPDSDList" size="small" border max-height="260" show-summary :summary-method="summaryOPD" style="width: 100%;">
                <el-table-column prop="namaOPD" label="Nama OPD" min-width="200" show-overflow-tooltip fixed="left" />
                <el-table-column prop="kodeSumberDana" label="Kode SD" width="120" />
                <el-table-column prop="sumberDana" label="Sumber Dana" min-width="180" show-overflow-tooltip />
                <el-table-column prop="totalPagu" label="Pagu (Rp)" width="170" align="right">
                  <template #default="{ row }">{{ formatRp(row.totalPagu) }}</template>
                </el-table-column>
                <el-table-column prop="realisasiSpp" label="SPP (Rp)" width="160" align="right">
                  <template #default="{ row }">{{ formatRp(row.realisasiSpp) }}</template>
                </el-table-column>
                <el-table-column prop="realisasiSp2d" label="SP2D (Rp)" width="170" align="right">
                  <template #default="{ row }">
                    {{ formatRp(row.realisasiSp2d) }}
                    <el-tooltip v-if="row.estimasiSp2d" :content="`${formatRp(row.estimasiSp2d)} hasil pembagian proporsional antar sumber dana`" placement="top">
                      <span style="color: #e6a23c; cursor: help;">*</span>
                    </el-tooltip>
                  </template>
                </el-table-column>
                <el-table-column column-key="persen" label="% SP2D" width="80" align="right">
                  <template #default="{ row }">
                    <span :style="{ color: persenColor(row.realisasiSp2d, row.totalPagu), fontWeight: 600 }">{{ persen(row.realisasiSp2d, row.totalPagu) }}</span>
                  </template>
                </el-table-column>
                <el-table-column prop="realisasiAklap" label="AKLAP (Rp)" width="160" align="right">
                  <template #default="{ row }">{{ formatRp(row.realisasiAklap) }}</template>
                </el-table-column>
              </el-table>
            </div>

            <!-- Detail per Subkegiatan (dengan pencarian khusus bidang ini) -->
            <div>
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 6px; flex-wrap: wrap;">
                <div style="font-size: 11px; font-weight: 600; color: #606266; text-transform: uppercase; letter-spacing: 0.5px;">
                  Detail per Subkegiatan
                  <span style="font-weight: 400; color: #909399; margin-left: 6px;">
                    <template v-if="isSearching(info)">{{ detailRows(info).length }} dari {{ info.allCount }} baris</template>
                    <template v-else>({{ info.allCount }} baris)</template>
                  </span>
                </div>
                <el-input
                  v-model="searchByBidang[info.bidang]"
                  placeholder="Cari kode / nama sub kegiatan..."
                  :prefix-icon="Search"
                  clearable
                  size="small"
                  style="max-width: 320px;"
                />
              </div>
              <el-table :data="detailRows(info)" size="small" border max-height="400" show-summary :summary-method="summaryDetail" style="width: 100%;">
                <el-table-column prop="namaOPD" label="Nama OPD" width="200" fixed="left" show-overflow-tooltip />
                <el-table-column prop="kode" label="Kode" width="148" show-overflow-tooltip />
                <el-table-column prop="subKegiatan" label="Sub Kegiatan" min-width="260" show-overflow-tooltip />
                <el-table-column prop="kodeSumberDana" label="Kode SD" width="110" />
                <el-table-column prop="sumberDana" label="Sumber Dana" min-width="180" show-overflow-tooltip />
                <el-table-column prop="paguIndikatif" label="Pagu (Rp)" width="165" align="right">
                  <template #default="{ row }">{{ formatRp(row.paguIndikatif) }}</template>
                </el-table-column>
                <el-table-column prop="realisasiSpp" label="SPP (Rp)" width="160" align="right">
                  <template #default="{ row }">{{ formatRp(row.realisasiSpp) }}</template>
                </el-table-column>
                <el-table-column prop="realisasiSp2d" label="SP2D (Rp)" width="170" align="right">
                  <template #default="{ row }">
                    {{ formatRp(row.realisasiSp2d) }}
                    <el-tooltip v-if="row.estimasiSp2d" :content="`${formatRp(row.estimasiSp2d)} hasil pembagian proporsional antar sumber dana`" placement="top">
                      <span style="color: #e6a23c; cursor: help;">*</span>
                    </el-tooltip>
                  </template>
                </el-table-column>
                <el-table-column column-key="persen" label="% SP2D" width="80" align="right">
                  <template #default="{ row }">
                    <span :style="{ color: persenColor(row.realisasiSp2d, row.paguIndikatif), fontWeight: 600 }">{{ persen(row.realisasiSp2d, row.paguIndikatif) }}</span>
                  </template>
                </el-table-column>
                <el-table-column prop="realisasiAklap" label="AKLAP (Rp)" width="160" align="right">
                  <template #default="{ row }">{{ formatRp(row.realisasiAklap) }}</template>
                </el-table-column>
                <template #empty>
                  <span style="color: #909399;">Tidak ada sub kegiatan yang cocok.</span>
                </template>
              </el-table>
            </div>
          </div>
        </el-collapse-item>
      </div>
    </el-collapse>
  </div>
</template>

<style scoped>
:deep(.el-collapse-item__content) {
  padding: 0;
}
:deep(.el-collapse-item__header) {
  padding: 0 16px;
  height: 52px;
}
</style>
