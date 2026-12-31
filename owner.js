/* Dashboard owner: memantau Mamamatcha & Tahu Kocek dari satu halaman.
   Membaca ringkasan harian, stok tiap outlet, dan shift terakhir dari Firebase,
   serta bisa mengirim stok ke outlet dari jarak jauh. */
import {
  initializeApp, getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut,
  getFirestore, doc, collection, setDoc, getDoc, getDocs, writeBatch, query, where, orderBy, limit
} from './firebase.js';

const app = initializeApp({
  apiKey: "AIzaSyDhBWamVyb09mN3xOH6o0BgM4plzGIUtyY",
  authDomain: "kasir-usaha-92940.firebaseapp.com",
  projectId: "kasir-usaha-92940",
  storageBucket: "kasir-usaha-92940.firebasestorage.app",
  messagingSenderId: "625136089977",
  appId: "1:625136089977:web:a3aa47dc70674ca4d00da8"
});
// Daftar akun Google owner (harus sama dengan daftar di firestore.rules & sync.js)
const OWNER_EMAILS = ['zakyarkant@gmail.com', 'uniquenunik44@gmail.com'];
const auth = getAuth(app), db = getFirestore(app);

const BIZ = {
  mamamatcha: {name:'Mamamatcha', unit:'cup', cls:'',
    items:[['cup','Cup','pcs'],['matcha','Bubuk matcha','pcs'],['strawberry','Bubuk strawberry','pcs'],['taro','Bubuk taro','pcs'],
           ['chocolate','Bubuk chocolate','pcs'],['redvelvet','Bubuk red velvet','pcs'],['uht','Susu UHT','bungkus'],['skm','Susu kental manis','kaleng']]},
  tahukocek: {name:'Tahu Kocek JIGOR', unit:'porsi', cls:'tk', items:[['sterofoam','Sterofoam','pcs'],['tahu','Tahu','pcs']]}
};
const METHODS=['Tunai','QRIS','Transfer'];
// Mulai resmi: semua data sebelum waktu ini adalah uji coba dan dihapus sekali dari server
const RESET_AT = 1796806067776;
const OFFICIAL = { mamamatcha:['Outlet Parakan','Outlet Alun-alun'], tahukocek:['Outlet LP'] };
const DEFAULT_EMP = ['Lanang','Radit','Gufron','Indah'];
// "Outlet 1" = nama sementara sebelum mulai resmi → ditampilkan sebagai outlet resmi pertama
const alias = (biz, o) => (o==='Outlet 1' ? OFFICIAL[biz][0] : o);
// Menu bawaan (dipakai hanya kalau server belum punya menu)
const POWDERS=[['matcha','Matcha'],['strawberry','Straw'],['taro','Taro'],['chocolate','Choco'],['redvelvet','R.Velvet']];
const MM_RECIPE={'matcha og':{matcha:1},'strawberry cream matcha':{matcha:1,strawberry:1},'matcha cookies':{matcha:1},'choco matcha':{matcha:1,chocolate:1},'matcha cloud':{matcha:1},'honey matcha':{matcha:1},'coconut matcha':{matcha:1},'milk tea':{},'red velvet cloud':{matcha:1,redvelvet:1},'taro punch matcha':{matcha:1,taro:1},'pistachio matcha':{matcha:1},'pure matcha':{matcha:1},'chocolate':{chocolate:1},'strawberry':{strawberry:1},'taro':{taro:1},'red velvet':{redvelvet:1}};
const DEFAULTS = {
  mamamatcha: { businessName:'Mamamatcha', ownerWa:'088297788683', pin:'2903', notes:['Less sugar','Less ice','No ice'],
    menu:[['Matcha OG',13000],['Strawberry Cream Matcha',16000],['Matcha Cookies',16000],['Choco Matcha',16000],['Matcha Cloud',15000],['Honey Matcha',15000],['Coconut Matcha',15000],['Milk Tea',16000],['Red Velvet Cloud',18000],['Taro Punch Matcha',18000],['Pistachio Matcha',18000],['Pure Matcha',10000],['Chocolate',10000],['Strawberry',10000],['Taro',10000],['Red Velvet',10000]]
      .map(([name,price],i)=>({id:'m'+(i+1), name, price, active:true, recipe:{...(MM_RECIPE[name.toLowerCase()]||{})}})) },
  tahukocek: { businessName:'Tahu Kocek JIGOR', ownerWa:'088297788683', pin:'2903', notes:['Dibungkus','Makan di sini'], perPorsi:{sterofoam:1, tahu:3},
    menu:[['Cabe 0','Asin Gurih',0],['Cabe 1','Pedas Santai',1],['Cabe 2','Pedas Nagih',2],['Cabe 3','Pedas Nampol',3],['Cabe 4','Pedas Gila',4],['Cabe 5','Pedas Tobat',5]]
      .map(([name,label,heat],i)=>({id:'t'+i, name, label, price:10000, heat, active:true})) }
};
/* ---------- pasang dashboard sebagai aplikasi (Chrome) ---------- */
let INSTALL=null;
window.addEventListener('beforeinstallprompt', e=>{ e.preventDefault(); INSTALL=e; const b=document.getElementById('instBtn'); if(b) b.style.display=''; });
window.addEventListener('appinstalled', ()=>{ INSTALL=null; document.getElementById('instBtn').style.display='none'; toast('Dashboard terpasang. Buka dari layar utama.',3500); });
document.getElementById('instBtn').onclick=()=>{ if(!INSTALL) return; INSTALL.prompt(); INSTALL.userChoice.finally(()=>{ INSTALL=null; document.getElementById('instBtn').style.display='none'; }); };
if('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(()=>{});

let CUR='mamamatcha', MODE='today', DATA={}, LOADING=false, LAST=0;

/* ---------- helpers ---------- */
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rp=n=>'Rp '+Math.round(n||0).toLocaleString('id-ID');
const pad=n=>String(n).padStart(2,'0');
const dayKey=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const fDT=ts=>{ if(!ts) return '-'; const d=new Date(ts); return `${pad(d.getDate())}/${pad(d.getMonth()+1)} ${pad(d.getHours())}.${pad(d.getMinutes())}`; };
const ago=ts=>{ if(!ts) return 'belum pernah'; const m=Math.round((Date.now()-ts)/60000); return m<1?'baru saja':m<60?`${m} menit lalu`:m<1440?`${Math.round(m/60)} jam lalu`:`${Math.round(m/1440)} hari lalu`; };
const fD=k=>k.split('-').reverse().join('/');
const slugKey=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'outlet';
function toast(m,ms=2500){ const t=document.createElement('div'); t.className='toast'; t.textContent=m; document.body.appendChild(t); setTimeout(()=>t.remove(),ms); }
function sheet(html){ $('#sheetRoot').innerHTML=`<div class="scrim" onclick="if(event.target===this)closeSheet()"><div class="sheet">${html}</div></div>`; }
window.closeSheet=()=>{ $('#sheetRoot').innerHTML=''; };
const shead=t=>`<div class="shead"><h2>${t}</h2><button class="x" onclick="closeSheet()">×</button></div>`;
function range(mode){
  const t=new Date(); t.setHours(0,0,0,0);
  const d=n=>{ const x=new Date(t); x.setDate(x.getDate()+n); return x; };
  if(mode==='today') return [dayKey(t), dayKey(t)];
  if(mode==='yest') return [dayKey(d(-1)), dayKey(d(-1))];
  if(mode==='7d') return [dayKey(d(-6)), dayKey(t)];
  if(mode==='lastmonth') return [dayKey(new Date(t.getFullYear(), t.getMonth()-1, 1)), dayKey(new Date(t.getFullYear(), t.getMonth(), 0))];
  return [dayKey(new Date(t.getFullYear(), t.getMonth(), 1)), dayKey(t)];
}

/* ---------- login ---------- */
const isOwner=u=>!!(u && !u.isAnonymous && OWNER_EMAILS.includes((u.email||'').toLowerCase()));
window.login=async()=>{
  const p=new GoogleAuthProvider(); p.setCustomParameters({prompt:'select_account'});
  try{ await signInWithPopup(auth,p); }
  catch(e){ if(e && e.code==='auth/popup-blocked') return signInWithRedirect(auth,p); if(e && e.code!=='auth/popup-closed-by-user') toast('Login gagal: '+(e.code||e)); }
};
$('#outBtn').onclick=()=>signOut(auth);
getRedirectResult(auth).catch(()=>{});
onAuthStateChanged(auth, u=>{
  $('#who').textContent = u && !u.isAnonymous ? u.email : '';
  $('#outBtn').style.display = u && !u.isAnonymous ? '' : 'none';
  if(!isOwner(u)){
    $('#tabs').style.display='none';
    $('#main').innerHTML=`<div class="card login"><div style="font-size:42px">🔐</div><h2>Masuk sebagai owner</h2>
      <p class="muted">Gunakan akun Google owner untuk melihat data Mamamatcha & Tahu Kocek.</p>
      ${u && !u.isAnonymous?`<p class="notice">Akun <b>${esc(u.email)}</b> bukan akun owner.</p>`:''}
      <button class="btn pri blk" onclick="login()">Masuk dengan Google</button></div>`;
    return;
  }
  $('#tabs').style.display='';
  load();
});
document.querySelectorAll('#tabs button').forEach(b=>b.onclick=()=>{
  CUR=b.dataset.b; document.querySelectorAll('#tabs button').forEach(x=>x.classList.toggle('on',x===b));
  document.body.classList.toggle('tk', CUR==='tahukocek'); load();
});
document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible' && isOwner(auth.currentUser) && Date.now()-LAST>60000) load(); });

/* ---------- ambil data ---------- */
async function dailyFor(biz,[a,b]){
  const s=await getDocs(query(collection(db,'biz',biz,'daily'), where('date','>=',a), where('date','<=',b)));
  return s.docs.map(d=>d.data());
}
/* ---------- mulai resmi: bersihkan data uji coba di server (sekali per usaha) ---------- */
async function deleteWhere(biz, col, field, cutoff, parts){
  const ref = parts ? collection(db,'biz',biz,...parts) : collection(db,'biz',biz,col);
  const snap=await getDocs(query(ref, where(field,'<',cutoff)));
  for(let i=0;i<snap.docs.length;i+=400){
    const b=writeBatch(db);
    snap.docs.slice(i,i+400).forEach(d=>b.delete(d.ref||doc(db,'biz',biz,...(parts||[col]),d.id)));
    await b.commit();
  }
  return snap.docs.length;
}
async function ensureOfficial(biz){
  const cs=await getDoc(doc(db,'biz',biz,'meta','config'));
  const cfg=cs.exists()?cs.data():null;
  if(cfg && cfg.resetAt===RESET_AT) return cfg;
  $('#main').innerHTML=`<div class="card"><b>Menyiapkan ${esc(BIZ[biz].name)} untuk mulai resmi…</b><p class="small muted">Menghapus data uji coba sebelum ${fDT(RESET_AT)}. Tunggu sebentar.</p></div>`;
  let n=0;
  for(const [col,f] of [['tx','ts'],['exp','ts'],['shifts','end'],['stocklog','ts'],['daily','updatedAt']]) n+=await deleteWhere(biz,col,f,RESET_AT);
  const stocks=await getDocs(collection(db,'biz',biz,'outletStock'));
  const keys=new Set(['outlet-1', ...OFFICIAL[biz].map(slugKey), ...((cfg&&cfg.outlets)||[]).map(slugKey), ...stocks.docs.map(d=>d.data().outletKey).filter(Boolean)]);
  n+=await deleteWhere(biz,'outletStock','updatedAt',RESET_AT);
  for(const k of keys) n+=await deleteWhere(biz,null,'ts',RESET_AT,['outlets',k,'inbox']);
  const base = cfg && Array.isArray(cfg.menu) && cfg.menu.length ? cfg : DEFAULTS[biz];
  const nc = {businessName:base.businessName||DEFAULTS[biz].businessName, menu:base.menu, notes:base.notes||DEFAULTS[biz].notes,
    ownerWa:base.ownerWa||DEFAULTS[biz].ownerWa, pin:base.pin||DEFAULTS[biz].pin, outlets:[...OFFICIAL[biz]], resetAt:RESET_AT, updatedAt:Date.now()};
  if(biz==='tahukocek') nc.perPorsi = base.perPorsi || DEFAULTS.tahukocek.perPorsi;
  await setDoc(doc(db,'biz',biz,'meta','config'), nc);
  toast(`${BIZ[biz].name}: ${n} data uji coba dihapus, siap mulai resmi`, 4000);
  return nc;
}

async function ensureSetup2(biz){
  const cs=await getDoc(doc(db,'biz',biz,'meta','config'));
  const cfg=cs.exists()?cs.data():{};
  if(cfg.setupRev===2) return;
  const nc={...cfg, outlets:[...OFFICIAL[biz]], employees:(cfg.employees&&cfg.employees.length)?cfg.employees:[...DEFAULT_EMP], setupRev:2, updatedAt:Date.now()};
  await setDoc(doc(db,'biz',biz,'meta','config'), nc);
}

// Batas "menipis" bawaan (dipakai kalau HP outlet belum mengirim batasnya sendiri)
const LOWS = { mamamatcha:{cup:20, matcha:5, strawberry:3, taro:3, chocolate:3, redvelvet:3, uht:2, skm:2}, tahukocek:{sterofoam:20, tahu:30} };
// satu nama per outlet (huruf besar/kecil & spasi tidak dibedakan, sama seperti di HP)
function uniqOutlets(list){ const m=new Map(); list.forEach(n=>{ const k=slugKey(n); if(n && !m.has(k)) m.set(k,n); }); return [...m.values()]; }
async function sharedStock(biz, name, docs){
  const key=slugKey(name), mine=docs.filter(s=>s.outlet===name || s.outletKey===key);
  const latest=[...mine].sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0))[0];
  let base=null;
  try{ const q=await getDocs(query(collection(db,'biz',biz,'outlets',key,'stockbase'), orderBy('ts','desc'), limit(1))); base=q.docs.length?{...q.docs[0].data(), id:q.docs[0].id}:null; }catch(e){ console.warn('stockbase', e); }
  if(!base) return latest ? {...latest, outlet:name} : null;   // HP versi lama: tampilkan posisi terakhir yang dikirim
  const q={...base.qty}, add=u=>Object.entries(u||{}).forEach(([k,v])=>{ q[k]=(q[k]||0)+(+v||0); });
  const devs=mine.filter(s=>s.baseId===base.id); devs.forEach(s=>add(s.d));
  try{ const ins=await getDocs(query(collection(db,'biz',biz,'outlets',key,'inbox'), where('ts','>',base.ts||0))); ins.docs.forEach(d=>{ const e=d.data(); if(e.type==='in') add(e.changes); }); }catch(e){ console.warn('inbox', e); }
  const lows={}; ((latest&&latest.items)||[]).forEach(i=>{ lows[i.id]=i.low; });
  return {outlet:name, outletKey:key, init:true, devices:devs.length,
    items:BIZ[biz].items.map(([id,n,u])=>({id, name:n, unit:u, qty:q[id]||0, low:lows[id]??LOWS[biz][id]??0})),
    updatedAt:Math.max(base.ts||0, ...devs.map(s=>s.updatedAt||0))};
}

window.load=async function load(){
  if(LOADING) return; LOADING=true;
  if(!DATA[CUR]) $('#main').innerHTML='<p class="empty">Memuat data…</p>';
  const rg=range(MODE), other=CUR==='mamamatcha'?'tahukocek':'mamamatcha';
  try{
    await ensureOfficial(CUR); await ensureOfficial(other); await ensureSetup2(CUR); await ensureSetup2(other);
    const [daily, dailyOther, stockSnap, shiftSnap, cfgSnap, week, evSnap] = await Promise.all([
      dailyFor(CUR,rg), dailyFor(other,rg),
      getDocs(collection(db,'biz',CUR,'outletStock')),
      getDocs(query(collection(db,'biz',CUR,'shifts'), orderBy('end','desc'), limit(10))),
      getDoc(doc(db,'biz',CUR,'meta','config')),
      MODE==='7d' ? null : dailyFor(CUR, range('7d')),   // untuk grafik omzet 7 hari
      getDoc(doc(db,'biz',CUR,'meta','events')).catch(()=>null)   // outlet lain / event yang stoknya diisi owner
    ]);
    // satu outlet bisa dipakai beberapa HP: stoknya digabung (stok awal/koreksi terakhir + perubahan semua HP + kiriman owner)
    const allStocks=stockSnap.docs.map(d=>({...d.data(), outlet:alias(CUR,d.data().outlet)}));
    const ev=(evSnap&&evSnap.exists()&&evSnap.data())||{}, events=ev.names||[], hidden=ev.hidden||{}, added=ev.added||{};
    const official=(cfgSnap.exists()&&cfgSnap.data().outlets)||[];
    const recent=(week||daily).map(d=>alias(CUR,d.outlet)).filter(Boolean);
    // Outlet lain/event: kartu stok tampil hanya kalau ada kegiatan (penjualan/sinkron/kiriman stok) dalam 7 hari terakhir
    // dan belum ditutup owner sesudah kegiatan terakhir itu. Data penjualannya tetap tersimpan.
    const last={}, bump=(n,t)=>{ const k=slugKey(n); last[k]=Math.max(last[k]||0, t||0); };
    allStocks.forEach(s=>bump(s.outlet, s.updatedAt));
    (week||daily).forEach(d=>bump(alias(CUR,d.outlet), d.updatedAt||new Date(d.date+'T12:00:00').getTime()));
    events.forEach(n=>bump(n, added[slugKey(n)]));
    const cutoff=Date.now()-7*86400000;
    const names=uniqOutlets([...official, ...events, ...allStocks.map(s=>s.outlet), ...recent])
      .filter(n=>official.includes(n) || ((last[slugKey(n)]||0)>=cutoff && (last[slugKey(n)]||0)>(hidden[slugKey(n)]||0)));
    const stocks=(await Promise.all(names.map(n=>sharedStock(CUR,n,allStocks)))).filter(Boolean);
    DATA[CUR]={daily:daily.map(d=>({...d, outlet:alias(CUR,d.outlet)})), week:(week||daily), events, evMeta:{names:events, hidden, added}, outNames:names, dailyOther, stocks, allStocks, shifts:shiftSnap.docs.map(d=>({...d.data(), outlet:alias(CUR,d.data().outlet), id:d.id})), cfg:cfgSnap.exists()?cfgSnap.data():null, rg};
    LAST=Date.now(); render();
  }catch(e){
    console.warn(e);
    $('#main').innerHTML=`<div class="card"><b>Gagal memuat data</b><p class="muted small">${esc(e.code||e.message||e)}</p>
      <p class="small">Cek internet. Kalau tertulis <i>permission-denied</i>, aturan keamanan Firestore belum dipasang atau akun yang dipakai bukan akun owner.</p>
      <button class="btn pri" onclick="load()">Coba lagi</button></div>`;
  }
  LOADING=false;
};

/* ---------- olah ---------- */
function combine(daily){
  const r={omzet:0,count:0,cups:0,voided:0,expense:0,byMethod:{},items:{},emps:{},exps:[],use:{},outlets:{}};
  METHODS.forEach(m=>r.byMethod[m]={sum:0,n:0});
  daily.forEach(d=>{
    r.omzet+=d.omzet||0; r.count+=d.count||0; r.cups+=d.cups||0; r.voided+=d.voided||0; r.expense+=d.expense||0;
    Object.entries(d.byMethod||{}).forEach(([m,v])=>{ (r.byMethod[m] ||= {sum:0,n:0}); r.byMethod[m].sum+=v.sum||0; r.byMethod[m].n+=v.n||0; });
    (d.items||[]).forEach(i=>{ (r.items[i.name] ||= {qty:0,sum:0}); r.items[i.name].qty+=i.qty; r.items[i.name].sum+=i.sum; });
    (d.emps||[]).forEach(e=>{ (r.emps[e.name] ||= {sum:0,n:0,cups:0}); r.emps[e.name].sum+=e.sum; r.emps[e.name].n+=e.n; r.emps[e.name].cups+=e.cups; });
    (d.exps||[]).forEach(e=>r.exps.push({...e, outlet:d.outlet}));
    Object.entries(d.use||{}).forEach(([k,v])=>{ r.use[k]=(r.use[k]||0)+v; });
    const o=(r.outlets[d.outlet||'?'] ||= {omzet:0,cups:0,count:0,cash:0,expense:0,updatedAt:0});
    o.omzet+=d.omzet||0; o.cups+=d.cups||0; o.count+=d.count||0; o.cash+=(d.byMethod?.Tunai?.sum||0); o.expense+=d.expense||0; o.updatedAt=Math.max(o.updatedAt,d.updatedAt||0);
  });
  r.cashNet=(r.byMethod.Tunai?.sum||0)-r.expense; r.net=r.omzet-r.expense;
  r.exps.sort((a,b)=>a.ts-b.ts);
  return r;
}

/* ---------- grafik omzet 7 hari terakhir ---------- */
const DN=['Min','Sen','Sel','Rab','Kam','Jum','Sab'];
const short=v=>v>=1e6?(v/1e6).toFixed(v>=1e7?0:1).replace('.',',')+' jt':v>=1000?Math.round(v/1000)+' rb':String(Math.round(v));
function niceMax(v){ if(v<=0) return 100000; const p=Math.pow(10,Math.floor(Math.log10(v))); for(const m of [1,1.5,2,2.5,3,4,5,6,8,10]) if(m*p>=v) return m*p; return 10*p; }
function chart7(week){
  const t=new Date(); t.setHours(0,0,0,0);
  const days=[...Array(7)].map((_,i)=>{ const d=new Date(t); d.setDate(d.getDate()-6+i); return d; });
  const pts=days.map(d=>{ const k=dayKey(d), xs=week.filter(x=>x.date===k);
    return {d, k, omzet:xs.reduce((a,x)=>a+(x.omzet||0),0), count:xs.reduce((a,x)=>a+(x.count||0),0), cups:xs.reduce((a,x)=>a+(x.cups||0),0)}; });
  const tot=pts.reduce((a,p)=>a+p.omzet,0), max=niceMax(Math.max(...pts.map(p=>p.omzet)));
  const W=640, H=230, L=52, R=10, T=22, Bt=184, slot=(W-L-R)/7, bw=Math.min(46, slot*0.56);
  const y=v=>Bt-(v/max)*(Bt-T);
  const hi=pts.reduce((m,p,i)=>p.omzet>pts[m].omzet?i:m,0);
  window.__W7=pts; window.__W7U=BIZ[CUR].unit;
  const grid=[0,max/2,max].map(v=>`<line x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}" stroke="#e3e7ec" ${v?'stroke-dasharray="3 4"':''}/><text x="${L-8}" y="${y(v)+4}" text-anchor="end" font-size="11" fill="#6b7480">${v?short(v):'0'}</text>`).join('');
  const bars=pts.map((p,i)=>{
    const cx=L+slot*i+slot/2, x=cx-bw/2, top=y(p.omzet), h=Bt-top, r=Math.min(4,h);
    const path=h>0?`<path d="M${x},${Bt} V${top+r} Q${x},${top} ${x+r},${top} H${x+bw-r} Q${x+bw},${top} ${x+bw},${top+r} V${Bt} Z" fill="var(--acc)"/>`:'';
    const today=i===6, lab=(today||i===hi)&&p.omzet>0;
    return `<g class="b7" data-i="${i}" onmouseenter="tip7(${i})" onclick="tip7(${i})">${path}
      <rect x="${cx-slot/2}" y="${T-10}" width="${slot}" height="${Bt-T+40}" fill="transparent"/>
      ${lab?`<text x="${cx}" y="${top-6}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1c232b">${short(p.omzet)}</text>`:''}
      <text x="${cx}" y="${Bt+17}" text-anchor="middle" font-size="11.5" fill="${today?'#1c232b':'#6b7480'}" font-weight="${today?700:400}">${today?'Hari ini':DN[p.d.getDay()]}</text>
      <text x="${cx}" y="${Bt+32}" text-anchor="middle" font-size="10.5" fill="#6b7480">${pad(p.d.getDate())}/${pad(p.d.getMonth()+1)}</text></g>`;
  }).join('');
  return `<div class="card"><div class="outhead"><h3 style="margin:0;flex:1">Omzet 7 hari terakhir</h3><span class="small muted">total <b style="color:var(--ink)">${rp(tot)}</b> · rata-rata ${rp(tot/7)}/hari</span></div>
    <div class="tip7" id="tip7">Ketuk batang untuk melihat angkanya</div>
    <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Grafik omzet 7 hari terakhir" style="display:block" onmouseleave="tip7(-1)">${grid}<line x1="${L}" x2="${W-R}" y1="${Bt}" y2="${Bt}" stroke="#c9ced5"/>${bars}</svg>
    <details class="small"><summary class="muted" style="cursor:pointer">Lihat sebagai tabel</summary>
      ${pts.map(p=>`<div class="kv"><span>${DN[p.d.getDay()]} ${fD(p.k)} <span class="muted">(${p.count} trx · ${p.cups} ${BIZ[CUR].unit})</span></span><b>${rp(p.omzet)}</b></div>`).join('')}</details></div>`;
}
window.tip7=i=>{
  const el=$('#tip7'); if(!el) return;
  document.querySelectorAll('.b7').forEach(g=>g.classList.toggle('on', +g.dataset.i===i));
  if(i<0){ el.innerHTML='Ketuk batang untuk melihat angkanya'; return; }
  const p=window.__W7[i];
  el.innerHTML=`<b>${DN[p.d.getDay()]} ${fD(p.k)}</b> · ${rp(p.omzet)} · ${p.count} trx · ${p.cups} ${window.__W7U}`;
};

/* ---------- daftar pembatalan ---------- */
function voidList(daily){
  return daily.flatMap(d=>(d.voids||[]).map(v=>({...v, outlet:d.outlet}))).sort((a,b)=>(b.voidTs||b.ts)-(a.voidTs||a.ts));
}
function voidsCard(daily){
  const n=daily.reduce((a,d)=>a+(d.voided||0),0), list=voidList(daily);
  if(!n && !list.length) return `<div class="card"><h3>Pembatalan</h3><p class="muted small">Tidak ada transaksi yang dibatalkan.</p></div>`;
  const sum=list.reduce((a,v)=>a+(v.total||0),0), by={};
  list.forEach(v=>{ const x=(by[v.voidBy] ||= {n:0,sum:0}); x.n++; x.sum+=v.total||0; });
  const miss=Math.max(0, n-list.length);
  return `<div class="card"><div class="outhead"><h3 style="margin:0;flex:1">Pembatalan</h3><span class="small muted">${n} transaksi${list.length?` · ${rp(sum)}`:''}</span></div>
    ${Object.keys(by).length?`<div class="small" style="margin-bottom:6px">Dibatalkan oleh: ${Object.entries(by).sort((a,b)=>b[1].n-a[1].n).map(([k,v])=>`<b>${esc(k)}</b> ${v.n}× (${rp(v.sum)})`).join(' · ')}</div>`:''}
    ${list.slice(0,30).map(v=>`<div class="kv"><span><b>${rp(v.total)}</b> <span class="pill out">${esc(v.method||'-')}</span> <span class="muted small">${esc(v.outlet)}</span>
        <div class="small">${esc(v.items||'-')}</div>
        <div class="small muted">Dijual ${esc(v.employee)} ${fDT(v.ts)} · dibatalkan oleh <b style="color:var(--ink)">${esc(v.voidBy)}</b>${v.voidTs?' '+fDT(v.voidTs):''}</div></span></div>`).join('')}
    ${list.length>30?`<p class="small muted">+${list.length-30} lainnya, lihat lengkapnya di export Excel.</p>`:''}
    ${miss?`<p class="small muted" style="margin:6px 0 0">${miss} pembatalan belum ada rinciannya (dari HP yang belum memakai versi terbaru). Rincian muncul setelah HP itu dibuka saat online.</p>`:''}</div>`;
}

/* ---------- export Excel ---------- */
let XL=null;
function loadXlsx(){
  if(window.XLSX) return Promise.resolve(window.XLSX);
  return XL ||= new Promise((ok,no)=>{ const s=document.createElement('script'); s.src='xlsx.mini.min.js'; s.onload=()=>ok(window.XLSX); s.onerror=()=>{ XL=null; no(new Error('Gagal memuat modul Excel, cek internet')); }; document.head.appendChild(s); });
}
const EXP_MODES=[['today','Hari ini'],['yest','Kemarin'],['7d','7 hari'],['month','Bulan ini'],['lastmonth','Bulan lalu'],['custom','Pilih tanggal']];
let EXP_MODE='month';
window.openExport=()=>{
  const [a,b]=range('month');
  sheet(shead(`📥 Export Excel · ${esc(BIZ[CUR].name)}`)+`
    <p class="small muted" style="margin-top:0">Pilih periode. File Excel (.xlsx) berisi ringkasan per hari & outlet, menu terjual, per karyawan, pengeluaran, pembatalan, bahan terpakai, dan stok sekarang.</p>
    <div class="seg" id="exSeg">${EXP_MODES.map(([k,l])=>`<button data-m="${k}" class="${EXP_MODE===k?'on':''}" onclick="exMode('${k}')">${l}</button>`).join('')}</div>
    <div id="exCustom" style="display:${EXP_MODE==='custom'?'grid':'none'};grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">
      <label class="small">Dari<input class="inp" type="date" id="exA" value="${a}"></label>
      <label class="small">Sampai<input class="inp" type="date" id="exB" value="${b}"></label></div>
    <label class="small" style="display:flex;gap:8px;align-items:center;margin-bottom:12px"><input type="checkbox" id="exTx" checked style="width:18px;height:18px"> Sertakan rincian setiap transaksi</label>
    <button class="btn pri blk" id="exGo" onclick="doExport()">Unduh Excel</button>`);
};
window.exMode=m=>{ EXP_MODE=m; document.querySelectorAll('#exSeg button').forEach(x=>x.classList.toggle('on',x.dataset.m===m)); $('#exCustom').style.display=m==='custom'?'grid':'none'; };
const xlSerial=ts=>{ const d=new Date(ts); return (Date.UTC(d.getFullYear(),d.getMonth(),d.getDate(),d.getHours(),d.getMinutes(),d.getSeconds())-Date.UTC(1899,11,30))/86400000; };
const keySerial=k=>{ const [y,m,d]=k.split('-').map(Number); return (Date.UTC(y,m-1,d)-Date.UTC(1899,11,30))/86400000; };
const FMT={money:'"Rp" #,##0', date:'dd/mm/yyyy', time:'hh:mm', int:'0'};
function xlSheet(X, head, rows, types, widths){
  const ws=X.utils.aoa_to_sheet([head, ...rows]);
  rows.forEach((row,r)=>row.forEach((v,c)=>{ const t=types[c], cell=ws[X.utils.encode_cell({r:r+1,c})]; if(cell && t && FMT[t] && typeof v==='number') cell.z=FMT[t]; }));
  ws['!cols']=(widths||head.map(h=>Math.max(10,String(h).length+2))).map(w=>({wch:w}));
  return ws;
}
window.doExport=async()=>{
  const btn=$('#exGo'); let a,b;
  if(EXP_MODE==='custom'){ a=$('#exA').value; b=$('#exB').value; if(!a||!b||a>b){ toast('Tanggal belum benar'); return; } }
  else [a,b]=range(EXP_MODE);
  const withTx=$('#exTx').checked, B=BIZ[CUR], U=B.unit==='cup'?'Cup':'Porsi';
  btn.disabled=true; btn.textContent='Menyiapkan file…';
  try{
    const X=await loadXlsx();
    const daily=(await dailyFor(CUR,[a,b])).map(d=>({...d, outlet:alias(CUR,d.outlet)}));
    let txs=[];
    if(withTx){
      const ta=new Date(a+'T00:00:00').getTime(), tb=new Date(b+'T00:00:00').getTime()+86400000;
      const s=await getDocs(query(collection(db,'biz',CUR,'tx'), where('ts','>=',ta), where('ts','<',tb)));
      txs=s.docs.map(d=>({...d.data(), id:d.id, outlet:alias(CUR,d.data().outlet)})).sort((x,y)=>x.ts-y.ts);
    }
    const r=combine(daily), voids=voidList(daily).reverse(), vmap=Object.fromEntries(voids.map(v=>[v.id,v]));
    const wb=X.utils.book_new(), add=(ws,n)=>X.utils.book_append_sheet(wb,ws,n);
    // 1. Ringkasan per hari & outlet (beberapa HP di outlet yang sama digabung)
    const g={};
    daily.forEach(d=>{ const k=d.date+'|'+d.outlet, x=(g[k] ||= {date:d.date, outlet:d.outlet, count:0, cups:0, omzet:0, m:{}, exp:0, voided:0});
      x.count+=d.count||0; x.cups+=d.cups||0; x.omzet+=d.omzet||0; x.exp+=d.expense||0; x.voided+=d.voided||0;
      Object.entries(d.byMethod||{}).forEach(([m,v])=>{ x.m[m]=(x.m[m]||0)+(v.sum||0); }); });
    const rows=Object.values(g).sort((p,q)=>p.date.localeCompare(q.date)||p.outlet.localeCompare(q.outlet))
      .map(x=>[keySerial(x.date), x.outlet, x.count, x.cups, x.omzet, x.m.Tunai||0, x.m.QRIS||0, x.m.Transfer||0, x.exp, x.omzet-x.exp, (x.m.Tunai||0)-x.exp, x.voided]);
    const sumc=c=>rows.reduce((s,row)=>s+row[c],0);
    if(rows.length) rows.push(['TOTAL','',...[2,3,4,5,6,7,8,9,10,11].map(sumc)]);
    add(xlSheet(X,['Tanggal','Outlet','Transaksi',`${U} terjual`,'Omzet','Tunai','QRIS','Transfer','Pengeluaran','Pendapatan bersih','Tunai di laci','Dibatalkan'],
      rows, ['date','','int','int','money','money','money','money','money','money','money','int'], [12,18,10,12,14,14,14,14,14,16,14,11]), 'Ringkasan');
    // 2. Transaksi
    if(withTx) add(xlSheet(X,['Tanggal','Jam','Outlet','Kasir','Pesanan',`Jumlah ${U.toLowerCase()}`,'Total','Metode','Dibayar','Kembalian','Status','Dibatalkan oleh','Jam batal'],
      txs.map(t=>{ const v=vmap[t.id]; return [Math.floor(xlSerial(t.ts)), xlSerial(t.ts)%1, t.outlet||'-', t.employee||'-',
        (t.items||[]).map(i=>`${i.qty}× ${i.name}${i.note?` (${i.note})`:''}`).join(', '), t.cups||0, t.total||0, t.method||'-', t.paid||0, t.change||0,
        t.voided?'Dibatalkan':'Sah', t.voided?(v?.voidBy||'-'):'', t.voided&&t.voidTs?xlSerial(t.voidTs)%1:'']; }),
      ['date','time','','','','int','money','','money','money','','','time'], [12,7,18,12,42,10,13,10,13,12,11,15,10]), 'Transaksi');
    // 3. Menu terjual, 4. per karyawan
    add(xlSheet(X,['Menu',`${U} terjual`,'Omzet'], Object.entries(r.items).sort((p,q)=>q[1].qty-p[1].qty).map(([n,v])=>[n,v.qty,v.sum]), ['','int','money'], [26,12,14]), 'Menu terjual');
    add(xlSheet(X,['Karyawan','Transaksi',`${U} terjual`,'Omzet'], Object.entries(r.emps).sort((p,q)=>q[1].sum-p[1].sum).map(([n,v])=>[n,v.n,v.cups,v.sum]), ['','int','int','money'], [16,10,12,14]), 'Per karyawan');
    // 5. Pengeluaran
    const ex=r.exps.map(e=>[Math.floor(xlSerial(e.ts)), xlSerial(e.ts)%1, e.outlet||'-', e.employee||'-', e.desc||'-', e.amount||0]);
    if(ex.length) ex.push(['TOTAL','','','','',r.expense]);
    add(xlSheet(X,['Tanggal','Jam','Outlet','Karyawan','Keterangan','Jumlah'], ex, ['date','time','','','','money'], [12,7,18,12,30,14]), 'Pengeluaran');
    // 6. Pembatalan
    add(xlSheet(X,['Tanggal','Jam jual','Outlet','Pesanan','Total','Metode','Kasir','Dibatalkan oleh','Jam batal'],
      voids.map(v=>[Math.floor(xlSerial(v.ts)), xlSerial(v.ts)%1, v.outlet||'-', v.items||'-', v.total||0, v.method||'-', v.employee||'-', v.voidBy||'-', v.voidTs?xlSerial(v.voidTs)%1:'']),
      ['date','time','','','money','','','','time'], [12,9,18,36,13,10,12,15,10]), 'Pembatalan');
    // 7. Bahan terpakai, 8. stok sekarang
    add(xlSheet(X,['Bahan','Terpakai','Satuan'], B.items.filter(([id])=>r.use[id]).map(([id,n,u])=>[n,r.use[id],u]), ['','int',''], [20,10,10]), 'Bahan terpakai');
    add(xlSheet(X,['Outlet','Bahan','Sisa','Satuan','Status'], (DATA[CUR]?.stocks||[]).flatMap(s=>(s.items||[]).map(i=>[s.outlet, i.name, i.qty, i.unit, i.qty<=0?'Habis':i.qty<=i.low?'Menipis':'Aman'])),
      ['','','int','',''], [18,20,8,10,10]), 'Stok sekarang');
    const nm=`${B.name.replace(/\s+/g,'-')}_${a}${a===b?'':'_sd_'+b}.xlsx`;
    X.writeFile(wb, nm);
    closeSheet(); toast('File Excel diunduh: '+nm, 3500);
  }catch(e){ console.warn(e); btn.disabled=false; btn.textContent='Coba lagi'; toast('Gagal export: '+(e.code||e.message||e)); }
};

/* ---------- tampilan ---------- */
function render(){
  const D=DATA[CUR]; if(!D) return;
  const B=BIZ[CUR], r=combine(D.daily), ro=combine(D.dailyOther), U=B.unit;
  const modes=[['today','Hari ini'],['yest','Kemarin'],['7d','7 hari'],['month','Bulan ini']];
  const items=Object.entries(r.items).sort((a,b)=>b[1].qty-a[1].qty), maxQ=items.length?items[0][1].qty:1;
  const outlets=Object.entries(r.outlets).sort((a,b)=>b[1].omzet-a[1].omzet);
  // daftar outlet: dari pengaturan owner + yang punya data stok
  const outNames=D.outNames||[];
  $('#main').innerHTML=`
    <div class="seg">${modes.map(([k,l])=>`<button class="${MODE===k?'on':''}" onclick="setMode('${k}')">${l}</button>`).join('')}
      <button onclick="load()" title="Muat ulang">↻</button></div>
    <p class="small muted" style="margin:-4px 0 10px">${D.rg[0]===D.rg[1]?fD(D.rg[0]):fD(D.rg[0])+' s/d '+fD(D.rg[1])} · diperbarui ${fDT(LAST)} · gabungan kedua usaha: <b>${rp(r.omzet+ro.omzet)}</b></p>
    <div style="display:grid;grid-template-columns:1fr auto;gap:8px;margin-bottom:10px">
      <button class="btn" onclick="openEditor()">⚙️ Menu, harga & outlet ${esc(B.name)}</button>
      <button class="btn pri" onclick="openExport()">📥 Export Excel</button></div>
    <button class="btn blk" style="margin-bottom:10px" onclick="openEmployees()">👥 Atur karyawan (kedua usaha)</button>
    <div class="stats">
      <div class="stat big"><span>Omzet ${esc(B.name)}</span><b>${rp(r.omzet)}</b></div>
      <div class="stat"><span>Transaksi</span><b>${r.count}</b></div>
      <div class="stat"><span>${U==='cup'?'Cup':'Porsi'} terjual</span><b>${r.cups}</b></div>
      <div class="stat"><span>Pengeluaran</span><b>${rp(r.expense)}</b></div>
      <div class="stat"><span>Pendapatan bersih</span><b>${rp(r.net)}</b></div>
      <div class="stat"><span>Tunai di laci</span><b>${rp(r.cashNet)}</b></div>
      <div class="stat"><span>Dibatalkan</span><b>${r.voided}</b></div>
    </div>
    ${chart7(D.week||[])}
    <div class="card"><h3>Per outlet</h3>
      ${outlets.length?outlets.map(([n,o])=>`<div class="kv"><span><b>${esc(n)}</b>${(D.cfg?.outlets||[]).includes(n)?'':' <span class="pill low">outlet lain</span>'}<div class="small muted">${o.count} trx · ${o.cups} ${U} · tunai di laci ${rp(o.cash-o.expense)} · sinkron ${ago(o.updatedAt)}</div></span><b>${rp(o.omzet)}</b></div>`).join(''):'<p class="muted small">Belum ada penjualan yang tersinkron di periode ini.</p>'}
    </div>
    <div class="grid2">
      <div class="card"><h3>Per metode bayar</h3>${Object.entries(r.byMethod).map(([m,v])=>`<div class="kv"><span>${m} <span class="muted small">(${v.n})</span></span><b>${rp(v.sum)}</b></div>`).join('')}</div>
      <div class="card"><h3>Pengeluaran</h3>${r.exps.length?r.exps.map(e=>`<div class="kv"><span>${esc(e.desc)} <span class="muted small">${esc(e.outlet)} · ${fDT(e.ts)}</span></span><b>${rp(e.amount)}</b></div>`).join(''):'<p class="muted small">Tidak ada pengeluaran.</p>'}</div>
    </div>
    ${voidsCard(D.daily)}
    <div class="card"><h3>Menu terlaris</h3>
      ${items.length?items.slice(0,12).map(([n,v],i)=>`<div style="padding:6px 0"><div style="display:flex;gap:8px"><span style="flex:1">${i+1}. ${esc(n)}</span><span class="small muted">${rp(v.sum)}</span><b style="min-width:62px;text-align:right">${v.qty} ${U}</b></div><div class="bar"><i style="width:${v.qty/maxQ*100}%"></i></div></div>`).join(''):'<p class="muted small">Belum ada penjualan.</p>'}
    </div>
    <div class="grid2">
      <div class="card"><h3>Per karyawan</h3>${Object.entries(r.emps).sort((a,b)=>b[1].sum-a[1].sum).map(([n,v])=>`<div class="kv"><span>${esc(n)} <span class="muted small">(${v.n} trx · ${v.cups} ${U})</span></span><b>${rp(v.sum)}</b></div>`).join('')||'<p class="muted small">-</p>'}</div>
      <div class="card"><h3>Bahan terpakai</h3>${B.items.filter(([id])=>r.use[id]).map(([id,n,u])=>`<div class="kv"><span>${n}</span><b>${r.use[id]} <span class="muted small">${u}</span></b></div>`).join('')||'<p class="muted small">-</p>'}</div>
    </div>
    <h3 style="margin:18px 0 8px">Stok tiap outlet <span class="small muted" style="font-weight:400">(gabungan semua HP di outlet itu)</span></h3>
    ${outNames.length?outNames.map(n=>stockCard(n, D.stocks.find(s=>slugKey(s.outlet)===slugKey(n)))).join(''):'<p class="muted small">Belum ada outlet yang tersinkron. Buka aplikasi kasir di HP outlet saat online.</p>'}
    <button class="btn blk" style="margin-bottom:10px" onclick="openEventStock()">🎪 Isi stok untuk outlet lain / event</button>
    ${devicesHtml(D)}
    <h3 style="margin:18px 0 8px">Shift terakhir</h3>
    <div class="card">${D.shifts.length?D.shifts.map(x=>`<div class="kv" style="cursor:pointer" onclick="showShift('${x.id}')"><span>${fDT(x.end)} · <b>${esc(x.outlet)}</b><div class="small muted">${esc(x.employee||'-')}${x.auto?' · otomatis':''}</div></span><b>${rp(x.omzet)}</b></div>`).join(''):'<p class="muted small">Belum ada shift yang tersinkron.</p>'}</div>`;
}
function stockCard(name, s){
  const B=BIZ[CUR];
  const rows = s ? s.items.map(i=>{ const st=!s.init?'':i.qty<=0?'<span class="pill out">Habis</span>':i.qty<=i.low?'<span class="pill low">Menipis</span>':''; return `<div class="kv"><span>${esc(i.name)}</span><span>${st} <b>${s.init?i.qty:'–'}</b> <span class="muted small">${esc(i.unit)}</span></span></div>`; }).join('')
                 : '<p class="muted small">HP outlet ini belum pernah mengirim data stok.</p>';
  const key = slugKey(name);
  const other=!(DATA[CUR].cfg?.outlets||[]).includes(name);
  return `<div class="card"><div class="outhead"><b>${esc(name)}${other?' <span class="pill low">outlet lain</span>':''}</b>${other?`<button class="btn sm" style="padding:4px 10px" onclick="closeOutlet('${esc(key)}')" title="Sembunyikan kartu stok ini">✕ Tutup outlet</button>`:''}${s?`<span class="small muted">${s.devices>1?`gabungan ${s.devices} HP · `:''}sinkron ${ago(s.updatedAt)}</span>`:''}</div>
    ${s && !s.init?'<p class="small" style="color:var(--red);margin:0 0 6px">Stok awal belum diisi</p>':''}${rows}
    <div style="display:flex;gap:8px;margin-top:10px">
      <button class="btn sm pri" style="flex:1" onclick="stockForm('${esc(key)}','${esc(name)}','in')">+ Tambah stok</button>
      <button class="btn sm" style="flex:1" onclick="stockForm('${esc(key)}','${esc(name)}','set',${s&&s.init?1:0})">${s&&s.init?'Koreksi stok':'Isi stok awal'}</button>
    </div></div>`;
}
/* ---------- perangkat (HP) yang mengirim data ---------- */
let SHOW_DEV=false;   // daftar HP disembunyikan dulu supaya dashboard rapi
window.toggleDev=()=>{ SHOW_DEV=!SHOW_DEV; const b=document.getElementById('devBox'); if(b) b.style.display=SHOW_DEV?'block':'none'; const t=document.getElementById('devBtn'); if(t) t.textContent=SHOW_DEV?'Sembunyikan':'Tampilkan'; };
function devicesHtml(D){
  const dev={};
  D.daily.forEach(d=>{ const x=(dev[d.deviceId] ||= {outlet:d.outlet, omzet:0, cups:0, updatedAt:0}); x.omzet+=d.omzet||0; x.cups+=d.cups||0; x.updatedAt=Math.max(x.updatedAt,d.updatedAt||0); x.outlet=d.outlet; });
  (D.allStocks||D.stocks).forEach(s=>{ const x=(dev[s.deviceId] ||= {outlet:s.outlet, omzet:0, cups:0, updatedAt:0}); x.updatedAt=Math.max(x.updatedAt,s.updatedAt||0); });
  const list=Object.entries(dev).filter(([id])=>id && id!=='undefined');
  if(!list.length) return '';
  return `<div class="outhead" style="margin:18px 0 8px"><h3 style="margin:0;flex:1">Perangkat (HP) yang mengirim data <span class="small muted" style="font-weight:400">(${list.length})</span></h3>
      <button class="btn sm" id="devBtn" onclick="toggleDev()">${SHOW_DEV?'Sembunyikan':'Tampilkan'}</button></div>
    <div class="card" id="devBox" style="display:${SHOW_DEV?'block':'none'}"><p class="small muted" style="margin:0 0 6px">Kode HP sama dengan yang tertulis di Pengaturan → Sinkron online di tiap HP. Kalau ada HP uji coba, hapus datanya di sini.</p>
    ${list.map(([id,x])=>`<div class="kv"><span><b>${esc(x.outlet||'-')}</b> · HP …${esc(id.slice(-5))}<div class="small muted">${rp(x.omzet)} · ${x.cups} ${BIZ[CUR].unit} (periode ini) · sinkron ${ago(x.updatedAt)}</div></span>
      <button class="btn sm" style="color:var(--red);background:#fbe9ec" onclick="askDeleteDevice('${esc(id)}','${esc(x.outlet||'-')}')">Hapus data</button></div>`).join('')}</div>`;
}
window.askDeleteDevice=(id,outlet)=>{
  sheet(shead('Hapus data perangkat?')+`<p>Semua data dari <b>HP …${esc(id.slice(-5))}</b> (${esc(outlet)}) di <b>${esc(BIZ[CUR].name)}</b> akan dihapus dari server: transaksi, pengeluaran, shift, riwayat stok, ringkasan harian, dan posisi stok yang dikirim HP ini.</p>
    <p class="small muted">Data di HP itu sendiri tidak terhapus. Gunakan ini untuk data uji coba. Kalau HP itu masih dipakai berjualan, tandai dulu sebagai "HP owner / uji coba" di Pengaturan HP tersebut supaya datanya tidak terkirim lagi.</p>
    <button class="btn blk" style="background:#c0354a;color:#fff" id="delGo">Ya, hapus data HP ini</button>`);
  $('#delGo').onclick=async()=>{
    $('#delGo').disabled=true; $('#delGo').textContent='Menghapus…';
    let n=0;
    try{
      for(const col of ['tx','exp','shifts','stocklog','daily','outletStock']){
        const snap=await getDocs(query(collection(db,'biz',CUR,col), where('deviceId','==',id)));
        for(let i=0;i<snap.docs.length;i+=400){
          const b=writeBatch(db); snap.docs.slice(i,i+400).forEach(d=>b.delete(d.ref||doc(db,'biz',CUR,col,d.id))); await b.commit(); n+=Math.min(400,snap.docs.length-i);
        }
      }
      closeSheet(); toast(`${n} data dari HP …${id.slice(-5)} dihapus`,3500); load();
    }catch(e){ $('#delGo').disabled=false; $('#delGo').textContent='Coba lagi'; toast('Gagal menghapus: '+(e.code||e)); }
  };
};
/* ---------- editor menu & pengaturan (langsung berlaku di semua HP) ---------- */
let ED=null;
/* ---------- karyawan: satu daftar untuk kedua usaha ---------- */
let EMP=[];
const empRow=(n,i)=>`<div class="erow" style="display:flex;gap:8px;margin-bottom:8px"><input class="inp e-emp" data-i="${i}" value="${esc(n)}" placeholder="Nama karyawan" maxlength="20" style="flex:1"><button class="btn sm" title="Hapus" onclick="this.parentElement.remove()">✕</button></div>`;
window.openEmployees=async()=>{
  sheet(shead('👥 Karyawan')+'<p class="muted small">Memuat…</p>');
  try{
    const snaps=await Promise.all(Object.keys(BIZ).map(b=>getDoc(doc(db,'biz',b,'meta','config'))));
    const seen=new Set(); EMP=[];
    snaps.forEach(s=>((s.exists()&&s.data().employees)||[]).forEach(n=>{ const k=n.toLowerCase(); if(!seen.has(k)){ seen.add(k); EMP.push(n); } }));
    if(!EMP.length) EMP=[...DEFAULT_EMP];
  }catch(e){ closeSheet(); toast('Gagal memuat: '+(e.code||e)); return; }
  sheet(shead('👥 Karyawan')+`
    <p class="small muted" style="margin-top:0">Satu daftar untuk <b>Mamamatcha & Tahu Kocek</b>. Karyawan memilih namanya sendiri di HP setiap hari, jadi karyawan yang bergantian jaga matcha dan tahu kocek cukup didaftarkan sekali di sini.</p>
    <div id="empList">${EMP.map(empRow).join('')}</div>
    <button class="btn sm" onclick="document.getElementById('empList').insertAdjacentHTML('beforeend', empRow('', Date.now())); document.querySelector('#empList .erow:last-child input').focus()">+ Tambah karyawan</button>
    <p class="small muted">Karyawan yang dihapus tidak bisa dipilih lagi di HP. Riwayat penjualannya tetap tersimpan di laporan.</p>
    <button class="btn pri blk" id="empSave" onclick="saveEmployees()">Simpan untuk kedua usaha</button>`);
};
window.empRow=empRow;
window.saveEmployees=async()=>{
  const names=[], seen=new Set();
  for(const x of document.querySelectorAll('.e-emp')){
    const n=x.value.replace(/\s+/g,' ').trim(); if(!n) continue;
    if(seen.has(n.toLowerCase())){ toast(`Nama "${n}" ditulis dua kali`); x.focus(); return; }
    seen.add(n.toLowerCase()); names.push(n);
  }
  if(!names.length){ toast('Minimal 1 karyawan'); return; }
  const btn=$('#empSave'); btn.disabled=true; btn.textContent='Menyimpan…';
  try{
    const at=Date.now();
    await Promise.all(Object.keys(BIZ).map(b=>setDoc(doc(db,'biz',b,'meta','config'), {employees:names, updatedAt:at}, {merge:true})));
    Object.keys(BIZ).forEach(b=>{ if(DATA[b]?.cfg) DATA[b].cfg={...DATA[b].cfg, employees:names, updatedAt:at}; });
    closeSheet(); toast(`Tersimpan: ${names.length} karyawan. Masuk ke semua HP Mamamatcha & Tahu Kocek saat online.`, 4000);
  }catch(e){ btn.disabled=false; btn.textContent='Coba lagi'; toast('Gagal menyimpan: '+(e.code||e)); }
};

window.openEditor=()=>{
  const D=DATA[CUR], cfg=D.cfg||DEFAULTS[CUR];
  ED={menu:JSON.parse(JSON.stringify(cfg.menu||[]))};
  const mm=CUR==='mamamatcha';
  sheet(shead(`⚙️ ${esc(BIZ[CUR].name)}`)+`
    <p class="small muted" style="margin-top:0">Disimpan langsung ke server dan berlaku di semua HP ${esc(BIZ[CUR].name)} begitu HP itu online.</p>
    <h3 style="margin:12px 0 6px">Outlet <span class="small muted" style="font-weight:400">(satu per baris)</span></h3>
    <textarea class="inp" id="edOut" rows="3">${esc((cfg.outlets||[]).join('\n'))}</textarea>
    <p class="small muted" style="margin:4px 0 0">Karyawan memilih outlet setiap hari di HP. Pilihan <b>"Outlet lain"</b> (diketik sendiri, untuk event) selalu tersedia dan tidak perlu ditulis di sini.</p>
    <h3 style="margin:14px 0 6px">Karyawan</h3>
    <p class="small muted" style="margin:0">Nama karyawan diatur lewat tombol <b>👥 Atur karyawan</b> di dashboard dan berlaku untuk Mamamatcha & Tahu Kocek sekaligus.</p>
    <h3 style="margin:14px 0 6px">Menu & harga</h3>
    <div id="edMenu">${ED.menu.map((m,i)=>edRow(m,i)).join('')}</div>
    <button class="btn sm" onclick="edAdd()">+ Tambah menu</button>
    ${mm?'':`<h3 style="margin:14px 0 6px">Pemakaian bahan per porsi</h3>
      <div class="sgrid"><span>Sterofoam (pcs)</span><input class="inp" inputmode="numeric" id="edPpS" value="${cfg.perPorsi?.sterofoam??1}"></div>
      <div class="sgrid"><span>Tahu (pcs)</span><input class="inp" inputmode="numeric" id="edPpT" value="${cfg.perPorsi?.tahu??3}"></div>`}
    <h3 style="margin:14px 0 6px">Lainnya</h3>
    <label class="small muted">Catatan cepat pesanan (pisahkan koma)</label><input class="inp" id="edNotes" value="${esc((cfg.notes||[]).join(', '))}" style="margin-bottom:8px">
    <label class="small muted">Nomor WA tujuan laporan</label><input class="inp" id="edWa" inputmode="tel" value="${esc(cfg.ownerWa||'')}" style="margin-bottom:8px">
    <label class="small muted">PIN owner di aplikasi kasir (4–6 angka)</label><input class="inp" id="edPin" inputmode="numeric" value="${esc(cfg.pin||'')}">
    <button class="btn pri blk" style="margin-top:14px" id="edSave">Simpan & terapkan ke semua outlet</button>`);
  $('#edSave').onclick=edSave;
};
function edRow(m,i){
  const mm=CUR==='mamamatcha';
  return `<div class="card" style="padding:10px;margin-bottom:8px" data-i="${i}">
    <div style="display:flex;gap:6px"><input class="inp e-nm" value="${esc(m.name||'')}" placeholder="Nama menu" style="flex:1.4">
      ${mm?'':`<input class="inp e-lb" value="${esc(m.label||'')}" placeholder="Rasa" style="flex:1.2">`}</div>
    <div style="display:flex;gap:6px;margin-top:6px;align-items:center">
      <input class="inp e-pr" inputmode="numeric" value="${m.price||''}" placeholder="Harga" style="flex:1">
      ${mm?'':`<span class="small muted">🔥</span><input class="inp e-ht" inputmode="numeric" value="${m.heat??0}" style="width:54px;text-align:center">`}
      <label class="small" style="display:flex;gap:4px;align-items:center;white-space:nowrap"><input type="checkbox" class="e-ac" ${m.active!==false?'checked':''}>Tampil</label>
      <button class="btn sm" style="color:#c0354a;background:#fbe9ec" onclick="this.closest('.card').remove()">✕</button></div>
    ${mm?`<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:4px;margin-top:6px">${POWDERS.map(([k,l])=>`<label class="small muted" style="text-align:center">${l}<input class="inp e-rc" data-p="${k}" inputmode="numeric" value="${(m.recipe&&m.recipe[k])||''}" placeholder="0" style="padding:6px;text-align:center"></label>`).join('')}</div>`:''}
  </div>`;
}
window.edAdd=()=>{ const i=ED.menu.length; ED.menu.push({id:(CUR==='mamamatcha'?'m':'t')+Date.now().toString(36)+i, name:'', price:'', active:true, heat:0, recipe:{}}); $('#edMenu').insertAdjacentHTML('beforeend', edRow(ED.menu[i],i)); };
async function edSave(){
  const mm=CUR==='mamamatcha', num=v=>parseInt(String(v||'').replace(/\D/g,''))||0;
  const outlets=[...new Set($('#edOut').value.split('\n').map(x=>x.trim()).filter(Boolean))];
  if(!outlets.length){ toast('Minimal 1 outlet'); return; }
  const menu=[];
  for(const c of document.querySelectorAll('#edMenu .card')){
    const old=ED.menu[+c.dataset.i]||{}, name=c.querySelector('.e-nm').value.trim(), price=num(c.querySelector('.e-pr').value);
    if(!name) continue;
    if(price<=0){ toast(`Harga "${name}" belum diisi`); return; }
    const it={id:old.id, name, price, active:c.querySelector('.e-ac').checked};
    if(mm){ it.recipe={}; c.querySelectorAll('.e-rc').forEach(x=>{ const v=num(x.value); if(v>0) it.recipe[x.dataset.p]=v; }); }
    else { it.label=c.querySelector('.e-lb').value.trim(); it.heat=Math.max(0,Math.min(5,num(c.querySelector('.e-ht').value))); }
    menu.push(it);
  }
  if(!menu.length){ toast('Minimal 1 menu'); return; }
  const pin=$('#edPin').value.replace(/\D/g,''); if(pin.length<4||pin.length>6){ toast('PIN harus 4–6 angka'); return; }
  const cfg=DATA[CUR].cfg||{}, employees=(cfg.employees&&cfg.employees.length)?cfg.employees:[...DEFAULT_EMP];
  const nc={...cfg, businessName:cfg.businessName||BIZ[CUR].name, menu, outlets, employees, pin, ownerWa:$('#edWa').value.trim(),
    notes:$('#edNotes').value.split(',').map(x=>x.trim()).filter(Boolean), resetAt:cfg.resetAt||RESET_AT, updatedAt:Date.now()};
  if(!mm) nc.perPorsi={sterofoam:num($('#edPpS').value), tahu:num($('#edPpT').value)};
  $('#edSave').disabled=true; $('#edSave').textContent='Menyimpan…';
  try{ await setDoc(doc(db,'biz',CUR,'meta','config'), nc); DATA[CUR].cfg=nc; closeSheet(); toast('Tersimpan. Berlaku di semua outlet saat HP online.',3500); render(); }
  catch(e){ $('#edSave').disabled=false; $('#edSave').textContent='Coba lagi'; toast('Gagal menyimpan: '+(e.code||e)); }
}
window.setMode=m=>{ MODE=m; load(); };
window.showShift=id=>{ const x=DATA[CUR].shifts.find(s=>s.id===id); if(!x) return; sheet(shead('Ringkasan shift')+`<pre>${esc(x.text||'(ringkasan belum lengkap — menunggu isian susu dari outlet)')}</pre>`); };

/* ---------- kirim stok ke outlet ---------- */
/* ---------- stok untuk outlet lain / event ---------- */
async function saveEv(patch){
  const m={...(DATA[CUR].evMeta||{names:DATA[CUR].events||[], hidden:{}, added:{}}), ...patch, updatedAt:Date.now()};
  await setDoc(doc(db,'biz',CUR,'meta','events'), m); DATA[CUR].evMeta=m; DATA[CUR].events=m.names;
}
window.openEventStock=()=>{
  const D=DATA[CUR], cfg=D.cfg?.outlets||[];
  const sugg=uniqOutlets([...(D.events||[]), ...(D.outNames||[])]).filter(n=>!cfg.includes(n));
  sheet(shead('🎪 Stok outlet lain / event')+`
    <p class="small muted" style="margin-top:0">Ketik nama event <b>sama dengan yang nanti diketik karyawan</b> saat memilih "Outlet lain" (huruf besar/kecil dan spasi tidak masalah). Stok bisa dikirim sebelum event dimulai, lalu otomatis masuk ke HP saat karyawan memilih outlet itu.</p>
    <input class="inp" id="evName" list="evList" placeholder="Contoh: Event CFD Parakan" maxlength="40">
    <datalist id="evList">${sugg.map(n=>`<option value="${esc(n)}">`).join('')}</datalist>
    ${sugg.length?`<div class="small muted" style="margin:8px 0 0">Pernah dipakai: ${sugg.map(n=>`<button class="pill low" style="margin:2px" onclick="document.querySelector('#evName').value=this.textContent">${esc(n)}</button>`).join('')}</div>`:''}
    <button class="btn pri blk" style="margin-top:12px" onclick="goEventStock()">Lanjut isi stok awal</button>`);
};
window.goEventStock=async()=>{
  const name=$('#evName').value.trim().replace(/\s+/g,' '); if(!name){ toast('Nama event belum diisi'); return; }
  const D=DATA[CUR], key=slugKey(name);
  if((D.cfg?.outlets||[]).some(n=>slugKey(n)===key)){ toast(`${name} adalah outlet tetap, isi stoknya dari kartu outlet di atas`); return; }
  const known=(D.outNames||[]).find(n=>slugKey(n)===key)||name, s=D.stocks.find(x=>slugKey(x.outlet)===key);
  try{
    const m=D.evMeta||{names:D.events||[], hidden:{}, added:{}}, hidden={...m.hidden}; delete hidden[key];
    await saveEv({names: m.names.some(n=>slugKey(n)===key)?m.names:[...m.names, known], hidden, added:{...m.added, [key]:Date.now()}});
  }catch(e){ toast('Gagal menyimpan: '+(e.code||e)); return; }
  if(!(D.outNames||[]).some(n=>slugKey(n)===key)) D.outNames=[...(D.outNames||[]), known];
  render(); stockForm(key, known, 'set', s&&s.init?1:0);
};
// Tutup outlet lain/event: hanya menyembunyikan kartu stoknya. Penjualan, laporan, grafik & Excel tidak berubah.
window.closeOutlet=async key=>{
  const name=(DATA[CUR].outNames||[]).find(n=>slugKey(n)===key)||key;
  try{
    const m=DATA[CUR].evMeta||{names:DATA[CUR].events||[], hidden:{}, added:{}};
    await saveEv({names:m.names.filter(n=>slugKey(n)!==key), hidden:{...m.hidden, [key]:Date.now()}});
    DATA[CUR].outNames=(DATA[CUR].outNames||[]).filter(n=>slugKey(n)!==key); render();
    toast(`Kartu stok ${name} ditutup. Data penjualannya tetap tersimpan. Muncul lagi kalau ada penjualan baru di sana.`, 4000);
  }
  catch(e){ toast('Gagal: '+(e.code||e)); }
};
window.stockForm=(key,name,mode,hasInit)=>{
  const B=BIZ[CUR], set=mode==='set';
  sheet(shead(`${set?(hasInit?'Koreksi stok':'Isi stok awal'):'+ Tambah stok'} · ${esc(name)}`)+`
    <p class="small muted" style="margin-top:0">${set?'Isi jumlah stok <b>sebenarnya</b> untuk semua bahan. Penjualan yang terjadi di outlet setelah ini dikirim otomatis ikut dihitung.':'Isi jumlah yang <b>ditambahkan</b> saja, kosongkan yang tidak ditambah.'}
    Stok sampai ke HP outlet saat HP itu online.</p>
    ${B.items.map(([id,n,u])=>`<div class="sgrid"><span>${n} <span class="muted small">(${u})</span></span><input class="inp" inputmode="numeric" data-k="${id}" placeholder="${set?'?':'+0'}"></div>`).join('')}
    <input class="inp" id="stNote" placeholder="Catatan (opsional)" style="margin-top:10px">
    <button class="btn pri blk" style="margin-top:12px" id="stSend">Kirim ke ${esc(name)}</button>`);
  $('#stSend').onclick=async()=>{
    const ch={};
    for(const [id,n] of B.items){
      const raw=$(`[data-k="${id}"]`).value.trim();
      if(set && raw===''){ toast(`Jumlah ${n} belum diisi`); return; }
      const v=parseInt(raw.replace(/[^\d-]/g,''))||0;
      if(set || v>0) ch[id]=v;
    }
    if(!Object.keys(ch).length){ toast('Isi minimal satu bahan'); return; }
    const id='o'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
    const ev={ts:Date.now(), type:set?(hasInit?'adjust':'init'):'in', changes:ch, note:$('#stNote').value.trim(), by:'Owner'};
    $('#stSend').disabled=true;
    try{
      // stok awal/koreksi = angka acuan bersama untuk semua HP di outlet itu
      if(set) await setDoc(doc(db,'biz',CUR,'outlets',key,'stockbase',id), {id, ts:ev.ts, type:ev.type, qty:ch, note:ev.note, by:'Owner (dashboard)', outlet:name, outletKey:key, deviceId:'dashboard'});
      await setDoc(doc(db,'biz',CUR,'outlets',key,'inbox',id), ev);
      closeSheet(); toast(`Terkirim ke ${name}. Masuk ke semua HP outlet itu saat online.`,3500); load();
    }
    catch(e){ $('#stSend').disabled=false; toast('Gagal mengirim: '+(e.code||e)); }
  };
};
