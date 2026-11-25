import 'dotenv/config'
import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { cors } from 'hono/cors'
import authRoutes from './routes/auth.js'
import subkegiatanPmkRoutes from './routes/subkegiatanPmk.js'
import tahunAnggaranRoutes from './routes/tahunAnggaran.js'
import anggaranRekapRoutes from './routes/anggaranRekap.js'
import dokumenRealisasiRoutes from './routes/dokumenRealisasi.js'
import dokumenAklapRoutes from './routes/dokumenAklap.js'
import skpdRoutes from './routes/skpd.js'
import subKegiatanRoutes from './routes/subKegiatan.js'
import sumberDanaRoutes from './routes/sumberDana.js'
import rekapRealisasiRoutes from './routes/rekapRealisasi.js'
import rekapPerUrusanRoutes from './routes/rekapPerUrusan.js'
import rekapPerProgramRoutes from './routes/rekapPerProgram.js'
import rekapPerSumberDanaRoutes from './routes/rekapPerSumberDana.js'
import perbupApbdRoutes from './routes/perbupApbd.js'
import efisiensiRoutes from './routes/efisiensi.js'
import proyeksiGajiRoutes from './routes/proyeksiGaji.js'
import simGajiRoutes from './routes/simGaji.js'
import rancanganPaguRoutes from './routes/rancanganPagu.js'
import cekApbdRoutes from './routes/cekApbd.js'
import apiKeysRoutes from './routes/apiKeys.js'
import syncRoutes from './routes/sync.js'
import mappingRoutes from './routes/mapping.js'
import dpaRoutes from './routes/dpa.js'

const app = new Hono()

app.use('*', cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:5173',
  allowHeaders: ['Content-Type', 'Authorization', 'X-API-Key'],
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE'],
}))

app.route('/api/auth', authRoutes)
app.route('/api/api-keys', apiKeysRoutes)
app.route('/api/sync', syncRoutes)
app.route('/api/tahun-anggaran', tahunAnggaranRoutes)
app.route('/api/referensi/skpd', skpdRoutes)
app.route('/api/referensi/sub-kegiatan', subKegiatanRoutes)
app.route('/api/referensi/sumber-dana', sumberDanaRoutes)
app.route('/api/referensi/subkegiatan-pmk', subkegiatanPmkRoutes)
app.route('/api/sumber-data/anggaran', anggaranRekapRoutes)
app.route('/api/sumber-data/dokumen-realisasi', dokumenRealisasiRoutes)
app.route('/api/sumber-data/dokumen-aklap', dokumenAklapRoutes)
app.route('/api/rekap-realisasi', rekapRealisasiRoutes)
app.route('/api/rekap-per-urusan', rekapPerUrusanRoutes)
app.route('/api/rekap-per-program', rekapPerProgramRoutes)
app.route('/api/rekap-per-sumber-dana', rekapPerSumberDanaRoutes)
app.route('/api/perbup-apbd', perbupApbdRoutes)
app.route('/api/efisiensi', efisiensiRoutes)
app.route('/api/proyeksi-gaji', proyeksiGajiRoutes)
app.route('/api/sim-gaji', simGajiRoutes)
app.route('/api/rancangan-pagu', rancanganPaguRoutes)
app.route('/api/cek-apbd', cekApbdRoutes)
app.route('/api/mapping-pmk', mappingRoutes)
app.route('/api/dpa', dpaRoutes)

serve({ fetch: app.fetch, port: 3001 }, () => {
  console.log('API running on http://localhost:3001')
})
