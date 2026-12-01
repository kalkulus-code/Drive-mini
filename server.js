require('dotenv').config();

const fs = require('fs');
const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const authRoutes = require('./routes/auth');
const fileRoutes = require('./routes/files');
require('./db/database'); // Membuat database/tabel saat aplikasi pertama kali dijalankan.

const app = express();
const port = Number(process.env.PORT) || 3000;
const uploadDir = path.resolve(process.env.UPLOAD_DIR || './uploads');
fs.mkdirSync(uploadDir, { recursive: true });

if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);

app.use(helmet({
  // Preview gambar/PDF berasal dari endpoint aplikasi sendiri.
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      frameAncestors: ["'self'"],
      imgSrc: ["'self'", 'data:'],
      frameSrc: ["'self'"]
    }
  }
}));
app.use(express.json({ limit: '1mb' }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'ubah-rahasia-session-anda-sebelum-production',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 1000 * 60 * 60 * 24 * 7
  }
}));

app.use('/api/auth', authRoutes);
app.use('/api/files', fileRoutes);
app.use(express.static(path.join(__dirname, 'public')));

// Error dari API selalu dikembalikan sebagai JSON agar mudah ditampilkan frontend.
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan.' }));
app.use((err, req, res, next) => {
  // Body JSON yang rusak adalah kesalahan input pengguna, bukan kesalahan server.
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Format JSON tidak valid.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Terjadi kesalahan pada server.' });
});

app.listen(port, () => console.log(`Drive Mini berjalan di http://localhost:${port}`));
