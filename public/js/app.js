/* ============================================================
   Философия гор — логика приложения (фронтенд)
   Работает с Node.js API: каталог, календарь, бронирование,
   антиовербукинг на сервере, услуги.
   ============================================================ */

'use strict';

/* ---------- Утилиты ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const pad = n => String(n).padStart(2, '0');

/** Дата -> 'YYYY-MM-DD' (локальная зона) */
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 'YYYY-MM-DD' -> Date */
const parseISO = s => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

const fmtMoney = n => new Intl.NumberFormat('ru-RU').format(n) + ' ₽';

const fmtDate = s => parseISO(s).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
const fmtDateShort = s => parseISO(s).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });

const pluralNights = n => {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return `${n} ночей`;
  if (b > 1 && b < 5) return `${n} ночи`;
  if (b === 1) return `${n} ночь`;
  return `${n} ночей`;
};

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  let data = {};
  try { data = await res.json(); } catch { /* пустой ответ */ }
  return { status: res.status, ...data };
}

/* ---------- Данные с сервера ---------- */
let CABINS = [];
let SERVICES = [];

/* ---------- Уведомления (тосты) ---------- */
const ICON_OK = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.1V12a10 10 0 1 1-5.9-9.1"/><path d="M22 4 12 14l-3-3"/></svg>';
const ICON_ERR = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6M9 9l6 6"/></svg>';
const ICON_INFO = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 8h.01M12 12v4"/></svg>';

function toast(type, title, text, ms = 5200) {
  const wrap = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  const icon = type === 'ok' ? ICON_OK : type === 'err' ? ICON_ERR : ICON_INFO;
  el.innerHTML = `
    <div class="toast__icon">${icon}</div>
    <div class="toast__body">
      <strong>${title}</strong>
      ${text ? `<span>${text}</span>` : ''}
    </div>
    <button class="toast__close" aria-label="Закрыть">&times;</button>`;
  wrap.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  const kill = () => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 350);
  };
  el.querySelector('.toast__close').onclick = kill;
  setTimeout(kill, ms);
}

/* ---------- Каталог домиков ---------- */
function renderCabins() {
  const grid = $('#cabins-grid');
  grid.innerHTML = CABINS.map((c, i) => `
    <article class="cabin ${i === 0 ? 'cabin--wide' : (i === 2 ? 'cabin--drop' : '')} reveal" id="cabin-${c.id}">
      <div class="cabin__media">
        <img src="${c.image}" alt="${c.name}" loading="lazy">
        <span class="cabin__num">0${i + 1}</span>
        <div class="cabin__chips">
          <span class="chip chip--light">${c.capacityText}</span>
          <span class="chip chip--light">${c.area}</span>
        </div>
        <div class="cabin__bubble">
          <b>${fmtMoney(c.pricePerNight)}</b>
          <span>за ночь</span>
        </div>
      </div>
      <div class="cabin__body">
        <h3>${c.name}</h3>
        <p class="cabin__desc">${c.description}</p>
        <ul class="cabin__features">${c.features.map(f => `<li>${f}</li>`).join('')}</ul>
        <div class="cabin__foot">
          <span class="cabin__note">заезд с 14:00 · выезд до 12:00</span>
          <button class="btn btn--primary js-book" data-cabin="${c.id}">Выбрать даты</button>
        </div>
      </div>
    </article>`).join('');

  $$('.js-book').forEach(btn => btn.addEventListener('click', () => {
    selectCabin(btn.dataset.cabin);
    $('#booking').scrollIntoView({ behavior: 'smooth' });
  }));
}

/* ---------- Каталог услуг ---------- */
function renderServices() {
  const grid = $('#services-grid');
  grid.innerHTML = SERVICES.map(s => `
    <article class="service reveal">
      <div class="service__media">
        <img src="${s.image}" alt="${s.name}" loading="lazy">
        <span class="chip chip--glass service__duration">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
          ${s.duration}
        </span>
      </div>
      <div class="service__body">
        <h3>${s.name}</h3>
        <p>${s.description}</p>
        <div class="service__meta">
          <span class="service__level">${s.level}</span>
          <div class="service__price"><strong>${fmtMoney(s.price)}</strong><span>${s.priceUnit.replace('₽ /', '/')}</span></div>
        </div>
        <button class="btn btn--ghost js-signup" data-service="${s.id}">Записаться</button>
      </div>
    </article>`).join('');

  $$('.js-signup').forEach(btn => btn.addEventListener('click', () => openModal(btn.dataset.service)));
}

/* ---------- Модальное окно записи на услугу ---------- */
let modalService = null;

function openModal(serviceId) {
  modalService = SERVICES.find(s => s.id === serviceId);
  $('#modal-title').textContent = modalService.name;
  $('#modal-price').textContent = `${fmtMoney(modalService.price)} · ${modalService.duration}`;
  $('#req-name').value = '';
  $('#req-phone').value = '';
  fieldError($('#req-name'), false);
  fieldError($('#req-phone'), false);
  $('#modal').classList.add('open');
  document.body.style.overflow = 'hidden';
  setTimeout(() => $('#req-name').focus(), 120);
}

function closeModal() {
  $('#modal').classList.remove('open');
  document.body.style.overflow = '';
}

async function initModal() {
  $('#modal-close').addEventListener('click', closeModal);
  $('#modal-cancel').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', e => { if (e.target === $('#modal')) closeModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

  $('#req-phone').addEventListener('input', e => { e.target.value = maskPhone(e.target.value); });

  $('#req-form').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('#req-name').value.trim();
    const phone = $('#req-phone').value.trim();
    let ok = true;
    if (!isValidName(name)) { fieldError($('#req-name'), true); ok = false; }
    if (!isValidPhone(phone)) { fieldError($('#req-phone'), true); ok = false; }
    if (!ok) return;

    const btn = $('#req-form button[type="submit"]');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Отправляем…';

    const res = await api('/api/service-requests', {
      method: 'POST',
      body: JSON.stringify({ serviceId: modalService.id, name, phone })
    });
    btn.disabled = false;
    btn.textContent = 'Отправить заявку';

    if (res.ok) {
      closeModal();
      toast('ok', 'Заявка отправлена', `${name}, мы позвоним на ${phone} и подберём удобное время.`);
    } else {
      toast('err', 'Проверьте форму', res.message || 'Проверьте имя и телефон.');
    }
  });
}

/* ---------- Валидация ---------- */
const isValidName = v => /^[а-яёa-z][а-яёa-z\s-]{1,}$/i.test(v.trim());

const isValidPhone = v => v.replace(/\D/g, '').length === 11;

/** Маска +7 (XXX) XXX-XX-XX */
function maskPhone(value) {
  let d = value.replace(/\D/g, '');
  if (d.startsWith('8')) d = '7' + d.slice(1);
  if (d.startsWith('9') || d.startsWith('3') || d.startsWith('4')) d = '7' + d;
  if (!d.startsWith('7')) d = '7' + d;
  d = d.slice(0, 11);
  const p = d.slice(1);
  let out = '+7';
  if (p.length > 0) out += ' (' + p.slice(0, 3);
  if (p.length >= 3) out += ')';
  if (p.length > 3) out += ' ' + p.slice(3, 6);
  if (p.length > 6) out += '-' + p.slice(6, 8);
  if (p.length > 8) out += '-' + p.slice(8, 10);
  return out;
}

function fieldError(input, on) {
  input.closest('.field').classList.toggle('field--error', on);
}

/* ---------- Бронирование: состояние ---------- */
const state = {
  cabinId: null,
  checkIn: null,
  checkOut: null,
  viewYear: new Date().getFullYear(),
  viewM: new Date().getMonth(),
  bookings: []
};

const today = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return t; };

const cabinById = id => CABINS.find(c => c.id === id);

async function refreshBookings() {
  const res = await api('/api/bookings');
  if (res.ok) {
    state.bookings = res.bookings;
    renderBookings();
    renderCalendar();
    updateSummary();
  }
}

/* ---------- Переключатель домика ---------- */
function renderCabinOptions() {
  const box = $('.cabin-options');
  box.innerHTML = CABINS.map(c => `
    <button type="button" class="cabin-option" data-cabin="${c.id}" role="radio" aria-checked="false">
      <span>
        <span class="co-name">${c.name}</span>
        <span class="co-cap">${c.capacityText} · ${c.area}</span>
      </span>
      <span class="co-price">${fmtMoney(c.pricePerNight)} / ночь</span>
    </button>`).join('');
}

function selectCabin(id) {
  state.cabinId = id;
  state.checkIn = null;
  state.checkOut = null;
  $$('.cabin-option').forEach(o => {
    const on = o.dataset.cabin === id;
    o.classList.toggle('active', on);
    o.setAttribute('aria-checked', on);
  });
  renderCalendar();
  updateSummary();
}

/* ---------- Антиовербукинг (зеркалит серверную логику) ----------
   Ночь заезда входит в проживание, день выезда — нет:
   занятые ночи = [checkInDate, checkOutDate).                    */
const nightBlocked = (cabinId, dIso) =>
  state.bookings.some(b => b.cabinId === cabinId && b.checkInDate <= dIso && dIso < b.checkOutDate);

const rangeFree = (cabinId, inD, outD) => {
  for (let d = new Date(inD); iso(d) < outD; d.setDate(d.getDate() + 1)) {
    if (nightBlocked(cabinId, iso(d))) return false;
  }
  return true;
};

/* ---------- Календарь ---------- */
const MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const WEEKDAYS = ['пн','вт','ср','чт','пт','сб','вс'];

function renderCalendar() {
  const wrap = $('#calendar');
  if (!state.cabinId) { wrap.innerHTML = ''; return; }
  const t = today();
  let html = '';

  for (let m = 0; m < 2; m++) {
    const year = state.viewYear + Math.floor((state.viewM + m) / 12);
    const month = (state.viewM + m) % 12;
    const first = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    let offset = (first.getDay() + 6) % 7; // понедельник = 0

    html += `<div class="cal__month">
      <div class="cal__title">${MONTHS[month]} ${year}</div>
      <div class="cal__grid cal__grid--head">${WEEKDAYS.map(w => `<span>${w}</span>`).join('')}</div>
      <div class="cal__grid">`;

    for (let i = 0; i < offset; i++) html += '<span></span>';

    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(year, month, d);
      const dIso = iso(date);
      const past = date < t;
      const blocked = nightBlocked(state.cabinId, dIso);
      const cls = ['cal__day'];
      if (past || blocked) cls.push('off');
      if (dIso === iso(t)) cls.push('today');
      if (dIso === state.checkIn) cls.push('sel-in');
      if (dIso === state.checkOut) cls.push('sel-out');
      if (state.checkIn && state.checkOut && dIso > state.checkIn && dIso < state.checkOut) cls.push('in-range');
      const reason = past ? 'прошедшая дата' : blocked ? 'ночь занята' : '';
      html += `<button type="button" class="${cls.join(' ')}" data-date="${dIso}" ${reason ? `title="${reason}"` : ''} ${past || blocked ? 'disabled' : ''}>${d}</button>`;
    }
    html += '</div></div>';
  }
  wrap.innerHTML = html;

  $$('.cal__day', wrap).forEach(btn => btn.addEventListener('click', () => pickDate(btn.dataset.date)));
}

function shiftMonth(dir) {
  const now = new Date();
  const firstOfView = new Date(state.viewYear, state.viewM, 1);
  const next = new Date(firstOfView.getFullYear(), firstOfView.getMonth() + dir, 1);
  if (next < new Date(now.getFullYear(), now.getMonth(), 1)) return;
  state.viewYear = next.getFullYear();
  state.viewM = next.getMonth();
  renderCalendar();
}

function pickDate(dIso) {
  const hint = $('#cal-hint');
  hint.classList.remove('err');

  if (!state.checkIn || (state.checkIn && state.checkOut)) {
    state.checkIn = dIso;
    state.checkOut = null;
    hint.textContent = 'Теперь выберите дату выезда';
  } else if (dIso <= state.checkIn) {
    state.checkIn = dIso;
    state.checkOut = null;
    hint.textContent = 'Теперь выберите дату выезда';
  } else {
    if (!rangeFree(state.cabinId, state.checkIn, dIso)) {
      // Перезапускаем выбор с кликнутой даты — она становится новой датой заезда
      state.checkIn = dIso;
      state.checkOut = null;
      hint.textContent = 'В диапазоне есть занятые ночи — начинаем выбор заново: это новая дата заезда';
      hint.classList.add('err');
    } else {
      state.checkOut = dIso;
      hint.textContent = 'Даты выбраны — осталось заполнить контакты';
    }
  }
  renderCalendar();
  updateSummary();
}

function clearDates() {
  state.checkIn = null;
  state.checkOut = null;
  $('#cal-hint').textContent = 'Выберите даты заезда и выезда';
  $('#cal-hint').classList.remove('err');
  renderCalendar();
  updateSummary();
}

/* ---------- Итог бронирования ---------- */
function updateSummary() {
  if (!state.cabinId) return;
  const c = cabinById(state.cabinId);
  const btn = $('#confirm-btn');

  $('#sum-cabin').textContent = c.name;

  const fields = $('#sum-fields');
  const empty = $('#sum-empty');

  if (state.checkIn && state.checkOut) {
    const nights = Math.round((parseISO(state.checkOut) - parseISO(state.checkIn)) / 864e5);
    fields.hidden = false;
    empty.hidden = true;
    btn.disabled = false;
    $('#sum-in').textContent = fmtDate(state.checkIn);
    $('#sum-out').textContent = fmtDate(state.checkOut);
    $('#sum-nights').textContent = pluralNights(nights);
    $('#sum-calc').textContent = `${nights} × ${fmtMoney(c.pricePerNight)}`;
    $('#sum-total').textContent = fmtMoney(nights * c.pricePerNight);
  } else {
    fields.hidden = true;
    empty.hidden = false;
    btn.disabled = true;
  }
}

/* ---------- Список броней ---------- */
function renderBookings() {
  const list = $('#bookings-list');
  const items = state.bookings;
  $('#bookings-count').textContent = items.length;

  if (!items.length) {
    list.innerHTML = '<p class="bookings-empty">Пока пусто — ваша бронь появится здесь после подтверждения.</p>';
    return;
  }
  list.innerHTML = items.map(b => {
    const c = cabinById(b.cabinId) || { name: '—' };
    const nights = Math.round((parseISO(b.checkOutDate) - parseISO(b.checkInDate)) / 864e5);
    return `<div class="booking-row">
      <div class="booking-row__guest"><strong>${b.guestName}</strong>${b.demo ? '<span class="badge badge--demo">демо</span>' : ''}<span class="booking-row__phone">${b.guestPhone}</span></div>
      <div class="booking-row__cabin">${c.name}</div>
      <div class="booking-row__dates">${fmtDateShort(b.checkInDate)} — ${fmtDateShort(b.checkOutDate)} <span>· ${pluralNights(nights)}</span></div>
      <div class="booking-row__total">${fmtMoney(b.totalPrice)}</div>
    </div>`;
  }).join('');
}

/* ---------- Отправка брони ---------- */
function initBookingForm() {
  const btn = $('#confirm-btn');
  const form = $('#booking-form');

  $('#guest-name').addEventListener('input', e => fieldError(e.target, false));
  $('#guest-phone').addEventListener('input', e => {
    e.target.value = maskPhone(e.target.value);
    fieldError(e.target, false);
  });
  $('#clear-dates').addEventListener('click', clearDates);
  $('#cal-prev').addEventListener('click', () => shiftMonth(-1));
  $('#cal-next').addEventListener('click', () => shiftMonth(1));

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('#guest-name').value.trim();
    const phone = $('#guest-phone').value.trim();
    let ok = true;

    if (!state.checkIn || !state.checkOut) {
      toast('err', 'Выберите даты', 'Сначала отметьте в календаре дату заезда и выезда.');
      ok = false;
    }
    if (!isValidName(name)) {
      fieldError($('#guest-name'), true);
      ok = false;
    }
    if (!isValidPhone(phone)) {
      fieldError($('#guest-phone'), true);
      toast('err', 'Неверный формат телефона', 'Введите номер в формате +7 (XXX) XXX-XX-XX.');
      ok = false;
    }
    if (!ok) return;

    // Состояние загрузки
    btn.disabled = true;
    btn.classList.add('loading');
    btn.innerHTML = '<span class="spinner"></span> Проверяем даты…';

    const res = await api('/api/bookings', {
      method: 'POST',
      body: JSON.stringify({
        cabinId: state.cabinId,
        guestName: name,
        guestPhone: phone,
        checkInDate: state.checkIn,
        checkOutDate: state.checkOut
      })
    });

    btn.classList.remove('loading');
    btn.innerHTML = 'Подтвердить бронирование';

    if (res.status === 201 && res.ok) {
      const b = res.booking;
      const c = cabinById(b.cabinId);
      toast('ok', 'Бронь подтверждена!', `${b.guestName}, ждём вас ${fmtDate(b.checkInDate)}. ${c.name}, ${pluralNights(nightsBetweenLocal(b))} — ${fmtMoney(b.totalPrice)}.`);
      form.reset();
      clearDates();
      await refreshBookings();
    } else if (res.error === 'dates_busy') {
      toast('err', 'Даты заняты', res.message);
    } else if (res.error === 'validation') {
      const errs = res.errors || {};
      if (errs.guestName) { fieldError($('#guest-name'), true); toast('err', 'Проверьте имя', errs.guestName); }
      if (errs.guestPhone) { fieldError($('#guest-phone'), true); toast('err', 'Неверный формат телефона', errs.guestPhone); }
      if (errs.dates) toast('err', 'Проверьте даты', errs.dates);
    } else {
      toast('err', 'Ошибка', 'Сервер недоступен. Проверьте, что запущен Node.js-сервер.');
    }
    updateSummary();
  });
}

const nightsBetweenLocal = b => Math.round((parseISO(b.checkOutDate) - parseISO(b.checkInDate)) / 864e5);

/* ---------- Параллакс объектов героя за курсором ---------- */
function initHeroParallax() {
  const hero = document.querySelector('.hero');
  if (!hero || window.matchMedia('(hover: none)').matches) return;

  const layers = $$('.hero__card', hero).map((el, i) => ({ el, depth: 10 + i * 8 }));
  const polar = $('.hero__polar', hero);
  const bg = $('.hero__bg img', hero);
  if (polar) layers.push({ el: polar, depth: 18 });

  let raf = null;
  hero.addEventListener('mousemove', e => {
    const r = hero.getBoundingClientRect();
    const x = (e.clientX - r.width / 2) / r.width;   // -0.5..0.5
    const y = (e.clientY - r.height / 2) / r.height;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = null;
      layers.forEach(({ el, depth }) => {
        el.style.setProperty('--px', `${(-x * depth).toFixed(1)}px`);
        el.style.setProperty('--py', `${(-y * depth).toFixed(1)}px`);
      });
      if (bg) bg.style.transform = `scale(1.08) translate(${(x * 10).toFixed(1)}px, ${(y * 10).toFixed(1)}px)`;
    });
  });

  hero.addEventListener('mouseleave', () => {
    layers.forEach(({ el }) => {
      el.style.setProperty('--px', '0px');
      el.style.setProperty('--py', '0px');
    });
    if (bg) bg.style.transform = '';
  });
}

/* ---------- Навигация ---------- */
function initNav() {
  const nav = $('#nav');
  const burger = $('#burger');
  const menu = $('#menu');

  const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 40);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  burger.addEventListener('click', () => {
    const open = menu.classList.toggle('open');
    burger.classList.toggle('open', open);
    burger.setAttribute('aria-expanded', open);
    document.body.classList.toggle('menu-open', open);
  });

  // Клик по подложке закрывает мобильное меню
  document.addEventListener('click', e => {
    if (document.body.classList.contains('menu-open') &&
        !e.target.closest('#menu') && !e.target.closest('#burger')) {
      menu.classList.remove('open');
      burger.classList.remove('open');
      burger.setAttribute('aria-expanded', 'false');
      document.body.classList.remove('menu-open');
    }
  });

  $$('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
    const target = document.querySelector(a.getAttribute('href'));
    if (target) {
      e.preventDefault();
      target.scrollIntoView({ behavior: 'smooth' });
      menu.classList.remove('open');
      burger.classList.remove('open');
      burger.setAttribute('aria-expanded', 'false');
      document.body.classList.remove('menu-open');
    }
  }));

  const spy = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (en.isIntersecting) {
        $$('nav .menu a').forEach(l => l.classList.toggle('active', l.getAttribute('href') === '#' + en.target.id));
      }
    });
  }, { rootMargin: '-40% 0px -55% 0px' });
  ['about', 'cabins', 'booking', 'services', 'contacts'].forEach(id => spy.observe(document.getElementById(id)));
}

/* ---------- Появление при скролле ---------- */
function initReveal() {
  const io = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (en.isIntersecting) {
        en.target.classList.add('visible');
        io.unobserve(en.target);
      }
    });
  }, { threshold: 0.12 });
  $$('.reveal').forEach(el => io.observe(el));
}

/* ---------- Демо-данные ---------- */
function initDemo() {
  $('#clear-demo').addEventListener('click', async () => {
    await api('/api/reset-demo', { method: 'POST' });
    await refreshBookings();
    toast('info', 'Демо-данные удалены', 'Список броней очищен. Можно тестировать бронирование с чистого листа.');
  });
}

/* ---------- Запуск ---------- */
document.addEventListener('DOMContentLoaded', async () => {
  $('#year').textContent = new Date().getFullYear();

  // Данные с сервера
  const content = await api('/api/content');
  if (!content.ok) {
    toast('err', 'Сервер недоступен', 'Запустите Node.js-сервер: npm start, затем откройте http://localhost:3000');
    return;
  }
  CABINS = content.cabins;
  SERVICES = content.services;

  renderCabins();
  renderServices();
  renderCabinOptions();
  initModal();
  initBookingForm();
  initDemo();
  initNav();
  initReveal();
  initHeroParallax();

  $$('.cabin-option').forEach(o => o.addEventListener('click', () => selectCabin(o.dataset.cabin)));
  selectCabin(CABINS[0].id);

  await refreshBookings();
});
