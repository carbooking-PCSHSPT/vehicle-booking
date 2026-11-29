/**
 * ระบบยานพาหนะ — แจ้งเตือนเข้ากลุ่ม LINE (LINE Official Account + Messaging API)
 *
 * แจ้งทันที (เว็บสั่งให้ส่งตอนกดปุ่ม · ไม่กี่วินาที):
 *   🚨 งานฉุกเฉินนำส่งผู้ป่วย        ทุกเวลา
 *   📋 คำขอใช้รถใหม่ / ⭐ คำสั่ง ผอ.   ช่วง 08.00–17.00
 *   🛒 คนขับออกซื้อ/รับของ             ช่วง 08.00–17.00
 * ตรวจทุก 10 นาที (สำรอง เผื่อเว็บส่งไม่ถึง):  เรื่องข้างบนที่ยังไม่ได้แจ้ง · ⏰ รถยังไม่กดกลับถึง (ช่วง 08.00–17.00)
 * ☀️ สรุปเช้า 08.00 (ทุกวัน):  เรื่องที่เข้ามานอกเวลา · รถยังไม่กลับ · งานวันนี้ · ยังไม่จัดรถ/คนขับ · เอกสารใกล้หมดอายุ · คำขอค้างตรวจ · โควตา
 *
 * โควตา: LINE นับข้อความตาม "จำนวนคนในกลุ่ม" (ส่ง 1 ครั้งเข้ากลุ่ม 5 คน = 5 ข้อความ) — ดูยอดในสรุปเช้า
 *
 * ติดตั้ง (README-ติดตั้ง.md ขั้นตอนที่ 12):  LINE_TOKEN ในคุณสมบัติของสคริปต์ → Run lineSetup() → ผูกกลุ่ม → Run lineTest()
 * แก้โค้ดแล้วต้อง Deploy "เวอร์ชันใหม่" ทุกครั้ง (ไม่งั้นเว็บยังเรียกโค้ดเก่า)
 */
const LINE_CONFIG = {
  APP_URL: 'https://carbooking-pcshspt.github.io/vehicle-booking/app/',
  HOURS_FROM: 8, HOURS_TO: 17,   // ช่วงแจ้งทันที 08.00–17.00 · นอกช่วงรวมไว้ในสรุปเช้า (งานฉุกเฉินแจ้งทันทีเสมอ)
  NEW_REQUEST: true,             // 📋 คำขอใหม่ / คำสั่ง ผอ.
  SUPPLY: true,                  // 🛒 ออกซื้อ/รับของ
  MEDICAL: true,                 // 🚨 งานฉุกเฉิน
  LATE: true, LATE_MIN: 60,      // ⏰ รถยังไม่กลับ (เลยเวลากลับเกินกี่นาที)
  MORNING: true,                 // ☀️ สรุปเช้า (ส่งรอบแรกหลัง HOURS_FROM)
  DOC_DAYS: 30                   // 📄 เอกสารที่จะหมดอายุภายในกี่วัน (ในสรุปเช้า)
};
const TH_SHORT_M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const TH_SHORT_D = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

// ───────── ตั้งค่า / ทดสอบ (กด Run ในหน้าแก้ไขสคริปต์) ─────────
function lineSetup() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('LINE_TOKEN')) throw new Error('ยังไม่มี LINE_TOKEN — ไปที่ ตั้งค่าโปรเจกต์ (รูปเฟือง) → คุณสมบัติของสคริปต์ → เพิ่ม LINE_TOKEN แล้ว Run ใหม่');
  const bot = lineApi('get', '/v2/bot/info');
  if (!p.getProperty('LINE_BIND_CODE')) p.setProperty('LINE_BIND_CODE', String(Math.floor(100000 + Math.random() * 900000)));
  const now = new Date().toISOString();
  ['LINE_LAST_NEW', 'LINE_LAST_MED'].forEach(function (k) { if (!p.getProperty(k)) p.setProperty(k, now); });   // ไม่ย้อนแจ้งของเก่า
  ScriptApp.getProjectTriggers().forEach(function (t) { if (['lineTick', 'lineDaily'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('lineTick').timeBased().everyMinutes(10).create();
  Logger.log('บอท: ' + bot.displayName + ' (' + bot.basicId + ')');
  Logger.log('ตั้งเวลาแล้ว: ตรวจทุก 10 นาที · แจ้งทันที ' + LINE_CONFIG.HOURS_FROM + ':00–' + LINE_CONFIG.HOURS_TO + ':00 น. · สรุปเช้า ' + LINE_CONFIG.HOURS_FROM + ':00 น.');
  Logger.log('ผูกกลุ่ม: ดึงบอทเข้ากลุ่มไลน์ แล้วพิมพ์ในกลุ่มว่า   ผูกกลุ่ม ' + p.getProperty('LINE_BIND_CODE'));
  Logger.log('กลุ่มที่ผูกอยู่ตอนนี้: ' + (p.getProperty('LINE_GROUP_ID') || '(ยังไม่ได้ผูก)'));
}
function lineTest() {
  const ok = linePush('✅ ทดสอบแจ้งเตือนจากระบบยานพาหนะ\nถ้าเห็นข้อความนี้ แปลว่าเชื่อมต่อสำเร็จ\n' + LINE_CONFIG.APP_URL);
  Logger.log(ok ? 'ส่งแล้ว — ดูในกลุ่มไลน์' : 'ส่งไม่สำเร็จ — ตรวจ LINE_TOKEN และผูกกลุ่มแล้วหรือยัง (Run lineSetup ดูสถานะ)');
  Logger.log(quotaText());
}
function lineMorningTest() { lineMorning(true); }   // ลองส่งสรุปเช้าตอนนี้เลย
function lineStop() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (['lineTick', 'lineDaily'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t); });
  Logger.log('หยุดแจ้งเตือน LINE แล้ว (Run lineSetup เพื่อเปิดใหม่)');
}

// ───────── Webhook จาก LINE (เรียกจาก doPost) — ใช้ผูกกลุ่มเท่านั้น ─────────
function lineWebhook(body) {
  const p = PropertiesService.getScriptProperties(), code = p.getProperty('LINE_BIND_CODE');
  (body.events || []).forEach(function (ev) {
    const src = ev.source || {};
    if (src.type !== 'group') return;
    if (ev.type === 'join') return lineReply(ev.replyToken, 'สวัสดีครับ 🚐 บอทระบบยานพาหนะ\nแอดมินพิมพ์ "ผูกกลุ่ม <รหัส>" เพื่อรับแจ้งเตือนในกลุ่มนี้\n(รหัสดูได้จาก Apps Script → Run lineSetup)');
    const text = ev.type === 'message' && ev.message && ev.message.type === 'text' ? String(ev.message.text).trim() : '';
    if (!/^ผูกกลุ่ม/.test(text)) return;
    if (!code || text.replace(/\s+/g, ' ') !== 'ผูกกลุ่ม ' + code) return lineReply(ev.replyToken, '❌ รหัสไม่ถูกต้อง');
    p.setProperty('LINE_GROUP_ID', src.groupId);
    lineReply(ev.replyToken, '✅ ผูกกลุ่มนี้กับระบบยานพาหนะแล้ว\nแจ้งทันที: งานฉุกเฉิน (ทุกเวลา) · คำขอใหม่ · ซื้อ/รับของ (' + LINE_CONFIG.HOURS_FROM + '.00–' + LINE_CONFIG.HOURS_TO + '.00)\nนอกเวลารวมไว้ในสรุปเช้า ' + LINE_CONFIG.HOURS_FROM + '.00 น.');
  });
  return json({ ok: true });
}

// ───────── แจ้งทันที: เว็บเรียกตอนกดส่งคำขอ / ออกงานฉุกเฉิน / ออกซื้อของ (doPost action 'line') ─────────
function lineNotifyNow(id) {
  if (!id || !PropertiesService.getScriptProperties().getProperty('LINE_GROUP_ID')) return false;
  const r = fsGet('requests/' + encodeURIComponent(id));
  if (!r || Date.now() - new Date(r.createdAt || 0).getTime() > 2 * 36e5) return false;   // เฉพาะงานที่เพิ่งสร้าง (กันกดซ้ำย้อนหลัง)
  const k = kindOf(r);
  if (!k || (k !== 'med' && !inHours())) return false;   // นอกเวลา → รวมในสรุปเช้า
  return withLock(function () {
    if (wasSent(k, r.id)) return false;
    const ok = linePush(oneText(k, r, refData()));
    if (ok) markSent([k + ':' + r.id]);
    return ok;
  });
}
// ประเภทที่ต้องแจ้ง: med = ฉุกเฉิน · sup = ซื้อ/รับของ · req = คำขอใหม่/คำสั่ง ผอ. (รอตรวจสอบ)
function kindOf(r) {
  if (r.medical) return LINE_CONFIG.MEDICAL ? 'med' : '';
  if (r.supply) return LINE_CONFIG.SUPPLY ? 'sup' : '';
  if (r.status === 'pending' && !r.imported && !r.garbage) return LINE_CONFIG.NEW_REQUEST ? 'req' : '';
  return '';
}
function oneText(k, r, ref) {
  const a = (r.assignments || [])[0] || {}, rq = r.requester || {};
  if (k === 'med') {
    const m = r.medical || {};
    return '🚨 งานฉุกเฉินนำส่งผู้ป่วย\n🏥 ' + destText(r) + ' · ผู้ป่วย ' + (m.patients || '-') + ' คน\n🚐 ' + vName(ref, a.vehicleId) + ' · คนขับ ' + dName(ref, a.driverId) +
      '\n👩‍⚕️ ผู้ดูแล ' + ((m.carer || {}).name || '-') + '\n🕒 ออก ' + tm(a.departedAt || r.startAt) + (m.backdated ? ' (บันทึกย้อนหลัง)' : '') + '\n' + reqUrl(r.id);
  }
  if (k === 'sup') {
    const s = r.supply || {};
    return '🛒 ออกซื้อ/รับของ\n🏪 ' + (s.shop || destText(r)) + (s.dept ? ' · ให้' + s.dept : '') + '\n🚐 ' + vName(ref, a.vehicleId) + ' · คนขับ ' + dName(ref, a.driverId) + '\n🕒 ออก ' + tm(a.departedAt || r.startAt) + (s.backdated ? ' (บันทึกย้อนหลัง)' : '');
  }
  return (r.order ? '⭐ คำสั่งงานรถจาก ' + (r.order.byName || 'ผอ.') + ' (รอจัดรถ)' : '📋 คำขอใช้รถใหม่ (รอตรวจสอบ)') + '\n' + r.id +
    '\n📅 ' + dt(r.startAt) + '–' + (sameDay(r.startAt, r.endAt) ? tm(r.endAt) : dt(r.endAt)) + '\n📍 ' + destText(r) +
    '\n👤 ' + (rq.name || '-') + (rq.dept ? ' (' + rq.dept + ')' : '') + (r.purpose ? '\n📝 ' + r.purpose : '') + '\n' + reqUrl(r.id);
}

// ───────── ตรวจทุก 10 นาที (สำรอง + รถไม่กลับ + สรุปเช้า) ─────────
function lineTick() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('LINE_GROUP_ID')) return;
  // ☀️ สรุปเช้า: รอบแรกหลัง 08.00 ของทุกวัน
  if (LINE_CONFIG.MORNING && hourNow() >= LINE_CONFIG.HOURS_FROM && p.getProperty('LINE_MORNING_DATE') !== todayKey()) return lineMorning(false);
  withLock(function () {
    let ref = null; const getRef = function () { return ref || (ref = refData()); };
    // 🚨 งานฉุกเฉินที่ยังไม่ได้แจ้ง — ทุกเวลา
    const sinceMed = p.getProperty('LINE_LAST_MED') || new Date().toISOString();
    const meds = fsQuery('requests', 'createdAt', 'GREATER_THAN', sinceMed).filter(function (r) { return kindOf(r) === 'med'; });
    meds.forEach(function (r) { if (!wasSent('med', r.id) && linePush(oneText('med', r, getRef()))) markSent(['med:' + r.id]); });
    if (meds.length) p.setProperty('LINE_LAST_MED', maxCreated(meds));
    if (!inHours()) return;   // นอกเวลา: คำขอใหม่/ซื้อของ/รถไม่กลับ รอสรุปเช้า
    // 📋 🛒 คำขอใหม่ / ซื้อของ ที่ยังไม่ได้แจ้ง (เช่น เว็บส่งไม่ถึงเพราะเน็ตหลุด)
    const since = p.getProperty('LINE_LAST_NEW') || new Date().toISOString();
    const all = fsQuery('requests', 'createdAt', 'GREATER_THAN', since);
    const todo = all.filter(function (r) { const k = kindOf(r); return (k === 'req' || k === 'sup') && !wasSent(k, r.id); }).sort(byStart);
    if (todo.length === 1) { const k = kindOf(todo[0]); if (linePush(oneText(k, todo[0], getRef()))) markSent([k + ':' + todo[0].id]); }
    else if (todo.length > 1 && linePush(listText('📥 แจ้งย้อนหลัง ' + todo.length + ' รายการ', todo, getRef()))) markSent(todo.map(function (r) { return kindOf(r) + ':' + r.id; }));
    if (all.length) p.setProperty('LINE_LAST_NEW', maxCreated(all));
    // ⏰ รถยังไม่กดกลับถึง
    const late = lateTrips();
    if (late.length && linePush('⏰ รถยังไม่กดกลับถึง (เลยเวลาเกิน ' + LINE_CONFIG.LATE_MIN + ' นาที)\n' + lateText(late, getRef()) + '\n\n(ถ้ากลับแล้วแต่ลืมกด ให้คนขับกด "กลับถึง" ย้อนหลังได้)')) markSent(late.map(function (r) { return 'late:' + r.id; }));
  });
}

// ───────── ☀️ สรุปเช้า ─────────
function lineMorning(force) {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('LINE_GROUP_ID')) return;
  withLock(function () {
    if (!force && p.getProperty('LINE_MORNING_DATE') === todayKey()) return;
    const ref = refData(), lines = ['☀️ สรุปเช้า ' + TH_SHORT_D[Number(Utilities.formatDate(new Date(), TZ, 'u')) % 7] + ' ' + dmy(new Date())];
    const sent = [];
    // เรื่องที่เข้ามานอกเวลา (ยังไม่ได้แจ้ง)
    const since = p.getProperty('LINE_LAST_NEW') || new Date(Date.now() - 864e5).toISOString();
    const all = fsQuery('requests', 'createdAt', 'GREATER_THAN', since);
    const night = all.filter(function (r) { const k = kindOf(r); return (k === 'req' || k === 'sup') && !wasSent(k, r.id); }).sort(byStart);
    if (night.length) {
      lines.push('\n📥 เข้ามานอกเวลา ' + night.length + ' รายการ');
      night.forEach(function (r) { lines.push(itemLine(r, ref)); sent.push(kindOf(r) + ':' + r.id); });
    }
    // รถยังไม่กดกลับถึง
    const late = LINE_CONFIG.LATE ? lateTrips() : [];
    if (late.length) { lines.push('\n⏰ รถยังไม่กดกลับถึง' + lateText(late, ref)); late.forEach(function (r) { sent.push('late:' + r.id); }); }
    // งานวันนี้
    const t0 = new Date(Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'00:00:00XXX")), t1 = new Date(t0.getTime() + 864e5);
    const trips = fsQuery('requests', 'endAt', 'GREATER_THAN_OR_EQUAL', t0.toISOString())
      .filter(function (r) { return ['approved', 'ontrip', 'pending'].indexOf(r.status) >= 0 && new Date(r.startAt) < t1 && !r.garbage && !r.supply && !r.medical; }).sort(byStart);
    lines.push('\n🗓 งานวันนี้ ' + trips.length + ' งาน');
    trips.forEach(function (r) {
      const as = r.assignments || [];
      const car = as.length ? as.map(function (a) { return vName(ref, a.vehicleId) + ' · ' + (a.driverId ? dName(ref, a.driverId) : '⚠ ยังไม่ระบุคนขับ'); }).join(' / ') : '⚠ ยังไม่จัดรถ';
      lines.push('• ' + (new Date(r.startAt) < t0 ? 'ต่อเนื่อง' : tm(r.startAt)) + ' ' + destText(r) + (r.status === 'pending' ? ' (รอตรวจสอบ)' : '') + '\n  ' + car + ' · ' + ((r.requester || {}).name || ''));
    });
    if (!trips.length) lines.push('ไม่มีงาน');
    // เอกสารใกล้หมดอายุ
    const docs = docItems(ref);
    if (docs.length) {
      lines.push('\n📄 เอกสารใกล้หมดอายุ (ภายใน ' + LINE_CONFIG.DOC_DAYS + ' วัน)');
      docs.forEach(function (x) { lines.push('• ' + x.who + ' · ' + x.label + ' · ' + (x.days < 0 ? 'หมดแล้ว ' + (-x.days) + ' วัน' : 'อีก ' + x.days + ' วัน') + ' (' + dmy(new Date(x.exp + 'T00:00:00+07:00')) + ')'); });
    }
    const pend = fsQuery('requests', 'status', 'EQUAL', 'pending').length;
    if (pend) lines.push('\n📋 คำขอรอตรวจสอบทั้งหมด ' + pend + ' รายการ');
    lines.push('\n' + quotaText());
    lines.push(LINE_CONFIG.APP_URL + '#/admin');
    if (linePush(lines.join('\n'))) {
      markSent(sent);
      if (all.length) p.setProperty('LINE_LAST_NEW', maxCreated(all));
      if (!force) p.setProperty('LINE_MORNING_DATE', todayKey());
    }
  });
}

// ───────── รายการช่วย ─────────
function lateTrips() {
  if (!LINE_CONFIG.LATE) return [];
  return fsQuery('requests', 'status', 'EQUAL', 'ontrip').filter(function (r) {
    return !r.garbage && !wasSent('late', r.id) && Date.now() - new Date(r.endAt).getTime() > LINE_CONFIG.LATE_MIN * 6e4 && (r.assignments || []).some(function (a) { return a.status === 'ontrip'; });
  });
}
function lateText(late, ref) {
  return late.map(function (r) {
    return (r.assignments || []).filter(function (a) { return a.status === 'ontrip'; }).map(function (a) {
      const d = ref.drivers[a.driverId] || {};
      return '\n• ' + vName(ref, a.vehicleId) + ' · ' + destText(r) + '\n  ควรกลับ ' + dt(r.endAt) + ' · คนขับ ' + (d.name || '-') + (d.phone ? ' ' + d.phone : '') + '\n  ' + reqUrl(r.id);
    }).join('');
  }).join('');
}
function itemLine(r, ref) {
  const k = kindOf(r), a = (r.assignments || [])[0] || {}, rq = r.requester || {};
  if (k === 'sup') return '• 🛒 ' + tm(a.departedAt || r.startAt) + ' ซื้อ/รับของ ' + ((r.supply || {}).shop || destText(r)) + ' · ' + vName(ref, a.vehicleId) + ' · ' + dName(ref, a.driverId);
  return '• ' + (r.order ? '⭐ คำสั่ง ' + (r.order.byName || 'ผอ.') : '📋') + ' ' + r.id + ' · ' + dt(r.startAt) + '\n  📍 ' + destText(r) + ' · 👤 ' + (rq.name || '-') + '\n  ' + reqUrl(r.id);
}
function listText(title, rs, ref) { return title + '\n' + rs.map(function (r) { return itemLine(r, ref); }).join('\n'); }
function refData() {
  const toMap = function (arr) { const o = {}; arr.forEach(function (x) { o[x.id] = x; }); return o; };
  return { vehicles: toMap(fsList('vehicles')), drivers: toMap(fsList('drivers')), vprivate: toMap(fsList('vehiclePrivate')) };
}
function docItems(ref) {
  const out = [], today = new Date(Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'00:00:00XXX"));
  const left = function (d) { return Math.ceil((new Date(d + 'T00:00:00+07:00') - today) / 864e5); };
  Object.keys(ref.vehicles).forEach(function (id) {
    const v = ref.vehicles[id], p = ref.vprivate[id] || {};
    if (v.active === false) return;
    [['พ.ร.บ.', p.actExpiry], ['ภาษีรถ', p.taxExpiry], ['ประกันภัย', (p.insurance || {}).expiry]].forEach(function (x) { if (x[1] && left(x[1]) <= LINE_CONFIG.DOC_DAYS) out.push({ who: v.name, label: x[0], exp: x[1], days: left(x[1]) }); });
  });
  Object.keys(ref.drivers).forEach(function (id) { const d = ref.drivers[id]; if (d.active !== false && d.licenseExpiry && left(d.licenseExpiry) <= LINE_CONFIG.DOC_DAYS) out.push({ who: d.name, label: 'ใบขับขี่', exp: d.licenseExpiry, days: left(d.licenseExpiry) }); });
  return out.sort(function (a, b) { return a.days - b.days; });
}

// ───────── กันส่งซ้ำ (เว็บ + รอบตรวจ ทำพร้อมกันได้) ─────────
function withLock(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return false;
  try { return fn(); } finally { lock.releaseLock(); }
}
function sentList() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('LINE_SENT') || '[]'); } catch (e) { return []; } }
function wasSent(k, id) { return sentList().indexOf(k + ':' + id) >= 0; }
function markSent(keys) {
  if (!keys.length) return;
  const all = sentList().concat(keys);
  PropertiesService.getScriptProperties().setProperty('LINE_SENT', JSON.stringify(all.slice(-300)));
}
function hourNow() { return Number(Utilities.formatDate(new Date(), TZ, 'H')); }
function inHours() { const h = hourNow(); return h >= LINE_CONFIG.HOURS_FROM && h < LINE_CONFIG.HOURS_TO; }
function todayKey() { return Utilities.formatDate(new Date(), TZ, 'yyyyMMdd'); }

// ───────── LINE API ─────────
function lineApi(method, path, payload) {
  const tok = PropertiesService.getScriptProperties().getProperty('LINE_TOKEN');
  if (!tok) throw new Error('ยังไม่มี LINE_TOKEN');
  const opt = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + tok } };
  if (payload) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(payload); }
  const res = UrlFetchApp.fetch('https://api.line.me' + path, opt);
  if (res.getResponseCode() !== 200) throw new Error('LINE ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 300));
  return JSON.parse(res.getContentText() || '{}');
}
function linePush(text) {
  const to = PropertiesService.getScriptProperties().getProperty('LINE_GROUP_ID');
  if (!to) return false;
  try { lineApi('post', '/v2/bot/message/push', { to: to, messages: [{ type: 'text', text: String(text).slice(0, 4900) }] }); return true; }
  catch (e) { Logger.log('ส่ง LINE ไม่สำเร็จ: ' + e.message); return false; }
}
function lineReply(token, text) {   // ตอบกลับ (ไม่นับโควตา)
  try { if (token) lineApi('post', '/v2/bot/message/reply', { replyToken: token, messages: [{ type: 'text', text: text }] }); } catch (e) { Logger.log(e.message); }
}
function quotaText() {
  try {
    const q = lineApi('get', '/v2/bot/message/quota'), c = lineApi('get', '/v2/bot/message/quota/consumption');
    return '📊 โควตา LINE เดือนนี้ใช้ไป ' + c.totalUsage + (q.type === 'limited' ? ' / ' + q.value + ' ข้อความ' : ' ข้อความ (ไม่จำกัด)');
  } catch (e) { return '📊 ดูโควตาไม่ได้: ' + e.message; }
}

// ───────── Firestore (อ่านด้วยสิทธิ์เจ้าของสคริปต์) ─────────
function fsVal(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('mapValue' in v) { const o = {}, f = v.mapValue.fields || {}; Object.keys(f).forEach(function (k) { o[k] = fsVal(f[k]); }); return o; }
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fsVal);
  return null;
}
function fsDoc(d) { const o = fsVal({ mapValue: { fields: d.fields || {} } }); o.id = o.id || decodeURIComponent(d.name.split('/').pop()); return o; }
function fsGet(path) { try { const d = ownerFetch(fsBase() + '/' + path); return d && d.name ? fsDoc(d) : null; } catch (e) { return null; } }
function fsList(col) {
  const out = []; let token = '';
  do {
    const r = ownerFetch(fsBase() + '/' + col + '?pageSize=300' + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
    (r.documents || []).forEach(function (d) { out.push(fsDoc(d)); });
    token = r.nextPageToken || '';
  } while (token);
  return out;
}
function fsQuery(col, field, op, value) {
  const r = ownerFetch(fsBase() + ':runQuery', { structuredQuery: { from: [{ collectionId: col }], where: { fieldFilter: { field: { fieldPath: field }, op: op, value: { stringValue: String(value) } } }, limit: 300 } });
  return (r || []).filter(function (x) { return x.document; }).map(function (x) { return fsDoc(x.document); });
}

// ───────── จัดรูปข้อความ ─────────
function tm(iso) { return iso ? Utilities.formatDate(new Date(iso), TZ, 'HH:mm') : '-'; }
function dmy(d) { const s = Utilities.formatDate(d, TZ, 'd M yyyy').split(' '); return s[0] + ' ' + TH_SHORT_M[Number(s[1]) - 1] + ' ' + String(Number(s[2]) + 543).slice(2); }
function dt(iso) { const d = new Date(iso); return TH_SHORT_D[Number(Utilities.formatDate(d, TZ, 'u')) % 7] + ' ' + dmy(d) + ' ' + tm(iso); }
function sameDay(a, b) { return Utilities.formatDate(new Date(a), TZ, 'yyyyMMdd') === Utilities.formatDate(new Date(b), TZ, 'yyyyMMdd'); }
function destText(r) { return (r.destinations || []).map(function (d) { return d.name; }).join(' → ') || '-'; }
function vName(ref, id) { return (ref.vehicles[id] || {}).name || '-'; }
function dName(ref, id) { return (ref.drivers[id] || {}).name || '-'; }
function reqUrl(id) { return LINE_CONFIG.APP_URL + '#/admin/requests/' + id; }
function byStart(a, b) { return String(a.startAt).localeCompare(String(b.startAt)); }
function maxCreated(rs) { return rs.map(function (r) { return r.createdAt || ''; }).sort().pop(); }
