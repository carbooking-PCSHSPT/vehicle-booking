/* ═══════════════════════════════════════════════════════════
   UI — ตัวช่วยหน้าจอ: รูปแบบวันเวลา ป้ายสถานะ ป๊อปอัป แจ้งเตือน ไฟล์/รูปภาพ
   ═══════════════════════════════════════════════════════════ */
const UI = (() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

  const fmt = {
    // เบอร์โทรรูปแบบเดียวกันทั้งระบบ: 08x-xxx-xxxx · 02-xxx-xxxx
    phone: p => { const d = String(p || '').replace(/[^0-9]/g, ''); return d.length === 10 ? d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6) : d.length === 9 ? d.slice(0, 2) + '-' + d.slice(2, 5) + '-' + d.slice(5) : String(p || ''); },
    date: d => d ? new Date(d).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : '-',
    dateLong: d => d ? new Date(d).toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '-',
    dateMid: d => d ? new Date(d).toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' }) : '-',
    dayMonth: d => new Date(d).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }),
    time: d => d ? new Date(d).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false }) : '-',
    dt: d => d ? `${fmt.date(d)} ${fmt.time(d)} น.` : '-',
    when: d => sameDay(d, new Date()) ? `${fmt.time(d)} น.` : `${fmt.dayMonth(d)} ${fmt.time(d)} น.`,
    range(a, b) {
      if (sameDay(a, b)) return `${fmt.date(a)} · ${fmt.time(a)}–${fmt.time(b)} น.`;
      return `${fmt.date(a)} ${fmt.time(a)} – ${fmt.date(b)} ${fmt.time(b)} น.`;
    },
    days(a, b) { const d = Math.round((new Date(b).setHours(0, 0, 0, 0) - new Date(a).setHours(0, 0, 0, 0)) / 864e5) + 1; return d; },
    dur(ms) { const m = Math.max(0, Math.round(ms / 6e4)), h = Math.floor(m / 60); return h ? `${h} ชม. ${m % 60 ? (m % 60) + ' นาที' : ''}`.trim() : `${m} นาที`; },
    ago(d) {
      const s = (Date.now() - new Date(d)) / 1000;
      if (s < 60) return 'เมื่อสักครู่';
      if (s < 3600) return `${Math.floor(s / 60)} นาทีที่แล้ว`;
      if (s < 86400) return `${Math.floor(s / 3600)} ชั่วโมงที่แล้ว`;
      if (s < 86400 * 7) return `${Math.floor(s / 86400)} วันที่แล้ว`;
      return fmt.date(d);
    },
    money: n => (+n || 0).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 }),
    num: (n, d = 0) => (+n || 0).toLocaleString('th-TH', { minimumFractionDigits: d, maximumFractionDigits: d }),
    // แปลงเป็นค่าสำหรับ <input type="datetime-local">
    local: d => { if (!d) return ''; const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); },
    localDate: d => { if (!d) return ''; const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); }
  };

  // แปลง 'YYYY-MM-DD' จากลิงก์เป็นวันที่ (ค่าผิดรูปแบบ → วันนี้ ไม่ให้หน้าเว็บพัง)
  const dayOf = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(); return isNaN(d) ? new Date() : d; };
  const pill = (m, extra = '') => m ? `<span class="pill tone-${m.tone} ${m.pulse ? 'pulse' : ''} ${extra}">${esc(m.label)}</span>` : '';
  const kindIcon = k => ({ bus: 'bus', minibus: 'bus', car: 'car', suv: 'car', pickup: 'truck', truck: 'truck', truck6: 'truck', special: 'cart' }[k] || 'van');
  const avatar = (name, cls = '') => `<span class="avatar ${cls}">${esc((String(name || '?').replace(/^(นาย|นางสาว|นาง|ครู|ดร\.)\s*/, '').trim()[0]) || '?')}</span>`;
  const empty = (text, ic = 'info', extra = '') => `<div class="empty">${icon(ic)}<p>${text}</p>${extra}</div>`;

  // ───────── แจ้งเตือนชั่วคราว ─────────
  function toast(msg, kind = 'ok') {
    let wrap = $('#toasts');
    if (!wrap) { wrap = document.createElement('div'); wrap.id = 'toasts'; document.body.appendChild(wrap); }
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.innerHTML = `${icon(kind === 'error' ? 'alert' : kind === 'info' ? 'info' : 'checkCircle')}<span>${esc(msg)}</span>`;
    wrap.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 400); }, kind === 'error' ? 5200 : 3200);
  }

  // ───────── ป๊อปอัป ─────────
  let modalStack = 0;
  function modal({ title = '', body = '', actions = [], size = '', onOpen, dismissable = true } = {}) {
    return new Promise(resolve => {
      const el = document.createElement('div');
      el.className = 'modal-wrap';
      el.innerHTML = `
        <div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <header class="modal-head"><h3>${title}</h3>${dismissable ? `<button class="icon-btn sm" data-x aria-label="ปิด">${icon('x')}</button>` : ''}</header>
          <div class="modal-body">${body}</div>
          ${actions.length ? `<footer class="modal-foot">${actions.map((a, i) => `<button class="btn ${a.kind || 'btn-ghost'}" data-act="${i}" type="button">${a.icon ? icon(a.icon) : ''}${esc(a.label)}</button>`).join('')}</footer>` : ''}
        </div>`;
      document.body.appendChild(el);
      // มือถือ: วางป๊อปอัปในส่วนที่มองเห็นจริง (100vh รวมพื้นที่ใต้แถบเบราว์เซอร์ และไม่หักคีย์บอร์ด → ปุ่มบันทึกหลุดจอ)
      const vv = window.visualViewport;
      const fit = () => { const h = vv ? vv.height : window.innerHeight; el.style.setProperty('--vvh', h + 'px'); if (vv) { el.style.top = vv.offsetTop + 'px'; el.style.height = h + 'px'; el.style.bottom = 'auto'; } };
      fit();
      if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }
      if (!modalStack && !(window.CSS && CSS.supports && CSS.supports('scrollbar-gutter', 'stable'))) { const sw = window.innerWidth - document.documentElement.clientWidth; if (sw > 0) document.body.style.paddingRight = sw + 'px'; }
      document.body.classList.add('modal-open');
      modalStack++;
      requestAnimationFrame(() => el.classList.add('show'));
      const close = (v) => {
        el.classList.remove('show');
        setTimeout(() => { el.remove(); modalStack--; if (!modalStack) { document.body.classList.remove('modal-open'); document.body.style.paddingRight = ''; document.dispatchEvent(new Event('ui:modal-closed')); } }, 250);
        document.removeEventListener('keydown', onKey);
        if (vv) { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); }
        resolve(v);
      };
      const onKey = e => { if (e.key === 'Escape' && dismissable) close(null); };
      document.addEventListener('keydown', onKey);
      el.addEventListener('click', async e => {
        if (dismissable && (e.target === el || e.target.closest('[data-x]'))) return close(null);
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const a = actions[+b.dataset.act];
        if (a.onClick) {
          b.disabled = true;
          try { const r = await a.onClick(el, close); if (r !== false) close(r === undefined ? a.value ?? true : r); }
          catch (err) { toast(err.message || String(err), 'error'); }
          finally { b.disabled = false; }
        } else close(a.value ?? true);
      });
      if (onOpen) onOpen(el, close);
      stackTables(el);
      const f = el.querySelector('input:not([type=hidden]),textarea,select');
      if (f && !('ontouchstart' in window)) setTimeout(() => f.focus(), 60);
    });
  }
  function confirm(msg, { title = 'ยืนยัน', ok = 'ยืนยัน', danger = false, input = null } = {}) {
    const body = `<p class="muted">${msg}</p>${input ? `<div class="field" style="margin-top:14px"><label>${esc(input.label)}${input.required ? ' <b class="req">*</b>' : ''}</label><textarea id="cfIn" rows="3" placeholder="${esc(input.placeholder || '')}">${esc(input.value || '')}</textarea></div>` : ''}`;
    return modal({
      title, body, actions: [
        { label: 'ยกเลิก', value: false },
        { label: ok, kind: danger ? 'btn-danger' : 'btn-primary', onClick: el => {
          if (!input) return true;
          const v = el.querySelector('#cfIn').value.trim();
          if (input.required && !v) { toast(`กรุณากรอก${input.label}`, 'error'); return false; }
          return { value: v };
        } }
      ]
    });
  }

  // ───────── ไฟล์และรูปภาพ ─────────
  // ย่อรูปก่อนอัปโหลด (กว้างไม่เกิน maxW, JPEG) · PDF รับตามขนาดที่กำหนด
  function readFiles(fileList, { maxW = 1600, quality = .82, allowPdf = false, maxPdfMB = 8 } = {}) {
    return Promise.all([...fileList].map(f => new Promise((res, rej) => {
      if (f.type === 'application/pdf') {
        if (!allowPdf) return rej(new Error('รับเฉพาะไฟล์รูปภาพ'));
        if (f.size > maxPdfMB * 1048576) return rej(new Error(`ไฟล์ PDF ต้องไม่เกิน ${maxPdfMB} MB`));
        const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('อ่านไฟล์ไม่สำเร็จ')); r.readAsDataURL(f); return;
      }
      if (!/^image\//.test(f.type)) return rej(new Error('รับเฉพาะไฟล์รูปภาพ' + (allowPdf ? ' หรือ PDF' : '')));
      const img = new Image(), url = URL.createObjectURL(f);
      img.onload = () => {
        const r = Math.min(1, maxW / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('เปิดรูปไม่สำเร็จ')); };
      img.src = url;
    })));
  }
  const isPdf = ref => /^data:application\/pdf/.test(ref) || /\.pdf$/i.test(ref) || /^drive:.*#pdf$/.test(ref);
  // เติมรูป/ไฟล์ที่เก็บใน Drive (โหลดผ่าน Apps Script เมื่อแสดงผล)
  // ข้อความบรรทัดเดียว (ชื่อ-นามสกุล ชื่อโรงเรียน ฯลฯ): ย่อตัวอักษรให้พอดีความกว้าง (ไม่ต่ำกว่า 70%) — ไม่ตัดกลางคำ
  function fitText(root = document) {
    $$('.fitw', root).forEach(el => {
      el.style.fontSize = '';
      const box = el.parentElement; if (!box || !box.clientWidth) return;
      const fs0 = parseFloat(getComputedStyle(el).fontSize); let fs = fs0, n = 0;
      const avail = () => box.clientWidth - (parseFloat(getComputedStyle(box).paddingLeft) || 0) - (parseFloat(getComputedStyle(box).paddingRight) || 0);
      while (el.scrollWidth > avail() + 1 && fs > fs0 * .7 && n++ < 40) { fs -= .5; el.style.fontSize = fs + 'px'; }
    });
  }
  let fitT = 0; addEventListener('resize', () => { clearTimeout(fitT); fitT = setTimeout(() => fitText(), 150); });
  // รูปโปร่งใส 1×1 (ตัวยึดระหว่างโหลด/โหลดไม่สำเร็จ — ไม่ขึ้นไอคอนรูปแตก)
  const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  // โหลดไม่สำเร็จ (เช่น ไม่มีเน็ต) → ลองใหม่เมื่อกลับมาออนไลน์
  if (typeof window !== 'undefined') window.addEventListener('online', () => setTimeout(() => { $$('img.broken[data-file]').forEach(i => { i._h = 0; i.classList.remove('broken'); }); hydrate(document); }, 1500));
  function hydrate(root = document) {
    if (root.querySelector && root.querySelector('.fitw')) { fitText(root); if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fitText(root)); }
    $$('img[data-file]', root).forEach(img => {
      if (img._h) return; img._h = 1;
      // ระหว่างโหลด: แสดงพื้นวิบวับแทนข้อความ alt (ไม่ให้ชื่อคนล้นวงกลมรูป)
      img.classList.add('ld');
      // รูปที่แสดงเล็ก (ความกว้างจริงบนจอ × ความละเอียดจอ ≤ 260px) → ขอรูปย่อ โหลดเร็วกว่ามาก
      const w = img.getBoundingClientRect().width || img.parentElement?.getBoundingClientRect().width || 0;
      const small = w > 0 && w * (window.devicePixelRatio || 1) <= 260;
      Store.fileUrl(img.dataset.file, { small }).then(u => { img.onload = () => img.classList.remove('ld'); img.src = u; if (img.complete) img.classList.remove('ld'); }).catch(() => { img.classList.remove('ld'); img.alt = ''; img.src = BLANK; img.classList.add('broken'); });
    });
    stackTables(root);
  }
  // ตาราง 4 คอลัมน์ขึ้นไป → บนมือถือแสดงเป็นการ์ดทีละแถว (CSS .lt640 .tbl.tbl-cards) โดยติดป้ายชื่อคอลัมน์ให้แต่ละช่อง
  function stackTables(root = document) {
    $$('table.tbl', root).forEach(t => {
      if (t.classList.contains('mtx') || t.dataset.nostack != null) return;
      const head = t.tHead && t.tHead.rows[0];
      const hs = head ? [...head.cells].map(th => th.textContent.trim()) : [];
      if (hs.length < 4) return;
      t.classList.add('tbl-cards');
      [...t.tBodies, ...(t.tFoot ? [t.tFoot] : [])].forEach(sec => [...sec.rows].forEach(tr => {
        const cells = [...tr.cells]; let col = 0;
        cells.forEach((td, k) => {
          if (td.colSpan > 1) td.classList.add('st-span');
          else {
            td.dataset.label = hs[col] || '';
            if (k === 0) td.classList.add('st-head');
            else if (!hs[col] && k === cells.length - 1) { td.classList.add('st-act'); tr.classList.add('st-has-act'); }
          }
          col += td.colSpan || 1;
        });
      }));
    });
  }
  // มือถือ (โดยเฉพาะ iPhone/Safari) บล็อกหน้าต่างใหม่ที่เปิดหลังรอโหลด → เปิดแท็บว่างทันทีตอนกด แล้วค่อยใส่ลิงก์
  async function openFile(ref) {
    let w = null;
    try { w = window.open('', '_blank'); if (w) w.document.write('<title>กำลังเปิดไฟล์…</title><p style="font:16px sans-serif;padding:24px;color:#555">กำลังเปิดไฟล์…</p>'); } catch (e) { w = null; }
    try {
      let u = await Store.fileUrl(ref);
      if (/^data:/.test(u)) { const b = await (await fetch(u)).blob(); u = URL.createObjectURL(b); }
      if (w && !w.closed) w.location.href = u;
      else if (!window.open(u, '_blank')) location.href = u;   // เปิดแท็บไม่ได้ (เช่น แอป LINE) → เปิดในหน้าเดิม
    } catch (e) { if (w && !w.closed) w.close(); toast('เปิดไฟล์ไม่สำเร็จ: ' + e.message, 'error'); }
  }
  // เบราว์เซอร์ในแอป (LINE / Facebook / Messenger / Instagram) สั่งพิมพ์ไม่ได้
  const inApp = () => /\bLine\/|FBAN|FBAV|FB_IAB|Instagram|Messenger/i.test(navigator.userAgent || '');
  const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  // แสดงรูปย่อ (รองรับ PDF)
  const thumb = (ref, cls = '') => isPdf(ref) || /^drive:/.test(ref) && /pdf/i.test(ref)
    ? `<button type="button" class="thumb pdf ${cls}" data-view="${esc(ref)}">${icon('file')}<span>PDF</span></button>`
    : `<button type="button" class="thumb ${cls}" data-view="${esc(ref)}"><img ${/^drive:/.test(ref) ? `data-file="${esc(ref)}" src="${BLANK}"` : `src="${esc(ref)}"`} alt="ไฟล์แนบ" loading="lazy"></button>`;
  const img = (ref, alt = '', cls = '') => ref ? (/^drive:/.test(ref) ? `<img class="${cls}" data-file="${esc(ref)}" src="${BLANK}" alt="${esc(alt)}">` : `<img class="${cls}" src="${esc(ref)}" alt="${esc(alt)}" loading="lazy">`) : '';

  // อ่านค่าฟอร์ม
  function formData(form) {
    const o = {};
    $$('[name]', form).forEach(el => {
      if (el.type === 'checkbox') { if ('multi' in el.dataset) { (o[el.name] = o[el.name] || []); if (el.checked) o[el.name].push(el.value); } else o[el.name] = el.checked; }
      else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; }
      else o[el.name] = el.value;
    });
    return o;
  }
  const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  // แอนิเมชัน: ปรากฏเมื่อเลื่อนถึง + นับตัวเลข
  let io = null;
  function animate(root = document, { quiet = false } = {}) {
    // วาดซ้ำหน้าเดิม: แสดงผลทันที ไม่นับเลขใหม่/ไม่เลื่อนปรากฏใหม่
    if (quiet) {
      $$('.reveal', root).forEach(el => el.classList.add('in'));
      $$('[data-count]', root).forEach(el => { el._c = 1; const to = parseFloat(el.dataset.count) || 0, dec = +(el.dataset.dec || 0); el.textContent = to.toLocaleString('th-TH', { minimumFractionDigits: dec, maximumFractionDigits: dec }); });
      return;
    }
    if (!io) io = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return;
      e.target.classList.add('in');
      if (e.target.dataset.count !== undefined && !e.target._c) { e.target._c = 1; countUp(e.target); }
      io.unobserve(e.target);
    }), { threshold: .12, rootMargin: '0px 0px -30px 0px' });
    $$('.reveal:not(.in), [data-count]', root).forEach(el => { if (!el._c) io.observe(el); });
  }
  function countUp(el) {
    const to = parseFloat(el.dataset.count) || 0, dec = +(el.dataset.dec || 0), t0 = performance.now();
    const step = t => { const p = Math.min(1, (t - t0) / 1200), e = 1 - Math.pow(1 - p, 3); el.textContent = (to * e).toLocaleString('th-TH', { minimumFractionDigits: dec, maximumFractionDigits: dec }); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  // ปุ่มกดแล้วแสดงสถานะกำลังทำงาน
  async function busy(btn, fn) {
    // ปุ่มระหว่างทำงาน: วงล้อหมุน + ข้อความ (ปุ่มแคบแสดงแค่วงล้อ) · กำหนดข้อความเองได้ด้วย data-busy-text
    if (btn) {
      const t = btn.offsetWidth >= 140 ? (btn.dataset.busyText || 'กำลังบันทึก…') : '';
      btn.disabled = true; btn.classList.add('loading');
      const s = document.createElement('span'); s.className = 'bt-busy';
      s.innerHTML = '<svg class="bt-wheel" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.3" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/><path d="M12 3.5v6.2M12 14.3v6.2M3.5 12h6.2M14.3 12h6.2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' + (t ? `<span>${esc(t)}</span>` : '');
      btn.appendChild(s);
    }
    try { return await fn(); }
    catch (e) { toast(e.message || String(e), 'error'); throw e; }
    finally { if (btn) { btn.disabled = false; btn.classList.remove('loading'); btn.querySelectorAll('.bt-busy').forEach(x => x.parentNode.removeChild(x)); } }
  }

  // ดาวน์โหลด Excel (ใช้ SheetJS ถ้ามี ถ้าไม่มีส่งออก CSV)
  function exportSheets(filename, sheets) {
    if (window.XLSX) {
      const wb = XLSX.utils.book_new();
      sheets.forEach(s => { const ws = XLSX.utils.aoa_to_sheet([s.head, ...s.rows]); ws['!cols'] = s.head.map(() => ({ wch: 18 })); XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31)); });
      XLSX.writeFile(wb, filename + '.xlsx');
    } else {
      const s = sheets[0];
      const csv = [s.head, ...s.rows].map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = filename + '.csv'; a.click();
    }
  }

  // ── ช่องเซ็นชื่อ (วาดด้วยนิ้ว/ปากกา/เมาส์ เท่านั้น) ──
  // คืน { clear, isEmpty, check() → ข้อความผิดพลาด|'' , toPNG() → dataURL ที่ตัดขอบแล้ว (พื้นโปร่งใส หมึกสีน้ำเงินเข้ม) }
  function signaturePad(canvas, { ink = '#14215e', onChange, thick = 1 } = {}) {   // thick = ความหนาเส้นบนจอ (1 = ปกติ)
    const ctx = canvas.getContext('2d');
    let strokes = [], cur = null;
    const fit = () => {
      const r = canvas.getBoundingClientRect(), d = window.devicePixelRatio || 1;
      if (!r.width) return;
      canvas.width = Math.round(r.width * d); canvas.height = Math.round(r.height * d);
      redraw();
    };
    const pt = e => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, p: e.pressure || .5 }; };
    const drawStroke = s => {
      const W = canvas.width, Hh = canvas.height, lw = Math.max(2, W / 260) * thick;
      ctx.strokeStyle = ink; ctx.fillStyle = ink; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = lw;
      if (s.length === 1) { ctx.beginPath(); ctx.arc(s[0].x * W, s[0].y * Hh, lw / 2, 0, 7); ctx.fill(); return; }
      ctx.beginPath(); ctx.moveTo(s[0].x * W, s[0].y * Hh);
      for (let i = 1; i < s.length - 1; i++) { const mx = (s[i].x + s[i + 1].x) / 2, my = (s[i].y + s[i + 1].y) / 2; ctx.quadraticCurveTo(s[i].x * W, s[i].y * Hh, mx * W, my * Hh); }
      const l = s[s.length - 1]; ctx.lineTo(l.x * W, l.y * Hh); ctx.stroke();
    };
    const redraw = () => { ctx.clearRect(0, 0, canvas.width, canvas.height); strokes.forEach(drawStroke); };
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', e => { e.preventDefault(); try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* บางเครื่องไม่รองรับ */ } cur = [pt(e)]; strokes.push(cur); redraw(); });
    canvas.addEventListener('pointermove', e => { if (!cur) return; e.preventDefault(); const co = e.getCoalescedEvents ? e.getCoalescedEvents() : []; (co.length ? co : [e]).forEach(x => cur.push(pt(x))); redraw(); });
    const end = () => { if (cur) { cur = null; onChange && onChange(); } };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end); canvas.addEventListener('pointerleave', end);
    window.addEventListener('resize', fit);
    requestAnimationFrame(fit);
    const bbox = () => {
      let x0 = 1, y0 = 1, x1 = 0, y1 = 0, len = 0;
      const ar = canvas.width / (canvas.height || 1);
      strokes.forEach(s => s.forEach((p, i) => { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); if (i) len += Math.hypot((p.x - s[i - 1].x) * ar, p.y - s[i - 1].y); }));
      return { x0, y0, x1, y1, len };
    };
    return {
      clear() { strokes = []; redraw(); onChange && onChange(); },
      isEmpty: () => !strokes.length,
      // กันลายเซ็นที่สั้น/เล็กเกินไป (เช่น จุดเดียว หรือขีดสั้น ๆ)
      check() {
        if (!strokes.length) return 'กรุณาเซ็นชื่อในกรอบ';
        const b = bbox();
        if (b.x1 - b.x0 < .18 || b.len < .9) return 'ลายเซ็นสั้นหรือเล็กเกินไป กรุณาเซ็นใหม่อีกครั้ง';
        return '';
      },
      // ตัดขอบว่าง แล้ววาดใหม่ที่ความสูง 180px (คมชัดเมื่อพิมพ์ ~1.3 ซม.)
      toPNG() {
        const b = bbox(), ar = canvas.width / canvas.height, pad = .03;
        const bw = Math.min(1, b.x1 - b.x0 + pad * 2) * ar, bh = Math.min(1, b.y1 - b.y0 + pad * 2);
        let k = 180 / bh; if (bw * k > 900) k = 900 / bw;   // ย่อขยายเท่ากันทั้งสองแกน (ไม่ให้ลายเซ็นเพี้ยน)
        const c = document.createElement('canvas'); c.width = Math.max(60, Math.round(bw * k)); c.height = Math.max(40, Math.round(bh * k));
        const g = c.getContext('2d'), sx = k, sy = k, ox = (b.x0 - pad) * ar, oy = b.y0 - pad;
        g.strokeStyle = ink; g.fillStyle = ink; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = Math.max(3, 180 / 34);
        strokes.forEach(s => {
          const P = p => [(p.x * ar - ox) * sx, (p.y - oy) * sy];
          if (s.length === 1) { const [x, y] = P(s[0]); g.beginPath(); g.arc(x, y, g.lineWidth / 2, 0, 7); g.fill(); return; }
          g.beginPath(); g.moveTo(...P(s[0]));
          for (let i = 1; i < s.length - 1; i++) { const [ax, ay] = P(s[i]), [bx, by] = P({ x: (s[i].x + s[i + 1].x) / 2, y: (s[i].y + s[i + 1].y) / 2 }); g.quadraticCurveTo(ax, ay, bx, by); }
          g.lineTo(...P(s[s.length - 1])); g.stroke();
        });
        return c.toDataURL('image/png');
      }
    };
  }
  // จำนวนเงินเป็นตัวอักษร (เช่น 4,322.50 → สี่พันสามร้อยยี่สิบสองบาทห้าสิบสตางค์)
  function bahtText(n) {
    const D = ['', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'], P = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];
    const rd = (s, higher) => { let o = ''; const L = s.length; for (let i = 0; i < L; i++) { const d = +s[i], p = L - i - 1; if (!d) continue; o += p === 1 && d === 1 ? 'สิบ' : p === 1 && d === 2 ? 'ยี่สิบ' : p === 0 && d === 1 && (L > 1 || higher) ? 'เอ็ด' : D[d] + P[p]; } return o; };
    const conv = (s, higher = false) => { s = s.replace(/^0+/, ''); if (!s) return ''; if (s.length > 6) { const hi = conv(s.slice(0, -6)); return hi + 'ล้าน' + rd(s.slice(-6).replace(/^0+/, ''), true); } return rd(s, higher); };
    const [b, st] = (Math.round(Math.abs(+n || 0) * 100) / 100).toFixed(2).split('.');
    return (conv(b) || 'ศูนย์') + 'บาท' + (st === '00' ? 'ถ้วน' : rd(st.replace(/^0/, ''), false) + 'สตางค์');
  }
  // พิมพ์ / บันทึก PDF: วางเอกสารไว้ใน #printArea แล้วเรียกหน้าต่างพิมพ์ของเบราว์เซอร์ (เลือก "บันทึกเป็น PDF" ได้)
  // ใช้ฟอนต์ไทยของหน้าเว็บได้ครบ ไม่ต้องใช้ไลบรารีสร้าง PDF · ชื่อไฟล์ PDF = title
  // ย่อตัวอักษรของ [data-fit] ให้อยู่บรรทัดเดียว (วัดขนาดจริงนอกจอ ที่ความกว้างเท่าเนื้อที่บนกระดาษ)
  async function fitLines(area, width) {
    const els = $$('[data-fit]', area), tbls = $$('table[data-fitw]', area); if ((!els.length && !tbls.length) || !width) return;
    area.style.cssText = `display:block;position:fixed;left:-10000px;top:0;width:${width};visibility:hidden`;
    // ฟอนต์เอกสารโหลดเมื่อถูกใช้ครั้งแรก — สั่งโหลดก่อนวัด ไม่งั้นวัดด้วยฟอนต์สำรองแล้วขนาดไม่ตรง
    if (document.fonts && document.fonts.load) { try { await Promise.all([document.fonts.load('16px THSarabunNew', 'ก'), document.fonts.load('bold 16px THSarabunNew', 'ก')]); await document.fonts.ready; } catch (e) { /* ใช้ฟอนต์สำรอง */ } }
    els.forEach(el => {
      el.style.whiteSpace = 'nowrap';
      const fs0 = parseFloat(getComputedStyle(el).fontSize); let fs = fs0, n = 0;
      while (el.scrollWidth > el.clientWidth + 1 && n++ < 60 && fs > fs0 * .62) { fs -= .25; el.style.fontSize = fs + 'px'; }
      // ย่อถึง 70% แล้วยังไม่พอดี (ข้อความยาวมาก) → ใช้ขนาดเดิมแล้วตัดบรรทัดตามปกติ ดีกว่าตัวเล็กจนอ่านไม่ออก
      if (el.scrollWidth > el.clientWidth + 1) { el.style.fontSize = ''; el.style.whiteSpace = 'normal'; el.style.overflow = 'visible'; }
    });
    // ตารางที่มีคอลัมน์ไม่ตัดบรรทัด (data-fitw) กว้างเกินกระดาษ → ย่อตัวอักษรทั้งตารางทีละนิด (ไม่ต่ำกว่า 70%) · ยังไม่พอ → ยอมให้ตัดบรรทัด
    tbls.forEach(t => {
      const W = t.parentElement.clientWidth, fs0 = parseFloat(getComputedStyle(t).fontSize); let fs = fs0, n = 0;
      while (t.scrollWidth > W + 1 && n++ < 80 && fs > fs0 * .7) { fs -= .25; t.style.fontSize = fs + 'px'; }
      if (t.scrollWidth > W + 1) { t.style.fontSize = ''; t.classList.add('fitw-wrap'); }
    });
    area.style.cssText = '';
  }
  // บันทึกข้อความยาวเกินหน้า → ย่อทั้งฉบับให้พอดี A4 หน้าเดียว (ไม่ให้ลายเซ็นตกไปหน้าถัดไป)
  async function fitPages(area, width, maxMm) {
    if (!maxMm || !width) return;
    area.style.cssText = `display:block;position:fixed;left:-10000px;top:0;width:${width};visibility:hidden`;
    $$('.memo-doc, .rp-cover', area).forEach(d => { d.style.zoom = ''; const h = d.getBoundingClientRect().height / 3.7795; if (h > maxMm) d.style.zoom = (maxMm / h).toFixed(3); });
    area.style.cssText = '';
  }
  async function printDoc(html, { title = 'เอกสาร', landscape = false, margin = '', pageNo = true, fitWidth = '', footLeft = '', fitPage = 0 } = {}) {
    if (inApp()) {
      await modal({ title: 'เปิดในเบราว์เซอร์ก่อนพิมพ์', body: `<p>แอปนี้ (เช่น LINE) สั่งพิมพ์หรือบันทึก PDF ไม่ได้</p><p style="margin-top:8px">กดเมนู <b>⋮</b> หรือ <b>แชร์</b> มุมจอ แล้วเลือก <b>“เปิดใน Chrome / Safari”</b> จากนั้นกดพิมพ์อีกครั้ง</p>`, actions: [{ label: 'เข้าใจแล้ว', kind: 'btn-primary' }] });
      return;
    }
    $('#printArea')?.remove(); $('#printPage')?.remove();
    const area = document.createElement('div'); area.id = 'printArea'; area.className = 'print-doc'; area.innerHTML = html;
    const st = document.createElement('style'); st.id = 'printPage';     // ท้ายกระดาษ (รายงาน): ซ้าย = ชื่อรายงาน/ตัวกรอง · ขวา = เวลาพิมพ์ + เลขหน้า
    const cssStr = t => '"' + String(t).replace(/["\\\n]/g, ' ') + '"';
    const printedAt = fmt.dt(new Date().toISOString());
    st.textContent = `@page { size: A4 ${landscape ? 'landscape' : 'portrait'};${margin ? ` margin: ${margin};` : ''}${!pageNo ? ' @bottom-right { content: none; }' : footLeft ? ` @bottom-left { content: ${cssStr(footLeft)}; font-size: 8pt; color: #777; } @bottom-right { content: ${cssStr('พิมพ์เมื่อ ' + printedAt + ' · หน้า ')} counter(page) " / " counter(pages); font-size: 8pt; color: #777; }` : ''} }`;
    document.body.appendChild(area); document.head.appendChild(st);
    hydrate(area);
    const imgs = $$('img', area);
    if (imgs.length) {
      toast('กำลังเตรียมเอกสาร…', 'info');
      const waitImg = img => new Promise(r => { const ok = () => img.complete && img.naturalWidth > 1; if (ok() || img.classList.contains('broken')) return r(); const t = setInterval(() => { if (ok() || img.classList.contains('broken')) { clearInterval(t); r(); } }, 150); });
      await Promise.race([Promise.all(imgs.map(waitImg)), new Promise(r => setTimeout(r, 12000))]);
    }
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await fitLines(area, fitWidth);
    await fitPages(area, fitWidth, fitPage);
    const oldTitle = document.title, root = document.documentElement;
    const done = () => { root.classList.remove('printing'); document.title = oldTitle; area.remove(); st.remove(); window.removeEventListener('afterprint', done); };
    root.classList.add('printing'); document.title = title.replace(/[\\/:*?"<>|]/g, '-');
    window.addEventListener('afterprint', done);
    // iPhone/iPad: Safari ไม่เปิดหน้าพิมพ์จากคำสั่งของเว็บ (iOS ใหม่) → สร้างไฟล์ PDF จริงในเครื่อง แล้วส่งให้เมนูแชร์ของ iPhone
    //   (ในเมนูแชร์มี "พิมพ์" · "บันทึกไปยังไฟล์" · ส่ง LINE/อีเมล)
    if (isIOS()) {
      window.removeEventListener('afterprint', done);
      root.classList.remove('printing'); document.title = oldTitle;
      let file = null, err = '';
      try { toast('กำลังสร้างไฟล์ PDF…', 'info'); file = await makePdf(area, { title, landscape, margin }); }
      catch (e) { err = e.message || String(e); }
      const fileName = title.replace(/[\\/:*?"<>|]/g, '-') + '.pdf';
      const share = () => {
        if (navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title }).catch(() => {}); return true; }
        const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = fileName; document.body.appendChild(a); a.click(); a.remove(); return true;
      };
      const safariPrint = () => { root.classList.add('printing'); document.title = title.replace(/[\\/:*?"<>|]/g, '-'); window.print(); setTimeout(() => { document.title = oldTitle; }, 4000); return true; };
      await modal({ title: file ? 'ไฟล์ PDF พร้อมแล้ว' : 'สร้างไฟล์ PDF ไม่สำเร็จ',
        body: file ? `<p>กด <b>แชร์ / พิมพ์ PDF</b> แล้วเลือก</p><ul style="margin:8px 0 0 18px;line-height:1.8"><li><b>พิมพ์</b> — ส่งไปเครื่องพิมพ์</li><li><b>บันทึกไปยังไฟล์</b> — เก็บเป็น PDF ในเครื่อง</li><li>หรือส่งทาง LINE / อีเมล</li></ul>`
          : `<p>${esc(err)}</p><p style="margin-top:8px">ลองกด <b>หน้าพิมพ์ของ Safari</b> แทน หรือพิมพ์จากคอมพิวเตอร์</p>`,
        actions: file ? [{ label: 'หน้าพิมพ์ของ Safari', onClick: safariPrint }, { label: 'แชร์ / พิมพ์ PDF', icon: 'printer', kind: 'btn-primary', onClick: share }]
          : [{ label: 'ปิด', value: false }, { label: 'หน้าพิมพ์ของ Safari', icon: 'printer', kind: 'btn-primary', onClick: safariPrint }] });
      // ไม่ลบ #printArea ทันที (หน้าพิมพ์ของ Safari อาจยังเปิดอยู่) — ซ่อนอยู่แล้วบนจอ และจะถูกแทนเมื่อพิมพ์ครั้งต่อไป
      return;
    }
    setTimeout(() => window.print(), 60);
  }
  // ───── ดาวน์โหลดเอกสารเป็นไฟล์ PDF โดยตรง (iPhone/iPad ใช้เมนูแชร์ผ่าน printDoc) ─────
  async function savePdf(html, { title = 'เอกสาร', landscape = false, margin = '', fitWidth = '' } = {}) {
    if (isIOS() || inApp()) return printDoc(html, { title, landscape, margin, fitWidth, pageNo: false });
    $('#pdfArea')?.remove();
    const area = document.createElement('div'); area.id = 'pdfArea'; area.className = 'print-doc'; area.innerHTML = html;
    area.style.cssText = 'position:absolute;left:-12000px;top:0'; document.body.appendChild(area);
    try {
      hydrate(area);
      const imgs = $$('img', area);
      const waitImg = img => new Promise(r => { const ok = () => img.complete && img.naturalWidth > 1; if (ok() || img.classList.contains('broken')) return r(); const t = setInterval(() => { if (ok() || img.classList.contains('broken')) { clearInterval(t); r(); } }, 150); });
      await Promise.race([Promise.all(imgs.map(waitImg)), new Promise(r => setTimeout(r, 12000))]);
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      await fitLines(area, fitWidth);
      const file = await makePdf(area, { title, landscape, margin });
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      toast('ดาวน์โหลดไฟล์ PDF แล้ว');
    } finally { area.remove(); }
  }
  // ───── สร้าง PDF ในเครื่อง (ใช้บน iPhone/iPad) — วาดเอกสารเป็นภาพทีละส่วนแล้วจัดลงหน้า A4 ─────
  const loadScript = src => new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('โหลดตัวสร้าง PDF ไม่สำเร็จ (ตรวจอินเทอร์เน็ต)')); document.head.appendChild(s); });
  async function makePdf(area, { title = 'เอกสาร', landscape = false, margin = '' } = {}) {
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js');
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
    const PW = landscape ? 297 : 210, PH = landscape ? 210 : 297;
    const m = (margin || '14mm 12mm 16mm 12mm').split(/\s+/).map(v => parseFloat(v) || 0);
    const [mt, mr, mb, ml] = m.length === 4 ? m : m.length === 2 ? [m[0], m[1], m[0], m[1]] : [m[0], m[0], m[0], m[0]];
    const CW = PW - ml - mr, CH = PH - mt - mb;
    // วางเอกสารนอกจอที่ความกว้างเท่าเนื้อที่บนกระดาษ (มองไม่เห็น แต่ถูกวาดได้)
    area.style.cssText = `display:block;position:absolute;left:-12000px;top:0;width:${CW}mm;background:#fff;padding:0;margin:0`;
    area.classList.add('pdf-mode');
    const pxPerMm = area.getBoundingClientRect().width / CW;
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: landscape ? 'l' : 'p', unit: 'mm', format: 'a4', compress: true });
    let y = 0, first = true;
    const newPage = () => { if (!first) pdf.addPage(); first = false; y = 0; };
    const breakBefore = el => el.matches('.memo-doc + .memo-doc, .pd-divider, .pd-pics') || (el.previousElementSibling && el.previousElementSibling.matches('.pd-cover, .pd-divider'));
    const blocks = [...area.children].filter(el => el.getBoundingClientRect().height > 0);
    try {
      for (const el of blocks) {
        const cv = await window.html2canvas(el, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false });
        const hMm = el.getBoundingClientRect().height / pxPerMm;
        if (first || breakBefore(el) || (y > 0 && y + hMm > CH + .5)) newPage();
        if (hMm <= CH + .5) { pdf.addImage(cv.toDataURL('image/jpeg', .92), 'JPEG', ml, mt + y, CW, hMm); y += hMm + 2; continue; }
        // ยาวเกินหน้าเล็กน้อย (เช่น บันทึกข้อความ 1 ฉบับ) → ย่อให้พอดีหน้าเดียว ไม่แยกบรรทัดท้ายไปหน้าใหม่
        if (hMm <= CH * 1.18) { if (y > 0) newPage(); const k = CH / hMm; pdf.addImage(cv.toDataURL('image/jpeg', .92), 'JPEG', ml + CW * (1 - k) / 2, mt, CW * k, CH); y = CH + 2; continue; }
        // ส่วนที่ยาวกว่าหนึ่งหน้า (เช่น ตารางยาว) → ตัดเป็นช่วงต่อหน้า
        const sliceH = Math.floor(cv.height * (CH / hMm));
        for (let sy = 0; sy < cv.height; sy += sliceH) {
          if (sy > 0) newPage();
          const h = Math.min(sliceH, cv.height - sy), c2 = document.createElement('canvas'); c2.width = cv.width; c2.height = h;
          c2.getContext('2d').drawImage(cv, 0, sy, cv.width, h, 0, 0, cv.width, h);
          const hh = h / cv.height * hMm; pdf.addImage(c2.toDataURL('image/jpeg', .92), 'JPEG', ml, mt, CW, hh); y = hh + 2;
        }
      }
    } finally { area.style.cssText = ''; area.classList.remove('pdf-mode'); }
    const blob = pdf.output('blob');
    return new File([blob], title.replace(/[\\/:*?"<>|]/g, '-') + '.pdf', { type: 'application/pdf' });
  }
  return { $, $$, esc, fmt, dayOf, pill, kindIcon, avatar, empty, toast, modal, confirm, readFiles, hydrate, openFile, thumb, img, isPdf, formData, debounce, animate, busy, exportSheets, sameDay, bahtText, printDoc, makePdf, savePdf, signaturePad };
})();
