const message = document.getElementById('auth-message');

function showMessage(text, isError = true) {
  message.textContent = text;
  message.className = `message ${isError ? 'error' : 'success'}`;
}

async function request(url, body) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Permintaan gagal.');
  return data;
}

document.querySelectorAll('.tab').forEach((button) => button.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((tab) => tab.classList.toggle('active', tab === button));
  document.querySelectorAll('.auth-form').forEach((form) => form.classList.toggle('hidden', form.id !== button.dataset.panel));
  showMessage('', false);
}));

document.querySelectorAll('.auth-form').forEach((form) => form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const formData = new FormData(form);
  const endpoint = form.id === 'login-panel' ? '/api/auth/login' : '/api/auth/register';
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    await request(endpoint, Object.fromEntries(formData));
    location.href = '/';
  } catch (error) { showMessage(error.message); }
  finally { button.disabled = false; }
}));

fetch('/api/auth/me').then((response) => { if (response.ok) location.href = '/'; });
