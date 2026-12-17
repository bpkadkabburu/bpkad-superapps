<script setup>
import { ref, computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Refresh, DocumentCopy } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import api from '../utils/api.js'

const route = useRoute()
const tahun = computed(() => route.params.tahun)

// ---- Pengaturan (disimpan per pengguna di browser) ----
const BAWAAN = { acuanOpd: 400_000_000, acuanKecamatan: 350_000_000, batas: 40, dasar: 'acuan' }
const KUNCI_SIMPAN = 'cek-apbd-proporsi-v2'

const acuanOpd = ref(BAWAAN.acuanOpd)
const acuanKecamatan = ref(BAWAAN.acuanKecamatan)
const batas = ref(BAWAAN.batas) // % maksimal program penunjang
const dasar = ref(BAWAAN.dasar) // 'acuan' | 'terinput' — dasar penghitungan batas rupiah
const dikecualikan = ref([]) // kunci kelas belanja
const opdDikecualikan = ref([]) // kode SKPD
let tersimpan = null
try { tersimpan = JSON.parse(localStorage.getItem(KUNCI_SIMPAN) || 'null') } catch { /* bawaan */ }
if (tersimpan) {
  if (Number.isFinite(tersimpan.acuanOpd)) acuanOpd.value = tersimpan.acuanOpd
  if (Number.isFinite(tersimpan.acuanKecamatan)) acuanKecamatan.value = tersimpan.acuanKecamatan
  if (Number.isFinite(tersimpan.batas)) batas.value = tersimpan.batas
  if (['acuan', 'terinput'].includes(tersimpan.dasar)) dasar.value = tersimpan.dasar
}
let kelasDikenal = Array.isArray(tersimpan?.kelasDikenal) ? tersimpan.kelasDikenal : null
let opdDikenal = Array.isArray(tersimpan?.opdDikenal) ? tersimpan.opdDikenal : null

function simpanPengaturan() {
  try {
    localStorage.setItem(KUNCI_SIMPAN, JSON.stringify({
      acuanOpd: acuanOpd.value, acuanKecamatan: acuanKecamatan.value, batas: batas.value, dasar: dasar.value,
      dikecualikan: dikecualikan.value, opdDikecualikan: opdDikecualikan.value, kelasDikenal, opdDikenal,
    }))
  } catch { /* abaikan */ }
}
watch([acuanOpd, acuanKecamatan, batas, dasar, dikecualikan, opdDikecualikan], simpanPengaturan, { deep: true })

// Kelas/OPD yang belum dikenal saat pengaturan disimpan memakai bawaannya,
// supaya pengaturan lama tidak diam-diam menghitung kelas baru.
function gabungBawaan(simpan, dikenal, semua, bawaan) {
  if (!Array.isArray(simpan)) return bawaan
  const baru = bawaan.filter(k => !dikenal?.includes(k))
  return [...new Set([...simpan.filter(k => semua.includes(k)), ...baru])]
}

function kembaliBawaan() {
  acuanOpd.value = BAWAAN.acuanOpd
  acuanKecamatan.value = BAWAAN.acuanKecamatan
  batas.value = BAWAAN.batas
  dasar.value = BAWAAN.dasar
  dikecualikan.value = (data.value?.kelas || []).filter(k => k.kecualikan).map(k => k.kunci)
  opdDikecualikan.value = (data.value?.opd || []).filter(o => o.dikecualikanBawaan).map(o => o.kode)
}

// ---- Data ----
const data = ref(null)
const memuat = ref(false)
async function muat() {
  memuat.value = true
  try {
    const { data: res } = await api.get('/cek-apbd/proporsi', { params: { tahun: tahun.value } })
    data.value = res
    const semuaKelas = res.kelas.map(k => k.kunci)
    const semuaOpd = res.opd.map(o => o.kode)
    dikecualikan.value = gabungBawaan(
      tersimpan?.dikecualikan ?? (kelasDikenal ? dikecualikan.value : null),
      kelasDikenal, semuaKelas, res.kelas.filter(k => k.kecualikan).map(k => k.kunci))
    opdDikecualikan.value = gabungBawaan(
      tersimpan?.opdDikecualikan ?? (opdDikenal ? opdDikecualikan.value : null),
      opdDikenal, semuaOpd, res.opd.filter(o => o.dikecualikanBawaan).map(o => o.kode))
    kelasDikenal = semuaKelas
    opdDikenal = semuaOpd
    tersimpan = null
    simpanPengaturan()
  } catch (e) {
    ElMessage.error('Gagal memuat proporsi pagu: ' + (e?.response?.data?.error || e?.message || e))
  } finally {
    memuat.value = false
  }
}
muat()
watch(tahun, muat)

function formatRp(val) {
  if (val == null) return '—'
  return 'Rp' + Number(val).toLocaleString('id-ID', { maximumFractionDigits: 0 })
}
function formatSelisih(val) {
  const n = Math.round(Number(val) || 0)
  if (!n) return '0'
  return (n > 0 ? '+' : '−') + formatRp(Math.abs(n))
}
const formatPersen = (v) => v == null ? '—' : v.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%'
const ribuan = (v) => (v === '' || v == null) ? '' : String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const hanyaAngka = (v) => String(v ?? '').replace(/\D/g, '')

// ---- Perhitungan ----
const setKecuali = computed(() => new Set(dikecualikan.value))
const setOpdKecuali = computed(() => new Set(opdDikecualikan.value))
function pisah(kelas) {
  let basis = 0
  let kecuali = 0
  for (const [k, v] of Object.entries(kelas || {})) {
    if (setKecuali.value.has(k)) kecuali += v
    else basis += v
  }
  return { basis, kecuali }
}

const totalKelas = computed(() => {
  const t = {}
  for (const o of data.value?.opd || []) {
    for (const p of o.program) for (const [k, v] of Object.entries(p.kelas)) t[k] = (t[k] || 0) + v
  }
  return t
})

const semuaOpd = computed(() => (data.value?.opd || []).map(o => {
  let penunjang = 0
  let teknis = 0
  let kecuali = 0
  const program = o.program.map(p => {
    const s = pisah(p.kelas)
    if (p.penunjang) penunjang += s.basis
    else teknis += s.basis
    kecuali += s.kecuali
    return {
      ...p, ...s,
      // children = sub kegiatan, ditampilkan sebagai baris pohon di bawah kegiatan.
      kegiatan: p.kegiatan.map(k => ({
        ...k, ...pisah(k.kelas), tipe: 'kegiatan',
        children: (k.subKegiatan || []).map(sk => ({ ...sk, ...pisah(sk.kelas), tipe: 'sub' })).filter(sk => sk.basis || sk.kecuali),
      })).filter(k => k.basis || k.kecuali),
    }
  }).filter(p => p.basis || p.kecuali)

  const basis = penunjang + teknis
  const acuan = o.kecamatan ? acuanKecamatan.value : acuanOpd.value
  const dasarRp = dasar.value === 'acuan' ? acuan : basis
  const maksPenunjang = dasarRp * batas.value / 100
  const minTeknis = dasarRp - maksPenunjang
  const selisihAcuan = Math.round(basis - acuan)

  const masalah = []
  if (penunjang - maksPenunjang > 0.5) masalah.push('penunjang')
  if (minTeknis - teknis > 0.5) masalah.push('teknis')
  let status = 'sesuai'
  if (!basis) status = 'kosong'
  else if (masalah.length) status = 'masalah'

  return {
    ...o, program, penunjang, teknis, kecuali, basis, acuan, selisihAcuan,
    maksPenunjang, minTeknis, masalah, status,
    persenPenunjang: basis ? penunjang / basis * 100 : null,
    persenTeknis: basis ? teknis / basis * 100 : null,
    // Sebanyak ini yang perlu digeser/dikurangi dari program penunjang.
    kelebihan: Math.max(0, penunjang - maksPenunjang),
    dikecualikan: setOpdKecuali.value.has(o.kode),
  }
}))

const barisOpd = computed(() => semuaOpd.value.filter(o => !o.dikecualikan && o.status !== 'kosong'))
const opdTerkecuali = computed(() => semuaOpd.value.filter(o => o.dikecualikan))

const hanyaMasalah = ref(false)
const barisTampil = computed(() => barisOpd.value.filter(o => !hanyaMasalah.value || o.status === 'masalah'))

const hitung = computed(() => {
  const h = { sesuai: 0, masalah: 0, paguBeda: 0 }
  for (const o of barisOpd.value) {
    if (o.status === 'sesuai') h.sesuai++
    else if (o.status === 'masalah') h.masalah++
    if (o.selisihAcuan) h.paguBeda++
  }
  return h
})

const total = computed(() => {
  const t = { acuan: 0, basis: 0, penunjang: 0, teknis: 0, kelebihan: 0 }
  for (const o of barisOpd.value) for (const k of Object.keys(t)) t[k] += o[k]
  t.persenPenunjang = t.basis ? t.penunjang / t.basis * 100 : null
  return t
})

const opsiOpd = computed(() => (data.value?.opd || []).map(o => ({
  value: o.kode,
  label: o.kode === o.kodeSkpd ? o.nama : `${o.nama} (${o.namaSkpd})`,
})))

function ringkasMasalah(o) {
  const b = []
  if (o.masalah.includes('penunjang')) b.push(`penunjang ${formatRp(o.penunjang)} (maks ${formatRp(o.maksPenunjang)})`)
  if (o.masalah.includes('teknis')) b.push(`tugas fungsi ${formatRp(o.teknis)} (min ${formatRp(o.minTeknis)})`)
  return b.join(', ')
}

// ---- Ringkasan teks siap-tempel ----
const ringkasan = computed(() => {
  if (!data.value) return ''
  const baris = [
    `*Proporsi Pagu Unit SKPD TA ${tahun.value}*`,
    `Acuan ${formatRp(acuanOpd.value)} per unit SKPD, ${formatRp(acuanKecamatan.value)} per kecamatan; `
      + `penunjang maks ${batas.value}%, tugas fungsi min ${100 - batas.value}%`
      + (dasar.value === 'acuan' ? ' dari acuan.' : ' dari pagu terinput.'),
  ]
  const masalah = barisOpd.value.filter(o => o.status === 'masalah').sort((a, b) => b.kelebihan - a.kelebihan)
  if (!masalah.length) baris.push('', 'Semua unit memenuhi.')
  else {
    baris.push('', `*${masalah.length} unit belum memenuhi*`)
    for (const o of masalah) baris.push(`• ${o.nama}: ${ringkasMasalah(o)}`)
  }
  const beda = barisOpd.value.filter(o => o.selisihAcuan)
  if (beda.length) {
    baris.push('', `*${beda.length} unit pagu dana umum tidak sama dengan acuan*`)
    for (const o of beda) baris.push(`• ${o.nama}: ${formatRp(o.basis)} (${formatSelisih(o.selisihAcuan)})`)
  }
  return baris.join('\n')
})
async function salinRingkasan() {
  try {
    await navigator.clipboard.writeText(ringkasan.value)
    ElMessage.success('Ringkasan disalin.')
  } catch {
    ElMessage.error('Gagal menyalin ke clipboard.')
  }
}

// Batang: penunjang (oranye/merah) + tugas fungsi (hijau), skala = max(pagu, acuan);
// garis hitam = batas penunjang, garis putus = acuan.
function batang(o) {
  const skala = Math.max(o.basis, o.acuan, 1)
  const pct = (v) => Math.min(100, v / skala * 100) + '%'
  return {
    penunjang: pct(o.penunjang),
    teknis: pct(o.teknis),
    batas: pct(o.maksPenunjang),
    acuan: pct(o.acuan),
    warna: o.masalah.includes('penunjang') ? '#f56c6c' : '#e6a23c',
  }
}
</script>

<template>
  <div v-loading="memuat">
    <div style="margin-bottom: 20px;">
      <h2 style="margin: 0; font-size: 18px; font-weight: 700; color: #303133;">Proporsi Pagu OPD</h2>
      <p style="margin: 4px 0 0; font-size: 13px; color: #909399;">
        Diperiksa per <strong>Unit SKPD</strong>. Tiap unit mendapat pagu dana umum (DAU) <strong>{{ formatRp(acuanOpd) }}</strong>, kecamatan
        <strong>{{ formatRp(acuanKecamatan) }}</strong>, di luar belanja pegawai dan dana earmark. Dari pagu itu paling
        banyak <strong>{{ batas }}%</strong> untuk Program Penunjang Urusan Pemerintahan Daerah (kesekretariatan, kode
        program X.XX.01) dan minimal <strong>{{ 100 - batas }}%</strong> untuk program teknis (tugas dan fungsi).
        Sekretariat Daerah (semua bagian) dikecualikan. Data dari Anggaran Rekap (hasil sinkron SIPD).
      </p>
    </div>

    <el-card style="margin-bottom: 16px;">
      <div style="display: flex; gap: 24px; flex-wrap: wrap; align-items: flex-start;">
        <div>
          <div class="label-atur">Pagu acuan per unit</div>
          <el-input size="small" style="width: 170px;" input-style="text-align: right;"
            :model-value="String(acuanOpd)" :formatter="ribuan" :parser="hanyaAngka"
            @update:model-value="v => acuanOpd = Number(hanyaAngka(v)) || 0" />
        </div>
        <div>
          <div class="label-atur">Pagu acuan kecamatan</div>
          <el-input size="small" style="width: 170px;" input-style="text-align: right;"
            :model-value="String(acuanKecamatan)" :formatter="ribuan" :parser="hanyaAngka"
            @update:model-value="v => acuanKecamatan = Number(hanyaAngka(v)) || 0" />
        </div>
        <div>
          <div class="label-atur">Penunjang maksimal</div>
          <el-input-number v-model="batas" :min="1" :max="99" :step="5" size="small" style="width: 120px;" />
          <span style="margin-left: 6px; font-size: 13px; color: #606266;">%</span>
        </div>
        <div>
          <div class="label-atur">Persentase dihitung dari</div>
          <el-radio-group v-model="dasar" size="small">
            <el-radio-button value="acuan">Pagu acuan</el-radio-button>
            <el-radio-button value="terinput">Pagu terinput</el-radio-button>
          </el-radio-group>
        </div>
        <div style="flex: 1; min-width: 260px;">
          <div class="label-atur">Unit SKPD dikecualikan</div>
          <el-select v-model="opdDikecualikan" multiple filterable collapse-tags collapse-tags-tooltip size="small"
            placeholder="Tidak ada" style="width: 100%;">
            <el-option v-for="o in opsiOpd" :key="o.value" :value="o.value" :label="o.label" />
          </el-select>
        </div>
      </div>
      <div style="margin-top: 12px;">
        <div class="label-atur">Tidak dihitung dalam pagu</div>
        <el-checkbox-group v-model="dikecualikan">
          <el-checkbox v-for="k in data?.kelas || []" :key="k.kunci" :value="k.kunci" :disabled="!totalKelas[k.kunci]">
            {{ k.label }}
            <span style="color: #909399; font-size: 12px;">{{ totalKelas[k.kunci] ? formatRp(totalKelas[k.kunci]) : '(tidak ada)' }}</span>
          </el-checkbox>
        </el-checkbox-group>
      </div>
      <el-divider style="margin: 12px 0;" />
      <div style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap;">
        <el-button :icon="Refresh" @click="muat">Muat Ulang</el-button>
        <el-button :icon="DocumentCopy" :disabled="!data" @click="salinRingkasan">Salin Ringkasan</el-button>
        <el-button link type="primary" @click="kembaliBawaan">Kembalikan pengaturan bawaan</el-button>
        <el-switch v-model="hanyaMasalah" active-text="Hanya yang belum memenuhi" />
        <div style="flex: 1;" />
        <template v-if="data">
          <el-tag type="success" effect="plain">{{ hitung.sesuai }} memenuhi</el-tag>
          <el-tag type="danger" effect="plain">{{ hitung.masalah }} belum memenuhi</el-tag>
          <el-tag type="warning" effect="plain">{{ hitung.paguBeda }} pagu ≠ acuan</el-tag>
        </template>
      </div>
    </el-card>

    <el-card>
      <el-empty v-if="!barisTampil.length" :image-size="48"
        :description="hanyaMasalah ? 'Semua unit memenuhi' : 'Belum ada data anggaran untuk tahun ini'" />
      <el-table v-else :data="barisTampil" row-key="kode" border size="small" style="width: 100%;"
        :default-sort="{ prop: 'kelebihan', order: 'descending' }" show-summary :summary-method="() => [
          '', 'Total', formatRp(total.acuan), formatRp(total.basis), formatRp(total.penunjang),
          formatPersen(total.persenPenunjang), formatRp(total.teknis), '', formatRp(total.kelebihan), '',
        ]">
        <el-table-column type="expand" width="36">
          <template #default="{ row }">
            <div style="padding: 4px 16px 12px 48px;">
              <el-table :data="row.program" row-key="kode" size="small" border>
                <el-table-column type="expand" width="36">
                  <template #default="{ row: p }">
                    <div style="padding: 4px 16px 8px 48px;">
                      <el-table :data="p.kegiatan" row-key="kode" size="small" border :tree-props="{ children: 'children' }">
                        <el-table-column label="Kegiatan / Sub Kegiatan" min-width="380">
                          <template #default="{ row: k }">
                            <span style="color: #909399;">{{ k.kode }}</span>
                            <span :style="k.tipe === 'kegiatan' ? 'font-weight: 600;' : ''"> {{ k.nama }}</span>
                          </template>
                        </el-table-column>
                        <el-table-column label="Dihitung" width="170" align="right">
                          <template #default="{ row: k }">{{ formatRp(k.basis) }}</template>
                        </el-table-column>
                        <el-table-column label="Tidak dihitung" width="170" align="right">
                          <template #default="{ row: k }"><span style="color: #909399;">{{ formatRp(k.kecuali) }}</span></template>
                        </el-table-column>
                      </el-table>
                    </div>
                  </template>
                </el-table-column>
                <el-table-column label="Program" min-width="320">
                  <template #default="{ row: p }">
                    <span style="color: #909399;">{{ p.kode }}</span> {{ p.nama }}
                    <el-tag size="small" :type="p.penunjang ? 'warning' : 'success'" style="margin-left: 6px;">
                      {{ p.penunjang ? 'Penunjang' : 'Tugas fungsi' }}
                    </el-tag>
                  </template>
                </el-table-column>
                <el-table-column label="Dihitung" width="170" align="right">
                  <template #default="{ row: p }">{{ formatRp(p.basis) }}</template>
                </el-table-column>
                <el-table-column label="Tidak dihitung" width="170" align="right">
                  <template #default="{ row: p }"><span style="color: #909399;">{{ formatRp(p.kecuali) }}</span></template>
                </el-table-column>
              </el-table>
            </div>
          </template>
        </el-table-column>

        <el-table-column label="Unit SKPD" prop="nama" min-width="240" sortable>
          <template #default="{ row }">
            <span style="font-weight: 600;">{{ row.nama }}</span>
            <el-tag v-if="row.kecamatan" size="small" type="info" style="margin-left: 6px;">Kecamatan</el-tag>
            <div v-if="row.kode !== row.kodeSkpd" class="sub">{{ row.namaSkpd }}</div>
          </template>
        </el-table-column>
        <el-table-column label="Acuan" prop="acuan" width="130" align="right">
          <template #default="{ row }">{{ formatRp(row.acuan) }}</template>
        </el-table-column>
        <el-table-column label="Pagu Dana Umum" prop="basis" width="160" align="right" sortable>
          <template #default="{ row }">
            <div>{{ formatRp(row.basis) }}</div>
            <div v-if="row.selisihAcuan" class="sub" :style="{ color: '#e6a23c' }">{{ formatSelisih(row.selisihAcuan) }}</div>
          </template>
        </el-table-column>
        <el-table-column label="Penunjang" prop="penunjang" width="160" align="right" sortable>
          <template #default="{ row }">
            <div :style="{ color: row.masalah.includes('penunjang') ? '#f56c6c' : '', fontWeight: 600 }">{{ formatRp(row.penunjang) }}</div>
            <div class="sub">maks {{ formatRp(row.maksPenunjang) }}</div>
          </template>
        </el-table-column>
        <el-table-column label="%" prop="persenPenunjang" width="75" align="right" sortable>
          <template #default="{ row }">{{ formatPersen(row.persenPenunjang) }}</template>
        </el-table-column>
        <el-table-column label="Tugas Fungsi" prop="teknis" width="160" align="right" sortable>
          <template #default="{ row }">
            <div :style="{ color: row.masalah.includes('teknis') ? '#f56c6c' : '', fontWeight: 600 }">{{ formatRp(row.teknis) }}</div>
            <div class="sub">min {{ formatRp(row.minTeknis) }}</div>
          </template>
        </el-table-column>
        <el-table-column label="Proporsi" min-width="150">
          <template #default="{ row }">
            <div class="batang">
              <div class="batang-isi" :style="{ width: batang(row).penunjang, background: batang(row).warna }" />
              <div class="batang-isi" :style="{ width: batang(row).teknis, background: '#67c23a' }" />
              <div class="batang-batas" :style="{ left: batang(row).batas }" />
              <div class="batang-acuan" :style="{ left: batang(row).acuan }" />
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="kelebihan" width="150" align="right" sortable>
          <template #header>
            <el-tooltip content="Kelebihan program penunjang di atas batas maksimal — perlu dikurangi atau digeser ke program teknis." placement="top">
              <span style="border-bottom: 1px dashed #c0c4cc;">Penunjang lebih</span>
            </el-tooltip>
          </template>
          <template #default="{ row }">
            <span :style="{ color: row.kelebihan ? '#f56c6c' : '#909399' }">{{ row.kelebihan ? formatRp(row.kelebihan) : '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="Status" width="170" align="center">
          <template #default="{ row }">
            <el-tag v-if="row.status === 'sesuai'" size="small" type="success">Memenuhi</el-tag>
            <template v-else>
              <div v-if="row.masalah.includes('penunjang')"><el-tag size="small" type="danger">Penunjang melebihi</el-tag></div>
              <div v-if="row.masalah.includes('teknis')" style="margin-top: 2px;"><el-tag size="small" type="danger">Tugas fungsi kurang</el-tag></div>
            </template>
          </template>
        </el-table-column>
      </el-table>

      <div v-if="opdTerkecuali.length" style="margin-top: 12px; font-size: 12px; color: #909399;">
        Dikecualikan dari pemeriksaan:
        <span v-for="(o, i) in opdTerkecuali" :key="o.kode">{{ i ? ', ' : '' }}{{ o.nama }} ({{ formatRp(o.basis) }}, penunjang {{ formatPersen(o.persenPenunjang) }})</span>
      </div>
    </el-card>
  </div>
</template>

<style scoped>
.label-atur { font-size: 12px; color: #909399; margin-bottom: 6px; }
.sub { font-size: 11px; color: #909399; }
.batang { position: relative; display: flex; height: 10px; background: #f0f2f5; border-radius: 5px; overflow: hidden; }
.batang-isi { height: 100%; }
.batang-batas { position: absolute; top: 0; bottom: 0; width: 2px; background: #303133; }
.batang-acuan { position: absolute; top: 0; bottom: 0; width: 0; border-left: 2px dashed #909399; }
</style>
