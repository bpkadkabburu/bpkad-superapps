<script setup>
import { ref, computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Refresh, Search } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import api from '../utils/api.js'

const route = useRoute()
const tahun = computed(() => route.params.tahun)

const data = ref(null)
const memuat = ref(false)
async function muat() {
  memuat.value = true
  try {
    const { data: res } = await api.get('/cek-apbd/modal-penunjang', { params: { tahun: tahun.value } })
    data.value = res
  } catch (e) {
    ElMessage.error('Gagal memuat data: ' + (e?.response?.data?.error || e?.message || e))
  } finally {
    memuat.value = false
  }
}
muat()
watch(tahun, muat)

function formatAngka(val) {
  if (val == null) return '—'
  return Number(val).toLocaleString('id-ID', { maximumFractionDigits: 0 })
}

const cari = ref('')
const baris = computed(() => {
  const q = cari.value.trim().toLowerCase()
  const semua = data.value?.opd || []
  if (!q) return semua
  return semua.filter(o =>
    `${o.kode} ${o.nama} ${o.namaSkpd}`.toLowerCase().includes(q)
    || o.rincian.some(r => `${r.kodeSubKegiatan} ${r.namaSubKegiatan} ${r.namaRekening}`.toLowerCase().includes(q)))
})

const total = computed(() => baris.value.reduce((t, o) => t + o.pagu, 0))

function ringkasTotal({ columns }) {
  return columns.map((col, i) => {
    if (i === 1) return 'TOTAL'
    if (col.columnKey === 'subkeg') return String(baris.value.reduce((t, o) => t + o.jumlahSubKegiatan, 0))
    if (col.columnKey === 'pagu') return formatAngka(total.value)
    return ''
  })
}
</script>

<template>
  <div v-loading="memuat">
    <div style="margin-bottom: 20px;">
      <h2 style="margin: 0; font-size: 18px; font-weight: 700; color: #303133;">Cek Kunci APBD — Belanja Modal di Program Penunjang</h2>
      <p style="margin: 4px 0 0; font-size: 13px; color: #909399;">
        Unit SKPD yang masih menganggarkan <strong>Belanja Modal (5.2)</strong> di
        <strong>Program Penunjang Urusan Pemerintahan Daerah</strong> (kode program X.XX.01), semua sumber dana.
        Buka baris untuk melihat sub kegiatan dan rekeningnya.
      </p>
    </div>

    <el-card style="margin-bottom: 16px;">
      <div style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap;">
        <el-input v-model="cari" :prefix-icon="Search" clearable placeholder="Cari unit, sub kegiatan, rekening…"
          style="width: 320px;" />
        <el-button :icon="Refresh" @click="muat">Muat Ulang</el-button>
        <div style="flex: 1;" />
        <template v-if="data">
          <el-tag :type="baris.length ? 'danger' : 'success'" effect="plain">{{ baris.length }} unit SKPD</el-tag>
          <el-tag type="info" effect="plain">Rp {{ formatAngka(total) }}</el-tag>
        </template>
      </div>
    </el-card>

    <el-card>
      <el-empty v-if="data && !data.opd.length" description="Tidak ada belanja modal di program penunjang tahun ini" />
      <el-table v-else :data="baris" row-key="kode" border size="small" show-summary :summary-method="ringkasTotal"
        :default-sort="{ prop: 'kode', order: 'ascending' }" style="width: 100%;">
        <el-table-column type="expand" width="36">
          <template #default="{ row }">
            <div style="padding: 4px 16px 12px 48px;">
              <el-table :data="row.rincian" size="small" border>
                <el-table-column label="Sub Kegiatan" min-width="300">
                  <template #default="{ row: r }">
                    <span style="color: #909399;">{{ r.kodeSubKegiatan }}</span> {{ r.namaSubKegiatan }}
                  </template>
                </el-table-column>
                <el-table-column label="Rekening" min-width="300">
                  <template #default="{ row: r }">
                    <span style="color: #909399;">{{ r.kodeRekening }}</span> {{ r.namaRekening }}
                  </template>
                </el-table-column>
                <el-table-column label="Sumber Dana" min-width="200" show-overflow-tooltip prop="namaSumberDana" />
                <el-table-column label="Pagu" width="150" align="right">
                  <template #default="{ row: r }">{{ formatAngka(r.pagu) }}</template>
                </el-table-column>
              </el-table>
            </div>
          </template>
        </el-table-column>

        <el-table-column label="Unit SKPD" prop="kode" min-width="360" sortable>
          <template #default="{ row }">
            <div>{{ row.nama }}</div>
            <div style="font-size: 12px; color: #909399;">
              {{ row.kode }}<template v-if="row.namaSkpd && row.namaSkpd !== row.nama"> · {{ row.namaSkpd }}</template>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="Sub Kegiatan" column-key="subkeg" prop="jumlahSubKegiatan" width="120" align="center" sortable />
        <el-table-column label="Pagu Belanja Modal" column-key="pagu" prop="pagu" width="180" align="right" sortable>
          <template #default="{ row }">{{ formatAngka(row.pagu) }}</template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>
