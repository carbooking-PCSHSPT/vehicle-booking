/**
 * ระบบยานพาหนะ — แจ้งเตือนเข้ากลุ่ม LINE (LINE Official Account + Messaging API) · ส่งเป็นการ์ด (Flex Message)
 *
 *   🚨 งานฉุกเฉินนำส่งผู้ป่วย      ทันที ทุกเวลา (เว็บสั่งส่งตอนกด · รอบตรวจ 10 นาทีสำรอง)
 *   🛒 คนขับออกซื้อ/รับของ          ทันที ทุกเวลา
 *   ☀️ สรุปเช้า 08.00               งานวันนี้ (เรียงตามเวลา) · รถไม่ว่าง (ค้างคืน/ซ่อม/ยังไม่กลับ) · เอกสารใกล้หมดอายุ · โควตา
 *   📋 สรุปคำขอใหม่ (ปิดรับจอง+10 นาที) คำขอ/คำสั่ง ผอ. ที่เข้ามาตั้งแต่สรุปรอบก่อน (ไม่มีคำขอใหม่ = ไม่ส่ง)
 *
 * โควตา: LINE นับข้อความตาม "จำนวนคนในกลุ่ม" (ส่ง 1 ครั้งเข้ากลุ่ม 5 คน = 5 ข้อความ) — ดูยอดท้ายสรุปเช้า
 * ติดตั้ง (README-ติดตั้ง.md ขั้นตอนที่ 12):  LINE_TOKEN ในคุณสมบัติของสคริปต์ → Run lineSetup() → ผูกกลุ่ม → Run lineTest()
 * แก้โค้ดแล้วต้อง Deploy "เวอร์ชันใหม่" ทุกครั้ง (ไม่งั้นเว็บยังเรียกโค้ดเก่า)
 */
const LINE_CONFIG = {
  MEDICAL: true,          // 🚨 งานฉุกเฉิน (ทันที)
  SUPPLY: true,           // 🛒 ออกซื้อ/รับของ (ทันที)
  MORNING_HOUR: 8,        // ☀️ สรุปเช้า (ส่งรอบแรกหลังเวลานี้)
  NEW_AFTER_MIN: 10,      // 📋 สรุปคำขอใหม่ = หลังเวลาปิดรับจอง (เว็บ: ตั้งค่า → ปิดรับจองของวันพรุ่งนี้ ค่าเริ่มต้น 16:20) กี่นาที
  DOC_DAYS: 30,           // 📄 เอกสารที่จะหมดอายุภายในกี่วัน (ในสรุปเช้า)
  MAX_ROWS: 25            // จำนวนงานสูงสุดในการ์ดเดียว (เกินนี้บอก "และอีก N งาน")
};
const TH_SHORT_M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const TH_SHORT_D = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
const CAT_NAMES = { meeting: 'อบรม/ประชุม', contest: 'แข่งขัน', activity: 'ร่วมกิจกรรม', intl: 'วิเทศสัมพันธ์', guest: 'รับ-ส่งแขก', goods: 'ยืม-คืน รับ-ซื้อของ', medical: 'พยาบาล', finance: 'การเงิน', docs: 'ส่งเอกสาร', community: 'บริการชุมชน' };
const FX = { navy: '#1e2a5a', blue: '#2563eb', red: '#dc2626', green: '#059669', ink: '#1f2937', muted: '#6b7280', warn: '#b45309', bad: '#dc2626', line: '#e5e7eb', sub: '#e5e7eb' };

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
  Logger.log('ตั้งเวลาแล้ว: ตรวจทุก 10 นาที · สรุปเช้า ' + LINE_CONFIG.MORNING_HOUR + ':00 · สรุปคำขอใหม่ ' + Math.floor(newSummaryMin() / 60) + ':' + ('0' + newSummaryMin() % 60).slice(-2) + ' · งานฉุกเฉิน/ซื้อของ แจ้งทันที');
  Logger.log('ผูกกลุ่ม: ดึงบอทเข้ากลุ่มไลน์ แล้วพิมพ์ในกลุ่มว่า   ผูกกลุ่ม ' + p.getProperty('LINE_BIND_CODE'));
  Logger.log('กลุ่มที่ผูกอยู่ตอนนี้: ' + (p.getProperty('LINE_GROUP_ID') || '(ยังไม่ได้ผูก)'));
}
function lineTest() {
  const ok = linePush('✅ ทดสอบแจ้งเตือนจากระบบยานพาหนะ\nถ้าเห็นข้อความนี้ แปลว่าเชื่อมต่อสำเร็จ');
  Logger.log(ok ? 'ส่งแล้ว — ดูในกลุ่มไลน์' : 'ส่งไม่สำเร็จ — ตรวจ LINE_TOKEN และผูกกลุ่มแล้วหรือยัง (Run lineSetup ดูสถานะ)');
  Logger.log(quotaText());
}
function lineMorningTest() { lineMorning(true); }   // ลองส่งสรุปเช้าตอนนี้เลย
function lineNoonTest() { lineNoon(true); }         // ลองส่งสรุปคำขอใหม่ตอนนี้เลย (ไม่เลื่อนรอบจริง)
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
    lineReply(ev.replyToken, '✅ ผูกกลุ่มนี้กับระบบยานพาหนะแล้ว\n🚨 งานฉุกเฉิน · 🛒 ซื้อ/รับของ แจ้งทันที\n☀️ สรุปงานวันนี้ ' + LINE_CONFIG.MORNING_HOUR + '.00 น. · 📋 สรุปคำขอใหม่ ' + Math.floor(newSummaryMin() / 60) + '.' + ('0' + newSummaryMin() % 60).slice(-2) + ' น.');
  });
  return json({ ok: true });
}

// ───────── แจ้งทันที: เว็บเรียกตอนกดออกงานฉุกเฉิน / ออกซื้อของ (doPost action 'line') ─────────
function lineNotifyNow(id) {
  if (!id || !PropertiesService.getScriptProperties().getProperty('LINE_GROUP_ID')) return false;
  const r = fsGet('requests/' + encodeURIComponent(id));
  if (!r || Date.now() - new Date(r.createdAt || 0).getTime() > 2 * 36e5) return false;   // เฉพาะงานที่เพิ่งสร้าง
  const k = kindOf(r);
  if (k !== 'med' && k !== 'sup') return false;   // คำขอใหม่ → รอสรุปหลังปิดรับจอง
  return withLock(function () {
    if (wasSent(k, r.id)) return false;
    const ok = sendOne(k, r, refData());
    if (ok) markSent([k + ':' + r.id]);
    return ok;
  });
}
// med = ฉุกเฉิน · sup = ซื้อ/รับของ · req = คำขอใหม่/คำสั่ง ผอ. (รอตรวจสอบ)
function kindOf(r) {
  if (r.medical) return LINE_CONFIG.MEDICAL ? 'med' : '';
  if (r.supply) return LINE_CONFIG.SUPPLY ? 'sup' : '';
  if (r.status === 'pending' && !r.imported && !r.garbage) return 'req';
  return '';
}
// การ์ดงานเดี่ยว: 🚨 หัวแดง · 🛒 หัวเขียว
function sendOne(k, r, ref) {
  const a = (r.assignments || [])[0] || {}, car = carText(ref, a.vehicleId), drv = shortName(dName(ref, a.driverId));
  const out = 'ออก ' + tm(a.departedAt || r.startAt) + ' น.';
  if (k === 'med') {
    const m = r.medical || {};
    return lineFlex('🚨 งานฉุกเฉิน → ' + destText(r) + ' · ' + car + ' · ' + drv + ' · ' + out,
      fxBubble(FX.red, '🚨 งานฉุกเฉินนำส่งผู้ป่วย', out + (m.backdated ? ' (บันทึกย้อนหลัง)' : ''), [
        fxKV('ไปที่', destText(r), true), fxKV('ผู้ป่วย', (m.patients || '-') + ' คน'), fxKV('รถ', car), fxKV('คนขับ', drv), fxKV('ผู้ดูแล', (m.carer || {}).name)
      ]));
  }
  const s = r.supply || {};
  return lineFlex('🛒 ออกซื้อ/รับของ → ' + (s.shop || destText(r)) + ' · ' + car + ' · ' + drv + ' · ' + out,
    fxBubble(FX.green, '🛒 ออกซื้อ/รับของ', out + (s.backdated ? ' (บันทึกย้อนหลัง)' : ''), [
      fxKV('ที่', s.shop || destText(r), true)].concat(s.dept ? [fxKV('ให้', s.dept)] : []).concat([fxKV('รถ', car), fxKV('คนขับ', drv)])));
}

// ───────── ตรวจทุก 10 นาที: สรุปเช้า · สรุปคำขอใหม่ (หลังปิดรับจอง) · สำรองงานฉุกเฉิน/ซื้อของ ─────────
function lineTick() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('LINE_GROUP_ID')) return;
  const h = hourNow(), today = todayKey();
  if (h >= LINE_CONFIG.MORNING_HOUR && p.getProperty('LINE_MORNING_DATE') !== today) lineMorning(false);
  if (h >= 12 && p.getProperty('LINE_NOON_DATE') !== today && minNow() >= newSummaryMin()) lineNoon(false);
  withLock(function () {
    // 🚨 🛒 ที่ยังไม่ได้แจ้ง (เช่น เว็บส่งไม่ถึงเพราะเน็ตหลุด)
    const since = p.getProperty('LINE_LAST_MED') || new Date().toISOString();
    const rs = fsQuery('requests', 'createdAt', 'GREATER_THAN', since);
    let ref = null;
    rs.filter(function (r) { const k = kindOf(r); return (k === 'med' || k === 'sup') && !wasSent(k, r.id); }).sort(byCreated).forEach(function (r) {
      const k = kindOf(r);
      if (sendOne(k, r, ref || (ref = refData()))) markSent([k + ':' + r.id]);
    });
    if (rs.length) p.setProperty('LINE_LAST_MED', maxCreated(rs));
  });
}

// ───────── ☀️ สรุปเช้า (เรียงตามเวลา) ─────────
function lineMorning(force) {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('LINE_GROUP_ID')) return;
  withLock(function () {
    if (!force && p.getProperty('LINE_MORNING_DATE') === todayKey()) return;
    const ref = refData();
    const t0 = new Date(Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'00:00:00XXX")), t1 = new Date(t0.getTime() + 864e5);
    const open = fsQuery('requests', 'endAt', 'GREATER_THAN_OR_EQUAL', t0.toISOString()).filter(function (r) { return ['approved', 'ontrip', 'pending'].indexOf(r.status) >= 0 && !r.garbage && !r.supply && !r.medical && !r.service; });
    // งานวันนี้: ออกวันนี้ (งานที่ออกก่อนวันนี้และยังไม่จบ = รถไม่ว่าง)
    const trips = open.filter(function (r) { return new Date(r.startAt) >= t0 && new Date(r.startAt) < t1; }).sort(byStart);
    // รถไม่ว่าง: ค้างคืน/หลายวันต่อเนื่อง · ซ่อมบำรุง · ยังไม่กดกลับจากเมื่อวาน
    const busy = [];
    open.filter(function (r) { return new Date(r.startAt) < t0 && r.status !== 'pending'; }).forEach(function (r) {
      (r.assignments || []).forEach(function (a) { if (a.status !== 'returned') busy.push({ v: a.vehicleId, text: destText(r) + ' · ถึง ' + dmShort(r.endAt) + ' ' + tm(r.endAt) + (a.driverId ? ' · ' + shortName(dName(ref, a.driverId)) : '') }); });
    });
    const late = fsQuery('requests', 'status', 'EQUAL', 'ontrip').filter(function (r) { return !r.garbage && new Date(r.endAt) < t0; });
    late.forEach(function (r) { (r.assignments || []).forEach(function (a) { if (a.status === 'ontrip') busy.push({ v: a.vehicleId, bad: true, text: '⏰ ยังไม่กดกลับถึง · ควรกลับ ' + dmShort(r.endAt) + ' ' + tm(r.endAt) + ' · ' + shortName(dName(ref, a.driverId)) }); }); });
    // รถที่คนขับทิ้งไว้ที่อู่ (ยังไม่กด "รับรถกลับแล้ว")
    fsQueryBool('requests', 'service.atShop', true).forEach(function (r) {
      const sv = r.service || {}; if (sv.backAt) return;
      (r.assignments || []).forEach(function (a) { busy.push({ v: a.vehicleId, text: '🔧 อยู่ที่อู่ · ' + (sv.place || '') + (sv.expectBack ? ' · คาดว่าได้คืน ' + dmShort(sv.expectBack + 'T12:00:00+07:00') : '') }); });
    });
    Object.keys(ref.vehicles).forEach(function (id) {
      const v = ref.vehicles[id], m = v.maint || {};
      if (v.active === false) return;
      if (m.active && (!m.from || new Date(m.from) < t1) && (!m.to || new Date(m.to) >= t0)) busy.push({ v: id, text: '🔧 ' + (m.note || 'ซ่อมบำรุง') + (m.to ? ' ถึง ' + dmShort(m.to) : '') });
    });
    const busyCars = {}; busy.forEach(function (b) { busyCars[b.v] = 1; }); trips.forEach(function (r) { (r.assignments || []).forEach(function (a) { busyCars[a.vehicleId] = 1; }); });
    const off = Object.keys(ref.vehicles).map(function (id) { return ref.vehicles[id]; }).filter(function (v) { return v.active !== false && v.bookable === false && isOutside(v) && !(v.maint && v.maint.active); });
    const docs = docItems(ref);   // เอกสาร: ทุกคัน

    // รถว่าง = รถใช้งานนอกโรงเรียนที่เปิดให้จอง และวันนี้ไม่มีงาน/ไม่ค้างคืน/ไม่ซ่อม/ไม่ค้างกลับ (นับแบบเดียวกับหน้าเว็บ)
    const fleet = Object.keys(ref.vehicles).filter(function (id) { const v = ref.vehicles[id]; return v.active !== false && v.bookable !== false && isOutside(v); });
    const busyOut = busy.filter(function (b) { return isOutside(ref.vehicles[b.v]); });   // 🚫 รถไม่ว่าง: เฉพาะรถใช้งานนอกโรงเรียน
    const free = fleet.filter(function (id) { return !busyCars[id]; }).length;
    const title = '☀️ งานวันนี้ · ' + TH_SHORT_D[t0.getDay()] + ' ' + dmy(t0), sub = 'มีงาน ' + trips.length + ' งาน · รถว่าง ' + free + '/' + fleet.length + ' คัน';
    const body = [];
    if (!trips.length) body.push(fxT('วันนี้ไม่มีงาน', { color: FX.muted }));
    trips.slice(0, LINE_CONFIG.MAX_ROWS).forEach(function (r, i) {
      const as = r.assignments || [], rq = r.requester || {};
      const right = [fxT(destText(r), { weight: 'bold' })];
      if (!as.length) right.push(fxT('⚠ ยังไม่จัดรถ' + (r.status === 'pending' ? ' (รอตรวจสอบ)' : ''), { size: 'xs', color: FX.warn, weight: 'bold' }));
      as.forEach(function (a) { right.push(fxT('🚐 ' + carText(ref, a.vehicleId) + ' · ' + (a.driverId ? shortName(dName(ref, a.driverId)) : '⚠ ยังไม่ระบุคนขับ'), { size: 'xs', color: a.driverId ? FX.ink : FX.warn })); });
      right.push(fxT('👤 ' + (rq.name || '-') + (rq.dept ? ' (' + shortDept(rq.dept) + ')' : '') + ' · ' + pax(r) + ' คน', { size: 'xs', color: FX.muted }));
      body.push(fxRow(i, [fxT(tm(r.startAt), { weight: 'bold' }), fxT(sameDay(r.startAt, r.endAt) ? tm(r.endAt) : 'ถึง ' + dmShort(r.endAt), { size: 'xs', color: FX.muted })], right));
    });
    if (trips.length > LINE_CONFIG.MAX_ROWS) body.push(fxT('… และอีก ' + (trips.length - LINE_CONFIG.MAX_ROWS) + ' งาน (ดูในเว็บ)', { size: 'xs', color: FX.muted, margin: 'md' }));
    // ✅ รถว่าง: ชื่อรถ · ทะเบียน
    body.push(fxSep(), fxHead('✅ รถว่าง ' + free + ' คัน'));
    if (!free) body.push(fxT('ไม่มีรถว่าง', { size: 'xs', color: FX.warn }));
    fleet.filter(function (id) { return !busyCars[id]; }).forEach(function (id) { const v = ref.vehicles[id]; body.push(fxPair(v.name, plateOf(v) || '-')); });
    if (busyOut.length || off.length) {
      body.push(fxSep(), fxHead('🚫 รถไม่ว่าง'));
      busyOut.forEach(function (b) { body.push(fxPair(carText(ref, b.v), b.text, b.bad)); });
      if (off.length) body.push(fxPair('งดให้บริการ', off.map(function (v) { return v.name + (plateOf(v) ? ' (' + plateOf(v) + ')' : ''); }).join(', ')));
    }
    if (docs.length) {
      body.push(fxSep(), fxHead('📄 เอกสารใกล้หมดอายุ'));
      docs.forEach(function (x) { body.push(fxPair(x.who, x.label + (x.days < 0 ? ' หมดแล้ว ' + (-x.days) + ' วัน' : ' อีก ' + x.days + ' วัน'), x.days < 0)); });
    }
    if (lineFlex(title + '\n' + sub, fxBubble(FX.navy, title, sub, body, quotaText(true))) && !force) p.setProperty('LINE_MORNING_DATE', todayKey());
  });
}

// ───────── 📋 สรุปคำขอใหม่ (หลังเวลาปิดรับจอง) ─────────
function lineNoon(force) {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('LINE_GROUP_ID')) return;
  withLock(function () {
    if (!force && p.getProperty('LINE_NOON_DATE') === todayKey()) return;
    const since = p.getProperty('LINE_LAST_NEW') || new Date(Date.now() - 864e5).toISOString();
    const all = fsQuery('requests', 'createdAt', 'GREATER_THAN', since);
    const news = all.filter(function (r) { return kindOf(r) === 'req'; }).sort(byStart);
    const pend = fsQuery('requests', 'status', 'EQUAL', 'pending').filter(function (r) { return !r.imported; }).length;
    const finish = function () { if (!force) { p.setProperty('LINE_NOON_DATE', todayKey()); if (all.length) p.setProperty('LINE_LAST_NEW', maxCreated(all)); } };
    if (!news.length) return finish();   // ไม่มีคำขอใหม่ = ไม่ส่ง (ประหยัดโควตา)
    const cats = catNames();
    const title = '📋 คำขอใหม่ ' + news.length + ' รายการ', sub = 'รอตรวจสอบทั้งหมด ' + pend + ' รายการ';
    const body = [];
    news.slice(0, LINE_CONFIG.MAX_ROWS).forEach(function (r, i) {
      const rq = r.requester || {};
      const who = r.order ? (r.order.byName || rq.name || '-') : (rq.name || '-') + (rq.dept ? ' (' + shortDept(rq.dept) + ')' : '');
      const cat = r.order ? '⭐ คำสั่ง ผอ.' : r.category ? (r.category === 'other' ? (r.categoryOther || 'อื่น ๆ') : (cats[r.category] || '')) : '';
      const right = [fxT(destText(r), { weight: 'bold' }), fxT('👤 ' + who + ' · ' + pax(r) + ' คน', { size: 'xs', color: FX.ink }),
        fxT([sameDay(r.startAt, r.endAt) ? 'กลับ ' + tm(r.endAt) : 'ถึง ' + dmShort(r.endAt) + ' ' + tm(r.endAt), cat, r.id].filter(String).join(' · '), { size: 'xxs', color: r.order ? FX.warn : FX.muted })];
      body.push(fxRow(i, [fxT(TH_SHORT_D[dayOf(r.startAt)] + ' ' + dmShort(r.startAt), { size: 'xs', weight: 'bold' }), fxT(tm(r.startAt), { size: 'xs', color: FX.muted })], right, '72px'));
    });
    if (news.length > LINE_CONFIG.MAX_ROWS) body.push(fxT('… และอีก ' + (news.length - LINE_CONFIG.MAX_ROWS) + ' รายการ (ดูในเว็บ)', { size: 'xs', color: FX.muted, margin: 'md' }));
    if (lineFlex(title + ' · ' + sub, fxBubble(FX.blue, title, sub, body))) finish();
  });
}

// ───────── ส่วนประกอบการ์ด Flex ─────────
function fxT(text, o) { return Object.assign({ type: 'text', text: String(text === null || text === undefined || text === '' ? '-' : text), size: 'sm', color: FX.ink, wrap: true }, o || {}); }
function fxV(contents, o) { return Object.assign({ type: 'box', layout: 'vertical', contents: contents }, o || {}); }
function fxH(contents, o) { return Object.assign({ type: 'box', layout: 'horizontal', contents: contents }, o || {}); }
function fxSep() { return { type: 'separator', margin: 'lg', color: FX.line }; }
function fxHead(t) { return fxT(t, { weight: 'bold', size: 'sm', color: FX.muted, margin: 'lg' }); }
// แถวงาน: คอลัมน์ซ้าย (เวลา/วันที่) กว้างคงที่ · ขวา (รายละเอียด)
function fxRow(i, left, right, w) {
  return fxH([fxV(left, { width: w || '52px', flex: 0 }), fxV(right, { spacing: 'xs' })], { spacing: 'md', margin: i ? 'lg' : 'none' });
}
// แถวคู่: ชื่อรถ/คน (ตัวหนา) · รายละเอียด
function fxPair(a, b, bad) { return fxH([fxT(a, { size: 'xs', weight: 'bold', flex: 2 }), fxT(b, { size: 'xs', color: bad ? FX.bad : FX.muted, flex: 3 })], { spacing: 'md', margin: 'sm' }); }
function fxKV(k, v, big) { return fxH([fxT(k, { size: 'sm', color: FX.muted, flex: 0 }), fxT(v, { size: big ? 'md' : 'sm', weight: big ? 'bold' : 'regular', align: 'end' })], { spacing: 'lg', margin: 'sm' }); }
function fxBubble(color, title, sub, body, foot) {
  const b = {
    type: 'bubble', size: 'giga',
    header: fxV([fxT(title, { color: '#ffffff', weight: 'bold', size: 'md' })].concat(sub ? [fxT(sub, { color: FX.sub, size: 'xs' })] : []), { backgroundColor: color, paddingAll: '14px', spacing: 'xs' }),
    body: fxV(body.length ? body : [fxT('-')], { paddingAll: '14px', spacing: 'none' })
  };
  if (foot) b.footer = fxV([fxT(foot, { size: 'xxs', color: FX.muted })], { paddingAll: '10px', paddingStart: '14px' });
  return b;
}

// ───────── ข้อมูลอ้างอิง ─────────
function refData() {
  const toMap = function (arr) { const o = {}; arr.forEach(function (x) { o[x.id] = x; }); return o; };
  return { vehicles: toMap(fsList('vehicles')), drivers: toMap(fsList('drivers')), vprivate: toMap(fsList('vehiclePrivate')) };
}
function catNames() {
  const s = fsGet('config/settings') || {}, o = {};
  Object.keys(CAT_NAMES).forEach(function (k) { o[k] = CAT_NAMES[k]; });
  (s.categories || []).forEach(function (c) { if (c && c.id) o[c.id] = c.name; });
  return o;
}
function docItems(ref) {
  const out = [], today = new Date(Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'00:00:00XXX"));
  const left = function (d) { return Math.ceil((new Date(d + 'T00:00:00+07:00') - today) / 864e5); };
  Object.keys(ref.vehicles).forEach(function (id) {
    const v = ref.vehicles[id], p = ref.vprivate[id] || {};
    if (v.active === false) return;
    [['พ.ร.บ.', p.actExpiry], ['ภาษีรถ', p.taxExpiry], ['ประกันภัย', (p.insurance || {}).expiry]].forEach(function (x) { if (x[1] && left(x[1]) <= LINE_CONFIG.DOC_DAYS) out.push({ who: carText(ref, id), label: x[0], exp: x[1], days: left(x[1]) }); });
  });
  Object.keys(ref.drivers).forEach(function (id) { const d = ref.drivers[id]; if (d.active !== false && d.licenseExpiry && left(d.licenseExpiry) <= LINE_CONFIG.DOC_DAYS) out.push({ who: shortName(d.name), label: 'ใบขับขี่', exp: d.licenseExpiry, days: left(d.licenseExpiry) }); });
  return out.sort(function (a, b) { return a.days - b.days; });
}

// ───────── กันส่งซ้ำ ─────────
function withLock(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return false;
  try { return fn(); } finally { lock.releaseLock(); }
}
function sentList() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('LINE_SENT') || '[]'); } catch (e) { return []; } }
function wasSent(k, id) { return sentList().indexOf(k + ':' + id) >= 0; }
function markSent(keys) {
  if (!keys.length) return;
  PropertiesService.getScriptProperties().setProperty('LINE_SENT', JSON.stringify(sentList().concat(keys).slice(-300)));
}
function hourNow() { return Number(Utilities.formatDate(new Date(), TZ, 'H')); }
function minNow() { return hourNow() * 60 + Number(Utilities.formatDate(new Date(), TZ, 'm')); }
// เวลาส่งสรุปคำขอใหม่ (นาทีของวัน) = เวลาปิดรับจองในหน้าตั้งค่า + NEW_AFTER_MIN
function newSummaryMin() {
  const m = String((fsGet('config/settings') || {}).bookCutoff || '16:20').match(/^(\d{1,2}):(\d{2})/);
  return (m ? Number(m[1]) * 60 + Number(m[2]) : 16 * 60 + 20) + LINE_CONFIG.NEW_AFTER_MIN;
}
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
// msg = ข้อความธรรมดา (string) หรือ message object (เช่น การ์ด Flex)
function linePush(msg) {
  const to = PropertiesService.getScriptProperties().getProperty('LINE_GROUP_ID');
  if (!to) return false;
  const m = typeof msg === 'string' ? { type: 'text', text: msg.slice(0, 4900) } : msg;
  try { lineApi('post', '/v2/bot/message/push', { to: to, messages: [m] }); return true; }
  catch (e) { Logger.log('ส่ง LINE ไม่สำเร็จ: ' + e.message); return false; }
}
// ส่งการ์ด · alt = ข้อความที่เห็นบนแจ้งเตือนมือถือ · การ์ดมีปัญหา → ส่ง alt เป็นข้อความแทน (งานไม่หลุด)
function lineFlex(alt, bubble) {
  return linePush({ type: 'flex', altText: String(alt).slice(0, 400), contents: bubble }) || linePush(String(alt));
}
function lineReply(token, text) {   // ตอบกลับ (ไม่นับโควตา)
  try { if (token) lineApi('post', '/v2/bot/message/reply', { replyToken: token, messages: [{ type: 'text', text: text }] }); } catch (e) { Logger.log(e.message); }
}
function quotaText(short) {
  try {
    const q = lineApi('get', '/v2/bot/message/quota'), c = lineApi('get', '/v2/bot/message/quota/consumption');
    return '📊 โควตา LINE เดือนนี้ใช้ไป ' + c.totalUsage + (q.type === 'limited' ? '/' + q.value : '') + (short ? '' : ' ข้อความ');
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
function fsQueryBool(col, field, value) {
  const r = ownerFetch(fsBase() + ':runQuery', { structuredQuery: { from: [{ collectionId: col }], where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { booleanValue: !!value } } }, limit: 100 } });
  return (r || []).filter(function (x) { return x.document; }).map(function (x) { return fsDoc(x.document); });
}
function fsQuery(col, field, op, value) {
  const r = ownerFetch(fsBase() + ':runQuery', { structuredQuery: { from: [{ collectionId: col }], where: { fieldFilter: { field: { fieldPath: field }, op: op, value: { stringValue: String(value) } } }, limit: 300 } });
  return (r || []).filter(function (x) { return x.document; }).map(function (x) { return fsDoc(x.document); });
}

// ───────── จัดรูปวันที่ / ข้อความ ─────────
function tm(iso) { return iso ? Utilities.formatDate(new Date(iso), TZ, 'HH:mm').replace(':', '.') : '-'; }   // 07.30
function dmy(d) { const s = Utilities.formatDate(d, TZ, 'd M yyyy').split(' '); return s[0] + ' ' + TH_SHORT_M[Number(s[1]) - 1] + ' ' + String(Number(s[2]) + 543).slice(2); }
function dmShort(iso) { const s = Utilities.formatDate(new Date(iso), TZ, 'd M').split(' '); return s[0] + ' ' + TH_SHORT_M[Number(s[1]) - 1]; }
function dayOf(iso) { return Number(Utilities.formatDate(new Date(iso), TZ, 'u')) % 7; }
function sameDay(a, b) { return Utilities.formatDate(new Date(a), TZ, 'yyyyMMdd') === Utilities.formatDate(new Date(b), TZ, 'yyyyMMdd'); }
function destText(r) { return (r.destinations || []).map(function (d) { return d.name; }).join(' → ') || '-'; }
// รถใช้งานนอกโรงเรียน (ติ๊กในหน้าแก้ไขรถ) · ยังไม่ตั้งค่า = รถตู้/รถบัส/รถ 6 ล้อ — ตรงกับ isOutside ในเว็บ
function isOutside(v) { return !!v && (v.outside === true || (v.outside !== false && ['van', 'bus', 'minibus'].indexOf(v.kind) >= 0)); }
function plateOf(v) { return v && v.plate ? String(v.plate).replace(/\s*(กรุงเทพมหานคร|กรุงเทพ|กทม\.?|ปทุมธานี)$/, '') : ''; }
function carText(ref, id) { const v = ref.vehicles[id] || {}; return (v.name || '-') + (v.plate ? ' (' + plateOf(v) + ')' : ''); }
function dName(ref, id) { return (ref.drivers[id] || {}).name || '-'; }
function shortName(n) { return String(n || '-').replace(/^(นาย|นางสาว|นาง|ครู|ว่าที่ร้อยตรี|ว่าที่ ร\.ต\.)\s*/, '').split(/\s+/)[0]; }
function shortDept(d) { return String(d || '').replace(/^กลุ่มสาระ(การเรียนรู้)?/, '').replace(/^ฝ่ายบริหารงาน/, '').trim(); }
function pax(r) { return (Number(r.teachers) || 0) + (Number(r.students) || 0) + (Number(r.others) || 0); }
function byStart(a, b) { return String(a.startAt).localeCompare(String(b.startAt)); }
function byCreated(a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); }
function maxCreated(rs) { return rs.map(function (r) { return r.createdAt || ''; }).sort().pop(); }
