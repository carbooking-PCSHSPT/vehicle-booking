/**
 * ระบบยานพาหนะ — แจ้งเตือนเข้ากลุ่ม LINE (LINE Official Account + Messaging API)
 *
 * ทำงานฝั่ง Apps Script ทั้งหมด (อ่าน Firestore ด้วยสิทธิ์เจ้าของสคริปต์) — รหัสบอทไม่อยู่ในหน้าเว็บ ปลอมข้อความไม่ได้
 *   ทุก 10 นาที  lineTick()   🚨 งานฉุกเฉินนำส่งผู้ป่วย (ส่งทันที)
 *                              📋 คำขอใช้รถใหม่ / คำสั่ง ผอ. (รวมเป็นข้อความเดียว ทุก NEW_REQ_GAP_MIN นาที · งดส่งช่วงกลางคืน)
 *                              ⏰ รถยังไม่กลับเกินเวลา LATE_MIN นาที (แจ้งครั้งเดียวต่องาน)
 *   ทุกวัน 17.00  lineDaily()  🗓 งานพรุ่งนี้ · ⚠ ยังไม่จัดรถ/คนขับ · 📄 เอกสารรถ/ใบขับขี่ใกล้หมดอายุ · 📋 คำขอค้างตรวจ · 📊 โควตา LINE
 *
 * โควตา: LINE นับข้อความตาม "จำนวนคนในกลุ่ม" (ส่ง 1 ครั้งเข้ากลุ่ม 5 คน = 5 ข้อความ)
 *        แพ็กเกจฟรีมีจำนวนจำกัดต่อเดือน — ปรับความถี่ได้ที่ LINE_CONFIG ด้านล่าง · ดูยอดใช้ได้ในสรุปประจำวัน
 *
 * ติดตั้ง (ดู README-ติดตั้ง.md ขั้นตอนที่ 12):
 *   1) LINE Developers → Messaging API → ออก Channel access token (long-lived)
 *   2) Apps Script → ตั้งค่าโปรเจกต์ → คุณสมบัติของสคริปต์ → เพิ่ม LINE_TOKEN = <token>
 *   3) Run lineSetup() → ได้ "รหัสผูกกลุ่ม" ใน Log + ตั้งเวลาอัตโนมัติให้
 *   4) ใส่ URL ของ Web app เป็น Webhook URL ใน LINE Developers · เปิด Use webhook · เปิดให้บอทเข้ากลุ่มได้
 *   5) ดึงบอทเข้ากลุ่มไลน์ แล้วพิมพ์ในกลุ่ม:  ผูกกลุ่ม <รหัส>
 *   6) Run lineTest() เพื่อลองส่ง
 */
const LINE_CONFIG = {
  APP_URL: 'https://carbooking-pcshspt.github.io/vehicle-booking/app/',
  NEW_REQUEST: true,        // 📋 แจ้งคำขอใหม่ / คำสั่ง ผอ.
  NEW_REQ_GAP_MIN: 60,      //    รวมคำขอใหม่ส่งไม่ถี่กว่าทุก 60 นาที (ประหยัดโควตา)
  MEDICAL: true,            // 🚨 งานฉุกเฉินนำส่งผู้ป่วย (ส่งทันที ทุกเวลา)
  LATE: true,               // ⏰ รถยังไม่กลับ
  LATE_MIN: 60,             //    เลยเวลากลับที่ขอไว้เกินกี่นาที
  DAILY: true,              // 🗓 สรุปประจำวัน
  DAILY_HOUR: 17,           //    ส่งประมาณกี่โมง (เวลาไทย)
  DOC_DAYS: 30,             // 📄 เอกสารที่จะหมดอายุภายในกี่วัน (รวมในสรุปประจำวัน)
  QUIET_FROM: 21, QUIET_TO: 7   // ช่วงงดส่งคำขอใหม่/รถไม่กลับ (งานฉุกเฉินยังส่งเสมอ)
};
const TH_SHORT_M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const TH_SHORT_D = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

// ───────── ตั้งค่า / ทดสอบ (กด Run ในหน้าแก้ไขสคริปต์) ─────────
function lineSetup() {
  const p = PropertiesService.getScriptProperties();
  const tok = p.getProperty('LINE_TOKEN');
  if (!tok) throw new Error('ยังไม่มี LINE_TOKEN — ไปที่ ตั้งค่าโปรเจกต์ (รูปเฟือง) → คุณสมบัติของสคริปต์ → เพิ่ม LINE_TOKEN แล้ว Run ใหม่');
  const bot = lineApi('get', '/v2/bot/info');
  if (!p.getProperty('LINE_BIND_CODE')) p.setProperty('LINE_BIND_CODE', String(Math.floor(100000 + Math.random() * 900000)));
  const now = new Date().toISOString();
  ['LINE_LAST_NEW', 'LINE_LAST_MED'].forEach(function (k) { if (!p.getProperty(k)) p.setProperty(k, now); });   // ไม่ย้อนแจ้งของเก่า
  ScriptApp.getProjectTriggers().forEach(function (t) { if (['lineTick', 'lineDaily'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('lineTick').timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger('lineDaily').timeBased().everyDays(1).atHour(LINE_CONFIG.DAILY_HOUR).inTimezone(TZ).create();
  Logger.log('บอท: ' + bot.displayName + ' (' + bot.basicId + ')');
  Logger.log('ตั้งเวลาแล้ว: ตรวจทุก 10 นาที + สรุปประจำวันประมาณ ' + LINE_CONFIG.DAILY_HOUR + ':00 น.');
  Logger.log('ผูกกลุ่ม: ดึงบอทเข้ากลุ่มไลน์ แล้วพิมพ์ในกลุ่มว่า   ผูกกลุ่ม ' + p.getProperty('LINE_BIND_CODE'));
  Logger.log('กลุ่มที่ผูกอยู่ตอนนี้: ' + (p.getProperty('LINE_GROUP_ID') || '(ยังไม่ได้ผูก)'));
}
function lineTest() {
  const ok = linePush('✅ ทดสอบแจ้งเตือนจากระบบยานพาหนะ\nถ้าเห็นข้อความนี้ แปลว่าเชื่อมต่อสำเร็จ\n' + LINE_CONFIG.APP_URL);
  Logger.log(ok ? 'ส่งแล้ว — ดูในกลุ่มไลน์' : 'ส่งไม่สำเร็จ — ตรวจ LINE_TOKEN และผูกกลุ่มแล้วหรือยัง (Run lineSetup ดูสถานะ)');
  Logger.log(quotaText());
}
// เลิกส่งแจ้งเตือน (ลบตัวตั้งเวลา)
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
    lineReply(ev.replyToken, '✅ ผูกกลุ่มนี้กับระบบยานพาหนะแล้ว\nจะแจ้ง: งานฉุกเฉิน · คำขอใหม่ · รถยังไม่กลับ · สรุปทุกวันประมาณ ' + LINE_CONFIG.DAILY_HOUR + ':00 น.');
  });
  return json({ ok: true });
}

// ───────── ตรวจทุก 10 นาที ─────────
function lineTick() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('LINE_GROUP_ID')) return;
  const now = new Date(), hr = Number(Utilities.formatDate(now, TZ, 'H'));
  const quiet = LINE_CONFIG.QUIET_FROM > LINE_CONFIG.QUIET_TO ? (hr >= LINE_CONFIG.QUIET_FROM || hr < LINE_CONFIG.QUIET_TO) : (hr >= LINE_CONFIG.QUIET_FROM && hr < LINE_CONFIG.QUIET_TO);
  const ref = refData();

  // 🚨 งานฉุกเฉินนำส่งผู้ป่วย — ส่งทันทีทุกเวลา
  if (LINE_CONFIG.MEDICAL) {
    const since = p.getProperty('LINE_LAST_MED') || now.toISOString();
    const meds = fsQuery('requests', 'createdAt', 'GREATER_THAN', since).filter(function (r) { return r.medical; });
    meds.forEach(function (r) {
      const a = (r.assignments || [])[0] || {}, m = r.medical || {};
      linePush('🚨 งานฉุกเฉินนำส่งผู้ป่วย\n🏥 ' + destText(r) + ' · ผู้ป่วย ' + (m.patients || '-') + ' คน\n🚐 ' + vName(ref, a.vehicleId) + ' · คนขับ ' + dName(ref, a.driverId) +
        '\n👩‍⚕️ ผู้ดูแล ' + ((m.carer || {}).name || '-') + '\n🕒 ออก ' + tm(a.departedAt || r.startAt) + (m.backdated ? ' (บันทึกย้อนหลัง)' : '') + '\n' + reqUrl(r.id));
    });
    if (meds.length) p.setProperty('LINE_LAST_MED', maxCreated(meds));
  }

  // 📋 คำขอใหม่ / คำสั่ง ผอ. — รวมเป็นข้อความเดียว
  const lastSent = Number(p.getProperty('LINE_LAST_NEW_SENT') || 0);
  if (LINE_CONFIG.NEW_REQUEST && !quiet && Date.now() - lastSent >= LINE_CONFIG.NEW_REQ_GAP_MIN * 6e4) {
    const since = p.getProperty('LINE_LAST_NEW') || now.toISOString();
    const all = fsQuery('requests', 'createdAt', 'GREATER_THAN', since);
    const news = all.filter(function (r) { return r.status === 'pending' && !r.imported; }).sort(byStart);
    if (news.length) {
      linePush('📋 คำขอใช้รถใหม่ ' + news.length + ' รายการ (รอตรวจสอบ)\n' + news.slice(0, 10).map(function (r, i) {
        return '\n' + (i + 1) + ') ' + r.id + (r.order ? ' ⭐ คำสั่ง ' + (r.order.byName || 'ผอ.') : '') + '\n📅 ' + dt(r.startAt) + '–' + (sameDay(r.startAt, r.endAt) ? tm(r.endAt) : dt(r.endAt)) +
          '\n📍 ' + destText(r) + '\n👤 ' + ((r.requester || {}).name || '-') + ((r.requester || {}).dept ? ' (' + r.requester.dept + ')' : '');
      }).join('\n') + (news.length > 10 ? '\n… และอีก ' + (news.length - 10) + ' รายการ' : '') + '\n\nตรวจ/จัดรถ: ' + LINE_CONFIG.APP_URL + '#/admin/requests?f=pending');
      p.setProperty('LINE_LAST_NEW_SENT', String(Date.now()));
    }
    if (all.length) p.setProperty('LINE_LAST_NEW', maxCreated(all));
  }

  // ⏰ รถยังไม่กลับเกินเวลา — แจ้งครั้งเดียวต่องาน
  if (LINE_CONFIG.LATE && !quiet) {
    const done = JSON.parse(p.getProperty('LINE_LATE_IDS') || '[]');
    const late = fsQuery('requests', 'status', 'EQUAL', 'ontrip').filter(function (r) {
      return !r.garbage && done.indexOf(r.id) < 0 && Date.now() - new Date(r.endAt).getTime() > LINE_CONFIG.LATE_MIN * 6e4 && (r.assignments || []).some(function (a) { return a.status === 'ontrip'; });
    });
    if (late.length) {
      linePush('⏰ รถยังไม่กดกลับถึง (เลยเวลาเกิน ' + LINE_CONFIG.LATE_MIN + ' นาที)\n' + late.map(function (r) {
        return (r.assignments || []).filter(function (a) { return a.status === 'ontrip'; }).map(function (a) {
          const d = ref.drivers[a.driverId] || {};
          return '\n• ' + vName(ref, a.vehicleId) + ' · ' + destText(r) + '\n  ควรกลับ ' + dt(r.endAt) + ' · คนขับ ' + (d.name || '-') + (d.phone ? ' ' + d.phone : '') + '\n  ' + reqUrl(r.id);
        }).join('');
      }).join('') + '\n\n(ถ้ากลับแล้วแต่ลืมกด ให้คนขับกด "กลับถึง" ย้อนหลังได้)');
      p.setProperty('LINE_LATE_IDS', JSON.stringify(done.concat(late.map(function (r) { return r.id; })).slice(-150)));
    }
  }
}

// ───────── สรุปประจำวัน ─────────
function lineDaily() {
  if (!LINE_CONFIG.DAILY || !PropertiesService.getScriptProperties().getProperty('LINE_GROUP_ID')) return;
  const ref = refData();
  const t0 = new Date(Utilities.formatDate(new Date(Date.now() + 864e5), TZ, "yyyy-MM-dd'T'00:00:00XXX"));
  const t1 = new Date(t0.getTime() + 864e5);
  const trips = fsQuery('requests', 'endAt', 'GREATER_THAN_OR_EQUAL', t0.toISOString())
    .filter(function (r) { return ['approved', 'ontrip', 'pending'].indexOf(r.status) >= 0 && new Date(r.startAt) < t1 && !r.garbage; }).sort(byStart);
  const lines = ['🗓 งานพรุ่งนี้ ' + TH_SHORT_D[t0.getDay()] + ' ' + dmy(t0) + ' · ' + trips.length + ' งาน'];
  trips.forEach(function (r) {
    const as = r.assignments || [];
    const car = as.length ? as.map(function (a) { return vName(ref, a.vehicleId) + ' · ' + (a.driverId ? dName(ref, a.driverId) : '⚠ ยังไม่ระบุคนขับ'); }).join(' / ') : '⚠ ยังไม่จัดรถ';
    lines.push('\n• ' + (new Date(r.startAt) < t0 ? 'ต่อเนื่อง' : tm(r.startAt)) + ' ' + destText(r) + (r.status === 'pending' ? ' (รอตรวจสอบ)' : '') + '\n  ' + car + ' · ' + ((r.requester || {}).name || ''));
  });
  if (!trips.length) lines.push('ไม่มีงาน');
  const docs = docItems(ref);
  if (docs.length) {
    lines.push('\n📄 เอกสารใกล้หมดอายุ (ภายใน ' + LINE_CONFIG.DOC_DAYS + ' วัน)');
    docs.forEach(function (x) { lines.push('• ' + x.who + ' · ' + x.label + ' · ' + (x.days < 0 ? 'หมดแล้ว ' + (-x.days) + ' วัน' : 'อีก ' + x.days + ' วัน') + ' (' + dmy(new Date(x.exp + 'T00:00:00+07:00')) + ')'); });
  }
  const pend = fsQuery('requests', 'status', 'EQUAL', 'pending').length;
  if (pend) lines.push('\n📋 คำขอรอตรวจสอบ ' + pend + ' รายการ');
  lines.push('\n' + quotaText());
  lines.push(LINE_CONFIG.APP_URL + '#/admin');
  linePush(lines.join('\n'));
}

// ───────── ข้อมูลอ้างอิง (รถ · คนขับ · ข้อมูลเชิงลึก) ─────────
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
