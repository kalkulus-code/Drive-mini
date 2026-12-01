# Drive Mini

Aplikasi penyimpanan file pribadi yang ringan, mirip Google Drive versi sederhana. Dibuat dengan Node.js, Express, SQLite, dan HTML/CSS/JavaScript biasa—tanpa database server atau proses build frontend.

## Fitur

- Daftar, masuk, dan keluar dengan password yang di-hash memakai bcrypt.
- Upload file (hingga 1.000 file sekali unggah), drag & drop, indikator progres, dan upload folder dari komputer beserta subfoldernya.
- Folder bertingkat, pencarian pada folder aktif, rename, download, serta hapus folder beserta seluruh isinya.
- Preview gambar dan PDF di browser.
- Kuota per pengguna (default 5 GB) dan batas ukuran per file (default 500 MB).
- File fisik diberi nama UUID acak; setiap endpoint selalu memeriksa kepemilikan pengguna.

## Menjalankan di komputer lokal

Pastikan Node.js 18 atau lebih baru sudah terpasang. Lalu, dari folder proyek jalankan:

```bash
npm install
cp .env.example .env
npm start
```

Di Windows PowerShell, salin konfigurasi dengan:

```powershell
Copy-Item .env.example .env
```

Buka `http://localhost:3000`, kemudian buat akun pertama. Untuk mode pengembangan yang otomatis memuat ulang server setelah file backend diubah, gunakan `npm run dev`.

## Konfigurasi

Buat `.env` dari `.env.example`. Jangan pernah mengunggah `.env` ke Git.

| Variabel | Keterangan |
| --- | --- |
| `PORT` | Port aplikasi, contoh `3000`. |
| `SESSION_SECRET` | String acak panjang (minimal 32 karakter). Wajib diganti pada server. |
| `MAX_FILE_SIZE_MB` | Batas ukuran satu file dalam MB, default `500`. |
| `USER_QUOTA_MB` | Kuota total tiap pengguna dalam MB, default `5120` (5 GB). |
| `UPLOAD_DIR` | Lokasi folder file, default `./uploads`. Sebaiknya gunakan lokasi yang dibackup. |
| `NODE_ENV` | Tambahkan `NODE_ENV=production` di VPS agar cookie sesi hanya dikirim lewat HTTPS. |

Database SQLite dibuat otomatis sebagai `data/drive-mini.sqlite`. Folder `uploads` dan database tidak masuk Git agar data pengguna tidak ikut terpublikasi.

## Deploy ke VPS Ubuntu

Contoh berikut memakai Ubuntu 22.04/24.04 dan domain `drive.contoh.com`. Ganti domain, user, serta lokasi proyek sesuai server Anda.

### 1. Instal Node.js dan Nginx

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs nginx
node -v
```

Upload/copy folder proyek ke VPS, misalnya ke `/var/www/drive-mini`. Dari dalam folder tersebut, instal paket dan siapkan konfigurasi:

```bash
cd /var/www/drive-mini
npm install --omit=dev
cp .env.example .env
nano .env
```

Isi minimal `.env` seperti ini. Buat secret dengan `openssl rand -hex 32`.

```env
PORT=3000
NODE_ENV=production
SESSION_SECRET=isi-dengan-hasil-openssl-rand-hex-32
MAX_FILE_SIZE_MB=500
USER_QUOTA_MB=5120
UPLOAD_DIR=./uploads
```

Pastikan user yang menjalankan aplikasi boleh menulis ke folder `uploads` dan `data`.

### 2. Jalankan terus-menerus dengan PM2

```bash
sudo npm install -g pm2
cd /var/www/drive-mini
pm2 start server.js --name drive-mini
pm2 save
pm2 startup
```

Jalankan perintah terakhir yang dicetak PM2 (biasanya diawali `sudo env ...`) agar aplikasi otomatis aktif setelah VPS reboot. Cek log bila diperlukan:

```bash
pm2 status
pm2 logs drive-mini
```

### 3. Nginx sebagai reverse proxy

Buat `/etc/nginx/sites-available/drive-mini`:

```nginx
server {
    listen 80;
    server_name drive.contoh.com;

    # Samakan atau lebih besar dari MAX_FILE_SIZE_MB pada .env.
    client_max_body_size 550M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Aktifkan konfigurasi dan cek sintaksnya:

```bash
sudo ln -s /etc/nginx/sites-available/drive-mini /etc/nginx/sites-enabled/drive-mini
sudo nginx -t
sudo systemctl reload nginx
```

Pastikan DNS domain sudah mengarah ke IP VPS sebelum memasang HTTPS.

### 4. HTTPS gratis dengan Certbot

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d drive.contoh.com
```

Pilih opsi pengalihan HTTP ke HTTPS ketika ditanya. Certbot memasang pembaruan sertifikat otomatis; cek dengan `sudo certbot renew --dry-run`.

## Backup dan pemulihan

Data penting ada di dua lokasi: folder `uploads/` dan database `data/drive-mini.sqlite`. Hentikan aplikasi sesaat agar salinan paling konsisten, lalu arsipkan keduanya:

```bash
pm2 stop drive-mini
cd /var/www/drive-mini
tar -czf drive-mini-backup-$(date +%F).tar.gz uploads data/drive-mini.sqlite
pm2 start drive-mini
```

Simpan file backup di tempat lain (misalnya penyimpanan cloud atau server terpisah). Untuk memulihkan, hentikan PM2, ekstrak arsip di folder proyek sehingga `uploads` dan `data` tertimpa, lalu jalankan kembali PM2.

## Catatan keamanan

- Gunakan HTTPS dan `NODE_ENV=production` di VPS.
- Ganti `SESSION_SECRET` sebelum aplikasi dibuka untuk umum.
- Endpoint login dibatasi 10 percobaan per 15 menit per IP.
- SQLite cocok untuk aplikasi kecil hingga menengah dengan satu server. Cadangkan data secara rutin.
