export const name = '2026_01_01_000019_create_cek_apbd_acuan_table'

// Nilai acuan untuk menu "Cek Kunci APBD" — alokasi TKD (DAK, DAU SG, DD) dan
// besaran kewajiban daerah, plus pagu per puskesmas per sumber dana. Diinput
// manual karena angkanya bisa berubah sebelum APBD dikunci (rincian TKD
// direvisi), bukan derivasi dari anggaran_rekap.
//
//   jenis = 'item'      -> kunci = kunci item checklist, sub = kunci komponen ('' kalau tidak ada)
//   jenis = 'puskesmas' -> kunci = kode_sub_unit puskesmas, sub = kunci kolom sumber dana
//
// Baris yang tidak ada = acuan belum diinput (beda dengan nilai 0 = memang
// tidak dapat alokasi).
export async function up(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS cek_apbd_acuan (
      id          CHAR(36)      NOT NULL DEFAULT (UUID()),
      tahun_id    CHAR(36)      NOT NULL,
      jenis       VARCHAR(20)   NOT NULL,
      kunci       VARCHAR(100)  NOT NULL,
      sub         VARCHAR(100)  NOT NULL DEFAULT '',
      nama        VARCHAR(255),
      nilai       BIGINT        NOT NULL DEFAULT 0,
      updated_at  TIMESTAMP     DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_cek_apbd_acuan (tahun_id, jenis, kunci, sub),
      FOREIGN KEY (tahun_id) REFERENCES tahun_anggaran(id) ON DELETE CASCADE
    )
  `)
}
