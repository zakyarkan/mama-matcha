/* Kasir Mamamatcha — logika aplikasi */
/* ================= DATA ================= */
const K = {settings:'mm_settings', tx:'mm_tx', session:'mm_session', shifts:'mm_shifts', stock:'mm_stock', exp:'mm_exp'};
const DEFAULT_MENU = [
  ['Matcha OG',13000],['Strawberry Cream Matcha',16000],['Matcha Cookies',16000],['Choco Matcha',16000],
  ['Matcha Cloud',15000],['Honey Matcha',15000],['Coconut Matcha',15000],['Milk Tea',16000],
  ['Red Velvet Cloud',18000],['Taro Punch Matcha',18000],['Pistachio Matcha',18000],
  ['Pure Matcha',10000],['Chocolate',10000],['Strawberry',10000],['Taro',10000],['Red Velvet',10000]
];
const MENU_REV = 2; // naikkan setiap kali menu bawaan berubah
// Menu tambahan per revisi, disisipkan otomatis ke HP yang sudah terpasang
const MENU_UPDATES = {
  2: {after:'Pistachio Matcha', items:[['Pure Matcha',10000],['Chocolate',10000],['Strawberry',10000],['Taro',10000],['Red Velvet',10000]]}
};
// Versi aplikasi: tampil kecil di header supaya mudah cek HP sudah memakai versi terbaru
const APP_VERSION = 'V.1.1';
const METHODS = ['Tunai','QRIS','Transfer'];
// Daftar karyawan bawaan (bisa diubah owner di Dashboard Owner)
const DEFAULT_EMPLOYEES = ['Lanang','Radit','Gufron','Indah'];
// Nomor WA tujuan laporan untuk semua HP. Bisa ditimpa per HP lewat Pengaturan.
const DEFAULT_OWNER_WA = '088297788683';

function uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2,7); }
function load(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; }catch(e){ return d; } }
function save(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); return true; }catch(e){ toast('⚠️ Gagal menyimpan data! Memori HP mungkin penuh.'); return false; } }

function defaultSettings(){
  return {
    version:1, businessName:'Mamamatcha', pin:'2903', ownerWa:DEFAULT_OWNER_WA,
    outlets:['Outlet Parakan', 'Outlet Alun-alun'], deviceOutlet:'', employees:[...DEFAULT_EMPLOYEES],
    menu: DEFAULT_MENU.map(([name,price],i)=>({id:'m'+(i+1), name, price, active:true})),
    menuUpdatedAt: Date.now(), menuRev: MENU_REV,
    notes:[]
  };
}
let S = load(K.settings, null) || defaultSettings();
let TX = load(K.tx, []);
let SESSION = load(K.session, {employee:'', shiftStart: Date.now()});
let SHIFTS = load(K.shifts, []);
if(!load(K.settings,null)) save(K.settings, S);
applyMenuUpdates();
function applyMenuUpdates(){
  let rev=S.menuRev||1, changed=false;
  while(rev<MENU_REV){
    rev++;
    const u=MENU_UPDATES[rev]; if(!u) continue;
    const has=n=>S.menu.some(m=>m.name.trim().toLowerCase()===n.toLowerCase());
    let at=S.menu.findIndex(m=>m.name.trim().toLowerCase()===u.after.toLowerCase());
    at = at<0 ? S.menu.length : at+1;
    u.items.forEach(([name,price])=>{
      if(has(name)) return;
      S.menu.splice(at++, 0, {id:'m'+uid(), name, price, active:true});
      changed=true;
    });
  }
  S.menuRev=MENU_REV;
  if(changed) S.menuUpdatedAt=Date.now();
  save(K.settings,S);
}
if(S.menu.some(m=>m.img)){ S.menu.forEach(m=>delete m.img); save(K.settings,S); }

/* ================= STOK BAHAN (data) ================= */
// auto:true  -> berkurang otomatis setiap penjualan (lewat resep)
// auto:false -> ditanya "habis berapa" saat tutup shift
const STOCK_ITEMS = [
  {id:'cup',        name:'Cup',               unit:'pcs',     auto:true,  low:20},
  {id:'matcha',     name:'Bubuk matcha',      unit:'pcs',     auto:true,  low:5},
  {id:'strawberry', name:'Bubuk strawberry',  unit:'pcs',     auto:true,  low:3},
  {id:'taro',       name:'Bubuk taro',        unit:'pcs',     auto:true,  low:3},
  {id:'chocolate',  name:'Bubuk chocolate',   unit:'pcs',     auto:true,  low:3},
  {id:'redvelvet',  name:'Bubuk red velvet',  unit:'pcs',     auto:true,  low:3},
  {id:'uht',        name:'Susu UHT',          unit:'bungkus', auto:false, low:2},
  {id:'skm',        name:'Susu kental manis', unit:'kaleng',  auto:false, low:2}
];
const POWDERS = ['matcha','strawberry','taro','chocolate','redvelvet'];
const POWDER_SHORT = {matcha:'Matcha', strawberry:'Straw', taro:'Taro', chocolate:'Choco', redvelvet:'R.Velvet'};
// Resep bawaan: bubuk (pcs) per 1 minuman. Cup selalu 1 per minuman.
const DEFAULT_RECIPES = {
  'matcha og':{matcha:1}, 'strawberry cream matcha':{matcha:1,strawberry:1}, 'matcha cookies':{matcha:1},
  'choco matcha':{matcha:1,chocolate:1}, 'matcha cloud':{matcha:1}, 'honey matcha':{matcha:1},
  'coconut matcha':{matcha:1}, 'milk tea':{}, 'red velvet cloud':{matcha:1,redvelvet:1},
  'taro punch matcha':{matcha:1,taro:1}, 'pistachio matcha':{matcha:1}, 'pure matcha':{matcha:1},
  'chocolate':{chocolate:1}, 'strawberry':{strawberry:1}, 'taro':{taro:1}, 'red velvet':{redvelvet:1}
};
const emptyStock = () => ({init:false, qty:{}, low:{}, log:[], sh:{}});
let STK = load(K.stock, null) || emptyStock();
const stockItem = id => STOCK_ITEMS.find(x=>x.id===id);
const stockLow  = id => STK.low[id] ?? stockItem(id).low;
const stockQty  = id => STK.qty[id] || 0;
// Naikkan LOW_REV setiap kali batas menipis bawaan diubah: batas yang tersimpan di HP direset ke bawaan baru
const LOW_REV = 2;
if((STK.lowRev||1) < LOW_REV){ STK.low={}; STK.lowRev=LOW_REV; save(K.stock,STK); }
function saveStock(){
  if(STK.log.length>300){ // catatan sesudah stok awal/koreksi terakhir tetap disimpan karena dipakai menghitung stok
    const mb=Math.min(Infinity, ...Object.values(STK.sh||{}).map(x=>x.base?x.base.ts:Infinity));
    STK.log=[...STK.log.slice(0,-300).filter(l=>l.ts>mb), ...STK.log.slice(-300)];
  }
  return save(K.stock,STK);
}
const defaultRecipe = name => ({...(DEFAULT_RECIPES[String(name).trim().toLowerCase()]||{})});
function ensureRecipes(){
  let ch=false;
  S.menu.forEach(m=>{ if(!m.recipe){ m.recipe=defaultRecipe(m.name); ch=true; } });
  if(ch) save(K.settings,S);
}
ensureRecipes();
// Bahan yang terpakai untuk daftar item pesanan
function useOf(items){
  const u={};
  items.forEach(i=>{
    const m=S.menu.find(x=>x.id===i.id), r=(m&&m.recipe)||{};
    u.cup=(u.cup||0)+i.qty;
    Object.entries(r).forEach(([k,v])=>{ if(v>0) u[k]=(u[k]||0)+v*i.qty; });
  });
  return u;
}
function sumUse(list){
  const u={};
  list.forEach(t=>Object.entries(t.use||{cup:t.cups}).forEach(([k,v])=>{ u[k]=(u[k]||0)+v; }));
  return u;
}

// Pengeluaran tunai: {id, ts, outlet, employee, desc, amount, voided}
let EXP = load(K.exp, []);
function saveAll(){ save(K.settings,S); save(K.tx,TX); save(K.session,SESSION); save(K.shifts,SHIFTS); save(K.stock,STK); save(K.exp,EXP); }

/* ================= HELPERS ================= */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rp = n => 'Rp ' + Math.round(n||0).toLocaleString('id-ID');
const pad = n => String(n).padStart(2,'0');
const fTime = ts => { const d=new Date(ts); return pad(d.getHours())+'.'+pad(d.getMinutes()); };
const fDate = ts => { const d=new Date(ts); return pad(d.getDate())+'/'+pad(d.getMonth()+1)+'/'+d.getFullYear(); };
const fDT = ts => fDate(ts)+' '+fTime(ts);
const sod = ts => { const d=new Date(ts); d.setHours(0,0,0,0); return d.getTime(); };
const DAY = 86400000;
function toast(msg, ms=2200){ const t=document.createElement('div'); t.className='toast'; t.textContent=msg; document.body.appendChild(t); setTimeout(()=>t.remove(), ms); }

/* ================= SHEET / MODAL ================= */
let sheetLocked = false;
function sheet(html, {locked=false}={}){
  sheetLocked = locked;
  $('#sheetRoot').innerHTML = `<div class="scrim" onclick="if(event.target===this&&!sheetLocked)closeSheet()"><div class="sheet">${html}</div></div>`;
}
function closeSheet(){ $('#sheetRoot').innerHTML=''; sheetLocked=false; }
function shead(title, closable=true){ return `<div class="shead"><h2>${title}</h2>${closable?'<button class="x" onclick="closeSheet()">×</button>':''}</div>`; }

/* PIN */
let pinBuf='', pinCb=null, ownerUnlockedUntil=0;
function withPin(cb, why='Masukkan PIN owner'){
  if(Date.now() < ownerUnlockedUntil){ cb(); return; }
  pinBuf=''; pinCb=cb;
  sheet(shead('🔒 PIN Owner')+`<p class="muted small" style="margin:0">${esc(why)}</p>
    <div class="dots" id="dots"></div>
    <div class="pinpad">${[1,2,3,4,5,6,7,8,9,'',0,'⌫'].map(k=>k===''?'<span></span>':`<button onclick="pinKey('${k}')">${k}</button>`).join('')}</div>`);
  drawDots();
}
function drawDots(){ const n=S.pin.length; $('#dots').innerHTML = Array.from({length:n},(_,i)=>`<i class="${i<pinBuf.length?'f':''}"></i>`).join(''); }
function pinKey(k){
  if(k==='⌫'){ pinBuf=pinBuf.slice(0,-1); drawDots(); return; }
  pinBuf+=k; drawDots();
  if(pinBuf.length>=S.pin.length){
    if(pinBuf===S.pin){ ownerUnlockedUntil = Date.now()+5*60000; const cb=pinCb; closeSheet(); cb && cb(); }
    else { const d=$('#dots'); d.classList.add('shake'); setTimeout(()=>{pinBuf='';drawDots();d.classList.remove('shake');},300); }
  }
}
function lockOwner(){ ownerUnlockedUntil=0; toast('Mode owner dikunci'); render(); }

/* ================= HEADER ================= */
function renderHeader(){
  const ve=document.getElementById('appVer'); if(ve) ve.textContent=APP_VERSION;
  if(typeof renderSyncBadge==='function') renderSyncBadge();
  $('#brand').textContent = S.businessName || 'Kasir';
  document.title = 'Kasir ' + (S.businessName||'');
  $('#empName').textContent = SESSION.employee || 'Isi nama';
  $('#outName').textContent = S.deviceOutlet || '-';
  const t0=sod(Date.now());
  $('#cupCount').textContent = TX.filter(t=>!t.voided && t.ts>=t0).reduce((a,t)=>a+t.cups,0);
}

// Layar awal: pilih nama (dari daftar karyawan) + pilih outlet (atau "Outlet lain" untuk event, diketik).
// Pertama kali buka di hari baru: tidak ada yang terpilih, karyawan wajib memilih keduanya.
let PICK={name:'', outlet:'', other:false};
function pickEmployee(closable){
  const emps = (S.employees&&S.employees.length) ? S.employees : DEFAULT_EMPLOYEES;
  const curOther = !!S.deviceOutlet && !S.outlets.includes(S.deviceOutlet);
  // dibuka dari header (ganti orang di tengah hari): pilihan sekarang sudah terisi; selain itu wajib memilih dari awal
  PICK = closable ? {name:SESSION.employee||'', outlet:curOther?'':S.deviceOutlet, other:curOther} : {name:'', outlet:'', other:false};
  sheet(shead('Siapa yang jaga?', closable)+`<p class="muted small" style="margin-top:0">Pilih namamu dan outlet tempatmu jaga hari ini.</p>
    <div class="plabel">Nama</div>
    <div class="pick" id="pkName">${emps.map((e,i)=>`<button type="button" data-i="${i}" class="${PICK.name===e?'on':''}" onclick="pickName(${i})">${esc(e)}</button>`).join('')}</div>
    <div class="plabel">Outlet</div>
    <div class="pick" id="pkOut">${S.outlets.map((o,i)=>`<button type="button" class="${!PICK.other&&PICK.outlet===o?'on':''}" onclick="pickOut(${i})">📍 ${esc(o)}</button>`).join('')}
      <button type="button" id="pkOther" class="${PICK.other?'on':''}" onclick="pickOut(-1)">✏️ Outlet lain</button></div>
    <input class="inp ${PICK.other?'':'hidden'}" id="pkOtherName" maxlength="40" placeholder="Ketik nama outlet / event" value="${PICK.other?esc(S.deviceOutlet):''}" style="margin-top:8px">
    <button class="btn pri blk" style="margin-top:14px" onclick="setEmployee()">Mulai jaga</button>`, {locked:!closable});
}
// Layar pilih nama & outlet yang sedang terbuka ikut diperbarui saat daftar dari owner baru masuk
function refreshPick(){
  const pn=document.getElementById('pkName'), po=document.getElementById('pkOut'); if(!pn || !po) return;
  const emps=(S.employees&&S.employees.length)?S.employees:DEFAULT_EMPLOYEES;
  if(PICK.name && !emps.includes(PICK.name)) PICK.name='';
  if(!PICK.other && PICK.outlet && !S.outlets.includes(PICK.outlet)) PICK.outlet='';
  pn.innerHTML=emps.map((e,i)=>`<button type="button" data-i="${i}" class="${PICK.name===e?'on':''}" onclick="pickName(${i})">${esc(e)}</button>`).join('');
  po.innerHTML=S.outlets.map((o,i)=>`<button type="button" class="${!PICK.other&&PICK.outlet===o?'on':''}" onclick="pickOut(${i})">📍 ${esc(o)}</button>`).join('')
    + `<button type="button" id="pkOther" class="${PICK.other?'on':''}" onclick="pickOut(-1)">✏️ Outlet lain</button>`;
}
function pickName(i){ const emps=(S.employees&&S.employees.length)?S.employees:DEFAULT_EMPLOYEES; PICK.name=emps[i];
  document.querySelectorAll('#pkName button').forEach(b=>b.classList.toggle('on', +b.dataset.i===i)); }
function pickOut(i){
  PICK.other = i<0; PICK.outlet = i<0 ? '' : S.outlets[i];
  document.querySelectorAll('#pkOut button').forEach((b,j)=>b.classList.toggle('on', i<0 ? b.id==='pkOther' : j===i));
  const el=$('#pkOtherName'); el.classList.toggle('hidden', i>=0); if(i<0) setTimeout(()=>el.focus(),50);
}
// Rapikan nama supaya "andi", "ANDI " dan "Andi" tercatat sebagai orang yang sama di laporan
function cleanName(n){ return String(n||'').replace(/\s+/g,' ').trim().toLowerCase().replace(/(^|\s)\S/g, c=>c.toUpperCase()); }
function setEmployee(){
  const n=PICK.name;
  const o=PICK.other ? $('#pkOtherName').value.replace(/\s+/g,' ').trim() : PICK.outlet;
  if(!n){ toast('Pilih namamu dulu'); return; }
  if(!o){ toast(PICK.other?'Ketik nama outlet / event':'Pilih outlet dulu'); if(PICK.other) $('#pkOtherName').focus(); return; }
  if(PICK.other && o.length<3){ toast('Nama outlet terlalu pendek'); return; }
  if(PICK.other){ S.otherOutlet=o; }
  if(o!==S.deviceOutlet) setOutlet(o, true); else save(K.settings,S);
  SESSION.employee=n; SESSION.loginDay=dayKey(Date.now()); save(K.session,SESSION);
  closeSheet(); render(); toast('Halo, '+n+' 👋 · '+S.deviceOutlet);
  checkPendingSusu();
}
/* ================= ROUTER ================= */
let VIEW='kasir';
function go(v){ VIEW=v; window.scrollTo(0,0); render(); }
function render(){
  recalcStock();
  renderHeader();
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on', b.dataset.v===VIEW));
  ({kasir:vKasir, riwayat:vRiwayat, laporan:vLaporan, stok:vStok, atur:vAtur})[VIEW]();
  renderCartBar();
}

/* ================= KASIR ================= */
let CART = []; // {key,id,name,price,qty,note}
let PAY = {method:'Tunai', paid:0};

function vKasir(){
  const menu = S.menu.filter(m=>m.active);
  $('#main').innerHTML = installBanner() + stockBanner() + autoBanner() + `<div class="grid">${menu.map(m=>{
      const q = CART.filter(c=>c.id===m.id).reduce((a,c)=>a+c.qty,0);
      return `<button class="item has-img${q?' sel':''}" onclick="addItem('${m.id}')"><div class="pic"><div class="ph">${esc((m.name||'?').trim()[0].toUpperCase())}</div>${imgTag(m.name)}</div><div class="txt"><div class="nm">${esc(m.name)}</div><div class="pr">${rp(m.price)}</div></div>${q?`<span class="q">×${q}</span>`:''}</button>`;
    }).join('')}</div>` + (menu.length?'':'<p class="empty">Belum ada menu aktif.</p>');
}
function addItem(id){
  if(needStockInit()){ askInitStock(); return; }
  const m=S.menu.find(x=>x.id===id); if(!m) return;
  const ex=CART.find(c=>c.id===id && !c.note);
  if(ex) ex.qty++; else CART.push({key:uid(), id, name:m.name, price:m.price, qty:1, note:''});
  if(navigator.vibrate) try{navigator.vibrate(15)}catch(e){}
  vKasir(); renderCartBar();
}
const cartQty = () => CART.reduce((a,c)=>a+c.qty,0);
const cartTotal = () => CART.reduce((a,c)=>a+c.qty*c.price,0);
function renderCartBar(){
  const show = VIEW==='kasir' && CART.length>0;
  $('#cartbar').classList.toggle('hidden', !show);
  if(show) $('#cartInfo').textContent = `${cartQty()} cup · ${rp(cartTotal())}`;
}

const PAYICON={Tunai:'💵',QRIS:'📱',Transfer:'🏦'};
function openCart(){
  if(!CART.length){ closeSheet(); return; }
  const rows = CART.map(c=>`
    <div class="card" style="padding:11px 12px;margin-bottom:8px">
      <div class="row"><div class="grow"><b>${esc(c.name)}</b><div class="small muted">${rp(c.price)} × ${c.qty} = <b style="color:var(--ink)">${rp(c.price*c.qty)}</b></div></div>
      <div class="qty"><button onclick="cq('${c.key}',-1)">−</button><b>${c.qty}</b><button onclick="cq('${c.key}',1)">+</button></div></div>
    </div>`).join('');
  const total = cartTotal();
  const quick = [...new Set([total, Math.ceil(total/5000)*5000, Math.ceil(total/10000)*10000, Math.ceil(total/50000)*50000, 50000, 100000].filter(v=>v>=total))].sort((a,b)=>a-b).slice(0,5);
  sheet(shead('Pesanan')+rows+`
    <div class="total"><span>Total</span><span>${rp(total)}</span></div>
    <div class="small muted">${cartQty()} cup</div>
    <h3>Metode bayar</h3>
    <div class="pay">${METHODS.map(m=>`<button class="${PAY.method===m?'on':''}" onclick="setMethod('${m}')"><i>${PAYICON[m]||''}</i>${m}</button>`).join('')}</div>
    <div id="cashBox" class="${PAY.method==='Tunai'?'':'hidden'}">
      <label class="field"><span>Uang diterima</span><input class="inp" id="paidIn" inputmode="numeric" placeholder="0" value="${PAY.paid||''}" oninput="onPaid(this)"></label>
      <div class="quick">${quick.map(v=>`<button onclick="setPaid(${v})">${v===total?'Uang pas':rp(v)}</button>`).join('')}</div>
      <div class="change" id="changeTxt"></div>
    </div>
    <div style="display:flex;gap:8px;margin-top:14px">
      <button class="btn dan" onclick="clearCart()">Kosongkan</button>
      <button class="btn pri" style="flex:1" id="saveBtn" onclick="checkout()">Simpan Transaksi</button>
    </div>`);
  updChange();
}
function cq(key,d){ const c=CART.find(x=>x.key===key); if(!c) return; c.qty+=d; if(c.qty<=0) CART=CART.filter(x=>x!==c); render(); openCart(); }
function tn(key,ni){ const n=S.notes[ni]; const c=CART.find(x=>x.key===key); if(!c) return; let a=c.note?c.note.split(', '):[]; a=a.includes(n)?a.filter(x=>x!==n):[...a,n]; c.note=a.join(', '); openCart(); }
function setMethod(m){ PAY.method=m; openCart(); }
function onPaid(el){ const v=parseInt(el.value.replace(/\D/g,''))||0; PAY.paid=v; el.value = v? v.toLocaleString('id-ID') : ''; updChange(); }
function setPaid(v){ PAY.paid=v; const el=$('#paidIn'); if(el) el.value=v.toLocaleString('id-ID'); updChange(); }
function updChange(){
  const el=$('#changeTxt'); if(!el) return;
  const pi=$('#paidIn'); if(pi && PAY.paid) pi.value = PAY.paid.toLocaleString('id-ID');
  const t=cartTotal();
  if(PAY.method!=='Tunai'){ el.textContent=''; return; }
  if(!PAY.paid){ el.textContent=''; el.className='change'; return; }
  const ch=PAY.paid-t;
  el.className='change'+(ch<0?' neg':'');
  el.textContent = ch<0 ? `Uang kurang ${rp(-ch)}` : `Kembalian: ${rp(ch)}`;
}
function clearCart(){ CART=[]; PAY={method:'Tunai',paid:0}; closeSheet(); render(); }
function checkout(){
  if(!SESSION.employee){ closeSheet(); pickEmployee(false); return; }
  if(needStockInit()){ closeSheet(); askInitStock(); return; }
  const total=cartTotal(), cups=cartQty();
  if(PAY.method==='Tunai' && PAY.paid && PAY.paid<total){ toast('Uang diterima kurang dari total'); return; }
  const paid = PAY.method==='Tunai' ? (PAY.paid||total) : total;
  const tx = { id:uid(), ts:Date.now(), outlet:S.deviceOutlet, employee:SESSION.employee,
    items:CART.map(c=>({id:c.id,name:c.name,price:c.price,qty:c.qty,note:c.note})),
    total, cups, method:PAY.method, paid, change:paid-total, voided:false, use:useOf(CART) };
  TX.push(tx);
  if(!save(K.tx,TX)){ TX.pop(); return; }
  recalcStock(); saveStock();
  pushTx(tx);
  const ch = tx.change;
  CART=[]; PAY={method:'Tunai',paid:0};
  closeSheet(); render();
  sheet(`<div style="text-align:center;padding:10px 0">
    <div style="font-size:46px">✅</div><h2>Transaksi tersimpan</h2>
    <div class="muted">${tx.method} · ${rp(total)} · ${cups} cup</div>
    ${tx.method==='Tunai'&&ch>0?`<div style="font-size:26px;font-weight:800;color:var(--g7);margin:14px 0 4px">Kembalian ${rp(ch)}</div>`:''}
    <button class="btn pri blk" style="margin-top:14px" onclick="closeSheet()">Pesanan berikutnya</button></div>`);
}

/* ================= RIWAYAT ================= */
let histDay = sod(Date.now());
function vRiwayat(){
  const list = TX.filter(t=>t.ts>=histDay && t.ts<histDay+DAY).sort((a,b)=>b.ts-a.ts);
  const isToday = histDay===sod(Date.now());
  $('#main').innerHTML = `
    <div class="row" style="margin-bottom:12px">
      <button class="btn sm" onclick="histDay-=DAY;vRiwayat()">‹</button>
      <div class="grow" style="text-align:center;font-weight:700">${isToday?'Hari ini':fDate(histDay)}</div>
      <button class="btn sm" ${isToday?'disabled':''} onclick="histDay+=DAY;vRiwayat()">›</button>
    </div>
    ${list.length? list.map(t=>`
      <div class="card" style="${t.voided?'opacity:.6':''}">
        <div class="row"><div class="grow"><b>${rp(t.total)}</b> <span class="pill">${t.method}</span> ${t.voided?'<span class="pill void">Dibatalkan</span>':''}</div>
        <div class="small muted">${fTime(t.ts)}</div></div>
        <div class="txline">${t.items.map(i=>`${i.qty}× ${esc(i.name)}${i.note?` <i>(${esc(i.note)})</i>`:''}`).join('<br>')}</div>
        <div class="txline">👤 ${esc(t.employee)}${t.method==='Tunai'?` · bayar ${rp(t.paid)} · kembali ${rp(t.change)}`:''}</div>
        ${t.voided?`<div class="txline" style="color:var(--red)">✕ Dibatalkan${t.voidBy?' oleh '+esc(t.voidBy):''}${t.voidTs?' · '+fTime(t.voidTs):''}</div>`
                  :`<div style="text-align:right;margin-top:6px"><button class="btn sm dan" onclick="voidTx('${t.id}')">Batalkan</button></div>`}
      </div>`).join('') : '<p class="empty">Belum ada transaksi di hari ini.</p>'}`;
}
function voidTx(id){
  const t=TX.find(x=>x.id===id); if(!t||t.voided) return;
  sheet(shead('Batalkan transaksi?')+`<p>${rp(t.total)} · ${t.method} · ${fTime(t.ts)}<br><span class="muted small">Transaksi tetap terlihat di riwayat dengan tanda "Dibatalkan", tapi tidak dihitung di laporan. Bahan yang terpakai dikembalikan ke stok.</span></p>
    <div style="display:flex;gap:8px"><button class="btn" style="flex:1" onclick="closeSheet()">Tidak</button><button class="btn dan" style="flex:1" onclick="doVoid('${id}')">Ya, batalkan</button></div>`);
}
function doVoid(id){
  const t=TX.find(x=>x.id===id); if(!t) return;
  t.voided=true; t.voidTs=Date.now(); t.voidBy=SESSION.employee||'-';
  save(K.tx,TX);
  recalcStock(); saveStock();
  pushVoid(t); closeSheet(); render(); toast('Transaksi dibatalkan');
}

/* ================= LAPORAN ================= */
let REP = {mode:'today', from:'', to:''};
function rangeOf(mode){
  const t0=sod(Date.now());
  if(mode==='today') return [t0, t0+DAY];
  if(mode==='yest') return [t0-DAY, t0];
  if(mode==='7d') return [t0-6*DAY, t0+DAY];
  if(mode==='month'){ const d=new Date(); return [new Date(d.getFullYear(),d.getMonth(),1).getTime(), t0+DAY]; }
  if(mode==='shift') return [SESSION.shiftStart||t0, Date.now()+1];
  if(mode==='custom'){ const a=REP.from?new Date(REP.from+'T00:00').getTime():t0; const b=REP.to?new Date(REP.to+'T00:00').getTime()+DAY:t0+DAY; return [a,b]; }
}
function summarize(a,b){
  const all = TX.filter(t=>t.ts>=a && t.ts<b);
  const list = all.filter(t=>!t.voided);
  const r = {omzet:0,count:list.length,cups:0,voided:all.length-list.length,byMethod:{},byItem:{},byEmp:{}};
  METHODS.forEach(m=>r.byMethod[m]={sum:0,n:0});
  list.forEach(t=>{
    r.omzet+=t.total; r.cups+=t.cups;
    (r.byMethod[t.method] ||= {sum:0,n:0}); r.byMethod[t.method].sum+=t.total; r.byMethod[t.method].n++;
    (r.byEmp[t.employee] ||= {sum:0,n:0,cups:0}); r.byEmp[t.employee].sum+=t.total; r.byEmp[t.employee].n++; r.byEmp[t.employee].cups+=t.cups;
    t.items.forEach(i=>{ (r.byItem[i.name] ||= {qty:0,sum:0}); r.byItem[i.name].qty+=i.qty; r.byItem[i.name].sum+=i.qty*i.price; });
  });
  r.items = Object.entries(r.byItem).sort((x,y)=>y[1].qty-x[1].qty);
  r.emps = Object.entries(r.byEmp).sort((x,y)=>y[1].sum-x[1].sum);
  r.list = list;
  r.exps = EXP.filter(e=>!e.voided && e.ts>=a && e.ts<b).sort((x,y)=>x.ts-y.ts);
  r.expense = r.exps.reduce((s,e)=>s+e.amount,0);
  r.cashNet = (r.byMethod['Tunai']?.sum||0) - r.expense;   // uang tunai yang seharusnya ada di laci
  r.net = r.omzet - r.expense;
  return r;
}
function vLaporan(){
  const modes=[['shift','Shift ini'],['today','Hari ini'],['yest','Kemarin'],['7d','7 hari'],['month','Bulan ini'],['custom','Pilih tanggal']];
  const [a,b]=rangeOf(REP.mode); const r=summarize(a,b);
  const maxQ = r.items.length? r.items[0][1].qty : 1;
  $('#main').innerHTML = autoBanner() + `
    <button class="btn wa blk" style="margin-bottom:14px" onclick="SHIFT_SUSU=null;openCloseShift()">📤 Tutup Shift & Kirim ke WA</button>
    <div class="seg">${modes.map(([k,l])=>`<button class="${REP.mode===k?'on':''}" onclick="REP.mode='${k}';vLaporan()">${l}</button>`).join('')}</div>
    ${REP.mode==='custom'?`<div class="row" style="margin-bottom:12px"><input type="date" class="inp" value="${REP.from}" onchange="REP.from=this.value;vLaporan()"><span>–</span><input type="date" class="inp" value="${REP.to}" onchange="REP.to=this.value;vLaporan()"></div>`:''}
    <p class="small muted" style="margin:-4px 0 10px">${fDT(a)} – ${fDT(Math.min(b,Date.now()))} · ${esc(S.deviceOutlet)}</p>
    <div class="stats">
      <div class="stat"><span>Omzet</span><b>${rp(r.omzet)}</b></div>
      <div class="stat"><span>Transaksi</span><b>${r.count}</b></div>
      <div class="stat"><span>Cup terjual</span><b>${r.cups}</b></div>
    </div>
    <div class="card"><b>Per metode bayar</b>
      ${Object.entries(r.byMethod).map(([m,v])=>`<div class="kv"><span>${m} <span class="muted small">(${v.n})</span></span><b>${rp(v.sum)}</b></div>`).join('')}
    </div>
    <div class="card"><b>Pengeluaran tunai</b>
      ${r.exps.length? r.exps.map(e=>`<div class="kv"><span>${esc(e.desc)} <span class="muted small">${fTime(e.ts)} · ${esc(e.employee)}</span></span><b>${rp(e.amount)}</b></div>`).join('') : '<p class="muted small">Tidak ada pengeluaran.</p>'}
      <div class="kv"><span>Total pengeluaran</span><b style="color:var(--red)">− ${rp(r.expense)}</b></div>
      <div class="kv"><span><b>Uang tunai di laci</b><div class="small muted">tunai − pengeluaran</div></span><b style="font-size:16px">${rp(r.cashNet)}</b></div>
      <div class="kv"><span>Pendapatan bersih <span class="muted small">(omzet − pengeluaran)</span></span><b>${rp(r.net)}</b></div>
    </div>
    <div class="card"><b>Menu terlaris</b>
      ${r.items.length? r.items.map(([n,v],i)=>`<div style="padding:7px 0"><div class="row"><span class="grow">${i+1}. ${esc(n)}</span><span class="small muted">${rp(v.sum)}</span><b style="min-width:52px;text-align:right">${v.qty} cup</b></div><div class="bar"><i style="width:${v.qty/maxQ*100}%"></i></div></div>`).join('') : '<p class="muted small">Belum ada penjualan.</p>'}
    </div>
    <div class="card"><b>Per karyawan</b>
      ${r.emps.length? r.emps.map(([n,v])=>`<div class="kv"><span>${esc(n)} <span class="muted small">(${v.n} trx · ${v.cups} cup)</span></span><b>${rp(v.sum)}</b></div>`).join('') : '<p class="muted small">Belum ada penjualan.</p>'}
    </div>
    ${usageCard(r.list,a,b)}
    ${r.voided?`<p class="small muted">${r.voided} transaksi dibatalkan (tidak dihitung).</p>`:''}`;
}
function usageCard(list,a,b){
  if(!STK.init && !list.some(t=>t.use)) return '';
  const u=sumUse(list);
  STK.log.filter(l=>l.type==='usage' && l.ts>=a && l.ts<b).forEach(l=>Object.entries(l.changes).forEach(([k,v])=>{ u[k]=(u[k]||0)-v; }));
  const rows=STOCK_ITEMS.filter(x=>u[x.id]).map(x=>`<div class="kv"><span>${esc(x.name)}</span><b>${u[x.id]} <span class="muted small">${x.unit}</span></b></div>`).join('');
  return `<div class="card"><b>Bahan terpakai</b>${rows||'<p class="muted small">Belum ada pemakaian.</p>'}
    <p class="small muted" style="margin:6px 0 0">Susu dihitung dari isian saat tutup shift.</p></div>`;
}

function shiftText(start=SESSION.shiftStart||sod(Date.now()), end=Date.now(), auto=false, susu=null){
  const r=summarize(start,end+1);
  const L=[];
  L.push(`*Tutup Shift — ${S.businessName}*${auto?' (otomatis, ganti hari)':''}`);
  L.push(`Outlet: ${S.deviceOutlet}`);
  L.push(`Karyawan: ${auto ? (r.emps.map(e=>e[0]).join(', ')||'-') : (SESSION.employee||'-')}`);
  L.push(`Waktu: ${fDT(start)} – ${fDate(start)===fDate(end)?fTime(end):fDT(end)}`);
  L.push('');
  L.push(`*Omzet: ${rp(r.omzet)}*`);
  L.push(`Transaksi: ${r.count} | Cup terjual: ${r.cups}`);
  L.push('');
  L.push('*Pembayaran*');
  Object.entries(r.byMethod).forEach(([m,v])=>L.push(`• ${m}: ${rp(v.sum)} (${v.n} trx)`));
  L.push('');
  L.push('*Pengeluaran (tunai)*');
  if(r.exps.length) r.exps.forEach(e=>L.push(`• ${e.desc}: ${rp(e.amount)}`)); else L.push('-');
  if(r.exps.length) L.push(`Total pengeluaran: ${rp(r.expense)}`);
  L.push(`*Uang tunai di laci: ${rp(r.cashNet)}*`);
  L.push(`Pendapatan bersih: ${rp(r.net)}`);
  L.push('');
  L.push('*Menu terlaris*');
  if(r.items.length) r.items.slice(0,5).forEach(([n,v],i)=>L.push(`${i+1}. ${n} — ${v.qty} cup`)); else L.push('-');
  if(r.emps.length>1){ L.push(''); L.push('*Per karyawan*'); r.emps.forEach(([n,v])=>L.push(`• ${n}: ${rp(v.sum)} (${v.cups} cup)`)); }
  if(r.voided) L.push('');
  if(r.voided) L.push(`Transaksi dibatalkan: ${r.voided}`);
  if(STK.init){
    const u=sumUse(r.list);
    L.push(''); L.push('*Bahan terpakai*');
    STOCK_ITEMS.filter(x=>x.auto && u[x.id]).forEach(x=>L.push(`• ${x.name}: ${u[x.id]} ${x.unit}`));
    if(susu) STOCK_ITEMS.filter(x=>!x.auto).forEach(x=>L.push(`• ${x.name}: ${susu[x.id]||0} ${x.unit}`));
    // sisa stok dihitung sebelum pemakaian susu dicatat, jadi dikurangi manual di sini
    L.push(''); L.push('*Sisa stok*');
    STOCK_ITEMS.forEach(x=>{ const q=stockQty(x.id)-((susu&&susu[x.id])||0); L.push(`• ${x.name}: ${q} ${x.unit}${q<=stockLow(x.id)?' ⚠️':''}`); });
  }
  return {text:L.join('\n'), r, start, end};
}
function ownerWa(){ return (S.ownerWa||'').trim() || DEFAULT_OWNER_WA; }
function waNumber(n){ n=String(n||'').replace(/\D/g,''); if(n.startsWith('0')) n='62'+n.slice(1); return n; }
let SHIFT_SUSU=null;
function openCloseShift(){
  if(STK.init && !SHIFT_SUSU){
    askSusu({title:'Tutup Shift', desc:'Sebelum kirim laporan, isi berapa susu yang habis di shift ini.', btn:'Lanjut',
      onOk:v=>{ SHIFT_SUSU=v; openCloseShift(); }});
    return;
  }
  const {text} = shiftText(undefined,undefined,false,SHIFT_SUSU);
  sheet(shead('Tutup Shift')+`
    <p class="small muted" style="margin-top:0">Ringkasan sejak shift dimulai. Tekan <b>Kirim ke WhatsApp</b>: laporan terkirim ke owner dan shift langsung ditutup. Kalau lupa, shift otomatis ditutup saat ganti hari (jam 00.00).</p>
    <pre style="white-space:pre-wrap;background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px;font:13.5px/1.5 system-ui,sans-serif;margin:0 0 12px">${esc(text)}</pre>
    ${ownerWa()?'':'<div class="notice warn">Nomor WA owner belum diisi di Pengaturan, jadi WhatsApp akan meminta pilih kontak.</div>'}
    <button class="btn wa blk" onclick="sendWa()">Kirim ke WhatsApp & tutup shift</button>
    <button class="btn blk" style="margin-top:8px" onclick="copyShift()">Salin teks</button>
    ${SHIFT_SUSU?'<button class="btn sm" style="margin-top:10px" onclick="SHIFT_SUSU=null;openCloseShift()">Ubah jumlah susu</button>':''}`);
}
function sendWa(){ const {text}=shiftText(undefined,undefined,false,SHIFT_SUSU); const n=waNumber(ownerWa()); window.open(`https://wa.me/${n}?text=${encodeURIComponent(text)}`,'_blank'); finishShift(); }
function copyShift(){
  const {text}=shiftText(undefined,undefined,false,SHIFT_SUSU);
  const fallback=()=>{ const ta=document.createElement('textarea'); ta.value=text; document.body.appendChild(ta); ta.select(); try{document.execCommand('copy'); toast('Teks disalin');}catch(e){toast('Gagal menyalin');} ta.remove(); };
  if(navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(()=>toast('Teks disalin'), fallback); else fallback();
}
function finishShift(){
  if(STK.init && !SHIFT_SUSU){ openCloseShift(); return; }
  const {text,r,start,end}=shiftText(undefined,undefined,false,SHIFT_SUSU);
  if(SHIFT_SUSU) recordSusu(SHIFT_SUSU, end, SESSION.employee);
  SHIFTS.push({id:uid(), start, end, outlet:S.deviceOutlet, employee:SESSION.employee, omzet:r.omzet, cups:r.cups, count:r.count, text, susu:SHIFT_SUSU||undefined});
  SHIFT_SUSU=null;
  SESSION.shiftStart=end+1; SESSION.employee='';
  save(K.shifts,SHIFTS); save(K.session,SESSION); pushShift(SHIFTS[SHIFTS.length-1]);
  closeSheet(); go('kasir'); pickEmployee(false);
  toast('Shift ditutup');
}

/* ---------- Tutup shift otomatis saat ganti hari (00.00) ---------- */
function autoCloseShift(){
  const today=sod(Date.now());
  if(!SESSION.shiftStart || SESSION.shiftStart>=today) return false;
  const nBefore=SHIFTS.length;
  // tutup per hari kalender, supaya satu ringkasan tidak pernah mencakup dua hari
  while(SESSION.shiftStart < today){
    const start=SESSION.shiftStart, end=sod(start)+DAY-1;
    const {text,r}=shiftText(start,end,true);
    if(r.count||r.voided){
      // kalau stok aktif, ringkasan dibuat setelah karyawan berikutnya mengisi pemakaian susu
      SHIFTS.push({id:uid(), start, end, outlet:S.deviceOutlet, employee:r.emps.map(e=>e[0]).join(', '),
        omzet:r.omzet, cups:r.cups, count:r.count, text: STK.init?'':text, auto:true, sent:false, needsSusu:STK.init});
    }
    SESSION.shiftStart=end+1;
  }
  SESSION.employee='';
  save(K.shifts,SHIFTS); save(K.session,SESSION);
  if(typeof pushShift==='function') SHIFTS.slice(nBefore).forEach(pushShift);
  return true;
}
function checkNewDay(){
  if(!autoCloseShift()) return;
  histDay=sod(Date.now());
  const busy = $('#sheetRoot').innerHTML!=='';   // jangan ganggu kalau sedang input pesanan
  render();
  if(!busy) pickEmployee(false);
  toast('Hari berganti — shift sebelumnya ditutup otomatis', 3500);
}
const pendingAuto = () => SHIFTS.filter(x=>x.auto && !x.sent && !x.needsSusu).slice(-3);
function autoBanner(){
  return pendingAuto().map(x=>`<div class="notice warn">
      Shift <b>${fDate(x.start)}</b> ditutup otomatis karena ganti hari · ${rp(x.omzet)} · ${x.cups} cup. Ringkasannya belum dikirim ke owner.
      <div style="display:flex;gap:6px;margin-top:8px">
        <button class="btn wa sm" onclick="sendAutoShift('${x.id}')">Kirim ke WA</button>
        <button class="btn sm" onclick="dismissAutoShift('${x.id}')">Abaikan</button>
      </div></div>`).join('');
}
function sendAutoShift(id){
  const x=SHIFTS.find(s=>s.id===id); if(!x) return;
  window.open(`https://wa.me/${waNumber(ownerWa())}?text=${encodeURIComponent(x.text)}`,'_blank');
  x.sent=true; save(K.shifts,SHIFTS); pushShift(x); render();
}
// Tanya pemakaian susu untuk shift yang ditutup otomatis (ditanyakan ke karyawan berikutnya)
function checkPendingSusu(){
  const x=SHIFTS.find(s=>s.auto && s.needsSusu); if(!x) return false;
  askSusu({title:`Susu shift ${fDate(x.start)}`, locked:true, btn:'Simpan',
    desc:`Shift tanggal <b>${fDate(x.start)}</b> (${esc(x.employee||'-')}) ditutup otomatis karena ganti hari. Berapa susu yang habis di shift itu?`,
    onOk:v=>{
      x.text=shiftText(x.start,x.end,true,v).text;
      recordSusu(v, x.end, x.employee, x.outlet);
      x.susu=v; x.needsSusu=false; save(K.shifts,SHIFTS); pushShift(x);
      closeSheet(); render(); checkPendingSusu();
    }});
  return true;
}
function dismissAutoShift(id){ const x=SHIFTS.find(s=>s.id===id); if(!x) return; x.sent=true; save(K.shifts,SHIFTS); pushShift(x); render(); }

/* ================= STOK (tampilan) ================= */
const STOCK_LOG_LABEL = {init:'Stok awal', adjust:'Koreksi stok', in:'Stok masuk', usage:'Pemakaian susu'};
function stockBanner(){
  if(!STK.init && !needStockInit()) return `<div class="notice warn">Stok untuk <b>${esc(S.deviceOutlet)}</b> belum diisi, jadi sisa stok tidak dihitung. Penjualan tetap bisa dicatat.
    <div style="margin-top:8px"><button class="btn sm" onclick="openStockForm('init')">Isi stok awal 🔒</button></div></div>`;
  if(!STK.init) return `<div class="notice bad">Stok awal belum diisi. Penjualan bisa dimulai setelah owner mengisi stok awal.
    <div style="margin-top:8px"><button class="btn sm pri" onclick="openStockForm('init')">Isi stok awal 🔒</button></div></div>`;
  const low=STOCK_ITEMS.filter(x=>stockQty(x.id)<=stockLow(x.id));
  if(!low.length) return '';
  return `<div class="notice warn" onclick="go('stok')" style="cursor:pointer">Stok menipis: ${low.map(x=>`<b>${esc(x.name)}</b> ${stockQty(x.id)}`).join(', ')} · <u>lihat stok</u></div>`;
}
function askInitStock(){
  sheet(shead('Stok awal belum diisi')+`<p>Sebelum mulai berjualan, isi dulu jumlah stok awal semua bahan. Bagian ini memerlukan PIN owner.</p>
    <p class="small muted">Kalau stok outlet ini sudah diisi owner atau HP lain, nyalakan internet sebentar. Stok akan terambil otomatis.</p>
    <button class="btn pri blk" onclick="openStockForm('init')">Isi stok awal 🔒</button>`);
}
function vStok(){
  const rows=STOCK_ITEMS.map(x=>{
    const q=stockQty(x.id), lo=stockLow(x.id);
    const st=!STK.init?'':q<=0?'<span class="pill void">Habis</span>':q<=lo?'<span class="pill warnp">Menipis</span>':'';
    return `<div class="kv"><span>${esc(x.name)}${x.auto?'':'<div class="small muted">dicatat saat tutup shift</div>'}</span>
      <span style="text-align:right;white-space:nowrap">${st} <b style="font-size:16px">${STK.init?q:'–'}</b> <span class="muted small">${x.unit}</span></span></div>`;
  }).join('');
  const logs=[...STK.log].sort((a,b)=>b.ts-a.ts).slice(0,30);
  $('#main').innerHTML = (STK.init?'':`<div class="notice bad">Stok awal belum diisi. Isi semua bahan dulu sebelum mulai berjualan.</div>`) + `
    <div class="card"><div class="row" style="margin-bottom:4px"><b class="grow">Stok ${esc(S.deviceOutlet)}</b></div>${rows}
      <p class="small muted" style="margin:8px 0 0">Gabungan semua HP di outlet ini. Penjualan dari HP lain masuk saat kedua HP online.</p></div>
    <div style="display:flex;gap:8px;margin-bottom:6px">
      ${STK.init
        ? `<button class="btn pri" style="flex:1" onclick="openAddStock()">+ Tambah stok</button>`
        : `<button class="btn pri" style="flex:1" onclick="openStockForm('init')">Isi stok awal 🔒</button>`}
      <button class="btn dan" style="flex:1" onclick="openExpense()">− Pengeluaran</button>
    </div>
    ${STK.init?`<button class="btn blk" style="margin-bottom:6px" onclick="openStockForm('adjust')">Koreksi stok 🔒</button>`:''}
    <p class="small muted">Cup & bubuk berkurang otomatis setiap ada penjualan (sesuai resep di Pengaturan) dan kembali kalau transaksi dibatalkan. Susu UHT & susu kental manis dikurangi dari isian saat tutup shift.</p>
    ${expenseTodayHtml()}
    <h3>Riwayat stok</h3>
    ${logs.length?logs.map(l=>`<div class="card" style="padding:10px 12px"><b>${STOCK_LOG_LABEL[l.type]||l.type}</b>
      <div class="txline">${fDT(l.ts)} · ${esc(l.by||'-')}${l.note?' · '+esc(l.note):''}</div>
      <div class="txline">${stockChangeText(l)}</div></div>`).join(''):'<p class="empty">Belum ada catatan stok.</p>'}`;
}
/* ---------- Pengeluaran tunai ---------- */
function openExpense(){
  if(!SESSION.employee){ pickEmployee(false); return; }
  sheet(shead('− Pengeluaran')+`<p class="small muted" style="margin-top:0">Catat uang tunai yang diambil dari laci, misalnya untuk beli es batu. Jumlahnya mengurangi uang tunai di laporan.</p>
    <form onsubmit="event.preventDefault();saveExpense()">
      <label class="field"><span>Untuk apa?</span><input class="inp" id="exDesc" placeholder="cth: es batu" maxlength="60" autocomplete="off"></label>
      <label class="field"><span>Berapa (Rp)?</span><input class="inp" id="exAmt" inputmode="numeric" placeholder="cth: 10.000" oninput="fmtRpInput(this)"></label>
      <button class="btn dan blk" type="submit">Simpan pengeluaran</button>
    </form>`);
  setTimeout(()=>{ const el=$('#exDesc'); if(el) el.focus(); },150);
}
function fmtRpInput(el){ const v=parseInt(el.value.replace(/\D/g,''))||0; el.value=v?v.toLocaleString('id-ID'):''; }
function saveExpense(){
  const desc=$('#exDesc').value.replace(/\s+/g,' ').trim();
  const amount=parseInt($('#exAmt').value.replace(/\D/g,''))||0;
  if(desc.length<2){ toast('Isi pengeluaran untuk apa'); $('#exDesc').focus(); return; }
  if(amount<=0){ toast('Isi jumlah rupiahnya'); $('#exAmt').focus(); return; }
  const e={id:uid(), ts:Date.now(), outlet:S.deviceOutlet, employee:SESSION.employee, desc:desc[0].toUpperCase()+desc.slice(1), amount, voided:false};
  EXP.push(e);
  if(!save(K.exp,EXP)){ EXP.pop(); return; }
  pushExp(e);
  closeSheet(); render(); toast(`Pengeluaran ${e.desc} ${rp(amount)} dicatat`);
}
function expenseTodayHtml(){
  const t0=sod(Date.now());
  const list=EXP.filter(e=>e.ts>=t0).sort((a,b)=>b.ts-a.ts);
  const total=list.filter(e=>!e.voided).reduce((s,e)=>s+e.amount,0);
  return `<h3>Pengeluaran hari ini ${list.length?`<span class="muted small" style="font-weight:400">· total ${rp(total)}</span>`:''}</h3>
    ${list.length? list.map(e=>`<div class="card" style="padding:10px 12px;${e.voided?'opacity:.55':''}"><div class="row">
        <div class="grow"><b>${esc(e.desc)}</b> ${e.voided?'<span class="pill void">Dihapus</span>':''}<div class="txline">${fTime(e.ts)} · ${esc(e.employee)}</div></div>
        <b>${rp(e.amount)}</b>
        ${e.voided?'':`<button class="btn sm dan" onclick="voidExpense('${e.id}')">Hapus 🔒</button>`}
      </div></div>`).join('') : '<p class="muted small">Belum ada pengeluaran hari ini.</p>'}`;
}
function voidExpense(id){
  withPin(()=>{
    const e=EXP.find(x=>x.id===id); if(!e||e.voided) return;
    sheet(shead('Hapus pengeluaran?')+`<p>${esc(e.desc)} · ${rp(e.amount)} · ${fTime(e.ts)}<br><span class="muted small">Tetap terlihat dengan tanda "Dihapus", tapi tidak dihitung di laporan.</span></p>
      <div style="display:flex;gap:8px"><button class="btn" style="flex:1" onclick="closeSheet()">Tidak</button><button class="btn dan" style="flex:1" onclick="doVoidExpense('${id}')">Ya, hapus</button></div>`);
  }, 'Menghapus pengeluaran memerlukan PIN owner');
}
function doVoidExpense(id){ const e=EXP.find(x=>x.id===id); if(!e) return; e.voided=true; e.voidTs=Date.now(); save(K.exp,EXP); pushExp(e); closeSheet(); render(); toast('Pengeluaran dihapus'); }

function stockChangeText(l){
  const e=Object.entries(l.changes||{}).filter(([,v])=>v!==0);
  if(l.type==='init'||l.type==='adjust') return e.map(([k,v])=>`${esc(stockItem(k)?.name||k)} ${v}`).join(' · ');
  return e.map(([k,v])=>`${esc(stockItem(k)?.name||k)} ${v>0?'+':''}${v} ${stockItem(k)?.unit||''}`).join(' · ');
}
// Stok awal & koreksi (PIN owner): isi jumlah sebenarnya + batas menipis
function openStockForm(mode){
  withPin(()=>{
    const init=mode==='init';
    sheet(shead(init?'Isi stok awal':'Koreksi stok')+`
      <p class="small muted" style="margin-top:0">${init?'Isi jumlah stok yang ada sekarang untuk <b>semua</b> bahan (isi 0 kalau memang kosong).':'Isi jumlah sebenarnya setelah dihitung ulang. Stok akan diganti ke angka ini.'}
      "Batas" = peringatan stok menipis muncul kalau jumlahnya ≤ angka ini.</p>
      <div class="sgrid shead2"><span></span><span>Jumlah</span><span>Batas</span></div>
      ${STOCK_ITEMS.map(x=>`<div class="sgrid"><span>${esc(x.name)} <span class="muted small">(${x.unit})</span></span>
        <input class="inp" inputmode="numeric" data-q="${x.id}" value="${init?'':stockQty(x.id)}" placeholder="?">
        <input class="inp" inputmode="numeric" data-l="${x.id}" value="${stockLow(x.id)}"></div>`).join('')}
      ${init?'':'<label class="field" style="margin-top:10px"><span>Alasan (opsional)</span><input class="inp" id="stNote" placeholder="cth: hitung ulang akhir bulan"></label>'}
      <button class="btn pri blk" style="margin-top:12px" onclick="saveStockForm('${mode}')">Simpan</button>`);
  }, mode==='init'?'Mengisi stok awal memerlukan PIN owner':'Koreksi stok memerlukan PIN owner');
}
function saveStockForm(mode){
  const qty={}, low={};
  for(const x of STOCK_ITEMS){
    const raw=$(`[data-q="${x.id}"]`).value.trim();
    if(raw===''){ toast(`Jumlah ${x.name} belum diisi`); $(`[data-q="${x.id}"]`).focus(); return; }
    qty[x.id]=parseInt(raw.replace(/[^\d-]/g,''))||0;
    low[x.id]=parseInt($(`[data-l="${x.id}"]`).value.replace(/\D/g,''))||0;
  }
  const id=uid(), ts=Date.now(), by=SESSION.employee||'Owner', note=($('#stNote')||{}).value?.trim()||'';
  const b={id, ts, type:mode, qty, low, by, note};
  takeBase(outletKey(), b); STK.low=low;
  const entry={id, ts, type:mode, by, changes:{...qty}, note, outlet:S.deviceOutlet};
  STK.log.push(entry);
  recalcStock(); saveStock(); syncPushMany([baseItem(S.deviceOutlet,b), logItem(entry), stockItemDoc()]);
  closeSheet(); render(); toast(mode==='init'?'Stok awal disimpan, siap berjualan':'Stok dikoreksi');
}
// Tambah stok (tanpa PIN): isi hanya bahan yang datang
function openAddStock(){
  if(!STK.init){ askInitStock(); return; }
  sheet(shead('+ Tambah stok')+`<p class="small muted" style="margin-top:0">Isi jumlah bahan yang <b>datang/ditambahkan</b> saja. Kosongkan yang tidak ditambah.</p>
    ${STOCK_ITEMS.map(x=>`<div class="sgrid s2"><span>${esc(x.name)} <span class="muted small">(sisa ${stockQty(x.id)} ${x.unit})</span></span>
      <input class="inp" inputmode="numeric" data-a="${x.id}" placeholder="+0"></div>`).join('')}
    <label class="field" style="margin-top:10px"><span>Catatan (opsional)</span><input class="inp" id="stNote" placeholder="cth: kiriman supplier"></label>
    <button class="btn pri blk" onclick="saveAddStock()">Simpan</button>`);
}
function saveAddStock(){
  const add={};
  STOCK_ITEMS.forEach(x=>{ const v=parseInt(($(`[data-a="${x.id}"]`).value||'').replace(/\D/g,''))||0; if(v>0) add[x.id]=v; });
  if(!Object.keys(add).length){ toast('Isi minimal satu bahan'); return; }
  STK.log.push({id:uid(), ts:Date.now(), type:'in', by:SESSION.employee||'-', changes:add, note:$('#stNote').value.trim(), outlet:S.deviceOutlet});
  recalcStock(); saveStock(); pushStockLog(STK.log[STK.log.length-1]); closeSheet(); render();
  toast('Stok ditambahkan: '+Object.entries(add).map(([k,v])=>`${stockItem(k).name} +${v}`).join(', '), 3000);
}
// Pertanyaan pemakaian susu (dipakai saat tutup shift & setelah tutup otomatis)
let SUSU_CB=null;
function askSusu({title, desc, btn='Simpan', locked=false, onOk}){
  SUSU_CB=onOk;
  const manual=STOCK_ITEMS.filter(x=>!x.auto);
  sheet(shead(title, !locked)+`<p class="small" style="margin-top:0">${desc}</p>
    <form onsubmit="event.preventDefault();submitSusu()">
    ${manual.map(x=>`<label class="field"><span>${esc(x.name)} habis berapa ${x.unit}? <span class="muted">(stok sekarang ${stockQty(x.id)})</span></span>
      <input class="inp" inputmode="numeric" data-s="${x.id}" placeholder="isi 0 kalau tidak ada"></label>`).join('')}
    <button class="btn pri blk" type="submit">${btn}</button></form>`, {locked});
  setTimeout(()=>{ const el=document.querySelector('[data-s]'); if(el) el.focus(); },150);
}
function submitSusu(){
  const v={};
  for(const x of STOCK_ITEMS.filter(x=>!x.auto)){
    const el=$(`[data-s="${x.id}"]`), raw=el.value.trim();
    if(raw===''){ toast(`Isi jumlah ${x.name} (isi 0 kalau tidak ada)`); el.focus(); return; }
    v[x.id]=parseInt(raw.replace(/\D/g,''))||0;
  }
  const cb=SUSU_CB; SUSU_CB=null; cb && cb(v);
}
function recordSusu(v, ts, by, outlet=S.deviceOutlet){
  const ch={}; Object.entries(v).forEach(([k,n])=>{ ch[k]=-n; });
  STK.log.push({id:uid(), ts, type:'usage', by:by||'-', changes:ch, outlet:outlet||S.deviceOutlet});
  recalcStock(); saveStock(); pushStockLog(STK.log[STK.log.length-1], ts);
}

/* ================= PENGATURAN ================= */
const ownerOn = () => Date.now()<ownerUnlockedUntil;
function vAtur(){
  if(!ownerOn()){
    $('#main').innerHTML = `
      <div class="card" style="text-align:center;padding:26px 16px">
        <div style="font-size:36px">🔒</div><h2>Pengaturan Owner</h2>
        <p class="muted small">Ubah menu & harga, resep bahan, outlet, nomor WA, backup data.</p>
        <button class="btn pri blk" onclick="withPin(()=>vAtur(),'Buka pengaturan owner')">Masukkan PIN</button>
      </div>
      <div class="card"><b>Info perangkat</b>
        <div class="kv"><span>Outlet</span><b>${esc(S.deviceOutlet)}</b></div>
        <div class="kv"><span>Total transaksi tersimpan</span><b>${TX.length}</b></div>
        <div class="kv"><span>Menu diperbarui</span><b>${fDT(S.menuUpdatedAt)}</b></div>
      </div>
      ${syncCardHtml()}`;
    return;
  }
  if(!canEditGlobal()){ $('#main').innerHTML = limitedSettingsHtml(); return; }
  $('#main').innerHTML = syncCardHtml() + `
    <div class="row" style="margin-bottom:10px"><h2 class="grow" style="margin:0">Pengaturan Owner</h2><button class="btn sm" onclick="lockOwner()">🔒 Kunci</button></div>

    <div class="card"><b>Menu & harga</b>
      <p class="small muted">Gambar diambil dari folder <code>img/</code> di website, sesuai nama file di bawah tiap menu. Hilangkan centang "Tampil" untuk menyembunyikan menu sementara.</p>
      <div id="menuEd">${S.menu.map(m=>menuRowHtml(m)).join('')}</div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="btn" style="flex:1" onclick="addMenuRow()">+ Tambah menu</button>
        <button class="btn pri" style="flex:1" onclick="saveMenu()">Simpan menu</button>
      </div>
      <h3>Samakan menu ke outlet lain</h3>
      <p class="small muted" style="margin-top:0">Kirim file menu dari HP ini ke HP outlet lain (misalnya lewat WA), lalu di HP tujuan tekan <b>Impor file menu</b>.</p>
      <div style="display:flex;gap:8px">
        <button class="btn" style="flex:1" onclick="exportMenu()">📤 Kirim file menu</button>
        <button class="btn" style="flex:1" onclick="pickFile('menu')">📥 Impor file menu</button>
      </div>
    </div>

    <div class="card"><b>Resep bahan per minuman</b>
      <p class="small muted">Jumlah bubuk (pcs) yang otomatis terpotong untuk 1 minuman. Setiap minuman juga memotong 1 cup. Susu tidak dihitung di sini karena ditanya saat tutup shift.</p>
      <div class="rgrid rhead"><span></span>${POWDERS.map(p=>`<span>${POWDER_SHORT[p]}</span>`).join('')}</div>
      <div id="recEd">${S.menu.map(m=>`<div class="rgrid" data-id="${m.id}"><span>${esc(m.name)}</span>${POWDERS.map(p=>`<input class="inp" inputmode="numeric" data-p="${p}" value="${(m.recipe&&m.recipe[p])||''}" placeholder="0">`).join('')}</div>`).join('')}</div>
      <button class="btn pri blk" style="margin-top:10px" onclick="saveRecipes()">Simpan resep</button>
    </div>

    <div class="card"><b>Catatan cepat pesanan</b>
      <p class="small muted">Pisahkan dengan koma. Muncul sebagai tombol di keranjang (tidak mengubah harga).</p>
      <input class="inp" id="notesIn" value="${esc(S.notes.join(', '))}">
    </div>

    <div class="card"><b>Outlet</b>
      <label class="field" style="margin-top:8px"><span>Daftar outlet (satu per baris)</span><textarea class="inp" id="outIn" rows="3">${esc(S.outlets.join('\n'))}</textarea></label>
      <label class="field"><span>HP ini dipakai di outlet</span><select class="inp" id="devOut">${S.outlets.map(o=>`<option ${o===S.deviceOutlet?'selected':''}>${esc(o)}</option>`).join('')}</select></label>
    </div>

    <div class="card"><b>Umum</b>
      <label class="field" style="margin-top:8px"><span>Nama usaha</span><input class="inp" id="bizIn" value="${esc(S.businessName)}"></label>
      <label class="field"><span>Nomor WA owner (tujuan ringkasan shift)</span><input class="inp" id="waIn" inputmode="tel" placeholder="${DEFAULT_OWNER_WA}" value="${esc(ownerWa())}"></label>
      <label class="field"><span>PIN owner (4–6 angka)</span><input class="inp" id="pinIn" inputmode="numeric" value="${esc(S.pin)}"></label>
    </div>
    <button class="btn pri blk" style="margin-bottom:16px" onclick="saveGeneral()">Simpan pengaturan</button>

    <div class="card"><b>Backup & data</b>
      <p class="small muted">Data hanya tersimpan di HP ini. Backup rutin (misalnya seminggu sekali) supaya data aman kalau HP rusak atau data browser terhapus.</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <button class="btn" onclick="backup()">💾 Backup</button>
        <button class="btn" onclick="pickFile('restore')">♻️ Pulihkan</button>
        <button class="btn" onclick="exportCsv()">📊 Export CSV</button>
        <button class="btn dan" onclick="resetTx()">Hapus transaksi</button>
      </div>
    </div>`;
}
/* Gambar menu tertanam di folder img/ website.
   Nama file = nama menu huruf kecil, spasi jadi tanda "-", misal "Matcha OG" -> img/matcha-og.jpg
   Ekstensi yang dicoba berurutan: .png .jpg .jpeg .webp */
const IMG_EXT = ['png','jpg','jpeg','webp'];
const imgBase = name => 'img/' + slug(name);
function imgTag(name){ const b=imgBase(name); return `<img src="${b}.${IMG_EXT[0]}" data-b="${b}" data-i="0" alt="" loading="lazy" onerror="imgErr(this)">`; }
function imgErr(el){ const i=+el.dataset.i+1; if(i<IMG_EXT.length){ el.dataset.i=i; el.src=el.dataset.b+'.'+IMG_EXT[i]; } else el.remove(); }
function menuRowHtml(m){
  return `<div class="medit" data-id="${m.id}">
    <div class="thumb">${m.name?`<span>${esc(m.name.trim()[0].toUpperCase())}</span>${imgTag(m.name)}`:'–'}</div>
    <div>
      <input class="inp nm" value="${esc(m.name||'')}" placeholder="Nama menu" oninput="updFname(this)">
      <div class="r2">
        <input class="inp pr" inputmode="numeric" value="${m.price||''}" placeholder="Harga" style="flex:1;min-width:0">
        <label class="act"><input type="checkbox" class="ac" ${m.active!==false?'checked':''} style="width:18px;height:18px">Tampil</label>
        <button class="ico" onclick="this.closest('.medit').remove()">✕</button>
      </div>
      <div class="fname">File gambar: <code>${m.name?esc(imgBase(m.name))+'.png':'-'}</code></div>
    </div></div>`;
}
function updFname(el){ const v=el.value.trim(); el.closest('.medit').querySelector('.fname code').textContent = v? imgBase(v)+'.png' : '-'; }
function addMenuRow(){
  const id='m'+uid();
  $('#menuEd').insertAdjacentHTML('beforeend', menuRowHtml({id, name:'', price:'', active:true}));
  $('#menuEd').lastElementChild.querySelector('.nm').focus();
}
function saveMenu(){
  const rows=[...document.querySelectorAll('#menuEd .medit')]; const menu=[];
  for(const r of rows){
    const id=r.dataset.id, name=r.querySelector('.nm').value.trim(), price=parseInt(r.querySelector('.pr').value.replace(/\D/g,''))||0;
    if(!name) continue;
    if(price<=0){ toast(`Harga "${name}" belum diisi`); return; }
    const old=S.menu.find(x=>x.id===id);
    menu.push({id, name, price, active:r.querySelector('.ac').checked, recipe: (old&&old.recipe) || defaultRecipe(name)});
  }
  if(!menu.length){ toast('Minimal 1 menu'); return; }
  const prev=S.menu; S.menu=menu; S.menuUpdatedAt=Date.now();
  if(!save(K.settings,S)){ S.menu=prev; return; }
  CART=CART.filter(c=>menu.some(m=>m.id===c.id&&m.active)).map(c=>{const m=menu.find(x=>x.id===c.id); return {...c, name:m.name, price:m.price};});
  maybePushConfig(); toast('Menu disimpan'); render();
}
function saveRecipes(){
  document.querySelectorAll('#recEd .rgrid').forEach(row=>{
    const m=S.menu.find(x=>x.id===row.dataset.id); if(!m) return;
    m.recipe={};
    row.querySelectorAll('input').forEach(i=>{ const v=parseInt(i.value.replace(/\D/g,''))||0; if(v>0) m.recipe[i.dataset.p]=v; });
  });
  save(K.settings,S); maybePushConfig(); toast('Resep disimpan');
}
function saveGeneral(){
  const pin=$('#pinIn').value.replace(/\D/g,'');
  if(pin.length<4||pin.length>6){ toast('PIN harus 4–6 angka'); return; }
  const outs=$('#outIn').value.split('\n').map(s=>s.trim()).filter(Boolean);
  if(!outs.length){ toast('Minimal 1 outlet'); return; }
  S.outlets=[...new Set(outs)];
  const dv=$('#devOut').value; S.deviceOutlet = S.outlets.includes(dv)? dv : S.outlets[0];
  S.notes=$('#notesIn').value.split(',').map(s=>s.trim()).filter(Boolean);
  S.businessName=$('#bizIn').value.trim()||'Mamamatcha';
  S.ownerWa=$('#waIn').value.trim();
  S.pin=pin;
  save(K.settings,S); maybePushConfig(); pushStock(); if(window.SYNC) SYNC.resubscribe(); toast('Pengaturan disimpan'); render();
}

/* file helpers */
function stamp(){ const d=new Date(); return `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`; }
function slug(s){ return String(s).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''); }
async function shareOrDownload(name, content, type){
  const blob=new Blob([content],{type});
  try{
    const file=new File([blob],name,{type});
    if(navigator.canShare && navigator.canShare({files:[file]})){ await navigator.share({files:[file], title:name}); return; }
  }catch(e){ if(e && e.name==='AbortError') return; }
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name; document.body.appendChild(a); a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href); a.remove();},1000);
  toast('File tersimpan di folder Download');
}
function exportMenu(){
  const data={type:'mamamatcha-menu', exportedAt:Date.now(), businessName:S.businessName, notes:S.notes, menu:S.menu};
  shareOrDownload(`menu-${slug(S.businessName)}-${stamp()}.json`, JSON.stringify(data,null,1), 'application/json');
}
function backup(){
  const data={type:'mamamatcha-backup', exportedAt:Date.now(), settings:S, tx:TX, session:SESSION, shifts:SHIFTS, stock:STK, exp:EXP};
  shareOrDownload(`backup-${slug(S.businessName)}-${slug(S.deviceOutlet)}-${stamp()}.json`, JSON.stringify(data), 'application/json');
}
function exportCsv(){
  const q=v=>`"${String(v??'').replace(/"/g,'""')}"`;
  const rows=[['Tanggal','Jam','Outlet','Karyawan','Menu','Catatan','Qty','Harga','Subtotal','Metode','Total Transaksi','Status','ID']];
  TX.forEach(t=>t.items.forEach(i=>rows.push([fDate(t.ts),fTime(t.ts),t.outlet,t.employee,i.name,i.note,i.qty,i.price,i.qty*i.price,t.method,t.total,t.voided?'Dibatalkan':'OK',t.id])));
  EXP.forEach(e=>rows.push([fDate(e.ts),fTime(e.ts),e.outlet,e.employee,'PENGELUARAN: '+e.desc,'',1,-e.amount,-e.amount,'Tunai',-e.amount,e.voided?'Dihapus':'OK',e.id]));
  shareOrDownload(`penjualan-${slug(S.deviceOutlet)}-${stamp()}.csv`, '\ufeff'+rows.map(r=>r.map(q).join(',')).join('\n'), 'text/csv');
}
let fileMode='';
function pickFile(mode){ fileMode=mode; const f=$('#fileIn'); f.value=''; f.click(); }
$('#fileIn').addEventListener('change', e=>{
  const file=e.target.files[0]; if(!file) return;
  const rd=new FileReader();
  rd.onload=()=>{
    let d; try{ d=JSON.parse(rd.result); }catch(err){ toast('File tidak bisa dibaca'); return; }
    if(fileMode==='menu'){
      if(d.type!=='mamamatcha-menu'||!Array.isArray(d.menu)){ toast('Ini bukan file menu'); return; }
      sheet(shead('Impor menu?')+`<p>${d.menu.length} menu dari file tanggal ${fDT(d.exportedAt)} akan <b>menggantikan</b> menu di HP ini. Data transaksi tidak berubah.</p>
        <div class="small muted" style="margin-bottom:12px">${d.menu.filter(m=>m.active).map(m=>esc(m.name)+' '+rp(m.price)).join(' · ')}</div>
        <button class="btn pri blk" id="okImp">Ya, impor menu</button>`);
      $('#okImp').onclick=()=>{ S.menu=d.menu; if(Array.isArray(d.notes)) S.notes=d.notes; S.menuUpdatedAt=Date.now(); CART=[]; save(K.settings,S); ensureRecipes(); maybePushConfig(); closeSheet(); render(); toast('Menu diperbarui'); };
    } else if(fileMode==='restore'){
      if(d.type!=='mamamatcha-backup'||!d.settings){ toast('Ini bukan file backup'); return; }
      sheet(shead('Pulihkan backup?')+`<div class="notice bad">Semua data di HP ini akan <b>diganti</b> dengan isi backup (${(d.tx||[]).length} transaksi, dibuat ${fDT(d.exportedAt)}).</div>
        <button class="btn dan blk" id="okRes">Ya, pulihkan</button>`);
      $('#okRes').onclick=()=>{ S=d.settings; TX=d.tx||[]; SESSION=d.session||{employee:'',shiftStart:Date.now()}; SHIFTS=d.shifts||[]; STK=d.stock||emptyStock(); EXP=d.exp||[]; CART=[]; saveAll(); initialUpload(); closeSheet(); render(); toast('Data dipulihkan'); };
    }
  };
  rd.readAsText(file);
});
function resetTx(){
  sheet(shead('Hapus semua transaksi?')+`<div class="notice bad">Semua ${TX.length} transaksi, pengeluaran & riwayat shift di HP ini akan dihapus permanen. Sebaiknya <b>Backup</b> dulu.</div>
    <p class="small">Ketik <b>HAPUS</b> untuk konfirmasi:</p><input class="inp" id="cf" style="margin-bottom:10px">
    <button class="btn dan blk" onclick="if($('#cf').value.trim().toUpperCase()==='HAPUS'){TX=[];SHIFTS=[];EXP=[];saveAll();closeSheet();render();toast('Transaksi dihapus')}else toast('Ketik HAPUS dulu')">Hapus permanen</button>`);
}

/* ================= SINKRON ONLINE (sisi aplikasi) =================
   Semua data tetap disimpan dulu di HP. Fungsi push* di bawah hanya memasukkan data ke
   antrean (localStorage); modul sync.js yang mengirimnya ke Firebase saat ada internet. */
const menuLabel = m => m.name;
const BIZ = 'mamamatcha', PFX = 'mm_', UNIT_LABEL = 'cup';
const DASHBOARD_URL = 'https://zakyarkan.github.io/mama-matcha/owner.html';
const DEVICE_ID = (()=>{ try{ let d=localStorage.getItem(PFX+'device'); if(!d){ d='d'+uid(); localStorage.setItem(PFX+'device',d); } return d; }catch(e){ return 'dtemp'; } })();
const slugKey = s => String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || 'outlet';
const outletKey = () => slugKey(S.deviceOutlet);
const dayKey = ts => { const d=new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; };
const bizPath = (...a) => ['biz',BIZ,...a].join('/');
const clean = o => JSON.parse(JSON.stringify(o));   // Firestore menolak nilai undefined
let SYNC_N=0, SYNC_STATE=null;
// Peran HP: 'owner' = HP pribadi owner / uji coba (penjualan TIDAK dikirim, hanya menu), 'outlet' = HP kasir outlet
const devRole = () => { try{ return localStorage.getItem(PFX+'devrole')||''; }catch(e){ return ''; } };
const isOwnerPhone = () => devRole()==='owner';

function syncPushMany(items){
  // HP owner/uji coba hanya mengirim menu & pengaturan, supaya data uji coba tidak tercampur dengan outlet
  if(isOwnerPhone()) items=items.filter(it=>it && it.path.includes('/meta/'));
  if(!items.filter(Boolean).length) return;
  try{
    const q=JSON.parse(localStorage.getItem(PFX+'syncq')||'[]');
    const idx=new Map(q.map((x,i)=>[x.path,i]));
    items.filter(Boolean).forEach(({path,data})=>{
      const seq=Date.now()*1000+(SYNC_N++%1000);
      if(idx.has(path)){ const i=idx.get(path); q[i]={path, data:{...q[i].data, ...data}, seq}; }
      else { idx.set(path,q.length); q.push({path,data,seq}); }
    });
    localStorage.setItem(PFX+'syncq', JSON.stringify(q));
  }catch(e){ console.warn('[sync] antrean', e); }
  window.dispatchEvent(new Event('syncq'));
}
const syncPush = (path,data) => syncPushMany([{path,data}]);
const tag = o => clean({...o, outletKey:outletKey(), deviceId:DEVICE_ID});
const txItem    = t => ({path:bizPath('tx',t.id), data:tag({...t, voidBy:undefined})});
const expItem   = e => ({path:bizPath('exp',e.id), data:tag(e)});
const shiftItem = x => ({path:bizPath('shifts',x.id), data:tag(x)});
function logItem(l){ if(!l.id) l.id=uid(); return {path:bizPath('stocklog',l.id), data:tag({...l, outlet:l.outlet||S.deviceOutlet})}; }
/* ---------- STOK BERSAMA PER OUTLET ----------
   Stok satu outlet = angka stok awal/koreksi terakhir (dari HP mana pun atau dashboard)
   + perubahan sesudahnya dari HP ini + dari HP lain di outlet yang sama + kiriman stok owner.
   Setiap HP mengirim jumlah perubahannya sendiri (d) sejak stok awal/koreksi itu. */
const shOf = (k=outletKey()) => { STK.sh=STK.sh||{}; return STK.sh[k] || (STK.sh[k]={base:null, peers:{}, inboxTs:0}); };
const sameOutlet = (o,k) => slugKey(o||S.deviceOutlet)===k;
// Outlet resmi wajib isi stok awal sebelum berjualan; "outlet lain" (event) boleh tanpa stok
const needStockInit = () => !STK.init && S.outlets.includes(S.deviceOutlet);
function zeroD(){ const d={}; STOCK_ITEMS.forEach(x=>{ d[x.id]=0; }); return d; }
function addTo(q,u,sign=1){ Object.entries(u||{}).forEach(([i,v])=>{ q[i]=(q[i]||0)+sign*(+v||0); }); return q; }
function ownDelta(k, since){   // perubahan stok dari HP ini sendiri (penjualan, batal, tambah stok, pemakaian susu)
  const d=zeroD();
  TX.forEach(t=>{
    if(!t.use || !sameOutlet(t.outlet,k)) return;
    if(t.ts>since) addTo(d,t.use,-1);
    if(t.voided && (t.voidTs||t.ts)>since) addTo(d,t.use,+1);
  });
  STK.log.forEach(l=>{ if(!l.src && (l.type==='in'||l.type==='usage') && sameOutlet(l.outlet,k) && l.ts>since) addTo(d,l.changes); });
  return d;
}
function inboxDelta(k, since){ // stok tambahan yang dikirim owner dari dashboard
  const d={};
  STK.log.forEach(l=>{ if(l.src==='inbox' && l.type==='in' && l.ok===k && l.ts>since) addTo(d,l.changes); });
  return d;
}
function calcQty(k){
  const sh=shOf(k), b=sh.base; if(!b) return null;
  const q=addTo({...b.qty}, ownDelta(k,b.ts));
  addTo(q, inboxDelta(k,b.ts));
  Object.entries(sh.peers||{}).forEach(([dev,p])=>{ if(dev!==DEVICE_ID && p.baseId===b.id) addTo(q,p.d); });
  return q;
}
function recalcStock(){
  if(!S.deviceOutlet){ STK.init=false; STK.qty={}; return; }
  const q=calcQty(outletKey());
  STK.init=!!q; STK.qty=q||{};
}
// Pakai angka stok awal/koreksi yang paling baru
function takeBase(k, b){
  if(!b || !b.id || !b.qty) return false;
  const sh=shOf(k);
  if(sh.base && (sh.base.id===b.id || (sh.base.ts||0)>=(b.ts||0))) return false;
  sh.base={id:b.id, ts:b.ts||Date.now(), type:b.type||'init', qty:{...b.qty}, by:b.by||'-'};
  if(b.low) STK.low={...STK.low, ...b.low};
  return true;
}
const baseItem = (outlet,b) => ({path:bizPath('outlets',slugKey(outlet),'stockbase',b.id), data:clean({...b, outlet, outletKey:slugKey(outlet), deviceId:DEVICE_ID})});
function stockItemDoc(outlet=S.deviceOutlet){
  // HP yang belum punya stok awal untuk outlet ini (mis. HP owner) tidak mengirim stok
  if(!outlet) return null;
  const k=slugKey(outlet), b=shOf(k).base;
  if(!b) return null;
  const q=calcQty(k)||{};
  return {path:bizPath('outletStock',`${k}_${DEVICE_ID}`), data:clean({outlet, outletKey:k, deviceId:DEVICE_ID, init:true, baseId:b.id, baseTs:b.ts, d:ownDelta(k,b.ts),
    items:STOCK_ITEMS.map(x=>({id:x.id, name:x.name, unit:x.unit, qty:q[x.id]||0, low:stockLow(x.id)})), updatedAt:Date.now()})};
}
function refreshStockView(){ recalcStock(); if(['kasir','stok'].includes(VIEW)) render(); else renderHeader(); }
// Stok awal/koreksi terbaru untuk outlet ini (dari HP lain atau dashboard)
function onBase(b, k){
  if(!b || !b.id) return;
  if(!takeBase(k, b)) return;
  if(!STK.log.some(l=>l.id===b.id))
    STK.log.push({id:b.id, ts:b.ts, type:b.type==='adjust'?'adjust':'init', by:b.by||'-', changes:{...b.qty}, note:b.note||'', outlet:b.outlet||S.deviceOutlet, src:'base', ok:k});
  saveStock();
  if(k===outletKey()){
    syncPushMany([stockItemDoc()]);   // kirim ulang perubahan HP ini terhadap angka acuan yang baru
    refreshStockView();
    if(b.deviceId!==DEVICE_ID) toast(`Stok ${esc(S.deviceOutlet)} diperbarui (${b.type==='adjust'?'koreksi':'stok awal'} oleh ${esc(b.by||'-')})`, 3000);
  }
}
// Perubahan stok dari HP lain di outlet yang sama
function onPeers(list, k){
  const sh=shOf(k), peers={};
  (list||[]).forEach(p=>{ if(p && p.deviceId && p.deviceId!==DEVICE_ID && p.baseId) peers[p.deviceId]={baseId:p.baseId, d:p.d||{}, at:p.updatedAt||0}; });
  if(JSON.stringify(peers)===JSON.stringify(sh.peers||{})) return;
  sh.peers=peers; save(K.stock,STK);
  if(k===outletKey()) refreshStockView();
}
function usageLogsBetween(a,b,outlet){   // pemakaian manual (mis. susu) yang dicatat di riwayat stok
  const u={};
  STK.log.filter(l=>l.type==='usage' && l.ts>=a && l.ts<b && (!outlet || sameOutlet(l.outlet,slugKey(outlet)))).forEach(l=>Object.entries(l.changes||{}).forEach(([k,v])=>{ u[k]=(u[k]||0)-v; }));
  return u;
}
// Ringkasan harian HP ini — owner membaca ringkasan ini, bukan semua transaksi (hemat kuota gratis)
function dayItem(ts, outlet=S.deviceOutlet){
  // hanya transaksi & pengeluaran milik outlet ini (HP bisa pindah outlet di tengah hari)
  const a=sod(ts), allTX=TX, allEXP=EXP; let r;
  TX=TX.filter(t=>(t.outlet||outlet)===outlet); EXP=EXP.filter(e=>(e.outlet||outlet)===outlet);
  // daftar pembatalan untuk dashboard owner: apa, berapa, siapa, jam berapa
  const voids=TX.filter(t=>t.voided && t.ts>=a && t.ts<a+DAY).map(t=>({id:t.id, ts:t.ts, voidTs:t.voidTs||0, total:t.total, method:t.method, employee:t.employee||'-', voidBy:t.voidBy||'-',
    items:(t.items||[]).map(i=>`${i.qty}× ${i.name}`).join(', ')}));
  try{ r=summarize(a,a+DAY); } finally { TX=allTX; EXP=allEXP; }
  const use={...zeroD(), ...sumUse(r.list)}, key=slugKey(outlet);   // semua bahan ditulis (0 juga) supaya angka lama di server tertimpa
  Object.entries(usageLogsBetween(a,a+DAY,outlet)).forEach(([k,v])=>{ use[k]=(use[k]||0)+v; });
  return {path:bizPath('daily',`${dayKey(a)}_${key}_${DEVICE_ID}`), data:clean({
    date:dayKey(a), outlet, outletKey:key, deviceId:DEVICE_ID, unit:UNIT_LABEL,
    omzet:r.omzet, count:r.count, cups:r.cups, voided:r.voided, byMethod:r.byMethod,
    items:r.items.map(([name,v])=>({name, qty:v.qty, sum:v.sum})),
    emps:r.emps.map(([name,v])=>({name, sum:v.sum, n:v.n, cups:v.cups})),
    expense:r.expense, exps:r.exps.map(e=>({desc:e.desc, amount:e.amount, ts:e.ts, employee:e.employee})), voids,
    use, updatedAt:Date.now()})};
}
const pushTx    = t => syncPushMany([txItem(t), dayItem(t.ts, t.outlet||S.deviceOutlet), stockItemDoc()]);
const pushVoid  = t => syncPushMany([{path:bizPath('tx',t.id), data:{voided:true, voidTs:t.voidTs}}, dayItem(t.ts, t.outlet||S.deviceOutlet), stockItemDoc(t.outlet||S.deviceOutlet)]);
const pushExp   = e => syncPushMany([expItem(e), dayItem(e.ts, e.outlet||S.deviceOutlet)]);
const pushShift = x => syncPush(shiftItem(x).path, shiftItem(x).data);
const pushStockLog = (l, dayTs) => syncPushMany([logItem(l), stockItemDoc(l.outlet||S.deviceOutlet), ...(dayTs?[dayItem(dayTs, l.outlet||S.deviceOutlet)]:[])]);
const pushStock = () => syncPushMany([stockItemDoc()]);

// Menu & pengaturan bersama: hanya HP yang login owner yang boleh mengirim
function configDoc(){ return clean({businessName:S.businessName, menu:S.menu, notes:S.notes, outlets:S.outlets, employees:S.employees, ownerWa:S.ownerWa, pin:S.pin, perPorsi:S.perPorsi, updatedAt:Date.now()}); }
function pushConfig(){ const c=configDoc(); S.cfgAt=c.updatedAt; save(K.settings,S); syncPush(bizPath('meta','config'), c); }
const isOwnerDevice = () => !!(window.SYNC && window.SYNC.isOwner());
function maybePushConfig(){ if(isOwnerDevice()) pushConfig(); }
// Sebelum HP pernah tersambung, pengaturan masih bisa diubah lokal seperti dulu
// Setelah HP pernah tersambung, menu, harga, outlet, WA & PIN hanya diubah dari Dashboard Owner
const canEditGlobal = () => !localStorage.getItem(PFX+'sync_init');
function applyConfig(cfg){
  if(!cfg || !cfg.updatedAt || cfg.updatedAt <= (S.cfgAt||0)) return;
  ['businessName','menu','notes','outlets','employees','ownerWa','pin','perPorsi'].forEach(k=>{ if(cfg[k]!==undefined) S[k]=cfg[k]; });
  S.cfgAt=cfg.updatedAt; S.menuUpdatedAt=cfg.updatedAt;
  if(typeof ensureRecipes==='function') ensureRecipes();
  save(K.settings,S);
  CART=CART.filter(c=>S.menu.some(m=>m.id===c.id && m.active)).map(c=>{ const m=S.menu.find(x=>x.id===c.id); return {...c, name:menuLabel(m), price:m.price}; });
  render(); refreshPick(); toast('Menu & pengaturan diperbarui dari owner', 3000);
  ensureOutlet();
}
// Kiriman stok dari owner (dashboard) untuk outlet HP ini
const inboxSince = () => shOf().inboxTs || 0;
function applyInbox(ev){
  STK.inboxIds=STK.inboxIds||[];
  if(!ev || !ev.id || STK.inboxIds.includes(ev.id)) return;
  const k=ev._ok||outletKey(), ch=ev.changes||{}, sh=shOf(k), by='Owner (jarak jauh)', ts=ev.ts||Date.now();
  const entry={id:ev.id, ts, type:ev.type, by, changes:ch, note:ev.note||'', src:'inbox', ok:k, outlet:k===outletKey()?S.deviceOutlet:(ev.outlet||'')};
  let fresh=true;
  if(ev.type!=='in') fresh=takeBase(k, {id:ev.id, ts, type:ev.type, qty:ch, low:ev.low, by});  // stok awal / koreksi dari owner
  if(fresh && !STK.log.some(l=>l.id===ev.id)) STK.log.push(entry);
  STK.inboxIds=[...STK.inboxIds, ev.id].slice(-300);
  sh.inboxTs=Math.max(sh.inboxTs||0, ts);
  saveStock();
  if(k===outletKey()){
    syncPushMany([stockItemDoc()]); refreshStockView();
    if(fresh) toast(ev.type==='in'?'Owner menambahkan stok':'Owner mengatur stok outlet ini', 3000);
  }
}
function initialUpload(){
  let ch=false; STK.log.forEach(l=>{ if(!l.id){ l.id=uid(); ch=true; } }); if(ch) saveStock();
  const days=new Map([...TX, ...EXP].map(x=>{ const o=x.outlet||S.deviceOutlet; return [sod(x.ts)+'|'+o, [sod(x.ts), o]]; }));
  syncPushMany([...TX.map(txItem), ...EXP.map(expItem), ...SHIFTS.map(shiftItem), ...STK.log.filter(l=>!l.src).map(logItem), ...[...days.values()].map(([d,o])=>dayItem(d,o)), stockItemDoc()]);
}
function onSyncStatus(st){
  SYNC_STATE=st; renderSyncBadge();
  const c=document.getElementById('syncCard'); if(c) c.outerHTML=syncCardHtml();
}
function renderSyncBadge(){
  const el=document.getElementById('syncChip'); if(!el) return;
  const st=SYNC_STATE; let t, cls='';
  if(!st) { t='☁️ …'; }
  else if(!navigator.onLine){ t='☁️ offline'+(st.pending?` · ${st.pending}`:''); cls='warn'; }
  else if(!st.user){ t='☁️ menyambung'; }
  else if(isOwnerPhone()){ t='☁️ HP owner'; }
  else if(st.pending){ t=`☁️ ${st.pending} antre`; }
  else t='☁️ ✓';
  el.textContent=t; el.className='chip'+(cls?' '+cls:'');
}
function syncCardHtml(){
  const st=SYNC_STATE||{};
  const stat = !window.SYNC ? 'Belum aktif (buka sekali saat online)' : !navigator.onLine ? 'Offline — data disimpan di HP' : !st.user ? 'Menyambung…' : st.pending ? 'Mengirim data…' : 'Tersambung ✓';
  return `<div class="card" id="syncCard"><b>☁️ Sinkron online</b>
    <div class="kv"><span>Status</span><b>${stat}</b></div>
    <div class="kv"><span>Menunggu dikirim</span><b>${st.pending||0} data</b></div>
    <div class="kv"><span>Terakhir terkirim</span><b>${st.lastSync?fDT(st.lastSync):'-'}</b></div>
    <div class="kv"><span>HP ini</span><b>${isOwnerPhone()?'📱 HP owner / uji coba':esc(S.deviceOutlet)} · ${DEVICE_ID.slice(-5)}</b></div>
    ${isOwnerPhone()?`<div class="notice ok" style="margin-top:8px">Penjualan, stok & shift di HP ini <b>tidak dikirim</b> ke dashboard (aman untuk uji coba). Hanya menu & pengaturan yang dikirim.</div>`:''}
    ${st.error?`<div class="notice warn" style="margin-top:8px">${esc(st.error)}</div>`:''}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
      <button class="btn sm" onclick="window.SYNC?SYNC.flush():toast('Modul sinkron belum siap, cek internet')">Sinkron sekarang</button>
      ${st.owner ? `<button class="btn sm" onclick="SYNC.logoutOwner()">Keluar owner</button>`
                 : `<button class="btn sm pri" onclick="window.SYNC?SYNC.loginOwner():toast('Modul sinkron belum siap, cek internet')">Login owner (Google)</button>`}
      <a class="btn sm" href="${DASHBOARD_URL}" target="_blank" rel="noopener">📊 Dashboard owner</a>
      ${isOwnerPhone()?`<button class="btn sm" onclick="askDeviceRole(true)">Jadikan HP outlet</button>`
                      :(st.owner?`<button class="btn sm" onclick="askDeviceRole(true)">Jadikan HP owner / uji coba</button>`:'')}
    </div>
    ${st.owner?`<p class="small muted" style="margin:10px 0 0">Masuk sebagai owner. Menu, harga, outlet, nomor WA & PIN diubah dari <b>Dashboard Owner</b> dan langsung berlaku di semua HP.</p>`:''}
  </div>`;
}
function saveDeviceOutlet(){
  const v=$('#devOut2').value; if(!S.outlets.includes(v)) return;
  S.deviceOutlet=v; save(K.settings,S); pushStock(); if(window.SYNC) SYNC.resubscribe();
  toast('Outlet HP ini: '+v); render();
}
function limitedSettingsHtml(){
  return `<div class="row" style="margin-bottom:10px"><h2 class="grow" style="margin:0">Pengaturan</h2><button class="btn sm" onclick="lockOwner()">🔒 Kunci</button></div>
    ${syncCardHtml()}
    <div class="notice ok">Menu, harga, ${typeof saveRecipes==='function'?'resep bahan':'pemakaian bahan'}, daftar outlet, nomor WA & PIN diatur owner dari <b>Dashboard Owner</b> dan otomatis terkirim ke HP ini.</div>
    <div class="card"><b>HP ini dipakai di outlet</b>
      <select class="inp" id="devOut2" style="margin:8px 0">${S.outlets.map(o=>`<option ${o===S.deviceOutlet?'selected':''}>${esc(o)}</option>`).join('')}</select>
      <button class="btn pri blk" onclick="saveDeviceOutlet()">Simpan outlet</button>
    </div>
    <div class="card"><b>Backup & data</b>
      <p class="small muted">Data juga tersimpan di server saat online. Backup tetap disarankan sesekali.</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <button class="btn" onclick="backup()">💾 Backup</button>
        <button class="btn" onclick="pickFile('restore')">♻️ Pulihkan</button>
        <button class="btn" onclick="exportCsv()">📊 Export CSV</button>
      </div>
    </div>`;
}
// Ditanyakan saat login owner: HP ini HP pribadi owner (uji coba) atau HP outlet?
function askDeviceRole(force){
  if(!force && devRole()) return;
  sheet(shead('HP ini dipakai untuk apa?', !!force)+`<p class="small" style="margin-top:0">Supaya data uji coba tidak tercampur dengan outlet di Dashboard Owner.</p>
    <button class="list-btn" onclick="setDeviceRole('owner')"><span>📱 <b>HP pribadi owner / uji coba</b><div class="small muted" style="font-weight:400">Penjualan, stok & shift di HP ini tidak dikirim. Hanya menu & pengaturan.</div></span></button>
    <button class="list-btn" onclick="setDeviceRole('outlet')"><span>🏪 <b>HP kasir outlet</b> (${esc(S.deviceOutlet)})<div class="small muted" style="font-weight:400">Semua penjualan dikirim ke dashboard seperti biasa.</div></span></button>`, {locked:!force});
}
function setDeviceRole(role){
  try{ localStorage.setItem(PFX+'devrole', role); }catch(e){}
  if(role==='owner'){ // buang antrean data penjualan HP ini (menu & pengaturan tetap dikirim)
    try{ const q=JSON.parse(localStorage.getItem(PFX+'syncq')||'[]').filter(x=>x.path.includes('/meta/')); localStorage.setItem(PFX+'syncq', JSON.stringify(q)); }catch(e){}
  } else initialUpload();
  closeSheet(); render(); renderSyncBadge();
  if(!SESSION.employee) pickEmployee(false);   // layar nama sempat tertutup pertanyaan ini
  toast(role==='owner'?'HP ini ditandai HP owner — data uji coba tidak dikirim':'HP ini ditandai HP outlet', 3000);
  const c=document.getElementById('syncCard'); if(c) c.outerHTML=syncCardHtml();
}
window.SYNC_APP = { biz:BIZ, prefix:PFX, outletKey, inboxSince, onInbox:applyInbox, onBase, onPeers, onConfig:applyConfig, onStatus:onSyncStatus, initialUpload, toast, onOwnerLogin:()=>askDeviceRole(false) };
window.addEventListener('online', renderSyncBadge); window.addEventListener('offline', renderSyncBadge);


/* ================= MULAI RESMI & PILIH OUTLET ================= */
// Semua data sebelum waktu ini adalah uji coba dan dihapus sekali (di HP ini & di server lewat Dashboard Owner)
const RESET_AT = 1796806067776;
const OFFICIAL_OUTLETS = ['Outlet Parakan', 'Outlet Alun-alun'];
function officialReset(){
  try{ if(+localStorage.getItem(PFX+'reset_at')===RESET_AT) return; }catch(e){ return; }
  TX=TX.filter(t=>t.ts>=RESET_AT); EXP=EXP.filter(e=>e.ts>=RESET_AT); SHIFTS=SHIFTS.filter(x=>(x.end||0)>=RESET_AT);
  const keepStock = STK.init && STK.log.some(l=>l.ts>=RESET_AT && (l.type==='init'||l.type==='adjust'));
  if(!keepStock){ STK=emptyStock(); }
  if((SESSION.shiftStart||0)<RESET_AT) SESSION.shiftStart=RESET_AT;
  S.outlets=[...OFFICIAL_OUTLETS]; if(!S.outlets.includes(S.deviceOutlet)) S.deviceOutlet='';
  CART=[];
  try{ // antrean kirim: buang data uji coba yang belum terkirim; ringkasan & stok nanti dihitung ulang
    const q=JSON.parse(localStorage.getItem(PFX+'syncq')||'[]').filter(x=>{
      const p=x.path, d=x.data||{}, id=p.split('/').pop();
      if(/\/(daily|outletStock)\//.test(p)) return false;
      if(/\/tx\//.test(p)) return TX.some(t=>t.id===id);
      if(/\/exp\//.test(p)) return EXP.some(e=>e.id===id);
      if(/\/shifts\//.test(p)) return SHIFTS.some(s=>s.id===id);
      if(/\/stocklog\//.test(p)) return (d.ts||0)>=RESET_AT;
      return true;
    });
    localStorage.setItem(PFX+'syncq', JSON.stringify(q));
  }catch(e){}
  saveAll();
  try{ localStorage.setItem(PFX+'reset_at', String(RESET_AT)); }catch(e){}
}
const outletValid = () => !!S.deviceOutlet && (S.outlets.includes(S.deviceOutlet) || S.deviceOutlet===S.otherOutlet);
// Karyawan memilih outletnya sendiri (tanpa PIN). Kalau hanya ada 1 outlet, langsung dipilihkan.
function ensureOutlet(){
  if(outletValid()) return false;
  if(document.getElementById('pkOut')){ refreshPick(); return true; }   // layar pilih sudah terbuka: cukup diperbarui
  pickEmployee(false);   // outlet HP ini sudah tidak ada di daftar: pilih ulang nama & outlet
  return true;
}
function setOutlet(o, silent){
  S.deviceOutlet=o; save(K.settings,S);
  syncPushMany([dayItem(Date.now()), stockItemDoc()]);
  if(window.SYNC) SYNC.resubscribe();
  if(!silent){ closeSheet(); toast('Outlet HP ini: '+o); render(); if(!SESSION.employee) pickEmployee(false); }
}

// "Outlet 1" (nama sementara sebelum mulai resmi) = outlet resmi pertama. Dipindahkan sekali, ringkasan dihitung ulang.
function migrateOutlet1(){
  try{ if(localStorage.getItem(PFX+'mig_o1')) return; }catch(e){ return; }
  const OLD='Outlet 1', NEW=OFFICIAL_OUTLETS[0], days=new Set();
  [...TX, ...EXP].forEach(x=>{ if(x.outlet===OLD){ x.outlet=NEW; days.add(sod(x.ts)); } });
  const sh=SHIFTS.filter(x=>x.outlet===OLD); sh.forEach(x=>{ x.outlet=NEW; });
  if(S.deviceOutlet===OLD) S.deviceOutlet=NEW;
  if(!Array.isArray(S.employees) || !S.employees.length || S.employees.includes('Karyawan 1')) S.employees=[...DEFAULT_EMPLOYEES];
  saveAll();
  const items=[]; days.forEach(d=>{ items.push(dayItem(d,OLD), dayItem(d,NEW)); }); // ringkasan lama jadi 0, ringkasan resmi berisi semuanya
  sh.forEach(x=>items.push(shiftItem(x)));
  items.push(stockItemDoc());
  syncPushMany(items);
  if(window.SYNC) SYNC.resubscribe();
  try{ localStorage.setItem(PFX+'mig_o1','1'); }catch(e){}
}

// Pindah dari stok per HP ke stok bersama per outlet (sekali). Stok awal/koreksi terakhir di HP ini jadi angka acuan.
function migrateShared(){
  try{ if(localStorage.getItem(PFX+'mig_sh')) return; }catch(e){ return; }
  const k=outletKey();
  STK.log.forEach(l=>{
    if(!l.src && l.by==='Owner (jarak jauh)'){ l.src='inbox'; l.ok=k; }
    if(!l.outlet && S.deviceOutlet) l.outlet=S.deviceOutlet;
  });
  if(S.deviceOutlet){
    const sh=shOf(k); sh.inboxTs=Math.max(sh.inboxTs||0, STK.inboxTs||0);
    const last=STK.log.filter(l=>(l.type==='init'||l.type==='adjust') && l.ts>=RESET_AT).sort((a,b)=>b.ts-a.ts)[0];
    if(STK.init && last){
      const b={id:last.id||uid(), ts:last.ts, type:last.type, qty:{...last.changes}, by:last.by||'-', note:last.note||''};
      if(takeBase(k,b)) syncPushMany([baseItem(S.deviceOutlet,b), stockItemDoc()]);
    }
  }
  try{ // kiriman owner tidak perlu dikirim balik oleh tiap HP (dulu bisa ditolak server karena sudah ada)
    const own=new Set(STK.log.filter(l=>l.src).map(l=>l.id));
    const q=JSON.parse(localStorage.getItem(PFX+'syncq')||'[]').filter(x=>!(x.path.includes('/stocklog/') && own.has(x.path.split('/').pop())));
    localStorage.setItem(PFX+'syncq', JSON.stringify(q));
  }catch(e){}
  delete STK.inboxTs; recalcStock(); saveStock();
  try{ localStorage.setItem(PFX+'mig_sh','1'); }catch(e){}
}

/* ================= START ================= */
officialReset();
migrateOutlet1();
migrateShared();
(function pushVoidLists(){ // V.1.1: ringkasan harian kini membawa daftar pembatalan
  try{ if(localStorage.getItem(PFX+'mig_v11')) return; }catch(e){ return; }
  const days=new Map(TX.filter(t=>t.voided).map(t=>{ const o=t.outlet||S.deviceOutlet; return [sod(t.ts)+'|'+o, [sod(t.ts), o]]; }));
  syncPushMany([...days.values()].map(([d,o])=>dayItem(d,o)));
  try{ localStorage.setItem(PFX+'mig_v11','1'); }catch(e){}
})();
autoCloseShift();
render();
setInterval(checkNewDay, 30000);
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState==='visible') checkNewDay(); });
if(SESSION.employee && SESSION.loginDay!==dayKey(Date.now())){ SESSION.employee=''; save(K.session,SESSION); render(); }
if(!SESSION.employee) pickEmployee(false); else if(!ensureOutlet()) checkPendingSusu();
/* ---------- pasang aplikasi dari Chrome ---------- */
var INSTALL=null;   // var: dipakai render() sebelum baris ini dijalankan
function isStandalone(){ return matchMedia('(display-mode: standalone)').matches || navigator.standalone===true; }
window.addEventListener('beforeinstallprompt', e=>{ e.preventDefault(); INSTALL=e; if(VIEW==='kasir') render(); });
window.addEventListener('appinstalled', ()=>{ INSTALL=null; toast('Aplikasi terpasang. Buka dari layar utama HP.', 3500); render(); });
function installBanner(){
  if(!INSTALL || isStandalone()) return '';
  try{ if(localStorage.getItem(PFX+'noinstall')===dayKey(Date.now())) return ''; }catch(e){}
  return `<div class="notice ok">📲 <b>Pasang aplikasi ini di HP</b> supaya bisa dibuka langsung dari layar utama, termasuk saat offline.
    <div style="margin-top:8px;display:flex;gap:8px"><button class="btn sm pri" onclick="doInstall()">Pasang aplikasi</button><button class="btn sm" onclick="hideInstall()">Nanti</button></div></div>`;
}
function doInstall(){ if(!INSTALL) return; INSTALL.prompt(); INSTALL.userChoice.finally(()=>{ INSTALL=null; render(); }); }
function hideInstall(){ try{ localStorage.setItem(PFX+'noinstall', dayKey(Date.now())); }catch(e){} render(); }

if('serviceWorker' in navigator && location.protocol.startsWith('http')){
  window.addEventListener('load', ()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
}
try{ if(navigator.storage && navigator.storage.persist) navigator.storage.persist(); }catch(e){}
