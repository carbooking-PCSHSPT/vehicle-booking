/**
 * ระบบยานพาหนะ — Apps Script (Web app)
 *  1) upload       รับรูป/PDF จากเว็บ เก็บลง Google Drive ของโรงเรียน แยกโฟลเดอร์ตามประเภท/ปี พ.ศ./เดือน
 *  2) file         ส่งไฟล์กลับไปแสดงบนเว็บ (ตรวจสิทธิ์ทุกครั้ง โฟลเดอร์ไม่แชร์สาธารณะ)
 *  3) setpassword  แอดมินตั้งรหัสผ่านใหม่ให้บัญชีชื่อผู้ใช้ (username) ผ่าน Identity Toolkit
 *  4) สำรองข้อมูล   backupNow() ทุกคืนตี 2 → ระบบยานพาหนะ - ไฟล์/สำรองข้อมูล/<ปี>/<เดือน>/สำรองข้อมูล_<วันเวลา>.json
 *                  ตั้งเวลาครั้งเดียวด้วย installBackupTrigger() · กู้คืนด้วย restoreBackup() (ดู README ขั้นตอนที่ 11)
 *
 * โครงสร้างใน Drive:
 *   ระบบยานพาหนะ - ไฟล์/
 *     บันทึกข้อความขอใช้รถ/2569/11 พฤศจิกายน/VR-2569-0012_บันทึกข้อความ_20261107-093012.pdf
 *     ใบเสร็จค่าน้ำมันและค่าใช้จ่าย/2569/11 พฤศจิกายน/VR-2569-0012_ค่าน้ำมัน_20261108-171544.jpg
 *     ใบเสร็จค่าซ่อมรถ/ · เอกสารรถ/ · รูปรถ/ · รูปคนขับ/ · รูปคณะทำงาน/
 *
 * ทุกคำขอต้องแนบ ID token ของผู้ที่เข้าสู่ระบบแล้ว
 * ติดตั้ง: ดู README-ติดตั้ง.md ขั้นตอนที่ 4
 *  5) แจ้งเตือนกลุ่ม LINE  อยู่ในไฟล์ Line.gs (ดู README ขั้นตอนที่ 12)
 */
const CONFIG = {
  DOMAINS: ['pcshspt.ac.th'],                 // ต้องตรงกับ config.js
  USERNAME_DOMAIN: 'vehicle.pcshspt.local',   // ต้องตรงกับ config.js
  FIREBASE_API_KEY: 'AIzaSyC9NrI4yb5ecaI2L6n98SpGvP1nREt1HmQ',
  FIREBASE_PROJECT: 'carbooking-ae9d8',
  // ที่เก็บไฟล์: ใส่ ID โฟลเดอร์ใน "ไดรฟ์ที่แชร์ (Shared drive)" ของโรงเรียน (แนะนำ — ไฟล์เป็นของโรงเรียน ไม่หายเมื่อบุคลากรย้าย)
  // ID คือส่วนท้ายของลิงก์โฟลเดอร์ https://drive.google.com/drive/folders/<ID>
  // เว้นว่าง = สร้างโฟลเดอร์ ROOT_FOLDER_NAME ใน "ไดรฟ์ของฉัน" ของบัญชีที่ Deploy สคริปต์
  ROOT_FOLDER_ID: '1htp9wDTNf6m7zY4T01leHnOdOoz_BgEM',   // ไดรฟ์ที่แชร์ "งานยานพาหนะ" › ระบบยานพาหนะ - ไฟล์
  ROOT_FOLDER_NAME: 'ระบบยานพาหนะ - ไฟล์',
  MAX_BYTES: 8 * 1024 * 1024                  // ไฟล์ละไม่เกิน 8 MB (เว็บย่อรูปให้ก่อนส่งอยู่แล้ว)
};
const TZ = 'Asia/Bangkok';
// ประเภทไฟล์ (เว็บส่ง kind มา) → ชื่อโฟลเดอร์ใน Drive
const KINDS = {
  memo: 'บันทึกข้อความขอใช้รถ',
  receipt: 'ใบเสร็จค่าน้ำมันและค่าใช้จ่าย',
  repair: 'ใบเสร็จค่าซ่อมรถ',
  vdoc: 'เอกสารรถ',
  vehicle: 'รูปรถ',
  driver: 'รูปคนขับ',
  committee: 'รูปคณะทำงาน',
  feedback: 'แจ้งปัญหาการใช้งาน'
};
const OTHER_KIND = 'อื่น ๆ';
const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

function doGet() {
  return json({ ok: true, service: 'pcshs-vehicle', version: '2026-11-14', features: ['upload', 'file', 'thumb', 'setpassword', 'kinds', 'backup', 'line'], time: new Date().toISOString() });
}

function doPost(e) {
  let body;
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return json({ ok: false, error: 'รูปแบบคำขอไม่ถูกต้อง' }); }
  // Webhook จาก LINE (ผูกกลุ่มแจ้งเตือน) — ดู Line.gs
  if (body.events && typeof lineWebhook === 'function') { try { return lineWebhook(body); } catch (err) { return json({ ok: true }); } }
  try {
    const user = verifyUser(body.idToken);
    if (body.action === 'upload') return json({ ok: true, id: saveFile(body, user) });
    if (body.action === 'file' || body.action === 'image') return json(Object.assign({ ok: true }, readFile(body.id)));
    if (body.action === 'thumb') return json(Object.assign({ ok: true }, readThumb(body.id)));
    if (body.action === 'setpassword') return json({ ok: true, done: setPassword(body, user) });
    if (body.action === 'line') return json({ ok: true, sent: typeof lineNotifyNow === 'function' ? lineNotifyNow(body.id) : false });   // แจ้งกลุ่ม LINE ทันที (Line.gs)
    return json({ ok: false, error: 'ไม่รู้จักคำสั่งนี้' });
  } catch (err) {
    return json({ ok: false, error: String(err && err.message || err) });
  }
}
function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// ───────── ตรวจผู้ใช้จาก Firebase ID token ─────────
function verifyUser(idToken) {
  if (!idToken) throw new Error('กรุณาเข้าสู่ระบบก่อน');
  if (/ใส่/.test(CONFIG.FIREBASE_API_KEY + CONFIG.FIREBASE_PROJECT)) throw new Error('ยังไม่ได้ตั้งค่า FIREBASE_API_KEY / FIREBASE_PROJECT ใน Apps Script (Code.gs)');
  const cache = CacheService.getScriptCache();
  const key = 'tok_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken)).slice(0, 40);
  const hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  const res = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + CONFIG.FIREBASE_API_KEY, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error('บัตรผ่านหมดอายุ กรุณาเข้าสู่ระบบใหม่');
  const u = (JSON.parse(res.getContentText()).users || [])[0] || {};
  const email = String(u.email || '').toLowerCase();
  const school = u.emailVerified && CONFIG.DOMAINS.some(function (d) { return email.endsWith('@' + d); });
  const profile = readDoc('users/' + encodeURIComponent(email), idToken);
  if (!school && !(profile && profile.active === true)) throw new Error('บัญชีนี้ยังไม่ได้รับอนุญาตให้ใช้งาน');
  if (profile && profile.active === false) throw new Error('บัญชีนี้ถูกปิดการใช้งาน');
  const user = { email: email, roles: (profile && profile.roles) || [] };
  cache.put(key, JSON.stringify(user), 300);
  return user;
}
function isAdmin(user) { return user.roles.indexOf('admin') >= 0 || user.roles.indexOf('superadmin') >= 0; }

// ───────── ไฟล์ใน Google Drive ─────────
function saveFile(body, user) {
  const mime = String(body.mime || '');
  if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(mime)) throw new Error('รับเฉพาะไฟล์รูปภาพ (JPG, PNG, WEBP) หรือ PDF');
  const bytes = Utilities.base64Decode(String(body.data || ''));
  if (!bytes.length || bytes.length > CONFIG.MAX_BYTES) throw new Error('ขนาดไฟล์ไม่ถูกต้อง (ไม่เกิน 8 MB)');
  const now = new Date();
  const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/jpeg' ? 'jpg' : mime.split('/')[1];
  const ref = safeName(body.ref), label = safeName(body.label), n = Math.floor(Number(body.n) || 0);
  // ชื่อไฟล์: <เลขคำขอ/ชื่อรถ>_<รายการ>_<วันเวลา>[-ลำดับ] เช่น VR-2569-0012_ค่าน้ำมัน_20261108-171544.jpg
  const name = [ref || user.email.split('@')[0], label, Utilities.formatDate(now, TZ, 'yyyyMMdd-HHmmss')].filter(String).join('_')
    + (n > 1 ? '-' + n : '') + '.' + ext;
  const file = kindFolder(KINDS[body.kind] || OTHER_KIND, now).createFile(Utilities.newBlob(bytes, mime, name));
  file.setDescription(['อัปโหลดโดย ' + user.email, ref ? 'อ้างอิง ' + ref : '', Utilities.formatDate(now, TZ, 'dd/MM/yyyy HH:mm')].filter(String).join(' · '));
  return file.getId() + (ext === 'pdf' ? '#pdf' : '');
}
// เก็บเฉพาะตัวอักษรไทย/อังกฤษ/ตัวเลข/ช่องว่าง . - (กันชื่อไฟล์แปลก ๆ)
function safeName(s) { return String(s || '').replace(/[^\w\u0E00-\u0E7F .\-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); }
function readFile(id) {
  id = String(id || '').replace(/#pdf$/, '');
  if (!/^[\w-]{10,}$/.test(id)) throw new Error('ไม่พบไฟล์');
  let file;
  try { file = DriveApp.getFileById(id); } catch (e) { throw new Error('ไม่พบไฟล์ (อาจถูกลบออกจาก Drive)'); }
  // ส่งกลับเฉพาะรูป/PDF ที่ผู้ใช้อัปโหลด — ไฟล์สำรองข้อมูล (.json) เปิดผ่านเว็บไม่ได้
  if (file.isTrashed() || !isOursCached(file, id) || !/^(image\/|application\/pdf)/.test(file.getMimeType())) throw new Error('ไม่พบไฟล์');
  const blob = file.getBlob();
  return { mime: blob.getContentType(), data: Utilities.base64Encode(blob.getBytes()) };
}
// รูปย่อ (~220px) สำหรับรูปเล็กบนเว็บ (รูปโปรไฟล์ รูปย่อใบเสร็จ) — เล็กกว่ารูปเต็มหลายเท่า โหลดเร็ว
// จำไว้ใน CacheService 6 ชั่วโมง → คนถัดไปที่เปิดได้รูปทันที · ไม่มีรูปย่อ (ไฟล์เพิ่งอัปโหลด) = ส่งรูปเต็มแทน
function readThumb(id) {
  id = String(id || '').replace(/#pdf$/, '');
  if (!/^[\w-]{10,}$/.test(id)) throw new Error('ไม่พบไฟล์');
  const cache = CacheService.getScriptCache(), key = 'th_' + id;
  const hit = cache.get(key);
  if (hit) return { mime: cache.get(key + '_m') || 'image/jpeg', data: hit, thumb: true };
  let file;
  try { file = DriveApp.getFileById(id); } catch (e) { throw new Error('ไม่พบไฟล์ (อาจถูกลบออกจาก Drive)'); }
  if (file.isTrashed() || !isOursCached(file, id) || !/^image\//.test(file.getMimeType())) throw new Error('ไม่พบไฟล์');
  let blob = null;
  try { blob = file.getThumbnail(); } catch (e) { blob = null; }
  if (!blob || !blob.getBytes().length) return readFile(id);
  const mime = blob.getContentType() || 'image/png', data = Utilities.base64Encode(blob.getBytes());
  if (data.length < 95000) { cache.put(key, data, 21600); cache.put(key + '_m', mime, 21600); }   // CacheService เก็บได้ค่าละไม่เกิน 100KB
  return { mime: mime, data: data, thumb: true };
}
// จำผลตรวจ "ไฟล์อยู่ในโฟลเดอร์ของระบบ" ไว้ 6 ชั่วโมง (ไม่ต้องไล่ตรวจโฟลเดอร์แม่ใน Drive ซ้ำทุกครั้ง)
function isOursCached(file, id) {
  const cache = CacheService.getScriptCache(), key = 'ours_' + id;
  if (cache.get(key)) return true;
  const ok = isOurs(file);
  if (ok) cache.put(key, '1', 21600);
  return ok;
}
// ไฟล์ต้องอยู่ใต้โฟลเดอร์หลักของระบบ (ประเภท/ปี/เดือน = 3 ชั้น · ไฟล์รุ่นเก่า ปี/เดือน = 2 ชั้น)
function isOurs(file) {
  const rootId = rootFolder().getId();
  let parents = file.getParents();
  for (let depth = 0; depth < 5 && parents.hasNext(); depth++) {
    const p = parents.next();
    if (p.getId() === rootId) return true;
    parents = p.getParents();
  }
  return false;
}
function rootFolder() {
  if (CONFIG.ROOT_FOLDER_ID) {
    try { return DriveApp.getFolderById(CONFIG.ROOT_FOLDER_ID); }
    catch (e) { throw new Error('เปิดโฟลเดอร์เก็บไฟล์ไม่ได้ ตรวจ ROOT_FOLDER_ID และสิทธิ์ของบัญชีที่ Deploy (ต้องเป็นผู้จัดการเนื้อหาของไดรฟ์ที่แชร์)'); }
  }
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('ROOT_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* ถูกลบ สร้างใหม่ */ } }
  const folder = DriveApp.createFolder(CONFIG.ROOT_FOLDER_NAME);
  props.setProperty('ROOT_FOLDER_ID', folder.getId());
  return folder;
}
function childFolder(parent, name) { const it = parent.getFoldersByName(name); return it.hasNext() ? it.next() : parent.createFolder(name); }
// <โฟลเดอร์หลัก>/<ประเภท>/<ปี พ.ศ.>/<MM ชื่อเดือน> — ล็อกกันสร้างโฟลเดอร์ซ้ำเมื่ออัปโหลดพร้อมกันหลายไฟล์
function kindFolder(kindName, d) {
  const y = Number(Utilities.formatDate(d, TZ, 'yyyy')) + 543;
  const m = Number(Utilities.formatDate(d, TZ, 'M'));
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try { return childFolder(childFolder(childFolder(rootFolder(), kindName), String(y)), ('0' + m).slice(-2) + ' ' + TH_MONTHS[m - 1]); }
  finally { lock.releaseLock(); }
}

// ───────── ตั้งรหัสผ่านใหม่ให้บัญชีชื่อผู้ใช้ (เฉพาะแอดมิน) ─────────
// ใช้สิทธิ์ของเจ้าของสคริปต์ (ต้องเป็นเจ้าของโปรเจกต์ Firebase) เรียก Identity Toolkit แบบผู้ดูแล
function setPassword(body, user) {
  if (!isAdmin(user)) throw new Error('เฉพาะแอดมินเท่านั้น');
  const email = String(body.email || '').toLowerCase();
  const password = String(body.password || '');
  if (!email.endsWith('@' + CONFIG.USERNAME_DOMAIN)) throw new Error('ตั้งรหัสผ่านได้เฉพาะบัญชีชื่อผู้ใช้ (username)');
  if (password.length < 6) throw new Error('รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร');
  const base = 'https://identitytoolkit.googleapis.com/v1/projects/' + CONFIG.FIREBASE_PROJECT;
  const opt = function (payload) {
    return { method: 'post', contentType: 'application/json', payload: JSON.stringify(payload), muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': CONFIG.FIREBASE_PROJECT } };
  };
  const look = UrlFetchApp.fetch(base + '/accounts:lookup', opt({ email: [email] }));
  if (look.getResponseCode() !== 200) throw new Error('ค้นหาบัญชีไม่สำเร็จ: ' + look.getContentText().slice(0, 200));
  const found = (JSON.parse(look.getContentText()).users || [])[0];
  if (!found) throw new Error('ไม่พบบัญชีนี้ในระบบเข้าสู่ระบบ');
  const upd = UrlFetchApp.fetch(base + '/accounts:update', opt({ localId: found.localId, password: password }));
  if (upd.getResponseCode() !== 200) throw new Error('ตั้งรหัสผ่านไม่สำเร็จ: ' + upd.getContentText().slice(0, 200));
  return true;
}

// ───────── อ่านเอกสาร Firestore ด้วยสิทธิ์ของผู้ใช้เอง ─────────
function readDoc(path, idToken) {
  const url = 'https://firestore.googleapis.com/v1/projects/' + CONFIG.FIREBASE_PROJECT + '/databases/(default)/documents/' + path;
  const res = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + idToken }, muteHttpExceptions: true });
  return res.getResponseCode() === 200 ? fromFirestore(JSON.parse(res.getContentText()).fields || {}) : null;
}
function fromFirestore(fields) { const out = {}; Object.keys(fields).forEach(function (k) { out[k] = fsValue(fields[k]); }); return out; }
function fsValue(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fsValue);
  if ('mapValue' in v) return fromFirestore(v.mapValue.fields || {});
  return null;
}

// ───────── สำรองข้อมูล Firestore → Google Drive ─────────
// ใช้สิทธิ์เจ้าของสคริปต์ (เจ้าของโปรเจกต์ Firebase) อ่านทุก collection แล้วบันทึกเป็นไฟล์ JSON ไฟล์เดียว
// เก็บค่าแบบ Firestore ดั้งเดิม (fields) เพื่อกู้คืนได้ตรงชนิดข้อมูล
const BACKUP = {
  FOLDER: 'สำรองข้อมูล',
  KEEP_DAYS: 60,        // ลบไฟล์สำรองที่เก่ากว่า 60 วัน — ยกเว้นไฟล์ของวันที่ 1 ทุกเดือน (เก็บไว้ตลอด)
  HOUR: 2               // เวลาสำรองอัตโนมัติ (ตี 2 เวลาไทย)
};
// กู้คืน: ใส่ ID ไฟล์สำรอง และพิมพ์ CONFIRM ให้ตรง แล้ว Run restoreBackup — เสร็จแล้วล้างค่ากลับเป็นว่าง
const RESTORE = { FILE_ID: '', CONFIRM: '' };   // CONFIRM ต้องเป็น 'ยืนยันกู้คืน'

function fsBase() { return 'https://firestore.googleapis.com/v1/projects/' + CONFIG.FIREBASE_PROJECT + '/databases/(default)/documents'; }
function ownerFetch(url, payload) {
  const opt = { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': CONFIG.FIREBASE_PROJECT } };
  if (payload) { opt.method = 'post'; opt.contentType = 'application/json'; opt.payload = JSON.stringify(payload); }
  const res = UrlFetchApp.fetch(url, opt);
  if (res.getResponseCode() !== 200) throw new Error('Firestore ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 300));
  return JSON.parse(res.getContentText() || '{}');
}

function backupNow() {
  const started = new Date();
  const ids = ownerFetch(fsBase() + ':listCollectionIds', { pageSize: 100 }).collectionIds || [];
  const data = { app: 'pcshs-vehicle', format: 'firestore-rest-v1', project: CONFIG.FIREBASE_PROJECT, createdAt: started.toISOString(), counts: {}, collections: {} };
  ids.forEach(function (col) {
    const docs = [];
    let token = '';
    do {
      const r = ownerFetch(fsBase() + '/' + encodeURIComponent(col) + '?pageSize=300' + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
      (r.documents || []).forEach(function (d) { docs.push({ id: decodeURIComponent(d.name.split('/').pop()), fields: d.fields || {}, updateTime: d.updateTime }); });
      token = r.nextPageToken || '';
    } while (token);
    data.collections[col] = docs;
    data.counts[col] = docs.length;
  });
  const name = 'สำรองข้อมูล_' + Utilities.formatDate(started, TZ, 'yyyyMMdd-HHmm') + '.json';
  const file = kindFolder(BACKUP.FOLDER, started).createFile(Utilities.newBlob(JSON.stringify(data), 'application/json', name));
  file.setDescription('สำรองข้อมูลระบบยานพาหนะ · ' + Object.keys(data.counts).map(function (k) { return k + ' ' + data.counts[k]; }).join(' · '));
  const removed = pruneBackups();
  Logger.log('สำรองข้อมูลแล้ว: ' + name + ' → ' + file.getUrl());
  Logger.log('จำนวนเอกสาร: ' + JSON.stringify(data.counts) + (removed ? ' · ลบไฟล์สำรองเก่า ' + removed + ' ไฟล์' : ''));
  return file;
}

// ลบไฟล์สำรองที่เก่ากว่า KEEP_DAYS วัน (ไฟล์ของวันที่ 1 ของเดือนเก็บไว้เสมอ) — ย้ายไปถังขยะ กู้คืนได้ 30 วัน
function pruneBackups() {
  const it = rootFolder().getFoldersByName(BACKUP.FOLDER);
  if (!it.hasNext()) return 0;
  const cutoff = Date.now() - BACKUP.KEEP_DAYS * 864e5;
  let removed = 0;
  const walk = function (folder) {
    const files = folder.getFiles();
    while (files.hasNext()) {
      const f = files.next(), m = f.getName().match(/^สำรองข้อมูล_(\d{4})(\d{2})(\d{2})-/);
      if (!m || m[3] === '01' || f.getDateCreated().getTime() >= cutoff) continue;
      f.setTrashed(true); removed++;
    }
    const subs = folder.getFolders();
    while (subs.hasNext()) walk(subs.next());
  };
  walk(it.next());
  return removed;
}

// Run ครั้งเดียว: ตั้งเวลาสำรองอัตโนมัติทุกวัน (Run ซ้ำได้ ไม่สร้างซ้อน)
function installBackupTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'backupNow') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('backupNow').timeBased().everyDays(1).atHour(BACKUP.HOUR).inTimezone(TZ).create();
  Logger.log('ตั้งเวลาสำรองข้อมูลอัตโนมัติแล้ว: ทุกวัน ประมาณ ' + BACKUP.HOUR + ':00–' + (BACKUP.HOUR + 1) + ':00 น. (ถ้าสำรองไม่สำเร็จ Google จะส่งอีเมลแจ้งเจ้าของสคริปต์)');
}

// กู้คืนจากไฟล์สำรอง: เขียนทับเอกสารทุกตัวในไฟล์กลับเข้า Firestore
// - เอกสารที่สร้างหลังวันสำรอง (ไม่มีในไฟล์) จะไม่ถูกลบ
// - ก่อนกู้คืน ระบบสำรองข้อมูลปัจจุบันไว้ให้อัตโนมัติ 1 ไฟล์ (ย้อนกลับได้)
function restoreBackup() {
  if (!RESTORE.FILE_ID || RESTORE.CONFIRM !== 'ยืนยันกู้คืน') throw new Error('ใส่ RESTORE.FILE_ID และพิมพ์ RESTORE.CONFIRM = \'ยืนยันกู้คืน\' ก่อน แล้วค่อย Run');
  const data = JSON.parse(DriveApp.getFileById(RESTORE.FILE_ID).getBlob().getDataAsString());
  if (data.format !== 'firestore-rest-v1' || data.project !== CONFIG.FIREBASE_PROJECT) throw new Error('ไฟล์นี้ไม่ใช่ไฟล์สำรองของโปรเจกต์ ' + CONFIG.FIREBASE_PROJECT);
  const safety = backupNow();
  Logger.log('สำรองข้อมูลปัจจุบันไว้ก่อนกู้คืน: ' + safety.getName());
  const prefix = 'projects/' + CONFIG.FIREBASE_PROJECT + '/databases/(default)/documents/';
  const writes = [];
  Object.keys(data.collections).forEach(function (col) {
    data.collections[col].forEach(function (d) { writes.push({ update: { name: prefix + col + '/' + d.id, fields: d.fields } }); });
  });
  for (let i = 0; i < writes.length; i += 400) ownerFetch(fsBase() + ':commit', { writes: writes.slice(i, i + 400) });
  Logger.log('กู้คืนแล้ว ' + writes.length + ' เอกสาร จากไฟล์สำรองวันที่ ' + data.createdAt + ' — อย่าลืมล้าง RESTORE.FILE_ID / CONFIRM กลับเป็นว่าง');
}

// ทดสอบสิทธิ์ครั้งแรก: กด Run ฟังก์ชันนี้ในหน้า Apps Script เพื่ออนุญาตการเข้าถึง Drive/เครือข่าย
// และสร้างโฟลเดอร์ประเภทไฟล์ไว้ล่วงหน้า (เจ้าหน้าที่เปิดดูใน Drive ได้ทันที)
function authorize() {
  const root = rootFolder();
  Object.keys(KINDS).forEach(function (k) { childFolder(root, KINDS[k]); });
  UrlFetchApp.fetch('https://www.google.com');
  Logger.log('พร้อมใช้งาน: ' + root.getName() + ' → ' + root.getUrl());
}
