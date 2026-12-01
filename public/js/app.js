let currentParentId = null;
let currentFiles = [];
let searchTerm = '';
let searchTimer;

const $ = (selector) => document.querySelector(selector);
const statusEl = $('#status');
const listEl = $('#file-list');
const emptyEl = $('#empty-state');
const fileInput = $('#file-input');
const folderInput = $('#folder-input');
const actionDialog = $('#action-dialog');
let modalItem = null;
let modalAction = null;

function showStatus(text = '', type = '') {
  statusEl.textContent = text;
  statusEl.className = `message ${type}`;
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / (1024 ** index)).toFixed(index ? 1 : 0)} ${units[index]}`;
}

function formatDate(value) {
  const date = new Date(`${value.replace(' ', 'T')}Z`);
  return Number.isNaN(date) ? '-' : date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

async function api(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) { location.href = '/login.html'; throw new Error('Sesi berakhir.'); }
  if (!response.ok) throw new Error(data.error || 'Permintaan gagal.');
  return data;
}

function fileIcon(item) {
  if (item.kind === 'folder') return '📁';
  if ((item.mime_type || '').startsWith('image/')) return '🖼️';
  if (item.mime_type === 'application/pdf') return '📄';
  return '📎';
}

function actionButton(label, className, handler) {
  const button = document.createElement('button');
  button.type = 'button'; button.className = `small-button ${className || ''}`; button.textContent = label;
  button.addEventListener('click', handler);
  return button;
}

function renderFiles(files) {
  currentFiles = files;
  listEl.replaceChildren();
  emptyEl.classList.toggle('hidden', files.length !== 0);
  listEl.classList.toggle('hidden', files.length === 0);
  for (const item of files) {
    const row = document.createElement('article'); row.className = 'file-row';
    const name = document.createElement('div'); name.className = 'file-name';
    const icon = document.createElement('span'); icon.className = 'file-icon'; icon.textContent = fileIcon(item);
    const nameButton = document.createElement('button'); nameButton.type = 'button'; nameButton.textContent = item.name;
    if (item.kind === 'folder') nameButton.addEventListener('click', () => openFolder(item.id));
    else if ((item.mime_type || '').startsWith('image/') || item.mime_type === 'application/pdf') nameButton.addEventListener('click', () => preview(item));
    name.append(icon, nameButton);

    const size = document.createElement('span'); size.className = 'file-meta'; size.textContent = item.kind === 'folder' ? 'Folder' : formatBytes(item.size);
    const date = document.createElement('span'); date.className = 'file-meta'; date.textContent = formatDate(item.created_at);
    const actions = document.createElement('div'); actions.className = 'row-actions';
    if (item.kind === 'file') actions.append(actionButton('Unduh', '', () => { location.href = `/api/files/${item.id}/download`; }));
    actions.append(actionButton('Ubah nama', '', () => renameItem(item)));
    actions.append(actionButton('Hapus', 'danger', () => deleteItem(item)));
    row.append(name, size, date, actions); listEl.append(row);
  }
}

function renderBreadcrumbs(breadcrumbs) {
  const area = $('#breadcrumbs'); area.replaceChildren();
  const root = document.createElement('button'); root.className = 'crumb'; root.textContent = 'File Saya'; root.addEventListener('click', () => openFolder(null)); area.append(root);
  breadcrumbs.forEach((folder) => {
    const crumb = document.createElement('button'); crumb.className = 'crumb'; crumb.textContent = folder.name;
    crumb.addEventListener('click', () => openFolder(folder.id)); area.append(crumb);
  });
  $('#page-title').textContent = breadcrumbs.length ? breadcrumbs[breadcrumbs.length - 1].name : 'File Saya';
}

async function loadFiles() {
  const params = new URLSearchParams();
  if (currentParentId) params.set('parentId', currentParentId);
  if (searchTerm) params.set('search', searchTerm);
  try {
    const data = await api(`/api/files?${params}`);
    renderBreadcrumbs(data.breadcrumbs); renderFiles(data.files);
    showStatus(searchTerm ? `Hasil pencarian “${searchTerm}” di folder ini.` : '');
  } catch (error) { showStatus(error.message, 'error'); }
}

function openFolder(id) {
  currentParentId = id;
  searchTerm = ''; $('#search-input').value = '';
  loadFiles();
}

async function loadQuota() {
  try {
    const data = await api('/api/files/quota');
    $('#quota-text').textContent = `${formatBytes(data.used)} / ${formatBytes(data.quota)}`;
    $('#quota-bar').style.width = `${Math.min(100, (data.used / data.quota) * 100)}%`;
  } catch (error) { console.error(error); }
}

function createFolder() {
  modalAction = 'create-folder';
  modalItem = null;
  actionDialog.classList.remove('delete');
  $('#action-title').textContent = 'Folder baru';
  $('#action-description').classList.add('hidden');
  $('#action-input-label').textContent = 'Nama folder baru';
  $('#action-input-label').classList.remove('hidden');
  $('#rename-field').textContent = 'Nama folder baru';
  $('#rename-field').classList.remove('hidden');
  $('#action-name').value = '';
  $('#action-name').placeholder = 'Masukkan nama folder';
  $('#action-error').textContent = '';
  $('#action-submit').textContent = 'Buat folder';
  actionDialog.showModal();
  requestAnimationFrame(() => $('#action-name').focus());
}

function openItemModal(action, item) {
  modalAction = action;
  modalItem = item;
  const isDelete = action === 'delete';
  const type = item.kind === 'folder' ? 'folder' : 'file';
  actionDialog.classList.toggle('delete', isDelete);
  $('#action-title').textContent = isDelete ? `Hapus ${type}?` : 'Ubah nama';
  $('#action-description').textContent = isDelete
    ? item.kind === 'folder'
      ? `Folder “${item.name}” beserta seluruh file dan subfolder di dalamnya akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.`
      : `File “${item.name}” akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.`
    : '';
  $('#action-description').classList.toggle('hidden', !isDelete);
  $('#action-input-label').classList.add('hidden');
  $('#rename-field').textContent = 'Nama baru';
  $('#rename-field').classList.toggle('hidden', isDelete);
  $('#action-name').value = isDelete ? '' : item.name;
  $('#action-name').placeholder = '';
  $('#action-error').textContent = '';
  $('#action-submit').textContent = isDelete ? 'Hapus' : 'Simpan';
  actionDialog.showModal();
  if (!isDelete) requestAnimationFrame(() => { $('#action-name').focus(); $('#action-name').select(); });
}

function renameItem(item) { openItemModal('rename', item); }

function deleteItem(item) { openItemModal('delete', item); }

async function submitItemModal(event) {
  event.preventDefault();
  if (!modalAction || (modalAction !== 'create-folder' && !modalItem)) return;
  const errorEl = $('#action-error');
  const submitButton = $('#action-submit');
  const item = modalItem;
  const action = modalAction;
  let name;
  if (action === 'rename' || action === 'create-folder') {
    name = $('#action-name').value.trim();
    if (!name) {
      errorEl.textContent = action === 'rename' ? 'Nama tidak boleh kosong.' : 'Nama folder wajib diisi.';
      $('#action-name').focus();
      return;
    }
    if (action === 'rename' && name === item.name) { actionDialog.close(); return; }
  }
  submitButton.disabled = true;
  errorEl.textContent = '';
  try {
    if (action === 'rename') {
      await api(`/api/files/${item.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
      showStatus('Nama berhasil diubah.', 'success');
    } else if (action === 'create-folder') {
      await api('/api/files/folders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, parentId: currentParentId }) });
      showStatus('Folder berhasil dibuat.', 'success');
    } else {
      const result = await api(`/api/files/${item.id}`, { method: 'DELETE' });
      showStatus(result.message, 'success');
      loadQuota();
    }
    actionDialog.close();
    loadFiles();
  } catch (error) {
    errorEl.textContent = error.message;
  } finally {
    submitButton.disabled = false;
  }
}

function preview(item) {
  const dialog = $('#preview-dialog'); const body = $('#preview-body');
  $('#preview-title').textContent = item.name; body.replaceChildren();
  const source = `/api/files/${item.id}/preview`;
  if ((item.mime_type || '').startsWith('image/')) {
    const image = document.createElement('img'); image.src = source; image.alt = item.name; body.append(image);
  } else {
    const frame = document.createElement('iframe'); frame.src = source; frame.title = item.name; body.append(frame);
  }
  dialog.showModal();
}

function uploadFiles(files, relativePaths = null) {
  if (!files || !files.length) return;
  const form = new FormData();
  [...files].forEach((file) => form.append('files', file));
  if (relativePaths) form.append('relativePaths', JSON.stringify(relativePaths));
  form.append('parentId', currentParentId || '');
  const progress = $('#upload-progress'); const bar = $('#upload-bar'); const label = $('#upload-label');
  progress.classList.remove('hidden'); bar.style.width = '0%'; showStatus('');
  const xhr = new XMLHttpRequest(); xhr.open('POST', '/api/files/upload');
  xhr.upload.onprogress = (event) => { if (event.lengthComputable) { const percent = Math.round(event.loaded / event.total * 100); bar.style.width = `${percent}%`; label.textContent = `Mengunggah… ${percent}%`; } };
  xhr.onload = () => {
    progress.classList.add('hidden');
    let data = {}; try { data = JSON.parse(xhr.responseText); } catch (_) { /* respons non-JSON */ }
    if (xhr.status >= 200 && xhr.status < 300) { showStatus(data.message || 'Upload berhasil.', 'success'); loadFiles(); loadQuota(); }
    else showStatus(data.error || 'Upload gagal.', 'error');
  };
  xhr.onerror = () => { progress.classList.add('hidden'); showStatus('Koneksi ke server gagal.', 'error'); };
  xhr.send(form);
}

$('#upload-btn').addEventListener('click', () => fileInput.click());
$('#mobile-upload').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => { uploadFiles(fileInput.files); fileInput.value = ''; });
function chooseFolderToUpload() { folderInput.click(); }
$('#upload-folder-btn').addEventListener('click', chooseFolderToUpload);
$('#mobile-upload-folder').addEventListener('click', chooseFolderToUpload);
folderInput.addEventListener('change', () => {
  const files = [...folderInput.files];
  if (!files.length) {
    showStatus('Folder kosong tidak dapat diunggah oleh browser.', 'error');
    return;
  }
  // Browser mengirim path relatif, misalnya: Tugas/subfolder/catatan.pdf.
  const relativePaths = files.map((file) => file.webkitRelativePath || file.name);
  uploadFiles(files, relativePaths);
  folderInput.value = '';
});
$('#folder-btn').addEventListener('click', createFolder);
$('#home-btn').addEventListener('click', () => openFolder(null));
$('#close-preview').addEventListener('click', () => $('#preview-dialog').close());
$('#preview-dialog').addEventListener('click', (event) => { if (event.target === $('#preview-dialog')) $('#preview-dialog').close(); });
$('#action-form').addEventListener('submit', submitItemModal);
$('#action-cancel').addEventListener('click', () => actionDialog.close());
actionDialog.addEventListener('click', (event) => { if (event.target === actionDialog) actionDialog.close(); });
actionDialog.addEventListener('close', () => { modalItem = null; modalAction = null; });
$('#logout-btn').addEventListener('click', async () => { try { await api('/api/auth/logout', { method: 'POST' }); } finally { location.href = '/login.html'; } });
$('#search-form').addEventListener('submit', (event) => { event.preventDefault(); searchTerm = $('#search-input').value.trim(); loadFiles(); });
$('#search-input').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { searchTerm = $('#search-input').value.trim(); loadFiles(); }, 350); });

const dropZone = $('#drop-zone');
['dragenter', 'dragover'].forEach((eventName) => dropZone.addEventListener(eventName, (event) => { event.preventDefault(); dropZone.classList.add('dragover'); }));
['dragleave', 'drop'].forEach((eventName) => dropZone.addEventListener(eventName, (event) => { event.preventDefault(); dropZone.classList.remove('dragover'); }));
dropZone.addEventListener('drop', (event) => uploadFiles(event.dataTransfer.files));

(async () => {
  try {
    const data = await api('/api/auth/me');
    $('#username').textContent = data.user.username;
    await Promise.all([loadFiles(), loadQuota()]);
  } catch (_) { /* api sudah mengarahkan bila sesi tidak ada */ }
})();
