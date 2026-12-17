/* ============================================================
   Философия гор — Node.js-сервер (Express)
   API + выдача статики из public/ + файловая база data/db.json.

   Антиовербукинг (ночь заезда входит в проживание, день выезда — нет):
   брони пересекаются, если check_in < новый_выезд AND check_out > новый_заезд.
   ============================================================ */

'use strict';

const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { HOTEL, CABINS, SERVICES } = require('./data');

/* ---------- Загрузка .env (без внешних зависимостей) ---------- */
function loadEnv(file = path.join(__dirname, '.env')) {
  try {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/);
      if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, '').trim();
      }
    }
  } catch { /* .env не обязателен */ }
}
loadEnv();

const PORT = process.env.PORT || 3000;
const DB_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DB_DIR, 'db.json');

/* ---------- Файловая база данных ---------- */
function loadDB() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    return { bookings: [], requests: [], seeded: false };
  }
}

function saveDB(db) {
  if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

const isoToday = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
};

const addDaysISO = (isoDate, n) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};

/** Демо-бронь, чтобы сразу показать работу защиты от овербукинга */
function seedDemo(db) {
  if (db.seeded) return;
  db.bookings.push({
    id: 'demo-1',
    cabinId: 'baksan',
    guestName: 'Александр',
    guestPhone: '+7 (903) 555-12-34',
    checkInDate: addDaysISO(isoToday(), 5),
    checkOutDate: addDaysISO(isoToday(), 8),
    totalPrice: 3 * 14500,
    createdAt: new Date().toISOString(),
    demo: true
  });
  db.seeded = true;
}

/* ---------- Бизнес-правила (как в ТЗ) ---------- */
const overlaps = (b, checkIn, checkOut) =>
  b.checkInDate < checkOut && b.checkOutDate > checkIn;

const isOverbooked = (cabinId, checkIn, checkOut) =>
  loadDB().bookings.some(b => b.cabinId === cabinId && overlaps(b, checkIn, checkOut));

/** Актуальная цена: базовая из data.js или переопределённая из админки */
const priceFor = (db, cabinId) => {
  const cabin = CABINS.find(c => c.id === cabinId);
  const override = db.priceOverrides && db.priceOverrides[cabinId];
  return override || cabin.pricePerNight;
};

const nightsBetween = (checkIn, checkOut) =>
  Math.round((new Date(checkOut) - new Date(checkIn)) / 864e5);

/* ---------- Валидация ---------- */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NAME_RE = /^[а-яёa-z][а-яёa-z\s-]{1,}$/i;

function validateBooking(body) {
  const errors = {};
  const { cabinId, guestName, guestPhone, checkInDate, checkOutDate } = body || {};

  if (!CABINS.some(c => c.id === cabinId)) errors.cabinId = 'Неизвестный домик';
  if (!NAME_RE.test(String(guestName || '').trim())) errors.guestName = 'Укажите имя — только буквы, минимум 2 символа';
  if (String(guestPhone || '').replace(/\D/g, '').length !== 11) errors.guestPhone = 'Формат +7 (XXX) XXX-XX-XX';
  if (!DATE_RE.test(String(checkInDate || '')) || !DATE_RE.test(String(checkOutDate || ''))) {
    errors.dates = 'Некорректные даты';
  } else {
    if (checkInDate >= checkOutDate) errors.dates = 'Дата выезда должна быть позже даты заезда';
    if (checkInDate < isoToday()) errors.dates = 'Дата заезда не может быть в прошлом';
  }
  return { errors, valid: Object.keys(errors).length === 0 };
}

/* ---------- Приложение ---------- */
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

/* Каталог (с учётом цен, изменённых в админке) */
app.get('/api/content', (_req, res) => {
  const db = loadDB();
  const cabins = CABINS.map(c => ({
    ...c,
    pricePerNight: priceFor(db, c.id)
  }));
  res.json({ ok: true, hotel: HOTEL, cabins, services: SERVICES });
});

/* Список броней */
app.get('/api/bookings', (_req, res) => {
  const db = loadDB();
  const bookings = [...db.bookings].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ ok: true, bookings });
});

/* Создание брони (с защитой от овербукинга) */
app.post('/api/bookings', (req, res) => {
  const { errors, valid } = validateBooking(req.body);
  if (!valid) return res.status(400).json({ ok: false, error: 'validation', errors, message: 'Проверьте правильность заполнения формы' });

  const { cabinId, guestName, guestPhone, checkInDate, checkOutDate } = req.body;
  const db = loadDB();

  if (isOverbooked(cabinId, checkInDate, checkOutDate)) {
    return res.status(409).json({
      ok: false,
      error: 'dates_busy',
      message: 'К сожалению, выбранные даты для этого домика уже заняты. Пожалуйста, выберите другие даты'
    });
  }

  const booking = {
    id: 'b' + Date.now(),
    cabinId,
    guestName: String(guestName).trim(),
    guestPhone: String(guestPhone).trim(),
    checkInDate,
    checkOutDate,
    totalPrice: nightsBetween(checkInDate, checkOutDate) * priceFor(db, cabinId),
    createdAt: new Date().toISOString()
  };
  db.bookings.push(booking);
  saveDB(db);

  res.status(201).json({ ok: true, booking });
});

/* Заявка на услугу */
app.post('/api/service-requests', (req, res) => {
  const { serviceId, name, phone } = req.body || {};
  const service = SERVICES.find(s => s.id === serviceId);
  const errors = {};
  if (!service) errors.service = 'Неизвестная услуга';
  if (!NAME_RE.test(String(name || '').trim())) errors.name = 'Укажите имя — только буквы';
  if (String(phone || '').replace(/\D/g, '').length !== 11) errors.phone = 'Формат +7 (XXX) XXX-XX-XX';
  if (Object.keys(errors).length) return res.status(400).json({ ok: false, errors, message: 'Проверьте правильность заполнения формы' });

  const db = loadDB();
  db.requests.push({
    id: 'r' + Date.now(),
    serviceId,
    serviceName: service.name,
    name: String(name).trim(),
    phone: String(phone).trim(),
    createdAt: new Date().toISOString()
  });
  saveDB(db);
  res.status(201).json({ ok: true });
});

/* Удаление демо-данных */
app.post('/api/reset-demo', (_req, res) => {
  const db = loadDB();
  const before = db.bookings.length;
  db.bookings = db.bookings.filter(b => !b.demo);
  saveDB(db);
  res.json({ ok: true, removed: before - db.bookings.length });
});

/* ============================================================
   Админ-панель: защита через .env + Bearer-сессии в памяти
   ============================================================ */
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const SESSION_TTL = (parseInt(process.env.SESSION_TTL_MIN, 10) || 120) * 60e3;

const sessions = new Map();   // token -> expiresAt (ms)
const loginFails = new Map(); // ip -> { count, until }
const LOGIN_WINDOW = 10 * 60e3;
const LOGIN_MAX_FAILS = 5;

/** Защита от подбора пароля: после N неудач IP блокируется на 10 минут */
function loginGuard(req, res) {
  const ip = req.ip || 'unknown';
  const f = loginFails.get(ip);
  if (f && f.until > Date.now() && f.count >= LOGIN_MAX_FAILS) {
    res.status(429).json({
      ok: false,
      error: 'rate_limited',
      message: `Слишком много попыток входа. Подождите ${Math.ceil((f.until - Date.now()) / 60e3)} мин.`
    });
    return false;
  }
  return true;
}

function registerFail(req) {
  const ip = req.ip || 'unknown';
  const f = loginFails.get(ip);
  const count = f && f.until > Date.now() ? f.count + 1 : 1;
  // после 5 неудач — блокировка на 2 минуты, до того — окно подсчёта 10 минут
  const until = count >= LOGIN_MAX_FAILS ? Date.now() + 2 * 60e3 : Date.now() + LOGIN_WINDOW;
  loginFails.set(ip, { count, until });
}

const safeEqual = (a, b) => {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
};

/* Вход */
app.post('/api/admin/login', (req, res) => {
  if (!ADMIN_PASSWORD) {
    return res.status(500).json({ ok: false, error: 'no_password', message: 'ADMIN_PASSWORD не задан в .env' });
  }
  if (!loginGuard(req, res)) return;

  const { password } = req.body || {};
  if (!password || !safeEqual(password, ADMIN_PASSWORD)) {
    registerFail(req);
    return res.status(401).json({ ok: false, error: 'wrong_password', message: 'Неверный пароль' });
  }

  loginFails.delete(req.ip || 'unknown');
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, Date.now() + SESSION_TTL);
  res.json({ ok: true, token, ttlMin: Math.round(SESSION_TTL / 60e3) });
});

/* Выход */
app.post('/api/admin/logout', (req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  sessions.delete(token);
  res.json({ ok: true });
});

/* Проверка токена + продление сессии */
function requireAdmin(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const exp = token && sessions.get(token);
  if (!exp || exp < Date.now()) {
    if (token) sessions.delete(token);
    return res.status(401).json({ ok: false, error: 'unauthorized', message: 'Сессия истекла — войдите заново' });
  }
  sessions.set(token, Date.now() + SESSION_TTL); // скользящее продление
  next();
}

app.get('/api/admin/session', requireAdmin, (_req, res) => res.json({ ok: true }));

/* Сводка: статистика, загрузка домиков, бронь и заявки */
app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const db = loadDB();
  const bookings = [...db.bookings].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const revenue = bookings.reduce((s, b) => s + b.totalPrice, 0);
  const nights = bookings.reduce((s, b) => s + nightsBetween(b.checkInDate, b.checkOutDate), 0);

  const cabins = CABINS.map(c => {
    const bs = bookings.filter(b => b.cabinId === c.id);
    let busy30 = 0;
    for (let i = 0; i < 30; i++) {
      const d = addDaysISO(isoToday(), i);
      if (bs.some(b => b.checkInDate <= d && d < b.checkOutDate)) busy30++;
    }
    return {
      id: c.id,
      name: c.name,
      basePrice: c.pricePerNight,
      price: priceFor(db, c.id),
      overridden: Boolean(db.priceOverrides && db.priceOverrides[c.id]),
      capacity: c.capacity,
      bookings: bs.length,
      nights: bs.reduce((s, b) => s + nightsBetween(b.checkInDate, b.checkOutDate), 0),
      revenue: bs.reduce((s, b) => s + b.totalPrice, 0),
      occupancy30: Math.round(busy30 / 30 * 100)
    };
  });

  /* Календарь занятости на 14 дней (сколько домиков занято в каждый день) */
  const days = [];
  for (let i = 0; i < 14; i++) {
    const d = addDaysISO(isoToday(), i);
    days.push({
      date: d,
      busy: CABINS.filter(c => db.bookings.some(b => b.cabinId === c.id && b.checkInDate <= d && d < b.checkOutDate)).length,
      byCabin: Object.fromEntries(CABINS.map(c => [c.id, db.bookings.some(b => b.cabinId === c.id && b.checkInDate <= d && d < b.checkOutDate)]))
    });
  }

  res.json({
    ok: true,
    stats: {
      total: bookings.length,
      revenue,
      nights,
      avg: bookings.length ? Math.round(revenue / bookings.length) : 0,
      requests: db.requests.length
    },
    cabins,
    days,
    bookings,
    requests: [...db.requests].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  });
});

/* Удаление любой брони */
app.delete('/api/admin/bookings/:id', requireAdmin, (req, res) => {
  const db = loadDB();
  const before = db.bookings.length;
  db.bookings = db.bookings.filter(b => b.id !== req.params.id);
  if (db.bookings.length === before) {
    return res.status(404).json({ ok: false, error: 'not_found', message: 'Бронь не найдена' });
  }
  saveDB(db);
  res.json({ ok: true });
});

/* Изменение цены домика */
app.patch('/api/admin/cabins/:id', requireAdmin, (req, res) => {
  const cabin = CABINS.find(c => c.id === req.params.id);
  if (!cabin) return res.status(404).json({ ok: false, error: 'not_found', message: 'Домик не найден' });

  const price = Number(req.body && req.body.price);
  if (!Number.isFinite(price) || !Number.isInteger(price) || price < 1000 || price > 100000) {
    return res.status(400).json({ ok: false, error: 'validation', message: 'Цена — целое число от 1 000 до 100 000 ₽' });
  }

  const db = loadDB();
  db.priceOverrides = db.priceOverrides || {};
  if (price === cabin.pricePerNight) delete db.priceOverrides[cabin.id];
  else db.priceOverrides[cabin.id] = price;
  saveDB(db);

  res.json({ ok: true, cabinId: cabin.id, price: priceFor(db, cabin.id) });
});

/* 404 для неизвестных API-путей */
app.use('/api', (_req, res) => {
  res.status(404).json({ ok: false, error: 'not_found' });
});

/* Запуск */
const db = loadDB();
seedDemo(db);
saveDB(db);

app.listen(PORT, () => {
  console.log(`Философия гор: сервер запущен → http://localhost:${PORT}`);
});
