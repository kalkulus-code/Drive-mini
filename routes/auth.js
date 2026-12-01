const express = require('express');
const bcrypt = require('bcrypt');
const rateLimit = require('express-rate-limit');
const db = require('../db/database');

const router = express.Router();
const usernamePattern = /^[a-zA-Z0-9_.-]{3,30}$/;

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.' }
});

router.post('/register', async (req, res, next) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    if (!usernamePattern.test(username)) {
      return res.status(400).json({ error: 'Username harus 3–30 karakter: huruf, angka, titik, strip, atau garis bawah.' });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: 'Password harus terdiri dari 6–128 karakter.' });
    }

    const hash = await bcrypt.hash(password, 12);
    let result;
    try {
      result = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(username, hash);
    } catch (error) {
      if (error.code && error.code.includes('UNIQUE')) return res.status(409).json({ error: 'Username sudah dipakai.' });
      throw error;
    }
    req.session.userId = result.lastInsertRowid;
    req.session.username = username;
    res.status(201).json({ message: 'Akun berhasil dibuat.', user: { id: result.lastInsertRowid, username } });
  } catch (error) { next(error); }
});

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    const user = db.prepare('SELECT id, username, password_hash FROM users WHERE username = ?').get(username);
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: 'Username atau password tidak tepat.' });
    }
    req.session.userId = user.id;
    req.session.username = user.username;
    res.json({ message: 'Login berhasil.', user: { id: user.id, username: user.username } });
  } catch (error) { next(error); }
});

router.get('/me', (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Belum login.' });
  res.json({ user: { id: req.session.userId, username: req.session.username } });
});

router.post('/logout', (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('connect.sid');
    res.json({ message: 'Logout berhasil.' });
  });
});

module.exports = router;
