<script setup>
import { ref, computed, reactive, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Edit, Refresh, DocumentCopy, Check, Close } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import api from '../utils/api.js'

const route = useRoute()
const tahun = computed(() => route.params.tahun)

const data = ref(null)
const memuat = ref(false)
async function muat() {
  memuat.value = true
  try {
    const { data: res } = await api.get('/cek-apbd', { params: { tahun: tahun.value } })
    data.value = res
  } catch (e) {
    ElMessage.error('Gagal memuat checklist: ' + (e?.response?.data?.error || e?.message || e))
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
  if (val == null) return '—'
  const n = Number(val)
  if (!n) return '0'
  return (n > 0 ? '+' : '−') + formatRp(Math.abs(n))
}

const STATUS = {
  sesuai: { label: 'Sesuai', type: 'success' },
  kurang: { label: 'Kurang', type: 'danger' },
  lebih: { label: 'Lebih', type: 'danger' },
  belum_acuan: { label: 'Acuan belum diisi', type: 'warning' },
  kosong: { label: 'Tidak ada', type: 'info' },
}
const ATURAN = {
  sama: { label: 'Terinput harus SAMA dengan acuan', simbol: '=' },
  minimal: { label: 'Terinput MINIMAL sebesar acuan', simbol: '≥' },
}

// ---- Mode edit nilai acuan ----
const modeEdit = ref(false)
const draf = reactive({}) // `${kunci}||${sub}` -> string angka ('' = belum diisi)
const menyimpan = ref(false)

function mulaiEdit() {
  for (const k of Object.keys(draf)) delete draf[k]
  for (const g of data.value?.grup || []) {
    for (const item of g.item) {
      if (item.komponen) {
        for (const k of item.komponen) draf[`${item.kunci}||${k.kunci}`] = k.acuan == null ? '' : String(k.acuan)
      } else {
        draf[`${item.kunci}||`] = item.acuan == null ? '' : String(item.acuan)
      }
    }
  }
  modeEdit.value = true
}

async function simpan() {
  menyimpan.value = true
  try {
    const kirim = Object.entries(draf).map(([kunci, nilai]) => {
      const [k, sub] = kunci.split('||')
      return { kunci: k, sub, nilai: nilai === '' ? null : Number(nilai) }
    })
    await api.put('/cek-apbd/acuan', { tahun: tahun.value, jenis: 'item', data: kirim })
    modeEdit.value = false
    await muat()
    ElMessage.success('Nilai acuan tersimpan.')
  } catch (e) {
    ElMessage.error('Gagal menyimpan: ' + (e?.response?.data?.error || e?.message || e))
  } finally {
    menyimpan.value = false
  }
}

const ribuan = (v) => (v === '' || v == null) ? '' : String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const hanyaAngka = (v) => String(v ?? '').replace(/\D/g, '')

// ---- Baris tabel: item, lalu komponennya (BOP PAUD/Kesetaraan) ----
const tampilSemua = ref(false)

function barisGrup(g) {
  const hasil = []
  for (const item of g.item) {
    const terlihat = modeEdit.value || tampilSemua.value || item.status !== 'kosong'
    if (!terlihat) continue
    hasil.push({ id: item.kunci, tipe: 'item', item, label: item.label, acuan: item.acuan, terinput: item.terinput, selisih: item.selisih, status: item.status, rincian: item.rincian })
    for (const k of item.komponen || []) {
      // Kalau sebagian pagu memakai kode gabungan, angka per komponen tidak
      // bisa dibandingkan — cukup dicek di baris itemnya.
      const bisaBanding = !item.tanpaKomponen && k.acuan != null
      hasil.push({
        id: `${item.kunci}.${k.kunci}`, tipe: 'komponen', item, komp: k, label: k.label,
        acuan: k.acuan, terinput: k.terinput,
        selisih: bisaBanding ? k.terinput - k.acuan : null,
        status: null,
        rincian: item.rincian.filter(r => r.komponen === k.kunci),
      })
    }
  }
  return hasil
}

const grupTampil = computed(() => (data.value?.grup || []).map(g => ({ ...g, baris: barisGrup(g) })))

const hitung = computed(() => {
  const h = { sesuai: 0, masalah: 0, belum_acuan: 0 }
  for (const g of data.value?.grup || []) {
    for (const item of g.item) {
      // Sumber dana salah tetap masalah walaupun nominalnya sudah cocok.
      if (item.status === 'kurang' || item.status === 'lebih' || item.sdSalah) h.masalah++
      else if (item.status === 'sesuai') h.sesuai++
      else if (item.status === 'belum_acuan') h.belum_acuan++
    }
  }
  return h
})

// Rincian per dinas (Unit SKPD) -> daftar sub kegiatan
function perDinas(rincian) {
  const peta = new Map()
  for (const r of rincian || []) {
    let d = peta.get(r.kodeSubUnit)
    if (!d) {
      d = { kode: r.kodeSubUnit, nama: r.namaSubUnit || r.namaSkpd, namaSkpd: r.namaSkpd, pagu: 0, baris: [] }
      peta.set(r.kodeSubUnit, d)
    }
    d.pagu += r.pagu
    d.baris.push(r)
  }
  return [...peta.values()]
}

function kelasBaris({ row }) {
  return row.tipe === 'komponen' ? 'baris-komponen' : ''
}

// ---- Ringkasan teks siap-tempel ----
const ringkasan = computed(() => {
  if (!data.value) return ''
  const baris = [`*Cek Kunci APBD TA ${tahun.value}*`]
  for (const g of data.value.grup) {
    const masalah = g.item.filter(i => i.status === 'kurang' || i.status === 'lebih' || i.status === 'belum_acuan' || i.sdSalah)
    if (!masalah.length) continue
    baris.push('', `*${g.label}*`)
    for (const i of masalah) {
      if (i.status === 'belum_acuan') baris.push(`• ${i.label}: terinput ${formatRp(i.terinput)}, acuan belum diisi`)
      else if (i.status !== 'sesuai') baris.push(`• ${i.label}: acuan ${formatRp(i.acuan)}, terinput ${formatRp(i.terinput)} (${formatSelisih(i.selisih)})`)
      if (i.sdSalah) baris.push(`• ${i.label}: ${formatRp(i.sdSalah)} memakai sumber dana yang salah`)
    }
  }
  if (baris.length === 1) baris.push('', 'Semua item sesuai.')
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
</script>

<template>
  <div v-loading="memuat">
    <div style="margin-bottom: 20px;">
      <h2 style="margin: 0; font-size: 18px; font-weight: 700; color: #303133;">Cek Kunci APBD</h2>
      <p style="margin: 4px 0 0; font-size: 13px; color: #909399;">
        Checklist sebelum APBD dikunci: pagu dana yang penggunaannya sudah ditentukan (DAK, DAU SG, Dana Desa)
        dan kewajiban daerah, dibandingkan dengan nilai acuan. Terinput dihitung dari Anggaran Rekap (hasil
        sinkron SIPD). Nilai acuan diisi lewat <strong>Edit Nilai Acuan</strong> dan tersimpan di aplikasi, jadi bisa
        diperbarui kapan saja kalau rincian alokasinya berubah. Pagu per puskesmas dicek di menu
        <strong>Cek Kunci APBD › Puskesmas</strong>.
      </p>
    </div>

    <el-card style="margin-bottom: 16px;">
      <div style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap;">
        <template v-if="!modeEdit">
          <el-button type="primary" :icon="Edit" :disabled="!data" @click="mulaiEdit">Edit Nilai Acuan</el-button>
          <el-button :icon="Refresh" @click="muat">Muat Ulang</el-button>
          <el-button :icon="DocumentCopy" :disabled="!data" @click="salinRingkasan">Salin Ringkasan</el-button>
          <el-switch v-model="tampilSemua" active-text="Tampilkan item tanpa alokasi" />
        </template>
        <template v-else>
          <el-button type="primary" :icon="Check" :loading="menyimpan" @click="simpan">Simpan</el-button>
          <el-button :icon="Close" :disabled="menyimpan" @click="modeEdit = false">Batal</el-button>
          <span style="font-size: 12px; color: #909399;">
            Kosongkan kolom = acuan belum diisi. Isi 0 kalau memang tidak dapat alokasi.
          </span>
        </template>
        <div style="flex: 1;" />
        <template v-if="data">
          <el-tag type="success" effect="plain">{{ hitung.sesuai }} sesuai</el-tag>
          <el-tag type="danger" effect="plain">{{ hitung.masalah }} bermasalah</el-tag>
          <el-tag type="warning" effect="plain">{{ hitung.belum_acuan }} acuan belum diisi</el-tag>
        </template>
      </div>
    </el-card>

    <el-card v-for="g in grupTampil" :key="g.kunci" style="margin-bottom: 16px;">
      <template #header>
        <div style="display: flex; align-items: center; gap: 10px;">
          <strong>{{ g.label }}</strong>
          <el-tag size="small" effect="plain" :type="g.aturan === 'minimal' ? 'warning' : ''">
            {{ ATURAN[g.aturan].simbol }} {{ ATURAN[g.aturan].label }}
          </el-tag>
        </div>
      </template>

      <el-empty v-if="!g.baris.length" :image-size="48" description="Tidak ada pagu maupun acuan untuk grup ini" />
      <el-table v-else :data="g.baris" row-key="id" border size="small" :row-class-name="kelasBaris" style="width: 100%;">
        <el-table-column type="expand" width="36">
          <template #default="{ row }">
            <div style="padding: 4px 16px 12px 48px;">
              <el-alert v-if="row.tipe === 'item' && row.item.sdSalah" type="error" :closable="false" show-icon style="margin-bottom: 8px;"
                :title="`${formatRp(row.item.sdSalah)} dianggarkan dengan sumber dana yang tidak semestinya (ditandai merah di bawah).`" />
              <el-alert v-if="row.tipe === 'item' && row.item.tanpaKomponen" type="warning" :closable="false" show-icon style="margin-bottom: 8px;"
                :title="`${formatRp(row.item.tanpaKomponen)} memakai kode sumber dana gabungan, jadi tidak bisa dipecah per komponen. Bandingkan di baris totalnya.`" />
              <el-empty v-if="!row.rincian.length" :image-size="40" description="Belum ada sub kegiatan yang memakai dana ini" />
              <div v-for="d in perDinas(row.rincian)" :key="d.kode" style="margin-bottom: 10px;">
                <div style="display: flex; justify-content: space-between; font-weight: 600; font-size: 13px; padding: 4px 0;">
                  <span>{{ d.nama }}<span v-if="d.nama !== d.namaSkpd" style="color: #909399; font-weight: 400;"> — {{ d.namaSkpd }}</span></span>
                  <span>{{ formatRp(d.pagu) }}</span>
                </div>
                <el-table :data="d.baris" size="small" border :row-class-name="({ row: r }) => r.sdSalah ? 'baris-salah' : ''">
                  <el-table-column label="Sub Kegiatan" min-width="320">
                    <template #default="{ row: r }">
                      <span style="color: #909399;">{{ r.kodeSubKegiatan }}</span> {{ r.namaSubKegiatan }}
                    </template>
                  </el-table-column>
                  <el-table-column label="Sumber Dana" min-width="260" show-overflow-tooltip>
                    <template #default="{ row: r }">{{ r.namaSumberDana }}</template>
                  </el-table-column>
                  <el-table-column label="Pagu" width="170" align="right">
                    <template #default="{ row: r }">{{ formatRp(r.pagu) }}</template>
                  </el-table-column>
                </el-table>
              </div>
            </div>
          </template>
        </el-table-column>

        <el-table-column label="Uraian" min-width="300">
          <template #default="{ row }">
            <span :style="row.tipe === 'komponen' ? 'padding-left: 20px; color: #606266;' : 'font-weight: 600;'">{{ row.label }}</span>
            <el-tag v-if="row.tipe === 'item' && row.item.sdSalah" size="small" type="danger" style="margin-left: 6px;">sumber dana salah</el-tag>
            <el-tag v-if="row.tipe === 'item' && row.item.tanpaKomponen" size="small" type="warning" style="margin-left: 6px;">kode gabungan</el-tag>
          </template>
        </el-table-column>

        <el-table-column label="Nilai Acuan" width="200" align="right">
          <template #default="{ row }">
            <template v-if="modeEdit && (row.tipe === 'komponen' || !row.item.komponen)">
              <el-input size="small" input-style="text-align: right;"
                :model-value="draf[row.tipe === 'komponen' ? `${row.item.kunci}||${row.komp.kunci}` : `${row.item.kunci}||`]"
                :formatter="ribuan" :parser="hanyaAngka" placeholder="belum diisi"
                @update:model-value="v => draf[row.tipe === 'komponen' ? `${row.item.kunci}||${row.komp.kunci}` : `${row.item.kunci}||`] = hanyaAngka(v)" />
            </template>
            <span v-else :style="row.acuan == null ? 'color: #c0c4cc;' : ''">{{ formatRp(row.acuan) }}</span>
          </template>
        </el-table-column>

        <el-table-column label="Terinput" width="170" align="right">
          <template #default="{ row }">{{ formatRp(row.terinput) }}</template>
        </el-table-column>

        <el-table-column label="Selisih" width="170" align="right">
          <template #default="{ row }">
            <span :style="{ color: row.selisih ? (row.tipe === 'item' && g.aturan === 'minimal' && row.selisih > 0 ? '#67c23a' : '#f56c6c') : '#909399' }">
              {{ formatSelisih(row.selisih) }}
            </span>
          </template>
        </el-table-column>

        <el-table-column label="Status" width="150" align="center">
          <template #default="{ row }">
            <el-tag v-if="row.status" size="small" :type="STATUS[row.status].type">{{ STATUS[row.status].label }}</el-tag>
          </template>
        </el-table-column>

        <el-table-column label="Dinas" width="70" align="center">
          <template #default="{ row }">{{ row.tipe === 'item' ? (row.item.jumlahDinas || '—') : '' }}</template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-card v-if="data?.belumTerpetakan?.length" style="margin-bottom: 16px;">
      <template #header>
        <strong>Sumber dana lain yang belum dicek</strong>
        <div style="font-size: 12px; color: #909399; font-weight: 400; margin-top: 2px;">
          Sumber dana selain DAU umum yang tidak masuk item mana pun di atas. Misalnya Sisa DAK (SiLPA), kode lama,
          atau sumber dana yang salah pilih. Periksa apakah memang sudah benar.
        </div>
      </template>
      <el-table :data="data.belumTerpetakan" row-key="kodeSumberDana" border size="small">
        <el-table-column type="expand" width="36">
          <template #default="{ row }">
            <div style="padding: 4px 16px 12px 48px;">
              <el-table :data="row.rincian" size="small" border>
                <el-table-column label="Unit SKPD" min-width="200" show-overflow-tooltip>
                  <template #default="{ row: r }">{{ r.namaSubUnit || r.namaSkpd }}</template>
                </el-table-column>
                <el-table-column label="Sub Kegiatan" min-width="320">
                  <template #default="{ row: r }">
                    <span style="color: #909399;">{{ r.kodeSubKegiatan }}</span> {{ r.namaSubKegiatan }}
                  </template>
                </el-table-column>
                <el-table-column label="Pagu" width="170" align="right">
                  <template #default="{ row: r }">{{ formatRp(r.pagu) }}</template>
                </el-table-column>
              </el-table>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="Kode" prop="kodeSumberDana" width="190" />
        <el-table-column label="Sumber Dana" prop="namaSumberDana" min-width="320" />
        <el-table-column label="Pagu" width="170" align="right">
          <template #default="{ row }">{{ formatRp(row.pagu) }}</template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>

<style scoped>
:deep(.baris-komponen) td { background: #fafafa; }
:deep(.baris-salah) td { background: #fef0f0; }
</style>
