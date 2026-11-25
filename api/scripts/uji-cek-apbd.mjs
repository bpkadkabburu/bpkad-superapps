// Pengujian utils/cekApbd.js — pemetaan baris anggaran ke item checklist
// Cek Kunci APBD. Bagian pertama murni (nama sumber dana/rekening nyata dari
// SIPD); bagian kedua read-only ke database: tiap nama sumber dana DAK/DAU SG
// di referensi harus jatuh ke tepat satu item, bukan "belum terpetakan".
//
//   cd api && npm run uji:cek-apbd

import 'dotenv/config'
import db from '../src/db.js'
import { petakanBaris, sdTerpetakan, statusItem, kolomPuskesmas, ITEM } from '../src/utils/cekApbd.js'

let gagal = 0
function cek(nama, lulus, catatan) {
  if (lulus) console.log(`  ok    ${nama}${catatan ? `  (${catatan})` : ''}`)
  else { gagal++; console.log(`  GAGAL ${nama}${catatan ? `  (${catatan})` : ''}`) }
}

const petaSd = (nama, extra = {}) => petakanBaris({ nama_sumber_dana: nama, kode_rekening: '5.1.02.01.001.00001', nama_rekening: 'x', ...extra })
const kunciDi = (hasil, grup) => hasil.find(h => h.item.grup === grup)
const itemSd = (nama, grup) => kunciDi(petaSd(nama), grup)?.item.kunci ?? null
const kompSd = (nama, grup) => kunciDi(petaSd(nama), grup)?.komponen ?? null

console.log('\nCek Kunci APBD — pemetaan item\n')

console.log('DAK Non Fisik (dua generasi kode, nama berbeda)')
cek('BOS Reguler lama', itemSd('DAK Non Fisik-BOS Reguler', 'dak_nf') === 'bos_reguler')
cek('BOS Reguler BOSP', itemSd('DAK Non Fisik-Dana BOSP-BOS Reguler', 'dak_nf') === 'bos_reguler')
cek('TPG PNSD', itemSd('DAK Non Fisik-TPG PNSD', 'dak_nf') === 'tpg')
cek('TPG ASN', itemSd('DAK Non Fisik-Tunjangan Guru ASN Daerah-Tunjangan Profesi Guru', 'dak_nf') === 'tpg')
cek('TKG ASN', itemSd('DAK Non Fisik-Tunjangan Guru ASN Daerah-Tunjangan Khusus Guru', 'dak_nf') === 'tkg')
cek('Tamsil ASN', itemSd('DAK Non Fisik-Tunjangan Guru ASN Daerah-Tambahan Penghasilan Guru', 'dak_nf') === 'tamsil')
cek('BOP PAUD gabungan', itemSd('DAK Non Fisik-BOP PAUD', 'dak_nf') === 'bop_paud' && kompSd('DAK Non Fisik-BOP PAUD', 'dak_nf') === null)
cek('BOP PAUD Afirmasi -> komponen', kompSd('DAK Non Fisik-Dana BOSP-BOP PAUD Afirmasi', 'dak_nf') === 'afirmasi')
cek('BOP Kesetaraan Reguler -> komponen', itemSd('DAK Non Fisik-Dana BOSP-BOP Kesetaraan Reguler', 'dak_nf') === 'bop_kesetaraan'
  && kompSd('DAK Non Fisik-Dana BOSP-BOP Kesetaraan Reguler', 'dak_nf') === 'reguler')
cek('BOK Kab/Kota', itemSd('DAK Non Fisik-Dana BOK-BOK Dinas-BOK Kabupaten/Kota', 'dak_nf') === 'bok_kab')
cek('BOK Puskesmas', itemSd('DAK Non Fisik-Dana BOK-BOK Puskesmas', 'dak_nf') === 'bok_puskesmas')
cek('BOK POM', itemSd('DAK Non Fisik-Dana BOK-BOK Dinas-BOK Pengawasan Obat dan Makanan', 'dak_nf') === 'bok_pom')
cek('Tunjangan khusus dokter bukan TKG', itemSd('DAK Non Fisik-BOK-Tunjangan Khusus Bagi Dokter Spesialis, Dokter Subspesialis', 'dak_nf') === 'bok_tunsus')
cek('BOKB-KB', itemSd('DAK Non Fisik-BOKB-KB', 'dak_nf') === 'bokb')
cek('Bantuan Operasional KB', itemSd('DAK Non Fisik-Bantuan Operasional Keluarga Berencana', 'dak_nf') === 'bokb')
cek('BOKKB-BOK (kode lama) tidak dianggap BOKB', itemSd('DAK Non Fisik-BOKKB-BOK ', 'dak_nf') === null)
cek('Museum vs Taman Budaya', itemSd('DAK Non Fisik-BOP Museum dan Taman Budaya-Museum', 'dak_nf') === 'bop_museum'
  && itemSd('DAK Non Fisik-BOP Museum dan Taman Budaya-Taman Budaya', 'dak_nf') === 'bop_taman_budaya')
cek('Sisa DAK tidak ikut', petaSd('Sisa DAK Non Fisik-Dana BOSP-BOP Kesetaraan Reguler').length === 0)

console.log('\nDAK Fisik, DAU SG')
cek('DAK Fisik kesehatan', itemSd('DAK Fisik-Bidang Kesehatan dan KB-Reguler-Pelayanan Kesehatan Dasar', 'dak_fisik') === 'fisik_kesehatan')
cek('DAK Fisik air minum', itemSd('DAK Fisik-Bidang Air Minum-Reguler', 'dak_fisik') === 'fisik_air_minum')
cek('DAK Fisik bidang tak dikenal -> lainnya', itemSd('DAK Fisik-Bidang Kelautan dan Perikanan', 'dak_fisik') === 'fisik_lain')
cek('DAU SG pendidikan', itemSd('DAU yang Ditentukan Penggunaannya Bidang Pendidikan', 'dau_sg') === 'dau_pendidikan')
cek('DAU tambahan kelurahan', itemSd('DAU Tambahan Dukungan Pendanaan Kelurahan', 'dau_sg') === 'dau_kelurahan')
cek('DAU umum bukan DAU SG', petaSd('Dana Alokasi Umum (DAU)').length === 0)

console.log('\nRekening ke desa (format 2025 dan 2026)')
const dd26 = petakanBaris({ nama_sumber_dana: 'Dana Alokasi Umum (DAU)', kode_rekening: '5.4.02.05.002.00004', nama_rekening: 'Belanja Bantuan Keuangan Khusus Kabupaten/Kota kepada Desa yang bersumber dari Dana Desa' })
cek('DD 2026 lewat rekening', kunciDi(dd26, 'dd')?.item.kunci === 'dd')
cek('DD dengan sumber dana DAU ditandai', !kunciDi(dd26, 'dd').item.harapSd.test('Dana Alokasi Umum (DAU)'))
const add25 = petakanBaris({ nama_sumber_dana: 'Dana Alokasi Umum (DAU)', kode_rekening: '5.4.02.05.02.0005', nama_rekening: 'Belanja Bantuan Keuangan Khusus Kabupaten/Kota kepada Desa yang bersumber dari Alokasi Dana Desa' })
cek('ADD 2025 lewat rekening', kunciDi(add25, 'kewajiban')?.item.kunci === 'add')
cek('ADD tidak masuk DD', !kunciDi(add25, 'dd'))
const bhp = petakanBaris({ nama_sumber_dana: 'Pajak Daerah', kode_rekening: '5.4.01.01.03.0001', nama_rekening: 'Belanja Bagi Hasil Pajak Daerah Kepada Pemerintahan Desa' })
cek('BHP', kunciDi(bhp, 'kewajiban')?.item.kunci === 'bhp')
const bhr = petakanBaris({ nama_sumber_dana: 'DAU', kode_rekening: '5.4.01.02.001.00001', nama_rekening: 'Belanja Bagi Hasil Retribusi Daerah Kabupaten/Kota Kepada Pemerintah Desa' })
cek('BHR', kunciDi(bhr, 'kewajiban')?.item.kunci === 'bhr')

console.log('\nEarmark pajak/retribusi')
cek('Opsen PKB', itemSd('Opsen PKB', 'kewajiban') === 'opsen_pkb')
cek('PBJT-TL', itemSd('PBJT-Konsumsi Tenaga Listrik dari Sumber Lain', 'kewajiban') === 'pbjt_tl')
cek('Pajak Rokok', itemSd('Pendapatan Bagi Hasil Pajak Rokok', 'kewajiban') === 'pajak_rokok')
cek('Retribusi Puskesmas', itemSd('Retribusi Pelayanan Kesehatan di Puskesmas', 'kewajiban') === 'retribusi_puskesmas')
cek('Retribusi Pustu ikut puskesmas', itemSd('Retribusi Pelayanan Kesehatan di Puskesmas Pembantu', 'kewajiban') === 'retribusi_puskesmas')
cek('Retribusi RSUD', itemSd('Retribusi Pelayanan Kesehatan di Rumah Sakit Umum Daerah', 'kewajiban') === 'retribusi_rsud')

console.log('\nKolom puskesmas')
const kp = (nama) => kolomPuskesmas({ nama_sumber_dana: nama })
cek('Kapitasi', kp('Pendapatan Dana Kapitasi JKN pada FKTP') === 'kapitasi')
cek('Nonkapitasi tidak tertukar', kp('Pendapatan Klaim Pelayanan Kesehatan/Nonkapitasi') === 'nonkapitasi')
cek('BOK Puskesmas', kp('DAK Non Fisik-Dana BOK-BOK Puskesmas') === 'bok')
cek('DAU -> lain', kp('Dana Alokasi Umum (DAU)') === null)

console.log('\nStatus')
cek('sama, persis', statusItem('sama', 100, 100) === 'sesuai')
cek('sama, lebih', statusItem('sama', 100, 120) === 'lebih')
cek('minimal, lebih tetap sesuai', statusItem('minimal', 100, 120) === 'sesuai')
cek('minimal, kurang', statusItem('minimal', 100, 90) === 'kurang')
cek('acuan belum diinput', statusItem('sama', null, 5) === 'belum_acuan')
cek('acuan 0 dan tidak terinput', statusItem('sama', 0, 0) === 'kosong')
cek('acuan 0 tapi terinput', statusItem('sama', 0, 5) === 'lebih')

console.log('\nReferensi sumber dana di database (read-only)')
const [ref] = await db.query(
  `SELECT DISTINCT TRIM(nama_dana) AS nama FROM sumber_dana
   WHERE nama_dana REGEXP '^(DAK Non Fisik|DAK Fisik|DAU yang Ditentukan|DAU Tambahan)-?'
     AND kode_dana REGEXP '\\\\.[0-9]{4,5}$'`
)
const tak = ref.map(r => r.nama).filter(n => !sdTerpetakan(n))
// Kode lama BOKKB (BOK/Akreditasi/Jampersal/PK2UKM generasi lama) sengaja tidak
// dipetakan — kalau muncul di anggaran, tampil di "belum terpetakan".
const dikecualikan = /BOKKB-(BOK\s*$|Akreditasi|Jaminan Persalinan)/i
const takTerduga = tak.filter(n => !dikecualikan.test(n))
cek(`semua ${ref.length} nama DAK/DAU SG di referensi terpetakan`, takTerduga.length === 0,
  takTerduga.length ? takTerduga.join(' | ') : `${tak.length} kode lama BOKKB dikecualikan`)

const kunci = ITEM.map(i => i.kunci)
cek('kunci item unik', new Set(kunci).size === kunci.length)

await db.end()
console.log(gagal ? `\n${gagal} pengujian GAGAL\n` : '\nSemua pengujian lulus\n')
process.exit(gagal ? 1 : 0)
