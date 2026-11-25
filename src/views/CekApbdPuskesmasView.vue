<script setup>
import { ref, computed, reactive, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Edit, Refresh, Check, Close, DocumentAdd } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import api from '../utils/api.js'

const route = useRoute()
const tahun = computed(() => route.params.tahun)

const data = ref(null)
const memuat = ref(false)
async function muat() {
  memuat.value = true
  try {
    const { data: res } = await api.get('/cek-apbd/puskesmas', { params: { tahun: tahun.value } })
    data.value = res
  } catch (e) {
    ElMessage.error('Gagal memuat data puskesmas: ' + (e?.response?.data?.error || e?.message || e))
  } finally {
    memuat.value = false
  }
}
muat()
watch(tahun, muat)

const kolom = computed(() => data.value?.kolom || [])

function formatAngka(val) {
  if (val == null) return '—'
  return Number(val).toLocaleString('id-ID', { maximumFractionDigits: 0 })
}
function formatSelisih(val) {
  if (val == null) return '—'
  const n = Number(val)
  if (!n) return '0'
  return (n > 0 ? '+' : '−') + formatAngka(Math.abs(n))
}

// Satu puskesmas aman dikunci kalau tiap kolom yang ada acuannya sudah persis
// sama, dan tidak ada pagu di kolom yang acuannya belum diisi.
function statusPuskesmas(p) {
  const s = Object.values(p.status)
  if (s.some(x => x === 'kurang' || x === 'lebih')) return 'masalah'
  if (s.some(x => x === 'belum_acuan')) return 'belum_acuan'
  if (s.every(x => x === 'kosong')) return 'kosong'
  return 'sesuai'
}
const STATUS = {
  sesuai: { label: 'Sesuai', type: 'success' },
  masalah: { label: 'Tidak sesuai', type: 'danger' },
  belum_acuan: { label: 'Acuan belum lengkap', type: 'warning' },
  kosong: { label: '—', type: 'info' },
}

const baris = computed(() => (data.value?.baris || []).map(p => ({ ...p, statusAkhir: statusPuskesmas(p) })))
const hitung = computed(() => {
  const h = { sesuai: 0, masalah: 0, belum_acuan: 0 }
  for (const p of baris.value) if (h[p.statusAkhir] != null) h[p.statusAkhir]++
  return h
})

// ---- Mode edit ----
const modeEdit = ref(false)
const draf = reactive({}) // `${kodeSubUnit}||${kolom}` -> string angka
const menyimpan = ref(false)

function mulaiEdit() {
  for (const k of Object.keys(draf)) delete draf[k]
  for (const p of data.value?.baris || []) {
    for (const k of kolom.value) {
      const a = p.sel[k.kunci].acuan
      draf[`${p.kodeSubUnit}||${k.kunci}`] = a == null ? '' : String(a)
    }
  }
  modeEdit.value = true
}

async function simpan() {
  menyimpan.value = true
  try {
    const namaPer = new Map((data.value?.baris || []).map(p => [p.kodeSubUnit, p.namaSubUnit]))
    const kirim = Object.entries(draf).map(([kunci, nilai]) => {
      const [kode, sub] = kunci.split('||')
      return { kunci: kode, sub, nama: namaPer.get(kode), nilai: nilai === '' ? null : Number(nilai) }
    })
    await api.put('/cek-apbd/acuan', { tahun: tahun.value, jenis: 'puskesmas', data: kirim })
    modeEdit.value = false
    await muat()
    ElMessage.success('Pagu acuan puskesmas tersimpan.')
  } catch (e) {
    ElMessage.error('Gagal menyimpan: ' + (e?.response?.data?.error || e?.message || e))
  } finally {
    menyimpan.value = false
  }
}

const ribuan = (v) => (v === '' || v == null) ? '' : String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const hanyaAngka = (v) => String(v ?? '').replace(/\D/g, '')

// ---- Tempel dari Excel ----
// Baris: Nama Puskesmas <tab> nilai per kolom sesuai urutan kolom di layar.
// Puskesmas dicocokkan lewat nama (tanpa kata "Puskesmas"/"PKM", huruf besar-
// kecil diabaikan), karena tabel dari Dinkes biasanya tidak memuat kode Unit.
const dialogTempel = ref(false)
const teksTempel = ref('')

const normalNama = (s) => String(s ?? '').toLowerCase().replace(/\b(puskesmas|pkm|uptd)\b/g, '').replace(/[^a-z0-9]/g, '')

function parseNilai(s) {
  const t = String(s ?? '').trim()
  if (!t || t === '-') return '0'
  // Buang pecahan desimal 1–2 digit di belakang (",00" atau ".00").
  const tanpaDesimal = t.replace(/[.,]\d{1,2}$/, '')
  const angka = tanpaDesimal.replace(/\D/g, '')
  return angka || null
}

function terapkanTempel() {
  const peta = new Map((data.value?.baris || []).map(p => [normalNama(p.namaSubUnit), p]))
  const takCocok = []
  let terisi = 0
  if (!modeEdit.value) mulaiEdit()
  for (const line of teksTempel.value.split(/\r?\n/)) {
    if (!line.trim()) continue
    const sel = line.split('\t')
    const p = peta.get(normalNama(sel[0]))
    if (!p) {
      // Baris judul/total dilewati diam-diam kalau tidak ada angkanya.
      if (sel.slice(1).some(x => parseNilai(x) && parseNilai(x) !== '0')) takCocok.push(sel[0].trim())
      continue
    }
    kolom.value.forEach((k, i) => {
      if (sel[i + 1] === undefined) return
      const n = parseNilai(sel[i + 1])
      if (n != null) draf[`${p.kodeSubUnit}||${k.kunci}`] = n
    })
    terisi++
  }
  dialogTempel.value = false
  teksTempel.value = ''
  if (takCocok.length) ElMessage.warning(`${terisi} puskesmas terisi. Tidak dikenali: ${takCocok.join(', ')}`)
  else ElMessage.success(`${terisi} puskesmas terisi. Periksa lalu klik Simpan.`)
}

const urutanKolomTempel = computed(() => ['Nama Puskesmas', ...kolom.value.map(k => k.label)].join(' → '))

// ---- Baris total ----
function ringkasTotal({ columns }) {
  return columns.map((col, i) => {
    if (i === 1) return 'TOTAL'
    const m = /^(acuan|terinput|selisih)-(.+)$/.exec(col.columnKey || '')
    if (!m) return ''
    const [, jenis, k] = m
    const vals = baris.value.map(p => p.sel[k]?.[jenis])
    if (jenis !== 'terinput' && vals.every(v => v == null)) return '—'
    const total = vals.reduce((t, v) => t + (v || 0), 0)
    return jenis === 'selisih' ? formatSelisih(total) : formatAngka(total)
  })
}
</script>

<template>
  <div v-loading="memuat">
    <div style="margin-bottom: 20px;">
      <h2 style="margin: 0; font-size: 18px; font-weight: 700; color: #303133;">Cek Kunci APBD — Puskesmas</h2>
      <p style="margin: 4px 0 0; font-size: 13px; color: #909399;">
        Pagu tiap puskesmas per sumber dana harus <strong>sama persis</strong> dengan pagu yang diberikan. Terinput
        dihitung dari Anggaran Rekap per Unit SKPD puskesmas. Kolom <strong>Sumber Dana Lain</strong> hanya
        informasi (mis. DAU atau kode lama). Buka baris untuk melihat sub kegiatannya.
      </p>
    </div>

    <el-card style="margin-bottom: 16px;">
      <div style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap;">
        <template v-if="!modeEdit">
          <el-button type="primary" :icon="Edit" :disabled="!data" @click="mulaiEdit">Edit Pagu Acuan</el-button>
          <el-button :icon="DocumentAdd" :disabled="!data?.baris?.length" @click="dialogTempel = true">Tempel dari Excel</el-button>
          <el-button :icon="Refresh" @click="muat">Muat Ulang</el-button>
        </template>
        <template v-else>
          <el-button type="primary" :icon="Check" :loading="menyimpan" @click="simpan">Simpan</el-button>
          <el-button :icon="Close" :disabled="menyimpan" @click="modeEdit = false">Batal</el-button>
          <el-button :icon="DocumentAdd" @click="dialogTempel = true">Tempel dari Excel</el-button>
          <span style="font-size: 12px; color: #909399;">Kosongkan = belum diisi. Isi 0 kalau memang tidak dapat.</span>
        </template>
        <div style="flex: 1;" />
        <template v-if="data">
          <el-tag type="success" effect="plain">{{ hitung.sesuai }} sesuai</el-tag>
          <el-tag type="danger" effect="plain">{{ hitung.masalah }} tidak sesuai</el-tag>
          <el-tag type="warning" effect="plain">{{ hitung.belum_acuan }} acuan belum lengkap</el-tag>
        </template>
      </div>
    </el-card>

    <el-card>
      <el-empty v-if="data && !baris.length" description="Belum ada Unit SKPD puskesmas di Anggaran Rekap tahun ini" />
      <el-table v-else :data="baris" row-key="kodeSubUnit" border size="small" show-summary :summary-method="ringkasTotal"
        style="width: 100%;">
        <el-table-column type="expand" width="36" fixed>
          <template #default="{ row }">
            <div style="padding: 4px 16px 12px 48px;">
              <el-table :data="row.rincian" size="small" border>
                <el-table-column label="Sub Kegiatan" min-width="320">
                  <template #default="{ row: r }">
                    <span style="color: #909399;">{{ r.kodeSubKegiatan }}</span> {{ r.namaSubKegiatan }}
                  </template>
                </el-table-column>
                <el-table-column label="Sumber Dana" min-width="280" show-overflow-tooltip>
                  <template #default="{ row: r }">
                    <span style="color: #909399;">{{ r.kodeSumberDana }}</span> {{ r.namaSumberDana }}
                  </template>
                </el-table-column>
                <el-table-column label="Kolom" width="150">
                  <template #default="{ row: r }">
                    {{ kolom.find(k => k.kunci === r.kolom)?.label || 'Sumber Dana Lain' }}
                  </template>
                </el-table-column>
                <el-table-column label="Pagu" width="160" align="right">
                  <template #default="{ row: r }">{{ formatAngka(r.pagu) }}</template>
                </el-table-column>
              </el-table>
            </div>
          </template>
        </el-table-column>

        <el-table-column label="Puskesmas" prop="namaSubUnit" min-width="170" fixed show-overflow-tooltip />

        <el-table-column v-for="k in kolom" :key="k.kunci" :label="k.label" align="center">
          <el-table-column label="Acuan" :column-key="`acuan-${k.kunci}`" width="150" align="right">
            <template #default="{ row }">
              <el-input v-if="modeEdit" size="small" input-style="text-align: right;"
                :model-value="draf[`${row.kodeSubUnit}||${k.kunci}`]" :formatter="ribuan" :parser="hanyaAngka"
                placeholder="belum diisi"
                @update:model-value="v => draf[`${row.kodeSubUnit}||${k.kunci}`] = hanyaAngka(v)" />
              <span v-else :style="row.sel[k.kunci].acuan == null ? 'color: #c0c4cc;' : ''">{{ formatAngka(row.sel[k.kunci].acuan) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="Terinput" :column-key="`terinput-${k.kunci}`" width="130" align="right">
            <template #default="{ row }">{{ formatAngka(row.sel[k.kunci].terinput) }}</template>
          </el-table-column>
          <el-table-column label="Selisih" :column-key="`selisih-${k.kunci}`" width="120" align="right">
            <template #default="{ row }">
              <span :style="{ color: row.sel[k.kunci].status === 'belum_acuan' ? '#e6a23c' : (row.sel[k.kunci].selisih ? '#f56c6c' : '#909399') }">
                {{ row.sel[k.kunci].status === 'belum_acuan' ? 'acuan?' : formatSelisih(row.sel[k.kunci].selisih) }}
              </span>
            </template>
          </el-table-column>
        </el-table-column>

        <el-table-column label="Sumber Dana Lain" width="140" align="right">
          <template #default="{ row }">
            <span :style="row.lain ? 'color: #e6a23c;' : 'color: #c0c4cc;'">{{ formatAngka(row.lain) }}</span>
          </template>
        </el-table-column>

        <el-table-column label="Status" width="150" align="center" fixed="right">
          <template #default="{ row }">
            <el-tag size="small" :type="STATUS[row.statusAkhir].type">{{ STATUS[row.statusAkhir].label }}</el-tag>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-dialog v-model="dialogTempel" title="Tempel Pagu Puskesmas dari Excel" width="640px">
      <p style="margin: 0 0 8px; font-size: 13px; color: #606266;">
        Salin blok sel dari Excel, lalu tempel di bawah. Urutan kolom: <strong>{{ urutanKolomTempel }}</strong>.
        Puskesmas dicocokkan lewat nama. Baris judul dan total otomatis dilewati.
      </p>
      <el-input v-model="teksTempel" type="textarea" :rows="12" placeholder="Namlea	480.000.000	520.000.000	0	0" />
      <template #footer>
        <el-button @click="dialogTempel = false">Batal</el-button>
        <el-button type="primary" :disabled="!teksTempel.trim()" @click="terapkanTempel">Terapkan</el-button>
      </template>
    </el-dialog>
  </div>
</template>
