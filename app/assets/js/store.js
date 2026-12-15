/* ═══════════════════════════════════════════════════════════
   Store — ชั้นข้อมูลของระบบยานพาหนะ
   ทำงานได้ 2 แบบ (หน้าเว็บเรียกใช้เหมือนกันทุกอย่าง):
   1) โหมดทดลอง (LOCAL): เก็บข้อมูลใน localStorage ของเบราว์เซอร์ พร้อมข้อมูลตัวอย่าง
   2) โหมดจริง: Firebase Auth + Firestore (เรียลไทม์) + Apps Script (เก็บไฟล์ใน Google Drive)
   ═══════════════════════════════════════════════════════════ */
const Store = (() => {
  'use strict';
  const CFG = window.APP_CONFIG || {};
  const QP = new URLSearchParams(location.search);
  const LOCAL = !(CFG.firebase && CFG.firebase.apiKey) || location.protocol === 'file:' || QP.has('local');
  const DOMAINS = (CFG.domains || ['pcshspt.ac.th']).map(s => s.toLowerCase());
  const UDOMAIN = CFG.usernameDomain || 'vehicle.pcshspt.local';
  const BOOT = (CFG.bootstrapAdmins || []).map(s => s.toLowerCase());
  const KEY = 'pcs-vehicle-db-v1';
  const DAY = 864e5, HOUR = 36e5;
  // คำขอ/ผลประเมินที่จบก่อนวันนี้ (~13 เดือน) = ข้อมูลย้อนหลัง โหลดเมื่อจำเป็นเท่านั้น (ครอบคลุมช่วง ปีงบ/ปีการศึกษา/12 เดือน ในหน้าสถิติ)
  const HISTORY_DAYS = 400;
  const historyCutoff = () => new Date(Date.now() - HISTORY_DAYS * DAY);

  const uid = (p = '') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const nowISO = () => new Date().toISOString();
  const clone = o => JSON.parse(JSON.stringify(o));
  const beYear = d => new Date(d).getFullYear() + 543;
  // ชื่อผู้ใช้ที่เป็นเบอร์โทร (คนขับ) พิมพ์แบบมีขีด/เว้นวรรคก็ได้ — ตัดเหลือตัวเลขล้วน เช่น 081-448-5831 → 0814485831
  const normUser = u => { const s = String(u || '').trim().toLowerCase(); return /^[\d\s-]+$/.test(s) ? s.replace(/\D/g, '') : s; };
  const emailOf = username => `${normUser(username)}@${UDOMAIN}`;
  const isUsernameEmail = e => String(e || '').endsWith('@' + UDOMAIN);
  const usernameOf = e => isUsernameEmail(e) ? e.split('@')[0] : '';

  // ───────── ค่าคงที่ของระบบ ─────────
  const ROLES = {
    teacher: 'ครู/บุคลากร', driver: 'พนักงานขับรถ', admin: 'แอดมิน', executive: 'ผู้บริหาร', superadmin: 'ผู้ดูแลระบบสูงสุด'
  };
  const STATUS = {
    pending:   { label: 'รอตรวจสอบ', tone: 'wait' },
    revise:    { label: 'ส่งกลับให้แก้ไข', tone: 'warn' },
    approved:  { label: 'อนุมัติแล้ว', tone: 'ok' },
    ontrip:    { label: 'กำลังเดินทาง', tone: 'live', pulse: true },
    returned:  { label: 'กลับถึงแล้ว', tone: 'done' },
    closed:    { label: 'ปิดงานแล้ว', tone: 'done' },
    rejected:  { label: 'ไม่อนุมัติ', tone: 'bad' },
    cancelled: { label: 'ยกเลิก', tone: 'mute' }
  };
  const ASSIGN = { assigned: 'รอออกเดินทาง', ontrip: 'กำลังเดินทาง', returned: 'กลับถึงแล้ว' };
  const VSTATE = {
    free: { label: 'ว่าง', tone: 'free' }, booked: { label: 'มีคิววันนี้', tone: 'booked' },
    ontrip: { label: 'กำลังเดินทาง', tone: 'live', pulse: true }, maint: { label: 'ซ่อมบำรุง', tone: 'bad' }, off: { label: 'งดให้บริการ', tone: 'mute' }
  };
  const KINDS = { van: 'รถตู้', bus: 'รถบัส', minibus: 'รถโดยสาร 6 ล้อ', car: 'รถเก๋ง', suv: 'รถอเนกประสงค์ (SUV)', pickup: 'รถกระบะ', truck: 'รถบรรทุก', truck6: 'รถบรรทุก 6 ล้อ', special: 'รถเฉพาะกิจ' };
  // ชนิดรถที่ใช้รับส่งคน (แสดงก่อนตอนแอดมินจัดรถ · ชนิดอื่นซ่อนไว้ใต้ปุ่ม "แสดงรถประเภทอื่น")
  const PASSENGER_KINDS = ['van', 'bus', 'minibus', 'car', 'suv'];
  // รถใช้งานนอกโรงเรียน (นับใน "รถว่าง X/Y" และสรุปไลน์) · ยังไม่ตั้งค่า = รถตู้/รถบัส/รถ 6 ล้อ
  const OUTSIDE_KINDS = ['van', 'bus', 'minibus'];
  const isOutside = v => !!v && (v.outside === true || (v.outside !== false && OUTSIDE_KINDS.includes(v.kind)));
  const FEATURES = ['แอร์', 'ไมโครโฟน/ลำโพง', 'จอทีวี', 'ช่องชาร์จ USB', 'ช่องเก็บสัมภาระ', 'เข็มขัดนิรภัยทุกที่นั่ง', 'กล้องหน้ารถ', 'ถังดับเพลิง', 'ชุดปฐมพยาบาล', 'ทางลาด/รองรับวีลแชร์'];
  const EXPENSE = { fuel: 'ค่าน้ำมัน', toll: 'ค่าทางด่วน', parking: 'ค่าที่จอดรถ', repair: 'ค่าซ่อม/บำรุงรักษา', other: 'ค่าใช้จ่ายอื่น' };
  const PAY = { cash: 'เงินสด', card: 'บัตรเติมน้ำมัน', transfer: 'โอน/เบิกภายหลัง', credit: 'เครดิตปั๊ม' };
  // ปั๊มน้ำมัน (ให้คนขับเลือก · "อื่น ๆ" = พิมพ์ชื่อเอง)
  const FUEL_BRANDS = ['ปตท.', 'พีที (PT)', 'บางจาก', 'เชลล์', 'คาลเท็กซ์', 'ซัสโก้', 'เพียว', 'อื่น ๆ'];
  const RATE_KEYS = { punctual: 'ตรงต่อเวลา', safety: 'ขับขี่ปลอดภัย', manner: 'มารยาทและการบริการ', clean: 'ความสะอาดของรถ' };
  const DEPTS = ['ฝ่ายบริหารงานทั่วไป', 'ฝ่ายบริหารงานวิชาการ', 'ฝ่ายบริหารงานบุคคล', 'ฝ่ายบริหารงานงบประมาณ', 'ฝ่ายกิจการนักเรียนและหอพัก',
    'กลุ่มสาระวิทยาศาสตร์และเทคโนโลยี', 'กลุ่มสาระคณิตศาสตร์', 'กลุ่มสาระภาษาไทย', 'กลุ่มสาระภาษาต่างประเทศ', 'กลุ่มสาระสังคมศึกษาฯ',
    'กลุ่มสาระสุขศึกษาและพลศึกษา', 'กลุ่มสาระศิลปะ', 'กลุ่มสาระการงานอาชีพ', 'งานแนะแนว', 'งานห้องสมุด', 'อื่น ๆ'];

  const DEFAULT_CATS = [
    { id: 'meeting', name: 'อบรม/ประชุม', icon: 'users' }, { id: 'contest', name: 'แข่งขัน', icon: 'trophy' },
    { id: 'activity', name: 'ร่วมกิจกรรม', icon: 'sparkles' }, { id: 'intl', name: 'วิเทศสัมพันธ์', icon: 'globe' },
    { id: 'guest', name: 'รับ-ส่งแขก', icon: 'user' }, { id: 'goods', name: 'ยืม-คืน รับ-ซื้อของ', icon: 'package' },
    { id: 'medical', name: 'พยาบาล', icon: 'heart' }, { id: 'finance', name: 'การเงิน', icon: 'banknote' },
    { id: 'docs', name: 'ส่งเอกสาร', icon: 'file' }, { id: 'community', name: 'บริการชุมชน', icon: 'home' },
    { id: 'other', name: 'อื่น ๆ (ระบุ)', icon: 'info', fixed: true }
  ];
  const CAT_ICONS = ['users', 'trophy', 'sparkles', 'globe', 'user', 'package', 'heart', 'banknote', 'file', 'home', 'flag', 'star', 'flask', 'student', 'teacher', 'bus', 'info'];

  // ───────── สถานะ ─────────
  // งานฉุกเฉินนำส่งผู้ป่วย: สถานพยาบาลที่ใช้บ่อย (ค่าเริ่มต้น)
  const HOSPITALS = ['โรงพยาบาลกรุงสยามเซนต์คาร์ลอส', 'โรงพยาบาลลาดหลุมแก้ว', 'โรงพยาบาลปทุมธานี', 'โรงพยาบาลปทุมเวช', 'คลินิกเมืองปทุมธานี', 'อนามัยประจำตำบลบ่อเงิน'];
  let db = emptyDb();
  let me = null;
  let authState = 'loading';      // loading | out | in
  let authError = '';
  const listeners = new Set();
  function emptyDb() { return { settings: defaultSettings(), vehicles: [], drivers: [], users: [], requests: [], places: [], carers: [], ratings: [], vprivate: {}, signatures: {}, trash: [], ot: [], feedback: [], errlog: [] }; }
  const TRASH_DAYS = 30;
  const DOC_KINDS = { act: 'พ.ร.บ.', tax: 'ภาษีรถ', ins: 'ประกันภัย', lic: 'ใบขับขี่' };
  const docExpOf = p => ({ act: (p && p.actExpiry) || '', tax: (p && p.taxExpiry) || '', ins: (p && p.insurance && p.insurance.expiry) || '' });
  const daysLeft = d => Math.ceil((new Date(d + 'T00:00:00') - new Date().setHours(0, 0, 0, 0)) / 864e5);
  // รายการเอกสารที่ใกล้หมดอายุ (ภายใน within วัน รวมที่หมดแล้ว) — แอดมินใช้ข้อมูลเชิงลึก · คนอื่นใช้สำเนาในข้อมูลรถ
  function renewItems(within = 60, { vehicleIds = null, driverIds = null } = {}) {
    const out = [];
    db.vehicles.forEach(v => {
      if (vehicleIds && !vehicleIds.includes(v.id)) return;
      const e = isBack(me) && db.vprivate[v.id] ? docExpOf(db.vprivate[v.id]) : (v.docExp || {});
      ['act', 'tax', 'ins'].forEach(k => { if (!e[k]) return; const n = daysLeft(e[k]); if (n <= within) out.push({ key: `${v.id}_${k}`, kind: k, label: DOC_KINDS[k], who: v.name, sub: v.plate || '', exp: e[k], days: n, vid: v.id }); });
    });
    db.drivers.forEach(d => {
      if (d.active === false || !d.licenseExpiry || (driverIds && !driverIds.includes(d.id))) return;
      const n = daysLeft(d.licenseExpiry); if (n <= within) out.push({ key: `${d.id}_lic`, kind: 'lic', label: DOC_KINDS.lic, who: d.name, sub: 'พนักงานขับรถ', exp: d.licenseExpiry, days: n, did: d.id });
    });
    return out.sort((a, b) => a.days - b.days);
  }
  // เอกสารรถที่หมดอายุแล้ว (เตือนตอนออกเดินทาง)
  const docWarn = vid => { const v = vehicle(vid) || {}, e = v.docExp || {}; return ['act', 'tax', 'ins'].filter(k => e[k] && daysLeft(e[k]) < 0).map(k => `${DOC_KINDS[k]}หมดอายุแล้ว (${new Date(e[k] + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })})`).join(' · '); };
  const SHOPS = ['แม็คโคร', 'โลตัส', 'บิ๊กซี', 'ร้านวัสดุก่อสร้าง', 'ไปรษณีย์'];   // ร้านที่ไปบ่อย (แอดมินแก้ได้ในตั้งค่า)   // ข้อมูลที่ล้างแล้วอยู่ในถังขยะกี่วันก่อนลบถาวร
  function emit() { applyRides(); listeners.forEach(fn => { try { fn(); } catch (e) { console.error(e); } }); autoTempSoon(); }
  // ═══ ใช้รถร่วมกัน: คำขอที่ "นั่งรถไปกับ" เที่ยวหลัก (r.ride = { hostId, vehicleId }) ไม่มีรถ/คนขับของตัวเอง ═══
  // → ไม่นับเที่ยว/เลขไมล์/OT ซ้ำ · คนขับเห็นเป็นงานเดียว · สถานะ (ออกเดินทาง/กลับถึง) ตามเที่ยวหลัก (คำนวณในหน่วยความจำ ไม่บันทึก)
  const RIDE_OK = ['approved', 'ontrip', 'returned', 'closed'];
  function applyRides() {
    const rs = db.requests || []; if (!rs.some(r => r.ride)) return;
    const by = new Map(rs.map(r => [r.id, r]));
    // _rideSt = สถานะที่บันทึกจริง · _rideLost = เที่ยวหลักถูกยกเลิก/ไม่อนุมัติ (ต้องจัดรถใหม่) — ไม่นับเป็นข้อมูล (ไม่ถูกบันทึก/คัดลอก)
    const hide = (r, k, v) => Object.defineProperty(r, k, { value: v, enumerable: false, configurable: true, writable: true });
    rs.forEach(r => {
      if (!r.ride) return;
      if (r._rideSt === undefined) hide(r, '_rideSt', r.status);
      const h = by.get(r.ride.hostId), lost = !!h && !RIDE_OK.includes(h.status);
      hide(r, '_rideLost', RIDE_OK.includes(r._rideSt) && lost);
      r.status = RIDE_OK.includes(r._rideSt) && h && !lost ? h.status : r._rideSt;
    });
  }

  function defaultSettings() {
    return {
      schoolName: 'โรงเรียนวิทยาศาสตร์จุฬาภรณราชวิทยาลัย ปทุมธานี',
      schoolNameEn: 'Princess Chulabhorn Science High School Pathum Thani',
      division: 'ฝ่ายบริหารงานทั่วไป', unit: 'งานยานพาหนะ',
      bookCutoff: '16:20',   // จองไปวันพรุ่งนี้ได้ถึงเวลานี้ (HH:MM) · LINE สรุปคำขอใหม่ส่งหลังเวลานี้ 10 นาที
      leadDays: 2,
      school: { name: 'โรงเรียนวิทยาศาสตร์จุฬาภรณราชวิทยาลัย ปทุมธานี', lat: 14.0436, lng: 100.3773, address: 'ลาดหลุมแก้ว ปทุมธานี' },
      // หมวดงาน (แอดมินแก้ไขได้) — เก็บรหัสหมวดในคำขอ เปลี่ยนชื่อภายหลังสถิติยังถูกต้อง
      categories: DEFAULT_CATS.map((c, i) => ({ ...c, active: true, order: i })),
      hospitals: HOSPITALS.slice(),
      contactNote: 'ติดต่อสอบถามเรื่องการขอใช้รถส่วนกลาง ในวันและเวลาราชการ',
      contactName: '', contactPhone: '', contactEmail: '', contactLine: '', contactRoom: '',
      committee: [
        { id: 'c1', level: 1, position: 'รองผู้อำนวยการ ฝ่ายบริหารงานทั่วไป', name: '', phone: '', email: '', photo: '' },
        { id: 'c2', level: 2, position: 'หัวหน้าฝ่ายบริหารงานทั่วไป', name: '', phone: '', email: '', photo: '' },
        { id: 'c3', level: 2, position: 'หัวหน้างานยานพาหนะ', name: '', phone: '', email: '', photo: '' },
        { id: 'c4', level: 3, position: 'เจ้าหน้าที่งานยานพาหนะ', name: '', phone: '', email: '', photo: '' },
        { id: 'c5', level: 3, position: 'เจ้าหน้าที่งานยานพาหนะ', name: '', phone: '', email: '', photo: '' }
      ],
      counter: {}
    };
  }

  // ───────── ตัวช่วยเรื่องคำขอ ─────────
  const overlap = (a1, a2, b1, b2) => new Date(a1) < new Date(b2) && new Date(b1) < new Date(a2);
  const blocking = r => r.status === 'approved' || r.status === 'ontrip';
  // ลักษณะการเดินทาง
  const TRIP = {
    day: { label: 'ไป-กลับวันเดียว', icon: 'route', hint: 'ออกและกลับถึงโรงเรียนภายในวันเดียว' },
    oneway: { label: 'ไปส่ง หรือไปรับ อย่างเดียว', icon: 'arrowUR', hint: 'รถไปส่ง/ไปรับแล้วกลับโรงเรียนเลย ไม่รอคณะ' },
    overnight: { label: 'ไปหลายวัน ค้างคืน', icon: 'moon', hint: 'รถและคนขับอยู่กับคณะตลอด ค้างคืนที่ปลายทาง' },
    daily: { label: 'ไปหลายวัน ไป-กลับทุกวัน', icon: 'refresh', hint: 'ไม่ค้างคืน รถออกและกลับโรงเรียนทุกวัน ตามเวลาเดียวกัน' }
  };
  // กลับหลังเที่ยงคืน: งานวันเดียว/ไปส่ง/ไปรับ ที่กลับถึงโรงเรียนวันถัดไปไม่เกิน 06:00 น. (เช่น รับที่สนามบิน 22:30 → 02:30)
  const LATE_BACK_MIN = 6 * 60;
  function pastMidnight(a, b) {
    const s = new Date(a), e = new Date(b);
    if (!(e > s) || sameDay(s, e)) return false;
    const n = new Date(s); n.setHours(0, 0, 0, 0); n.setDate(n.getDate() + 1);
    return sameDay(n, e) && e.getHours() * 60 + e.getMinutes() <= LATE_BACK_MIN;
  }
  const tripType = r => TRIP[r.tripType] ? r.tripType : (sameDay(r.startAt, r.endAt) || pastMidnight(r.startAt, r.endAt) ? 'day' : 'overnight');
  // ตัวเลือกในแบบฟอร์ม: แยก "ไปส่ง" กับ "ไปรับ" ให้ชัด (เก็บเป็น tripType 'oneway' + onewayDir 'drop' | 'pick')
  const TRIP_UI = {
    day: TRIP.day,
    drop: { label: 'ไปส่งอย่างเดียว', icon: 'arrowUR', hint: 'รถไปส่งคณะแล้วกลับโรงเรียนเลย ไม่รอรับกลับ' },
    pick: { label: 'ไปรับอย่างเดียว', icon: 'arrowDL', hint: 'รถออกไปรับคณะที่ปลายทาง แล้วพากลับโรงเรียน' },
    droppick: { label: 'ไปส่ง · แล้วไปรับกลับทีหลัง', icon: 'refresh', hint: 'รถไปส่งแล้วกลับโรงเรียน ไปรับอีกครั้งวันเดียวกันหรือวันอื่น (คณะค้างคืนแต่รถไม่ค้าง ใช้แบบนี้) — ระบบแยกเป็นงานขาส่ง + ขารับ' },
    overnight: TRIP.overnight, daily: { ...TRIP.daily, hint: 'ไม่ค้างคืน รถออกและกลับโรงเรียนทุกวัน — ระบบแยกเป็นงานรายวัน ปรับเวลาบางวันได้' }
  };
  const tripUI = r => tripType(r) === 'oneway' ? (r.onewayDir === 'pick' ? 'pick' : 'drop') : tripType(r);
  const tripLabel = r => TRIP_UI[tripUI(r)].label;
  // ช่วงเวลาที่รถ/คนขับไม่ว่าง: ไป-กลับทุกวัน = แยกเป็นรายวัน (กลางคืนรถว่าง) · แบบอื่น = ช่วงเดียวตั้งแต่ออกจนกลับ
  function windows(r) {
    const s = new Date(r.startAt), e = new Date(r.endAt);
    if (tripType(r) !== 'daily' || sameDay(s, e)) return [[s, e]];
    const out = [], d = new Date(s); d.setHours(0, 0, 0, 0);
    while (d <= e && out.length < 400) {
      const a = new Date(d), b = new Date(d);
      a.setHours(s.getHours(), s.getMinutes(), 0, 0); b.setHours(e.getHours(), e.getMinutes(), 0, 0);
      if (b > a) out.push([a, b]);
      d.setDate(d.getDate() + 1);
    }
    return out.length ? out : [[s, e]];
  }
  const hitsAny = (ws, r) => windows(r).some(([a, b]) => ws.some(([c, d]) => overlap(a, b, c, d)));
  // ใช้รถร่วมกัน: ช่วงที่รถของเที่ยวหลักไม่ว่าง = ครอบเวลาของคำขอที่นั่งไปด้วย (เวลาออก/กลับต่างกันเล็กน้อย)
  const rideMap = () => { const m = new Map(); (db.requests || []).forEach(x => { if (x.ride && RIDE_OK.includes(x._rideSt || x.status)) (m.get(x.ride.hostId) || m.set(x.ride.hostId, []).get(x.ride.hostId)).push(x); }); return m; };
  function busyWin(r, rm) {
    const rs = (rm || rideMap()).get(r.id); if (!rs || !rs.length || tripType(r) === 'daily') return windows(r);
    // แอดมินนัดเวลาออก/กลับรวมแล้ว (ไปพร้อมกัน) → รถไม่ว่างตามเวลานัด
    const p = r.rideplan; if (p && p.departAt && p.backAt) return [[new Date(p.departAt), new Date(p.backAt)]];
    const all = [r, ...rs]; return [[new Date(Math.min(...all.map(x => +new Date(x.startAt)))), new Date(Math.max(...all.map(x => +new Date(x.endAt))))]];
  }
  const hitsWin = (ws, r, rm) => busyWin(r, rm).some(([a, b]) => ws.some(([c, d]) => overlap(a, b, c, d)));
  const paxText = r => `ครู ${+r.teachers || 0} · นักเรียน ${+r.students || 0}${+r.others ? ` · บุคคลอื่น ${+r.others}` : ''}`;
  // ป้ายสั้นสำหรับการ์ด/ตาราง (ไป-กลับวันเดียวไม่ต้องมีป้าย)
  function tripTag(r) {
    const t = tripType(r), n = Math.round((new Date(new Date(r.endAt).toDateString()) - new Date(new Date(r.startAt).toDateString())) / 864e5) + 1;
    if (t === 'overnight') return { cls: 'night', icon: 'moon', text: `ค้างคืน ${n} วัน ${n - 1} คืน` };
    if (t === 'daily') return { cls: 'navy', icon: 'refresh', text: `ไป-กลับทุกวัน ${n} วัน` };
    const late = !sameDay(r.startAt, r.endAt) ? ' · กลับหลังเที่ยงคืน' : '';
    if (t === 'oneway') return r.onewayDir === 'pick' ? { cls: late ? 'night' : '', icon: 'arrowDL', text: 'ไปรับอย่างเดียว' + late } : r.onewayDir === 'drop' ? { cls: late ? 'night' : '', icon: 'arrowUR', text: 'ไปส่งอย่างเดียว' + late } : { cls: late ? 'night' : '', icon: 'arrowUR', text: 'ไปส่ง/รับอย่างเดียว' + late };
    if (late) return { cls: 'night', icon: 'moon', text: 'กลับหลังเที่ยงคืน' };
    return null;
  }
  function rollup(r) {
    if (!['approved', 'ontrip', 'returned'].includes(r.status)) return r.status;
    const a = r.assignments || [];
    if (!a.length) return 'approved';
    if (a.some(x => x.status === 'ontrip')) return 'ontrip';
    // รถทุกคันกลับถึงโรงเรียน = ปิดงานอัตโนมัติ (ไม่มีขั้น "รอปิดงาน" · ค่าใช้จ่ายยังบันทึก/แก้ได้หลังปิดงาน)
    if (a.every(x => x.status === 'returned')) return 'closed';
    return a.some(x => x.status === 'returned') ? 'ontrip' : 'approved';
  }
  // ws (ไม่บังคับ) = ช่วงเวลาของคำขอที่กำลังจัด จาก windows(r) — ใช้แทน start/end เมื่อเป็นแบบไป-กลับทุกวัน
  // exceptId = รหัสคำขอ หรือรายการรหัส (เช่น คำขอที่กำลังจัด + เที่ยวหลักที่จะนั่งไปด้วย)
  function vehicleConflicts(vehicleId, start, end, exceptId, ws) {
    const out = [], mine = ws || [[start, end]], ex = [].concat(exceptId || []), rm = rideMap();
    db.requests.forEach(r => {
      if (ex.includes(r.id) || !blocking(r)) return;
      (r.assignments || []).forEach(a => { if (a.vehicleId === vehicleId && a.status !== 'returned' && hitsWin(mine, r, rm)) out.push(r); });
    });
    const v = vehicle(vehicleId);
    if (v && v.maint && v.maint.active && mine.some(([a, b]) => overlap(a, b, v.maint.from || '1970-01-01', v.maint.to || '2999-01-01'))) out.push({ id: 'MAINT', dest: v.maint.note || 'ซ่อมบำรุง', maint: true });
    if (v && v.bookable === false) out.push({ id: 'OFF', dest: 'งดให้บริการ', maint: true });
    const sh = v && atShopOf(v.id);
    if (sh) { const until = sh.service.expectBack ? new Date(Math.max(new Date(sh.service.expectBack + 'T23:59:59').getTime(), Date.now() + 36e5)).toISOString() : '2999-01-01';
      if (mine.some(([a, b]) => overlap(a, b, sh.service.leftAt || '1970-01-01', until))) out.push({ id: 'SHOP', dest: 'รถอยู่ที่อู่ · ' + (sh.service.place || ''), maint: true }); }
    return out;
  }
  // ═══ คนขับชั่วคราว (เช่น นักการมาช่วยขับ) · การลาของคนขับประจำ ═══
  // คนขับชั่วคราว: driver.temp = true · ไม่มีบัญชี (แอดมินบันทึกออก/กลับแทน) · ไม่นับ OT · ไม่ต้องประเมิน · ครูเห็นแค่ชื่อ (เบอร์เก็บที่ tempPhone)
  // งานที่มีคนขับแทน: assignment.sub = { forId: คนขับที่ถูกแทน, reason, leaveId? }
  const SUB_REASONS = ['ลาป่วย', 'ลากิจ', 'ลาพักผ่อน', 'ไปราชการ / อบรม', 'รถออกพร้อมกันหลายคัน คนขับไม่พอ'];
  const isTemp = id => !!(driver(id) || {}).temp;
  // การลาที่ทับช่วงเวลา (วันลาเป็น YYYY-MM-DD นับทั้งวัน) · ws = windows(r) ถ้ามี
  function leaveOf(driverId, start, end, ws) {
    const d = driver(driverId); if (!d || !(d.leaves || []).length) return null;
    const mine = ws || [[start, end]];
    return d.leaves.find(l => mine.some(([a, b]) => overlap(a, b, l.from + 'T00:00:00', l.to + 'T23:59:59'))) || null;
  }
  // งานที่อนุมัติแล้วแต่ยังไม่ออก ของคนขับที่ลา ภายในช่วงลา (ให้แอดมินเปลี่ยนเป็นคนแทนทีเดียว)
  const leaveJobs = (driverId, l) => db.requests.filter(r => blocking(r) && (r.assignments || []).some(a => a.driverId === driverId && a.status === 'assigned')
    && windows(r).some(([a, b]) => overlap(a, b, l.from + 'T00:00:00', l.to + 'T23:59:59')));
  // ทำความสะอาด sub ของงาน: คนขับชั่วคราวต้องมีเหตุผล · คนขับประจำที่ขับแทน (จากการลา) เก็บ sub ที่ส่งมาไว้
  function withSub(o, a) {
    const s = a.sub || null, reason = String((s && s.reason) || '').trim();
    if (!isTemp(a.driverId) && !reason) { delete o.sub; return o; }
    if (!reason) throw new Error(`กรุณาระบุเหตุผลที่ใช้คนขับชั่วคราว (${(driver(a.driverId) || {}).name || ''})`);
    o.sub = { forId: (s && s.forId && s.forId !== a.driverId) ? s.forId : '', reason, ...(s && s.leaveId ? { leaveId: s.leaveId } : {}) };
    return o;
  }
  // ═══ งานคนขับชั่วคราว: ออก/กลับอัตโนมัติตามเวลาที่ขอ · เลขไมล์ประมาณจากงานก่อน/หลังของรถคันเดียวกัน ═══
  // ทำจากเครื่องแอดมินที่เปิดเว็บอยู่ (มีสิทธิ์เขียน) · แอดมินแก้สถานะเอง (autoOff) / กรอกไมล์เอง (odoManual) = ไม่ทำทับ
  const T_ = x => new Date(x).getTime();
  // ไมล์ล่าสุดของรถก่อนเวลา t (ไม่นับงาน exceptId)
  function odoBefore(vid, t, exceptId) {
    let best = null; const tt = T_(t);
    db.requests.forEach(r => { if (r.id === exceptId) return; (r.assignments || []).forEach(a => {
      if (a.vehicleId !== vid) return;
      if (a.odoEnd != null && a.returnedAt && T_(a.returnedAt) <= tt && (best == null || a.odoEnd > best)) best = a.odoEnd;
      if (a.odoStart != null && a.departedAt && T_(a.departedAt) <= tt && (best == null || a.odoStart > best)) best = a.odoStart;
    }); });
    return best;
  }
  // ไมล์ตอนออกของงานถัดไปของรถหลังเวลา t
  function odoAfter(vid, t, exceptId) {
    let hit = null; const tt = T_(t);
    db.requests.forEach(r => { if (r.id === exceptId) return; (r.assignments || []).forEach(a => {
      if (a.vehicleId === vid && a.odoStart != null && a.departedAt && T_(a.departedAt) >= tt && (!hit || T_(a.departedAt) < T_(hit.departedAt))) hit = a;
    }); });
    return hit ? hit.odoStart : null;
  }
  // งานนี้ต้องปรับอะไรบ้าง (คืนค่า false = ไม่มี) · ใช้ทั้งตอนคัดกรองและตอนแก้จริงในธุรกรรม
  function autoStep(r, a, now, apply) {
    if (!isTemp(a.driverId) || a.autoOff) return false;
    let ch = false;
    const vn = (vehicle(a.vehicleId) || {}).name || '';
    if (a.status === 'assigned' && blocking(r) && now >= T_(r.startAt)) {
      ch = true; if (!apply) return true;
      a.status = 'ontrip'; a.departedAt = r.startAt;
      r.history.push(H('depart', `${vn} · อัตโนมัติตามเวลา (คนขับชั่วคราว)`));
    }
    if (a.status === 'ontrip' && now >= T_(r.endAt)) {
      ch = true; if (!apply) return true;
      a.status = 'returned'; a.returnedAt = T_(r.endAt) > T_(a.departedAt || r.startAt) ? r.endAt : (a.departedAt || r.endAt);
      r.history.push(H('return', `${vn} · อัตโนมัติตามเวลา (คนขับชั่วคราว)`));
    }
    // เลขไมล์: เติมเฉพาะช่องที่ว่าง ภายใน 60 วันหลังกลับ (รอให้งานถัดไปของรถมีไมล์ตอนออก)
    if (!a.odoManual && a.departedAt && (!a.returnedAt || now - T_(a.returnedAt) < 60 * DAY)) {
      if (a.odoStart == null) { const o = odoBefore(a.vehicleId, a.departedAt, r.id); if (o != null) { ch = true; if (!apply) return true; a.odoStart = o; a.odoAuto = { ...(a.odoAuto || {}), start: true }; } }
      if (a.odoEnd == null && a.returnedAt) { const o = odoAfter(a.vehicleId, a.returnedAt, r.id); if (o != null && (a.odoStart == null || o >= a.odoStart)) { ch = true; if (!apply) return true; a.odoEnd = o; a.odoAuto = { ...(a.odoAuto || {}), end: true }; } }
    }
    return ch;
  }
  let autoBusy = false, autoAt = 0;
  async function autoTemp() {
    if (!me || !isAdmin(me) || autoBusy) return;
    autoBusy = true; autoAt = Date.now();
    try {
      const now = Date.now();
      const due = db.requests.filter(r => !['pending', 'revise', 'rejected', 'cancelled'].includes(r.status) && (r.assignments || []).some(a => autoStep(r, a, now, false)));
      for (const r0 of due) {
        try { await mutateReq(r0.id, r => { const t = Date.now(); (r.assignments || []).forEach(a => autoStep(r, a, t, true)); return r; }); }
        catch (e) { console.warn('auto temp trip', r0.id, e); }
      }
    } finally { autoBusy = false; }
  }
  // เรียกหลังข้อมูลเปลี่ยน (ไม่ถี่กว่า 30 วินาที) + ทุกนาที
  const autoTempSoon = () => { if (me && isAdmin(me) && !autoBusy && Date.now() - autoAt > 30e3) { autoAt = Date.now(); setTimeout(autoTemp, 1500); } };
  setInterval(autoTempSoon, 60e3);
  function driverConflicts(driverId, start, end, exceptId, ws) {
    const out = [], mine = ws || [[start, end]], ex = [].concat(exceptId || []), rm = rideMap();
    db.requests.forEach(r => {
      if (ex.includes(r.id) || !blocking(r)) return;
      (r.assignments || []).forEach(a => { if (a.driverId === driverId && a.status !== 'returned' && hitsWin(mine, r, rm)) out.push(r); });
    });
    return out;
  }
  function vehicleState(v, at = new Date()) {
    if (v.bookable === false) return { key: 'off', ...VSTATE.off, note: v.note || 'งดให้บริการชั่วคราว' };
    if (v.maint && v.maint.active && (!v.maint.from || new Date(v.maint.from) <= at) && (!v.maint.to || new Date(v.maint.to) >= at)) return { key: 'maint', ...VSTATE.maint, note: v.maint.note || 'ซ่อมบำรุง' };
    { const sh = atShopOf(v.id); if (sh) return { key: 'maint', ...VSTATE.maint, label: 'อยู่ที่อู่', note: `${serviceLabel(sh.service)} · ${sh.service.place || ''}${sh.service.expectBack ? ' · คาดว่าได้คืน ' + new Date(sh.service.expectBack + 'T12:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) : ''}`, req: sh }; }
    let on = null, next = null;
    db.requests.forEach(r => {
      if (!['approved', 'ontrip'].includes(r.status)) return;
      (r.assignments || []).forEach(a => {
        if (a.vehicleId !== v.id) return;
        if (a.status === 'ontrip') on = { r, a };
        else if (a.status === 'assigned' && new Date(r.endAt) > at && sameDay(r.startAt, at) && (!next || r.startAt < next.r.startAt)) next = { r, a };
      });
    });
    if (on) return { key: 'ontrip', ...VSTATE.ontrip, note: `→ ${destName(on.r)} · กลับประมาณ ${UIfmt.when(on.r.endAt)}`, req: on.r };
    if (next) return { key: 'booked', ...VSTATE.booked, note: `ออก ${UIfmt.time(next.r.startAt)} → ${destName(next.r)}`, req: next.r };
    return { key: 'free', ...VSTATE.free, note: 'พร้อมให้บริการ' };
  }
  const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
  const hideMed = r => !!r.medical && !!me && !isBack(me) && !(r.driverEmails || []).includes(me.email) && (r.requester || {}).email !== me.email;
  const destName = r => hideMed(r) ? 'งานฉุกเฉิน' : ((r.destinations || []).map(d => d.name).filter(Boolean).join(' · ') || '-');
  const passengers = r => (+r.teachers || 0) + (+r.students || 0) + (+r.others || 0);
  // หมวดงาน
  const categories = (all = false) => (db.settings.categories && db.settings.categories.length ? db.settings.categories : DEFAULT_CATS.map((c, i) => ({ ...c, active: true, order: i })))
    .filter(c => all || c.active !== false).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  const catOf = id => categories(true).find(c => c.id === id);
  // หมวด "งานประจำ": ขอในวันได้ (ล่วงหน้าอย่างน้อย quickHours ชั่วโมง) และไม่ต้องแนบบันทึกข้อความ
  // หมวดที่ยังไม่เคยตั้งค่า → ใช้ค่าเริ่มต้น (ส่งเอกสาร · การเงิน · ยืม-คืน รับ-ซื้อของ)
  const DEFAULT_QUICK = ['docs', 'finance', 'goods'];
  const isQuickCat = id => { const c = catOf(id); return c ? (c.quick != null ? !!c.quick : DEFAULT_QUICK.includes(id)) : false; };
  const quickHours = () => (db.settings.quickLeadHours != null ? +db.settings.quickLeadHours : 2);
  // คำขอที่ค้างบันทึกข้อความ: แอดมินบันทึกแทน (เร่งด่วน) · ไม่ใช่งานประจำ · ยังไม่มีไฟล์แนบ · ไม่ได้ยกเลิก/ไม่อนุมัติ
  // (คำขอที่ครูส่งเองต้องแนบตั้งแต่ตอนส่งอยู่แล้ว)
  const needsMemo = r => !!r && !!r.emergency && !r.medical && !r.order && !isQuickCat(r.category) && !(r.attachments || []).length && !r.memoWaived && !['cancelled', 'rejected'].includes(r.status);
  // จับคู่ชื่อที่แอดมินพิมพ์เอง กับบัญชีผู้ใช้ (ตัดคำนำหน้าและช่องว่าง) — ใช้ติดตามบันทึกข้อความค้าง
  const nameKey = s => String(s || '').replace(/\s+/g, '').replace(/^(นางสาว|น\.ส\.|นาย|นาง|ดร\.|ว่าที่ร้อยตรี|ว่าที่ร\.ต\.)/, '');
  const userByName = n => { const k = nameKey(n); if (k.length < 3) return null; const m = db.users.filter(u => nameKey(u.name) === k); return m.length === 1 ? m[0] : null; };
  // ── ลายเซ็นอิเล็กทรอนิกส์ (วาดเองเท่านั้น · เก็บที่ signatures/{email} อ่านได้เฉพาะเจ้าของและผู้บริหาร/แอดมิน) ──
  const onlyDriverRole = u => (u.roles || []).length > 0 && (u.roles || []).every(r => r === 'driver');
  const needsSign = u => !!u && !u.sigAt && !onlyDriverRole(u);
  const sigCache = new Map();
  // ผู้ลงนามในบันทึกข้อความ (ตั้งค่า → บันทึกข้อความขอใช้รถ)
  const memoSigners = () => { const m = db.settings.memo || {}; return { head: String(m.headEmail || '').toLowerCase(), deputy: String(m.depEmail || '').toLowerCase() }; };
  const signerRoles = u => { if (!u) return []; const s = memoSigners(); return [s.head === u.email && 'head', s.deputy === u.email && 'deputy'].filter(Boolean); };
  // งานที่คนขับเปิดเอง (ไม่ต้องขอ/อนุมัติ): ฉุกเฉินนำส่งผู้ป่วย · ซื้อ/รับของ · รถขนขยะ
  const selfTrip = r => !!(r && (r.medical || r.supply || r.garbage || r.service));
  // ═══ ยืม/คืนของ (งานประเภทหนึ่งของ "ออกซื้อ/รับของ": r.supply.kind = buy | borrow | return) ═══
  // งานยืม = รายการของ + กำหนดคืน · คืนแล้วเมื่อมีงาน "คืนของ" ที่อ้างถึง (supply.loanIds) หรือแอดมินปิดรายการ (supply.closed)
  const SUPPLY_KIND = { buy: 'ซื้อ/รับของ', borrow: 'ยืมของ', return: 'คืนของ' };
  const supplyKind = r => (r && r.supply && SUPPLY_KIND[r.supply.kind]) ? r.supply.kind : 'buy';
  const supplyLabel = r => SUPPLY_KIND[supplyKind(r)];
  const isLoan = r => !!(r && r.supply && r.supply.kind === 'borrow' && !['cancelled', 'rejected'].includes(r.status));
  const ymdToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  function loanState(r) {
    if (!isLoan(r)) return null;
    const ret = (db.requests || []).filter(x => x.supply && x.supply.kind === 'return' && (x.supply.loanIds || []).includes(r.id) && !['cancelled', 'rejected'].includes(x.status)).sort((a, b) => a.startAt.localeCompare(b.startAt))[0] || null;
    const c = r.supply.closed || null, due = r.supply.dueDate || '', today = ymdToday();
    const done = !!(ret || c);
    return { done, ret, closed: c, due, overdue: !done && !!due && due < today, dueToday: !done && due === today, at: ret ? ret.startAt : c ? c.at : '' };
  }
  const openLoans = () => (db.requests || []).filter(r => isLoan(r) && !loanState(r).done).sort((a, b) => String(a.supply.dueDate || '9').localeCompare(String(b.supply.dueDate || '9')) || a.startAt.localeCompare(b.startAt));
  // ═══ นำรถไปซ่อม/ดูแลรถ: เหตุผล · รถที่ทิ้งไว้ที่อู่ (ยังไม่ได้รับกลับ) = จองไม่ได้ ═══
  const SERVICE_KINDS = { repair: ['wrench', 'ซ่อม / เข้าศูนย์ / เช็กระยะ'], tire: ['refresh', 'ยาง / แบตเตอรี่'], inspect: ['shield', 'ตรวจสภาพ / ภาษี / ประกัน'], wash: ['fuel', 'ล้างรถ / เติมน้ำมัน'], other: ['info', 'อื่น ๆ'] };
  const serviceLabel = sv => !sv ? '' : sv.kind === 'other' ? (sv.kindOther || 'ดูแลรถ') : ((SERVICE_KINDS[sv.kind] || [])[1] || 'ดูแลรถ');
  const atShopOf = vid => db.requests.find(r => r.service && r.service.atShop && !r.service.backAt && (r.assignments || []).some(a => a.vehicleId === vid)) || null;
  const noMemo = r => selfTrip(r) || !!(r && (r.order || r.imported));
  const needsMySign = (r, role) => !noMemo(r) && ['approved', 'ontrip', 'returned', 'closed'].includes(r.status) && !((r.esign || {})[role]) && (role === 'head' || !!(r.esign || {}).head);
  const memoDebts = email => email ? db.requests.filter(r => r.requester && r.requester.email === email && needsMemo(r)).sort((a, b) => a.startAt.localeCompare(b.startAt)) : [];
  const catName = r => { if (!r || !r.category) return 'ไม่ระบุ'; if (r.category === 'other') return r.categoryOther ? `อื่น ๆ: ${r.categoryOther}` : 'อื่น ๆ'; const c = catOf(r.category); return c ? c.name : 'ไม่ระบุ'; };
  const seatsOf = list => (list || []).reduce((s, a) => s + (+(vehicle(a.vehicleId) || {}).seats || 0), 0);

  // ฟอร์แมตเวลาแบบย่อ (ใช้ภายใน store; หน้าเว็บมี UI.fmt ที่ครบกว่า)
  const UIfmt = {
    time: d => new Date(d).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false }) + ' น.',
    when: d => sameDay(d, new Date()) ? UIfmt.time(d) : new Date(d).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) + ' ' + UIfmt.time(d)
  };

  // ───────── การค้นหา ─────────
  const vehicle = id => db.vehicles.find(v => v.id === id);
  const driver = id => db.drivers.find(d => d.id === id);
  const user = email => db.users.find(u => u.email === String(email || '').toLowerCase());
  const request = id => db.requests.find(r => r.id === id);
  const has = (u, role) => !!u && (u.roles || []).includes(role);
  const isAdmin = u => has(u, 'admin') || has(u, 'superadmin');
  const isSuper = u => has(u, 'superadmin');
  const isExec = u => has(u, 'executive');
  const isDriver = u => has(u, 'driver');
  const isBack = u => isAdmin(u) || isExec(u);
  // คนขับล้วน (ไม่มีบทบาทครู/หลังบ้าน) → ล็อกไว้หน้างานขับรถ
  const isOnlyDriver = u => !!u && isDriver(u) && !has(u, 'teacher') && !isBack(u);
  // คนขับของบัญชีนี้ — ต้องมีสิทธิ์คนขับ · ยึด driverId ที่แอดมินผูกไว้ก่อน (กันรูป/ข้อมูลคนขับคนเดิมค้าง) แล้วค่อยดูจากอีเมล
  const driverOfUser = u => { if (!u || !has(u, 'driver')) return null; return (u.driverId && db.drivers.find(d => d.id === u.driverId)) || db.drivers.find(d => d.email && d.email === u.email) || null; };

  // ───────── การแจ้งเตือนในเว็บ (คำนวณจากประวัติ) ─────────
  const SEEN_KEY = () => 'pcs-vehicle-seen-' + (me ? me.email : '');
  function notifications() {
    if (!me) return [];
    // ครั้งแรกที่ใช้เครื่องนี้: นับเป็น "ใหม่" เฉพาะความเคลื่อนไหว 3 วันล่าสุด
    let seen = localStorage.getItem(SEEN_KEY());
    if (!seen) { seen = new Date(Date.now() - 3 * DAY).toISOString(); localStorage.setItem(SEEN_KEY(), seen); }
    const out = [], nowStr = nowISO();   // เวลาในอนาคต (นาฬิกาเครื่องเพี้ยน) ไม่นับเป็น "ใหม่" ค้างตลอด
    const myDriver = driverOfUser(me);
    const T = {
      approve: 'คำขอได้รับการอนุมัติ', reject: 'คำขอไม่ได้รับการอนุมัติ', revise: 'แอดมินส่งคำขอกลับให้แก้ไข', reassign: 'แอดมินปรับรถ/คนขับ',
      medical: 'รถออกงานฉุกเฉิน (นำส่งผู้ป่วย)', medicalack: 'แอดมินรับทราบงานฉุกเฉินแล้ว', supply: 'รถออกซื้อ/รับ/ยืม/คืนของ', service: 'รถออกไปซ่อม/ดูแลรถ', shopleave: 'ทิ้งรถไว้ที่อู่', shopback: 'รับรถกลับจากอู่แล้ว', order: 'คำสั่งงานรถจากผู้อำนวยการ — รอจัดรถ', docwarn: '⚠ รถออกเดินทางขณะเอกสารหมดอายุ',
      depart: 'รถออกเดินทางแล้ว', return: 'รถกลับถึงโรงเรียนแล้ว', close: 'ปิดงานแล้ว', submit: 'มีคำขอใช้รถใหม่', resubmit: 'มีคำขอที่แก้ไขแล้วส่งใหม่', cancel: 'ผู้ขอยกเลิกคำขอ', emergency: 'แอดมินบันทึกคำขอเร่งด่วน',
      memo: 'ผู้ขอแนบบันทึกข้อความตามหลังแล้ว', memowaive: 'แอดมินยกเว้นบันทึกข้อความแล้ว — ขอใช้รถครั้งต่อไปได้',
      changereq: 'มีคำขอแก้ไขข้อมูล รอพิจารณา', changeok: 'แอดมินอนุมัติการแก้ไขข้อมูลแล้ว', changeno: 'แอดมินไม่อนุมัติการแก้ไขข้อมูล'
    };
    db.requests.forEach(r => {
      (r.history || []).forEach(h => {
        if (h.by === me.email) return;
        let mine = false, link = '';
        if (r.requester && r.requester.email === me.email && ['approve', 'reject', 'revise', 'reassign', 'depart', 'return', 'close', 'memowaive', 'changeok', 'changeno'].includes(h.action)) { mine = true; link = `#/my/${r.id}`; }
        if (isAdmin(me) && ['submit', 'resubmit', 'cancel', 'memo', 'changereq', 'medical', 'supply', 'order', 'docwarn'].includes(h.action)) { mine = true; link = `#/admin/requests/${r.id}`; }
        if (myDriver && ['approve', 'reassign', 'emergency'].includes(h.action) && (r.assignments || []).some(a => a.driverId === myDriver.id)) { mine = true; link = `#/driver`; }
        if (mine && T[h.action]) out.push({ id: r.id + h.at + h.action, at: h.at, title: T[h.action], body: `${r.id} · ${destName(r)}${h.note ? ' — ' + h.note : ''}`, link, unread: h.at > seen && h.at <= nowStr });
      });
    });
    // งานที่ต้องทำ (task): แสดงในรายการจนกว่าจะทำเสร็จ · นับในตัวเลขกระดิ่งเฉพาะที่ยังไม่เคยเปิดดู
    let seenTasks = []; try { seenTasks = JSON.parse(localStorage.getItem(SEEN_KEY() + '-tasks') || '[]'); } catch (e) { /* ใช้ค่าว่าง */ }
    const task = o => out.push({ ...o, task: true, unread: !seenTasks.includes(o.id) });
    // ผู้ลงนามอิเล็กทรอนิกส์: มีบันทึกข้อความรอลงนาม
    signerRoles(me).forEach(ro => { const n = db.requests.filter(r => needsMySign(r, ro)).length; if (n) task({ id: 'esign-' + ro + n, at: nowISO(), title: `บันทึกข้อความรอลงนาม ${n} ฉบับ`, body: ro === 'head' ? 'ในฐานะหัวหน้างานยานพาหนะ' : 'ในฐานะรองผู้อำนวยการฝ่ายบริหารงานทั่วไป', link: `#/admin/esign?role=${ro}` }); });
    if (isAdmin(me)) renewItems(30).forEach(x => task({ id: `renew-${x.key}-${x.exp}-${x.days <= 7 ? 7 : 30}`, at: nowISO(), title: x.days < 0 ? `หมดอายุแล้ว: ${x.who} · ${x.label}` : `ใกล้หมดอายุ (อีก ${x.days} วัน): ${x.who} · ${x.label}`, body: `ครบ ${x.exp.split('-').reverse().join('/')} · กดเพื่อต่ออายุ`, link: '#/admin' }));
    // งานคนขับชั่วคราวที่กลับแล้ว: รับบิลจากคนขับมากรอก แล้วกด "ครบแล้ว" (ไม่มีบัญชี กรอกเองไม่ได้)
    if (isAdmin(me)) db.requests.forEach(r => {
      if (r.tempExpDone) return;
      const as = (r.assignments || []).filter(a => isTemp(a.driverId) && a.status === 'returned' && a.returnedAt && Date.now() - new Date(a.returnedAt) < 45 * DAY);
      if (as.length) task({ id: 'tmpx' + r.id, at: as[0].returnedAt, title: 'งานคนขับชั่วคราว — ตรวจค่าใช้จ่าย/เลขไมล์', body: `${r.id} · ${destName(r)} · ${as.map(a => (driver(a.driverId) || {}).name || '').join(', ')} · รับบิลมากรอก แล้วกด "ครบแล้ว"`, link: `#/admin/requests/${r.id}` });
    });
    memoDebts(me.email).forEach(r => task({ id: 'memo' + r.id, at: r.createdAt, title: 'ค้างบันทึกข้อความ — กรุณาแนบ', body: `${r.id} · ${destName(r)} · ต้องแนบก่อนจึงจะขอใช้รถครั้งต่อไปได้`, link: `#/my/${r.id}` }));
    pendingRatings().forEach(p => task({ id: 'rate' + p.r.id + p.i, at: p.a.returnedAt, title: 'ประเมินคนขับรถ', body: `${p.r.id} · ${destName(p.r)} · ${(driver(p.a.driverId) || {}).name || ''}`, link: `#/rate/${p.r.id}/${p.i}`, rate: true }));
    return out.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 40);
  }
  // เปิดกระดิ่ง = อ่านแล้ว · silent: ไม่วาดหน้าใหม่ทันที (รายการที่กำลังเปิดดูยังอยู่ จนกว่าจะปิด/เปลี่ยนหน้า)
  function markSeen(silent) {
    const tasks = notifications().filter(n => n.task).map(n => n.id);
    localStorage.setItem(SEEN_KEY(), nowISO());
    localStorage.setItem(SEEN_KEY() + '-tasks', JSON.stringify(tasks));
    if (!silent) emit();
  }
  function pendingRatings() {
    if (!me) return [];
    const out = [];
    db.requests.forEach(r => {
      if (!r.requester || r.requester.email !== me.email) return;
      (r.assignments || []).forEach((a, i) => {
        if (a.status === 'returned' && !a.rated && !a.ratingSkipped && !isTemp(a.driverId) && a.returnedAt && Date.now() - new Date(a.returnedAt) < 7 * DAY) out.push({ r, a, i });   // คนขับชั่วคราวไม่ต้องประเมิน
      });
    });
    return out;
  }

  // ═══════════════════════ ข้อมูลตัวอย่าง (โหมดทดลอง) ═══════════════════════
  function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function seed() {
    const R = rng(20261104);
    const pick = a => a[Math.floor(R() * a.length)];
    const S = defaultSettings();
    const D = [
      ['d1', 'นายสวง เพไร', '081-448-5831', 'sawong'], ['d2', 'นายบุญทัน กองไธสง', '080-601-3159', 'boontan'], ['d3', 'นายพัลลภ สุนทร', '062-451-3747', 'pallop'],
      ['d4', 'นายมานะชัย จันทร์บำรุง', '085-385-3492', 'manachai'], ['d5', 'นายอธิเทพ นาคทอง', '092-396-3804', 'athithep'], ['d6', 'นายไชยวัฒน์ กุณฑล', '093-565-6662', 'chaiwat'],
      ['d7', 'นายนัดระพงษ์ ยืนบั่ง', '099-205-4081', 'nattapong']
    ];
    const drivers = D.map(([id, name, phone, un], i) => ({ id, name, phone, email: emailOf(un), photo: '', licenseNo: '', licenseExpiry: addDays(new Date(), 120 + i * 90).toISOString().slice(0, 10), note: '', active: true, order: i }));
    const V = [
      [1, 'รถตู้ 01', '1นฌ 8758 กทม.', 'TOYOTA', 'Commuter', 'van', 12, 'd1', 'สีเงิน'], [2, 'รถตู้ 02', '1นซ 1976 กทม.', 'TOYOTA', 'Commuter', 'van', 12, 'd2', 'สีเงิน'],
      [3, 'รถตู้ 03', 'ฮล 4536 กทม.', 'TOYOTA', 'Commuter', 'van', 12, 'd3', 'สีขาว'], [4, 'รถตู้ 04', 'ฮจ 1618 กทม.', 'TOYOTA', 'Hiace', 'van', 12, 'd4', 'สีขาว'],
      [5, 'รถตู้ 05', 'ย 0567 ปทุมธานี', 'TOYOTA', 'Hiace', 'van', 12, 'd4', 'สีขาว'], [6, 'รถกระบะ 06', 'ย 0566 ปทุมธานี', 'TOYOTA', 'Hilux Revo', 'pickup', 3, 'd5', 'สีขาว'],
      [7, 'รถโดยสาร 6 ล้อ', '40-0686 ปทุมธานี', 'MITSUBISHI', 'Fuso', 'minibus', 25, 'd2', 'สีขาว-น้ำเงิน'], [8, 'รถบัสโดยสาร', '40-0889 ปทุมธานี', 'HINO', 'RN8J', 'bus', 35, 'd2', 'ขาว-แดง-น้ำเงิน'],
      [9, 'รถกระบะ 09', '1ฒศ 4050 กทม.', 'TOYOTA', 'Hilux Revo', 'pickup', 3, 'd6', 'สีเทา'], [10, 'รถฟอร์จูนเนอร์', '3ขว 9163 กทม.', 'TOYOTA', 'Fortuner', 'suv', 6, 'd7', 'สีดำ'],
      [11, 'รถกระเช้า', '83-9417 ปทุมธานี', 'ISUZU', 'FRR', 'truck', 2, 'd6', 'สีขาว'], [12, 'รถขนขยะ', '82-8443 ปทุมธานี', 'TOYOTA', 'Dyna', 'truck', 2, 'd5', 'สีเขียว'],
      [13, 'รถขนน้ำ', 'ไม่มีเลขทะเบียน', 'KUBOTA', 'RT', 'special', 1, 'd5', 'สีส้ม'], [14, 'รถกอล์ฟไฟฟ้า', 'ไม่มีเลขทะเบียน', 'EI-GO', 'Golf cart', 'special', 4, 'd4', 'สีขาว']
    ];
    const photoOf = { 1: ['images/fleet.jpg'], 2: ['images/fleet.jpg'], 8: ['images/bus-side.jpg', 'images/bus-team.jpg', 'images/fleet.jpg'] };
    const vehicles = V.map(([no, name, plate, brand, model, kind, seats, driverId, color], i) => ({
      id: 'v' + no, no, name, plate, brand, model, kind, type: KINDS[kind], color, seats, driverId, order: i,
      photos: photoOf[no] || [], features: kind === 'van' ? ['แอร์', 'ช่องชาร์จ USB', 'ช่องเก็บสัมภาระ', 'เข็มขัดนิรภัยทุกที่นั่ง'] : kind === 'bus' ? ['แอร์', 'ไมโครโฟน/ลำโพง', 'จอทีวี', 'ช่องเก็บสัมภาระ', 'ถังดับเพลิง', 'ชุดปฐมพยาบาล'] : kind === 'minibus' ? ['แอร์', 'ไมโครโฟน/ลำโพง', 'ช่องเก็บสัมภาระ'] : kind === 'car' || kind === 'suv' ? ['แอร์', 'ช่องชาร์จ USB'] : [],
      suitable: kind === 'bus' ? 'ทัศนศึกษา ค่าย และการเดินทางเป็นหมู่คณะใหญ่' : kind === 'van' ? 'ประชุม อบรม แข่งขัน คณะไม่เกิน 12 คน' : kind === 'car' ? 'ผู้บริหาร/ประชุมระยะใกล้ 1–3 คน' : kind === 'suv' ? 'ผู้บริหาร/คณะเล็กไม่เกิน 6 คน เดินทางไกลหรือทางขรุขระ' : kind === 'pickup' ? 'ขนวัสดุอุปกรณ์ ไม่เหมาะกับการรับส่งคน' : 'งานเฉพาะกิจภายในโรงเรียน',
      rules: kind === 'bus' || kind === 'van' || kind === 'minibus' ? 'งดรับประทานอาหารที่มีกลิ่นในรถ · คาดเข็มขัดนิรภัยทุกครั้ง · ตรวจสอบสัมภาระก่อนลงจากรถ' : '',
      note: '(ข้อมูลตัวอย่าง — แก้ไขได้ในหลังบ้าน)', bookable: true,
      maint: no === 5 ? { active: true, from: addDays(new Date(), -1).toISOString(), to: addDays(new Date(), 2).toISOString(), note: 'เปลี่ยนยาง + เช็กระยะ 100,000 กม.' } : { active: false, from: '', to: '', note: '' }
    }));
    const vprivate = {};
    vehicles.forEach((v, i) => {
      vprivate[v.id] = {
        id: v.id, chassisNo: '', engineNo: '', fuelType: v.kind === 'special' && v.no === 14 ? 'ไฟฟ้า' : 'ดีเซล', fuelCard: '',
        actExpiry: addDays(new Date(), i === 2 ? 18 : 40 + i * 23).toISOString().slice(0, 10),
        taxExpiry: addDays(new Date(), i === 5 ? 9 : 60 + i * 17).toISOString().slice(0, 10),
        insurance: { company: pick(['วิริยะประกันภัย', 'ทิพยประกันภัย', 'กรุงเทพประกันภัย']), cls: pick(['ชั้น 1', 'ชั้น 2+', 'ชั้น 3']), policyNo: 'POL-' + (68000 + i * 37), expiry: addDays(new Date(), 50 + i * 21).toISOString().slice(0, 10), phone: '1557' },
        repairs: i < 6 ? [
          { id: uid('rp'), date: addDays(new Date(), -40 - i * 9).toISOString().slice(0, 10), item: pick(['เปลี่ยนน้ำมันเครื่อง + กรอง', 'เปลี่ยนผ้าเบรกหน้า', 'ซ่อมระบบแอร์', 'เปลี่ยนแบตเตอรี่']), garage: pick(['ศูนย์ TOYOTA รังสิต', 'อู่ช่างเอก ลาดหลุมแก้ว']), cost: 1800 + Math.round(R() * 6000), mileage: 80000 + i * 7000, note: '', photos: [] },
          { id: uid('rp'), date: addDays(new Date(), -120 - i * 11).toISOString().slice(0, 10), item: 'เช็กระยะตามรอบ', garage: 'ศูนย์บริการ', cost: 2500 + Math.round(R() * 3000), mileage: 70000 + i * 7000, note: '', photos: [] }
        ] : [],
        maintenancePlan: [{ id: uid('mp'), item: 'เปลี่ยนน้ำมันเครื่อง', everyKm: 10000, everyMonths: 6, lastDate: addDays(new Date(), -100).toISOString().slice(0, 10), lastKm: 85000 }],
        accidents: [], notes: ''
      };
    });
    const T = [
      ['kanokwan.s', 'ครูกนกวรรณ ศรีสุข', 'กลุ่มสาระวิทยาศาสตร์และเทคโนโลยี'], ['thanapol.w', 'ครูธนพล วงศ์ใหญ่', 'กลุ่มสาระวิทยาศาสตร์และเทคโนโลยี'], ['wilaiporn.m', 'ครูวิไลพร มณีรัตน์', 'ฝ่ายบริหารงานวิชาการ'],
      ['attapol.k', 'ครูอรรถพล แก้วประเสริฐ', 'กลุ่มสาระคณิตศาสตร์'], ['supawadee.t', 'ครูสุภาวดี ทองคำ', 'ฝ่ายบริหารงานทั่วไป'], ['piyanuch.j', 'ครูปิยะนุช ใจดี', 'กลุ่มสาระวิทยาศาสตร์และเทคโนโลยี'],
      ['nattawut.p', 'ครูณัฐวุฒิ พรหมมา', 'กลุ่มสาระการงานอาชีพ'], ['somjai.r', 'ครูสมใจ รักวิทยา', 'กลุ่มสาระวิทยาศาสตร์และเทคโนโลยี'], ['chanida.l', 'ครูชนิดา ลือชัย', 'กลุ่มสาระภาษาต่างประเทศ'], ['prasert.n', 'ครูประเสริฐ นิลสุวรรณ', 'ฝ่ายกิจการนักเรียนและหอพัก']
    ];
    const teacherUsers = T.map(([u, name, dept], i) => ({ email: `${u}@pcshspt.ac.th`, name, dept, phone: `08${i}-${100 + i * 7}-${2000 + i * 13}`, position: 'ครู', roles: ['teacher'], active: true, provider: 'google', createdAt: addDays(new Date(), -200).toISOString() }));
    const users = [
      { email: 'tripop@pcshspt.ac.th', name: 'นายตรีภพ (ผู้ดูแลระบบ)', dept: 'ฝ่ายบริหารงานทั่วไป', phone: '', position: 'ครู', roles: ['teacher', 'admin', 'superadmin'], active: true, provider: 'google' },
      { email: emailOf('admin'), name: 'แอดมินงานยานพาหนะ', dept: 'ฝ่ายบริหารงานทั่วไป', phone: '', position: 'เจ้าหน้าที่', roles: ['admin'], active: true, provider: 'username', password: 'admin1234' },
      { email: 'director@pcshspt.ac.th', name: 'ผู้อำนวยการโรงเรียน (ตัวอย่าง)', dept: 'ผู้บริหาร', phone: '', position: 'ผู้อำนวยการ', roles: ['executive'], active: true, provider: 'google' },
      ...teacherUsers,
      ...drivers.map(d => ({ email: d.email, name: d.name, dept: 'งานยานพาหนะ', phone: d.phone, position: 'พนักงานขับรถ', roles: ['driver'], active: true, provider: 'username', password: '1234', driverId: d.id }))
    ];
    const P = [
      ['สพม.ปทุมธานี', 'ต.บางปรอก อ.เมืองปทุมธานี จ.ปทุมธานี', 'ปทุมธานี', 14.0167, 100.5300, 24, 35], ['อุทยานวิทยาศาสตร์ประเทศไทย (สวทช.)', 'ต.คลองหนึ่ง อ.คลองหลวง จ.ปทุมธานี', 'ปทุมธานี', 14.0790, 100.6040, 31, 40],
      ['มหาวิทยาลัยเกษตรศาสตร์ บางเขน', 'แขวงลาดยาว เขตจตุจักร กรุงเทพมหานคร', 'กรุงเทพมหานคร', 13.8470, 100.5717, 44, 60], ['มหาวิทยาลัยธรรมศาสตร์ ศูนย์รังสิต', 'ต.คลองหนึ่ง อ.คลองหลวง จ.ปทุมธานี', 'ปทุมธานี', 14.0700, 100.6020, 30, 40],
      ['กระทรวงศึกษาธิการ', 'แขวงวัดโสมนัส เขตป้อมปราบศัตรูพ่าย กรุงเทพมหานคร', 'กรุงเทพมหานคร', 13.7590, 100.5080, 52, 75], ['ท่าอากาศยานสุวรรณภูมิ', 'ต.หนองปรือ อ.บางพลี จ.สมุทรปราการ', 'สมุทรปราการ', 13.6900, 100.7501, 72, 80],
      ['อุทยานแห่งชาติเขาใหญ่', 'อ.ปากช่อง จ.นครราชสีมา', 'นครราชสีมา', 14.4390, 101.3720, 165, 150], ['สำนักงานคณะกรรมการการศึกษาขั้นพื้นฐาน (สพฐ.)', 'แขวงวัดโสมนัส เขตป้อมปราบศัตรูพ่าย กรุงเทพมหานคร', 'กรุงเทพมหานคร', 13.7600, 100.5100, 52, 75],
      ['มหาวิทยาลัยมหิดล ศาลายา', 'ต.ศาลายา อ.พุทธมณฑล จ.นครปฐม', 'นครปฐม', 13.7940, 100.3240, 38, 50], ['สถาบันส่งเสริมการสอนวิทยาศาสตร์และเทคโนโลยี (สสวท.)', 'แขวงพระโขนง เขตคลองเตย กรุงเทพมหานคร', 'กรุงเทพมหานคร', 13.7250, 100.5850, 60, 80],
      ['โรงเรียนวิทยาศาสตร์จุฬาภรณราชวิทยาลัย ลพบุรี', 'อ.เมืองลพบุรี จ.ลพบุรี', 'ลพบุรี', 14.7990, 100.6530, 110, 100], ['ศูนย์ประชุมแห่งชาติสิริกิติ์', 'แขวงคลองเตย เขตคลองเตย กรุงเทพมหานคร', 'กรุงเทพมหานคร', 13.7230, 100.5590, 58, 80]
    ];
    const places = P.map(([name, address, province, lat, lng, km, mins], i) => ({ id: 'p' + i, name, address, province, lat, lng, km, mins, count: 1 + Math.round(R() * 8) }));
    const catFor = p => /ประชุม|อบรม/.test(p) ? 'meeting' : /แข่ง|โครงงาน/.test(p) ? 'contest' : /ทัศน|ค่าย|ดูงาน|กิจกรรม/.test(p) ? 'activity' : /วิทยากร|ต้อนรับ|รับ-ส่ง/.test(p) ? (/ต่างประเทศ/.test(p) ? 'intl' : 'guest') : /เอกสาร|ส่งผลงาน/.test(p) ? 'docs' : /เงิน|ธนาคาร/.test(p) ? 'finance' : /ซื้อ|ยืม|วัสดุ/.test(p) ? 'goods' : /โรงพยาบาล/.test(p) ? 'medical' : /จิตอาสา|ชุมชน/.test(p) ? 'community' : 'other';
    const PURPOSE = ['เบิกเงินและฝากเงินธนาคาร', 'ซื้อวัสดุอุปกรณ์การเรียน', 'นำนักเรียนส่งโรงพยาบาล', 'ต้อนรับคณะครูจากต่างประเทศ', 'จิตอาสาพัฒนาชุมชน', 'ประชุมเชิงปฏิบัติการ', 'นำนักเรียนแข่งขันวิชาการ', 'ทัศนศึกษา', 'อบรมพัฒนาครู', 'ยื่นเอกสารราชการ', 'รับ-ส่งวิทยากร', 'นำเสนอโครงงานวิทยาศาสตร์', 'ค่ายวิทยาศาสตร์', 'ศึกษาดูงาน'];
    const requests = [], ratings = [], seedBusy = [];
    let n = 0;
    const mkId = d => { n++; return `VR-${beYear(d)}-${String(n).padStart(4, '0')}`; };
    const vansAndBus = vehicles.filter(v => PASSENGER_KINDS.includes(v.kind) && v.no !== 5);
    function mk(startAt, endAt, opts = {}) {
      const t = opts.teacher || pick(teacherUsers), p = opts.place || pick(places);
      const students = opts.students != null ? opts.students : (R() < .5 ? Math.round(R() * 30) : 0), teachers = opts.teachers || 1 + Math.round(R() * 3);
      const pax = students + teachers;
      let vs = opts.vehicles;
      if (!vs) { const big = pax > 12; vs = big ? [vehicles.find(v => v.no === 8)] : [pick(vansAndBus.filter(v => v.kind === 'van' || (pax <= 6 && (v.kind === 'car' || v.kind === 'suv'))))]; if (pax > 35) vs.push(vehicles.find(v => v.no === 1)); }
      const created = addDays(new Date(startAt), -3 - Math.round(R() * 6)).toISOString();
      const id = mkId(startAt);
      const r = {
        id, createdAt: created, updatedAt: created, startAt: new Date(startAt).toISOString(), endAt: new Date(endAt).toISOString(),
        requester: { email: t.email, name: t.name, dept: t.dept, phone: t.phone },
        purpose: opts.purpose || pick(PURPOSE), project: opts.project || '', category: '', categoryOther: '', destinations: [{ ...p, id: p.id }], totalKm: p.km * 2, totalMins: p.mins,
        overnight: !sameDay(startAt, endAt), lodging: !sameDay(startAt, endAt) ? 'ที่พักของหน่วยงานผู้จัด' : '', teachers, students, others: 0, passengerNames: '',
        pickup: 'หน้าอาคารอำนวยการ', contactPhone: t.phone, note: '', attachments: [], status: opts.status || 'closed', emergency: false, createdBy: t.email,
        history: [{ at: created, by: t.email, byName: t.name, action: 'submit', note: '' }], decision: null, assignments: [], expenses: []
      };
      if (!['pending', 'revise', 'rejected', 'cancelled'].includes(r.status)) {
        const at = addDays(new Date(created), 1).toISOString();
        r.decision = { by: 'tripop@pcshspt.ac.th', byName: 'นายตรีภพ (ผู้ดูแลระบบ)', at, action: 'approve', note: opts.decisionNote || (R() < .4 ? 'ขอให้มาถึงจุดนัดก่อนเวลา 15 นาที' : '') };
        r.history.push({ at, by: 'tripop@pcshspt.ac.th', byName: 'นายตรีภพ (ผู้ดูแลระบบ)', action: 'approve', note: r.decision.note });
        // ข้อมูลตัวอย่าง: เลือกคนขับที่ไม่ติดงานอื่นในช่วงเวลาเดียวกัน (ใช้ผู้ดูแลรถก่อน)
        const used = new Set();
        const free = id => !used.has(id) && !seedBusy.some(b => b.d === id && new Date(startAt) < b.e && b.s < new Date(endAt));
        const drv = v => { const d = free(v.driverId) ? v.driverId : ((drivers.find(x => free(x.id)) || {}).id || v.driverId); used.add(d); seedBusy.push({ d, s: new Date(startAt), e: new Date(endAt) }); return d; };
        r.assignments = vs.map(v => ({ vehicleId: v.id, driverId: drv(v), note: v.kind === 'bus' ? `รถบัสนั่งได้ ${v.seats} ที่นั่ง` : '', status: 'assigned', departedAt: '', returnedAt: '', odoStart: null, odoEnd: null, rated: false }));
      }
      if (r.status === 'rejected') { const at = addDays(new Date(created), 1).toISOString(); r.decision = { by: 'tripop@pcshspt.ac.th', byName: 'นายตรีภพ (ผู้ดูแลระบบ)', at, action: 'reject', note: 'รถไม่ว่างในช่วงเวลาดังกล่าว แนะนำให้เลื่อนวันเดินทาง' }; r.history.push({ at, by: r.decision.by, byName: r.decision.byName, action: 'reject', note: r.decision.note }); }
      if (r.status === 'revise') { const at = addDays(new Date(created), 1).toISOString(); r.decision = { by: 'tripop@pcshspt.ac.th', byName: 'นายตรีภพ (ผู้ดูแลระบบ)', at, action: 'revise', note: 'บันทึกข้อความยังไม่มีลายเซ็นผู้อำนวยการ กรุณาแนบฉบับที่ลงนามแล้ว' }; r.history.push({ at, by: r.decision.by, byName: r.decision.byName, action: 'revise', note: r.decision.note }); }
      if (['closed', 'returned', 'ontrip'].includes(r.status)) {
        r.assignments.forEach(a => {
          const odo0 = 60000 + Math.round(R() * 40000);
          a.status = r.status === 'ontrip' ? 'ontrip' : 'returned';
          a.departedAt = new Date(new Date(r.startAt).getTime() + Math.round(R() * 15) * 6e4).toISOString(); a.odoStart = odo0;
          if (a.status === 'returned') {
            a.returnedAt = new Date(new Date(r.endAt).getTime() + Math.round(R() * 40 - 10) * 6e4).toISOString(); a.odoEnd = odo0 + r.totalKm + Math.round(R() * 10);
            r.history.push({ at: a.departedAt, by: (drivers.find(d => d.id === a.driverId) || {}).email, byName: (drivers.find(d => d.id === a.driverId) || {}).name, action: 'depart', note: vehicle2(vehicles, a.vehicleId).name });
            r.history.push({ at: a.returnedAt, by: (drivers.find(d => d.id === a.driverId) || {}).email, byName: (drivers.find(d => d.id === a.driverId) || {}).name, action: 'return', note: vehicle2(vehicles, a.vehicleId).name });
            const v = vehicle2(vehicles, a.vehicleId), kmpl = v.kind === 'bus' ? 4.2 : v.kind === 'minibus' ? 6 : v.kind === 'car' ? 13 : v.kind === 'suv' ? 10 : 9.5;
            const liters = Math.round((a.odoEnd - a.odoStart) / kmpl * 10) / 10, ppl = 31.94 + Math.round(R() * 80) / 100;
            if (r.totalKm > 40 || R() < .6) r.expenses.push({ id: uid('ex'), vehicleId: a.vehicleId, type: 'fuel', date: a.returnedAt.slice(0, 10), station: pick(['ปตท. ลาดหลุมแก้ว', 'บางจาก คลองหลวง', 'เชลล์ รังสิต']), liters, pricePerL: ppl, amount: Math.round(liters * ppl), odo: a.odoEnd, pay: pick(['card', 'cash', 'credit']), photos: [], note: '', by: 'tripop@pcshspt.ac.th', at: a.returnedAt });
            if (/กรุงเทพ|สมุทรปราการ/.test(r.destinations[0].province)) r.expenses.push({ id: uid('ex'), vehicleId: a.vehicleId, type: 'toll', date: a.returnedAt.slice(0, 10), station: 'ทางพิเศษ', liters: 0, pricePerL: 0, amount: 50 + Math.round(R() * 4) * 25, odo: null, pay: 'cash', photos: [], note: '', by: 'tripop@pcshspt.ac.th', at: a.returnedAt });
            if (r.status === 'closed' && R() < .85) {
              a.rated = true;
              const sc = () => R() < .15 ? 4 : 5;
              ratings.push({ id: uid('rt'), at: a.returnedAt, driverId: a.driverId, vehicleId: a.vehicleId, scores: { punctual: sc(), safety: sc(), manner: sc(), clean: R() < .3 ? 4 : 5 }, comment: R() < .35 ? pick(['ขับรถสุภาพ ปลอดภัยมากค่ะ', 'มาตรงเวลา ช่วยยกของให้ด้วย ขอบคุณครับ', 'รถสะอาด แอร์เย็น', 'บริการดีมาก']) : '' });
            }
          } else {
            r.history.push({ at: a.departedAt, by: (drivers.find(d => d.id === a.driverId) || {}).email, byName: (drivers.find(d => d.id === a.driverId) || {}).name, action: 'depart', note: vehicle2(vehicles, a.vehicleId).name });
          }
        });
        if (r.status === 'closed') r.history.push({ at: addDays(new Date(r.endAt), 1).toISOString(), by: 'tripop@pcshspt.ac.th', byName: 'นายตรีภพ (ผู้ดูแลระบบ)', action: 'close', note: '' });
      }
      r.category = opts.category || catFor(r.purpose); if (r.category === 'other') r.categoryOther = 'ขนย้ายอุปกรณ์งานพิธี';
      r.status = rollupLike(r);
      r.driverEmails = r.assignments.map(a => (drivers.find(d => d.id === a.driverId) || {}).email).filter(Boolean);
      requests.push(r);
      return r;
    }
    // ย้อนหลัง ~5 เดือน
    for (let d = -150; d <= -1; d++) {
      const day = addDays(startOfDay(new Date()), d);
      if (day.getDay() === 0 || day.getDay() === 6) continue;
      const k = R() < .25 ? 2 : R() < .55 ? 1 : 0;
      for (let j = 0; j < k; j++) {
        const st = new Date(day); st.setHours(6 + Math.round(R() * 4), R() < .5 ? 0 : 30, 0, 0);
        const p = pick(places), multi = p.km > 100 && R() < .6;
        const en = multi ? addDays(st, 1 + Math.round(R())) : new Date(st.getTime() + (3 + Math.round(R() * 6)) * HOUR);
        const roll = R();
        mk(st, en, { place: p, status: roll < .07 ? 'rejected' : roll < .11 ? 'cancelled' : 'closed' });
      }
    }
    // วันนี้ (อ้างอิงเวลาปัจจุบัน)
    // ถ้าสร้างข้อมูลนอกเวลาทำการ ให้ยึด 10:30 น. ของวันนี้ (ตัวอย่างจะเห็นรถเลยเวลากลับ → แจ้งเตือนในหลังบ้าน)
    const t0 = new Date(); const hh = t0.getHours();
    if (hh < 7 || hh > 16) t0.setHours(10, 30, 0, 0); else t0.setMinutes(t0.getMinutes() < 30 ? 0 : 30, 0, 0);
    const at = h => new Date(t0.getTime() + h * HOUR);
    const tByU = u => teacherUsers.find(x => x.email.startsWith(u));
    const V8 = vehicles.find(v => v.no === 8), V1 = vehicles.find(v => v.no === 1), V2 = vehicles.find(v => v.no === 2), V3 = vehicles.find(v => v.no === 3), V10 = vehicles.find(v => v.no === 10), V7 = vehicles.find(v => v.no === 7), V4 = vehicles.find(v => v.no === 4);
    const r1 = mk(at(-4.5), at(-1.5), { teacher: tByU('kanokwan'), place: places[5], purpose: 'รับวิทยากรค่ายโอลิมปิกวิชาการ', students: 0, teachers: 1, vehicles: [V1], status: 'returned' });
    r1.assignments[0].rated = false;
    const r1b = mk(at(-5), at(-2), { teacher: tByU('somjai'), place: places[1], purpose: 'ส่งผลงานโครงงานวิทยาศาสตร์', students: 4, teachers: 1, vehicles: [V4], status: 'returned' });
    r1b.assignments[0].rated = false;
    mk(at(-1.5), at(5), { teacher: tByU('thanapol'), place: places[2], purpose: 'ทัศนศึกษางานเกษตรแฟร์ ม.4', students: 40, teachers: 5, vehicles: [V8, V2], status: 'ontrip', decisionNote: 'ใช้รถบัส + รถตู้ 02 เนื่องจากผู้เดินทาง 45 คน รถบัสนั่งได้ 35 คน' });
    mk(at(1.5), at(5), { teacher: tByU('attapol'), place: places[1], purpose: 'นำเสนอโครงงานวิทยาศาสตร์', students: 10, teachers: 2, vehicles: [V3], status: 'approved' });
    mk(at(2.5), at(6), { teacher: tByU('supawadee'), place: places[4], purpose: 'ยื่นเอกสารโครงการห้องเรียนพิเศษ', students: 0, teachers: 2, vehicles: [V10], status: 'approved' });
    mk(at(3.5), addDays(at(3.5), 2), { teacher: tByU('piyanuch'), place: places[6], purpose: 'ค่ายวิทยาศาสตร์ธรรมชาติ ม.5', students: 22, teachers: 3, vehicles: [V7], status: 'approved' });
    // ล่วงหน้า + รอตรวจสอบ
    for (let d = 1; d <= 20; d++) {
      const day = addDays(startOfDay(new Date()), d);
      if (day.getDay() === 0 || day.getDay() === 6) continue;
      if (R() < .55) { const st = new Date(day); st.setHours(7 + Math.round(R() * 3), 0, 0, 0); mk(st, new Date(st.getTime() + (4 + Math.round(R() * 4)) * HOUR), { status: d >= 3 && R() < .45 ? 'pending' : 'approved' }); }
    }
    const pd = addDays(startOfDay(new Date()), 4); pd.setHours(8, 0, 0, 0);
    mk(pd, new Date(pd.getTime() + 6 * HOUR), { teacher: tByU('nattawut'), place: places[3], purpose: 'แข่งขันหุ่นยนต์ระดับภาค', students: 6, teachers: 2, status: 'pending' });
    const rv = addDays(startOfDay(new Date()), 6); rv.setHours(8, 30, 0, 0);
    mk(rv, new Date(rv.getTime() + 5 * HOUR), { teacher: tByU('somjai'), place: places[9], purpose: 'อบรมครูวิทยาศาสตร์ สสวท.', students: 0, teachers: 3, status: 'revise' });
    const pd2 = addDays(startOfDay(new Date()), 9); pd2.setHours(7, 0, 0, 0);
    mk(pd2, addDays(pd2, 1), { teacher: tByU('somjai'), place: places[10], purpose: 'ศึกษาดูงานเครือข่าย จภ.', students: 8, teachers: 2, status: 'pending' });
    S.counter = { [beYear(new Date())]: n };
    return { settings: S, vehicles, drivers, users, requests, places, ratings, vprivate };
  }
  function vehicle2(list, id) { return list.find(v => v.id === id) || {}; }
  function rollupLike(r) { return rollup(r); }
  function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }

  // ═══════════════════════ ตัวเชื่อมข้อมูล (Adapter) ═══════════════════════
  let A = null;

  // ───── โหมดทดลอง ─────
  function makeLocal() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { saved = null; }
    db = saved && saved.v === 1 ? saved.db : seed();
    if (!db.trash) db.trash = [];
    if (!db.ot) db.ot = [];
    if (!db.feedback) db.feedback = [];
    if (!db.errlog) db.errlog = [];
    if (!db.settings.categories) db.settings.categories = defaultSettings().categories;
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ v: 1, db })); } catch (e) { console.warn('พื้นที่เก็บข้อมูลในเบราว์เซอร์เต็ม', e); if (typeof UI !== 'undefined') UI.toast('พื้นที่เก็บข้อมูลในเบราว์เซอร์เต็ม (โหมดทดลอง) ลองลบรูปบางส่วน', 'error'); } };
    save();
    // เปิดหลายแท็บในเครื่องเดียว: แท็บหนึ่งบันทึก → แท็บอื่นเห็นทันที (โหมดจริงใช้ Firestore เรียลไทม์แทน)
    window.addEventListener('storage', e => {
      if (e.key !== KEY || !e.newValue) return;
      try { const s = JSON.parse(e.newValue); if (s && s.v === 1) { db = s.db; if (me) me = user(me.email) || me; emit(); } } catch (err) { /* ข้าม */ }
    });
    const sessKey = 'pcs-vehicle-session';
    const cols = { vehicles: 'id', drivers: 'id', users: 'email', requests: 'id', places: 'id', carers: 'id', ratings: 'id', trash: 'id', ot: 'id', feedback: 'id', errlog: 'id' };
    return {
      async start() {
        // โหมดทดลองเท่านั้น: ?as=อีเมล หรือ ?as=username เพื่อเข้าเป็นบัญชีตัวอย่างทันที (ใช้สาธิต/ทดสอบ)
        if (QP.get('as')) { const a = QP.get('as').toLowerCase(); localStorage.setItem(sessKey, a.includes('@') ? a : emailOf(a)); }
        const em = localStorage.getItem(sessKey);
        const u = em && user(em);
        if (u && u.active) { me = u; authState = 'in'; } else { authState = 'out'; }
        emit();
      },
      async put(col, id, data) {
        if (col === 'settings') db.settings = clone(data);
        else if (col === 'vprivate') db.vprivate[id] = clone(data);
        else if (col === 'signatures') (db.signatures = db.signatures || {})[id] = clone(data);
        else {
          const k = cols[col], list = db[col] || (db[col] = []), i = list.findIndex(x => x[k] === id);
          if (i >= 0) list[i] = clone(data); else list.push(clone(data));
        }
        if (me) me = user(me.email) || me;
        save(); emit();
      },
      // อ่านฉบับล่าสุด → แก้ด้วย fn → บันทึก (also(col, id, data) = บันทึกเอกสารอื่นพร้อมกัน)
      async update(col, id, fn) {
        const k = cols[col], cur = db[col].find(x => x[k] === id);
        if (!cur) throw new Error('ไม่พบข้อมูล อาจถูกลบไปแล้ว');
        const extra = [];
        const next = fn(clone(cur), (c, i, d) => extra.push([c, i, d]));
        for (const [c, i, d] of extra) await this.put(c, i, d);
        await this.put(col, id, next);
        return next;
      },
      async getDoc(col, id) { return col === 'signatures' ? clone((db.signatures || {})[id] || null) : null; },
      async list(col) { return clone(db[col] || []); },
      async del(col, id) {
        if (col === 'vprivate') delete db.vprivate[id];
        else db[col] = (db[col] || []).filter(x => x[cols[col]] !== id);
        save(); emit();
      },
      async setCounter(y, n) { db.settings.counter = db.settings.counter || {}; db.settings.counter[y] = n; save(); emit(); },
      async getCounter(y) { return ((db.settings.counter || {})[y]) || 0; },
      async nextId(d) {
        const y = beYear(d || new Date());
        db.settings.counter = db.settings.counter || {};
        db.settings.counter[y] = (db.settings.counter[y] || 0) + 1;
        save();
        return `VR-${y}-${String(db.settings.counter[y]).padStart(4, '0')}`;
      },
      async loginGoogle(email) {
        email = String(email || '').toLowerCase();
        let u = user(email);
        if (!u) {
          const okDomain = DOMAINS.some(d => email.endsWith('@' + d)) || BOOT.includes(email);
          if (!okDomain) throw new Error('ใช้ได้เฉพาะอีเมล @' + DOMAINS[0] + ' หรืออีเมลที่แอดมินเพิ่มไว้');
          u = { email, name: '', dept: '', phone: '', position: 'ครู', roles: BOOT.includes(email) ? ['teacher', 'admin', 'superadmin'] : ['teacher'], active: true, provider: 'google', needsProfile: true, createdAt: nowISO() };
          await this.put('users', email, u);
        }
        if (!u.active) throw new Error('บัญชีนี้ถูกปิดการใช้งาน กรุณาติดต่อแอดมิน');
        localStorage.setItem(sessKey, email); me = user(email); authState = 'in'; emit();
      },
      async loginUsername(username, password) {
        const u = user(emailOf(username));
        if (!u || u.password !== password) throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
        if (!u.active) throw new Error('บัญชีนี้ถูกปิดการใช้งาน กรุณาติดต่อแอดมิน');
        localStorage.setItem(sessKey, u.email); me = u; authState = 'in'; emit();
      },
      async logout() { localStorage.removeItem(sessKey); me = null; authState = 'out'; emit(); },
      async createAccount({ username, password }) { return emailOf(username); },
      async setPassword(email, password) { const u = user(email); if (u) { u.password = password; save(); } },
      async changeOwnPassword(password) { const u = user(me.email); u.password = password; u.mustChangePassword = false; save(); me = u; emit(); },
      async upload(files) { return files; },          // เก็บ dataURL ในเบราว์เซอร์
      async fileUrl(ref) { return ref; },
      dataLoading: () => false,
      histState: () => 'done',                         // โหมดทดลองมีข้อมูลครบในเครื่องอยู่แล้ว
      async loadHistory() {},
      reset() { localStorage.removeItem(KEY); localStorage.removeItem(sessKey); location.reload(); }
    };
  }

  // ───── แคชรูปถาวรในเครื่อง + คิวดาวน์โหลด (รูปขึ้นเร็วตั้งแต่ครั้งที่ 2 · ไม่ยิงคำขอพร้อมกันจนช้า) ─────
  const DISK = 'vb-drive-img-v1';
  const diskGet = async id => { try { if (!('caches' in window)) return null; const r = await (await caches.open(DISK)).match('drive-img/' + id); return r ? await r.blob() : null; } catch (e) { return null; } };
  const diskPut = async (id, blob) => { try { if ('caches' in window) await (await caches.open(DISK)).put('drive-img/' + id, new Response(blob, { headers: { 'content-type': blob.type } })); } catch (e) { /* เครื่องไม่รองรับ/เต็ม — ข้ามได้ */ } };
  const diskClear = () => { try { if ('caches' in window) caches.delete(DISK); } catch (e) { /* ข้าม */ } };
  const fileQ = []; let fileActive = 0;
  const pump = () => { while (fileActive < 4 && fileQ.length) { const job = fileQ.shift(); fileActive++; job().finally(() => { fileActive--; pump(); }); } };
  const queued = fn => new Promise((res, rej) => { fileQ.push(() => fn().then(res, rej)); pump(); });

  // ───── โหมดจริง: Firebase ─────
  function makeCloud() {
    firebase.initializeApp(CFG.firebase);
    const auth = firebase.auth(), fs = firebase.firestore();
    try { fs.settings({ ignoreUndefinedProperties: true }); } catch (e) { /* ตั้งไว้แล้ว */ }
    // เก็บสำเนาไว้ใช้ตอนเน็ตหลุด เฉพาะแท็บแรก (แท็บอื่นทำงานออนไลน์ปกติ)
    // เดิมซิงก์หลายแท็บ (synchronizeTabs) → Firestore ในเบราว์เซอร์ค้างบ่อย: INTERNAL ASSERTION · บันทึกแล้วเงียบ · หลุดจากระบบ
    fs.enablePersistence({ synchronizeTabs: false }).catch(() => {});
    // Firestore ในเบราว์เซอร์ค้าง ("INTERNAL ASSERTION FAILED: Unexpected state" — มักเกิดเมื่อหลายแท็บโหลดใหม่พร้อมกัน)
    // → ครั้งแรกโหลดหน้าใหม่ · ครั้งที่สองล้างสำเนาข้อมูลในเครื่อง (ไม่แตะข้อมูลบนเซิร์ฟเวอร์ · ไม่ออกจากระบบ) แล้วโหลดใหม่ · เกินนั้นแจ้งผู้ใช้
    const fsBroken = e => /INTERNAL ASSERTION FAILED/i.test(String((e && (e.message || e.reason)) || e || ''));
    const HEAL = 'vb-fsheal';
    let healing = false;
    async function healFs() {
      if (healing) return true;
      const n = +(sessionStorage.getItem(HEAL) || 0);
      if (n >= 2) return false;
      healing = true; sessionStorage.setItem(HEAL, String(n + 1));
      if (n >= 1) { try { await fs.terminate(); await fs.clearPersistence(); } catch (_) { /* โหลดใหม่ต่อไป */ } }
      location.reload();
      return true;
    }
    const HEAL_MSG = 'ข้อมูลที่เก็บไว้ในเบราว์เซอร์ค้าง — ปิดแท็บเว็บนี้ทั้งหมดแล้วเปิดใหม่ (ถ้ายังไม่หาย ล้างข้อมูลเว็บไซต์ในเบราว์เซอร์)';
    window.addEventListener('unhandledrejection', e => { if (fsBroken(e.reason)) healFs(); });
    window.addEventListener('error', e => { if (fsBroken(e.error || e.message)) healFs(); });
    const colName = { vehicles: 'vehicles', drivers: 'drivers', users: 'users', requests: 'requests', places: 'places', carers: 'carers', ratings: 'ratings', vprivate: 'vehiclePrivate', signatures: 'signatures', trash: 'trash', ot: 'ot', feedback: 'feedback', errlog: 'errlog' };
    const strip = o => JSON.parse(JSON.stringify(o));
    // แปลงข้อผิดพลาดของ Firestore เป็นข้อความที่ผู้ใช้เข้าใจ (ข้อผิดพลาดจากการตรวจข้อมูลของระบบส่งต่อตามเดิม)
    const friendly = e => {
      const c = String((e && e.code) || '');
      if (/permission-denied/.test(c)) return new Error('ไม่มีสิทธิ์ทำรายการนี้ (หรือสถานะงานเปลี่ยนไปแล้ว ลองรีเฟรชหน้า)');
      if (/unavailable|deadline-exceeded/.test(c) || /offline/i.test((e && e.message) || '')) return new Error('เชื่อมต่อฐานข้อมูลไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่');
      if (/aborted|failed-precondition/.test(c)) return new Error('มีผู้อื่นแก้ไขรายการนี้พร้อมกัน กรุณาลองใหม่');
      return e;
    };
    // เน็ตหลุด: ไม่รอเซิร์ฟเวอร์ตอบ — Firestore เก็บการเขียนไว้ในเครื่อง (enablePersistence) แล้วส่งเองเมื่อกลับมาออนไลน์
    const isOff = () => typeof navigator !== 'undefined' && navigator.onLine === false;
    const offErr = e => /unavailable/.test(String((e && e.code) || '')) || /offline/i.test(String((e && e.message) || ''));
    const queueWrite = p => {   // (ชื่อต้องไม่ซ้ำกับ queued ของคิวโหลดไฟล์ Drive)
      pendingN++; emit();
      p.catch(e => {
        if (api.logError) api.logError({ kind: 'firestore', msg: 'offline write: ' + ((e && e.code) || '') + ' ' + ((e && e.message) || '') });
        if (typeof UI !== 'undefined') UI.toast('ข้อมูลที่บันทึกไว้ตอนไม่มีเน็ต ส่งไม่สำเร็จ 1 รายการ: ' + friendly(e).message + ' — กรุณาตรวจสอบแล้วบันทึกใหม่', 'error');
      }).finally(() => { pendingN = Math.max(0, pendingN - 1); emit(); });
    };
    if (typeof window !== 'undefined') ['online', 'offline'].forEach(ev => window.addEventListener(ev, () => emit()));
    // รอเซิร์ฟเวอร์ไม่เกิน ms · เกิน = แจ้งผู้ใช้ (เดิมกดบันทึกแล้วเงียบ ปุ่มค้าง) — การเขียนอาจยังส่งต่อเบื้องหลัง จึงให้ตรวจก่อนกดซ้ำ
    const SLOW = 'บันทึกไม่สำเร็จ — เชื่อมต่อฐานข้อมูลช้าหรือค้าง · โหลดหน้าใหม่ (ปัดลง/กด F5) แล้วตรวจว่าบันทึกแล้วหรือยัง ก่อนกดอีกครั้ง';
    const timed = (p, ms = 20000) => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => { if (typeof api !== 'undefined' && api.logError) api.logError({ kind: 'firestore', msg: 'timeout ' + ms + 'ms' }); rej(new Error(SLOW)); }, ms); })]).finally(() => clearTimeout(t)); };
    const guard = p => p.catch(e => { if (e && e.code && typeof api !== 'undefined' && api.logError) api.logError({ kind: 'firestore', msg: `${e.code}: ${e.message || ''}`, stack: e.stack || '' }); throw friendly(e); });
    let unsubs = [], reqMaps = {}, rateMaps = {}, profileUnsub = null, warned = false, pendingN = 0;
    // ประหยัดโควตาอ่าน: แอดมิน/ผู้บริหารฟังเรียลไทม์เฉพาะคำขอ/ผลประเมิน ~13 เดือนล่าสุด
    // ข้อมูลเก่ากว่านั้นโหลดครั้งเดียวเมื่อหน้าที่ต้องใช้ขอ (needHistory) — histState: none | loading | done
    let histState = 'none', dataGen = 0;
    // ตัวรับฟังที่ยังไม่ได้ข้อมูลชุดแรก (หลังเข้าสู่ระบบ) — ว่าง = ข้อมูลพร้อมแสดง
    let pend = new Set();
    const first = n => { pend.add(n); return () => { if (pend.delete(n)) emit(); }; };
    const stopAll = () => { unsubs.forEach(u => { try { u(); } catch (e) { /* ข้าม */ } }); unsubs = []; reqMaps = {}; rateMaps = {}; histState = 'none'; pend = new Set(); dataGen++; };
    const stopProfile = () => { if (profileUnsub) { try { profileUnsub(); } catch (e) { /* ข้าม */ } } profileUnsub = null; };
    // ตัวรับฟังเรียลไทม์หลุด → แจ้งผู้ใช้ครั้งเดียว (ไม่ให้เห็นข้อมูลว่างโดยไม่รู้สาเหตุ)
    const onErr = name => e => {
      console.error('Firestore', name, e);
      if (fsBroken(e)) { healFs(); return; }
      if (typeof api !== 'undefined' && api.logError) api.logError({ kind: 'listener', msg: `${name} · ${(e && e.code) || ''}: ${(e && e.message) || e}` });
      if (!warned && typeof UI !== 'undefined') { warned = true; UI.toast('โหลดข้อมูลบางส่วนไม่สำเร็จ: ' + friendly(e).message, 'error'); }
    };
    const mergeReq = () => {
      const m = new Map();
      Object.values(reqMaps).forEach(mp => mp.forEach((v, k) => m.set(k, v)));
      db = { ...db, requests: [...m.values()].sort((a, b) => a.startAt.localeCompare(b.startAt)) };
      emit();
    };
    const mergeRatings = () => {
      const m = new Map();
      Object.values(rateMaps).forEach(mp => mp.forEach((v, k) => m.set(k, v)));
      db = { ...db, ratings: [...m.values()] };
      emit();
    };
    async function loadHistory() {
      if (histState !== 'none' || !me || !isBack(me)) return;
      histState = 'loading';
      const gen = dataGen, cut = historyCutoff().toISOString();
      try {
        const [rq, rt] = await Promise.all([
          fs.collection('requests').where('endAt', '<', cut).get(),
          fs.collection('ratings').where('at', '<', cut).get()
        ]);
        if (gen !== dataGen) return;   // ออกจากระบบ/เปลี่ยนสิทธิ์ระหว่างโหลด
        const mq = new Map(); rq.docs.forEach(d => mq.set(d.id, d.data())); reqMaps.history = mq;
        const mr = new Map(); rt.docs.forEach(d => mr.set(d.id, d.data())); rateMaps.history = mr;
        histState = 'done';
        mergeRatings(); mergeReq();
      } catch (e) {
        if (gen !== dataGen) return;
        histState = 'none'; onErr('history')(e); emit();
      }
    }
    // ข้อมูลย้อนหลังไม่ได้ฟังเรียลไทม์ → แก้คำขอเก่าจากเครื่องนี้แล้วอัปเดตในหน่วยความจำให้ด้วย
    function keepHistory(col, id, data) {
      if (col !== 'requests' || !reqMaps.history || !reqMaps.history.has(id)) return;
      reqMaps.history.set(id, strip(data));
      mergeReq();
    }
    function listenReq(name, q) {
      reqMaps[name] = new Map(); const f = first('req-' + name);
      unsubs.push(q.onSnapshot(s => { const mp = new Map(); s.docs.forEach(d => mp.set(d.id, d.data())); reqMaps[name] = mp; f(); mergeReq(); }, e => { f(); onErr('requests/' + name)(e); }));
    }
    function startData() {
      stopAll(); warned = false;
      const col = n => fs.collection(n);
      unsubs.push(fs.collection('config').doc('settings').onSnapshot(s => { db = { ...db, settings: { ...defaultSettings(), ...(s.data() || {}) } }; emit(); }, onErr('config')));
      ['vehicles', 'drivers'].forEach(n => { const f = first(n); unsubs.push(col(n).onSnapshot(s => { db = { ...db, [n]: s.docs.map(d => d.data()).sort((a, b) => (a.order || 0) - (b.order || 0)) }; f(); emit(); }, e => { f(); onErr(n)(e); })); });
      // รายชื่อผู้ดูแลงานฉุกเฉิน (มีเบอร์โทร → อ่านได้เฉพาะผู้ที่เข้าสู่ระบบ) · ยังไม่เผยแพร่กฎใหม่ = ข้ามเงียบ ๆ
      unsubs.push(col('carers').onSnapshot(s => { db = { ...db, carers: s.docs.map(d => d.data()).sort((a, b) => (a.order || 0) - (b.order || 0)) }; emit(); }, e => console.warn('carers', e && e.code)));
      unsubs.push(col('places').orderBy('count', 'desc').limit(400).onSnapshot(s => { db = { ...db, places: s.docs.map(d => d.data()) }; emit(); }, onErr('places')));
      if (isBack(me)) listenReq('recent', col('requests').where('endAt', '>=', historyCutoff().toISOString()));
      else listenReq('window', col('requests').where('endAt', '>=', new Date(Date.now() - 45 * DAY).toISOString()));
      listenReq('mine', col('requests').where('requester.email', '==', me.email));
      if (isDriver(me) && !isBack(me)) listenReq('drv', col('requests').where('driverEmails', 'array-contains', me.email));
      if (isDriver(me) && !isBack(me)) listenReq('loans', col('requests').where('supply.kind', '==', 'borrow'));   // ของที่ยืมทั้งหมด (คนขับคนอื่นยืมไว้นานกว่า 45 วันก็ยังเห็น)   // งานทั้งหมดของคนขับ (ค่าล่วงเวลาย้อนหลัง)   // "การขอใช้รถของฉัน" ครบทุกใบ (รวมแอดมินที่ขอรถเอง)
      if (isAdmin(me)) {
        unsubs.push(col('users').onSnapshot(s => { db = { ...db, users: s.docs.map(d => d.data()) }; if (me) me = db.users.find(u => u.email === me.email) || me; emit(); }, onErr('users')));
      }
      if (isBack(me)) unsubs.push(col('vehiclePrivate').onSnapshot(s => { const o = {}; s.docs.forEach(d => { o[d.id] = d.data(); }); db = { ...db, vprivate: o }; emit(); }, onErr('vehiclePrivate')));
      if (isAdmin(me)) unsubs.push(col('feedback').onSnapshot(s => { db = { ...db, feedback: s.docs.map(d => d.data()) }; emit(); }, onErr('feedback')));
      if (isBack(me)) unsubs.push(col('ot').onSnapshot(s => { db = { ...db, ot: s.docs.map(d => d.data()) }; emit(); }, onErr('ot')));
      else if (isDriver(me)) unsubs.push(col('ot').where('driverEmail', '==', me.email).onSnapshot(s => { db = { ...db, ot: s.docs.map(d => d.data()) }; emit(); }, onErr('ot')));
      if (isBack(me)) unsubs.push(col('ratings').where('at', '>=', historyCutoff().toISOString()).onSnapshot(s => { const mp = new Map(); s.docs.forEach(d => mp.set(d.id, d.data())); rateMaps.recent = mp; mergeRatings(); }, onErr('ratings')));
    }
    const deny = m => Object.assign(new Error(m), { deny: true });   // บัญชีใช้ไม่ได้จริง → ออกจากระบบ
    async function loadMe(fu) {
      const email = String(fu.email || '').toLowerCase();
      const ref = fs.collection('users').doc(email);
      // อ่านโปรไฟล์จากเซิร์ฟเวอร์ · อ่านไม่ได้ (เน็ตหลุด/Firestore ค้าง) → ใช้สำเนาในเครื่อง แต่ห้ามถือว่าเป็นผู้ใช้ใหม่
      // (เดิมอ่านพลาดแล้วสร้างโปรไฟล์ครูทับของเดิม → สิทธิ์แอดมินหาย)
      let snap = null, net = true;
      try { snap = await ref.get({ source: 'server' }); }
      catch (e) { if (fsBroken(e)) throw e; net = false; snap = await ref.get({ source: 'cache' }).catch(() => null); }
      let u = snap && snap.exists ? snap.data() : null;
      const isGoogle = (fu.providerData || []).some(p => p.providerId === 'google.com');
      if (!u) {
        const okDomain = isGoogle && (DOMAINS.some(d => email.endsWith('@' + d)) || BOOT.includes(email));
        if (!okDomain) throw deny('บัญชีนี้ยังไม่ได้รับอนุญาตให้ใช้งาน (ใช้ได้เฉพาะอีเมล @' + DOMAINS[0] + ' หรืออีเมลที่แอดมินเพิ่มไว้)');
        if (!net) throw new Error('เชื่อมต่อฐานข้อมูลไม่ได้ — ตรวจอินเทอร์เน็ตแล้วเข้าสู่ระบบใหม่อีกครั้ง');
        const nu = { email, name: fu.displayName || '', dept: '', phone: '', position: 'ครู', roles: BOOT.includes(email) ? ['teacher', 'admin', 'superadmin'] : ['teacher'], active: true, provider: 'google', needsProfile: true, createdAt: nowISO(), photoURL: fu.photoURL || '' };
        // สร้างเฉพาะเมื่อยังไม่มีจริง (ธุรกรรมอ่านจากเซิร์ฟเวอร์อีกครั้ง) — มีอยู่แล้ว = ใช้ของเดิม ไม่เขียนทับ
        u = await fs.runTransaction(async t => { const s = await t.get(ref); if (s.exists) return s.data(); t.set(ref, nu); return nu; });
      }
      if (!u.active) throw deny('บัญชีนี้ถูกปิดการใช้งาน กรุณาติดต่อแอดมิน');
      // ติดตามโปรไฟล์ตัวเอง (แยกจากตัวรับฟังข้อมูล ไม่ให้ startData ปิดทิ้ง)
      // แอดมินเปลี่ยนสิทธิ์ → โหลดข้อมูลตามสิทธิ์ใหม่ทันที · ปิดการใช้งาน → ออกจากระบบทันที
      stopProfile();
      profileUnsub = ref.onSnapshot(s => {
        if (!s.exists) return;
        const was = JSON.stringify(me && me.roles);
        me = s.data();
        if (me.active === false) { authError = 'บัญชีนี้ถูกปิดการใช้งาน กรุณาติดต่อแอดมิน'; auth.signOut(); return; }
        if (authState === 'in' && was !== JSON.stringify(me.roles)) startData();
        emit();
      }, onErr('profile'));
      return u;
    }
    async function callScript(action, payload) {
      if (!CFG.appsScriptUrl) throw new Error('ยังไม่ได้ตั้งค่าที่เก็บไฟล์ (Apps Script) กรุณาติดต่อแอดมิน');
      if (!auth.currentUser) throw new Error('กรุณาเข้าสู่ระบบใหม่');
      const idToken = await auth.currentUser.getIdToken();
      let res;
      try { res = await fetch(CFG.appsScriptUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, idToken, ...payload }) }); }
      catch (e) { throw new Error('เชื่อมต่อ Apps Script ไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'); }
      const data = await res.json().catch(() => ({ ok: false, error: 'Apps Script ตอบกลับผิดรูปแบบ' }));
      if (!data.ok) throw new Error(data.error || 'Apps Script ตอบกลับผิดพลาด');
      return data;
    }
    const fileCache = new Map();
    let noThumb = false;   // Apps Script ยังไม่ได้ Deploy รุ่นที่มีคำสั่ง thumb
    return {
      async start() {
        // โหลดโปรไฟล์หลังเข้าสู่ระบบ · ออกจากระบบเฉพาะบัญชีไม่ได้รับอนุญาต/ถูกปิด (e.deny)
        // ปัญหาชั่วคราว (เน็ตหลุด/เซิร์ฟเวอร์ช้า/Firestore ค้าง) → ไม่ออกจากระบบ: แสดงหน้ากำลังโหลด แล้วลองใหม่เอง
        // (เดิมสั่งออกจากระบบทุกครั้งที่โหลดไม่สำเร็จ → ครู/แอดมินหลุดออกจากระบบบ่อย และกดบันทึกช่วงนั้นแล้วระบบไม่รู้ว่าเป็นใคร)
        let tries = 0, timer = 0;
        const WAIT = [2, 4, 8, 15, 30];
        const enter = async fu => {
          clearTimeout(timer);
          stopAll(); stopProfile();
          if (!fu) { me = null; authState = 'out'; db = emptyDb(); emit(); return; }
          try { me = await loadMe(fu); tries = 0; authError = ''; authState = 'in'; setTimeout(() => { if (!healing) sessionStorage.removeItem(HEAL); }, 6e4); startData(); emit(); }
          catch (e) {
            stopProfile(); me = null;
            if (fsBroken(e)) { authError = ''; authState = 'loading'; emit(); if (await healFs()) return; authError = HEAL_MSG; authState = 'out'; emit(); return; }
            if (e && e.deny) { authError = e.message; authState = 'out'; await auth.signOut(); emit(); return; }
            console.warn('โหลดโปรไฟล์ไม่สำเร็จ — ลองใหม่', e);
            if (tries < WAIT.length) { authState = 'loading'; emit(); timer = setTimeout(() => { if (auth.currentUser && auth.currentUser.uid === fu.uid) enter(auth.currentUser); }, WAIT[tries++] * 1000); return; }
            tries = 0; authError = friendly(e).message + ' — กรุณาเข้าสู่ระบบอีกครั้ง'; authState = 'out'; await auth.signOut(); emit();
          }
        };
        // เน็ตกลับมา → ลองใหม่ทันที ไม่ต้องรอรอบถัดไป
        window.addEventListener('online', () => { if (authState === 'loading' && tries && auth.currentUser) enter(auth.currentUser); });
        auth.onAuthStateChanged(fu => { tries = 0; enter(fu); });
      },
      histState: () => histState,
      dataLoading: () => pend.size > 0,
      loadHistory,
      async put(col, id, data) {
        if (col === 'settings') return guard(fs.collection('config').doc('settings').set(strip(data)));
        const w = fs.collection(colName[col]).doc(id).set(strip(data));
        if (isOff()) { queueWrite(w); keepHistory(col, id, data); return; }
        await guard(timed(w));
        keepHistory(col, id, data);
      },
      // แก้เอกสารแบบธุรกรรม: อ่านฉบับล่าสุดจากเซิร์ฟเวอร์ → fn แก้ → เขียน
      // ถ้ามีเครื่องอื่นเขียนก่อน Firestore จะเรียก fn ใหม่กับข้อมูลล่าสุดเอง (ไม่มีการเขียนทับกัน)
      // fn ต้องไม่มี async และอาจถูกเรียกซ้ำ · also(col, id, data) = เขียนเอกสารอื่นในธุรกรรมเดียวกัน
      async update(col, id, fn) {
        const ref = fs.collection(colName[col]).doc(id);
        const offline = () => {
          const cur = (db[col] || []).find(x => x.id === id);
          if (!cur) throw new Error('ไม่มีอินเทอร์เน็ต และไม่พบข้อมูลในเครื่อง — ลองใหม่เมื่อมีสัญญาณ');
          const extra = [];
          const next = fn(clone(cur), (c, i, d) => extra.push([c, i, d]));
          extra.forEach(([c, i, d]) => queueWrite(fs.collection(colName[c]).doc(i).set(strip(d))));
          queueWrite(ref.set(strip(next)));
          keepHistory(col, id, next);
          return next;
        };
        if (isOff()) return offline();
        const next = await guard(timed(fs.runTransaction(async tx => {
          const s = await tx.get(ref);
          if (!s.exists) throw new Error('ไม่พบข้อมูล อาจถูกลบไปแล้ว');
          const extra = [];
          const next = fn(clone(s.data()), (c, i, d) => extra.push([c, i, d]));
          extra.forEach(([c, i, d]) => tx.set(fs.collection(colName[c]).doc(i), strip(d)));
          tx.set(ref, strip(next));
          return next;
        })).catch(e => { if (offErr(e)) return { __off: true }; throw e; }));
        if (next && next.__off) return offline();
        keepHistory(col, id, next);
        return next;
      },
      offline: () => isOff(),
      pendingWrites: () => pendingN,
      async getDoc(col, id) { const s = await guard(fs.collection(colName[col]).doc(id).get()); return s.exists ? s.data() : null; },
      async list(col) { const s = await guard(fs.collection(colName[col]).get()); return s.docs.map(d => d.data()); },
      async del(col, id) { return guard(fs.collection(colName[col]).doc(id).delete()); },
      async setCounter(y, n) { await guard(fs.collection('counters').doc(String(y)).set({ n })); },
      async getCounter(y) { const s = await guard(fs.collection('counters').doc(String(y)).get()); return (s.exists && s.data().n) || 0; },
      async nextId(d) {
        if (isOff()) throw new Error('ไม่มีอินเทอร์เน็ต — การสร้างงานใหม่ต้องใช้อินเทอร์เน็ต (ออกงานไปก่อนได้ แล้วบันทึกย้อนหลังภายใน 24 ชม. เมื่อมีสัญญาณ)');
        const y = beYear(d || new Date());
        const ref = fs.collection('counters').doc(String(y));
        const n = await guard(fs.runTransaction(async tx => { const s = await tx.get(ref); const v = ((s.exists && s.data().n) || 0) + 1; tx.set(ref, { n: v }); return v; }));
        return `VR-${y}-${String(n).padStart(4, '0')}`;
      },
      async loginGoogle() {
        authError = '';
        const p = new firebase.auth.GoogleAuthProvider();
        p.setCustomParameters({ prompt: 'select_account' });
        await auth.signInWithPopup(p);
      },
      async loginUsername(username, password) {
        authError = '';
        try { await auth.signInWithEmailAndPassword(emailOf(username), password); }
        catch (e) { throw new Error(/wrong-password|user-not-found|invalid-credential|invalid-login/.test(e.code || e.message) ? 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' : /too-many/.test(e.code || '') ? 'ลองผิดหลายครั้งเกินไป กรุณารอสักครู่' : e.message); }
      },
      async logout() { await auth.signOut(); },
      // สร้างบัญชี username ด้วยแอปสำรอง (ไม่ทำให้แอดมินหลุดจากระบบ)
      async createAccount({ username, password }) {
        const email = emailOf(username);
        const sec = firebase.apps.find(a => a.name === 'creator') || firebase.initializeApp(CFG.firebase, 'creator');
        try { await sec.auth().createUserWithEmailAndPassword(email, password); }
        catch (e) { if (!/email-already-in-use/.test(e.code || '')) throw new Error(/weak-password/.test(e.code || '') ? 'รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร' : e.message); throw new Error('ชื่อผู้ใช้นี้ถูกใช้แล้ว'); }
        finally { await sec.auth().signOut().catch(() => {}); }
        return email;
      },
      async setPassword(email, password) { await callScript('setpassword', { email, password }); },
      // แจ้งกลุ่ม LINE ทันที (Apps Script อ่านงานจริงจากฐานข้อมูลเองแล้วตัดสินใจว่าจะส่งไหม · ส่งไม่ถึงก็มีรอบตรวจทุก 10 นาทีสำรอง)
      notifyLine(id) { if (!CFG.appsScriptUrl || isOff()) return; callScript('line', { id }).catch(() => {}); },
      async changeOwnPassword(password) {
        try { await auth.currentUser.updatePassword(password); }
        catch (e) { throw new Error(/requires-recent-login/.test(e.code || '') ? 'กรุณาออกจากระบบแล้วเข้าใหม่ก่อนเปลี่ยนรหัสผ่าน' : /weak-password/.test(e.code || '') ? 'รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร' : e.message); }
        await fs.collection('users').doc(me.email).set({ mustChangePassword: false }, { merge: true });
      },
      // ส่งไฟล์ใหม่ (dataURL) ไป Google Drive ผ่าน Apps Script · ไฟล์ที่อัปโหลดแล้ว (drive:...) ส่งต่อตามเดิม
      // meta: kind = ประเภท (แยกโฟลเดอร์ใน Drive) · ref = เลขคำขอ/ชื่อรถ (ใช้ตั้งชื่อไฟล์) · label = คำอธิบายไฟล์
      async upload(files, meta = {}) {
        return Promise.all((files || []).map(async (f, i) => {
          const m = typeof f === 'string' && f.match(/^data:([^;]+);base64,(.+)$/);
          if (!m) return f;
          const r = await callScript('upload', { mime: m[1], data: m[2], kind: meta.kind || '', ref: meta.ref || '', label: meta.label || '', n: i + 1 });
          return 'drive:' + r.id;
        }));
      },
      // รูปจาก Drive: 1) แคชในหน่วยความจำ 2) แคชถาวรในเครื่อง (Cache Storage · เฉพาะรูปภาพ ไม่เก็บ PDF) 3) ดึงผ่าน Apps Script ครั้งละไม่เกิน 4 ไฟล์
      // small = รูปที่แสดงเล็ก → ขอ "รูปย่อ" (Apps Script รุ่นใหม่) · ถ้ามีรูปเต็มในเครื่องแล้วใช้รูปเต็มเลย
      // Apps Script รุ่นเก่ายังไม่มีคำสั่ง thumb → ใช้รูปเต็มแทนอัตโนมัติ (ไม่พัง)
      async fileUrl(ref, { small = false } = {}) {
        const s = String(ref || '');
        if (!s.startsWith('drive:')) return s;
        const id = s.slice(6);
        const toBlob = r => { const bin = atob(r.data), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new Blob([bytes], { type: r.mime }); };
        const full = () => {
          if (!fileCache.has(id)) fileCache.set(id, (async () => {
            let blob = await diskGet(id);
            if (!blob) {
              const r = await queued(() => callScript('file', { id }));
              blob = toBlob(r);
              if (/^image\//.test(r.mime)) diskPut(id, blob);
            }
            return URL.createObjectURL(blob);
          })().catch(e => { fileCache.delete(id); throw e; }));
          return fileCache.get(id);
        };
        if (!small || noThumb || /#pdf$/.test(id)) return full();
        if (fileCache.has(id)) return fileCache.get(id);        // มีรูปเต็มอยู่แล้ว
        const tk = 't:' + id;
        if (!fileCache.has(tk)) fileCache.set(tk, (async () => {
          let blob = await diskGet(id) || await diskGet('t-' + id);
          if (!blob) {
            let r;
            try { r = await queued(() => callScript('thumb', { id })); }
            catch (e) { if (/ไม่รู้จักคำสั่ง/.test(e.message || '')) { noThumb = true; return full(); } throw e; }
            blob = toBlob(r);
            if (/^image\//.test(r.mime)) diskPut(r.thumb ? 't-' + id : id, blob);
          }
          return URL.createObjectURL(blob);
        })().catch(e => { fileCache.delete(tk); throw e; }));
        return fileCache.get(tk);
      },
      reset() { location.reload(); }
    };
  }

  // ═══════════════════════ คำสั่งที่หน้าเว็บเรียกใช้ ═══════════════════════
  const H = (action, note = '') => ({ at: nowISO(), by: me.email, byName: me.name || me.email, action, note });
  const needAdmin = () => { if (!isAdmin(me)) throw new Error('เฉพาะแอดมินเท่านั้น'); };
  const driverEmailsOf = list => (list || []).map(a => (driver(a.driverId) || {}).email).filter(Boolean);
  // ปิดท้ายทุกครั้งที่บันทึกคำขอ: เวลาแก้ไข + สถานะรวม
  // driverEmails คำนวณใหม่เฉพาะแอดมิน (ผู้มอบหมายงาน) — กฎ Firestore ห้ามคนขับแตะฟิลด์นี้
  const finishReq = r => { r.updatedAt = nowISO(); const was = r.status; r.status = rollup(r); if (r.status === 'closed' && was !== 'closed') r.closedAt = nowISO(); if (isAdmin(me) || !r.driverEmails) r.driverEmails = driverEmailsOf(r.assignments); return r; };
  // ผูก/เปลี่ยนอีเมลคนขับ (เช่น สร้างบัญชีให้คนขับหลังอนุมัติงานไปแล้ว) → อัปเดต driverEmails ในงานที่ยังไม่จบ
  // ไม่งั้นคนขับกดออกเดินทาง/กลับถึงไม่ได้ เพราะกฎ Firestore ตรวจสิทธิ์คนขับจาก driverEmails
  async function syncDriverEmails(driverId, email) {
    if (!isAdmin(me) || !driverId) return;
    const emailOfA = a => a.driverId === driverId ? email : (driver(a.driverId) || {}).email;
    const open = db.requests.filter(r => ['approved', 'ontrip', 'returned'].includes(r.status) && (r.assignments || []).some(a => a.driverId === driverId));
    for (const r of open) {
      await A.update('requests', r.id, x => ({ ...x, driverEmails: (x.assignments || []).map(emailOfA).filter(Boolean), updatedAt: nowISO() }));
    }
  }
  // ผูกบัญชี (email) กับคนขับ (driverId) แบบหนึ่งต่อหนึ่ง: ถอดคนขับคนเดิมของบัญชีนี้ · ถอดบัญชีเดิมของคนขับคนนี้ · อัปเดต driverEmails ในงานที่ยังไม่จบ
  async function linkDriver(email, driverId) {
    for (const d of db.drivers.filter(d => d.email === email && d.id !== driverId)) {
      await A.put('drivers', d.id, { ...d, email: '', updatedAt: nowISO() });
      await syncDriverEmails(d.id, '');
    }
    const d = driverId && driver(driverId);
    if (!d) return;
    for (const o of db.users.filter(o => o.email !== email && (o.driverId === d.id || o.email === d.email) && o.driverId)) {
      if (o.driverId === d.id) await A.put('users', o.email, { ...o, driverId: '', updatedAt: nowISO() }).catch(() => {});   // บัญชีแอดมินอื่น (ไม่ใช่ผู้ดูแลสูงสุด) แก้ไม่ได้ → ข้าม
    }
    if (d.email !== email) { await A.put('drivers', d.id, { ...d, email, updatedAt: nowISO() }); await syncDriverEmails(d.id, email); }
  }
  // งานที่ออกทันที (ฉุกเฉิน/ซื้อของ/รถขยะ) ด้วยรถที่เอกสารหมดอายุ → บันทึกเตือนในประวัติ (แจ้งแอดมิน)
  // งานที่คนขับเปิดเอง: ใช้อีเมลบัญชีที่เข้าสู่ระบบ (ตรงกับกฎ Firestore เสมอ แม้ข้อมูลคนขับเก็บอีเมลเดิมไว้) · แอดมินบันทึกแทน = อีเมลในข้อมูลคนขับ
  const selfEmail = d => (me && !isAdmin(me) ? String(me.email || '').toLowerCase() : String((d && d.email) || ''));
  // ซ่อมการผูกบัญชีคนขับ: บัญชีที่ผูก driverId ไว้ แต่ข้อมูลคนขับเก็บอีเมลไม่ตรง → ปรับให้ตรง (งานที่จัดแล้วกดออก/ถึงได้)
  async function healDriverLinks() {
    if (!isAdmin(me)) return 0;
    let n = 0;
    for (const u of db.users.filter(u => u.active !== false && has(u, 'driver') && u.driverId)) {
      const d = driver(u.driverId);
      if (d && String(d.email || '').toLowerCase() !== String(u.email).toLowerCase()) { await linkDriver(u.email, d.id); n++; }
    }
    // งานที่กลับแล้ว/ปิดแล้วในช่วง 45 วัน ที่ driverEmails ไม่มีอีเมลคนขับปัจจุบัน (เช่น งานที่เปิดเองก่อนแก้การผูกบัญชี)
    // → คนขับบันทึกค่าใช้จ่ายย้อนหลังไม่ได้ (permission-denied) · เติมอีเมลที่ขาด (ไม่ลบของเดิม)
    const since = Date.now() - 45 * DAY;
    for (const r of db.requests.filter(r => ['returned', 'closed'].includes(r.status) && new Date(r.endAt) >= since)) {
      const need = driverEmailsOf(r.assignments), have = r.driverEmails || [];
      if (need.some(e => !have.includes(e))) {
        await A.update('requests', r.id, x => ({ ...x, driverEmails: [...new Set([...(x.driverEmails || []), ...driverEmailsOf(x.assignments)])], updatedAt: nowISO() })).catch(er => console.warn('heal driverEmails', r.id, er));
      }
    }
    return n;
  }
  const lineNotify = id => { try { if (A && A.notifyLine) A.notifyLine(id); } catch (e) { /* ไม่กระทบการบันทึก */ } };
  const createReq = r => { (r.assignments || []).forEach(a => { if (a.status === 'ontrip') { const dw = docWarn(a.vehicleId); if (dw) r.history.push(H('docwarn', `${(vehicle(a.vehicleId) || {}).name || ''}: ${dw}`)); } }); return A.put('requests', r.id, finishReq(r)).then(() => r); };
  // แก้คำขอที่มีอยู่: ใช้ข้อมูลล่าสุดจากฐานข้อมูลกลางเสมอ (ธุรกรรม) → หลายเครื่องกดพร้อมกันไม่ทับกัน
  // fn(r, also) แก้ r แล้วคืนค่า · ตรวจสิทธิ์/สถานะใน fn อีกครั้งเพราะข้อมูลอาจเปลี่ยนจากเครื่องอื่น
  const mutateReq = (id, fn) => A.update('requests', id, (r, also) => finishReq(fn(r, also) || r));
  const MEMO = id => ({ kind: 'memo', ref: id, label: 'บันทึกข้อความ' });
  const cleanReqInput = (x) => ({
    category: String(x.category || ''), categoryOther: x.category === 'other' ? String(x.categoryOther || '').trim() : '',
    purpose: String(x.purpose || '').trim(), project: String(x.project || '').trim(),
    destinations: (x.destinations || []).map(d => ({ id: d.id || uid('pl'), name: d.name, address: d.address || '', province: d.province || '', lat: d.lat ?? null, lng: d.lng ?? null, km: +d.km || 0, mins: +d.mins || 0 })),
    totalKm: +x.totalKm || 0, totalMins: +x.totalMins || 0,
    startAt: new Date(x.startAt).toISOString(), endAt: new Date(x.endAt).toISOString(),
    ...(() => {
      const one = sameDay(x.startAt, x.endAt) || (['day', 'drop', 'pick', 'oneway'].includes(x.tripType) && pastMidnight(x.startAt, x.endAt));
      // วันเดียว: ไป-กลับ หรือ ไปส่ง/รับอย่างเดียว · หลายวัน: ค้างคืน หรือ ไป-กลับทุกวัน
      // แบบฟอร์มส่งค่า drop / pick มา (หรือ oneway + onewayDir จากข้อมูลเดิม)
      const ow = ['drop', 'pick', 'oneway'].includes(x.tripType);
      const t = one ? (ow ? 'oneway' : 'day') : (x.tripType === 'daily' ? 'daily' : 'overnight');
      const dir = t === 'oneway' ? (x.tripType === 'pick' || (x.tripType === 'oneway' && x.onewayDir === 'pick') ? 'pick' : 'drop') : '';
      return { tripType: t, onewayDir: dir, overnight: t === 'overnight', lodging: t === 'overnight' ? String(x.lodging || '').trim() : '' };
    })(),
    teachers: +x.teachers || 0, students: +x.students || 0, others: +x.others || 0, passengerNames: String(x.passengerNames || '').trim(),
    pickup: String(x.pickup || '').trim(), contactPhone: String(x.contactPhone || '').trim(), note: String(x.note || '').trim(), attachments: x.attachments || []
  });
  // กฎขอล่วงหน้า: งานประจำ = อย่างน้อย quickHours ชั่วโมง · หมวดอื่น = อย่างน้อย leadDays วัน
  // วันเดินทางที่เร็วที่สุดที่ยังจองได้: ก่อนเวลาปิดรับจอง (ตั้งค่า → bookCutoff, ค่าเริ่มต้น 16.20) = พรุ่งนี้ · หลังจากนั้น = มะรืนนี้
  const DEFAULT_CUTOFF = '16:20';
  function cutoffMin() { const m = String((db.settings || {}).bookCutoff || DEFAULT_CUTOFF).match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : 16 * 60 + 20; }
  const cutoffText = () => { const n = cutoffMin(); return `${Math.floor(n / 60)}.${String(n % 60).padStart(2, '0')}`; };   // เช่น "16.20"
  function earliestTripDay(now = new Date()) { const d = startOfDay(now); d.setDate(d.getDate() + (now.getHours() * 60 + now.getMinutes() < cutoffMin() ? 1 : 2)); return d; }
  function checkLead(x) {
    const day = startOfDay(x.startAt);
    if (day < earliestTripDay()) {
      const due = new Date(day); due.setDate(due.getDate() - 1);
      const th = d => d.toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'short' });
      throw new Error(`ไป${th(day)} ต้องจองภายใน${th(due)} เวลา ${cutoffText()} น. — เลยเวลาจองแล้ว กรุณาโทรหาแอดมิน`);
    }
  }
  // แยกคำขอเป็นหลายงาน: ขาส่ง + ขารับ (droppick) · ไป-กลับทุกวัน = งานรายวัน (เวลาแต่ละวันปรับได้)
  // คืน { kind, legs: [{ startAt, endAt, tripType, onewayDir, label }] } หรือ null (งานเดียว)
  const ymdOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  function splitLegs(input, x) {
    if (input.tripType === 'droppick') {
      const ps = new Date(input.pickStart), pe = new Date(input.pickEnd);
      if (isNaN(ps) || isNaN(pe)) throw new Error('กรุณาระบุวันและเวลาขารับกลับ');
      if (pe <= ps) throw new Error('ขารับกลับ: เวลากลับถึงต้องหลังเวลารถออก');
      if (ps < new Date(x.endAt)) throw new Error('ขารับกลับต้องออกหลังรถกลับจากขาไปส่ง');
      return { kind: 'droppick', legs: [
        { startAt: x.startAt, endAt: x.endAt, tripType: 'oneway', onewayDir: 'drop', label: 'ขาไปส่ง' },
        { startAt: ps.toISOString(), endAt: pe.toISOString(), tripType: 'oneway', onewayDir: 'pick', label: 'ขารับกลับ' }] };
    }
    if (x.tripType === 'daily') {
      const s0 = new Date(x.startAt), e0 = new Date(x.endAt), hm = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      const over = new Map((input.dayTimes || []).map(t => [t.date, t]));
      const legs = [];
      for (const d = startOfDay(s0); d <= e0 && legs.length < 60; d.setDate(d.getDate() + 1)) {
        const k = ymdOf(d), o = over.get(k) || {};
        const a = new Date(`${k}T${o.s || hm(s0)}`), b = new Date(`${k}T${o.e || hm(e0)}`);
        if (!(b > a)) throw new Error(`${d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })}: เวลากลับต้องหลังเวลาออก`);
        legs.push({ startAt: a.toISOString(), endAt: b.toISOString(), tripType: 'day', onewayDir: '' });
      }
      return { kind: 'daily', legs: legs.map((l, i) => ({ ...l, label: `วันที่ ${i + 1}/${legs.length}` })) };
    }
    return null;
  }
  // งานอื่นในชุดเดียวกัน (เรียงตามลำดับ)
  // ใช้รถร่วมกัน: เที่ยวหลักของคำขอ · คำขอที่นั่งไปด้วย · รถ/คนขับที่ใช้จริง (คำขอที่นั่งไปด้วย = ของเที่ยวหลัก)
  const rideHost = r => r && r.ride ? request(r.ride.hostId) || null : null;
  const ridersOf = r => r ? (rideMap().get(r.id) || []) : [];
  // แผนเที่ยวรวม (เที่ยวหลัก + คำขอที่ใช้รถร่วม): เวลาออก/กลับที่นัดไปพร้อมกัน + ลำดับการส่ง (เก็บที่เที่ยวหลัก h.rideplan)
  // ยังไม่ได้นัด = ออกเร็วสุด/กลับช้าสุดของทุกคำขอ · ลำดับเริ่มต้น = เที่ยวหลักก่อน แล้วตามลำดับที่จัด
  function ridePlan(r) {
    if (!r || (r.ride && r._rideLost)) return null;
    const h = r.ride ? rideHost(r) : r; if (!h) return null;
    const rs = ridersOf(h); if (!rs.length) return null;
    const all = [h, ...rs], p = h.rideplan || {};
    const ids = (p.order || []).filter((id, k, a) => a.indexOf(id) === k && all.some(x => x.id === id));
    all.forEach(x => { if (!ids.includes(x.id)) ids.push(x.id); });
    const t = (f, k) => new Date(f(...all.map(x => +new Date(x[k])))).toISOString();
    return { host: h, departAt: p.departAt || t(Math.min, 'startAt'), backAt: p.backAt || t(Math.max, 'endAt'), set: !!(p.departAt && p.backAt), order: ids.map(id => all.find(x => x.id === id)), byName: p.byName || '', at: p.at || '' };
  }
  // ตรวจ + จัดรูปแผน (เวลาออกก่อนกลับ · ห่างไม่เกิน 24 ชม. · ลำดับเป็นรหัสคำขอ)
  function cleanPlan(pl, ids) {
    const s = new Date(pl.departAt), e = new Date(pl.backAt);
    if (isNaN(s) || isNaN(e)) throw new Error('กรุณาระบุเวลาออกและเวลากลับของเที่ยวรวม');
    if (e <= s) throw new Error('เวลากลับของเที่ยวรวมต้องหลังเวลาออก');
    if (e - s > 864e5) throw new Error('เที่ยวรวมนานเกิน 24 ชั่วโมง — ตรวจเวลาอีกครั้ง');
    const order = (pl.order || []).filter(id => ids.includes(id)); ids.forEach(id => { if (!order.includes(id)) order.push(id); });
    return { departAt: s.toISOString(), backAt: e.toISOString(), order, at: nowISO(), by: me.email, byName: me.name || me.email };
  }
  const hm = x => { const d = new Date(x); return `${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`; };
  const asgOf = r => { const h = rideHost(r); if (!h || r._rideLost) return (r && r.assignments) || []; const as = h.assignments || []; const m = as.filter(a => a.vehicleId === r.ride.vehicleId); return m.length ? m : as; };
  const groupOf = r => r && r.group ? db.requests.filter(x => x.group && x.group.id === r.group.id).sort((a, b) => (a.group.idx || 0) - (b.group.idx || 0)) : (r ? [r] : []);
  const checkCat = x => { if (!x.category) throw new Error('กรุณาเลือกหมวดงาน'); if (x.category === 'other' && !x.categoryOther) throw new Error('กรุณาระบุหมวดงาน (อื่น ๆ)'); };
  async function rememberPlaces(dests) {
    for (const d of dests) {
      if (!d.name) continue;
      const ex = db.places.find(p => p.name === d.name);
      const p = ex ? { ...ex, usedAt: nowISO(), count: (ex.count || 0) + 1, km: d.km || ex.km, mins: d.mins || ex.mins, lat: d.lat ?? ex.lat, lng: d.lng ?? ex.lng, address: d.address || ex.address, province: d.province || ex.province }
        : { id: uid('p'), name: d.name, address: d.address || '', province: d.province || '', lat: d.lat ?? null, lng: d.lng ?? null, km: d.km || 0, mins: d.mins || 0, count: 1, usedAt: nowISO() };
      await A.put('places', p.id, p).catch(e => console.warn('จำสถานที่ไม่สำเร็จ', e));
    }
  }

  const api = {
    LOCAL, ROLES, STATUS, ASSIGN, VSTATE, KINDS, PASSENGER_KINDS, FEATURES, EXPENSE, PAY, FUEL_BRANDS, RATE_KEYS, DEPTS, DOMAINS, UDOMAIN,
    get db() { return db; }, get me() { return me; }, get authState() { return authState; }, get authError() { return authError; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    start() { A = LOCAL ? makeLocal() : makeCloud(); return A.start(); },
    reset() { A.reset(); },
    // ค้นหา
    vehicle, driver, user, request, has, isAdmin, isSuper, isExec, isDriver, isBack, isOnlyDriver, driverOfUser, emailOf, usernameOf, isUsernameEmail,
    categories, catOf, catName, CAT_ICONS, DEFAULT_CATS,
    vehicleState, vehicleConflicts, driverConflicts, rideHost, ridersOf, asgOf, ridePlan, destName, passengers, seatsOf, overlap, sameDay, rollup,
    SUB_REASONS, isTemp, leaveOf, leaveJobs,
    TRIP, TRIP_UI, tripType, tripUI, pastMidnight, LATE_BACK_MIN, tripLabel, windows, tripTag, paxText,
    DEFAULT_QUICK, isQuickCat, quickHours, earliestTripDay, cutoffText, isOutside, needsMemo, memoDebts, userByName,
    needsSign, memoSigners, signerRoles, needsMySign,
    // ลายเซ็น: อ่านจากแคช (ใช้ตอนวาดเอกสาร) / โหลดล่วงหน้า / บันทึกของตัวเอง
    sigOf: email => sigCache.get(String(email || '').toLowerCase()) || null,
    async loadSignatures(emails) {
      const todo = [...new Set((emails || []).filter(Boolean).map(e => e.toLowerCase()))].filter(e => !sigCache.has(e));
      await Promise.all(todo.map(async e => { try { const d = await A.getDoc('signatures', e); sigCache.set(e, d && d.img ? d.img : null); } catch (err) { sigCache.set(e, null); } }));
    },
    async saveSignature(img) {
      if (!me) throw new Error('กรุณาเข้าสู่ระบบ');
      if (!/^data:image\/png;base64,/.test(img || '') || img.length > 280000) throw new Error('ลายเซ็นไม่ถูกต้อง กรุณาเซ็นใหม่');
      const at = nowISO();
      await A.put('signatures', me.email, { email: me.email, img, at });
      sigCache.set(me.email, img);
      const u = { ...me, sigAt: at, updatedAt: at };
      await A.put('users', me.email, u); me = u; emit();
    },
    // ลงนามอิเล็กทรอนิกส์ในบันทึกข้อความ (หัวหน้างานยานพาหนะ / รองผู้อำนวยการ) — ลงได้หลายคำขอพร้อมกัน
    async esign(ids, role, { decision = 'allow', note = '' } = {}) {
      if (!signerRoles(me).includes(role)) throw new Error('บัญชีนี้ไม่ได้ถูกกำหนดเป็นผู้ลงนามในตำแหน่งนี้ (ตั้งค่า → บันทึกข้อความขอใช้รถ)');
      if (!me.sigAt) throw new Error('กรุณาเซ็นชื่อในหน้าโปรไฟล์ก่อน');
      if (role === 'deputy' && decision === 'deny' && !String(note).trim()) throw new Error('กรุณาระบุเหตุผลที่ไม่อนุญาต');
      let n = 0;
      for (const id of ids) {
        await mutateReq(id, r => {
          if (!needsMySign(r, role)) return r;
          r.esign = { ...(r.esign || {}), [role]: { email: me.email, name: me.name || me.email, position: me.position || '', at: nowISO(), ...(role === 'deputy' ? { decision, note: String(note).trim() } : {}) } };
          r.history.push(H('esign', role === 'head' ? 'หัวหน้างานยานพาหนะลงนาม' : `รองผู้อำนวยการลงนาม: ${decision === 'deny' ? 'ไม่อนุญาต' : 'อนุญาต'}${note ? ' · ' + note : ''}`));
          n++; return r;
        });
      }
      return n;
    },
    notifications, markSeen, pendingRatings,
    // ข้อมูลย้อนหลัง (เก่ากว่า ~13 เดือน): หน้าที่ต้องใช้ข้อมูลตั้งแต่วันที่ from เรียกฟังก์ชันนี้ตอนสร้างหน้า
    // คืนค่า true = ยังโหลดไม่เสร็จ (ให้หน้าแสดงว่ากำลังโหลด) · โหลดเสร็จระบบแจ้งให้หน้าวาดใหม่เอง
    // กำลังรอข้อมูล: ชุดแรกหลังเข้าสู่ระบบ · ข้อมูลย้อนหลัง
    dataLoading: () => !!(A && A.dataLoading && A.dataLoading()),
    offline: () => !!(A && A.offline && A.offline()),
    pendingWrites: () => (A && A.pendingWrites ? A.pendingWrites() : 0),
    histLoading: () => !!(A && A.histState() === 'loading'),
    needHistory(from) {
      if (!A || !me || !isBack(me)) return false;
      const st = A.histState();
      if (st === 'done') return false;
      if (st === 'loading') return true;
      if (from && new Date(from) >= historyCutoff()) return false;
      setTimeout(() => A.loadHistory(), 0);   // ไม่เรียกระหว่างวาดหน้า
      return true;
    },
    // เรียงคำขอ: ส่งคำขอล่าสุดก่อน (ไม่มีวันที่ส่ง → ใช้วันเดินทาง)
    byNewest: (a, b) => String(b.createdAt || b.startAt || '').localeCompare(String(a.createdAt || a.startAt || '')),
    myRequests: () => me ? db.requests.filter(r => r.requester && r.requester.email === me.email).sort((a, b) => String(b.createdAt || b.startAt || '').localeCompare(String(a.createdAt || a.startAt || ''))) : [],
    // ── เข้าสู่ระบบ ──
    loginGoogle: email => A.loginGoogle(email),
    loginUsername: (u, p) => A.loginUsername(u, p),
    logout: () => { diskClear(); return A.logout(); },   // ออกจากระบบ = ล้างรูปที่แคชไว้ (เครื่องใช้ร่วมกัน)
    // โหลดรูปที่ใช้บ่อยไว้ล่วงหน้าตอนว่าง (รูปรถ คนขับ คณะทำงาน) → เปิดหน้าไหนก็ขึ้นทันที
    warmImages() {
      if (LOCAL || !me) return;
      const ok = x => typeof x === 'string' && x.startsWith('drive:');
      // รูปคนขับ/คณะทำงาน แสดงเป็นวงกลมเล็ก → โหลดรูปย่อ · รูปรถแสดงใหญ่ → รูปเต็ม
      [...new Set([...db.drivers.map(d => d.photo), ...((db.settings.committee || []).map(c => c.photo))].filter(ok))].forEach(ref => A.fileUrl(ref, { small: true }).catch(() => {}));
      [...new Set(db.vehicles.map(v => (v.photos || [])[0]).filter(ok))].forEach(ref => A.fileUrl(ref).catch(() => {}));
    },
    changeOwnPassword: p => A.changeOwnPassword(p),
    async saveProfile(data) {
      const u = { ...me, name: String(data.name || '').trim(), dept: data.dept || '', phone: String(data.phone || '').trim(), position: String(data.position || '').trim(), needsProfile: false, updatedAt: nowISO() };
      await A.put('users', u.email, u); me = u; emit();
    },
    // ── ไฟล์ ──
    upload: files => A.upload(files), fileUrl: (ref, opts) => A.fileUrl(ref, opts),
    // ── คำขอใช้รถ ──
    async submitRequest(input) {
      const x = cleanReqInput(input);
      checkCat(x);
      const debts = memoDebts(me.email);
      if (debts.length) throw new Error(`ยังขอใช้รถไม่ได้ — มีคำขอที่ค้างบันทึกข้อความ: ${debts.map(r => r.id).join(', ')} กรุณาแนบให้เรียบร้อยก่อน`);
      checkLead(x);
      if (new Date(x.endAt) <= new Date(x.startAt)) throw new Error('เวลากลับต้องหลังเวลาออกเดินทาง');
      if (!isQuickCat(x.category) && !(x.attachments || []).length) throw new Error('กรุณาแนบบันทึกข้อความขออนุญาตใช้รถ');
      // ออกเลขคำขอก่อน เพื่อตั้งชื่อไฟล์บันทึกข้อความใน Drive ด้วยเลขคำขอ (ค้นในโฟลเดอร์ได้ง่าย)
      const sp = splitLegs(input, x);
      const id = await A.nextId(x.startAt);
      x.attachments = await A.upload(x.attachments, MEMO(id));
      const base = { ...x, requester: { email: me.email, name: me.name, dept: me.dept, phone: me.phone }, status: 'pending', emergency: false, createdBy: me.email, decision: null, assignments: [], expenses: [] };
      if (!sp) {
        const r = { id, createdAt: nowISO(), ...base, history: [H('submit')] };
        await createReq(r); rememberPlaces(x.destinations);
        return r;
      }
      // งานชุด: แต่ละขา/วันเป็นคำขอของตัวเอง (คนขับกดออก/ถึงทีละงาน · รถว่างระหว่างขา) ใช้บันทึกข้อความฉบับเดียวกัน
      const gid = uid('g'), out = [];
      for (let i = 0; i < sp.legs.length; i++) {
        const L = sp.legs[i], rid = i ? await A.nextId(L.startAt) : id;
        const r = { id: rid, createdAt: nowISO(), ...base, startAt: L.startAt, endAt: L.endAt, tripType: L.tripType, onewayDir: L.onewayDir, overnight: false, lodging: '',
          group: { id: gid, kind: sp.kind, idx: i + 1, n: sp.legs.length, label: L.label }, history: [H('submit', `${L.label} · ชุด ${sp.legs.length} งาน`)] };
        await createReq(r); out.push(r);
      }
      rememberPlaces(x.destinations);
      out[0].groupIds = out.map(r => r.id);
      return out[0];
    },
    async updateRequest(id, input) {
      if (!me) throw new Error('หลุดจากระบบ — กรุณาเข้าสู่ระบบอีกครั้ง แล้วบันทึกใหม่');
      const admin = isAdmin(me);
      const canEdit = r => admin || (r.requester.email === me.email && ['pending', 'revise'].includes(r.status));
      const EDIT_MSG = 'แก้ไขได้เฉพาะคำขอที่ยังรอตรวจสอบหรือถูกส่งกลับให้แก้ไข';
      const cur = request(id);
      if (!cur) throw new Error('ไม่พบคำขอ');
      if (!canEdit(cur)) throw new Error(EDIT_MSG);
      if (input.tripType === 'droppick' || (input.tripType === 'daily' && cur.group)) throw new Error('เปลี่ยนเป็นแบบนี้ในคำขอเดิมไม่ได้ — ยกเลิกแล้วส่งคำขอใหม่');
      const x = cleanReqInput(input);
      checkCat(x);
      // แก้ไขคำขอเดิม (เช่น แอดมินส่งกลับให้แก้) ไม่ติดกติกาเวลาปิดรับจอง — ตรวจเฉพาะเมื่อเลื่อนวันเดินทางให้เร็วขึ้น
      if (!admin && startOfDay(x.startAt) < startOfDay(cur.startAt)) checkLead(x);
      x.attachments = await A.upload(x.attachments, MEMO(id));
      const r = await mutateReq(id, r => {
        if (!canEdit(r)) throw new Error(EDIT_MSG + ' (สถานะเพิ่งเปลี่ยน)');
        const wasRevise = r.status === 'revise';
        Object.assign(r, x);
        if (!admin || r.requester.email === me.email) { if (wasRevise) r.status = 'pending'; r.history.push(H(wasRevise ? 'resubmit' : 'edit')); }
        else r.history.push(H('edit', 'แอดมินแก้ไขข้อมูลคำขอ'));
        return r;
      });
      rememberPlaces(x.destinations);
      return r;
    },
    // แนบบันทึกข้อความตามหลัง (ผู้ขอ หรือแอดมิน) — ใช้กับคำขอที่แอดมินบันทึกแทนกรณีเร่งด่วน
    async attachMemo(id, files) {
      const check = r => {
        if (!r) throw new Error('ไม่พบคำขอ');
        if (r.requester.email !== me.email && !isAdmin(me)) throw new Error('ไม่มีสิทธิ์แนบไฟล์ในคำขอนี้');
        if (['cancelled', 'rejected'].includes(r.status)) throw new Error('คำขอนี้ยกเลิก/ไม่อนุมัติแล้ว');
      };
      check(request(id));
      if (!(files || []).length) throw new Error('กรุณาเลือกไฟล์บันทึกข้อความ');
      const refs = await A.upload(files, MEMO(id));
      return mutateReq(id, r => {
        check(r);
        r.attachments = [...(r.attachments || []), ...refs];
        r.history.push(H('memo', 'แนบบันทึกข้อความตามหลัง'));
        return r;
      });
    },
    // แอดมินแนบบันทึกข้อความฉบับลงนามครบ (ผู้ขอ · หัวหน้างานยานพาหนะ · รองผู้อำนวยการ) เก็บเป็นหลักฐานของฝ่าย
    async attachSigned(id, files) {
      needAdmin();
      if (!(files || []).length) throw new Error('กรุณาเลือกไฟล์ที่สแกน');
      const refs = await A.upload(files, { kind: 'memo', ref: id, label: 'บันทึกอนุมัติลงนาม' });
      return mutateReq(id, r => { r.signed = [...(r.signed || []), ...refs]; r.history.push(H('signed', 'แนบบันทึกข้อความฉบับลงนาม')); return r; });
    },
    async removeSigned(id, ref) {
      needAdmin();
      return mutateReq(id, r => { r.signed = (r.signed || []).filter(x => x !== ref); r.history.push(H('signed', 'ลบไฟล์ฉบับลงนาม 1 ไฟล์')); return r; });
    },
    // แอดมินยกเว้นบันทึกข้อความ (เช่น ผู้อำนวยการสั่งการด้วยวาจา / บุคคลภายนอก) — ต้องระบุเหตุผล
    async waiveMemo(id, note) {
      needAdmin();
      note = String(note || '').trim();
      if (!note) throw new Error('กรุณาระบุเหตุผลที่ยกเว้น');
      return mutateReq(id, r => {
        if (!needsMemo(r)) throw new Error('คำขอนี้ไม่ได้ค้างบันทึกข้อความ');
        r.memoWaived = { by: me.email, byName: me.name || me.email, at: nowISO(), note };
        r.history.push(H('memowaive', note));
        return r;
      });
    },
    async cancelRequest(id, reason) {
      const check = r => {
        if (!r) throw new Error('ไม่พบคำขอ');
        if (r.requester.email !== me.email && !isAdmin(me)) throw new Error('ไม่มีสิทธิ์ยกเลิกคำขอนี้');
        if (!['pending', 'revise', 'approved'].includes(r.status) || (r.assignments || []).some(a => a.status !== 'assigned')) throw new Error('ยกเลิกไม่ได้ เพราะรถออกเดินทางแล้ว');
        if (!isAdmin(me) && Date.now() >= new Date(r.startAt).getTime()) throw new Error('ถึงเวลาเดินทางแล้ว ยกเลิกเองไม่ได้ — ติดต่อแอดมิน');
      };
      check(request(id));
      return mutateReq(id, r => {
        check(r);
        r.status = 'cancelled'; r.cancel = { at: nowISO(), by: me.email, reason: String(reason || '').trim() };
        r.history.push(H('cancel', reason));
        return r;
      });
    },
    // ผู้ขอ: ขอแก้ไขข้อมูลคำขอที่อนุมัติแล้ว (วันเวลา จำนวนคน ฯลฯ) + เหตุผล → แอดมินพิจารณาอีกครั้ง
    async requestChange(id, data, reason) {
      reason = String(reason || '').trim();
      if (!reason) throw new Error('กรุณาระบุเหตุผลที่ขอแก้ไข');
      const KEYS = ['startAt', 'endAt', 'tripType', 'teachers', 'students', 'others', 'passengerNames', 'pickup', 'contactPhone', 'note'];
      const d = {}; KEYS.forEach(k => { if (data[k] !== undefined) d[k] = typeof data[k] === 'string' ? data[k].trim() : data[k]; });
      ['teachers', 'students', 'others'].forEach(k => { if (d[k] !== undefined) d[k] = Math.max(0, +d[k] || 0); });
      if (d.startAt && d.endAt && new Date(d.endAt) <= new Date(d.startAt)) throw new Error('เวลากลับต้องหลังเวลาออกเดินทาง');
      const check = r => {
        if (!r) throw new Error('ไม่พบคำขอ');
        if (r.requester.email !== me.email) throw new Error('ขอแก้ไขได้เฉพาะคำขอของตัวเอง');
        if (r.status !== 'approved' || (r.assignments || []).some(a => a.status !== 'assigned')) throw new Error('ขอแก้ไขได้เฉพาะคำขอที่อนุมัติแล้วและรถยังไม่ออกเดินทาง');
        if (Date.now() >= new Date(r.startAt).getTime()) throw new Error('ถึงเวลาเดินทางแล้ว ขอแก้ไขข้อมูลไม่ได้');
        if (r.changeReq && r.changeReq.status === 'pending') throw new Error('มีคำขอแก้ไขที่รอแอดมินพิจารณาอยู่แล้ว');
      };
      const r0 = request(id); check(r0);
      const changed = Object.keys(d).filter(k => String(d[k] ?? '') !== String(r0[k] ?? ''));
      if (!changed.length) throw new Error('ยังไม่ได้เปลี่ยนแปลงข้อมูลใด');
      const pick = (o, ks) => ks.reduce((m, k) => { m[k] = o[k] ?? ''; return m; }, {});
      return mutateReq(id, r => {
        check(r);
        r.changeReq = { status: 'pending', at: nowISO(), by: me.email, byName: me.name || me.email, reason, data: pick(d, changed), before: pick(r, changed) };
        r.history.push(H('changereq', reason));
        return r;
      });
    },
    // แอดมิน: อนุมัติ / ไม่อนุมัติ คำขอแก้ไขข้อมูล
    async decideChange(id, ok, note = '') {
      needAdmin();
      note = String(note || '').trim();
      if (!ok && !note) throw new Error('กรุณาระบุเหตุผลที่ไม่อนุมัติการแก้ไข');
      return mutateReq(id, r => {
        const cr = r.changeReq;
        if (!cr || cr.status !== 'pending') throw new Error('ไม่มีคำขอแก้ไขที่รอพิจารณา');
        if (ok) Object.assign(r, cr.data);
        r.changeReq = { ...cr, status: ok ? 'approved' : 'rejected', decidedAt: nowISO(), decidedBy: me.email, decidedByName: me.name || me.email, note };
        r.history.push(H(ok ? 'changeok' : 'changeno', note || (ok ? 'แก้ไขตามที่ขอ' : '')));
        return r;
      });
    },
    // แอดมิน: อนุมัติ (มอบหมายรถหลายคัน) / ไม่อนุมัติ / ส่งกลับให้แก้ไข
    async decide(id, { action, note, assignments, category, categoryOther, waitMode, ride }) {
      needAdmin();
      if (!request(id)) throw new Error('ไม่พบคำขอ');
      note = String(note || '').trim();
      let plan = null;   // ใช้รถร่วม: เวลานัดออก/กลับรวม + ลำดับส่ง → บันทึกที่เที่ยวหลักหลังบันทึกคำขอนี้
      const out = await mutateReq(id, r => {
        if (category) { if (category === 'other' && !String(categoryOther || '').trim()) throw new Error('กรุณาระบุหมวดงาน (อื่น ๆ)'); if (category !== r.category || (categoryOther || '') !== (r.categoryOther || '')) { const was = catName(r); r.category = category; r.categoryOther = category === 'other' ? String(categoryOther).trim() : ''; r.history.push(H('edit', `แอดมินเปลี่ยนหมวดงาน: ${was} → ${catName(r)}`)); } }
        if (action === 'approve' && ride && ride.hostId) {
          // ใช้รถร่วมกับเที่ยวหลัก: ไม่มีรถ/คนขับของตัวเอง (คนขับเห็นในงานของเที่ยวหลัก)
          const h = request(ride.hostId);
          if (!h || !blocking(h)) throw new Error('เที่ยวหลักต้องเป็นงานที่อนุมัติแล้ว');
          if (h.ride) throw new Error(`${h.id} ใช้รถร่วมกับ ${h.ride.hostId} อยู่แล้ว — เลือก ${h.ride.hostId} เป็นเที่ยวหลักแทน`);
          if (h.id === r.id) throw new Error('เลือกเที่ยวหลักเป็นคำขอนี้เองไม่ได้');
          if ((rideMap().get(r.id) || []).length) throw new Error('คำขอนี้เป็นเที่ยวหลักของคำขออื่นอยู่ — ยกเลิกการใช้รถร่วมของคำขอเหล่านั้นก่อน');
          const ha = (h.assignments || []).find(a => a.vehicleId === ride.vehicleId) || (h.assignments || [])[0];
          if (!ha) throw new Error('เที่ยวหลักยังไม่ได้จัดรถ');
          if ((r.assignments || []).some(a => a.status !== 'assigned')) throw new Error('รถของคำขอนี้ออกเดินทางไปแล้ว — เปลี่ยนเป็นใช้รถร่วมไม่ได้');
          if (ride.plan) plan = cleanPlan(ride.plan, [h.id, ...ridersOf(h).filter(x => x.id !== r.id).map(x => x.id), r.id]);
          const was = r.status;
          r.assignments = [];
          r.ride = { hostId: h.id, vehicleId: ha.vehicleId, at: nowISO(), by: me.email, byName: me.name || me.email };
          r.status = 'approved';
          if (waitMode !== undefined) r.waitMode = ['stay', 'call'].includes(waitMode) ? waitMode : '';
          r.decision = { by: me.email, byName: me.name, at: nowISO(), action: 'approve', note };
          r.history.push(H(['approved', 'ontrip'].includes(was) ? 'reassign' : 'approve', `ใช้รถร่วมกับ ${h.id} (${(vehicle(ha.vehicleId) || {}).name || ''} · ${destName(h)})${plan ? ` · นัดรถออก ${hm(plan.departAt)} กลับประมาณ ${hm(plan.backAt)} น. · ส่งลำดับที่ ${plan.order.indexOf(r.id) + 1}/${plan.order.length}` : ''}${note ? ' · ' + note : ''}`));
        } else if (action === 'approve') {
          if (!assignments || !assignments.length) throw new Error('กรุณาเลือกรถอย่างน้อย 1 คัน');
          delete r.ride;
          const old = r.assignments || [];
          r.assignments = assignments.map(a => {
            const prev = old.find(o => o.vehicleId === a.vehicleId);
            return withSub({ status: 'assigned', departedAt: '', returnedAt: '', odoStart: null, odoEnd: null, rated: false, ...(prev || {}), vehicleId: a.vehicleId, driverId: a.driverId || '', note: String(a.note || '').trim() }, a);
          });
          const was = r.status;
          r.status = 'approved';
          if (waitMode !== undefined) r.waitMode = ['stay', 'call'].includes(waitMode) ? waitMode : '';
          r.decision = { by: me.email, byName: me.name, at: nowISO(), action: 'approve', note };
          r.history.push(H(['approved', 'ontrip'].includes(was) ? 'reassign' : 'approve', note));
        } else if (action === 'reject' || action === 'revise') {
          if (!note) throw new Error(action === 'reject' ? 'กรุณาระบุเหตุผลที่ไม่อนุมัติ' : 'กรุณาระบุสิ่งที่ต้องการให้แก้ไข');
          r.status = action === 'reject' ? 'rejected' : 'revise';
          r.assignments = []; delete r.ride;
          r.decision = { by: me.email, byName: me.name, at: nowISO(), action, note };
          r.history.push(H(action, note));
        } else throw new Error('คำสั่งไม่ถูกต้อง');
        return r;
      });
      if (plan) await api.setRidePlan(ride.hostId, plan);
      return out;
    },
    // แอดมิน: นัดเวลาออก/กลับรวม + ลำดับการส่ง ของเที่ยวที่มีคำขออื่นใช้รถร่วม (เก็บที่เที่ยวหลัก)
    async setRidePlan(hostId, pl) {
      needAdmin();
      const h = request(hostId); if (!h) throw new Error('ไม่พบเที่ยวหลัก');
      const rs = ridersOf(h); if (!rs.length) throw new Error('เที่ยวนี้ไม่มีคำขอที่ใช้รถร่วม');
      const plan = cleanPlan(pl, [h.id, ...rs.map(x => x.id)]);
      return mutateReq(hostId, x => {
        x.rideplan = plan;
        x.history.push(H('rideplan', `รถออก ${hm(plan.departAt)} · กลับประมาณ ${hm(plan.backAt)} น. · ลำดับส่ง ${plan.order.join(' → ')}`));
        return x;
      });
    },
    // แอดมิน: บันทึกคำขอเองกรณีฉุกเฉิน (ไม่ติดกฎล่วงหน้า) และอนุมัติทันทีได้
    async createEmergency(input, { requester, assignments, note }) {
      needAdmin();
      const x = cleanReqInput(input);
      checkCat(x);
      if (new Date(x.endAt) <= new Date(x.startAt)) throw new Error('เวลากลับต้องหลังเวลาออกเดินทาง');
      if (!requester.email) { const u = userByName(requester.name); if (u) requester = { ...requester, email: u.email, dept: requester.dept || u.dept || '', phone: requester.phone || u.phone || '' }; }
      const id = await A.nextId(x.startAt);
      x.attachments = await A.upload(x.attachments, MEMO(id));
      const r = { id, createdAt: nowISO(), ...x, requester: { email: requester.email || '',name: requester.name, dept: requester.dept || '', phone: requester.phone || '' }, status: 'pending', emergency: true, createdBy: me.email, history: [H('emergency', 'บันทึกโดยแอดมิน (กรณีเร่งด่วน)')], decision: null, assignments: [], expenses: [] };
      const approve = rr => {
        if (!(assignments && assignments.length)) return;
        rr.assignments = assignments.map(a => withSub({ vehicleId: a.vehicleId, driverId: a.driverId || '', note: String(a.note || '').trim(), status: 'assigned', departedAt: '', returnedAt: '', odoStart: null, odoEnd: null, rated: false }, a));
        rr.status = 'approved'; rr.decision = { by: me.email, byName: me.name, at: nowISO(), action: 'approve', note: String(note || '').trim() };
        rr.history.push(H('approve', note));
      };
      const sp = splitLegs(input, x);
      if (!sp) { approve(r); await createReq(r); rememberPlaces(x.destinations); return r; }
      const gid = uid('g'), out = [];
      for (let i = 0; i < sp.legs.length; i++) {
        const L = sp.legs[i], rid = i ? await A.nextId(L.startAt) : id;
        const rr = { ...r, id: rid, history: [...r.history.map(h => ({ ...h })), H('submit', `${L.label} · ชุด ${sp.legs.length} งาน`)], startAt: L.startAt, endAt: L.endAt, tripType: L.tripType, onewayDir: L.onewayDir, overnight: false, lodging: '', group: { id: gid, kind: sp.kind, idx: i + 1, n: sp.legs.length, label: L.label } };
        approve(rr); await createReq(rr); out.push(rr);
      }
      rememberPlaces(x.destinations);
      out[0].groupIds = out.map(rr => rr.id);
      return out[0];
    },
    // ═══ งานฉุกเฉินนำส่งผู้ป่วย: คนขับกดออกเองทันที (ไม่ต้องขอ/อนุมัติ) · บันทึกย้อนหลังได้ 24 ชม. · เกินนั้นแอดมินบันทึกแทน ═══
    // o = { vehicleId, hospital, patients, carer: { name, email }, odoStart, departAt, note } · แอดมินเพิ่ม: driverId, returnAt, odoEnd
    // เลขไมล์บังคับ (คนขับ) ทั้งตอนออกและตอนกลับ · แอดมินบันทึกแทนไม่บังคับ
    _needOdo(x, what) { const n = x === '' || x == null ? null : +x; if (!isAdmin(me) && (n == null || !(n >= 0))) throw new Error(`กรุณากรอกเลขไมล์${what} (ดูจากหน้าปัดรถ)`); },
    async createMedical(o) {
      if (!me) throw new Error('หลุดจากระบบ — กรุณาเข้าสู่ระบบอีกครั้ง แล้วบันทึกใหม่');
      const admin = isAdmin(me);
      const drv = admin && o.driverId ? driver(o.driverId) : driverOfUser(me);
      if (!drv) throw new Error(admin ? 'กรุณาเลือกคนขับ' : 'บัญชีนี้ยังไม่ได้ผูกกับรายชื่อพนักงานขับรถ — ติดต่อแอดมิน');
      if (!admin && !isDriver(me)) throw new Error('เฉพาะพนักงานขับรถ');
      const v = vehicle(o.vehicleId); if (!v) throw new Error('กรุณาเลือกรถ');
      const hospital = String(o.hospital || '').trim(); if (!hospital) throw new Error('กรุณาเลือกสถานพยาบาล');
      api._needOdo(o.odoStart, 'ตอนออก');
      const patients = Math.max(0, Math.round(+o.patients || 0)); if (!patients) throw new Error('กรุณาระบุจำนวนผู้ป่วย');
      const cr = o.carer || {}, carer = { name: String(cr.name || '').trim(), email: String(cr.email || '').trim(), ...(cr.phone ? { phone: String(cr.phone).trim() } : {}), ...(cr.dorm ? { dorm: String(cr.dorm).trim() } : {}) };
      if (!carer.name) throw new Error('กรุณาระบุผู้ดูแลที่ไปด้วย (ครู/พยาบาล)');
      const now = Date.now(), dep = o.departAt ? new Date(o.departAt) : new Date(now);
      if (isNaN(dep)) throw new Error('เวลาออกไม่ถูกต้อง');
      if (dep.getTime() > now + 5 * 6e4) throw new Error('เวลาออกต้องไม่เกินเวลาปัจจุบัน');
      if (!admin && now - dep.getTime() > 24 * 36e5) throw new Error('เลย 24 ชั่วโมงแล้ว — ให้แอดมินบันทึกแทน');
      const ret = admin && o.returnAt ? new Date(o.returnAt) : null;
      if (ret && (isNaN(ret) || ret <= dep)) throw new Error('เวลากลับต้องหลังเวลาออก');
      if (ret && ret.getTime() > now + 5 * 6e4) throw new Error('เวลากลับต้องไม่เกินเวลาปัจจุบัน');
      if (!ret && db.requests.some(r => (r.assignments || []).some(a => a.vehicleId === v.id && a.status === 'ontrip'))) throw new Error(`${v.name} กำลังเดินทางอยู่ — เลือกคันอื่น`);
      const odoS = o.odoStart === '' || o.odoStart == null ? null : +o.odoStart, odoE = ret && o.odoEnd !== '' && o.odoEnd != null ? +o.odoEnd : null;
      if (odoS != null && odoE != null && odoE < odoS) throw new Error('เลขไมล์ตอนกลับต้องมากกว่าตอนออก');
      // งานที่จองไว้ซึ่งอาจกระทบ (รถ/คนขับเดียวกัน ภายใน 6 ชม.) → แจ้งแอดมินในประวัติ
      const until = dep.getTime() + 6 * 36e5;
      const clash = db.requests.filter(r => blocking(r) && new Date(r.startAt).getTime() < until && new Date(r.endAt) > dep && (r.assignments || []).some(a => a.status !== 'returned' && (a.vehicleId === v.id || a.driverId === drv.id))).map(r => r.id);
      const back = now - dep.getTime() > 15 * 6e4;
      const id = await A.nextId(dep);
      const startAt = dep.toISOString(), endAt = (ret || new Date(dep.getTime() + 3 * 36e5)).toISOString();
      const a = { vehicleId: v.id, driverId: drv.id, note: '', status: ret ? 'returned' : 'ontrip', departedAt: startAt, returnedAt: ret ? ret.toISOString() : '', odoStart: odoS, odoEnd: odoE, rated: false, ratingSkipped: true };
      const r = {
        id, createdAt: nowISO(), category: 'other', categoryOther: 'นำส่งผู้ป่วย (ฉุกเฉิน)', purpose: 'นำส่งผู้ป่วยไปสถานพยาบาล (กรณีฉุกเฉิน)', project: '',
        destinations: [{ id: uid('pl'), name: hospital, address: '', province: '', lat: null, lng: null, km: 0, mins: 0 }], totalKm: 0, totalMins: 0,
        startAt, endAt, tripType: 'day', onewayDir: '', overnight: false, lodging: '',
        teachers: 1, students: patients, others: 0, passengerNames: '', pickup: 'โรงเรียน', contactPhone: drv.phone || '', note: String(o.note || '').trim(), attachments: [],
        requester: { email: selfEmail(drv), name: drv.name, dept: 'งานยานพาหนะ', phone: drv.phone || '' },
        status: ret ? 'closed' : 'ontrip', emergency: true, createdBy: me.email,
        medical: { patients, carer, by: me.email, byName: me.name || me.email, backdated: back, adminEntry: admin && (!!o.driverId || !!ret), clash, ack: null },
        decision: { by: me.email, byName: me.name || me.email, at: nowISO(), action: 'approve', note: 'งานฉุกเฉินนำส่งผู้ป่วย — ไม่ต้องขออนุญาตล่วงหน้า' },
        assignments: [a], driverEmails: selfEmail(drv) ? [selfEmail(drv)] : [], expenses: [],
        history: [H('medical', `${v.name} · ${hospital} · ผู้ป่วย ${patients} คน · ผู้ดูแล ${carer.name}${back ? ' · บันทึกย้อนหลัง' : ''}${admin && o.driverId ? ` · แอดมินบันทึกแทน (คนขับ ${drv.name})` : ''}${clash.length ? ` · ⚠ อาจกระทบงาน ${clash.join(', ')}` : ''}`), H('depart', v.name)]
      };
      if (ret) { r.history.push(H('return', v.name)); r.closedAt = ret.toISOString(); }
      await createReq(r); lineNotify(r.id);
      return r;
    },
    async ackMedical(id, note = '') {
      needAdmin();
      return mutateReq(id, r => { if (!r.medical) return r; r.medical = { ...r.medical, ack: { by: me.email, byName: me.name || me.email, at: nowISO(), note: String(note || '').trim() } }; r.history.push(H('medicalack', note)); return r; });
    },
    hospitals: () => (db.settings.hospitals && db.settings.hospitals.length ? db.settings.hospitals : HOSPITALS),
    carers: () => (db.carers || []).filter(c => c && c.name),   // ผู้ดูแลที่ไปด้วยในงานฉุกเฉิน (แอดมินกำหนดในหน้าตั้งค่า)
    selfTrip, noMemo, healDriverLinks, groupOf,
    // หมวดที่บอกเวลาเสร็จไม่แน่ชัด → แอดมินบอกคนขับว่า "รอที่นั่น" หรือ "ส่งแล้วกลับ รอโทรเรียกไปรับ" (หมายเหตุถึงคนขับเท่านั้น)
    WAIT_CATS: ['finance', 'goods', 'medical', 'guest', 'docs'],
    WAIT_MODES: { stay: 'คนขับรอที่นั่น', call: 'ส่งแล้วกลับ · รอโทรเรียกไปรับ' },
    // ═══ ออกซื้อ/รับของ (ฝ่ายบริการสั่งซื้อ): คนขับกดออกเองเหมือนงานฉุกเฉิน · ไม่ต้องให้ใครลงชื่อ · ใช้ได้เฉพาะรถที่กำหนด ═══
    supplyVehicles() {
      const ids = db.settings.supplyVehicles || [];
      const vs = db.vehicles.filter(v => v.active !== false);
      // ไม่ได้ตั้งค่า = รถตู้ทุกคัน + กระบะ 09 + รถ 6 ล้อ (รถโดยสาร 6 ล้อ / รถบรรทุก 6 ล้อ) ไว้ขนของใหญ่
      return ids.length ? vs.filter(v => ids.includes(v.id)) : vs.filter(v => v.kind === 'van' || v.kind === 'minibus' || v.kind === 'truck6' || (/กระบะ/.test(v.name || '') && /(^|\D)0?9(\D|$)/.test(v.name || '')));
    },
    supplyKinds: () => SUPPLY_KIND, supplyKind, supplyLabel, loanState, openLoans,
    // แอดมิน: ปิดรายการยืม (คืนแล้วโดยไม่ได้บันทึกงานคืน / ไม่ต้องคืน) · open = เปิดรายการกลับมา
    async closeLoan(id, note = '', open = false) {
      needAdmin();
      note = String(note || '').trim();
      if (!open && !note) throw new Error('กรุณาระบุเหตุผล เช่น คืนแล้วโดยหน่วยงานมารับเอง');
      return mutateReq(id, r => {
        if (!isLoan(r)) throw new Error('ไม่ใช่รายการยืมของ');
        if (open) delete r.supply.closed; else r.supply.closed = { at: nowISO(), by: me.email, byName: me.name || me.email, note };
        r.history.push(H('loanclose', open ? 'เปิดรายการยืมกลับมา (ยังไม่คืน)' : note));
        return r;
      });
    },
    shops() {
      const cnt = new Map();
      db.requests.forEach(r => { if (r.supply && r.supply.shop) cnt.set(r.supply.shop, (cnt.get(r.supply.shop) || 0) + 1); });
      const base = db.settings.shops && db.settings.shops.length ? db.settings.shops : SHOPS;
      return [...new Set([...base, ...[...cnt.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0])])].slice(0, 16);
    },
    serviceKinds: () => SERVICE_KINDS, serviceLabel, atShopOf,
    atShopList: () => db.requests.filter(r => r.service && r.service.atShop && !r.service.backAt),
    serviceShops() {
      const cnt = new Map();
      db.requests.forEach(r => { if (r.service && r.service.place) cnt.set(r.service.place, (cnt.get(r.service.place) || 0) + 1); });
      const base = db.settings.serviceShops && db.settings.serviceShops.length ? db.settings.serviceShops : [];
      return [...new Set([...base, ...[...cnt.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0])])].slice(0, 16);
    },
    // o = { vehicleId, kind, kindOther, place, odoStart, departAt, note } · แอดมินเพิ่ม driverId
    async createService(o) {
      if (!me) throw new Error('หลุดจากระบบ — กรุณาเข้าสู่ระบบอีกครั้ง แล้วบันทึกใหม่');
      const admin = isAdmin(me);
      const drv = admin && o.driverId ? driver(o.driverId) : driverOfUser(me);
      if (!drv) throw new Error(admin ? 'กรุณาเลือกคนขับ' : 'บัญชีนี้ยังไม่ได้ผูกกับรายชื่อพนักงานขับรถ — ติดต่อแอดมิน');
      if (!admin && !isDriver(me)) throw new Error('เฉพาะพนักงานขับรถ');
      const v = vehicle(o.vehicleId); if (!v) throw new Error('กรุณาเลือกรถ');
      const kind = SERVICE_KINDS[o.kind] ? o.kind : ''; if (!kind) throw new Error('กรุณาเลือกว่าไปทำอะไร');
      const kindOther = kind === 'other' ? String(o.kindOther || '').trim() : ''; if (kind === 'other' && !kindOther) throw new Error('กรุณาระบุว่าไปทำอะไร');
      const place = String(o.place || '').trim(); if (!place) throw new Error('กรุณาเลือกอู่ / สถานที่');
      api._needOdo(o.odoStart, 'ตอนออก');
      const now = Date.now(), dep = o.departAt ? new Date(o.departAt) : new Date(now);
      if (isNaN(dep)) throw new Error('เวลาออกไม่ถูกต้อง');
      if (dep.getTime() > now + 5 * 6e4) throw new Error('เวลาออกต้องไม่เกินเวลาปัจจุบัน');
      if (!admin && now - dep.getTime() > 24 * 36e5) throw new Error('เลย 24 ชั่วโมงแล้ว — ให้แอดมินบันทึกแทน');
      if (db.requests.some(r => (r.assignments || []).some(a => a.vehicleId === v.id && a.status === 'ontrip'))) throw new Error(`${v.name} กำลังเดินทางอยู่ — เลือกคันอื่น`);
      if (atShopOf(v.id)) throw new Error(`${v.name} อยู่ที่อู่ — กด "รับรถกลับแล้ว" ก่อน`);
      const back = now - dep.getTime() > 15 * 6e4;
      const id = await A.nextId(dep);
      const startAt = dep.toISOString(), endAt = new Date(dep.getTime() + 2 * 36e5).toISOString();
      const sv = { kind, kindOther, place, by: me.email, byName: me.name || me.email, backdated: back, adminEntry: admin && !!o.driverId, atShop: false };
      const label = serviceLabel(sv);
      const r = {
        id, createdAt: nowISO(), category: 'other', categoryOther: 'ดูแล/ซ่อมรถ', purpose: `นำรถไป${label}`, project: '',
        destinations: [{ id: uid('pl'), name: place, address: '', province: '', lat: null, lng: null, km: 0, mins: 0 }], totalKm: 0, totalMins: 0,
        startAt, endAt, tripType: 'day', onewayDir: '', overnight: false, lodging: '',
        teachers: 0, students: 0, others: 0, passengerNames: '', pickup: 'โรงเรียน', contactPhone: drv.phone || '', note: String(o.note || '').trim(), attachments: [],
        requester: { email: selfEmail(drv), name: drv.name, dept: 'งานยานพาหนะ', phone: drv.phone || '' },
        status: 'ontrip', emergency: false, createdBy: me.email,
        service: sv,
        decision: { by: me.email, byName: me.name || me.email, at: nowISO(), action: 'approve', note: 'ดูแล/ซ่อมรถ — งานประจำ ไม่ต้องขออนุญาตล่วงหน้า' },
        assignments: [{ vehicleId: v.id, driverId: drv.id, note: '', status: 'ontrip', departedAt: startAt, returnedAt: '', odoStart: +o.odoStart >= 0 && o.odoStart !== '' && o.odoStart != null ? +o.odoStart : null, odoEnd: null, rated: false, ratingSkipped: true }],
        driverEmails: selfEmail(drv) ? [selfEmail(drv)] : [], expenses: [],
        history: [H('service', `${v.name} · ${label} · ${place}${back ? ' · บันทึกย้อนหลัง' : ''}${admin && o.driverId ? ` · แอดมินบันทึกแทน (คนขับ ${drv.name})` : ''}`), H('depart', v.name)]
      };
      await createReq(r);
      return r;
    },
    // รับรถกลับจากอู่ (คนขับคนไหนก็ได้) · เลขไมล์บังคับ · ผู้รับรถบันทึกค่าซ่อมต่อได้
    async pickupService(id, { odo, at } = {}) {
      if (!isAdmin(me) && !isDriver(me)) throw new Error('เฉพาะพนักงานขับรถ');
      api._needOdo(odo, 'ตอนรับรถกลับ');
      const when = at ? new Date(at) : new Date();
      if (isNaN(when) || when.getTime() > Date.now() + 5 * 6e4) throw new Error('เวลาไม่ถูกต้อง');
      return mutateReq(id, r => {
        const sv = r.service;
        if (!sv || !sv.atShop || sv.backAt) throw new Error('รถคันนี้รับกลับแล้ว');
        const a = (r.assignments || [])[0] || {};
        if (odo !== '' && odo != null && a.odoEnd != null && +odo < +a.odoEnd) throw new Error(`เลขไมล์ต้องไม่น้อยกว่าตอนทิ้งรถไว้ (${a.odoEnd})`);
        if (when < new Date(sv.leftAt || 0)) throw new Error('เวลารับรถต้องหลังเวลาที่ทิ้งรถไว้');
        r.service = { ...sv, backAt: when.toISOString(), backBy: me.email, backByName: me.name || me.email, backOdo: odo === '' || odo == null ? null : +odo };
        const em = String(me.email || '').toLowerCase();
        if (em && !isAdmin(me) && !(r.driverEmails || []).includes(em)) r.driverEmails = [...(r.driverEmails || []), em];
        r.history.push(H('shopback', `${(vehicle(a.vehicleId) || {}).name || ''} · ${sv.place || ''}${odo !== '' && odo != null ? ' · ไมล์ ' + odo : ''}`));
        return r;
      });
    },
    async createSupply(o) {
      if (!me) throw new Error('หลุดจากระบบ — กรุณาเข้าสู่ระบบอีกครั้ง แล้วบันทึกใหม่');
      const admin = isAdmin(me);
      const drv = admin && o.driverId ? driver(o.driverId) : driverOfUser(me);
      if (!drv) throw new Error(admin ? 'กรุณาเลือกคนขับ' : 'บัญชีนี้ยังไม่ได้ผูกกับรายชื่อพนักงานขับรถ — ติดต่อแอดมิน');
      if (!admin && !isDriver(me)) throw new Error('เฉพาะพนักงานขับรถ');
      const v = vehicle(o.vehicleId); if (!v) throw new Error('กรุณาเลือกรถ');
      const kind = SUPPLY_KIND[o.kind] ? o.kind : 'buy', label = SUPPLY_KIND[kind];
      let items = String(o.items || '').trim(), dueDate = '', loanIds = [];
      let shop = String(o.shop || '').trim();
      if (kind === 'borrow') {
        if (!shop) throw new Error('กรุณาระบุว่ายืมจากที่ไหน');
        if (!items) throw new Error('กรุณาระบุรายการของที่ยืม');
        dueDate = String(o.dueDate || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) throw new Error('กรุณาระบุกำหนดคืน');
      } else if (kind === 'return') {
        loanIds = [...new Set(o.loanIds || [])].filter(id => isLoan(request(id)));
        const ls = loanIds.map(request);
        if (!shop) shop = [...new Set(ls.map(x => x.supply.shop))].join(', ');
        if (!items) items = ls.map(x => x.supply.items).filter(Boolean).join(' · ');
        if (!shop) throw new Error('กรุณาเลือกรายการที่จะคืน หรือระบุสถานที่');
        if (!items) throw new Error('กรุณาระบุรายการของที่คืน');
      } else if (!shop) throw new Error('กรุณาเลือกร้าน/สถานที่');
      api._needOdo(o.odoStart, 'ตอนออก');
      const dept = String(o.dept || '').trim();
      const now = Date.now(), dep = o.departAt ? new Date(o.departAt) : new Date(now);
      if (isNaN(dep)) throw new Error('เวลาออกไม่ถูกต้อง');
      if (dep.getTime() > now + 5 * 6e4) throw new Error('เวลาออกต้องไม่เกินเวลาปัจจุบัน');
      if (!admin && now - dep.getTime() > 24 * 36e5) throw new Error('เลย 24 ชั่วโมงแล้ว — ให้แอดมินบันทึกแทน');
      if (db.requests.some(r => (r.assignments || []).some(a => a.vehicleId === v.id && a.status === 'ontrip'))) throw new Error(`${v.name} กำลังเดินทางอยู่ — เลือกคันอื่น`);
      const back = now - dep.getTime() > 15 * 6e4;
      const id = await A.nextId(dep);
      const startAt = dep.toISOString(), endAt = new Date(dep.getTime() + 2 * 36e5).toISOString();
      const odoS = o.odoStart === '' || o.odoStart == null ? null : +o.odoStart;
      const r = {
        id, createdAt: nowISO(), category: 'other', categoryOther: label, purpose: kind === 'buy' ? `ซื้อ/รับของ${dept ? ' ให้' + dept : ''}` : `${label}${kind === 'borrow' ? 'จาก' : ' '}${shop}${dept ? ' · ' + dept : ''}`, project: '',
        destinations: [{ id: uid('pl'), name: shop, address: '', province: '', lat: null, lng: null, km: 0, mins: 0 }], totalKm: 0, totalMins: 0,
        startAt, endAt, tripType: 'day', onewayDir: '', overnight: false, lodging: '',
        teachers: 0, students: 0, others: 0, passengerNames: '', pickup: 'โรงเรียน', contactPhone: drv.phone || '', note: String(o.note || '').trim(), attachments: [],
        requester: { email: selfEmail(drv), name: drv.name, dept: dept || 'งานยานพาหนะ', phone: drv.phone || '' },
        status: 'ontrip', emergency: false, createdBy: me.email,
        supply: { kind, shop, dept, items, dueDate, loanIds, by: me.email, byName: me.name || me.email, backdated: back, adminEntry: admin && !!o.driverId },
        decision: { by: me.email, byName: me.name || me.email, at: nowISO(), action: 'approve', note: `${label} — งานประจำ ไม่ต้องขออนุญาตล่วงหน้า` },
        assignments: [{ vehicleId: v.id, driverId: drv.id, note: '', status: 'ontrip', departedAt: startAt, returnedAt: '', odoStart: odoS, odoEnd: null, rated: false, ratingSkipped: true }],
        driverEmails: selfEmail(drv) ? [selfEmail(drv)] : [], expenses: [],
        history: [H('supply', `${label} · ${v.name} · ${shop}${items ? ' · ' + items : ''}${dueDate ? ' · กำหนดคืน ' + dueDate : ''}${loanIds.length ? ' · คืนตาม ' + loanIds.join(', ') : ''}${dept ? ' · ' + dept : ''}${back ? ' · บันทึกย้อนหลัง' : ''}${admin && o.driverId ? ` · แอดมินบันทึกแทน (คนขับ ${drv.name})` : ''}`), H('depart', v.name)]
      };
      await createReq(r); lineNotify(r.id);
      return r;
    },
    // ═══ รถขนขยะ: ออกไปทิ้ง/กลับถึง วันละหลายรอบ · ไม่ใช้เลขคำขอ (GB-…) · ไม่คิดค่าล่วงเวลา · ใช้ได้แม้ไม่มีเน็ต ═══
    garbageVehicle: () => db.vehicles.find(v => v.id === db.settings.garbageVehicleId) || db.vehicles.find(v => /ขยะ/.test(v.name || '')) || null,
    garbagePlace: () => String(db.settings.garbagePlace || '').trim() || 'จุดทิ้งขยะ',
    async createGarbage(o = {}) {
      if (!me) throw new Error('หลุดจากระบบ — กรุณาเข้าสู่ระบบอีกครั้ง แล้วบันทึกใหม่');
      const admin = isAdmin(me);
      const drv = admin && o.driverId ? driver(o.driverId) : driverOfUser(me);
      if (!drv) throw new Error('บัญชีนี้ยังไม่ได้ผูกกับรายชื่อพนักงานขับรถ — ติดต่อแอดมิน');
      const v = api.garbageVehicle(); if (!v) throw new Error('ยังไม่ได้ตั้งค่ารถขนขยะ — แจ้งแอดมิน');
      api._needOdo(o.odoStart, 'ตอนออก');
      if (db.requests.some(r => (r.assignments || []).some(a => a.vehicleId === v.id && a.status === 'ontrip'))) throw new Error('รถขนขยะยังไม่ได้กด "กลับถึง" ของรอบก่อน');
      const now = Date.now(), dep = o.departAt ? new Date(o.departAt) : new Date(now);
      if (isNaN(dep) || dep.getTime() > now + 5 * 6e4) throw new Error('เวลาออกไม่ถูกต้อง');
      if (!admin && now - dep.getTime() > 24 * 36e5) throw new Error('บันทึกย้อนหลังได้ไม่เกิน 24 ชั่วโมง');
      const back = now - dep.getTime() > 15 * 6e4;
      const p2 = n => String(n).padStart(2, '0');
      const id = `GB-${dep.getFullYear() + 543}${p2(dep.getMonth() + 1)}${p2(dep.getDate())}-${p2(dep.getHours())}${p2(dep.getMinutes())}-${Math.random().toString(36).slice(2, 5)}`;
      const startAt = dep.toISOString(), place = api.garbagePlace();
      const odoS = o.odoStart === '' || o.odoStart == null ? null : +o.odoStart;
      const r = {
        id, createdAt: nowISO(), category: 'other', categoryOther: 'ทิ้งขยะ', purpose: 'นำขยะไปทิ้ง', project: '',
        destinations: [{ id: uid('pl'), name: place, address: '', province: '', lat: null, lng: null, km: 0, mins: 0 }], totalKm: 0, totalMins: 0,
        startAt, endAt: new Date(dep.getTime() + 3 * 36e5).toISOString(), tripType: 'day', onewayDir: '', overnight: false, lodging: '',
        teachers: 0, students: 0, others: 0, passengerNames: '', pickup: 'โรงเรียน', contactPhone: drv.phone || '', note: String(o.note || '').trim(), attachments: [],
        requester: { email: selfEmail(drv), name: drv.name, dept: 'งานยานพาหนะ', phone: drv.phone || '' },
        status: 'ontrip', emergency: false, createdBy: me.email,
        garbage: { by: me.email, byName: me.name || me.email, backdated: back },
        decision: { by: me.email, byName: me.name || me.email, at: nowISO(), action: 'approve', note: 'รถขนขยะ — งานประจำวัน' },
        assignments: [{ vehicleId: v.id, driverId: drv.id, note: '', status: 'ontrip', departedAt: startAt, returnedAt: '', odoStart: odoS, odoEnd: null, rated: false, ratingSkipped: true }],
        driverEmails: selfEmail(drv) ? [selfEmail(drv)] : [], expenses: [],
        history: [H('depart', v.name + ' · ทิ้งขยะ' + (back ? ` · บันทึกย้อนหลัง${o.late ? ': ' + String(o.late).trim() : ''}` : ''))]
      };
      await createReq(r);
      return r;
    },
    // ═══ คำสั่งงานรถจากผู้อำนวยการ: ผอ.สั่งเอง หรือแอดมินบันทึกแทน → ไม่ต้องมีบันทึกข้อความ ไม่ติดกฎขอล่วงหน้า → แอดมินจัดรถ/คนขับ ═══
    // ═══ นำเข้างานที่จองไว้จากระบบเดิม (ใบกระดาษ) — แอดมินเท่านั้น · มีรถ = อนุมัติ+จัดรถเลย · ไม่มีรถ = รอตรวจสอบ · ไม่ต้องตามบันทึกข้อความ ═══
    async importRequest(x) {
      needAdmin();
      const c = cleanReqInput({ ...x, attachments: [] });
      if (!c.destinations.length) throw new Error('ไม่มีปลายทาง');
      if (isNaN(new Date(c.startAt)) || isNaN(new Date(c.endAt)) || new Date(c.endAt) <= new Date(c.startAt)) throw new Error('วันเวลาไป-กลับไม่ถูกต้อง');
      const u = x.requester && x.requester.name ? (userByName(x.requester.name) || null) : null;
      const id = await A.nextId(c.startAt);
      const r = { id, createdAt: nowISO(), ...c, requester: { email: u ? u.email : '', name: String((x.requester || {}).name || '').trim() || 'ไม่ระบุ', dept: String((x.requester || {}).dept || (u && u.dept) || '').trim(), phone: String((x.requester || {}).phone || (u && u.phone) || '').trim() },
        status: 'pending', emergency: false, createdBy: me.email, imported: { at: nowISO(), by: me.email, row: x.row || '' }, memoWaived: true,
        history: [H('import', 'นำเข้าจากระบบเดิม (ใบกระดาษ)')], decision: null, assignments: [], expenses: [] };
      if (x.vehicleId) {
        r.assignments = [{ vehicleId: x.vehicleId, driverId: x.driverId || '', note: '', status: 'assigned', departedAt: '', returnedAt: '', odoStart: null, odoEnd: null, rated: false }];
        r.status = 'approved'; r.decision = { by: me.email, byName: me.name, at: nowISO(), action: 'approve', note: 'นำเข้าจากระบบเดิม' };
        r.history.push(H('approve', 'นำเข้าจากระบบเดิม'));
      }
      await createReq(r); rememberPlaces(c.destinations);
      return r;
    },
    // แอดมินบันทึกแทน + เลือกรถ (assignments) = จัดรถและอนุมัติทันที เข้างานของคนขับเลย · ไม่เลือก = รอจัดรถเหมือนเดิม
    async createOrder(input, { by = '', assignments = [] } = {}) {
      if (!me) throw new Error('หลุดจากระบบ — กรุณาเข้าสู่ระบบอีกครั้ง แล้วบันทึกใหม่');
      const admin = isAdmin(me);
      if (!admin && !isExec(me)) throw new Error('เฉพาะผู้บริหารหรือแอดมิน');
      const x = cleanReqInput({ ...input, category: 'other', categoryOther: 'ภารกิจตามคำสั่งผู้อำนวยการ', attachments: [] });
      if (!x.purpose) throw new Error('กรุณาระบุภารกิจ');
      if (!x.destinations.length) throw new Error('กรุณาเลือกสถานที่ปลายทางอย่างน้อย 1 แห่ง');
      if (isNaN(new Date(x.startAt)) || isNaN(new Date(x.endAt))) throw new Error('กรุณาระบุวันเวลาไป-กลับ');
      if (new Date(x.endAt) <= new Date(x.startAt)) throw new Error('เวลากลับต้องหลังเวลาออกเดินทาง');
      const ex = admin && by ? user(by) : me;
      if (!ex) throw new Error('กรุณาเลือกผู้สั่งการ');
      const id = await A.nextId(x.startAt);
      const r = { id, createdAt: nowISO(), ...x, requester: { email: ex.email, name: ex.name, dept: ex.dept || 'ผู้บริหาร', phone: ex.phone || '' }, status: 'pending', emergency: false, createdBy: me.email,
        order: { by: ex.email, byName: ex.name, at: nowISO(), enteredBy: ex.email === me.email ? '' : me.email, enteredByName: ex.email === me.email ? '' : (me.name || me.email) },
        history: [H('order', ex.email === me.email ? '' : `แอดมินบันทึกแทน ${ex.name}`)], decision: null, assignments: [], expenses: [] };
      const as = admin ? (assignments || []).filter(a => a && a.vehicleId && vehicle(a.vehicleId)) : [];
      if (as.length) {
        r.assignments = as.map(a => withSub({ vehicleId: a.vehicleId, driverId: a.driverId || '', note: String(a.note || '').trim(), status: 'assigned', departedAt: '', returnedAt: '', odoStart: null, odoEnd: null, rated: false }, a));
        r.status = 'approved'; r.decision = { by: me.email, byName: me.name, at: nowISO(), action: 'approve', note: 'คำสั่งผู้อำนวยการ' };
        r.history.push(H('approve', 'คำสั่งผู้อำนวยการ · จัดรถพร้อมบันทึกคำสั่ง'));
      }
      await createReq(r); rememberPlaces(x.destinations);
      return r;
    },
    // คนขับสำรอง (ฉุกเฉินเท่านั้น): สร้างชื่อในพนักงานขับรถให้อัตโนมัติ (standby) · ไม่โผล่ตอนจัดรถ/ตารางงาน/ติดต่อเรา
    async setStandby(email, on) {
      needAdmin();
      const u = user(email); if (!u) throw new Error('ไม่พบผู้ใช้');
      if (on) {
        let d = driverOfUser({ ...u, roles: ['driver'] });
        if (!d) { d = { id: uid('d'), name: u.name || email, phone: u.phone || '', email: u.email, photo: '', standby: true, active: true, order: db.drivers.length, licenseExpiry: '', updatedAt: nowISO() }; await A.put('drivers', d.id, d); }
        else if (!d.standby) await A.put('drivers', d.id, { ...d, standby: true, updatedAt: nowISO() });   // คนขับประจำ → ติ๊กกลับเป็นสำรอง
        await api.saveUser({ ...u, roles: [...new Set([...(u.roles || []), 'driver'])], driverId: d.id });
      } else {
        const d = driverOfUser(u);
        if (d && d.standby) await A.put('drivers', d.id, { ...d, active: false, email: '', updatedAt: nowISO() });
        await api.saveUser({ ...u, roles: (u.roles || []).filter(r => r !== 'driver'), driverId: '' });
      }
    },
    // คนขับ/แอดมิน: ออกเดินทาง / กลับถึง / เลขไมล์
    async tripStatus(id, idx, status, { odo, odoStart = null, at, check = null, note = '', override = '', paxSign = null, late = '', leave = null } = {}) {
      if (status === 'ontrip') api._needOdo(odo, 'ตอนออก');
      if (status === 'returned') api._needOdo(odo, 'ตอนกลับ');
      const when = at ? new Date(at).toISOString() : nowISO();
      // บันทึกย้อนหลัง (ลืมกด / ไม่มีเน็ต): ย้อนได้ไม่เกิน 24 ชม. · เกิน 15 นาทีต้องระบุเหตุผล
      const lateMin = (Date.now() - new Date(when).getTime()) / 6e4;
      late = String(late || '').trim();
      // ทุกคน: ออกเดินทางได้ตั้งแต่ 3 ชั่วโมงก่อนเวลาออก · เวลาที่บันทึกต้องไม่เกินเวลาปัจจุบัน
      // ยกเว้นแอดมินบันทึกแทนจากหน้าหลังบ้าน (override = เหตุผล) หรือการย้อนสถานะ
      const ov = isAdmin(me) && String(override || '').trim();
      if (!ov && status !== 'assigned') {
        const cur = request(id);
        if (status === 'ontrip' && cur && new Date(when).getTime() < new Date(cur.startAt).getTime() - 180 * 6e4) throw new Error('ยังไม่ถึงเวลาออกเดินทาง (กดได้ก่อนเวลาออก 3 ชั่วโมงที)');
        if (lateMin > 24 * 60) throw new Error('บันทึกย้อนหลังได้ไม่เกิน 24 ชั่วโมง — ให้แอดมินบันทึกแทน');
        if (lateMin > 15 && !late) late = 'ลืมกด (ระบบระบุให้)';   // ไม่ต้องให้คนขับพิมพ์เหตุผล
        if (status === 'ontrip' && cur && Date.now() > new Date(cur.startAt).getTime() + 24 * 36e5) throw new Error('เลยกำหนดออกเดินทางเกิน 24 ชั่วโมง — ให้แอดมินบันทึกแทน');
        if (new Date(when).getTime() > Date.now() + 5 * 6e4) throw new Error('เวลาที่บันทึกต้องไม่เกินเวลาปัจจุบัน');
      }
      return mutateReq(id, r => {
        const a = r.assignments && r.assignments[idx];
        if (!a) throw new Error('ไม่พบงาน');
        if (isTemp(a.driverId)) a.autoOff = true;   // แอดมินแก้สถานะงานคนขับชั่วคราวเอง → งานนี้ไม่เปลี่ยนอัตโนมัติอีก
        const d = driver(a.driverId);
        if (!isAdmin(me) && !(d && d.email === me.email)) throw new Error('เฉพาะคนขับของงานนี้หรือแอดมิน');
        if (!['approved', 'ontrip', 'returned', 'closed'].includes(r.status)) throw new Error('งานนี้ยังไม่ได้รับอนุมัติ');
        if (r.status === 'closed' && status === 'assigned') { r.status = 'ontrip'; r.closedAt = ''; }   // ย้อนสถานะงานที่ปิดอัตโนมัติไปแล้ว
        const vName = (vehicle(a.vehicleId) || {}).name || '';
        if (status === 'ontrip') {
          a.status = 'ontrip'; a.departedAt = when; if (odo != null && odo !== '') a.odoStart = +odo;
          if (check) a.check = { at: nowISO(), by: me.email, ok: !!check.ok, miss: check.miss || [], note: String(check.note || '').trim(), skipped: !!check.skipped };
          { const dw = docWarn(a.vehicleId); if (dw) r.history.push(H('docwarn', `${vName}: ${dw}`)); }
          r.history.push(H('depart', vName + (check && !check.ok && !check.skipped ? ` · ⚠ พบปัญหา: ${[...(check.miss || []), check.note].filter(Boolean).join(', ')}` : '') + (late ? ` · บันทึกย้อนหลัง: ${late}` : '') + (ov ? ` · แอดมินบันทึกแทน: ${ov}` : '')));
        }
        else if (status === 'returned') {
          // ต้องกด "ออกเดินทาง" ก่อนเสมอ (ยกเว้นแอดมินบันทึกแทนพร้อมเหตุผล)
          // ลืมกดออกเดินทาง: ถึงเวลาออกตามกำหนดแล้ว กด "กลับถึง" ได้เลย (ใช้เวลาออกตามกำหนด)
          const forgot = a.status === 'assigned' && !ov && Date.now() >= new Date(r.startAt).getTime();
          if (a.status !== 'ontrip' && !ov && !forgot) throw new Error(a.status === 'returned' ? 'บันทึกกลับถึงแล้ว' : 'ยังไม่ถึงเวลาออกเดินทาง');
          if (forgot) late = (late ? late + ' · ' : '') + 'ลืมกดออกเดินทาง (ใช้เวลาออกตามกำหนด)';
          if (a.departedAt && new Date(when).getTime() < new Date(a.departedAt).getTime() - 6e4) throw new Error('เวลากลับถึงต้องหลังเวลาออกเดินทาง (' + new Date(a.departedAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' น.)');
          if (a.odoStart == null && odoStart !== '' && odoStart != null) a.odoStart = +odoStart;   // ลืมกดออก → ใส่เลขไมล์ตอนออกตอนกลับ
          if (a.odoStart == null) api._needOdo(null, 'ตอนออก');
          if (odo != null && odo !== '' && a.odoStart != null && +odo < +a.odoStart) throw new Error('เลขไมล์ตอนกลับต้องมากกว่าตอนออก');
          if (paxSign) a.paxSign = paxSign.has ? { has: true, name: String(paxSign.name || '').trim(), img: String(paxSign.img || ''), at: paxSign.at || nowISO() } : { has: false, at: paxSign.at || nowISO(), ...(paxSign.drop ? { drop: true, place: String(paxSign.place || '').trim() } : {}) };
          if (leave && r.service) { r.service = { ...r.service, atShop: true, leftAt: when, expectBack: String(leave.expectBack || ''), leaveNote: String(leave.note || '').trim() }; r.history.push(H('shopleave', `${vName} · ${r.service.place || ''}${leave.expectBack ? ' · คาดว่าได้คืน ' + leave.expectBack : ''}`)); }
          a.status = 'returned'; a.returnedAt = when; if (!a.departedAt) a.departedAt = r.startAt; if (selfTrip(r)) r.endAt = when; if (odo != null && odo !== '') a.odoEnd = +odo; r.history.push(H('return', vName + (note ? ` · กลับก่อนเวลา: ${String(note).trim()}` : '') + (late ? ` · บันทึกย้อนหลัง: ${late}` : '') + (ov ? ` · แอดมินบันทึกแทน: ${ov}` : '')));
        } else if (status === 'assigned') { a.status = 'assigned'; a.departedAt = ''; a.returnedAt = ''; r.history.push(H('undo', vName)); }
        return r;
      });
    },
    async setOdo(id, idx, { odoStart, odoEnd }) {
      return mutateReq(id, r => {
        const a = r.assignments && r.assignments[idx];
        if (!a) throw new Error('ไม่พบงาน');
        const d = driver(a.driverId);
        if (!isAdmin(me) && !(d && d.email === me.email)) throw new Error('ไม่มีสิทธิ์');
        a.odoStart = odoStart === '' || odoStart == null ? null : +odoStart; a.odoEnd = odoEnd === '' || odoEnd == null ? null : +odoEnd;
        delete a.odoAuto;   // แอดมินกรอกเลขจริงแล้ว → ไม่ใช่ค่าประมาณ และระบบไม่เติมทับ
        if (isTemp(a.driverId)) a.odoManual = true;
        if (a.odoStart != null && a.odoEnd != null && a.odoEnd < a.odoStart) throw new Error('เลขไมล์ตอนกลับต้องมากกว่าตอนออก');
        return r;
      });
    },
    // ค่าน้ำมัน/ค่าใช้จ่าย: รูปใบเสร็จเก็บใน Google Drive (โฟลเดอร์ใบเสร็จ ตั้งชื่อตามเลขคำขอ)
    async saveExpense(id, ex) {
      // คนขับของงาน · งานซ่อม: คนขับที่ไปรับรถกลับจากอู่ (อยู่ใน driverEmails) บันทึกค่าซ่อมได้ด้วย
      const canAdd = r => isAdmin(me) || (r.assignments || []).some(a => a.vehicleId === ex.vehicleId && ((driver(a.driverId) || {}).email === me.email || (r.service && (r.driverEmails || []).includes(me.email))));
      const cur = request(id);
      if (!cur) throw new Error('ไม่พบคำขอ');
      if (!canAdd(cur)) throw new Error('ไม่มีสิทธิ์บันทึกค่าใช้จ่ายของงานนี้');
      // คนขับบันทึกย้อนหลังได้ภายใน 30 วันหลังปิดงาน (เลยกำหนด ให้แอดมินบันทึกแทน)
      if (!isAdmin(me) && cur.closedAt && Date.now() - new Date(cur.closedAt) > 30 * DAY) throw new Error('เลยกำหนดบันทึกย้อนหลัง 30 วันแล้ว — กรุณาส่งใบเสร็จให้แอดมินบันทึกแทน');
      if (api.offline() && (ex.photos || []).some(p => /^data:/.test(p))) throw new Error('ไม่มีอินเทอร์เน็ต — ส่งรูปบิลไม่ได้ตอนนี้ บันทึกค่าใช้จ่ายเมื่อมีสัญญาณ (ย้อนหลังได้ 30 วัน)');
      if (cur.garbage && !['fuel', 'repair', 'other'].includes(ex.type)) throw new Error('รถขนขยะบันทึกได้เฉพาะค่าน้ำมัน ค่าซ่อม และค่าใช้จ่ายอื่น');
      const photos = await A.upload(ex.photos || [], { kind: 'receipt', ref: id, label: EXPENSE[ex.type] || 'ใบเสร็จ' });
      const e = { id: ex.id || uid('ex'), vehicleId: ex.vehicleId, type: ex.type || 'fuel', date: ex.date || nowISO().slice(0, 10), station: String(ex.station || '').trim(), brand: String(ex.brand || '').trim(), branch: String(ex.branch || '').trim(), liters: +ex.liters || 0, pricePerL: +ex.pricePerL || 0, amount: +ex.amount || 0, odo: ex.odo === '' || ex.odo == null ? null : +ex.odo, pay: ex.pay || 'transfer', photos, note: String(ex.note || '').trim(), item: String(ex.item || '').trim(), by: me.email, byName: me.name, at: nowISO() };
      return mutateReq(id, r => {
        if (!canAdd(r)) throw new Error('ไม่มีสิทธิ์บันทึกค่าใช้จ่ายของงานนี้');
        r.expenses = r.expenses || [];
        const i = r.expenses.findIndex(x => x.id === e.id);
        // แก้รายการเดิม: คนขับแก้ได้เฉพาะที่ตัวเองบันทึก · เก็บผู้บันทึกคนแรกไว้ (แอดมินแก้แทน = บันทึกว่าใครแก้)
        if (i >= 0) {
          const old = r.expenses[i];
          if (!isAdmin(me) && old.by !== me.email) throw new Error('แก้ไขได้เฉพาะรายการที่ตัวเองบันทึก');
          r.expenses[i] = { ...e, by: old.by, byName: old.byName, at: old.at, editedBy: me.email, editedByName: me.name, editedAt: nowISO() };
        } else r.expenses.push(e);
        return r;
      });
    },
    async removeExpense(id, exId) {
      return mutateReq(id, r => {
        const e = (r.expenses || []).find(x => x.id === exId);
        if (!e) return r;                       // ถูกลบจากเครื่องอื่นไปแล้ว
        if (!isAdmin(me) && e.by !== me.email) throw new Error('ไม่มีสิทธิ์ลบ');
        if (!isAdmin(me) && r.closedAt && Date.now() - new Date(r.closedAt) > 30 * DAY) throw new Error('เลยกำหนดแก้ไข 30 วันแล้ว — กรุณาแจ้งแอดมิน');
        r.expenses = r.expenses.filter(x => x.id !== exId);
        return r;
      });
    },
    async closeRequest(id, note) {
      needAdmin();
      return mutateReq(id, r => {
        if (r.status !== 'returned') throw new Error('ปิดงานได้เมื่อรถทุกคันกลับถึงแล้ว');
        r.status = 'closed'; r.closedAt = nowISO(); r.history.push(H('close', note));
        return r;
      });
    },
    async reopenRequest(id) {
      needAdmin();
      return mutateReq(id, r => { r.status = 'returned'; r.history.push(H('reopen')); return r; });
    },
    // ประเมินคนขับ (เก็บแยก ไม่ผูกชื่อผู้ประเมิน) — บันทึกผลประเมิน + ทำเครื่องหมาย "ประเมินแล้ว" ในธุรกรรมเดียว
    // กันประเมินซ้ำเมื่อเปิดหลายเครื่อง และไม่มีผลประเมินค้างถ้าบันทึกไม่สำเร็จ
    async rate(id, idx, { scores, comment }) {
      const rid = uid('rt'), at = nowISO(), text = String(comment || '').trim();
      await mutateReq(id, (r, also) => {
        const a = r.assignments && r.assignments[idx];
        if (!a || r.requester.email !== me.email) throw new Error('ประเมินได้เฉพาะผู้ขอใช้รถ');
        if (a.rated) throw new Error('ประเมินงานนี้แล้ว');
        also('ratings', rid, { id: rid, at, driverId: a.driverId, vehicleId: a.vehicleId, scores, comment: text });
        a.rated = true;
        return r;
      });
    },
    async skipRating(id, idx) {
      await mutateReq(id, r => { const a = r.assignments && r.assignments[idx]; if (a) a.ratingSkipped = true; return r; });
    },
    // ── รถ ──
    async saveVehicle(v) {
      needAdmin();
      v = { ...v, id: v.id || uid('v'), seats: +v.seats || 0, no: +v.no || 0, type: KINDS[v.kind] || v.type || '', updatedAt: nowISO() };
      v.photos = await A.upload(v.photos || [], { kind: 'vehicle', ref: v.name || v.plate, label: 'รูปรถ' });
      if (v.order == null) v.order = db.vehicles.length;
      await A.put('vehicles', v.id, v); return v;
    },
    async deleteVehicle(id) {
      needAdmin();
      if (db.requests.some(r => blocking(r) && (r.assignments || []).some(a => a.vehicleId === id))) throw new Error('ลบไม่ได้ เพราะรถคันนี้มีงานที่ยังไม่เสร็จ');
      await A.del('vehicles', id); await A.del('vprivate', id).catch(() => {});
    },
    async saveVehiclePrivate(id, data) {
      needAdmin();
      const d = clone(data);
      const vn = (vehicle(id) || {}).name || id;
      for (const rp of d.repairs || []) rp.photos = await A.upload(rp.photos || [], { kind: 'repair', ref: vn, label: rp.item || 'ใบเสร็จค่าซ่อม' });
      d.docs = await A.upload(d.docs || [], { kind: 'vdoc', ref: vn, label: 'เอกสารรถ' });
      d.id = id; d.updatedAt = nowISO();
      await A.put('vprivate', id, d);
      const v = vehicle(id), ex = docExpOf(d);
      if (v && JSON.stringify(v.docExp || {}) !== JSON.stringify(ex)) await A.put('vehicles', id, { ...v, docExp: ex, updatedAt: nowISO() });
    },
    renewItems, docWarn, DOC_KINDS,
    // ต่ออายุ: ใส่วันหมดอายุใหม่ (รถ = ข้อมูลเชิงลึก · ใบขับขี่ = ข้อมูลคนขับ)
    async renewDoc(x, date) {
      needAdmin();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw new Error('กรุณาเลือกวันหมดอายุใหม่');
      if (x.kind === 'lic') { const d = driver(x.did); if (!d) throw new Error('ไม่พบคนขับ'); return api.saveDriver({ ...d, licenseExpiry: date }); }
      const p = clone(db.vprivate[x.vid] || { id: x.vid, insurance: {}, repairs: [], maintenancePlan: [], accidents: [], docs: [], notes: '' });
      p.insurance = p.insurance || {};
      if (x.kind === 'act') p.actExpiry = date; else if (x.kind === 'tax') p.taxExpiry = date; else p.insurance.expiry = date;
      return api.saveVehiclePrivate(x.vid, p);
    },
    // ข้อมูลเดิมที่บันทึกก่อนมีสำเนาในข้อมูลรถ → คัดลอกให้ครั้งเดียว (แอดมินเปิดหน้าภาพรวม)
    async syncDocExp() {
      if (!isAdmin(me)) return;
      for (const v of db.vehicles) { const p = db.vprivate[v.id]; if (!p) continue; const ex = docExpOf(p); if (JSON.stringify(v.docExp || {}) !== JSON.stringify(ex)) await A.put('vehicles', v.id, { ...v, docExp: ex }); }
    },
    // ── คนขับ ──
    async saveDriver(d) {
      needAdmin();
      d = { ...d, id: d.id || uid('d'), updatedAt: nowISO(), active: d.active !== false };
      d.photo = (await A.upload(d.photo ? [d.photo] : [], { kind: 'driver', ref: d.name, label: 'รูปคนขับ' }))[0] || '';
      if (d.order == null) d.order = db.drivers.length;
      const prevEmail = (driver(d.id) || {}).email || '';
      await A.put('drivers', d.id, d);
      if ((d.email || '') !== prevEmail) await syncDriverEmails(d.id, d.email || '');
      return d;
    },
    // งานคนขับชั่วคราว: แอดมินยืนยันว่ากรอกค่าใช้จ่ายครบแล้ว (หรือไม่มี) → ปิดรายการเตือน · on=false = ยกเลิกการยืนยัน
    async tempExpDone(id, on = true) {
      needAdmin();
      return mutateReq(id, r => {
        r.tempExpDone = on ? { at: nowISO(), by: me.email, byName: me.name || me.email } : null;
        r.history.push(H('edit', on ? `ตรวจค่าใช้จ่ายงานคนขับชั่วคราวครบแล้ว${(r.expenses || []).length ? '' : ' (ไม่มีค่าใช้จ่าย)'}` : 'ยกเลิกการยืนยันค่าใช้จ่ายงานคนขับชั่วคราว'));
        return r;
      });
    },
    // ═══ การลาของคนขับ: เก็บใน driver.leaves = [{ id, from, to (YYYY-MM-DD), reason, subId (คนขับแทน), note, at, by, byName }] ═══
    async saveLeave(driverId, x) {
      needAdmin();
      const d = driver(driverId); if (!d) throw new Error('ไม่พบคนขับ');
      const from = String(x.from || ''), to = String(x.to || x.from || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new Error('กรุณาระบุวันที่ลา');
      if (to < from) throw new Error('วันสุดท้ายที่ลาต้องไม่ก่อนวันเริ่มลา');
      const reason = String(x.reason || '').trim(); if (!reason) throw new Error('กรุณาระบุเหตุผลการลา');
      if (x.subId && (x.subId === driverId || !driver(x.subId))) throw new Error('คนขับแทนไม่ถูกต้อง');
      const l = { id: x.id || uid('lv'), from, to, reason, subId: x.subId || '', note: String(x.note || '').trim(), at: nowISO(), by: me.email, byName: me.name || me.email };
      const leaves = (d.leaves || []).filter(y => y.id !== l.id).concat(l).sort((a, b) => a.from.localeCompare(b.from));
      await A.put('drivers', d.id, { ...d, leaves, updatedAt: nowISO() });
      return l;
    },
    async deleteLeave(driverId, leaveId) {
      needAdmin();
      const d = driver(driverId); if (!d) throw new Error('ไม่พบคนขับ');
      await A.put('drivers', d.id, { ...d, leaves: (d.leaves || []).filter(y => y.id !== leaveId), updatedAt: nowISO() });
    },
    // เปลี่ยนคนขับในงานที่อนุมัติแล้ว (ยังไม่ออก) ช่วงลา → คนขับแทน · บันทึกเหตุผลในงาน + ประวัติ (แจ้งครูผู้ขอ/คนขับแทนว่าปรับคนขับ)
    async applyLeave(driverId, leaveId) {
      needAdmin();
      const d = driver(driverId), l = d && (d.leaves || []).find(y => y.id === leaveId);
      if (!l) throw new Error('ไม่พบข้อมูลการลา');
      if (!l.subId) throw new Error('ยังไม่ได้ระบุคนขับแทน');
      const sub = driver(l.subId), done = [];
      for (const r0 of leaveJobs(driverId, l)) {
        await mutateReq(r0.id, r => {
          let ch = false;
          if (!blocking(r) || !windows(r).some(([a, b]) => overlap(a, b, l.from + 'T00:00:00', l.to + 'T23:59:59'))) return r;
          (r.assignments || []).forEach(a => { if (a.driverId === driverId && a.status === 'assigned') { a.driverId = l.subId; a.sub = { forId: driverId, reason: l.reason, leaveId: l.id }; ch = true; } });
          if (ch) { r.history.push(H('reassign', `คนขับแทน: ${sub ? sub.name : '-'} แทน ${d.name} (${l.reason})`)); done.push(r.id); }
          return r;
        });
      }
      return done;
    },
    async deleteDriver(id) {
      needAdmin();
      if (db.requests.some(r => blocking(r) && (r.assignments || []).some(a => a.driverId === id))) throw new Error('ลบไม่ได้ เพราะคนขับมีงานที่ยังไม่เสร็จ');
      await A.del('drivers', id);
    },
    // ── ผู้ใช้ ──
    async saveUser(u) {
      needAdmin();
      const prev = user(u.email) || {};
      const roles = u.roles || prev.roles || ['teacher'];
      if ((roles.includes('admin') || roles.includes('superadmin') || (prev.roles || []).includes('admin')) && !isSuper(me) && JSON.stringify(roles) !== JSON.stringify(prev.roles || [])) throw new Error('เฉพาะผู้ดูแลระบบสูงสุดที่กำหนดสิทธิ์แอดมินได้');
      if (u.email === me.email && !roles.includes('superadmin') && isSuper(me)) throw new Error('ไม่สามารถถอดสิทธิ์ผู้ดูแลระบบสูงสุดของตัวเองได้');
      const x = { ...prev, ...u, email: String(u.email).toLowerCase(), roles, updatedAt: nowISO() };
      if (!x.provider) x.provider = isUsernameEmail(x.email) ? 'username' : 'google';
      if (x.active == null) x.active = true;
      if (!LOCAL) delete x.password;
      // ไม่มีสิทธิ์คนขับ = ไม่ผูกกับคนขับ
      x.driverId = roles.includes('driver') ? (x.driverId || '') : '';
      // จำข้อมูลโปรไฟล์เดิมตอนเริ่มผูกคนขับ → ถอดการผูกแล้วคืนให้ (เช่น แอดมินลองเป็นคนขับแล้วเปลี่ยนกลับ)
      const PF = ['name', 'dept', 'phone', 'position'];
      if (x.driverId && !prev.driverId && !x.profileBefore && prev.email) x.profileBefore = Object.fromEntries(PF.map(k => [k, prev[k] || '']));
      if (!x.driverId && x.profileBefore) { PF.forEach(k => { x[k] = x.profileBefore[k] || ''; }); delete x.profileBefore; }
      await A.put('users', x.email, x);
      await linkDriver(x.email, x.driverId);
      return x;
    },
    async createUsernameAccount({ username, password, name, roles, driverId, phone }) {
      needAdmin();
      username = normUser(username);
      if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw new Error('ชื่อผู้ใช้ใช้ได้เฉพาะ a-z 0-9 . _ - (3–30 ตัว)');
      if (String(password || '').length < 6) throw new Error('รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร');
      if (user(emailOf(username))) throw new Error('ชื่อผู้ใช้นี้ถูกใช้แล้ว');
      if ((roles || []).some(r => r === 'admin' || r === 'superadmin') && !isSuper(me)) throw new Error('เฉพาะผู้ดูแลระบบสูงสุดที่สร้างบัญชีแอดมินได้');
      const email = await A.createAccount({ username, password });
      const u = { email, name: String(name || '').trim(), dept: roles.includes('driver') ? 'งานยานพาหนะ' : 'ฝ่ายบริหารงานทั่วไป', phone: phone || '', position: roles.includes('driver') ? 'พนักงานขับรถ' : 'เจ้าหน้าที่', roles, active: true, provider: 'username', mustChangePassword: true, driverId: driverId || '', createdAt: nowISO(), createdBy: me.email };
      if (LOCAL) u.password = password;
      if (!roles.includes('driver')) u.driverId = '';
      await A.put('users', email, u);
      await linkDriver(email, u.driverId);
      return u;
    },
    async resetPassword(email, password) {
      needAdmin();
      if (String(password || '').length < 6) throw new Error('รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร');
      await A.setPassword(email, password);
      const u = user(email);
      if (u) await A.put('users', email, { ...u, mustChangePassword: true, ...(LOCAL ? { password } : {}) });
    },
    async removeUser(email) {
      needAdmin();
      if (email === me.email) throw new Error('ลบบัญชีตัวเองไม่ได้');
      const u = user(email);
      if (u && (u.roles || []).includes('superadmin') && !isSuper(me)) throw new Error('ไม่มีสิทธิ์');
      await A.del('users', email);
      await linkDriver(email, '');
    },
    // ── ตั้งค่า ──
    async saveSettings(s) {
      needAdmin();
      const x = clone(s);
      for (const c of x.committee || []) c.photo = (await A.upload(c.photo ? [c.photo] : [], { kind: 'committee', ref: c.name || c.position, label: 'รูป' }))[0] || '';
      await A.put('settings', 'settings', { ...db.settings, ...x });
    },
    async deletePlace(id) { needAdmin(); await A.del('places', id); },
    // list = [{ name, dorm, phone }] ตามลำดับที่จะแสดง · ชื่อเดิมใช้ id เดิม · ที่ไม่อยู่ในรายการแล้วลบออก
    async saveCarers(list) {
      needAdmin();
      const cur = db.carers || [];
      const out = list.filter(c => c && String(c.name || '').trim()).map((c, i) => ({ id: (cur.find(x => x.name === c.name.trim()) || {}).id || uid('cr'), order: i, name: c.name.trim(), dorm: String(c.dorm || '').trim(), phone: String(c.phone || '').trim() }));
      const keep = new Set(out.map(c => c.id));
      for (const c of cur) if (!keep.has(c.id)) await A.del('carers', c.id);
      for (const c of out) await A.put('carers', c.id, c);
    },
    // ═══ ดูแลระบบ: บันทึกข้อผิดพลาดอัตโนมัติ · เรื่องที่ผู้ใช้แจ้ง ═══
    // บันทึกข้อผิดพลาด (เงียบ ไม่แจ้งผู้ใช้ · จำกัด 15 ครั้งต่อการเปิดเว็บ · ข้อความซ้ำบันทึกครั้งเดียว)
    async logError(x = {}) {
      try {
        if (!me || authState !== 'in') return;
        const msg = String(x.msg || '').slice(0, 1500); if (!msg) return;
        api._errSeen = api._errSeen || new Set();
        if (api._errSeen.has(msg) || api._errSeen.size >= 15) return;
        api._errSeen.add(msg);
        const id = uid('er');
        const ver = ((document.querySelector('script[src*="store.js"]') || {}).src || '').split('v=')[1] || '';
        await A.put('errlog', id, { id, at: nowISO(), email: me.email, name: me.name || '', roles: (me.roles || []).join(','), page: String(location.hash || '').slice(0, 200), kind: String(x.kind || 'js').slice(0, 20), msg, stack: String(x.stack || '').slice(0, 3000), ua: String(navigator.userAgent || '').slice(0, 300), ver: ver.slice(0, 30) });
      } catch (e) { /* บันทึกไม่สำเร็จก็ข้าม (ไม่ให้วนซ้ำ) */ }
    },
    async errorList() { needAdmin(); return (await A.list('errlog')).sort((a, b) => b.at.localeCompare(a.at)); },
    async clearErrors(ids) { needAdmin(); for (let i = 0; i < ids.length; i += 20) await Promise.all(ids.slice(i, i + 20).map(id => A.del('errlog', id))); },
    // ผู้ใช้แจ้งปัญหา/ข้อเสนอแนะ (แนบรูปหน้าจอได้)
    async sendFeedback({ type = 'bug', text = '', photos = [], page = '' } = {}) {
      if (!me) throw new Error('กรุณาเข้าสู่ระบบ');
      const t = String(text || '').trim(); if (!t) throw new Error('กรุณาเล่าปัญหา/ข้อเสนอแนะ');
      const id = uid('fb');
      const ph = photos.length ? await A.upload(photos, { kind: 'feedback', ref: id, label: 'แจ้งปัญหา' }) : [];
      const o = { id, at: nowISO(), email: me.email, name: me.name || me.email, roles: (me.roles || []).join(','), type: ['bug', 'idea', 'other'].includes(type) ? type : 'other', text: t.slice(0, 4000), photos: ph, page: String(page || '').slice(0, 200), ua: String(navigator.userAgent || '').slice(0, 300), status: 'new' };
      await A.put('feedback', id, o); return o;
    },
    async setFeedback(id, status, note = '') {
      needAdmin();
      const f = (db.feedback || []).find(x => x.id === id); if (!f) throw new Error('ไม่พบรายการ');
      await A.put('feedback', id, { ...f, status, note: String(note || '').trim(), doneBy: me.email, doneByName: me.name || me.email, doneAt: nowISO() });
    },
    async deleteFeedback(id) { needAdmin(); await A.del('feedback', id); },
    // ═══ ค่าล่วงเวลาคนขับ: ระบบคำนวณจากเวลาออก/กลับถึง · แอดมินปรับรายวันได้ (คนขับแก้ไม่ได้) ═══
    // x = { driverId, date: 'YYYY-MM-DD', hours, amount, note } → เอกสาร ot/{driverId}_{date}
    async saveOt(x) {
      needAdmin();
      const d = driver(x.driverId); if (!d) throw new Error('ไม่พบคนขับ');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date || '')) throw new Error('วันที่ไม่ถูกต้อง');
      const amount = Math.max(0, Math.round(+x.amount || 0)), hours = Math.max(0, +x.hours || 0);
      const id = `${d.id}_${x.date}`;
      const o = { id, driverId: d.id, driverEmail: d.email || '', date: x.date, hours, amount, note: String(x.note || '').trim(), by: me.email, byName: me.name || me.email, at: nowISO() };
      await A.put('ot', id, o); return o;
    },
    async deleteOt(id) { needAdmin(); await A.del('ot', id); },
    // เวรวันอาทิตย์: { order: [driverId…], start: 'YYYY-MM-DD' (วันอาทิตย์ที่คนแรกเข้าเวร), swaps: { 'YYYY-MM-DD': driverId } }
    // key = 'dutyRoster' (เวรวันอาทิตย์) | 'eveRoster' (เวรเย็น จ.–ศ. อยู่ถึง 18.00 สัปดาห์ละ 1 คน) | 'dormRoster' (คนขับหอพัก สลับวันต่อวัน)
    async saveRoster(r, key = 'dutyRoster') { needAdmin(); if (!['dutyRoster', 'eveRoster', 'dormRoster'].includes(key)) throw new Error('ตารางเวรไม่ถูกต้อง'); await A.put('settings', 'settings', { ...db.settings, [key]: { order: r.order || [], start: r.start || '', swaps: r.swaps || {} } }); },
    // ระบบจริง: นำเข้ารถ 14 คัน + คนขับ 7 คน + สถานที่ยอดนิยม (จากตารางข้อมูลรถของโรงเรียน) เมื่อฐานข้อมูลยังว่าง
    // โหลดข้อมูลย้อนหลังให้ครบก่อน (ใช้ก่อนล้างข้อมูลตามช่วงวันที่)
    async ensureHistory() { if (!A) return; if (A.histState() === 'none') await A.loadHistory(); for (let i = 0; i < 150 && A.histState() === 'loading'; i++) await new Promise(r => setTimeout(r, 200)); },
    // ═══ ล้างข้อมูล (เฉพาะผู้ดูแลระบบสูงสุด) → ย้ายไปถังขยะ เก็บ 30 วัน กู้คืนได้ แล้วจึงลบถาวร ═══
    TRASH_DAYS,
    // หาเอกสารที่จะล้างตามตัวกรอง: kinds = ['requests','ratings','places','users'] · from/to = 'YYYY-MM-DD' · status[] · category · vehicleId
    purgeMatch(o = {}) {
      const inR = d => { if (!d) return !o.from && !o.to; const x = String(d).slice(0, 10); return (!o.from || x >= o.from) && (!o.to || x <= o.to); };
      const K = new Set(o.kinds || []), out = { requests: [], ratings: [], places: [], users: [], ot: [] };
      if (K.has('ot')) out.ot = (db.ot || []).filter(x => inR(x.date));
      if (K.has('requests')) out.requests = db.requests.filter(r => inR(r.startAt) && (!(o.status || []).length || o.status.includes(r.status)) && (!o.category || (r.category || '') === o.category) && (!o.vehicleId || (r.assignments || []).some(a => a.vehicleId === o.vehicleId)) && (o.active || !blocking(r)));   // active = รวมงานที่ยังไม่จบ (ล้างข้อมูลทดลอง)
      if (K.has('ratings')) out.ratings = db.ratings.filter(x => inR(x.at) && (!o.vehicleId || x.vehicleId === o.vehicleId));
      if (K.has('places')) out.places = db.places.filter(p => (!o.from && !o.to) || inR(p.usedAt));
      if (K.has('users')) out.users = db.users.filter(u => u.active === false && u.email !== me.email && !has(u, 'superadmin'));
      return out;
    },
    async purgeData(match, note = '') {
      if (!isSuper(me)) throw new Error('เฉพาะผู้ดูแลระบบสูงสุด');
      const batch = uid('tb'), at = nowISO(), expireAt = new Date(Date.now() + TRASH_DAYS * 864e5).toISOString();
      const label = (kind, x) => kind === 'requests' ? `${x.id} · ${destName(x)} · ${(x.requester || {}).name || ''}` : kind === 'ratings' ? `ประเมิน ${(driver(x.driverId) || {}).name || ''} · ${String(x.at || '').slice(0, 10)}` : kind === 'places' ? x.name : kind === 'ot' ? `ค่าล่วงเวลา ${(driver(x.driverId) || {}).name || ''} · ${x.date} · ${x.amount} บาท` : `${x.name || ''} (${x.email})`;
      const jobs = [];
      for (const kind of ['requests', 'ratings', 'places', 'users', 'ot']) for (const x of match[kind] || []) jobs.push({ kind, x });
      let n = 0;
      for (let i = 0; i < jobs.length; i += 20) {
        await Promise.all(jobs.slice(i, i + 20).map(async ({ kind, x }) => {
          const docId = kind === 'users' ? x.email : x.id, id = uid('t');
          await A.put('trash', id, { id, batch, kind, docId, label: label(kind, x), data: x, at, by: me.email, byName: me.name || me.email, note, expireAt });
          await A.del(kind, docId);
          if (kind === 'users') await linkDriver(x.email, '').catch(() => {});
          n++;
        }));
      }
      return { n, batch };
    },
    // อ่านถังขยะ (ลบรายการที่ครบ 30 วันทิ้งถาวรไปพร้อมกัน)
    async trashList() {
      if (!isSuper(me)) return [];
      const all = await A.list('trash'), now = nowISO(), keep = [];
      for (const t of all) { if (t.expireAt && t.expireAt < now) await A.del('trash', t.id).catch(() => {}); else keep.push(t); }
      return keep.sort((a, b) => b.at.localeCompare(a.at));
    },
    async counterInfo() {
      const y = beYear(new Date()), pre = `VR-${y}-`;
      const left = db.requests.filter(r => String(r.id).startsWith(pre)).length;
      const inTrash = (await api.trashList()).filter(t => t.kind === 'requests' && String(t.docId).startsWith(pre)).length;
      return { y, n: await A.getCounter(y), left, inTrash };
    },
    async resetCounter() {
      if (!isSuper(me)) throw new Error('เฉพาะผู้ดูแลระบบสูงสุด');
      await api.ensureHistory();
      const c = await api.counterInfo();
      if (c.left) throw new Error(`ยังมีคำขอปี ${c.y} อยู่ ${c.left} รายการ — ล้างข้อมูลคำขอก่อน`);
      if (c.inTrash) throw new Error(`ยังมีคำขอปี ${c.y} ในถังขยะ ${c.inTrash} รายการ — ลบถาวรก่อน (กันเลขซ้ำตอนกู้คืน)`);
      await A.setCounter(c.y, 0);
      return c.y;
    },
    async restoreTrash(items) {
      if (!isSuper(me)) throw new Error('เฉพาะผู้ดูแลระบบสูงสุด');
      for (const t of items) {
        await A.put(t.kind, t.docId, t.data);
        await A.del('trash', t.id);
        if (t.kind === 'users' && t.data.driverId) await linkDriver(t.data.email, t.data.driverId).catch(() => {});
      }
    },
    async deleteTrash(items) {
      if (!isSuper(me)) throw new Error('เฉพาะผู้ดูแลระบบสูงสุด');
      for (let i = 0; i < items.length; i += 20) await Promise.all(items.slice(i, i + 20).map(t => A.del('trash', t.id)));
    },
    async importDefaults() {
      if (!isSuper(me)) throw new Error('เฉพาะผู้ดูแลระบบสูงสุด');
      const s = seed();
      for (const d of s.drivers) await A.put('drivers', d.id, { ...d, licenseExpiry: '', email: '' });
      for (const v of s.vehicles) await A.put('vehicles', v.id, { ...v, photos: v.photos, maint: { active: false, from: '', to: '', note: '' }, note: '' });
      for (const v of s.vehicles) await A.put('vprivate', v.id, { id: v.id, chassisNo: '', engineNo: '', fuelType: '', fuelCard: '', actExpiry: '', taxExpiry: '', insurance: { company: '', cls: '', policyNo: '', expiry: '', phone: '' }, repairs: [], maintenancePlan: [], accidents: [], docs: [], notes: '' });
      for (const p of s.places) await A.put('places', p.id, { ...p, count: 0 });
      if (!db.settings.committee || !db.settings.committee.length || !db.settings.updatedAt) await A.put('settings', 'settings', { ...defaultSettings(), ...db.settings, updatedAt: nowISO() });
    }
  };
  return api;
})();
