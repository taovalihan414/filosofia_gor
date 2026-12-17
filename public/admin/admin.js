/* ============================================================
   Админ-панель «Философия гор» — логика
   Авторизация через .env (Bearer-токен в памяти вкладки),
   дашборд: статистика, занятость, цены, брони, заявки.
   ============================================================ */

'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const TOKEN_KEY = 'fg-admin-token';
const money = n => new Intl.NumberFormat('ru-RU').format(n) + ' ₽';

const fmtDateShort = s => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
};

const fmtDateTime = iso => new Date(iso).toLocaleString('ru-RU', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
});

const pluralNights = n => {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return `${n} ночей`;
  if (b > 1 && b < 5) return `${n} ночи`;
  if (b === 1) return `${n} ночь`;
  return `${n} ночей`;
};

/* ---------- API ---------- */
async function api(path, options = {}) {
  const token = localStorage.getItem(TOKEN_KEY);
  const res = await fetch(path, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {})
    },
    ...options
  });
  let data = {};
  try { data = await res.json(); } catch { /* пустой ответ */ }
  return { status: res.status, ...data };
}

/* ---------- Тост ---------- */
let toastTimer = null;
function toast(type, text, ms = 3600) {
  const el = $('#toast');
  el.textContent = text;
  el.className = `toast toast--${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

/* ---------- Показ экранов ---------- */
function showLogin() {
  localStorage.removeItem(TOKEN_KEY);
  $('#login').hidden = false;
  $('#dash').hidden = true;
  setTimeout(() => $('#admin-pass').focus(), 60);
}

function showDash() {
  $('#login').hidden = true;
  $('#dash').hidden = false;
}

/* ---------- Вход ---------- */
function initLogin() {
  const form = $('#login-form');
  const btn = $('#login-btn');
  const err = $('#login-error');
  const pass = $('#admin-pass');

  $('#pass-toggle').addEventListener('click', () => {
    const show = pass.type === 'password';
    pass.type = show ? 'text' : 'password';
    $('#pass-toggle').style.color = show ? 'var(--gold-2)' : '';
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    err.hidden = true;
    btn.disabled = true;
    btn.textContent = 'Проверяем…';

    const res = await api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password: pass.value })
    });

    btn.disabled = false;
    btn.textContent = 'Войти в панель';

    if (res.ok) {
      localStorage.setItem(TOKEN_KEY, res.token);
      pass.value = '';
      showDash();
      await loadOverview();
    } else {
      err.textContent = res.message || 'Не удалось войти';
      err.hidden = false;
      pass.focus();
      pass.select();
    }
  });
}

/* ---------- Дашборд ---------- */
function renderStats(stats) {
  $('#stats-grid').innerHTML = `
    <div class="stat-card"><b>${stats.total}</b><span>броней всего</span><i>в базе на сервере</i></div>
    <div class="stat-card"><b>${money(stats.revenue)}</b><span>выручка</span><i>по подтверждённым броням</i></div>
    <div class="stat-card"><b>${stats.nights}</b><span>ночей продано</span><i>${stats.total ? pluralNights(Math.round(stats.nights / stats.total)) + ' в среднем' : '—'}</i></div>
    <div class="stat-card"><b>${money(stats.avg)}</b><span>средний чек</span><i>за одну бронь</i></div>
    <div class="stat-card"><b>${stats.requests}</b><span>заявок на услуги</span><i>джип-туры, баня и др.</i></div>`;
}

function renderHeat(days, cabins) {
  const rows = cabins.map(c => `
    <div class="heat__row">
      <span class="heat__cabin" title="${c.name}">${c.name}</span>
      ${days.map(d => `<span class="heat__cell ${d.byCabin[c.id] ? 'busy' : ''}" title="${fmtDateShort(d.date)} — ${d.byCabin[c.id] ? 'занято' : 'свободно'}"></span>`).join('')}
    </div>`).join('');

  const dates = `<div class="heat__dates"><span></span>${days.map(d =>
    `<span>${fmtDateShort(d.date).replace('.', '')}</span>`).join('')}</div>`;

  $('#heat').innerHTML = rows + dates;
}

function renderBars(cabins) {
  const max = Math.max(...cabins.map(c => c.revenue), 1);
  $('#bars').innerHTML = cabins.map((c, i) => `
    <div class="bar">
      <div class="bar__top"><b>${c.name}</b><span>${money(c.revenue)}</span></div>
      <div class="bar__track"><div class="bar__fill ${i === 1 ? 'bar__fill--terra' : ''}" data-w="${Math.max(Math.round(c.revenue / max * 100), 2)}"></div></div>
      <div class="bar__meta">${c.bookings} ${c.bookings === 1 ? 'бронь' : 'броней'} · ${c.nights} ночей</div>
    </div>`).join('');

  requestAnimationFrame(() => $$('#bars .bar__fill').forEach(el => el.style.width = el.dataset.w + '%'));
}

function renderCabinAdmin(cabins) {
  $('#cabins-admin').innerHTML = cabins.map(c => `
    <div class="cabin-card" data-cabin="${c.id}">
      <div class="cabin-card__top">
        <h3>${c.name}</h3>
        <span class="cabin-card__occ">${c.occupancy30}%</span>
      </div>
      <div class="cabin-card__occ-track"><div class="cabin-card__occ-fill" style="width:${c.occupancy30}%"></div></div>
      <p class="cabin-card__meta">Загрузка за 30 дней · <b>${c.bookings}</b> броней · база ${money(c.basePrice)}</p>
      <div class="price-edit">
        <input type="number" inputmode="numeric" min="1000" max="100000" step="100" value="${c.price}" aria-label="Цена за ночь">
        <button class="price-save" type="button">Сохранить</button>
      </div>
      ${c.overridden ? '<span class="flag" style="font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--terra);display:block;margin-top:8px">цена изменена вручную</span>' : ''}
    </div>`).join('');

  $$('#cabins-admin .price-save').forEach(btn => {
    btn.addEventListener('click', async () => {
      const card = btn.closest('.cabin-card');
      const id = card.dataset.cabin;
      const input = $('input', card);
      const price = parseInt(input.value, 10);

      if (!Number.isInteger(price) || price < 1000 || price > 100000) {
        toast('err', 'Цена — целое число от 1 000 до 100 000 ₽');
        return;
      }

      btn.disabled = true;
      const res = await api(`/api/admin/cabins/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ price })
      });
      btn.disabled = false;

      if (res.ok) {
        toast('ok', 'Цена обновлена — на сайте уже новая');
        await loadOverview();
      } else {
        toast('err', res.message || 'Не удалось сохранить цену');
      }
    });
  });
}

function renderBookings(bookings, cabins) {
  $('#bookings-pill').textContent = bookings.length;

  if (!bookings.length) {
    $('#bookings-table').innerHTML = '<p class="empty">Пока нет ни одной брони — как только гость забронирует, она появится здесь.</p>';
    return;
  }

  $('#bookings-table').innerHTML = `
    <table>
      <thead><tr>
        <th>Гость</th><th>Домик</th><th>Даты</th><th>Ночей</th><th>Сумма</th><th>Создана</th><th></th>
      </tr></thead>
      <tbody>
        ${bookings.map(b => {
          const c = cabins.find(x => x.id === b.cabinId);
          const nights = Math.round((new Date(b.checkOutDate) - new Date(b.checkInDate)) / 864e5);
          return `<tr>
            <td><b>${b.guestName}</b>${b.demo ? '<span class="badge-demo">демо</span>' : ''}<span class="phone">${b.guestPhone}</span></td>
            <td>${c ? c.name : '—'}</td>
            <td>${fmtDateShort(b.checkInDate)} → ${fmtDateShort(b.checkOutDate)}</td>
            <td>${nights}</td>
            <td><span class="total">${money(b.totalPrice)}</span></td>
            <td class="phone">${fmtDateTime(b.createdAt)}</td>
            <td><button class="del-btn" data-id="${b.id}" data-name="${b.guestName}">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>
              Удалить</button></td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>`;

  $$('#bookings-table .del-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm(`Удалить бронь гостя ${btn.dataset.name}? Действие необратимо.`)) return;
      const res = await api(`/api/admin/bookings/${btn.dataset.id}`, { method: 'DELETE' });
      if (res.ok) {
        toast('ok', 'Бронь удалена');
        await loadOverview();
      } else {
        toast('err', res.message || 'Не удалось удалить бронь');
      }
    });
  });
}

function renderRequests(requests) {
  $('#requests-pill').textContent = requests.length;

  if (!requests.length) {
    $('#requests-list').innerHTML = '<p class="empty">Заявок на услуги пока нет.</p>';
    return;
  }

  $('#requests-list').innerHTML = requests.map(r => `
    <div class="req-row">
      <span><b>${r.name}</b> · <span class="svc">${r.serviceName}</span> · ${r.phone}</span>
      <span class="when">${fmtDateTime(r.createdAt)}</span>
    </div>`).join('');
}

async function loadOverview() {
  const res = await api('/api/admin/overview');
  if (res.status === 401) {
    showLogin();
    toast('err', 'Сессия истекла — войдите заново');
    return;
  }
  if (!res.ok) {
    toast('err', 'Не удалось загрузить данные');
    return;
  }
  renderStats(res.stats);
  renderHeat(res.days, res.cabins);
  renderBars(res.cabins);
  renderCabinAdmin(res.cabins);
  renderBookings(res.bookings, res.cabins);
  renderRequests(res.requests);
}

/* ---------- Выход и обновление ---------- */
function initDash() {
  $('#logout-btn').addEventListener('click', async () => {
    await api('/api/admin/logout', { method: 'POST' });
    showLogin();
  });

  $('#refresh-btn').addEventListener('click', loadOverview);
}

/* ---------- Запуск ---------- */
document.addEventListener('DOMContentLoaded', async () => {
  initLogin();
  initDash();

  // Есть сохранённый токен? Проверяем его на сервере.
  if (localStorage.getItem(TOKEN_KEY)) {
    const res = await api('/api/admin/session');
    if (res.ok) {
      showDash();
      await loadOverview();
    } else {
      showLogin();
    }
  } else {
    showLogin();
  }
});
