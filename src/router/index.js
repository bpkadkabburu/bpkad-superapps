import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import { useTahunStore } from '../stores/tahun'

const routes = [
  {
    path: '/login',
    name: 'Login',
    component: () => import('../views/LoginView.vue'),
    meta: { requiresAuth: false }
  },
  {
    path: '/',
    component: () => import('../views/LayoutView.vue'),
    meta: { requiresAuth: true },
    children: [
      {
        path: '',
        name: 'SelectYear',
        component: () => import('../views/SelectYearView.vue')
      },
      {
        path: 'api-keys',
        name: 'ApiKeys',
        component: () => import('../views/ApiKeysView.vue'),
        meta: { requiresSuperadmin: true }
      },
      {
        path: 'tahun/:tahun',
        children: [
          {
            path: '',
            name: 'Home',
            component: () => import('../views/HomeView.vue')
          },
          {
            path: 'referensi',
            children: [
              {
                path: 'skpd',
                name: 'ReferensiSKPD',
                component: () => import('../views/referensi/SkpdView.vue')
              },
              {
                path: 'sub-kegiatan',
                name: 'ReferensiSubKegiatan',
                component: () => import('../views/referensi/SubKegiatanView.vue'),
                meta: { requiresSkpdSync: true }
              },
              {
                path: 'sumber-dana',
                name: 'ReferensiSumberDana',
                component: () => import('../views/referensi/SumberDanaView.vue'),
                meta: { requiresSkpdSync: true }
              },
              {
                path: 'subkegiatan-pmk',
                name: 'SubkegiatanPMK',
                component: () => import('../views/SubkegiatanPMKView.vue'),
                meta: { requiresSkpdSync: true }
              }
            ]
          },
          {
            path: 'sumber-data',
            children: [
              {
                path: 'anggaran',
                name: 'AnggaranRekap',
                component: () => import('../views/AnggaranRekapView.vue'),
                meta: { requiresSkpdSync: true }
              },
              {
                path: 'dokumen-realisasi',
                name: 'DokumenRealisasi',
                component: () => import('../views/DokumenRealisasiView.vue'),
                meta: { requiresSkpdSync: true }
              },
              {
                path: 'dokumen-aklap',
                name: 'DokumenAklap',
                component: () => import('../views/DokumenAklapView.vue'),
                meta: { requiresSkpdSync: true }
              }
            ]
          },
          {
            // Data DPA kiriman penat-extension. Jadwal dan Tim TAPD tidak
            // bergantung ke referensi SKPD; matriks dokumen butuh daftar dinasnya.
            path: 'dpa',
            children: [
              {
                path: 'jadwal',
                name: 'DpaJadwal',
                component: () => import('../views/dpa/JadwalView.vue')
              },
              {
                path: 'tim-tapd',
                name: 'DpaTimTapd',
                component: () => import('../views/dpa/TimTapdView.vue')
              },
              {
                path: 'dokumen',
                name: 'DpaDokumen',
                component: () => import('../views/dpa/DokumenView.vue'),
                meta: { requiresSkpdSync: true }
              },
              {
                path: 'dinas',
                name: 'DpaDinas',
                component: () => import('../views/dpa/DinasView.vue'),
                meta: { requiresSkpdSync: true }
              }
            ]
          },
          {
            // Alat mandiri: sumbernya file Excel Lampiran I, tidak butuh data SIPD
            path: 'perbup-apbd',
            name: 'PerbupApbd',
            component: () => import('../views/PerbupApbdView.vue')
          },
          {
            path: 'rekap-realisasi',
            name: 'RekapRealisasi',
            component: () => import('../views/RekapRealisasiView.vue'),
            meta: { requiresSkpdSync: true }
          },
          {
            path: 'rekap-per-urusan',
            name: 'RekapPerUrusan',
            component: () => import('../views/RekapPerUrusanView.vue'),
            meta: { requiresSkpdSync: true }
          },
          {
            path: 'rekap-per-program',
            name: 'RekapPerProgram',
            component: () => import('../views/RekapPerProgramView.vue'),
            meta: { requiresSkpdSync: true }
          },
          {
            path: 'rekap-per-sumber-dana',
            name: 'RekapPerSumberDana',
            component: () => import('../views/RekapPerSumberDanaView.vue'),
            meta: { requiresSkpdSync: true }
          },
          {
            path: 'rekap-anggaran',
            name: 'RekapAnggaran',
            component: () => import('../views/RekapAnggaranView.vue'),
            meta: { requiresSkpdSync: true }
          },
          {
            path: 'rekap-pmk',
            name: 'RekapPMK',
            component: () => import('../views/RekapPMKView.vue'),
            meta: { requiresSkpdSync: true }
          },
          {
            path: 'proyeksi-gaji',
            name: 'ProyeksiGaji',
            component: () => import('../views/ProyeksiGajiView.vue'),
            meta: { requiresSkpdSync: true }
          },
          {
            path: 'rancangan-pagu',
            name: 'CekRancanganPagu',
            component: () => import('../views/CekRancanganPaguView.vue'),
            meta: { requiresSkpdSync: true }
          },
          {
            path: 'cek-apbd',
            name: 'CekApbd',
            component: () => import('../views/CekApbdView.vue'),
            meta: { requiresSkpdSync: true }
          },
          {
            path: 'cek-apbd/puskesmas',
            name: 'CekApbdPuskesmas',
            component: () => import('../views/CekApbdPuskesmasView.vue'),
            meta: { requiresSkpdSync: true }
          },
          {
            path: 'cek-apbd/proporsi',
            name: 'CekApbdProporsi',
            component: () => import('../views/CekApbdProporsiView.vue'),
            meta: { requiresSkpdSync: true }
          },
          {
            path: 'cek-apbd/modal-penunjang',
            name: 'CekApbdModalPenunjang',
            component: () => import('../views/CekApbdModalPenunjangView.vue'),
            meta: { requiresSkpdSync: true }
          },
          {
            path: 'efisiensi',
            name: 'EfisiensiBelanja',
            component: () => import('../views/EfisiensiBelanjaView.vue'),
            meta: { requiresSkpdSync: true }
          },
          {
            path: 'validasi-subkegiatan',
            name: 'ValidasiSubKegiatan',
            component: () => import('../views/ValidasiSubKegiatanView.vue'),
            meta: { requiresSkpdSync: true }
          }
        ]
      }
    ]
  }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

router.beforeEach((to) => {
  const auth = useAuthStore()

  if (to.meta.requiresAuth !== false && !auth.isLoggedIn) {
    return { name: 'Login' }
  }

  if (to.meta.requiresSuperadmin && auth.user?.role !== 'superadmin') {
    return { name: 'SelectYear' }
  }

  // Guard: redirect ke halaman SKPD jika belum sync
  if (to.meta.requiresSkpdSync) {
    const tahunStore = useTahunStore()
    const tahun = to.params.tahun
    if (!tahunStore.skpdSyncedAt) {
      return { name: 'ReferensiSKPD', params: { tahun } }
    }
  }
})

export default router
