const fs = require('fs');
const path = require('path');
const express = require('express');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const db = require('../db/database');

const router = express.Router();
const uploadRoot = path.resolve(process.env.UPLOAD_DIR || './uploads');
const maxFileSize = (Number(process.env.MAX_FILE_SIZE_MB) || 500) * 1024 * 1024;
const userQuota = (Number(process.env.USER_QUOTA_MB) || 5120) * 1024 * 1024;
const maxFilesPerUpload = 1000;

function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Silakan login terlebih dahulu.' });
  next();
}

function cleanName(value) {
  const name = path.basename(String(value || '')).replace(/[\0\\/]/g, '').trim();
  return name.slice(0, 255);
}

function clientError(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

// Path relatif hanya digunakan untuk membentuk folder di database, bukan path fisik file.
function parseRelativePaths(value, fileCount) {
  if (value === undefined) return null;
  let paths;
  try { paths = JSON.parse(value); } catch (_) { throw clientError('Data struktur folder tidak valid.'); }
  if (!Array.isArray(paths) || paths.length !== fileCount) throw clientError('Data struktur folder tidak lengkap.');
  return paths.map((relativePath) => {
    if (typeof relativePath !== 'string' || !relativePath || relativePath.length > 1024 || relativePath.includes('\\')) {
      throw clientError('Struktur folder tidak valid.');
    }
    const parts = relativePath.split('/');
    if (parts.some((part) => !part || part === '.' || part === '..' || cleanName(part) !== part)) {
      throw clientError('Nama folder atau file tidak valid.');
    }
    return parts;
  });
}

function parseParentId(value) {
  if (value === undefined || value === null || value === '' || value === 'null') return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : false;
}

function findOwned(id, userId) {
  return db.prepare('SELECT * FROM files WHERE id = ? AND user_id = ?').get(id, userId);
}

function verifyFolder(parentId, userId) {
  if (parentId === null) return true;
  const folder = findOwned(parentId, userId);
  return folder && folder.kind === 'folder';
}

function getUsedBytes(userId) {
  return db.prepare("SELECT COALESCE(SUM(size), 0) AS used FROM files WHERE user_id = ? AND kind = 'file'").get(userId).used;
}

function userDirectory(userId) {
  const dir = path.join(uploadRoot, String(userId));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function storedPath(userId, storedName) {
  // Nama fisik dibuat server sebagai UUID; pengecekan ini adalah lapisan tambahan anti traversal.
  if (!storedName || path.basename(storedName) !== storedName) return null;
  const dir = userDirectory(userId);
  const target = path.resolve(dir, storedName);
  return target.startsWith(dir + path.sep) ? target : null;
}

const storage = multer.diskStorage({
  destination: (req, file, callback) => callback(null, userDirectory(req.session.userId)),
  filename: (req, file, callback) => callback(null, uuidv4())
});
const upload = multer({ storage, limits: { fileSize: maxFileSize, files: maxFilesPerUpload } });

function removeUploaded(items) {
  for (const item of items || []) fs.unlink(item.path, () => {});
}

router.use(requireAuth);

router.get('/quota', (req, res) => {
  const used = getUsedBytes(req.session.userId);
  res.json({ used, quota: userQuota, remaining: Math.max(0, userQuota - used) });
});

router.get('/', (req, res) => {
  const parentId = parseParentId(req.query.parentId);
  if (parentId === false || !verifyFolder(parentId, req.session.userId)) {
    return res.status(404).json({ error: 'Folder tidak ditemukan.' });
  }
  const keyword = String(req.query.search || '').trim().slice(0, 100);
  let files;
  if (keyword) {
    files = db.prepare(`SELECT id, parent_id, name, size, mime_type, kind, created_at
      FROM files WHERE user_id = ? AND parent_id IS ? AND name LIKE ? ESCAPE '\\'
      ORDER BY kind DESC, name COLLATE NOCASE`).all(req.session.userId, parentId, `%${keyword.replace(/[\\%_]/g, '\\$&')}%`);
  } else {
    files = db.prepare(`SELECT id, parent_id, name, size, mime_type, kind, created_at
      FROM files WHERE user_id = ? AND parent_id IS ? ORDER BY kind DESC, name COLLATE NOCASE`).all(req.session.userId, parentId);
  }

  const breadcrumbs = [];
  let cursor = parentId;
  while (cursor) {
    const folder = findOwned(cursor, req.session.userId);
    if (!folder || folder.kind !== 'folder') break;
    breadcrumbs.unshift({ id: folder.id, name: folder.name });
    cursor = folder.parent_id;
  }
  res.json({ files, breadcrumbs, parentId });
});

router.post('/folders', (req, res) => {
  const name = cleanName(req.body.name);
  const parentId = parseParentId(req.body.parentId);
  if (!name) return res.status(400).json({ error: 'Nama folder wajib diisi.' });
  if (parentId === false || !verifyFolder(parentId, req.session.userId)) return res.status(404).json({ error: 'Folder tujuan tidak ditemukan.' });
  const exists = db.prepare('SELECT id FROM files WHERE user_id = ? AND parent_id IS ? AND name = ?').get(req.session.userId, parentId, name);
  if (exists) return res.status(409).json({ error: 'Nama tersebut sudah ada di folder ini.' });
  const result = db.prepare("INSERT INTO files (user_id, parent_id, name, kind) VALUES (?, ?, ?, 'folder')").run(req.session.userId, parentId, name);
  res.status(201).json({ id: result.lastInsertRowid, name, kind: 'folder' });
});

router.post('/upload', (req, res, next) => {
  upload.array('files', maxFilesPerUpload)(req, res, (error) => {
    if (error) {
      removeUploaded(req.files);
      if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: `Ukuran satu file maksimal ${Math.round(maxFileSize / 1024 / 1024)} MB.` });
      if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_COUNT') return res.status(400).json({ error: `Maksimal ${maxFilesPerUpload} file dalam satu kali upload.` });
      return next(error);
    }
    const parentId = parseParentId(req.body.parentId);
    if (parentId === false || !verifyFolder(parentId, req.session.userId)) {
      removeUploaded(req.files); return res.status(404).json({ error: 'Folder tujuan tidak ditemukan.' });
    }
    if (!req.files || !req.files.length) return res.status(400).json({ error: 'Pilih setidaknya satu file.' });
    const incoming = req.files.reduce((sum, file) => sum + file.size, 0);
    if (getUsedBytes(req.session.userId) + incoming > userQuota) {
      removeUploaded(req.files); return res.status(413).json({ error: 'Upload melebihi sisa kuota penyimpanan Anda.' });
    }
    try {
      const relativePaths = parseRelativePaths(req.body.relativePaths, req.files.length);
      const insertFile = db.prepare("INSERT INTO files (user_id, parent_id, name, stored_name, size, mime_type, kind) VALUES (?, ?, ?, ?, ?, ?, 'file')");
      const findChild = db.prepare('SELECT id, kind FROM files WHERE user_id = ? AND parent_id IS ? AND name = ?');
      const insertFolder = db.prepare("INSERT INTO files (user_id, parent_id, name, kind) VALUES (?, ?, ?, 'folder')");
      const save = db.transaction((items, paths) => {
        for (let index = 0; index < items.length; index += 1) {
          const file = items[index];
          let targetParent = parentId;
          let fileName = cleanName(file.originalname) || 'file-tanpa-nama';
          if (paths) {
            const parts = paths[index];
            fileName = parts[parts.length - 1];
            // Buat folder akar dan seluruh subfolder jika belum ada.
            for (const folderName of parts.slice(0, -1)) {
              const child = findChild.get(req.session.userId, targetParent, folderName);
              if (child && child.kind !== 'folder') throw clientError(`Tidak dapat membuat folder “${folderName}” karena nama tersebut sudah dipakai file.`);
              targetParent = child ? child.id : insertFolder.run(req.session.userId, targetParent, folderName).lastInsertRowid;
            }
          }
          insertFile.run(req.session.userId, targetParent, fileName, file.filename, file.size, file.mimetype || 'application/octet-stream');
        }
      });
      save(req.files, relativePaths);
      res.status(201).json({ message: `${req.files.length} file berhasil diunggah.` });
    } catch (dbError) {
      removeUploaded(req.files);
      if (dbError.status === 400) return res.status(400).json({ error: dbError.message });
      next(dbError);
    }
  });
});

router.patch('/:id', (req, res) => {
  const id = Number(req.params.id);
  const item = findOwned(id, req.session.userId);
  const name = cleanName(req.body.name);
  if (!item) return res.status(404).json({ error: 'Item tidak ditemukan.' });
  if (!name) return res.status(400).json({ error: 'Nama tidak boleh kosong.' });
  const duplicate = db.prepare('SELECT id FROM files WHERE user_id = ? AND parent_id IS ? AND name = ? AND id != ?').get(req.session.userId, item.parent_id, name, id);
  if (duplicate) return res.status(409).json({ error: 'Nama tersebut sudah ada di folder ini.' });
  db.prepare('UPDATE files SET name = ? WHERE id = ?').run(name, id);
  res.json({ message: 'Nama berhasil diubah.' });
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const item = findOwned(id, req.session.userId);
  if (!item) return res.status(404).json({ error: 'Item tidak ditemukan.' });

  // Ambil semua file di dalam folder sebelum baris database terhapus secara cascade.
  const diskItems = db.prepare(`
    WITH RECURSIVE item_tree AS (
      SELECT id, kind, stored_name FROM files WHERE id = ? AND user_id = ?
      UNION ALL
      SELECT child.id, child.kind, child.stored_name
      FROM files AS child JOIN item_tree AS parent ON child.parent_id = parent.id
      WHERE child.user_id = ?
    )
    SELECT stored_name FROM item_tree WHERE kind = 'file'
  `).all(id, req.session.userId, req.session.userId);

  // Foreign key ON DELETE CASCADE menghapus seluruh subfolder dan item databasenya.
  db.prepare('DELETE FROM files WHERE id = ? AND user_id = ?').run(id, req.session.userId);

  // File fisik tersimpan datar dengan UUID, sehingga aman dibersihkan dari daftar milik user ini.
  for (const diskItem of diskItems) {
    const diskFile = storedPath(req.session.userId, diskItem.stored_name);
    if (!diskFile) continue;
    try { fs.unlinkSync(diskFile); }
    catch (error) {
      // File yang hilang sudah tidak perlu ditangani; lainnya dicatat untuk pengecekan admin.
      if (error.code !== 'ENOENT') console.error(`Gagal menghapus berkas fisik ${diskItem.stored_name}:`, error.message);
    }
  }
  res.json({ message: item.kind === 'folder' ? 'Folder dan seluruh isinya berhasil dihapus.' : 'File berhasil dihapus.' });
});

router.get('/:id/download', (req, res) => {
  const item = findOwned(Number(req.params.id), req.session.userId);
  if (!item || item.kind !== 'file') return res.status(404).json({ error: 'File tidak ditemukan.' });
  const diskFile = storedPath(req.session.userId, item.stored_name);
  if (!diskFile || !fs.existsSync(diskFile)) return res.status(404).json({ error: 'Berkas fisik tidak ditemukan.' });
  res.download(diskFile, item.name);
});

router.get('/:id/preview', (req, res) => {
  const item = findOwned(Number(req.params.id), req.session.userId);
  if (!item || item.kind !== 'file') return res.status(404).json({ error: 'File tidak ditemukan.' });
  if (!(item.mime_type || '').startsWith('image/') && item.mime_type !== 'application/pdf') {
    return res.status(400).json({ error: 'Preview hanya tersedia untuk gambar dan PDF.' });
  }
  const diskFile = storedPath(req.session.userId, item.stored_name);
  if (!diskFile || !fs.existsSync(diskFile)) return res.status(404).json({ error: 'Berkas fisik tidak ditemukan.' });
  res.type(item.mime_type).set('Content-Disposition', 'inline').sendFile(diskFile);
});

module.exports = router;
