# PRD: VPSentinel – Aplikasi Pemantauan Server VPS Real-Time

> **Versi:** 1.0 · **Status:** Draft · **Tanggal:** 2025-04-05 · **Penulis:** PRD Engine Pro

---

## 1. Ringkasan (Overview)

**VPSentinel** adalah aplikasi berbasis web yang dirancang untuk memantau kondisi server VPS secara real-time. Aplikasi ini memberikan visibilitas penuh terhadap penggunaan CPU, memori, penyimpanan, dan lalu lintas jaringan. Ditujukan bagi administrator sistem, pengembang, dan pengguna teknis, VPSentinel memungkinkan pengguna mendeteksi anomali sebelum dampaknya terasa, serta menerima notifikasi otomatis ketika sumber daya melebihi ambang batas yang ditentukan.

Aplikasi ini menggabungkan antarmuka dashboard yang intuitif dengan integrasi data langsung dari server melalui agent ringan yang dapat dipasang mudah.

---

## 2. Tujuan & Sasaran

### Tujuan Produk
- Memberikan visibilitas real-time atas kinerja VPS.
- Mengurangi waktu deteksi dan respon terhadap potensi masalah performa.
- Menyederhanakan proses pemantauan dengan menggabungkan semua metrik ke dalam satu antarmuka.

### Sasaran Bisnis (KPI)
- Pengguna aktif bulanan (MAU) mencapai 5.000 dalam 6 bulan pertama.
- Retensi pengguna 7 hari ≥ 70%.
- Waktu rata-rata deteksi anomali < 1 menit.
- Jumlah server terhubung ≥ 1.000 dalam 6 bulan.

---

## 3. Target Pengguna & Persona

### Segmentasi Pengguna
| Segmen | Karakteristik | Kebutuhan Utama |
|--------|---------------|------------------|
| Pengembang Indie | Mengelola 1–3 VPS untuk aplikasi pribadi atau klien | Monitoring sederhana dan notifikasi |
| Startup Teknologi | Tim kecil yang mengelola infrastruktur aplikasi | Dashboard bersama dan pelaporan |
| Tim Operasional | Mengelola lebih dari 5 VPS | Alert terpusat, analitik lanjutan |

### Persona Utama
**Nama:** Andi, SysAdmin  
**Usia:** 28  
**Peran:** Administrator sistem di startup hosting lokal  
**Kebutuhan:** Memantau performa server secara real-time dan menerima notifikasi ketika ada anomali. Ingin solusi yang mudah dipasang dan dikelola tanpa perlu integrasi rumit.

---

## 4. Masalah yang Dipecahkan

1. **Kurangnya visibilitas real-time** tentang performa VPS sehingga masalah baru terdeteksi setelah dampaknya terasa.
2. **Penggunaan banyak alat monitoring terpisah**, menyulitkan pengelolaan dan meningkatkan beban kerja.
3. **Tidak adanya notifikasi otomatis**, sehingga pengguna harus memantau secara manual.
4. **Kesulitan dalam mengintegrasikan data pemantauan** dengan sistem logging atau dashboard eksternal.

---

## 5. Use Cases / User Stories

### Use Cases Utama
| No | Nama Use Case | Aktor | Deskripsi Singkat |
|----|---------------|-------|-------------------|
| UC-01 | Melihat metrik real-time | Pengguna Terdaftar | Pengguna melihat grafik penggunaan CPU, memori, dan penyimpanan. |
| UC-02 | Menerima notifikasi alert | Pengguna Terdaftar | Sistem mengirimkan notifikasi jika penggunaan melebihi ambang batas. |
| UC-03 | Menambahkan server baru | Pengguna Terdaftar | Pengguna mendaftarkan VPS baru ke dalam sistem. |
| UC-04 | Menganalisis lalu lintas jaringan | Pengguna Terdaftar | Pengguna melihat statistik lalu lintas masuk/keluar. |
| UC-05 | Mengonfigurasi ambang batas alert | Pengguna Terdaftar | Pengguna menyesuaikan batas maksimal penggunaan sumber daya. |

### Use Case Diagram

```plantuml
@startuml
left to right direction
skinparam usecase {
  BackgroundColor LightBlue
}

actor "Pengguna Terdaftar" as User

rectangle System {
  usecase "Melihat Metrik Real-Time\n(UC-01)" as UC1
  usecase "Menerima Notifikasi Alert\n(UC-02)" as UC2
  usecase "Menambahkan Server Baru\n(UC-03)" as UC3
  usecase "Menganalisis Lalu Lintas\n(UC-04)" as UC4
  usecase "Mengonfigurasi Ambang Batas\n(UC-05)" as UC5
}

User --> UC1
User --> UC2
User --> UC3
User --> UC4
User --> UC5

UC2 .> UC1 : include
UC3 .> UC1 : extends
@enduml
```

---

## 6. Alur Pengguna (User Flow)

### Activity Diagram: Onboarding & Monitoring Dashboard

```plantuml
@startuml
start
:Pengguna terdaftar;
if (Sudah memiliki akun?) then (ya)
  :Login;
else (belum)
  :Registrasi akun;
  :Verifikasi email;
  :Login;
endif
:Masuk ke dashboard utama;
:Memuat daftar server;
if (Server belum terhubung?) then (ya)
  :Tampilkan panduan instalasi agent;
  :Salin token API;
endif
:Menampilkan grafik penggunaan sumber daya;
:Mengaktifkan refresh otomatis setiap 30 detik;
:Menampilkan notifikasi jika ada alert;
stop
@enduml
```

---

## 7. Kebutuhan Fungsional & Fitur Utama (MVP)

| Fitur | Prioritas (MoSCoW) | Deskripsi |
|-------|--------------------|-----------|
| Dashboard Monitoring Real-Time | **Must have** | Menampilkan grafik penggunaan CPU, memori, dan penyimpanan secara live. |
| Sistem Notifikasi Alert | **Must have** | Mengirimkan notifikasi email atau dalam aplikasi saat penggunaan melebihi ambang batas. |
| Registrasi Server | **Must have** | Memungkinkan pengguna menambahkan VPS baru dengan token API. |
| Konfigurasi Ambang Batas | **Should have** | Pengguna dapat menyesuaikan batas maksimal penggunaan sumber daya. |
| Analisis Lalu Lintas Jaringan | **Could have** | Menampilkan statistik bandwidth masuk dan keluar. |
| Export Data Monitoring | **Won't have** | Fitur ekspor data ke CSV/JSON untuk pelaporan. |

---

## 8. Kriteria Penerimaan (Acceptance Criteria)

### Fitur: Dashboard Monitoring Real-Time
- **Given** pengguna telah login,
- **When** pengguna membuka dashboard,
- **Then** pengguna melihat grafik penggunaan CPU, memori, dan penyimpanan yang diperbarui secara real-time setiap 30 detik.

### Fitur: Notifikasi Alert
- **Given** pengguna telah mengonfigurasi ambang batas penggunaan CPU (misalnya 90%),
- **When** penggunaan CPU melebihi 90%,
- **Then** sistem mengirimkan notifikasi ke perangkat pengguna.

### Fitur: Registrasi Server
- **Given** pengguna ingin menambahkan VPS baru,
- **When** pengguna mengisi formulir registrasi dan menyalin token API,
- **Then** server muncul di daftar server pengguna dan data mulai ditampilkan.

---

## 9. Kebutuhan Non-Fungsional (NFR)

| Kategori | Persyaratan |
|----------|-------------|
| Performa | Respons API < 300ms, refresh data tiap 30 detik |
| Keamanan | Enkripsi end-to-end untuk data sensitif (token, metrik), autentikasi JWT |
| Skalabilitas | Mendukung hingga 10.000 server terhubung secara simultan |
| Ketersediaan (SLA) | Uptime ≥ 99.9%, failover otomatis |
| Usability / Aksesibilitas | UI responsif, kompatibel dengan browser modern, WCAG 2.1 compliant |
| Maintainability | Kode modular, CI/CD pipeline otomatis, dokumentasi API terotomatisasi |

---

## 10. Fitur Lanjutan (Post-MVP)

| Fitur | Prioritas | Deskripsi |
|-------|-----------|-----------|
| Export Data ke CSV/JSON | Could have | Unduh laporan performa harian/mingguan |
| Integrasi Slack/Discord | Should have | Kirim alert langsung ke channel tim |
| Prediksi Anomali dengan AI | Won't have | Deteksi anomali berbasis machine learning |
| Dashboard Bersama Tim | Could have | Akses bersamaan untuk tim teknis |
| Topologi Jaringan Visual | Could have | Visualisasi jaringan server secara grafis |

---

## 11. Arsitektur Teknis

### Ringkasan Arsitektur
VPSentinel menggunakan arsitektur berbasis komponen terpisah:
- **Frontend**: Next.js (React) untuk antarmuka pengguna.
- **Backend**: Next.js API Routes + tRPC untuk komunikasi type-safe antara klien dan server.
- **Database**: MongoDB untuk menyimpan data pengguna, konfigurasi server, dan log metrik.
- **Agent Server**: Script ringan (Node.js/Bash) yang diinstal di VPS pengguna untuk mengumpulkan metrik.
- **Deployment**: Vercel untuk deployment frontend dan backend, MongoDB Atlas untuk database.

### Komponen Utama
```
[Pengguna] → [Next.js Frontend]
                 ↓
           [Next.js API / tRPC]
                 ↓
         [MongoDB (Atlas)]
                 ↓
       [Agent di VPS Pengguna]
```

---

## 12. Skema Data (High-Level ERD)

```plantuml
@startuml
entity "User" {
  * id : ObjectId
  * email : String
  * name : String
  * createdAt : DateTime
}

entity "Server" {
  * id : ObjectId
  * name : String
  * ipAddress : String
  * tokenApi : String
  * userId : ObjectId
  * createdAt : DateTime
}

entity "Metric" {
  * id : ObjectId
  * serverId : ObjectId
  * cpuUsage : Float
  * memoryUsage : Float
  * diskUsage : Float
  * networkIn : Long
  * networkOut : Long
  * timestamp : DateTime
}

entity "AlertSetting" {
  * id : ObjectId
  * serverId : ObjectId
  * thresholdCpu : Float
  * thresholdMemory : Float
  * thresholdDisk : Float
  * createdAt : DateTime
}

User "1" --o "many" Server : memiliki
Server "1" --o "many" Metric : memiliki
Server "1" --o "1" AlertSetting : memiliki
@enduml
```

---

## 13. API & Integrasi Eksternal

### API Endpoints (via tRPC)
| Endpoint | Metode | Deskripsi |
|----------|--------|-----------|
| `servers.list` | Query | Daftar server milik pengguna |
| `servers.create` | Mutation | Tambahkan server baru |
| `metrics.fetchRealTime` | Query | Ambil metrik terbaru dari server |
| `alerts.updateThreshold` | Mutation | Perbarui ambang batas alert |
| `notifications.list` | Query | Daftar notifikasi untuk pengguna |

### Integrasi Eksternal
| Layanan | Tujuan |
|---------|--------|
| Email Service (Nodemailer/Mailgun) | Kirim notifikasi alert |
| WebSocket (Socket.IO) | Push data real-time ke frontend |
| MongoDB Atlas | Penyimpanan data utama |
| Vercel | Deployment frontend dan backend |

---

## 14. Metrik Sukses (KPI)

| Metrik | Target | Frekuensi Pengukuran |
|--------|--------|----------------------|
| Jumlah Server Terhubung | ≥ 1.000 | Harian |
| Waktu Rata-Rata Deteksi Anomali | < 1 menit | Real-time |
| Respon API | < 300ms | Tiap permintaan |
| Uptime Aplikasi | 99.9% | Bulanan |
| Retention 7 Hari | ≥ 70% | Mingguan |
| Pengguna Aktif Bulanan | 5.000 | Bulanan |

---

## 15. Risiko & Mitigasi

| Risiko | Dampak | Mitigasi |
|--------|--------|----------|
| Agent gagal mengirim data | Data monitoring terputus | Retry otomatis + log error lokal |
| Overload pada server backend | Latency meningkat | Rate limiting + caching Redis |
| Kehilangan token API | Pengguna tidak dapat mengakses server | Regenerasi token otomatis |
| Kenaikan biaya hosting | Over budget | Monitor penggunaan sumber daya secara berkala |
| Keamanan data bocleh | Kepercayaan pengguna menurun | Enkripsi data, audit keamanan rutin |

---

## 16. Roadmap & Milestones (3–6 Bulan Pertama)

| Bulan | Fokus | Deliverables |
|-------|-------|--------------|
| Bulan 1 | MVP Development | Dashboard, registrasi server, alert dasar |
| Bulan 2 | Testing & Beta Launch | Uji coba dengan 50 pengguna beta |
| Bulan 3 | Public Release | Peluncuran publik, dukungan email alert |
| Bulan 4 | Performance Tuning | Optimasi backend, caching, rate limiting |
| Bulan 5 | Fitur Notifikasi Lanjutan | Integrasi Slack, Discord |
| Bulan 6 | Pelaporan dan Analitik | Export data, laporan performa otomatis |

---

## 17. Asumsi & Out-of-Scope

### Asumsi
- Pengguna memiliki akses SSH ke VPS yang ingin dipantau.
- Internet tersedia di server VPS untuk mengirimkan data ke backend.
- Budget operasional cukup untuk menjangkau layanan cloud seperti Vercel dan MongoDB Atlas.

### Out-of-Scope
- Pengembangan agent native untuk sistem operasi tertentu (Windows).
- Fitur prediksi anomali dengan machine learning.
- Dukungan untuk jaringan privat tanpa akses internet langsung.
- Manajemen pengguna multi-role (admin/user biasa) — fokus pada pengguna tunggal.
- Custom domain untuk dashboard pengguna — hanya subdomain default yang disediakan.
</think># PRD: VPSentinel – Aplikasi Pemantauan Server VPS Real-Time

> **Versi:** 1.0 · **Status:** Draft · **Tanggal:** 2025-04-05 · **Penulis:** PRD Engine Pro

---

## 1. Ringkasan (Overview)

**VPSentinel** adalah aplikasi berbasis web yang dirancang untuk memantau kondisi server VPS secara real-time. Aplikasi ini memberikan visibilitas penuh terhadap penggunaan CPU, memori, penyimpanan, dan lalu lintas jaringan. Ditujukan bagi administrator sistem, pengembang, dan pengguna teknis, VPSentinel memungkinkan pengguna mendeteksi anomali sebelum dampaknya terasa, serta menerima notifikasi otomatis ketika sumber daya melebihi ambang batas yang ditentukan.

Aplikasi ini menggabungkan antarmuka dashboard yang intuitif dengan integrasi data langsung dari server melalui agent ringan yang dapat dipasang mudah.

---

## 2. Tujuan & Sasaran

### Tujuan Produk
- Memberikan visibilitas real-time atas kinerja VPS.
- Mengurangi waktu deteksi dan respon terhadap potensi masalah performa.
- Menyederhanakan proses pemantauan dengan menggabungkan semua metrik ke dalam satu antarmuka.

### Sasaran Bisnis (KPI)
- Pengguna aktif bulanan (MAU) mencapai 5.000 dalam 6 bulan pertama.
- Retensi pengguna 7 hari ≥ 70%.
- Waktu rata-rata deteksi anomali < 1 menit.
- Jumlah server terhubung ≥ 1.000 dalam 6 bulan.

---

## 3. Target Pengguna & Persona

### Segmentasi Pengguna
| Segmen | Karakteristik | Kebutuhan Utama |
|--------|---------------|------------------|
| Pengembang Indie | Mengelola 1–3 VPS untuk aplikasi pribadi atau klien | Monitoring sederhana dan notifikasi |
| Startup Teknologi | Tim kecil yang mengelola infrastruktur aplikasi | Dashboard bersama dan pelaporan |
| Tim Operasional | Mengelola lebih dari 5 VPS | Alert terpusat, analitik lanjutan |

### Persona Utama
**Nama:** Andi, SysAdmin  
**Usia:** 28  
**Peran:** Administrator sistem di startup hosting lokal  
**Kebutuhan:** Memantau performa server secara real-time dan menerima notifikasi ketika ada anomali. Ingin solusi yang mudah dipasang dan dikelola tanpa perlu integrasi rumit.

---

## 4. Masalah yang Dipecahkan

1. **Kurangnya visibilitas real-time** tentang performa VPS sehingga masalah baru terdeteksi setelah dampaknya terasa.
2. **Penggunaan banyak alat monitoring terpisah**, menyulitkan pengelolaan dan meningkatkan beban kerja.
3. **Tidak adanya notifikasi otomatis**, sehingga pengguna harus memantau secara manual.
4. **Kesulitan dalam mengintegrasikan data pemantauan** dengan sistem logging atau dashboard eksternal.

---

## 5. Use Cases / User Stories

### Use Cases Utama
| No | Nama Use Case | Aktor | Deskripsi Singkat |
|----|---------------|-------|-------------------|
| UC-01 | Melihat metrik real-time | Pengguna Terdaftar | Pengguna melihat grafik penggunaan CPU, memori, dan penyimpanan. |
| UC-02 | Menerima notifikasi alert | Pengguna Terdaftar | Sistem mengirimkan notifikasi jika penggunaan melebihi ambang batas. |
| UC-03 | Menambahkan server baru | Pengguna Terdaftar | Pengguna mendaftarkan VPS baru ke dalam sistem. |
| UC-04 | Menganalisis lalu lintas jaringan | Pengguna Terdaftar | Pengguna melihat statistik lalu lintas masuk/keluar. |
| UC-05 | Mengonfigurasi ambang batas alert | Pengguna Terdaftar | Pengguna menyesuaikan batas maksimal penggunaan sumber daya. |

### Use Case Diagram

```plantuml
@startuml
left to right direction
skinparam usecase {
  BackgroundColor LightBlue
}

actor "Pengguna Terdaftar" as User

rectangle System {
  usecase "Melihat Metrik Real-Time\n(UC-01)" as UC1
  usecase "Menerima Notifikasi Alert\n(UC-02)" as UC2
  usecase "Menambahkan Server Baru\n(UC-03)" as UC3
  usecase "Menganalisis Lalu Lintas\n(UC-04)" as UC4
  usecase "Mengonfigurasi Ambang Batas\n(UC-05)" as UC5
}

User --> UC1
User --> UC2
User --> UC3
User --> UC4
User --> UC5

UC2 .> UC1 : include
UC3 .> UC1 : extends
@enduml
```

---

## 6. Alur Pengguna (User Flow)

### Activity Diagram: Onboarding & Monitoring Dashboard

```plantuml
@startuml
start
:Pengguna terdaftar;
if (Sudah memiliki akun?) then (ya)
  :Login;
else (belum)
  :Registrasi akun;
  :Verifikasi email;
  :Login;
endif
:Masuk ke dashboard utama;
:Memuat daftar server;
if (Server belum terhubung?) then (ya)
  :Tampilkan panduan instalasi agent;
  :Salin token API;
endif
:Menampilkan grafik penggunaan sumber daya;
:Mengaktifkan refresh otomatis setiap 30 detik;
:Menampilkan notifikasi jika ada alert;
stop
@enduml
```

---

## 7. Kebutuhan Fungsional & Fitur Utama (MVP)

| Fitur | Prioritas (MoSCoW) | Deskripsi |
|-------|--------------------|-----------|
| Dashboard Monitoring Real-Time | **Must have** | Menampilkan grafik penggunaan CPU, memori, dan penyimpanan secara live. |
| Sistem Notifikasi Alert | **Must have** | Mengirimkan notifikasi email atau dalam aplikasi saat penggunaan melebihi ambang batas. |
| Registrasi Server | **Must have** | Memungkinkan pengguna menambahkan VPS baru dengan token API. |
| Konfigurasi Ambang Batas | **Should have** | Pengguna dapat menyesuaikan batas maksimal penggunaan sumber daya. |
| Analisis Lalu Lintas Jaringan | **Could have** | Menampilkan statistik bandwidth masuk dan keluar. |
| Export Data Monitoring | **Won't have** | Fitur ekspor data ke CSV/JSON untuk pelaporan. |

---

## 8. Kriteria Penerimaan (Acceptance Criteria)

### Fitur: Dashboard Monitoring Real-Time
- **Given** pengguna telah login,
- **When** pengguna membuka dashboard,
- **Then** pengguna melihat grafik penggunaan CPU, memori, dan penyimpanan yang diperbarui secara real-time setiap 30 detik.

### Fitur: Notifikasi Alert
- **Given** pengguna telah mengonfigurasi ambang batas penggunaan CPU (misalnya 90%),
- **When** penggunaan CPU melebihi 90%,
- **Then** sistem mengirimkan notifikasi ke perangkat pengguna.

### Fitur: Registrasi Server
- **Given** pengguna ingin menambahkan VPS baru,
- **When** pengguna mengisi formulir registrasi dan menyalin token API,
- **Then** server muncul di daftar server pengguna dan data mulai ditampilkan.

---

## 9. Kebutuhan Non-Fungsional (NFR)

| Kategori | Persyaratan |
|----------|-------------|
| Performa | Respons API < 300ms, refresh data tiap 30 detik |
| Keamanan | Enkripsi end-to-end untuk data sensitif (token, metrik), autentikasi JWT |
| Skalabilitas | Mendukung hingga 10.000 server terhubung secara simultan |
| Ketersediaan (SLA) | Uptime ≥ 99.9%, failover otomatis |
| Usability / Aksesibilitas | UI responsif, kompatibel dengan browser modern, WCAG 2.1 compliant |
| Maintainability | Kode modular, CI/CD pipeline otomatis, dokumentasi API terotomatisasi |

---

## 10. Fitur Lanjutan (Post-MVP)

| Fitur | Prioritas | Deskripsi |
|-------|-----------|-----------|
| Export Data ke CSV/JSON | Could have | Unduh laporan performa harian/mingguan |
| Integrasi Slack/Discord | Should have | Kirim alert langsung ke channel tim |
| Prediksi Anomali dengan AI | Won't have | Deteksi anomali berbasis machine learning |
| Dashboard Bersama Tim | Could have | Akses bersamaan untuk tim teknis |
| Topologi Jaringan Visual | Could have | Visualisasi jaringan server secara grafis |

---

## 11. Arsitektur Teknis

### Ringkasan Arsitektur
VPSentinel menggunakan arsitektur berbasis komponen terpisah:
- **Frontend**: Next.js (React) untuk antarmuka pengguna.
- **Backend**: Next.js API Routes + tRPC untuk komunikasi type-safe antara klien dan server.
- **Database**: MongoDB untuk menyimpan data pengguna, konfigurasi server, dan log metrik.
- **Agent Server**: Script ringan (Node.js/Bash) yang diinstal di VPS pengguna untuk mengumpulkan metrik.
- **Deployment**: Vercel untuk deployment frontend dan backend, MongoDB Atlas untuk database.

### Komponen Utama
```
[Pengguna] → [Next.js Frontend]
                 ↓
           [Next.js API / tRPC]
                 ↓
         [MongoDB (Atlas)]
                 ↓
       [Agent di VPS Pengguna]
```

---

## 12. Skema Data (High-Level ERD)

```plantuml
@startuml
entity "User" {
  * id : ObjectId
  * email : String
  * name : String
  * createdAt : DateTime
}

entity "Server" {
  * id : ObjectId
  * name : String
  * ipAddress : String
  * tokenApi : String
  * userId : ObjectId
  * createdAt : DateTime
}

entity "Metric" {
  * id : ObjectId
  * serverId : ObjectId
  * cpuUsage : Float
  * memoryUsage : Float
  * diskUsage : Float
  * networkIn : Long
  * networkOut : Long
  * timestamp : DateTime
}

entity "AlertSetting" {
  * id : ObjectId
  * serverId : ObjectId
  * thresholdCpu : Float
  * thresholdMemory : Float
  * thresholdDisk : Float
  * createdAt : DateTime
}

User "1" --o "many" Server : memiliki
Server "1" --o "many" Metric : memiliki
Server "1" --o "1" AlertSetting : memiliki
@enduml
```

---

## 13. API & Integrasi Eksternal

### API Endpoints (via tRPC)
| Endpoint | Metode | Deskripsi |
|----------|--------|-----------|
| `servers.list` | Query | Daftar server milik pengguna |
| `servers.create` | Mutation | Tambahkan server baru |
| `metrics.fetchRealTime` | Query | Ambil metrik terbaru dari server |
| `alerts.updateThreshold` | Mutation | Perbarui ambang batas alert |
| `notifications.list` | Query | Daftar notifikasi untuk pengguna |

### Integrasi Eksternal
| Layanan | Tujuan |
|---------|--------|
| Email Service (Nodemailer/Mailgun) | Kirim notifikasi alert |
| WebSocket (Socket.IO) | Push data real-time ke frontend |
| MongoDB Atlas | Penyimpanan data utama |
| Vercel | Deployment frontend dan backend |

---

## 14. Metrik Sukses (KPI)

| Metrik | Target | Frekuensi Pengukuran |
|--------|--------|----------------------|
| Jumlah Server Terhubung | ≥ 1.000 | Harian |
| Waktu Rata-Rata Deteksi Anomali | < 1 menit | Real-time |
| Respon API | < 300ms | Tiap permintaan |
| Uptime Aplikasi | 99.9% | Bulanan |
| Retention 7 Hari | ≥ 70% | Mingguan |
| Pengguna Aktif Bulanan | 5.000 | Bulanan |

---

## 15. Risiko & Mitigasi

| Risiko | Dampak | Mitigasi |
|--------|--------|----------|
| Agent gagal mengirim data | Data monitoring terputus | Retry otomatis + log error lokal |
| Overload pada server backend | Latency meningkat | Rate limiting + caching Redis |
| Kehilangan token API | Pengguna tidak dapat mengakses server | Regenerasi token otomatis |
| Kenaikan biaya hosting | Over budget | Monitor penggunaan sumber daya secara berkala |
| Keamanan data bocleh | Kepercayaan pengguna menurun | Enkripsi data, audit keamanan rutin |

---

## 16. Roadmap & Milestones (3–6 Bulan Pertama)

| Bulan | Fokus | Deliverables |
|-------|-------|--------------|
| Bulan 1 | MVP Development | Dashboard, registrasi server, alert dasar |
| Bulan 2 | Testing & Beta Launch | Uji coba dengan 50 pengguna beta |
| Bulan 3 | Public Release | Peluncuran publik, dukungan email alert |
| Bulan 4 | Performance Tuning | Optimasi backend, caching, rate limiting |
| Bulan 5 | Fitur Notifikasi Lanjutan | Integrasi Slack, Discord |
| Bulan 6 | Pelaporan dan Analitik | Export data, laporan performa otomatis |

---

## 17. Asumsi & Out-of-Scope

### Asumsi
- Pengguna memiliki akses SSH ke VPS yang ingin dipantau.
- Internet tersedia di server VPS untuk mengirimkan data ke backend.
- Budget operasional cukup untuk menjangkau layanan cloud seperti Vercel dan MongoDB Atlas.

### Out-of-Scope
- Pengembangan agent native untuk sistem operasi tertentu (Windows).
- Fitur prediksi anomali dengan machine learning.
- Dukungan untuk jaringan privat tanpa akses internet langsung.
- Manajemen pengguna multi-role (admin/user biasa) — fokus pada pengguna tunggal.
- Custom domain untuk dashboard pengguna — hanya subdomain default yang disediakan.