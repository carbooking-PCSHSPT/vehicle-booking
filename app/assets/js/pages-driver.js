/* ═══════════════════════════════════════════════════════════
   หน้าพนักงานขับรถ (ออกแบบสำหรับมือถือ)
   งานของฉัน · กด ออกเดินทาง / กลับถึงแล้ว · เลขไมล์ · บันทึกเติมน้ำมัน
   ═══════════════════════════════════════════════════════════ */
(() => {
  'use strict';
  const { esc, fmt, kindIcon, $ } = UI;
  const S = Store;

  // เลขไมล์ล่าสุดของรถ (ใช้เป็นค่าเริ่มต้น)
  function lastOdo(vehicleId) {
    let best = null;
    S.db.requests.forEach(r => (r.assignments || []).forEach(a => {
      if (a.vehicleId !== vehicleId) return;
      [a.odoEnd, a.odoStart, r.service && r.service.backOdo].forEach(v => { if (v != null && (best == null || v > best)) best = v; });
    }));
    return best;
  }
  Pages._lastOdo = lastOdo;

  // ───────── ค่าใช้จ่ายของรถแต่ละคัน (ใช้ร่วมกับแอดมิน) ─────────
  // เปิดมาเห็น "รายการที่บันทึกแล้ว" (แก้ไข/ลบได้) → กด "+ เพิ่มค่าใช้จ่าย" → เลือกประเภท กรอกทีละรายการ → บันทึก → กลับมาที่รายการ
  // คนขับแก้/ลบได้เฉพาะรายการที่ตัวเองบันทึก ภายใน 30 วันหลังกลับถึง · แอดมินแก้ได้ทุกรายการ
  // Pages._expenseModal(r, vehicleId)      = เปิดรายการของรถคันนั้น
  // Pages._expenseModal(r, vehicleId, ex)  = เปิดแก้รายการ ex โดยตรง (บันทึกแล้วปิด)
  Pages._expenseModal = (r, vehicleId, ex = null) => expenseHub(r, vehicleId || (ex && ex.vehicleId), ex);
  const EXP_TYPES = [['fuel', 'fuel', 'น้ำมัน'], ['toll', 'route', 'ทางด่วน'], ['parking', 'pin', 'ที่จอด'], ['repair', 'wrench', 'ซ่อม/บำรุงรักษา'], ['other', 'coins', 'อื่น ๆ']];
  const EXP_PLACE = { repair: 'อู่ / ศูนย์ / ร้าน เช่น อู่ช่างเอก', toll: 'เช่น ด่านบางปะอิน / ทางด่วนศรีรัช', parking: 'เช่น ลานจอด ม.เกษตรศาสตร์', other: 'เช่น ร้าน… / ปั๊ม… (ไม่บังคับ)' };
  const OTHER_ITEMS = ['ค่าล้างรถ', 'ปะยาง / ซ่อมฉุกเฉิน'];
  const EDIT_DAYS = 30;
  // หัวรายการค่าใช้จ่าย (ใช้แสดงผลทุกหน้า)
  Pages._expTitle = e => e.type === 'other' ? (e.item || 'ค่าใช้จ่ายอื่น') : S.EXPENSE[e.type];
  Pages._expSub = e => [e.type === 'fuel' ? (e.station || [e.brand, e.branch].filter(Boolean).join(' ')) : e.station].filter(Boolean)[0] || '';
  function expenseHub(r, vehicleId, editEx = null) {
    const single = !!editEx;
    const me = S.me, admin = S.isAdmin(me);
    const vs = (r.assignments || []).map(a => S.vehicle(a.vehicleId)).filter(Boolean);
    let vId = vehicleId || ((r.assignments || [])[0] || {}).vehicleId || '';
    let changed = false, picker = null;
    const cur = () => S.request(r.id) || r;
    const a0 = () => (cur().assignments || []).find(a => a.vehicleId === vId) || {};
    const minD = fmt.localDate(r.startAt), maxD = fmt.localDate(new Date(Math.max(Date.now(), new Date(r.endAt))));
    const defDate = () => !gb && new Date(r.endAt) < new Date() ? fmt.localDate(a0().returnedAt || r.endAt) : fmt.localDate(new Date());
    const gbDays = Array.from({ length: 8 }, (_, i) => fmt.localDate(new Date(Date.now() - i * 864e5)));
    const gb = !!r.garbage, sv = r.service, TYPES = gb ? EXP_TYPES.filter(([t]) => t === 'fuel' || t === 'repair' || t === 'other') : sv ? [...EXP_TYPES.filter(([t]) => t === 'repair'), ...EXP_TYPES.filter(([t]) => t !== 'repair')] : EXP_TYPES;
    const multiDay = !gb && fmt.localDate(r.startAt) !== fmt.localDate(r.endAt);
    const days = (() => { const out = [], d = UI.dayOf(minD), end = UI.dayOf(maxD); while (d <= end && out.length < 60) { out.push(fmt.localDate(d)); d.setDate(d.getDate() + 1); } return out; })();
    const mem = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
    // แก้/ลบได้: แอดมินทุกรายการ · คนขับเฉพาะของตัวเอง ภายใน 30 วันหลังกลับถึง
    const canEdit = e => admin || (e.by === me.email && (() => { const x = cur(), end = x.closedAt || a0().returnedAt; return !end || Date.now() - new Date(end) < EDIT_DAYS * 864e5; })());
    const items = () => (cur().expenses || []).filter(e => e.vehicleId === vId).sort((a, b) => (a.date + a.at).localeCompare(b.date + b.at));

    const listHTML = () => {
      const xs = items(), sum = xs.reduce((s, e) => s + (+e.amount || 0), 0);
      return `${vs.length > 1 ? `<div class="seg xh-veh">${vs.map(v => `<button type="button" class="${v.id === vId ? 'on' : ''}" data-veh="${v.id}">${esc(v.name)}</button>`).join('')}</div>` : ''}
        <div class="xh-head"><div><b>${esc(C.vName(vId))}</b><small>${esc(C.vPlate(vId) || '')} · ${esc(S.destName(r))}</small></div>${xs.length ? `<span class="xh-sum">${xs.length} รายการ · <b>${fmt.money(sum)} บาท</b></span>` : ''}</div>
        ${xs.length ? `<div class="stack" style="gap:10px">${xs.map(e => C.expItem(e, { edit: canEdit(e), showVeh: false })).join('')}</div>`
          : `<div class="xh-empty">${icon('fuel')}<b>ยังไม่มีค่าใช้จ่ายของรถคันนี้</b><small>${gb ? 'กด “เพิ่มค่าใช้จ่าย” แล้วเลือกค่าน้ำมัน หรือค่าใช้จ่ายอื่น' : 'กด “เพิ่มค่าใช้จ่าย” → เลือกว่าจ่ายค่าอะไร → กรอกยอด · มีหลายอย่าง (น้ำมัน + ทางด่วน) บันทึกทีละรายการ'}</small></div>`}
        <button type="button" class="btn btn-gold xh-add" data-add>${icon('plus')} เพิ่มค่าใช้จ่าย${xs.length ? 'อีกรายการ' : ''}</button>
        <p class="hint">${icon('info')} มีหลายรายการ บันทึกทีละรายการ · บันทึกย้อนหลัง/แก้ไขได้ภายใน ${EDIT_DAYS} วันหลังกลับถึง</p>`;
    };
    const TYPE_HINT = { repair: 'ค่าซ่อม อะไหล่ ตรวจสภาพ ภาษี · ถ่ายบิล', fuel: 'ต้องถ่ายรูปบิล', toll: 'ด่าน / ทางด่วน', parking: 'ลานจอด / ที่จอดรถ', other: 'ล้างรถ · ปะยาง · อื่น ๆ' };
    const pickHTML = () => `<div class="xh-pick"><div class="xh-ftitle">${icon('plus')} <b>จะบันทึกค่าอะไร?</b> <small>${esc(C.vName(vId))} · บันทึกทีละรายการ</small></div>
      <div class="xh-pick-grid ${gb ? 'two' : ''}">${TYPES.map(([t, ic, l]) => `<button type="button" class="xh-pick-btn" data-pick-type="${t}">${icon(ic)}<b>${t === 'other' ? 'อื่น ๆ' : 'ค่า' + l}</b><small>${TYPE_HINT[t]}</small></button>`).join('')}</div>
      ${single ? '' : `<div class="xh-actions"><button type="button" class="btn btn-ghost" data-back>${icon('arrowL')} กลับไปที่รายการ</button></div>`}</div>`;
    const formHTML = (d = {}) => {
      const ty = d.type || 'fuel', fuel = ty === 'fuel';
      const pay = d.pay || 'transfer';   // ค่าเริ่มต้นทุกประเภท = โอน/เบิกภายหลัง
      const brand = d.id ? (S.FUEL_BRANDS.includes(d.brand) ? d.brand : (d.brand ? 'อื่น ๆ' : '')) : mem('vb-exp-brand', '');
      const itemSel = d.item ? (OTHER_ITEMS.includes(d.item) ? d.item : '_') : '';
      return `<div class="exr xh-form">
        ${(() => { const T0 = TYPES.find(x => x[0] === ty) || EXP_TYPES[0]; return `<div class="xh-ftitle xh-type-head"><span class="xh-type-ic">${icon(T0[1])}</span><b>${d.id ? 'แก้ไข' : 'บันทึก'}${ty === 'other' ? 'ค่าใช้จ่ายอื่น' : 'ค่า' + T0[2]}</b><small>${esc(C.vName(vId))}</small>${d.id ? '' : '<button type="button" class="btn btn-ghost btn-sm xh-chg" data-change-type>เปลี่ยนประเภท</button>'}</div>`; })()}
        <input type="radio" name="xty" data-k="type" value="${ty}" checked hidden>
        <div class="other-only">
          <div class="label-sm">จ่ายค่าอะไร <b class="req">*</b></div>
          <div class="exr-brands xh-items" role="radiogroup">${[...OTHER_ITEMS, '_'].map(it => `<label class="exr-brand"><input type="radio" name="xit" data-k="itemSel" value="${esc(it)}" ${it === itemSel ? 'checked' : ''}><span>${it === '_' ? 'อื่น ๆ (พิมพ์เอง)' : esc(it)}</span></label>`).join('')}</div>
          <div class="field xh-item-other" hidden><input data-k="itemOther" placeholder="ระบุว่าจ่ายค่าอะไร เช่น ค่าเติมลมยาง ค่าเรือข้ามฟาก *" value="${itemSel === '_' ? esc(d.item) : ''}"></div>
        </div>
        <div class="exr-main">
          <div class="field"><label>ยอดเงิน (บาท) <b class="req">*</b></label><input data-k="amount" class="exr-amt" type="number" inputmode="decimal" step="0.01" min="0" placeholder="0.00" value="${d.amount || ''}"></div>
          <div class="field fuel-only"><label>จำนวนลิตร</label><input data-k="liters" type="number" inputmode="decimal" step="0.01" min="0" placeholder="0.00" value="${d.liters || ''}"><small class="hint exr-ppl"></small></div>
        </div>
        <div class="fuel-only">
          <div class="label-sm">ปั๊มน้ำมัน <b class="req">*</b></div>
          <div class="exr-brands" role="radiogroup" aria-label="ปั๊มน้ำมัน">${S.FUEL_BRANDS.map(b => `<label class="exr-brand"><input type="radio" name="xbr" data-k="brand" value="${esc(b)}" ${b === brand ? 'checked' : ''}><span>${esc(b)}</span></label>`).join('')}</div>
          <div class="exr-two">
            <div class="field exr-brand-other" hidden><input data-k="brandOther" placeholder="ชื่อปั๊ม *" value="${d.id && !S.FUEL_BRANDS.includes(d.brand) ? esc(d.brand || '') : ''}"></div>
            <div class="field"><input data-k="branch" placeholder="สาขา (ไม่บังคับ) เช่น ลาดหลุมแก้ว" value="${esc(d.branch || '')}"></div>
          </div>
        </div>
        <div class="field not-fuel"><label class="xh-place-l">สถานที่</label><input data-k="place" placeholder="" value="${d.type !== 'fuel' ? esc(d.station || (ty === 'repair' && sv ? sv.place || '' : '')) : ''}"></div>
        <div class="exr-two">
          <div class="field"><label>วิธีชำระ</label><select data-k="pay">${Object.entries(S.PAY).map(([t, l]) => `<option value="${t}" ${t === pay ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          ${gb ? `<div class="field"><label>วันที่จ่าย</label><select data-k="date">${[...new Set([d.date, ...gbDays].filter(Boolean))].map(x => `<option value="${x}" ${x === (d.date || defDate()) ? 'selected' : ''}>${x === fmt.localDate(new Date()) ? 'วันนี้' : fmt.dayMonth(UI.dayOf(x))}</option>`).join('')}</select></div>` : multiDay ? `<div class="field"><label>วันที่</label><select data-k="date">${days.map(x => `<option value="${x}" ${x === (d.date || defDate()) ? 'selected' : ''}>${fmt.dayMonth(UI.dayOf(x))}</option>`).join('')}</select></div>` : `<input type="hidden" data-k="date" value="${d.date || defDate()}">`}
        </div>
        <div class="exr-pic">${C.filePicker('xhPh', d.photos || [], { label: 'ถ่ายรูปบิล', capture: true, multiple: true })}<p class="hint exr-need"></p></div>
        <div class="xh-actions">${single ? '' : `<button type="button" class="btn btn-ghost" data-back>${icon('arrowL')} กลับไปที่รายการ</button>`}<button type="button" class="btn btn-primary" data-save>${icon('check')} บันทึกรายการนี้</button></div>
      </div>`;
    };

    return UI.modal({
      title: `${icon('fuel')} ค่าใช้จ่าย · ${r.id}`, size: 'lg',
      body: `<div id="xh"></div>`,
      actions: single ? [] : [{ label: 'เสร็จสิ้น', kind: 'btn-primary', icon: 'check', onClick: () => changed || true }],
      onOpen(el, close) {
        const box = el.querySelector('#xh'), foot = el.querySelector('.modal-foot');
        let editing = null;
        const showList = () => { editing = null; box.innerHTML = listHTML(); if (foot) foot.hidden = false; el.querySelector('.modal-body').scrollTop = 0; };
        const showPick = () => { editing = null; box.innerHTML = pickHTML(); if (foot) foot.hidden = true; el.querySelector('.modal-body').scrollTop = 0; };
        const showForm = (d = null, type = 'fuel') => {
          editing = d; box.innerHTML = formHTML(d || { type });
          if (foot) foot.hidden = true;
          const x = box.querySelector('.xh-form');
          picker = C.bindFilePicker(x, 'xhPh', (d && d.photos) || []);
          const q = s => x.querySelector(`[data-k="${s}"]:not([type=radio])`);
          const val = s => (x.querySelector(`[data-k="${s}"]:checked`) || {}).value;
          const sync = () => {
            const t = val('type'), fuel = t === 'fuel', other = t === 'other';
            x.querySelectorAll('.fuel-only').forEach(f => { f.hidden = !fuel; }); x.querySelectorAll('.not-fuel').forEach(f => { f.hidden = fuel; });
            x.querySelectorAll('.other-only').forEach(f => { f.hidden = !other; });
            x.querySelector('.exr-main').classList.toggle('one', !fuel);
            const rep_ = t === 'repair'; x.querySelector('.xh-place-l').innerHTML = other || rep_ ? `${rep_ ? 'อู่ / ร้าน' : 'สถานที่ / ร้าน'} <span class="hint">(ไม่บังคับ)</span>` : 'สถานที่ <b class="req">*</b>';
            q('place').placeholder = EXP_PLACE[t] || '';
            const lb = x.querySelector('.dropzone b'); if (lb) lb.textContent = fuel ? 'ถ่ายรูปบิลน้ำมัน *' : rep_ ? 'ถ่ายรูปบิล / ใบเสร็จ *' : 'แนบรูปบิล (ถ้ามี)';
            x.querySelector('.exr-need').textContent = fuel ? 'ค่าน้ำมันต้องมีรูปบิล — ถ่ายให้เห็นยอดเงิน ลิตร และวันที่ชัดเจน' : rep_ ? 'ค่าซ่อมต้องมีรูปบิล/ใบเสร็จ — ถ่ายให้เห็นรายการและยอดเงิน' : 'ไม่บังคับแนบบิล';
            x.querySelector('.exr-pic').classList.toggle('opt', !fuel && !rep_);
          };
          const syncBrand = () => { const o = val('brand') === 'อื่น ๆ'; x.querySelector('.exr-brand-other').hidden = !o; };
          const syncItem = () => { const o = val('itemSel') === '_'; x.querySelector('.xh-item-other').hidden = !o; if (o) q('itemOther').focus(); };
          const calc = () => { const l = +q('liters').value, a = +q('amount').value; x.querySelector('.exr-ppl').textContent = l && a ? `≈ ${fmt.num(a / l, 2)} บาท/ลิตร` : ''; };
          x.querySelectorAll('[data-k="type"]').forEach(rb => rb.addEventListener('change', sync));
          x.querySelectorAll('[data-k="brand"]').forEach(rb => rb.addEventListener('change', syncBrand));
          x.querySelectorAll('[data-k="itemSel"]').forEach(rb => rb.addEventListener('change', syncItem));
          q('liters').addEventListener('input', calc); q('amount').addEventListener('input', calc);
          sync(); syncBrand(); x.querySelector('.xh-item-other').hidden = val('itemSel') !== '_'; calc();
          el.querySelector('.modal-body').scrollTop = 0;
        };
        const save = async btn => {
          const x = box.querySelector('.xh-form');
          const g = k => String((x.querySelector(`[data-k="${k}"]:checked`) || x.querySelector(`[data-k="${k}"]:not([type=radio])`) || {}).value || '').trim();
          const type = g('type'), fuel = type === 'fuel', amt = +g('amount') || 0, lit = fuel ? +g('liters') || 0 : 0;
          const brand = fuel ? (g('brand') === 'อื่น ๆ' ? g('brandOther') : g('brand')) : '';
          const item = type === 'other' ? (g('itemSel') === '_' ? g('itemOther') : g('itemSel')) : '';
          const photos = picker ? picker() : [];
          const e = { ...(editing || {}), vehicleId: vId, type, date: g('date'), amount: g('amount'), liters: fuel ? g('liters') : '', pricePerL: lit && amt ? Math.round(amt / lit * 100) / 100 : '',
            brand, branch: fuel ? g('branch') : '', station: fuel ? [brand, g('branch')].filter(Boolean).join(' ') : g('place'), item, pay: g('pay'), photos };
          const err = m => { UI.toast(m, 'error'); return false; };
          if (type === 'other' && !item) return err('กรุณาเลือกหรือระบุว่าจ่ายค่าอะไร');
          if (!(amt > 0)) return err('กรุณาระบุยอดเงิน');
          if (fuel && !brand) return err('กรุณาเลือกปั๊มน้ำมัน');
          if (fuel && !photos.length) return err('ค่าน้ำมันต้องถ่ายรูปบิลประกอบ');
          if (type === 'repair' && !photos.length) return err('ค่าซ่อมต้องถ่ายรูปบิล/ใบเสร็จประกอบ');
          if ((type === 'toll' || type === 'parking') && !e.station) return err('กรุณาระบุสถานที่');
          try { if (fuel && S.FUEL_BRANDS.includes(brand)) localStorage.setItem('vb-exp-brand', brand); } catch (er) { /* ไม่จำก็ได้ */ }
          await UI.busy(btn, () => S.saveExpense(r.id, e));
          changed = true;
          UI.toast(editing ? 'แก้ไขค่าใช้จ่ายแล้ว' : `บันทึก${Pages._expTitle(e)} ${fmt.money(amt)} บาทแล้ว`);
          if (single) close(true); else showList();
        };
        box.addEventListener('click', async ev => {
          const t = ev.target;
          const vb = t.closest('[data-veh]'); if (vb) { vId = vb.dataset.veh; showList(); return; }
          if (t.closest('[data-add]')) return showPick();
          const pt = t.closest('[data-pick-type]'); if (pt) return showForm(null, pt.dataset.pickType);
          if (t.closest('[data-change-type]')) return showPick();
          if (t.closest('[data-back]')) return showList();
          const sb = t.closest('[data-save]'); if (sb) { try { await save(sb); } catch (er) { /* UI.busy แจ้งข้อผิดพลาดแล้ว */ } return; }
          const ed = t.closest('[data-xedit]'); if (ed) { const e = items().find(x => x.id === ed.dataset.xedit); if (e) showForm(e); return; }
          const dl = t.closest('[data-xdel]');
          if (dl) {
            const e = items().find(x => x.id === dl.dataset.xdel); if (!e) return;
            if (!(await UI.confirm(`ลบ <b>${esc(Pages._expTitle(e))}</b> ${fmt.money(e.amount)} บาท?`, { danger: true, ok: 'ลบ' }))) return;
            try { await S.removeExpense(r.id, e.id); changed = true; UI.toast('ลบรายการแล้ว'); showList(); } catch (er) { UI.toast(er.message, 'error'); }
          }
        });
        if (single) showForm(editEx); else showList();
      }
    });
  }

  // ───────── กติกาเวลา: ออกเดินทางได้ตั้งแต่ 3 ชั่วโมงก่อนเวลาออก (DEPART_EARLY_MIN) · กลับก่อนเวลาที่ขอ ต้องระบุเหตุผล ─────────
  const EARLY_MIN = 30;          // กลับก่อนเวลาที่ขอเกิน 30 นาที → ต้องระบุเหตุผล
  const DEPART_EARLY_MIN = 180;  // กดออกเดินทางได้ก่อนเวลาออก 3 ชั่วโมง
  const LATE_H = 24;
  const departFrom = r => new Date(new Date(r.startAt).getTime() - DEPART_EARLY_MIN * 6e4);
  // ใช้กับทุกคนในหน้างานคนขับ (รวมแอดมิน) · แอดมินบันทึกแทนนอกเวลาได้จากหน้าคำขอในระบบหลังบ้านเท่านั้น (ต้องใส่เหตุผล)
  function departState(r) {
    const from = departFrom(r), now = new Date();
    // เลยเวลาออกเกิน 24 ชม. → คนขับกดเองไม่ได้ (ให้แอดมินบันทึกแทนพร้อมเหตุผล)
    if (now - new Date(r.startAt) > LATE_H * 36e5) return { ok: false, late: true, msg: 'เลยกำหนดออกเกิน 24 ชม. — ติดต่อแอดมิน' };
    if (now >= from) return { ok: true };
    return { ok: false, msg: `ออกเดินทางได้ ${UI.sameDay(from, now) ? '' : dShort(from) + ' '}${fmt.time(from)}` };
  }
  const earlyReturn = r => new Date() < new Date(new Date(r.endAt).getTime() - EARLY_MIN * 6e4);
  const departBtn = (r, i, cls = 'btn btn-primary full') => { const st = departState(r); return st.ok
    ? `<button class="${cls}" data-go="ontrip" data-r="${r.id}" data-i="${i}">${icon('navigation')} ออกเดินทาง</button>`
    : `<button class="${cls} is-wait ${st.late ? 'is-late' : ''}" disabled title="${st.late ? 'เลยกำหนดออกเกิน 24 ชั่วโมง ให้แอดมินบันทึกแทน' : `กดได้ก่อนเวลาออก 3 ชั่วโมง`}">${icon(st.late ? 'alert' : 'clock')} ${st.msg}</button>`; };
  Pages._departState = departState;
  // ───────── ออกงานฉุกเฉิน (นำส่งผู้ป่วย): คนขับกดเองทันที · แอดมินบันทึกแทนได้ (เลือกคนขับ + เวลาออก/กลับ) ─────────
  Pages._medicalModal = async ({ admin = false, driverId = '' } = {}) => {
    const me = S.me, myD = S.driverOfUser(me);
    const mem = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
    const onTrip = id => S.db.requests.some(r => (r.assignments || []).some(a => a.vehicleId === id && a.status === 'ontrip'));
    const soon = id => { const t = Date.now(), u = t + 6 * 36e5; const r = S.db.requests.filter(x => ['approved', 'ontrip'].includes(x.status) && new Date(x.startAt).getTime() < u && new Date(x.endAt).getTime() > t && (x.assignments || []).some(a => a.vehicleId === id && a.status === 'assigned')).sort((a, b) => a.startAt.localeCompare(b.startAt))[0]; return r ? `มีงาน ${fmt.time(r.startAt)}` : ''; };
    // เฉพาะรถรับส่งคน (รถตู้ก่อน) — ไม่แสดงรถบรรทุก/รถขนขยะ/รถกอล์ฟ
    const vs = S.db.vehicles.filter(v => v.bookable !== false && S.PASSENGER_KINDS.includes(v.kind)).sort((a, b) => (S.PASSENGER_KINDS.indexOf(a.kind) < 0) - (S.PASSENGER_KINDS.indexOf(b.kind) < 0) || (a.kind === 'van' ? -1 : 0) - (b.kind === 'van' ? -1 : 0) || (+a.no || 0) - (+b.no || 0));
    const forD = driverId || (myD && myD.id);
    const mine = forD && (S.db.vehicles.find(v => v.driverId === forD) || {}).id;
    const defV = [mem('vb-med-v', ''), mine].find(id => id && vs.some(v => v.id === id) && !onTrip(id)) || (vs.find(v => !onTrip(v.id) && v.kind === 'van') || {}).id || '';
    // รายชื่อครูให้เลือก: แอดมินเห็นผู้ใช้ทั้งหมด · คนขับใช้ชื่อผู้ขอใช้รถที่เคยเห็นในระบบ (พิมพ์ชื่อเองได้เสมอ)
    const names = [...new Set([...S.db.users.filter(u => u.active !== false && (u.roles || []).includes('teacher')).map(u => u.name), ...S.db.requests.map(r => (r.requester || {}).name), ...((S.db.settings.committee || []).map(c => c.name))].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
    const H = S.hospitals(), CR = S.carers();   // CR = ผู้ดูแลที่แอดมินกำหนด (ว่าง = ใช้รายชื่อครูในระบบ)
    const night =(h => h >= 18 || h < 5)(new Date().getHours());
    const drivers = S.db.drivers.filter(d => d.active !== false).sort((a, b) => night ? (!!b.dorm - !!a.dorm) : 0);
    const nowL = fmt.local(new Date()), minL = fmt.local(new Date(Date.now() - 24 * 36e5));
    return UI.modal({
      title: `<span class="em-ttl">${icon('alert')} ออกงานฉุกเฉิน · นำส่งผู้ป่วย</span>`, size: 'lg',
      body: `<form id="emF" class="stack em-form">
        <div class="note-box red">${icon('alert')}<div>ใช้เมื่อ<b>นำส่งผู้ป่วย/ผู้บาดเจ็บกรณีฉุกเฉิน</b>เท่านั้น · ไม่ต้องขออนุญาตล่วงหน้า ระบบแจ้งแอดมินทันที · กลับถึงแล้วกด "ถึงโรงเรียนแล้ว" ใส่เลขไมล์</div></div>
        ${admin ? `<div class="field"><label>คนขับ <b class="req">*</b></label><select name="driverId"><option value="">— เลือกคนขับ —</option>${drivers.map(d => `<option value="${d.id}" ${d.id === driverId ? 'selected' : ''}>${esc(d.name)}${d.dorm ? ' (หอพัก)' : ''}${d.standby ? ' (สำรอง)' : ''}</option>`).join('')}</select></div>` : ''}
        <div class="field"><label>รถที่ใช้ <b class="req">*</b> <span class="hint">(เลือกคันไหนก็ได้ที่ว่าง)</span></label>
          <select name="vehicleId" class="em-sel">${defV ? '' : '<option value="">— เลือกรถ —</option>'}${vs.map(v => { const busy = onTrip(v.id) && !admin, s = soon(v.id); return `<option value="${v.id}" ${v.id === defV ? 'selected' : ''} ${busy ? 'disabled' : ''}>${esc(v.name)}${v.plate ? ' · ' + esc(v.plate) : ''}${busy ? ' (กำลังเดินทาง)' : s ? ` (${s})` : ''}</option>`; }).join('')}</select></div>
        <div class="field"><label>สถานพยาบาล <b class="req">*</b></label>
          <select name="hosSel" class="em-sel"><option value="">— เลือกสถานพยาบาล —</option>${H.map(h => `<option value="${esc(h)}">${esc(h)}</option>`).join('')}<option value="_">อื่น ๆ (พิมพ์เอง)</option></select>
          <input name="hosOther" class="em-hos-other" placeholder="ชื่อสถานพยาบาล *" hidden></div>
        <div class="field"><label>ผู้ดูแลที่ไปด้วย (ครู/พยาบาล) <b class="req">*</b></label>
          <select name="carerSel" class="em-sel"><option value="">— เลือกผู้ดูแล —</option>${CR.length ? CR.map((c, i) => `<option value="${i}">${esc([c.name, c.dorm, c.phone].filter(Boolean).join(' · '))}</option>`).join('') : names.map(n => `<option value="n:${esc(n)}">${esc(n)}</option>`).join('')}<option value="_">อื่น ๆ (พิมพ์ชื่อเอง)</option></select>
          <input name="carerOther" class="em-hos-other" placeholder="ชื่อผู้ดูแล *" hidden></div>
        <div class="grid2">
          <div class="field"><label>จำนวนผู้ป่วย <b class="req">*</b></label><div class="em-step"><button type="button" class="icon-btn" data-step="-1" aria-label="ลด">${icon('minus')}</button><input name="patients" type="number" inputmode="numeric" min="1" value="1"><button type="button" class="icon-btn" data-step="1" aria-label="เพิ่ม">${icon('plus')}</button><span>คน</span></div></div>
          <div class="field"><label>เลขไมล์ตอนออก ${admin ? '<span class="hint">(ไม่บังคับ)</span>' : '<b class="req">*</b>'}</label><input name="odoStart" type="number" inputmode="numeric" min="0" placeholder="ดูจากหน้าปัดรถ"></div>
          <div class="field"><label>เวลาออก</label>${admin ? `<input name="departAt" type="datetime-local" value="${nowL}" max="${nowL}">` : `<label class="check em-late"><input type="checkbox" name="late"> ลืมกดตอนออก (บันทึกย้อนหลัง ไม่เกิน 24 ชม.)</label><input name="departAt" type="datetime-local" value="${nowL}" min="${minL}" max="${nowL}" hidden>`}</div>
          ${admin ? `<div class="field"><label>เวลากลับถึง <span class="hint">(ถ้ากลับแล้ว)</span></label><input name="returnAt" type="datetime-local" max="${nowL}"></div>
          <div class="field"><label>เลขไมล์ตอนกลับ</label><input name="odoEnd" type="number" inputmode="numeric" min="0"></div>` : ''}
          <div class="field full"><label>หมายเหตุ <span class="hint">(ไม่ต้องระบุอาการ/ชื่อผู้ป่วย)</span></label><input name="note" placeholder="เช่น ออกจากหอพักชาย"></div>
        </div>
      </form>`,
      onOpen(el) {
        const f = el.querySelector('#emF');
        const odoOf = () => { f.odoStart.placeholder = odoPh(f.vehicleId.value); };   // ไม่เติมให้ — ให้ดูหน้าปัดจริง
        f.addEventListener('change', e => {
          if (e.target.name === 'vehicleId') odoOf();
          if (e.target.name === 'hosSel') { const o = e.target.value === '_'; f.hosOther.hidden = !o; if (o) f.hosOther.focus(); }
          if (e.target.name === 'carerSel') { const o = e.target.value === '_'; f.carerOther.hidden = !o; if (o) f.carerOther.focus(); }
          if (e.target.name === 'late') f.departAt.hidden = !e.target.checked;
        });
        f.addEventListener('click', e => { const b = e.target.closest('[data-step]'); if (b) f.patients.value = Math.max(1, (+f.patients.value || 1) + +b.dataset.step); });
        odoOf();
      },
      actions: [{ label: 'ยกเลิก', value: null }, { label: admin ? 'บันทึกงานฉุกเฉิน' : 'ออกเดินทาง (ฉุกเฉิน)', kind: 'btn-danger', icon: 'navigation', onClick: async el => {
        const f = el.querySelector('#emF'), g = n => (f.querySelector(`[name=${n}]:checked`) || f.querySelector(`[name=${n}]:not([type=radio])`) || {}).value || '';
        const hs = g('hosSel'), hospital = hs === '_' ? f.hosOther.value.trim() : hs;
        const departAt = admin || (f.late && f.late.checked) ? f.departAt.value : '';
        const cs = f.carerSel.value, c = CR[+cs];
        if (!(await odoCheck({ start: f.odoStart.value, end: admin && f.returnAt.value ? f.odoEnd.value : null, last: lastOdo(g('vehicleId')), needStart: true, admin }))) return false;
        const carer = cs === '_' ? { name: f.carerOther.value.trim() } : cs.startsWith('n:') ? { name: cs.slice(2) } : cs !== '' && c ? { name: c.name, phone: c.phone, dorm: c.dorm } : { name: '' };
        const r = await S.createMedical({ vehicleId: g('vehicleId'), hospital, patients: f.patients.value, carer, odoStart: f.odoStart.value, departAt, note: f.note.value,
          ...(admin ? { driverId: f.driverId.value, returnAt: f.returnAt.value, odoEnd: f.odoEnd.value } : {}) });
        try { localStorage.setItem('vb-med-v', r.assignments[0].vehicleId); } catch (e) { /* ไม่จำก็ได้ */ }
        return r;
      } }]
    }).then(r => { if (r) UI.toast(admin ? `บันทึกงานฉุกเฉิน ${r.id} แล้ว` : 'บันทึกออกงานฉุกเฉินแล้ว — แจ้งแอดมินแล้ว · กลับถึงแล้วกด "ถึงโรงเรียนแล้ว"', 'ok'); return r; });
  };
  // ═══ ออกซื้อ/รับของ: เลือกรถ · ร้าน · ฝ่ายที่สั่ง (ไม่บังคับ) → ออกเลย · กลับถึงไม่ต้องให้ใครลงชื่อ ═══
  // kind = buy | borrow | return · loanId = เลือกรายการยืมไว้ก่อน (กด "ไปคืน" จากรายการของยืมค้างคืน)
  Pages._supplyModal = async ({ admin = false, driverId = '', kind = 'buy', loanId = '' } = {}) => {
    const myD = S.driverOfUser(S.me);
    const mem = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
    const onTrip = id => S.db.requests.some(r => (r.assignments || []).some(a => a.vehicleId === id && a.status === 'ontrip'));
    const vs = S.supplyVehicles().sort((a, b) => (a.kind === 'van' ? 0 : 1) - (b.kind === 'van' ? 0 : 1) || (+a.no || 0) - (+b.no || 0));
    if (!vs.length) { UI.toast('ยังไม่ได้ตั้งค่ารถที่ใช้ออกซื้อ/รับของ — แจ้งแอดมิน', 'error'); return null; }
    const forD = driverId || (myD && myD.id);
    const mine = forD && (S.db.vehicles.find(v => v.driverId === forD) || {}).id;
    const defV = [mine, mem('vb-sup-v', '')].find(id => id && vs.some(v => v.id === id) && !onTrip(id)) || (vs.find(v => !onTrip(v.id)) || {}).id || '';
    const shops = S.shops(), lastShop = mem('vb-sup-shop', '');
    const depts = [...new Set(S.db.requests.filter(r => r.supply && r.supply.dept).map(r => r.supply.dept).concat(S.db.users.map(u => u.dept)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
    const nowL = fmt.local(new Date()), minL = fmt.local(new Date(Date.now() - 24 * 36e5));
    const drivers = S.db.drivers.filter(d => d.active !== false && !d.standby);
    const loans = S.openLoans(), K = S.supplyKinds(), dm = s => fmt.dayMonth(UI.dayOf(s));
    const places = [...new Set(S.db.requests.filter(r => r.supply && r.supply.kind === 'borrow').map(r => r.supply.shop).filter(Boolean))];
    const due0 = (() => { const d = new Date(Date.now() + 7 * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
    return UI.modal({
      title: `<span class="sp-ttl">${icon('package')} ออกซื้อ / รับ / ยืม / คืนของ</span>`, size: 'lg',
      body: `<form id="spF" class="stack em-form sp-form">
        <div class="note-box warn-y">${icon('info')}<div>งานประจำของฝ่ายบริการ · <b>ไม่ต้องขอ/รออนุมัติ</b> · กลับถึงแล้วกด "ถึงโรงเรียนแล้ว" ใส่เลขไมล์ได้เลย</div></div>
        <div class="sp-kind two" role="radiogroup" aria-label="ประเภทงาน">
          <label class="sp-k"><input type="radio" name="grp" value="buy" ${kind === 'buy' ? 'checked' : ''}><span>${icon('package')} ซื้อ / รับของ</span></label>
          <label class="sp-k"><input type="radio" name="grp" value="loan" ${kind !== 'buy' ? 'checked' : ''}><span>${icon('refresh')} ยืม / คืนของ${loans.length ? ` <b class="sp-n">${loans.length}</b>` : ''}</span></label></div>
        <div class="sp-kind sp-sub" data-k="borrow return" role="radiogroup" aria-label="ยืมหรือคืน">
          <label class="sp-k"><input type="radio" name="kind" value="borrow" ${kind !== 'return' ? 'checked' : ''}><span>${icon('arrowDL')} ยืมของ</span></label>
          <label class="sp-k"><input type="radio" name="kind" value="return" ${kind === 'return' ? 'checked' : ''}><span>${icon('arrowUR')} คืนของ${loans.length ? ` <b class="sp-n">${loans.length}</b>` : ''}</span></label></div>
        ${admin ? `<div class="field"><label>คนขับ <b class="req">*</b></label><select name="driverId"><option value="">— เลือกคนขับ —</option>${drivers.map(d => `<option value="${d.id}" ${d.id === driverId ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>` : ''}
        <div class="field"><label>รถที่ใช้ <b class="req">*</b></label>
          <select name="vehicleId" class="em-sel">${defV ? '' : '<option value="">— เลือกรถ —</option>'}${vs.map(v => { const busy = onTrip(v.id); return `<option value="${v.id}" ${v.id === defV ? 'selected' : ''} ${busy ? 'disabled' : ''}>${esc(v.name)}${v.plate ? ' · ' + esc(v.plate) : ''}${busy ? ' (กำลังเดินทาง)' : ''}</option>`; }).join('')}</select></div>
        <div class="field" data-k="return"><label>รายการที่จะคืน <span class="hint">(เลือกได้หลายรายการ · ของที่ยืมไว้และยังไม่คืน)</span></label>
          ${loans.length ? `<div class="sp-loans">${loans.map(r => { const st = S.loanState(r); return `<label class="sp-loan ${st.overdue ? 'over' : ''}"><input type="checkbox" name="loanIds" value="${r.id}" ${r.id === loanId || (loans.length === 1 && kind === 'return') ? 'checked' : ''}><span><b>${esc(r.supply.items || '-')}</b><small>จาก ${esc(r.supply.shop)} · ยืม ${dm(r.startAt)} · ${st.overdue ? `<b>เลยกำหนดคืน ${dm(st.due)}</b>` : st.due ? `กำหนดคืน ${dm(st.due)}` : 'ไม่ได้ระบุกำหนดคืน'} · ${r.id}</small></span></label>`; }).join('')}</div>` : `<p class="hint">${icon('info')} ไม่มีรายการยืมที่ค้างคืน — ระบุสถานที่และรายการของที่คืนด้านล่าง</p>`}
          <input name="retPlace" class="sp-ret-other" placeholder="คืนที่ไหน (ถ้าไม่ได้เลือกจากรายการ)" list="spPlaces"></div>
        <div class="field" data-k="borrow"><label>ยืมจาก (หน่วยงาน / สถานที่) <b class="req">*</b></label><input name="loanPlace" placeholder="เช่น โรงเรียนธัญบุรี / อบต.คลองหก" list="spPlaces"></div>
        <datalist id="spPlaces">${places.map(p => `<option value="${esc(p)}">`).join('')}</datalist>
        <div class="field" data-k="borrow return"><label>รายการของ <b class="req" data-k="borrow">*</b><span class="hint" data-k="return">(ไม่บังคับ ถ้าเลือกรายการด้านบนแล้ว)</span></label><textarea name="items" rows="2" placeholder="เช่น โต๊ะพับ 20 ตัว · เต็นท์ 2 หลัง"></textarea></div>
        <div class="field" data-k="borrow"><label>กำหนดคืน <b class="req">*</b></label><input name="dueDate" type="date" value="${due0}" min="${fmt.localDate ? fmt.localDate(new Date()) : ''}"><span class="hint">ระบบเตือนแอดมินและคนขับเมื่อใกล้/เลยกำหนด</span></div>
        <div class="field" data-k="buy"><label>ไปที่ร้าน / สถานที่ <b class="req">*</b></label>
          <select name="shopSel" class="em-sel"><option value="">— เลือกร้าน / สถานที่ —</option>${shops.map(h => `<option value="${esc(h)}">${esc(h)}</option>`).join('')}<option value="_">อื่น ๆ (พิมพ์เอง)</option></select>
          <input name="shopOther" class="em-hos-other" placeholder="ชื่อร้าน / สถานที่ *" hidden></div>
        <div class="field" data-k="buy borrow"><label><span data-k="buy">ฝ่ายที่สั่งซื้อ</span><span data-k="borrow">ฝ่ายที่ขอยืม</span> <span class="hint">(ไม่บังคับ)</span></label>
          <select name="deptSel" class="em-sel"><option value="">— ไม่ระบุ —</option>${depts.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}<option value="_">อื่น ๆ (พิมพ์เอง)</option></select>
          <input name="deptOther" class="em-hos-other" placeholder="ชื่อฝ่าย / งาน" hidden></div>
        <div class="grid2">
          <div class="field"><label>เลขไมล์ตอนออก ${admin ? '<span class="hint">(ไม่บังคับ)</span>' : '<b class="req">*</b>'}</label><input name="odoStart" type="number" inputmode="numeric" min="0" placeholder="ดูจากหน้าปัดรถ"></div>
          <div class="field"><label>เวลาออก</label>${admin ? `<input name="departAt" type="datetime-local" value="${nowL}" max="${nowL}">` : `<label class="check em-late"><input type="checkbox" name="late"> ลืมกดตอนออก (บันทึกย้อนหลัง ไม่เกิน 24 ชม.)</label><input name="departAt" type="datetime-local" value="${nowL}" min="${minL}" max="${nowL}" hidden>`}</div>
          <div class="field"><label>หมายเหตุ</label><input name="note" placeholder="เช่น รับพัสดุ / ซื้ออุปกรณ์ทำความสะอาด"></div>
        </div>
      </form>`,
      onOpen(el) {
        const f = el.querySelector('#spF');
        const odoOf = () => { f.odoStart.placeholder = odoPh(f.vehicleId.value); };
        // แสดงเฉพาะช่องของประเภทงานที่เลือก
        const kindOf = () => (f.querySelector('[name=grp]:checked') || {}).value === 'buy' ? 'buy' : (f.querySelector('[name=kind]:checked') || {}).value || 'borrow';
        const showK = () => { const k = kindOf(); f.querySelectorAll('[data-k]').forEach(x => { x.hidden = !x.dataset.k.split(' ').includes(k); }); };
        f.addEventListener('change', e => {
          if (e.target.name === 'kind' || e.target.name === 'grp') showK();
          if (e.target.name === 'vehicleId') odoOf();
          if (e.target.name === 'shopSel') { const o = e.target.value === '_'; f.shopOther.hidden = !o; if (o) f.shopOther.focus(); }
          if (e.target.name === 'deptSel') { const o = e.target.value === '_'; f.deptOther.hidden = !o; if (o) f.deptOther.focus(); }
          if (e.target.name === 'late') f.departAt.hidden = !e.target.checked;
        });
        odoOf(); showK();
      },
      actions: [{ label: 'ยกเลิก', value: null }, { label: admin ? 'บันทึก' : 'ออกเดินทาง', kind: 'btn-gold', icon: 'navigation', onClick: async el => {
        const f = el.querySelector('#spF'), g = n => (f.querySelector(`[name=${n}]:checked`) || f.querySelector(`[name=${n}]:not([type=radio])`) || {}).value || '';
        const kd = g('grp') === 'buy' ? 'buy' : g('kind') || 'borrow', ss = g('shopSel');
        const shop = kd === 'borrow' ? f.loanPlace.value.trim() : kd === 'return' ? f.retPlace.value.trim() : ss === '_' ? f.shopOther.value.trim() : ss;
        const loanIds = [...f.querySelectorAll('[name=loanIds]:checked')].map(x => x.value);
        const departAt = admin || (f.late && f.late.checked) ? f.departAt.value : '';
        const dept = f.deptSel.value === '_' ? f.deptOther.value.trim() : f.deptSel.value;
        if (!(await odoCheck({ start: f.odoStart.value, last: lastOdo(g('vehicleId')), needStart: true, admin }))) return false;
        if (kd === 'borrow' && !f.items.value.trim()) { UI.toast('กรุณาระบุรายการของที่ยืม', 'error'); return false; }
        if (kd === 'return' && !loanIds.length && !shop) { UI.toast('กรุณาเลือกรายการที่จะคืน หรือระบุสถานที่', 'error'); return false; }
        const r = await S.createSupply({ kind: kd, vehicleId: g('vehicleId'), shop, dept: kd === 'return' ? '' : dept, items: kd === 'buy' ? '' : f.items.value, dueDate: kd === 'borrow' ? f.dueDate.value : '', loanIds: kd === 'return' ? loanIds : [], odoStart: f.odoStart.value, departAt, note: f.note.value, ...(admin ? { driverId: f.driverId.value } : {}) });
        try { localStorage.setItem('vb-sup-v', r.assignments[0].vehicleId); if (kd === 'buy') localStorage.setItem('vb-sup-shop', shop); } catch (e) { /* ไม่จำก็ได้ */ }
        return r;
      } }]
    }).then(r => { if (r) { const l = S.supplyLabel(r); UI.toast(admin ? `บันทึกงาน${l} ${r.id} แล้ว` : `บันทึกออก${l}แล้ว — กลับถึงแล้วกด "กลับถึงโรงเรียนแล้ว"`, 'ok'); } return r; });
  };

  // ═══ นำรถไปซ่อม / ดูแลรถ: เลือกรถ · ไปทำอะไร (ปุ่มใหญ่) · อู่/สถานที่ · เลขไมล์ → ออกเลย · ไม่ต้องขออนุมัติ ═══
  Pages._serviceModal = async ({ admin = false, driverId = '' } = {}) => {
    const myD = S.driverOfUser(S.me), forD = driverId || (myD && myD.id);
    const onTrip = id => S.db.requests.some(r => (r.assignments || []).some(a => a.vehicleId === id && a.status === 'ontrip'));
    const vs = S.db.vehicles.filter(v => v.active !== false).sort((a, b) => (+a.no || 0) - (+b.no || 0) || String(a.name).localeCompare(String(b.name), 'th'));
    const mine = forD && (vs.find(v => v.driverId === forD) || {}).id;
    const busy = id => onTrip(id) ? 'กำลังเดินทาง' : S.atShopOf(id) ? 'อยู่ที่อู่' : '';
    const defV = [mine].find(id => id && !busy(id)) || '';
    const shops = S.serviceShops(), K = S.serviceKinds();
    const nowL = fmt.local(new Date()), minL = fmt.local(new Date(Date.now() - 24 * 36e5));
    const drivers = S.db.drivers.filter(d => d.active !== false);
    return UI.modal({
      title: `<span class="sp-ttl">${icon('wrench')} นำรถไปซ่อม / ดูแลรถ</span>`, size: 'lg',
      body: `<form id="svF" class="stack em-form sv-form">
        <div class="note-box">${icon('info')}<div><b>ไม่ต้องขอ/รออนุมัติ</b> · กลับถึงแล้วกด "ถึงโรงเรียนแล้ว" · ทิ้งรถไว้ที่อู่ก็เลือกได้ตอนกด</div></div>
        ${admin ? `<div class="field"><label>คนขับ <b class="req">*</b></label><select name="driverId"><option value="">— เลือกคนขับ —</option>${drivers.map(d => `<option value="${d.id}" ${d.id === driverId ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>` : ''}
        <div class="field"><label>รถคันไหน <b class="req">*</b></label>
          <select name="vehicleId" class="em-sel"><option value="">— เลือกรถ —</option>${vs.map(v => { const b = busy(v.id); return `<option value="${v.id}" ${v.id === defV ? 'selected' : ''} ${b ? 'disabled' : ''}>${esc(v.name)}${v.plate ? ' · ' + esc(v.plate) : ''}${b ? ` (${b})` : ''}</option>`; }).join('')}</select></div>
        <div class="field"><label>ไปทำอะไร <b class="req">*</b></label>
          <div class="sv-kinds">${Object.entries(K).map(([k, [ic, l]]) => `<label class="sv-kind"><input type="radio" name="kind" value="${k}"><span>${icon(ic)}<b>${l}</b></span></label>`).join('')}</div>
          <input name="kindOther" class="em-hos-other" placeholder="ระบุว่าไปทำอะไร *" hidden></div>
        <div class="field"><label>ไปที่ (อู่ / ศูนย์ / ขนส่ง / ร้าน) <b class="req">*</b></label>
          ${shops.length ? `<select name="placeSel" class="em-sel"><option value="">— เลือกที่เคยไป —</option>${shops.map(h => `<option value="${esc(h)}">${esc(h)}</option>`).join('')}<option value="_">ที่อื่น (พิมพ์เอง)</option></select>` : '<input type="hidden" name="placeSel" value="_">'}
          <input name="placeOther" class="em-hos-other" placeholder="ชื่ออู่ / ศูนย์ / สถานที่ *" ${shops.length ? 'hidden' : ''}></div>
        <div class="grid2">
          <div class="field"><label>เลขไมล์ตอนออก ${admin ? '<span class="hint">(ไม่บังคับ)</span>' : '<b class="req">*</b>'}</label><input name="odoStart" type="number" inputmode="numeric" min="0" placeholder="ดูจากหน้าปัดรถ"></div>
          <div class="field"><label>เวลาออก</label>${admin ? `<input name="departAt" type="datetime-local" value="${nowL}" max="${nowL}">` : `<label class="check em-late"><input type="checkbox" name="late"> ลืมกดตอนออก (บันทึกย้อนหลัง ไม่เกิน 24 ชม.)</label><input name="departAt" type="datetime-local" value="${nowL}" min="${minL}" max="${nowL}" hidden>`}</div>
          <div class="field full"><label>อาการ / รายละเอียด <span class="hint">(ไม่บังคับ)</span></label><input name="note" placeholder="เช่น แอร์ไม่เย็น / เช็กระยะ 100,000 กม. / ต่อภาษีประจำปี"></div>
        </div>
      </form>`,
      onOpen(el) {
        const f = el.querySelector('#svF');
        const odoOf = () => { f.odoStart.placeholder = odoPh(f.vehicleId.value); };
        f.addEventListener('change', e => {
          if (e.target.name === 'vehicleId') odoOf();
          if (e.target.name === 'kind') { const o = e.target.value === 'other'; f.kindOther.hidden = !o; if (o) f.kindOther.focus(); }
          if (e.target.name === 'placeSel') { const o = e.target.value === '_'; f.placeOther.hidden = !o; if (o) f.placeOther.focus(); }
          if (e.target.name === 'late') f.departAt.hidden = !e.target.checked;
        });
        odoOf();
      },
      actions: [{ label: 'ยกเลิก', value: null }, { label: admin ? 'บันทึก' : 'ออกเดินทาง', kind: 'btn-primary', icon: 'navigation', onClick: async el => {
        const f = el.querySelector('#svF');
        const kind = (f.querySelector('[name=kind]:checked') || {}).value || '';
        const place = f.placeSel.value === '_' ? f.placeOther.value.trim() : f.placeSel.value;
        if (!f.vehicleId.value) { UI.toast('กรุณาเลือกรถ', 'error'); return false; }
        if (!kind) { UI.toast('กรุณาเลือกว่าไปทำอะไร', 'error'); return false; }
        if (!place) { UI.toast('กรุณาเลือกหรือพิมพ์ชื่ออู่ / สถานที่', 'error'); return false; }
        if (!(await odoCheck({ start: f.odoStart.value, last: lastOdo(f.vehicleId.value), needStart: true, admin }))) return false;
        const departAt = admin || (f.late && f.late.checked) ? f.departAt.value : '';
        return S.createService({ vehicleId: f.vehicleId.value, kind, kindOther: f.kindOther.value, place, odoStart: f.odoStart.value, departAt, note: f.note.value, ...(admin ? { driverId: f.driverId.value } : {}) });
      } }]
    }).then(r => { if (r) UI.toast(admin ? `บันทึกงานดูแลรถ ${r.id} แล้ว` : 'บันทึกออกไปแล้ว — กลับถึงกด "ถึงโรงเรียนแล้ว" (ทิ้งรถไว้ที่อู่ก็เลือกได้ตอนนั้น)', 'ok'); return r; });
  };
  // รับรถกลับจากอู่ (คนขับคนไหนก็ได้): เลขไมล์บังคับ → ถามต่อว่ามีค่าซ่อมไหม
  async function pickupAction(rid) {
    const r = S.request(rid); if (!r || !r.service) return;
    const a = r.assignments[0] || {}, v = S.vehicle(a.vehicleId) || {}, sv = r.service, adm = S.isAdmin(S.me);
    const ok = await UI.modal({
      title: `${icon('wrench')} รับรถกลับจากอู่`,
      body: `<div class="stack">
        <div class="note-box navy">${icon(kindIcon(v.kind))}<div><b>${esc(v.name || '')}${v.plate ? ' · ' + esc(v.plate) : ''}</b><br>${esc(S.serviceLabel(sv))} · ${esc(sv.place || '')} · ทิ้งไว้ตั้งแต่ ${fmt.dayMonth(sv.leftAt)}</div></div>
        <div class="odo-box"><div class="field"><label>${icon('gauge')} เลขไมล์ตอนถึงโรงเรียน (กม.)${adm ? ' <span class="hint">(แอดมินไม่บังคับ)</span>' : ' <b class="req">*</b>'}</label><input id="pkOdo" type="number" inputmode="numeric" min="0" placeholder="ดูจากหน้าปัดรถ"></div>
          ${a.odoEnd != null ? `<p class="hint">ตอนทิ้งรถไว้ ${fmt.num(a.odoEnd)} กม.</p>` : ''}</div>
        <details class="at-more"><summary>${icon('clock')} รับรถมาก่อนหน้านี้? แก้เวลา</summary><div class="field"><label>เวลาถึงโรงเรียน</label><input id="pkAt" type="datetime-local" value="${fmt.local(new Date())}" max="${fmt.local(new Date(Date.now() + 5 * 6e4))}"></div></details>
      </div>`,
      actions: [{ label: 'ยกเลิก', value: null }, { label: 'รับรถกลับแล้ว', kind: 'btn-ok', icon: 'check', onClick: async el => {
        const odo = el.querySelector('#pkOdo').value;
        if (!(await odoCheck({ start: a.odoEnd, end: odo, needEnd: true, admin: adm, sLbl: 'ตอนทิ้งรถไว้ที่อู่', eLbl: 'ตอนรับรถกลับ' }))) return false;
        await S.pickupService(r.id, { odo, at: el.querySelector('#pkAt').value });
        return true;
      } }]
    });
    if (!ok) return;
    UI.toast(`รับ${v.name || 'รถ'}กลับแล้ว — รถพร้อมใช้งาน`, 'ok');
    if (await UI.confirm('มีค่าซ่อม / ค่าบริการที่ต้องบันทึกไหม? (ถ่ายรูปบิลได้เลย)', { title: 'ค่าซ่อม', ok: 'บันทึกค่าซ่อม' })) Pages._expenseModal(S.request(r.id), a.vehicleId);
  }
  // การ์ด "รถอยู่ที่อู่" (หน้าแรกคนขับทุกคน)
  // ของที่ยืมมาแล้วยังไม่คืน (ทุกคนขับเห็น) · เลยกำหนด = สีแดง · ปุ่ม "ไปคืน" เปิดงานคืนของพร้อมเลือกรายการนี้ไว้
  const loanCards = (drv = '') => { const xs = S.openLoans(); return xs.length ? `<div class="dh-shop dh-loan">${xs.map(r => { const st = S.loanState(r), dd = st.due ? fmt.dayMonth(UI.dayOf(st.due)) : ''; return `<div class="shop-row ${st.overdue ? 'over' : st.dueToday ? 'today' : ''}">${icon('package')}<div><b>ของยืม: ${esc(r.supply.items || '-')}</b><small>จาก ${esc(r.supply.shop)} · ยืม ${fmt.dayMonth(r.startAt)} · ${st.overdue ? `<b>เลยกำหนดคืน ${dd}</b>` : st.dueToday ? '<b>ครบกำหนดคืนวันนี้</b>' : dd ? 'กำหนดคืน ' + dd : 'ไม่ได้ระบุกำหนดคืน'}</small></div><button type="button" class="btn btn-gold btn-sm" data-spgo data-kind="return" data-loan="${r.id}" ${drv ? `data-drv="${drv}"` : ''}>ไปคืน</button></div>`; }).join('')}</div>` : ''; };
  const shopCards = () => { const xs = S.atShopList(); return xs.length ? `<div class="dh-shop">${xs.map(r => { const a = r.assignments[0] || {}, sv = r.service; return `<div class="shop-row">${icon('wrench')}<div><b>${esc(C.vName(a.vehicleId))} อยู่ที่อู่</b><small>${esc(sv.place || '')} · ${esc(S.serviceLabel(sv))} · ตั้งแต่ ${fmt.dayMonth(sv.leftAt)}${sv.expectBack ? ` · คาดว่าได้คืน ${fmt.dayMonth(UI.dayOf(sv.expectBack))}` : ''}</small></div><button type="button" class="btn btn-ok btn-sm" data-pickup="${r.id}">รับรถกลับแล้ว</button></div>`; }).join('')}</div>` : ''; };

  // ═══ รถขนขยะ: ปุ่มใหญ่ปุ่มเดียว "ออกไปทิ้งขยะ" ↔ "กลับถึงโรงเรียน" · วันละหลายรอบ · ไม่คิดค่าล่วงเวลา ═══
  const gbRuns = vid => S.db.requests.filter(r => r.garbage && (r.assignments || []).some(a => a.vehicleId === vid)).sort((a, b) => b.startAt.localeCompare(a.startAt));
  function garbagePanel(d, adminView) {
    const v = S.garbageVehicle();
    if (!v || v.driverId !== d.id) return '';   // เฉพาะคนขับประจำรถขนขยะ (แอดมินดูหน้าคนขับคนอื่นก็ไม่ขึ้น)
    const runs = gbRuns(v.id), open = runs.find(r => r.assignments[0].status === 'ontrip');
    const today = runs.filter(r => UI.sameDay(r.startAt, new Date()));
    const mins = open ? Math.round((Date.now() - new Date(open.assignments[0].departedAt)) / 6e4) : 0;
    const last = runs.find(r => r.assignments[0].status === 'returned');
    return `<section class="gb-card ${open ? 'live' : ''}">
      <div class="gb-head">${icon('truck')}<div><b>${esc(v.name)}</b><small>${esc(v.plate || '')} · ไป ${esc(S.garbagePlace())}</small></div><span class="gb-n">วันนี้ <b>${today.length}</b> รอบ</span></div>
      ${open ? `<p class="gb-now">● ออกไปตั้งแต่ ${fmt.time(open.assignments[0].departedAt)} (${mins < 60 ? mins + ' นาที' : Math.floor(mins / 60) + ' ชม. ' + (mins % 60) + ' นาที'})</p>
        <button type="button" class="gb-btn back" data-gb="back" data-r="${open.id}">${icon('home')}<span>กลับถึงโรงเรียนแล้ว</span></button>`
        : `<button type="button" class="gb-btn out" data-gb="out" ${adminView ? `data-drv="${d.id}"` : ''}>${icon('navigation')}<span>ออกไปทิ้งขยะ</span></button>`}
      ${today.length ? `<ol class="gb-list">${today.slice().reverse().map((r, k) => { const a = r.assignments[0]; return `<li><b>รอบ ${k + 1}</b> ${fmt.time(a.departedAt)} – ${a.returnedAt ? fmt.time(a.returnedAt) : 'ยังไม่กลับ'}</li>`; }).join('')}</ol>` : ''}
      ${last || open ? `<button type="button" class="btn btn-ghost gb-fuel" data-fuel data-r="${(open || last).id}" data-v="${v.id}">${icon('fuel')} บันทึกค่าน้ำมันรถขยะ</button>` : ''}
    </section>`;
  }
  // ย้อนหลัง 7 วัน: วันละกี่รอบ เวลาไหน (คนขับเช็กเองว่ากดครบ)
  function garbageHistory() {
    const v = S.garbageVehicle(); if (!v) return '';
    const runs = gbRuns(v.id), days = [];
    for (let i = 1; i <= 7; i++) { const d = new Date(); d.setDate(d.getDate() - i); days.push(d); }
    const tm = x => x ? fmt.time(x).replace(' น.', '') : '…';
    return `<section class="gb-hist"><h3>${icon('calendar')} ย้อนหลัง 7 วัน</h3>
      ${days.map(d => { const rs = runs.filter(r => UI.sameDay(r.startAt, d)).reverse(); const wk = [0, 6].includes(d.getDay());
        return `<div class="gb-day ${rs.length ? '' : 'none'}"><span class="gb-d"><b>${['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'][d.getDay()]}</b> ${fmt.dayMonth(d)}</span>
          <span class="gb-r">${rs.length ? rs.map(r => `<i>${tm(r.assignments[0].departedAt)}–${tm(r.assignments[0].returnedAt)}</i>`).join('') : (wk ? 'วันหยุด' : 'ไม่ได้ออก')}</span>
          <span class="gb-c">${rs.length ? `<b>${rs.length}</b> รอบ` : '—'}</span></div>`; }).join('')}
      <p class="hint">ลืมกดรอบไหน (ภายใน 24 ชม.) กดออก/กลับแล้วแก้เวลาได้ที่ “ลืมกด / ไม่มีเน็ต — แก้เวลา” · เกิน 24 ชม. แจ้งแอดมิน</p></section>`;
  }
  async function garbageAction(kind, el) {
    const back = kind === 'back', r = back ? S.request(el.dataset.r) : null;
    const v = S.garbageVehicle() || {};
    const a0 = back ? r.assignments[0] : null, needS = back && a0.odoStart == null, adm = S.isAdmin(S.me);
    const req = adm ? ' <span class="hint">(ไม่บังคับ)</span>' : ' <b class="req">*</b>';
    const res = await UI.modal({
      title: back ? `${icon('home')} กลับถึงโรงเรียน` : `${icon('truck')} ออกไปทิ้งขยะ`,
      body: `<div class="stack gb-modal"><p class="gb-q">${back ? 'ยืนยัน <b>กลับถึงโรงเรียน</b> แล้ว?' : `ยืนยัน <b>ออกไปทิ้งขยะ</b> ด้วย${esc(v.name || 'รถขนขยะ')}?`}</p>
        ${needS ? `<div class="field"><label>เลขไมล์ตอนออก${req}</label><input id="gbOdoS" type="number" inputmode="numeric" min="0" placeholder="${odoPh(v.id)}"></div>` : ''}
        <div class="field"><label>เลขไมล์${back ? 'ตอนกลับ' : 'ตอนออก'}${req}</label><input id="gbOdo" type="number" inputmode="numeric" min="0" placeholder="${back ? 'ดูจากหน้าปัดรถ' : odoPh(v.id)}"></div>
        ${back && !needS ? `<p class="hint">ตอนออก ${fmt.num(a0.odoStart)} กม.</p>` : ''}
        <details class="gb-more"><summary>ลืมกด / ไม่มีเน็ต — แก้เวลา</summary>
          <div class="field"><label>เวลา${back ? 'กลับถึง' : 'ออก'}จริง</label><input id="gbAt" type="datetime-local" value="${fmt.local(new Date())}" min="${fmt.local(new Date(Date.now() - 24 * 36e5))}" max="${fmt.local(new Date(Date.now() + 5 * 6e4))}"></div>
          <div class="field"><label>เหตุผล</label><input id="gbLate" list="lateList" placeholder="เช่น ไม่มีอินเทอร์เน็ต / ลืมกด"><datalist id="lateList"><option value="ไม่มีอินเทอร์เน็ต"><option value="ลืมกด"></datalist></div></details></div>`,
      actions: [{ label: 'ยกเลิก', value: null }, { label: back ? 'กลับถึงแล้ว' : 'ออกเลย', kind: back ? 'btn-ok' : 'btn-gold', icon: 'check', onClick: async m => {
        const at = m.querySelector('#gbAt').value, late = m.querySelector('#gbLate').value.trim(), odo = m.querySelector('#gbOdo').value;
        const moved = at && Math.abs(Date.now() - new Date(at).getTime()) > 15 * 6e4;
        if (moved && !late) { UI.toast('แก้เวลาย้อนหลัง กรุณาใส่เหตุผล', 'error'); return false; }
        const oS = back ? (needS ? m.querySelector('#gbOdoS').value : a0.odoStart) : odo;
        if (!(await odoCheck({ start: oS, end: back ? odo : null, last: !back || needS ? lastOdo(v.id) : null, needStart: !back || needS, needEnd: back, admin: adm }))) return false;
        if (back) await S.tripStatus(r.id, 0, 'returned', { odo, odoStart: needS ? oS : null, at: moved ? at : '', late: moved ? late : '' });
        else await S.createGarbage({ odoStart: odo, departAt: moved ? at : '', late, ...(el.dataset.drv ? { driverId: el.dataset.drv } : {}) });
        return true;
      } }]
    });
    if (res) UI.toast((S.offline() ? 'ไม่มีเน็ต — บันทึกไว้ในเครื่องแล้ว · ' : '') + (back ? 'บันทึกกลับถึงแล้ว' : 'บันทึกออกไปทิ้งขยะแล้ว'), 'ok');
  }

  // ขนาดตัวอักษร (สำหรับคนขับ · จำไว้ในเครื่อง)
  const FS = ['', 'fs-1', 'fs-2'];
  const fsGet = () => { try { return +localStorage.getItem('vb-fs') || 0; } catch (e) { return 0; } };
  const fsApply = () => { const k = fsGet(); FS.forEach(c => c && document.documentElement.classList.toggle(c, c === FS[k])); };
  fsApply();
  Pages._fsApply = fsApply;

  // ตรวจสภาพรถก่อนออกเดินทาง (คนขับต้องติ๊กครบ หรือแจ้งปัญหาที่พบ — แอดมินเห็นในหน้าภาพรวม)
  const CHECKS = ['น้ำมันเพียงพอสำหรับการเดินทาง', 'ลมยางและสภาพยางปกติ', 'ไฟหน้า ไฟเลี้ยว ไฟเบรก ใช้งานได้', 'เบรก พวงมาลัย ไม่มีไฟเตือนบนหน้าปัด', 'น้ำมันเครื่อง น้ำหล่อเย็น ระดับปกติ', 'อุปกรณ์ฉุกเฉินและเอกสารประจำรถครบ', 'ห้องโดยสารสะอาด เข็มขัดนิรภัยใช้งานได้'];

  // ───────── เลขไมล์บังคับ: ต้องกรอก · ตอนกลับไม่น้อยกว่าตอนออก · ผิดปกติ (น้อยกว่าครั้งล่าสุด / วิ่งเกิน 1,000 กม.) ถามยืนยัน ─────────
  const odoN = x => (String(x ?? '').trim() === '' ? null : +x);
  async function odoCheck({ start, end, last = null, needStart = false, needEnd = false, admin = false, sLbl = 'ตอนออก', eLbl = 'ตอนกลับ' }) {
    const s = odoN(start), e = odoN(end);
    if (!admin && needStart && (s == null || !(s >= 0))) { UI.toast('กรุณากรอกเลขไมล์ตอนออก (ดูจากหน้าปัดรถ)', 'error'); return false; }
    if (!admin && needEnd && (e == null || !(e >= 0))) { UI.toast('กรุณากรอกเลขไมล์ตอนกลับ (ดูจากหน้าปัดรถ)', 'error'); return false; }
    if (s != null && e != null && e < s) { UI.toast(`เลขไมล์${eLbl} (${fmt.num(e)}) น้อยกว่า${sLbl} (${fmt.num(s)}) — ตรวจอีกครั้ง`, 'error'); return false; }
    const warn = [];
    if (needStart && s != null && last != null && s < last) warn.push(`เลขไมล์ตอนออก <b>${fmt.num(s)}</b> น้อยกว่าครั้งล่าสุดของรถคันนี้ (${fmt.num(last)})`);
    if (s != null && e != null && e - s > 1000) warn.push(`ระยะทาง <b>${fmt.num(e - s)} กม.</b> มากผิดปกติ`);
    if (!warn.length) return true;
    return !!(await UI.confirm(warn.join('<br>') + '<br>ตัวเลขถูกต้องใช่ไหม?', { title: 'ตรวจเลขไมล์อีกครั้ง', ok: 'ถูกต้อง บันทึกเลย' }));
  }
  const odoPh = vid => { const o = vid ? lastOdo(vid) : null; return o != null ? `ล่าสุด ${fmt.num(o)}` : 'ดูจากหน้าปัดรถ'; };

  // ───────── ป๊อปอัปเลขไมล์ / สถานะ ─────────
  // override = แอดมินบันทึกแทนคนขับจากหน้าหลังบ้าน (นอกเวลา/ข้ามการตรวจรถได้ แต่ต้องมีเหตุผล)
  Pages._tripAction = async (r, idx, status, { override = '' } = {}) => {
    const a = r.assignments[idx], v = S.vehicle(a.vehicleId) || {};
    const admin = S.isAdmin(S.me) && !!override, dep = status === 'ontrip';
    if (dep && !override && !departState(r).ok) return UI.toast(departState(r).late ? departState(r).msg : `ยังไม่ถึงเวลา — ${departState(r).msg} (กดได้ก่อนเวลาออก 3 ชั่วโมง)`, 'error');
    const forgot = !dep && a.status === 'assigned' && Date.now() >= new Date(r.startAt).getTime();   // ลืมกดออกเดินทาง → กดกลับถึงได้เลย
    if (!dep && a.status !== 'ontrip' && !override && !forgot) return UI.toast(a.status === 'returned' ? 'บันทึกกลับถึงแล้ว' : 'ยังไม่ถึงเวลาออกเดินทาง', 'error');
    const early = !dep && !S.selfTrip(r) && earlyReturn(r);
    const def = dep ? (a.odoStart ?? '') : (a.odoEnd ?? ''), needS = !dep && a.odoStart == null;   // ลืมกดออก → กรอกเลขไมล์ตอนออกด้วย
    const opt = admin ? ' <span class="hint">(แอดมินไม่บังคับ)</span>' : ' <b class="req">*</b>';
    const svc = !dep && !!r.service;   // นำรถไปซ่อม: กลับมาพร้อมรถ หรือทิ้งรถไว้ที่อู่
    const res = await UI.modal({
      title: dep ? `${icon('navigation')} ออกเดินทาง` : `${icon('home')} ถึงโรงเรียนแล้ว`,
      body: `<div class="stack">
        <div class="note-box navy">${icon(kindIcon(v.kind))}<div><b>${esc(v.name)} · ${esc(v.plate)}</b><br>${esc(S.destName(r))} · ${fmt.range(r.startAt, r.endAt)}</div></div>
        ${dep && S.docWarn(v.id) ? `<div class="note-box red">${icon('alert')}<div><b>เอกสารรถคันนี้หมดอายุ:</b> ${esc(S.docWarn(v.id))}<br>ยังออกได้ · ระบบแจ้งแอดมินอัตโนมัติ</div></div>` : ''}
        ${dep ? `<div class="chk-box"><div class="chk-head"><b>${icon('shield')} ตรวจสภาพรถก่อนออกเดินทาง</b>${admin ? '<span class="hint">แอดมินบันทึกแทน — ข้ามได้</span>' : ''}</div>
          <button type="button" class="btn btn-ok chk-all" id="chkAll">${icon('checkCircle')} รถปกติทุกข้อ</button>
          ${CHECKS.map((c, k) => `<label class="chk-item"><input type="checkbox" data-chk="${k}"><span>${c}</span></label>`).join('')}
          <div class="field" style="margin-top:8px"><label>พบปัญหา <span class="hint">(ถ้ามี — แจ้งแอดมินอัตโนมัติ)</span></label><input id="chkNote" placeholder="เช่น ไฟเลี้ยวขวาไม่ติด"></div></div>` : ''}
        ${forgot ? `<div class="note-box warn-y">${icon('clock')}<div><b>ลืมกดออก</b> — ระบบใช้เวลาออก ${fmt.time(r.startAt)} ให้</div></div>` : ''}
        ${early ? `<div class="note-box">${icon('info')}<div>กลับก่อนกำหนด — ระบบบันทึกว่า <b>เสร็จก่อนเวลา</b> ให้</div></div>` : ''}
        ${svc ? `<div class="sv-leave"><label><input type="radio" name="svLeave" value="0" checked><span>${icon('home')} <b>รถกลับมาด้วย</b></span></label><label><input type="radio" name="svLeave" value="1"><span>${icon('wrench')} <b>ทิ้งรถไว้ที่อู่</b><small>ซ่อมหลายวัน · กลับมาด้วยวิธีอื่น</small></span></label></div>
          <div class="field" id="svExp" hidden><label>คาดว่าจะได้รถคืน <span class="hint">(ไม่บังคับ · ระหว่างนี้รถคันนี้จองไม่ได้)</span></label><input id="svBack" type="date" min="${fmt.localDate(new Date())}"></div>` : ''}
        <div class="odo-box">${needS ? `<div class="field"><label>${icon('gauge')} เลขไมล์ตอนออก (กม.)${opt}</label><input id="odoS" type="number" inputmode="numeric" min="0" placeholder="${odoPh(a.vehicleId)}"></div>` : ''}
          <div class="field"><label>${icon('gauge')} <span id="odoLbl">เลขไมล์${dep ? 'ตอนออก' : 'ตอนกลับ'}</span> (กม.)${opt}</label><input id="odoIn" type="number" inputmode="numeric" min="0" value="${def}" placeholder="${dep ? odoPh(a.vehicleId) : 'ดูจากหน้าปัดรถ'}"></div>
          ${!dep && a.odoStart != null ? `<p class="hint">ตอนออก ${fmt.num(a.odoStart)} กม.</p>` : ''}</div>
        <details class="at-more"><summary>${icon('clock')} ลืมกด / ไม่มีเน็ต? แก้เป็นเวลาจริง</summary><div class="field"><label>เวลา${dep ? 'ออก' : 'กลับถึง'} <span class="hint">ย้อนหลังได้ไม่เกิน 24 ชม. · ระบบบันทึกว่า "ลืมกด" ให้เอง</span></label><input id="atIn" type="datetime-local" value="${fmt.local(new Date())}" min="${fmt.local(new Date(Date.now() - 24 * 36e5))}" max="${fmt.local(new Date(Date.now() + 5 * 6e4))}"></div></details>
      </div>`,
      onOpen(el) {
        // ตรวจรถ: ปุ่มเดียวติ๊กครบทุกข้อ
        if (svc) el.addEventListener('change', e => { if (e.target.name !== 'svLeave') return; const lv = e.target.value === '1'; el.querySelector('#svExp').hidden = !lv; el.querySelector('#odoLbl').textContent = lv ? 'เลขไมล์ตอนถึงอู่' : 'เลขไมล์ตอนกลับ'; });
        const ca = el.querySelector('#chkAll'); if (ca) ca.addEventListener('click', () => { el.querySelectorAll('[data-chk]').forEach(x => { x.checked = true; }); ca.classList.add('done'); ca.innerHTML = `${icon('check')} ตรวจครบแล้ว`; });
      },
      actions: [{ label: 'ยกเลิก', value: null }, { label: dep ? 'ออกเดินทาง' : 'ถึงโรงเรียนแล้ว', kind: dep ? 'btn-primary' : 'btn-ok', icon: 'check', onClick: async el => {
        let check = null, note = '';
        if (dep) {
          const miss = [...el.querySelectorAll('[data-chk]')].filter(x => !x.checked).map(x => CHECKS[+x.dataset.chk]);
          const cn = el.querySelector('#chkNote').value.trim();
          if (miss.length && !cn && !admin) { UI.toast(`ยังไม่ได้ติ๊ก ${miss.length} ข้อ — ติ๊กให้ครบ หรือระบุปัญหาที่พบ`, 'error'); return false; }
          check = { ok: !miss.length && !cn, miss, note: cn, skipped: admin && miss.length === CHECKS.length && !cn };
        }
        if (early) note = 'เสร็จภารกิจก่อนเวลา';   // ระบบระบุให้ ไม่ต้องพิมพ์
        const oS = needS ? el.querySelector('#odoS').value : (dep ? el.querySelector('#odoIn').value : a.odoStart), oE = dep ? null : el.querySelector('#odoIn').value;
        if (!(await odoCheck({ start: oS, end: oE, last: dep || needS ? lastOdo(a.vehicleId) : null, needStart: dep || needS, needEnd: !dep, admin }))) return false;
        const late = '';   // ใส่เวลาย้อนหลังเกิน 15 นาที → ระบบบันทึกว่า "ลืมกด" ให้เอง
        const leave = svc && (el.querySelector('[name=svLeave]:checked') || {}).value === '1' ? { expectBack: el.querySelector('#svBack').value } : null;
        el._leave = !!leave;
        await S.tripStatus(r.id, idx, status, { odo: el.querySelector('#odoIn').value, odoStart: needS ? el.querySelector('#odoS').value : null, at: el.querySelector('#atIn').value, check, note, override, late, leave });
        return el._leave ? 'leave' : true;
      } }]
    });
    if (res) UI.toast((S.offline() ? 'ไม่มีเน็ต — บันทึกไว้ในเครื่องแล้ว จะส่งเองเมื่อมีสัญญาณ · ' : '') + (dep ? 'บันทึกออกเดินทางแล้ว เดินทางปลอดภัยนะครับ' : res === 'leave' ? 'บันทึกแล้ว ✓ รถอยู่ที่อู่ — ได้รถคืนแล้วกด "รับรถกลับแล้ว" ที่หน้าแรก' : 'บันทึกแล้ว ✓ ถึงโรงเรียน'));
  };

  function myJobs(driverId) {
    const out = [];
    S.db.requests.forEach(r => (r.assignments || []).forEach((a, i) => { if (!r.garbage && a.driverId === driverId && ['approved', 'ontrip', 'returned', 'closed'].includes(r.status)) out.push({ r, a, i }); }));
    return out.sort((x, y) => x.r.startAt.localeCompare(y.r.startAt));
  }
  function jobCard(j, { detail = false } = {}) {
    const { r, a, i } = j, v = S.vehicle(a.vehicleId) || {};
    const mine = (r.expenses || []).filter(e => e.vehicleId === a.vehicleId);
    const others = r.assignments.filter((x, k) => k !== i);
    // ใช้รถร่วมกัน: คำขออื่นที่นั่งรถคันนี้ไปด้วย · เวลานัดรวม + ลำดับการส่ง (แอดมินนัดไว้)
    const rs = S.ridersOf(r).filter(x => !x.ride.vehicleId || x.ride.vehicleId === a.vehicleId), pl = rs.length ? S.ridePlan(r) : null;
    const ord = pl ? pl.order.filter(x => x.id === r.id || rs.includes(x)) : [r];
    return `<article class="job">
      <div class="job-top"><div><b class="num">${fmt.time(pl ? pl.departAt : r.startAt)}</b> <span class="muted">${UI.sameDay(r.startAt, new Date()) ? 'วันนี้' : fmt.dateLong(r.startAt)}</span></div><span class="pill tone-${a.status === 'ontrip' ? 'live pulse' : a.status === 'returned' ? 'done' : 'ok'}">${S.ASSIGN[a.status]}</span></div>
      <div class="job-body">
        <h3>${esc(S.destName(r))}</h3>
        <p class="muted" style="font-size:.9rem">${esc(r.purpose)}</p>
        ${(() => {
          // ข้อมูลแบบกระชับ: แถวละบรรทัด (หัวข้อซ้าย · ข้อมูลขวา) · งานที่คนขับเปิดเอง (ฉุกเฉิน/ซื้อของ) ไม่แสดงผู้ขอ
          const ph = r.contactPhone || r.requester.phone, tel = p => `<a class="link" href="tel:${esc(String(p).replace(/[^0-9+]/g, ''))}">${esc(p)}</a>`;
          const own = r.medical || r.supply || r.garbage || r.service, m = r.medical || {};
          const row = (k, val, cls = '') => `<div class="jx-r ${cls}"><small>${k}</small><div>${val}</div></div>`;
          // ปลายทางรวมในแผนที่ เรียงตามลำดับการส่ง
          const D = []; ord.forEach(x => (x.destinations || []).forEach(d => { if (!d.name || !D.some(y => y.name === d.name)) D.push(d); }));
          return `<div class="jx">
            ${row('รถ', `<b>${esc(v.name || '-')}</b>${v.plate ? ` · ${esc(v.plate)}` : ''}`)}
            ${row('เวลา', pl ? `<b>${fmt.range(pl.departAt, pl.backAt)}</b><small class="jx-sub">เวลานัดรวมคณะที่ใช้รถร่วม${pl.set ? '' : ' (ตามเวลาออกเร็วสุด/กลับช้าสุด)'}</small>` : fmt.range(r.startAt, r.endAt))}
            ${r.group ? row('ชุดงาน', `<b>${esc(C.groupLabel(r))}</b> · ${S.groupOf(r).filter(x => x.id !== r.id).map(x => `${esc(x.group.label)} ${fmt.dayMonth(x.startAt)} ${fmt.time(x.startAt)}`).join(' · ')}`, 'jx-grp') : ''}
            ${r.medical ? row('ผู้ป่วย', `${m.patients || '-'} คน`) + row('ผู้ดูแล', `${esc((m.carer || {}).name || '-')}${(m.carer || {}).phone ? ' · ' + tel(m.carer.phone) : ''}`) : ''}
            ${r.supply ? row('งาน', `<b>${esc(S.supplyLabel(r))}</b>${r.supply.items ? ' · ' + esc(r.supply.items) : ''}`) + (r.supply.dueDate ? (() => { const st = S.loanState(r); return row('กำหนดคืน', `${fmt.dayMonth(UI.dayOf(r.supply.dueDate))}${st && st.done ? ' · คืนแล้ว' : st && st.overdue ? ' · <b style="color:var(--bad)">เลยกำหนด</b>' : ''}`); })() : '') + ((r.supply.loanIds || []).length ? row('คืนตาม', r.supply.loanIds.join(', ')) : '') + (r.supply.dept ? row('ให้', esc(r.supply.dept)) : '') : ''}
            ${r.service ? row('ไปทำ', `<b>${esc(S.serviceLabel(r.service))}</b>${r.note ? ' · ' + esc(r.note) : ''}`) + (r.service.atShop ? row('รถ', r.service.backAt ? `ทิ้งไว้ที่อู่ ${fmt.dayMonth(r.service.leftAt)} · รับกลับ ${fmt.dayMonth(r.service.backAt)} โดย ${esc(r.service.backByName || '')}` : `<b>อยู่ที่อู่</b> ตั้งแต่ ${fmt.dayMonth(r.service.leftAt)}`, 'jx-note') : '') : ''}
            ${own ? '' : row('ขึ้นรถ', `${esc(r.pickup || '-')} · ${S.paxText(r)}`) + row('ผู้ขอ', `${esc(r.requester.name)}${ph ? ' · ' + tel(ph) : ''}`)}
            ${rs.length ? row('ลำดับส่ง', `<small class="jx-sub">${ord.length} คณะ ใช้รถร่วมกัน · ส่งตามลำดับ</small>` + ord.map((x, k) => { const p = x.contactPhone || x.requester.phone; return `<div class="jx-stop"><b>${k + 1}. ${esc(S.destName(x))}</b><small class="jx-sub">${esc(x.requester.name)}${p ? ' · ' + tel(p) : ''} · ${S.paxText(x)} · ขึ้นรถ ${esc(x.pickup || '-')} · ขอกลับ ${fmt.time(x.endAt)} น.${x.id === r.id ? ' · เที่ยวหลัก' : ''}</small></div>`; }).join(''), 'jx-ride') : ''}
            ${r.waitMode ? row('ระหว่างรอ', `<b>${esc(S.WAIT_MODES[r.waitMode])}</b>${r.waitMode === 'call' && ph ? ` · ผู้ขอจะโทรเรียก` : ''}`, 'wait-' + r.waitMode) : ''}
            ${a.note ? row('แอดมินฝาก', esc(a.note), 'jx-note') : ''}
            ${S.tripTag(r) ? row('ลักษณะ', `${S.tripTag(r).text}${S.tripType(r) === 'daily' ? ` · ออก ${fmt.time(r.startAt)} กลับ ${fmt.time(r.endAt)} น. ทุกวัน` : ''}${r.lodging ? ' · ที่พัก ' + esc(r.lodging) : ''}`) : ''}
            ${others.length ? row('รถคันอื่น', others.map(o => `${esc(C.vName(o.vehicleId))} · ${esc(C.dName(o.driverId))}`).join('<br>')) : ''}
            ${a.odoStart != null || a.odoEnd != null ? row('เลขไมล์', `${a.odoStart != null ? fmt.num(a.odoStart) : '—'} → ${a.odoEnd != null ? fmt.num(a.odoEnd) : '—'}${a.odoStart != null && a.odoEnd != null ? ` <b>(${fmt.num(a.odoEnd - a.odoStart)} กม.)</b>` : ''}`) : ''}
            ${mine.length ? row('ค่าใช้จ่าย', mine.map(e => `${esc(Pages._expTitle(e))} ${fmt.money(e.amount)} บ.${e.liters ? ` (${e.liters} ล.)` : ''}`).join('<br>')) : ''}
          </div>
          ${D.length ? `<div class="jx-dest">${D.map((d, k) => `<a class="gm-dest" href="${C.gmapPlace(d)}" target="_blank" rel="noopener">${icon('pin')}<span><b>${D.length > 1 ? `${k + 1}. ` : ''}${esc(d.name)}</b>${d.address || d.province ? `<small>${esc(d.address || d.province)}</small>` : ''}</span>${icon('arrowUR')}</a>`).join('')}
            <a class="btn btn-ghost btn-sm gm-nav" href="${C.gmapRoute(D)}" target="_blank" rel="noopener">${icon('navigation')} นำทางด้วย Google Maps${D.length > 1 ? ` (${D.length} จุด)` : ''}${r.totalKm ? ` · ประมาณ ${fmt.num(r.totalKm, 0)} กม.` : ''}</a></div>` : ''}`;
        })()}
      </div>
      <div class="job-acts">
        ${a.status === 'assigned' ? departBtn(r, i) : ''}
        ${a.status === 'assigned' && Date.now() >= new Date(r.startAt).getTime() + 36e5 ? `<button class="btn btn-ghost full" data-go="returned" data-r="${r.id}" data-i="${i}">${icon('home')} ลืมกดออก · ถึงโรงเรียนแล้ว</button>` : ''}
        ${a.check && !a.check.ok && !a.check.skipped ? `<div class="note-box warn-y full">${icon('alert')}<div><b>แจ้งปัญหาก่อนออกเดินทาง:</b> ${esc([...(a.check.miss || []), a.check.note].filter(Boolean).join(' · '))}</div></div>` : ''}
        ${a.status === 'ontrip' ? `<button class="btn btn-ok full" data-go="returned" data-r="${r.id}" data-i="${i}">${icon('home')} ถึงโรงเรียนแล้ว</button>` : ''}
        ${a.status !== 'assigned' ? `<button class="btn btn-gold" data-fuel data-r="${r.id}" data-v="${a.vehicleId}">${icon('fuel')} ${mine.length ? `ค่าใช้จ่าย (${mine.length} รายการ) · ดู/เพิ่ม` : 'บันทึกค่าใช้จ่าย'}</button><button class="btn btn-ghost" data-odo data-r="${r.id}" data-i="${i}">${icon('gauge')} แก้เลขไมล์</button>` : ''}
        ${!detail ? `<a class="btn btn-ghost full" href="#/driver/${r.id}/${i}">${icon('info')} ดูรายละเอียดงาน</a>` : ''}
      </div>
    </article>`;
  }
  // คลิกในหน้าคนขับ (ใช้ทั้งหน้าหลักและการ์ดรายละเอียดที่เด้งขึ้น)
  async function onJobClick(e) {
      const nx = e.target.closest('[data-noexp]'); if (nx) { noExpAdd(nx.dataset.noexp.split(',')); UI.toast(nx.classList.contains('ok') ? 'รับทราบ — บันทึกครบแล้ว' : 'รับทราบ — ไม่มีค่าใช้จ่าย'); App.render(); return; }
      const pp = e.target.closest('[data-pop]'); if (pp) { e.preventDefault(); const r = S.request(pp.dataset.pop); if (r) jobPopup(r, +pp.dataset.i); return; }
      const em = e.target.closest('[data-emgo]'); if (em) { const r = await Pages._medicalModal(em.dataset.drv ? { admin: true, driverId: em.dataset.drv } : {}); if (r) App.render(); return; }
      const svg = e.target.closest('[data-svgo]'); if (svg) { const r = await Pages._serviceModal(svg.dataset.drv ? { admin: true, driverId: svg.dataset.drv } : {}); if (r) App.render(); return; }
      const pk = e.target.closest('[data-pickup]'); if (pk) { await pickupAction(pk.dataset.pickup); App.render(); return; }
      const sp = e.target.closest('[data-spgo]'); if (sp) { const k = { kind: sp.dataset.kind || 'buy', loanId: sp.dataset.loan || '' }; const r = await Pages._supplyModal(sp.dataset.drv ? { admin: true, driverId: sp.dataset.drv, ...k } : k); if (r) App.render(); return; }
      const gb = e.target.closest('[data-gb]'); if (gb) { await garbageAction(gb.dataset.gb, gb); App.render(); return; }
      const fz = e.target.closest('[data-fs]'); if (fz) { try { localStorage.setItem('vb-fs', fz.dataset.fs); } catch (er) { /* ข้าม */ } fsApply(); App.render(); return; }
      const g = e.target.closest('[data-go]');
      if (g) { const r = S.request(g.dataset.r); return Pages._tripAction(r, +g.dataset.i, g.dataset.go); }
      const f = e.target.closest('[data-fuel]');
      if (f) { const r = S.request(f.dataset.r); return Pages._expenseModal(r, f.dataset.v); }
      const o = e.target.closest('[data-odo]');
      if (o) {
        const r = S.request(o.dataset.r), i = +o.dataset.i, a = r.assignments[i];
        UI.modal({ title: `${icon('gauge')} เลขไมล์`, body: `<div class="grid2"><div class="field"><label>ตอนออก</label><input id="o1" type="number" inputmode="numeric" value="${a.odoStart ?? ''}"></div><div class="field"><label>ตอนกลับ</label><input id="o2" type="number" inputmode="numeric" value="${a.odoEnd ?? ''}"></div></div>`,
          actions: [{ label: 'ยกเลิก', value: null }, { label: 'บันทึก', kind: 'btn-primary', onClick: async el => { await S.setOdo(r.id, i, { odoStart: el.querySelector('#o1').value, odoEnd: el.querySelector('#o2').value }); UI.toast('บันทึกเลขไมล์แล้ว'); return true; } }] });
      }
  }
  function bindJobs(root) { root.addEventListener('click', onJobClick); }
  // รายละเอียดงานแบบการ์ดเด้งขึ้น (ไม่ต้องเปลี่ยนหน้า) · กดปุ่มทำงานในการ์ด → ปิดการ์ดก่อนแล้วทำต่อ
  function jobPopup(r, i) {
    const a = r.assignments[i]; if (!a) return;
    UI.modal({ title: `${icon('info')} รายละเอียดงาน`, size: 'lg', body: `<div class="job-pop">${jobCard({ r, a, i }, { detail: true })}</div>`,
      onOpen(el, close) { el.addEventListener('click', e => { if (e.target.closest('[data-go],[data-fuel],[data-odo]')) close(null); onJobClick(e); }); } });
  }

  // ───────── ปฏิทินงานคนขับ ─────────
  const dStart = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const dEnd = d => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; };
  const jobsOn = (jobs, day) => jobs.filter(j => new Date(j.r.startAt) <= dEnd(day) && new Date(j.r.endAt) >= dStart(day));
  const addD = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const weekOf = d => { const x = dStart(d); x.setDate(x.getDate() - x.getDay()); return x; };
  // สรุปย่อของวัน: จำนวนงาน + เวลาออกงานแรก (งานค้างคืนที่ต่อจากวันก่อน แสดงว่า "ต่อเนื่อง")
  function daySummary(list, day) {
    const starts = list.filter(j => UI.sameDay(j.r.startAt, day)).sort((a, b) => a.r.startAt.localeCompare(b.r.startAt));
    return { n: list.length, first: starts[0] ? fmt.time(starts[0].r.startAt) : '', cont: list.some(j => !UI.sameDay(j.r.startAt, day)), live: list.some(j => j.a.status === 'ontrip') };
  }
  Pages._driverJobs = myJobs; Pages._jobsOn = jobsOn; Pages._daySummary = daySummary;
  function driverCalendar(jobs, { view, sel, link }) {
    const step = k => view === 'month' ? new Date(sel.getFullYear(), sel.getMonth() + k, 1) : addD(sel, view === 'week' ? 7 * k : k);
    const title = view === 'month' ? sel.toLocaleDateString('th-TH', { month: 'long', year: 'numeric' }) : view === 'week' ? `${fmt.dayMonth(weekOf(sel))} – ${fmt.date(addD(weekOf(sel), 6))}` : `${relDay(sel) ? relDay(sel) + ' · ' : ''}${dShort(sel)}`;
    // "วันนี้" = มุมมองรายวัน (กดได้เสมอ แม้กำลังดูวันนี้อยู่)
    const head = `<div class="dcal-head">
      <div class="dcal-nav"><a class="icon-btn sm" href="${link({ date: fmt.localDate(step(-1)) })}" aria-label="ก่อนหน้า">${icon('chevL')}</a>
        <b>${title}</b>
        <a class="icon-btn sm" href="${link({ date: fmt.localDate(step(1)) })}" aria-label="ถัดไป">${icon('chevR')}</a></div>
      <div class="seg"><a href="${link({ view: 'week' })}"><button class="${view === 'week' ? 'on' : ''}" tabindex="-1">สัปดาห์</button></a><a href="${link({ view: 'month' })}"><button class="${view === 'month' ? 'on' : ''}" tabindex="-1">เดือน</button></a></div></div>`;
    let grid = '';
    if (view === 'day') grid = '';
    else if (view === 'month') {
      const first = new Date(sel.getFullYear(), sel.getMonth(), 1), start = addD(first, -first.getDay());
      const cells = Array.from({ length: 42 }, (_, i) => addD(start, i));
      const rows = cells[35].getMonth() !== sel.getMonth() ? cells.slice(0, 35) : cells;
      grid = `<div class="cal dcal"><div class="cal-head">${['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'].map(d => `<div>${d}</div>`).join('')}</div><div class="cal-grid">${rows.map(d => {
        const s = daySummary(jobsOn(jobs, d), d);
        return `<a class="cal-day ${d.getMonth() !== sel.getMonth() ? 'out' : ''} ${UI.sameDay(d, new Date()) ? 'today' : ''} ${UI.sameDay(d, sel) ? 'sel' : ''} ${s.n ? 'has' : ''}" href="${link({ date: fmt.localDate(d) })}"><span class="d">${d.getDate()}</span>
          ${s.n ? `<span class="dj ${s.live ? 'live' : ''}"><b>${s.n}</b><em>งาน</em></span>` : ''}</a>`;
      }).join('')}</div></div>`;
    } else {
      const ws = weekOf(sel);
      grid = `<div class="week">${Array.from({ length: 7 }, (_, i) => addD(ws, i)).map(d => { const list = jobsOn(jobs, d); return `<a class="wk-col ${UI.sameDay(d, new Date()) ? 'today' : ''}" href="${link({ date: fmt.localDate(d) })}" style="display:block"><h4>${d.toLocaleDateString('th-TH', { weekday: 'short' })}<b>${d.getDate()}</b></h4>${list.map(j => `<span class="wk-ev s-${j.r.status}"><b>${UI.sameDay(j.r.startAt, d) ? fmt.time(j.r.startAt) : 'ต่อเนื่อง'} ${esc(S.destName(j.r))}</b>${esc(C.vName(j.a.vehicleId))} · ${S.ASSIGN[j.a.status]}</span>`).join('') || '<p class="hint" style="margin-top:10px">ว่าง</p>'}</a>`; }).join('')}</div>`;
    }
    const today = jobsOn(jobs, sel);
    return head + grid + `<h3 style="margin:26px 4px 12px;display:flex;gap:8px;align-items:center;color:var(--navy)">${icon('calendar')} ${fmt.dateLong(sel)} <span class="pill tone-ok">${today.length} งาน</span></h3>
      ${today.map(j => jobCard(j)).join('') || `<div class="card">${UI.empty('วันนี้ไม่มีงาน', 'checkCircle')}</div>`}`;
  }

  function rangeOf(mode, ref) {
    if (mode === 'day') return [dStart(ref), addD(dStart(ref), 1)];
    if (mode === 'week') { const s = weekOf(ref); return [s, addD(s, 7)]; }
    return [new Date(ref.getFullYear(), ref.getMonth(), 1), new Date(ref.getFullYear(), ref.getMonth() + 1, 1)];
  }
  const inRange = (j, [a, b]) => new Date(j.r.startAt) < b && new Date(j.r.endAt) > a;
  const relDay = d => { const n = Math.round((dStart(d) - dStart(new Date())) / 864e5); return n === 0 ? 'วันนี้' : n === 1 ? 'พรุ่งนี้' : n === -1 ? 'เมื่อวาน' : ''; };
  const dShort = d => new Date(d).toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short' });
  const nDays = r => Math.round((dStart(r.endAt) - dStart(r.startAt)) / 864e5) + 1;
  const isDone = j => j.a.status === 'returned' || j.r.status === 'closed';
  const tone = j => j.a.status === 'ontrip' ? 'live' : isDone(j) ? 'done' : 'ok';
  const TONE_C = { live: 'var(--dh-live)', ok: 'var(--dh-ok)', done: 'var(--dh-done)' };
  const jobHref = j => `#/driver/${j.r.id}/${j.i}`;
  // แถวงาน 1 รายการ: ช่องซ้าย = เวลาออก–กลับ (ช่องเดียว) · กลาง = สถานที่ + ไปกี่วัน · ขวา = สถานะ
  function dhRow(j, from) {
    const { r, a } = j, s = new Date(r.startAt), e = new Date(r.endAt), multi = nDays(r) > 1, cont = s < from, t = S.tripType(r);
    const time = cont ? `<b>ต่อ</b><em>ถึง ${multi ? fmt.dayMonth(e) : fmt.time(e)}</em>`
      : `<b>${fmt.time(s).replace(' น.', '')}</b><em>${multi ? `ถึง ${fmt.dayMonth(e)}` : `ถึง ${fmt.time(e).replace(' น.', '')}`}</em>`;
    const kind = t === 'overnight' ? 'ค้างคืน' : t === 'daily' ? 'ไป-กลับทุกวัน' : t === 'oneway' ? (r.onewayDir === 'pick' ? 'ไปรับ' : r.onewayDir === 'drop' ? 'ไปส่ง' : 'ไปส่ง/ไปรับ') : '';
    return `<a class="dh-row ${tone(j)}" style="--c:${TONE_C[tone(j)]}" href="${jobHref(j)}" data-pop="${r.id}" data-i="${j.i}">
      <span class="dh-t num">${time}</span>
      <span class="dh-m"><b>${esc(S.destName(r))}</b><small>${r.group ? `<em class="grp-pill">${esc(C.groupLabel(r))}</em>` : multi ? `${nDays(r)} วัน · ${fmt.dayMonth(s)} – ${fmt.dayMonth(e)}` : 'ไป-กลับวันเดียว'}${kind && t !== 'day' && !r.group ? ` · ${kind}` : ''}</small><small>${icon(kindIcon((S.vehicle(a.vehicleId) || {}).kind))} ${esc(C.vName(a.vehicleId))}</small>${r.waitMode ? `<small class="wait-tag ${r.waitMode}">${esc(S.WAIT_MODES[r.waitMode])}</small>` : ''}</span>
      <span class="dh-s"><span class="pill tone-${tone(j) === 'live' ? 'live pulse' : tone(j)}">${S.ASSIGN[a.status]}</span>${icon('chevR')}</span></a>`;
  }
  // ───────── หน้าแรกคนขับ (จอเดียว · ผู้สูงอายุใช้ง่าย): งานที่ต้องทำตอนนี้ + ปุ่มคู่ฉุกเฉิน/ซื้อของ + แถวงานวันนี้ ─────────
  // gb = คนขับรถขนขยะ: แสดงเฉพาะงานซ่อม/ดูแลรถที่กำลังทำ · ปุ่มซ่อม · รถที่อยู่ที่อู่ · ค่าใช้จ่ายย้อนหลัง (หน้ารอบขยะอยู่ด้านบนแล้ว)
  function homeList(d, jobs, adminView, calLink, gb = false) {
    const now = new Date(), t0 = dStart(now), t1 = addD(t0, 1);
    const live = jobs.find(j => j.a.status === 'ontrip');
    const next = live || jobs.find(j => j.a.status === 'assigned' && new Date(j.r.endAt) >= now);
    const late = jobs.filter(j => j.a.status === 'assigned' && new Date(j.r.startAt) < t0 && j !== next);
    const noneSet = noExpSaved();   // งานที่คนขับกด "ไม่มีค่าใช้จ่าย" แล้ว (จำในเครื่อง)
    const nExp = j => (j.r.expenses || []).filter(e => e.vehicleId === j.a.vehicleId).length;
    const noExp = jobs.filter(j => isDone(j) && !j.r.supply && !(j.r.service && j.r.service.atShop && !j.r.service.backAt) && !noneSet.has(`${j.r.id}|${j.a.vehicleId}`) && (nExp(j) ? now - new Date(j.a.returnedAt || j.r.endAt) < 2 * 864e5 : now - new Date(j.a.returnedAt || j.r.endAt) < 30 * 864e5)).slice(-5).reverse();
    const noExpEmpty = noExp.filter(j => !nExp(j));
    const today = jobs.filter(j => j !== next && !isDone(j) && inRange(j, [t0, t1]));   // งานที่เสร็จแล้วดูในปฏิทิน
    const tmrN = jobs.filter(j => inRange(j, [t1, addD(t1, 1)]) && !isDone(j)).length;
    const wkN = jobs.filter(j => inRange(j, rangeOf('week', now)) && !isDone(j)).length;
    const card = next ? (() => {
      const r = next.r, multi = nDays(r) > 1, onTrip = next.a.status === 'ontrip', soon = !onTrip && UI.sameDay(r.startAt, now);
      const nav = (onTrip || soon) && C.gmapRoute(r.destinations);
      const own = r.medical || r.supply || r.garbage || r.service, ph = !own && (r.contactPhone || r.requester.phone);
      // สรุปเท่าที่คนขับต้องรู้: ขึ้นรถที่ไหน กี่คน (งานฉุกเฉิน = ผู้ป่วยกี่คน)
      const brief = r.service ? `${icon('wrench')} ${esc(S.serviceLabel(r.service))}${r.note ? ' · ' + esc(r.note) : ''}` : r.medical ? `ผู้ป่วย ${r.medical.patients || '-'} คน · ผู้ดูแล ${esc((r.medical.carer || {}).name || '-')}` : r.supply ? [S.supplyKind(r) !== 'buy' ? `${esc(S.supplyLabel(r))}${r.supply.items ? ': ' + esc(r.supply.items) : ''}` : '', r.supply.dept ? `ให้${esc(r.supply.dept)}` : ''].filter(Boolean).join(' · ') : `${icon('pin')} ขึ้นรถ ${esc(r.pickup || '-')} · ${S.paxText(r)}`;
      return `<div class="dh-next dh-next2 ${onTrip ? 'live' : ''}">
        <a class="dh-next-main" href="${jobHref(next)}" data-pop="${r.id}" data-i="${next.i}"><small>${onTrip ? '● กำลังเดินทางอยู่' : 'งานถัดไป · ' + (relDay(r.startAt) || dShort(r.startAt))}${r.group ? ` · <b class="grp-pill on-dark">${esc(C.groupLabel(r))}</b>` : ''}</small><h3>${esc(S.destName(r))}</h3>
          <p class="dh-line">${fmt.time(r.startAt).replace(' น.', '')} – ${multi ? dShort(r.endAt) + ' ' : ''}${fmt.time(r.endAt)} · ${esc(C.vName(next.a.vehicleId))}</p>${brief ? `<p class="dh-brief">${brief}</p>` : ''}</a>
        ${onTrip ? `<button class="btn btn-ok" data-go="returned" data-r="${r.id}" data-i="${next.i}">${icon('home')} ถึงโรงเรียนแล้ว</button>` : departBtn(r, next.i, 'btn btn-gold')}
        ${onTrip ? (() => { const n = (r.expenses || []).filter(e => e.vehicleId === next.a.vehicleId).length; return `<button type="button" class="btn dh-xbtn" data-fuel data-r="${r.id}" data-v="${next.a.vehicleId}">${icon('fuel')} ${n ? `ค่าใช้จ่าย ${n} รายการ · เพิ่ม` : 'บันทึกค่าน้ำมัน / ทางด่วน'}</button>`; })() : ''}
        ${!onTrip && now - new Date(r.startAt) >= 36e5 ? `<button class="btn btn-ghost dh-forgot" data-go="returned" data-r="${r.id}" data-i="${next.i}">${icon('home')} ลืมกดออก · ถึงโรงเรียนแล้ว</button>` : ''}
        <div class="dh-sub">${ph ? `<a href="tel:${esc(String(ph).replace(/[^0-9+]/g, ''))}">${icon('phone')} โทร</a>` : ''}${nav ? `<a href="${nav}" target="_blank" rel="noopener">${icon('navigation')} นำทาง</a>` : ''}<a href="${jobHref(next)}" data-pop="${r.id}" data-i="${next.i}">${icon('info')} รายละเอียด</a></div>
      </div>`; })()
      : gb ? '' : `<div class="dh-free">${icon('checkCircle')}<b>ตอนนี้ไม่มีงานที่ต้องออก</b></div>`;
    const svBtn = `<button type="button" class="em-go sv-go" data-svgo ${adminView ? `data-drv="${d.id}"` : ''}>${icon('wrench')}<span><b>ซ่อม / ดูแลรถ</b>${adminView ? '<small>บันทึกแทน</small>' : ''}</span></button>`;
    const go = gbDrvOf(d) ? `<div class="go-pair">${svBtn}</div>` : `<div class="go-pair ${d.standby ? '' : 'three'}"><button type="button" class="em-go" data-emgo ${adminView ? `data-drv="${d.id}"` : ''}>${icon('alert')}<span><b>ออกงานฉุกเฉิน</b>${adminView ? '<small>บันทึกแทน</small>' : ''}</span></button>
      ${d.standby ? '' : `<button type="button" class="em-go sp-go" data-spgo ${adminView ? `data-drv="${d.id}"` : ''}>${icon('package')}<span><b>ซื้อ / รับ / ยืม-คืนของ</b>${adminView ? '<small>บันทึกแทน</small>' : ''}</span></button>`}${svBtn}</div>`;
    const duty = !gb && Pages._todayDuty && Pages._todayDuty(d.id);
    return `<div class="dh-home">
      ${card}
      ${go}
      ${shopCards()}${loanCards(adminView ? d.id : '')}
      ${duty ? `<div class="dh-duty">${icon('clock')} ${duty}</div>` : ''}
      ${late.length ? `<div class="dh-late">${icon('alert')}<div><b>ยังไม่ได้กดสถานะ ${late.length} งาน</b>${late.map(j => `<a href="${jobHref(j)}">${dShort(j.r.startAt)} · ${esc(S.destName(j.r))}</a>`).join('')}</div></div>` : ''}
      ${noExp.length ? `<div class="dh-late dh-exp">${icon('fuel')}<div><b>ค่าใช้จ่ายงานที่กลับแล้ว ${noExp.length} งาน</b><small>กดชื่องานเพื่อบันทึก/เพิ่ม · ไม่มีค่าใช้จ่าย กด "ไม่มี" · บันทึกครบแล้ว กด "ครบแล้ว"</small>${noExp.map(j => `<div class="nx-row"><button type="button" data-fuel data-r="${j.r.id}" data-v="${j.a.vehicleId}">${dShort(j.r.startAt)} · ${esc(S.destName(j.r))}${nExp(j) ? ` <em class="nx-has">${nExp(j)} รายการ · เพิ่ม</em>` : ''}</button><button type="button" class="nx-none ${nExp(j) ? 'ok' : ''}" data-noexp="${j.r.id}|${j.a.vehicleId}">${nExp(j) ? 'ครบแล้ว' : 'ไม่มี'}</button></div>`).join('')}${noExpEmpty.length > 1 ? `<button type="button" class="nx-all" data-noexp="${noExpEmpty.map(j => `${j.r.id}|${j.a.vehicleId}`).join(',')}">${icon('check')} ไม่มีค่าใช้จ่ายทั้งหมด</button>` : ''}</div></div>` : ''}
      ${today.length && !gb ? `<div class="dh-today"><h4>งานอื่นวันนี้ <small>${today.length} งาน</small></h4>${today.map(j => dhRow(j, t0)).join('')}</div>` : ''}
      ${gb ? '' : `<a class="dh-more" href="${calLink}"><span>${tmrN ? `พรุ่งนี้ ${tmrN} งาน · ` : 'พรุ่งนี้ไม่มีงาน · '}สัปดาห์นี้ ${wkN} งาน</span><b>ดูทั้งหมด ${icon('chevR')}</b></a>`}
    </div>`;
  }
  const gbDrvOf = d => (S.garbageVehicle() || {}).driverId === d.id;
  // "ไม่มีค่าใช้จ่าย": จำในเครื่องคนขับ (ไม่ต้องแก้ฐานข้อมูล) · เก็บล่าสุด 200 งาน
  const NX_KEY = 'vb-noexp';
  function noExpSaved() { try { return new Set(JSON.parse(localStorage.getItem(NX_KEY) || '[]')); } catch (e) { return new Set(); } }
  function noExpAdd(keys) { try { const s = [...noExpSaved(), ...keys]; localStorage.setItem(NX_KEY, JSON.stringify([...new Set(s)].slice(-200))); } catch (e) { /* ไม่จำก็ได้ */ } }
  // ขนาดตัวอักษรแบบย่อ (มุมขวาบน)
  const fsMini = () => `<div class="fs-bar fs-mini" role="group" aria-label="ขนาดตัวอักษร">${['ก', 'ก+', 'ก++'].map((l, k) => `<button type="button" class="${fsGet() === k ? 'on' : ''}" data-fs="${k}" aria-label="ตัวอักษรขนาด ${l}">${l}</button>`).join('')}</div>`;

  Pages.driverHome = ({ query }) => {
    const me = S.me;
    let d = S.driverOfUser(me);
    const adminView = S.isAdmin(me) && (!d || query.d);
    if (adminView) d = S.driver(query.d) || S.db.drivers[0];
    if (!d) return { html: `<div class="drv">${UI.empty('บัญชีนี้ยังไม่ได้ผูกกับรายชื่อพนักงานขับรถ กรุณาติดต่อแอดมิน', 'user')}</div>`, layout: 'driver' };
    const jobs = myJobs(d.id);
    const gbDrv = gbDrvOf(d);   // คนขับรถขนขยะ: ไม่มีแท็บค่าล่วงเวลา
    const tab = ['cal', ...(gbDrv ? [] : ['ot'])].includes(query.tab) ? query.tab : 'list';
    const view = query.view === 'month' ? 'month' : 'week';   // ค่าเริ่มต้น = สัปดาห์ (ไม่มีมุมมองวันนี้แล้ว)
    const sel = UI.dayOf(query.date);
    const link = o => '#/driver?' + new URLSearchParams({ ...(adminView ? { d: d.id } : {}), tab: 'cal', view, date: fmt.localDate(sel), ...o });
    const tabs = `<div class="seg dh-tabs" style="display:flex"><a href="#/driver${adminView ? `?d=${d.id}` : ''}" style="flex:1"><button class="${tab === 'list' ? 'on' : ''}" tabindex="-1" style="width:100%">${icon('list')} งานของฉัน</button></a><a href="${link({})}" style="flex:1"><button class="${tab === 'cal' ? 'on' : ''}" tabindex="-1" style="width:100%">${icon('calendar')} ปฏิทินงาน</button></a>${gbDrv ? '' : `<a href="#/driver?${new URLSearchParams({ ...(adminView ? { d: d.id } : {}), tab: 'ot' })}" style="flex:1"><button class="${tab === 'ot' ? 'on' : ''}" tabindex="-1" style="width:100%">${icon('coins')} ค่าล่วงเวลา</button></a>`}</div>`;
    return {
      layout: 'driver',
      html: `<div class="drv">
        ${adminView ? `<a class="btn btn-ghost btn-sm back-admin" href="#/admin">${icon('arrowL')} กลับระบบหลังบ้าน</a>
          <div class="note-box navy adm-pick" style="margin-bottom:14px">${icon('shield')}<div><span class="nw">มุมมองแอดมิน — เลือกคนขับ</span><div class="adm-pick-row"><select class="input" onchange="location.hash='#/driver?${tab === 'cal' ? 'tab=cal&' : ''}d='+this.value">${S.db.drivers.map(x => `<option value="${x.id}" ${x.id === d.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><a class="link nw" href="#/admin/roster">ตารางเวรรวมทุกคน</a></div></div></div>` : ''}
        <div class="dh-top">${d.photo ? `<span class="avatar gold ph">${UI.img(d.photo, d.name)}</span>` : UI.avatar(d.name, 'gold')}<div><b>สวัสดี ${esc(C.firstName(d.name))}</b><small>${dShort(new Date())}</small></div>${fsMini()}</div>
        ${(() => { const vids = S.db.vehicles.filter(v => v.driverId === d.id).map(v => v.id);
          const xs = [...S.renewItems(30, { vehicleIds: vids, driverIds: [] }), ...S.renewItems(60, { vehicleIds: [], driverIds: [d.id] })];
          return xs.map(x => `<div class="rn-drv rn-${x.days <= 7 ? 'red' : x.days <= 30 ? 'amb' : 'blu'}"><b>${x.kind === 'lic' ? 'ใบขับขี่ของคุณ' : esc(x.who) + ' · ' + x.label}${x.days < 0 ? ` หมดอายุแล้ว ${-x.days} วัน` : ` หมดอายุอีก ${x.days} วัน`}</b><small>ครบ ${fmt.date(x.exp)} · ${x.kind === 'lic' ? 'ต่อแล้วส่งรูปใบใหม่ให้แอดมิน' : 'แอดมินได้รับแจ้งแล้ว ไม่ต้องทำอะไร'}</small></div>`).join(''); })()}
        ${garbagePanel(d, adminView)}
        ${gbDrv ? homeList(d, jobs, adminView, '', true) + garbageHistory() : `${tabs}
        ${tab === 'ot' ? Pages._otDriver(d, query, adminView) : tab === 'cal' ? driverCalendar(jobs, { view, sel, link }) : homeList(d, jobs, adminView, link({ view: 'week', date: fmt.localDate(new Date()) }))}`}
      </div>`,
      patch: true,
      mount: bindJobs
    };
  };
  Pages.driverJob = ({ params }) => {
    const r = S.request(params.id), i = +params.idx;
    const a = r && r.assignments[i];
    if (!a) return { layout: 'driver', html: `<div class="drv">${UI.empty('ไม่พบงานนี้')}</div>` };
    const d = S.driver(a.driverId);
    if (!S.isAdmin(S.me) && !(d && d.email === S.me.email)) return { layout: 'driver', html: `<div class="drv">${UI.empty('ไม่ใช่งานของคุณ', 'lock')}</div>` };
    return {
      layout: 'driver',
      html: `<div class="drv"><div class="row between" style="margin-bottom:6px"><a class="crumb" href="#/driver${S.isAdmin(S.me) && !S.driverOfUser(S.me) ? `?d=${a.driverId}` : ''}">${icon('arrowL')} งานของฉัน</a>${S.isAdmin(S.me) ? `<a class="crumb" href="#/admin/requests/${r.id}">${icon('shield')} เปิดในหลังบ้าน</a>` : ''}</div>${jobCard({ r, a, i }, { detail: true })}
        ${S.isAdmin(S.me) ? `<div class="card" style="margin-top:14px"><div class="card-head"><h3>${icon('activity')} ความเคลื่อนไหว</h3></div>${C.history(r)}</div>` : ''}</div>`,
      patch: true,
      mount: bindJobs
    };
  };
})();
