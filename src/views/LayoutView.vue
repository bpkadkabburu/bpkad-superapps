<script setup>
import { computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import { useTahunStore } from '../stores/tahun'
import { HomeFilled, DataAnalysis, Document, FolderOpened, WarningFilled, TrendCharts, PieChart, Histogram, Tickets, Wallet, Notebook, Calendar, UserFilled, OfficeBuilding, CircleCheck, Finished, List, FirstAidKit, ScaleToOriginal } from '@element-plus/icons-vue'

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()
const tahunStore = useTahunStore()

const tahun = computed(() => route.params.tahun)
const skpdSynced = computed(() => !!tahunStore.skpdSyncedAt)
const activeMenu = computed(() => route.path)

// Tahun anggaran yang sedang dibuka harus selalu kelihatan — gampang lupa
// sedang di tahun mana, dan datanya mirip-mirip. Warnanya ikut posisi tahun
// terhadap tahun berjalan, supaya membuka tahun lalu langsung terasa beda.
const tahunBerjalan = new Date().getFullYear()
const statusTahun = computed(() => {
  const t = Number(tahun.value)
  if (t < tahunBerjalan) return { warna: '#e6a23c', ket: 'Tahun lalu' }
  if (t > tahunBerjalan) return { warna: '#409eff', ket: 'Tahun mendatang' }
  return { warna: '#67c23a', ket: 'Tahun berjalan' }
})

function logout() {
  auth.logout()
  tahunStore.reset()
  router.push('/login')
}

function gantiTahun() {
  tahunStore.reset()
  router.push({ name: 'SelectYear' })
}

function bukaApiKeys() {
  router.push({ name: 'ApiKeys' })
}

function goHome() {
  if (tahunStore.activeTahun && tahunStore.skpdSyncedAt) {
    router.push({ name: 'Home', params: { tahun: tahunStore.activeTahun } })
  } else {
    router.push({ name: 'SelectYear' })
  }
}
</script>

<template>
  <el-container style="min-height: 100vh;">
    <el-header style="
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: #fff;
      border-bottom: 1px solid #e4e7ed;
      position: sticky;
      top: 0;
      z-index: 100;
    ">
      <div style="display: flex; align-items: center; gap: 12px;">
        <span
          style="font-weight: 700; font-size: 16px; color: #303133; cursor: pointer;"
          @click="goHome"
        >BPKAD Superapps</span>
      </div>

      <!-- Di tengah header: header selalu menempel di atas, jadi tahun ini
           terlihat di halaman mana pun tanpa memakan tempat di konten. -->
      <el-tooltip v-if="tahun" :content="`${statusTahun.ket} — klik untuk ganti tahun`" placement="bottom">
        <div
          :style="{
            position: 'absolute', left: '50%', transform: 'translateX(-50%)',
            background: statusTahun.warna, color: '#fff',
            padding: '6px 20px', borderRadius: '999px',
            fontSize: '16px', fontWeight: 700, letterSpacing: '0.3px',
            cursor: 'pointer', whiteSpace: 'nowrap',
            boxShadow: '0 1px 4px rgba(0,0,0,0.12)',
          }"
          @click="gantiTahun"
        >Tahun Anggaran {{ tahun }}</div>
      </el-tooltip>

      <div style="display: flex; align-items: center; gap: 12px;">
        <span style="font-size: 13px; color: #606266;">{{ auth.user?.username }}</span>
        <el-tag size="small" :type="auth.isSuperadmin ? 'danger' : 'info'">
          {{ auth.isSuperadmin ? 'Superadmin' : 'User' }}
        </el-tag>
        <el-button v-if="auth.isSuperadmin" size="small" plain @click="bukaApiKeys">Kelola API Key</el-button>
        <el-button v-if="tahun" size="small" plain @click="gantiTahun">Ganti Tahun</el-button>
        <el-button size="small" @click="logout">Logout</el-button>
      </div>
    </el-header>

    <el-container style="height: calc(100vh - 60px); overflow: hidden;">
      <el-aside
        v-if="tahun"
        width="200px"
        style="
          background: #fff;
          border-right: 1px solid #e4e7ed;
          height: 100%;
          overflow-y: auto;
          flex-shrink: 0;
        "
      >
        <el-menu
          :default-active="activeMenu"
          router
          style="border-right: none; height: 100%;"
        >
          <template v-if="skpdSynced">
            <el-menu-item :index="`/tahun/${tahun}`">
              <el-icon><HomeFilled /></el-icon>
              <span>Beranda</span>
            </el-menu-item>
          </template>

          <el-sub-menu index="referensi">
            <template #title>
              <el-icon><DataAnalysis /></el-icon>
              <span>Referensi</span>
            </template>
            <el-menu-item :index="`/tahun/${tahun}/referensi/skpd`">
              <el-icon><Document /></el-icon>
              <span>SKPD</span>
            </el-menu-item>
            <el-menu-item v-if="skpdSynced" :index="`/tahun/${tahun}/referensi/sub-kegiatan`">
              <el-icon><Document /></el-icon>
              <span>Sub Kegiatan</span>
            </el-menu-item>
            <el-menu-item v-if="skpdSynced" :index="`/tahun/${tahun}/referensi/sumber-dana`">
              <el-icon><Document /></el-icon>
              <span>Sumber Dana</span>
            </el-menu-item>
            <el-menu-item v-if="skpdSynced" :index="`/tahun/${tahun}/referensi/subkegiatan-pmk`">
              <el-icon><Document /></el-icon>
              <span>Subkegiatan PMK</span>
            </el-menu-item>
          </el-sub-menu>

          <el-sub-menu index="dpa">
            <template #title>
              <el-icon><Notebook /></el-icon>
              <span>DPA</span>
            </template>
            <el-menu-item :index="`/tahun/${tahun}/dpa/jadwal`">
              <el-icon><Calendar /></el-icon>
              <span>Jadwal</span>
            </el-menu-item>
            <el-menu-item :index="`/tahun/${tahun}/dpa/tim-tapd`">
              <el-icon><UserFilled /></el-icon>
              <span>Tim TAPD</span>
            </el-menu-item>
            <el-menu-item v-if="skpdSynced" :index="`/tahun/${tahun}/dpa/dokumen`">
              <el-icon><Document /></el-icon>
              <span>Dokumen</span>
            </el-menu-item>
            <el-menu-item v-if="skpdSynced" :index="`/tahun/${tahun}/dpa/dinas`">
              <el-icon><OfficeBuilding /></el-icon>
              <span>Dokumen per Dinas</span>
            </el-menu-item>
          </el-sub-menu>

          <el-menu-item :index="`/tahun/${tahun}/perbup-apbd`">
            <el-icon><Tickets /></el-icon>
            <span>Perbup Penjabaran</span>
          </el-menu-item>

          <template v-if="skpdSynced">
            <el-sub-menu index="sumber-data">
              <template #title>
                <el-icon><FolderOpened /></el-icon>
                <span>Sumber Data</span>
              </template>
              <el-menu-item :index="`/tahun/${tahun}/sumber-data/anggaran`">
                <el-icon><Document /></el-icon>
                <span>Anggaran Rekap</span>
              </el-menu-item>
              <el-menu-item :index="`/tahun/${tahun}/sumber-data/dokumen-realisasi`">
                <el-icon><Document /></el-icon>
                <span>Dokumen Realisasi</span>
              </el-menu-item>
              <el-menu-item :index="`/tahun/${tahun}/sumber-data/dokumen-aklap`">
                <el-icon><Document /></el-icon>
                <span>Dokumen AKLAP</span>
              </el-menu-item>
            </el-sub-menu>

            <el-sub-menu index="rekap-realisasi">
              <template #title>
                <el-icon><DataAnalysis /></el-icon>
                <span>Rekap Realisasi</span>
              </template>
              <el-menu-item :index="`/tahun/${tahun}/rekap-realisasi`">
                <el-icon><Document /></el-icon>
                <span>Per SKPD</span>
              </el-menu-item>
              <el-menu-item :index="`/tahun/${tahun}/rekap-per-urusan`">
                <el-icon><Document /></el-icon>
                <span>Per Urusan</span>
              </el-menu-item>
              <el-menu-item :index="`/tahun/${tahun}/rekap-per-program`">
                <el-icon><Document /></el-icon>
                <span>Per Program</span>
              </el-menu-item>
              <el-menu-item :index="`/tahun/${tahun}/rekap-per-sumber-dana`">
                <el-icon><Document /></el-icon>
                <span>Per Sumber Dana</span>
              </el-menu-item>
            </el-sub-menu>

            <el-menu-item :index="`/tahun/${tahun}/rekap-anggaran`">
              <el-icon><PieChart /></el-icon>
              <span>Rekap Anggaran</span>
            </el-menu-item>

            <el-menu-item :index="`/tahun/${tahun}/rekap-pmk`">
              <el-icon><Histogram /></el-icon>
              <span>Rekap PMK</span>
            </el-menu-item>

            <el-menu-item :index="`/tahun/${tahun}/proyeksi-gaji`">
              <el-icon><Wallet /></el-icon>
              <span>Proyeksi Gaji</span>
            </el-menu-item>

            <el-menu-item :index="`/tahun/${tahun}/rancangan-pagu`">
              <el-icon><CircleCheck /></el-icon>
              <span>Cek Rancangan Pagu</span>
            </el-menu-item>

            <el-sub-menu index="cek-apbd">
              <template #title>
                <el-icon><Finished /></el-icon>
                <span>Cek Kunci APBD</span>
              </template>
              <el-menu-item :index="`/tahun/${tahun}/cek-apbd`">
                <el-icon><List /></el-icon>
                <span>Checklist</span>
              </el-menu-item>
              <el-menu-item :index="`/tahun/${tahun}/cek-apbd/puskesmas`">
                <el-icon><FirstAidKit /></el-icon>
                <span>Puskesmas</span>
              </el-menu-item>
              <el-menu-item :index="`/tahun/${tahun}/cek-apbd/proporsi`">
                <el-icon><ScaleToOriginal /></el-icon>
                <span>Proporsi Pagu OPD</span>
              </el-menu-item>
              <el-menu-item :index="`/tahun/${tahun}/cek-apbd/modal-penunjang`">
                <el-icon><OfficeBuilding /></el-icon>
                <span>Modal di Penunjang</span>
              </el-menu-item>
            </el-sub-menu>

            <el-menu-item :index="`/tahun/${tahun}/efisiensi`">
              <el-icon><TrendCharts /></el-icon>
              <span>Efisiensi Belanja</span>
            </el-menu-item>

            <el-menu-item :index="`/tahun/${tahun}/validasi-subkegiatan`">
              <el-icon><WarningFilled /></el-icon>
              <span>Validasi Sub Kegiatan</span>
            </el-menu-item>
          </template>
        </el-menu>
      </el-aside>

      <el-main style="background: #f0f2f5; padding: 24px 28px; overflow-y: auto; height: 100%;">
        <router-view />
      </el-main>
    </el-container>
  </el-container>
</template>
