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
window.load=async function load(){
  if(LOADING) return; LOADING=true;
  if(!DATA[CUR]) $('#main').innerHTML='<p class="empty">Memuat data…</p>';
  const rg=range(MODE), other=CUR==='mamamatcha'?'tahukocek':'mamamatcha';
  try{
    const [daily, dailyOther, stockSnap, shiftSnap, cfgSnap] = await Promise.all([
      dailyFor(CUR,rg), dailyFor(other,rg),
      getDocs(collection(db,'biz',CUR,'outletStock')),
      getDocs(query(collection(db,'biz',CUR,'shifts'), orderBy('end','desc'), limit(10))),
      getDoc(doc(db,'biz',CUR,'meta','config'))
    ]);
    // satu outlet bisa punya beberapa dokumen stok (per HP): tampilkan yang paling baru per outlet
    const latest={}; stockSnap.docs.map(d=>d.data()).forEach(x=>{ const k=x.outlet; if(!latest[k] || (x.updatedAt||0)>(latest[k].updatedAt||0)) latest[k]=x; });
    const allStocks=stockSnap.docs.map(d=>d.data());
    DATA[CUR]={daily, dailyOther, stocks:Object.values(latest), allStocks, shifts:shiftSnap.docs.map(d=>({...d.data(), id:d.id})), cfg:cfgSnap.exists()?cfgSnap.data():null, rg};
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

/* ---------- tampilan ---------- */
function render(){
  const D=DATA[CUR]; if(!D) return;
  const B=BIZ[CUR], r=combine(D.daily), ro=combine(D.dailyOther), U=B.unit;
  const modes=[['today','Hari ini'],['yest','Kemarin'],['7d','7 hari'],['month','Bulan ini']];
  const items=Object.entries(r.items).sort((a,b)=>b[1].qty-a[1].qty), maxQ=items.length?items[0][1].qty:1;
  const outlets=Object.entries(r.outlets).sort((a,b)=>b[1].omzet-a[1].omzet);
  // daftar outlet: dari pengaturan owner + yang punya data stok
  const outNames=[...new Set([...(D.cfg?.outlets||[]), ...D.stocks.map(s=>s.outlet)])];
  $('#main').innerHTML=`
    <div class="seg">${modes.map(([k,l])=>`<button class="${MODE===k?'on':''}" onclick="setMode('${k}')">${l}</button>`).join('')}
      <button onclick="load()" title="Muat ulang">↻</button></div>
    <p class="small muted" style="margin:-4px 0 10px">${D.rg[0]===D.rg[1]?fD(D.rg[0]):fD(D.rg[0])+' s/d '+fD(D.rg[1])} · diperbarui ${fDT(LAST)} · gabungan kedua usaha: <b>${rp(r.omzet+ro.omzet)}</b></p>
    <div class="stats">
      <div class="stat big"><span>Omzet ${esc(B.name)}</span><b>${rp(r.omzet)}</b></div>
      <div class="stat"><span>Transaksi</span><b>${r.count}</b></div>
      <div class="stat"><span>${U==='cup'?'Cup':'Porsi'} terjual</span><b>${r.cups}</b></div>
      <div class="stat"><span>Pengeluaran</span><b>${rp(r.expense)}</b></div>
      <div class="stat"><span>Pendapatan bersih</span><b>${rp(r.net)}</b></div>
      <div class="stat"><span>Tunai di laci</span><b>${rp(r.cashNet)}</b></div>
      <div class="stat"><span>Dibatalkan</span><b>${r.voided}</b></div>
    </div>
    <div class="card"><h3>Per outlet</h3>
      ${outlets.length?outlets.map(([n,o])=>`<div class="kv"><span><b>${esc(n)}</b><div class="small muted">${o.count} trx · ${o.cups} ${U} · tunai di laci ${rp(o.cash-o.expense)} · sinkron ${ago(o.updatedAt)}</div></span><b>${rp(o.omzet)}</b></div>`).join(''):'<p class="muted small">Belum ada penjualan yang tersinkron di periode ini.</p>'}
    </div>
    <div class="grid2">
      <div class="card"><h3>Per metode bayar</h3>${Object.entries(r.byMethod).map(([m,v])=>`<div class="kv"><span>${m} <span class="muted small">(${v.n})</span></span><b>${rp(v.sum)}</b></div>`).join('')}</div>
      <div class="card"><h3>Pengeluaran</h3>${r.exps.length?r.exps.map(e=>`<div class="kv"><span>${esc(e.desc)} <span class="muted small">${esc(e.outlet)} · ${fDT(e.ts)}</span></span><b>${rp(e.amount)}</b></div>`).join(''):'<p class="muted small">Tidak ada pengeluaran.</p>'}</div>
    </div>
    <div class="card"><h3>Menu terlaris</h3>
      ${items.length?items.slice(0,12).map(([n,v],i)=>`<div style="padding:6px 0"><div style="display:flex;gap:8px"><span style="flex:1">${i+1}. ${esc(n)}</span><span class="small muted">${rp(v.sum)}</span><b style="min-width:62px;text-align:right">${v.qty} ${U}</b></div><div class="bar"><i style="width:${v.qty/maxQ*100}%"></i></div></div>`).join(''):'<p class="muted small">Belum ada penjualan.</p>'}
    </div>
    <div class="grid2">
      <div class="card"><h3>Per karyawan</h3>${Object.entries(r.emps).sort((a,b)=>b[1].sum-a[1].sum).map(([n,v])=>`<div class="kv"><span>${esc(n)} <span class="muted small">(${v.n} trx · ${v.cups} ${U})</span></span><b>${rp(v.sum)}</b></div>`).join('')||'<p class="muted small">-</p>'}</div>
      <div class="card"><h3>Bahan terpakai</h3>${B.items.filter(([id])=>r.use[id]).map(([id,n,u])=>`<div class="kv"><span>${n}</span><b>${r.use[id]} <span class="muted small">${u}</span></b></div>`).join('')||'<p class="muted small">-</p>'}</div>
    </div>
    <h3 style="margin:18px 0 8px">Stok tiap outlet <span class="small muted" style="font-weight:400">(posisi terakhir yang tersinkron)</span></h3>
    ${outNames.length?outNames.map(n=>stockCard(n, D.stocks.find(s=>s.outlet===n))).join(''):'<p class="muted small">Belum ada outlet yang tersinkron. Buka aplikasi kasir di HP outlet saat online.</p>'}
    ${devicesHtml(D)}
    <h3 style="margin:18px 0 8px">Shift terakhir</h3>
    <div class="card">${D.shifts.length?D.shifts.map(x=>`<div class="kv" style="cursor:pointer" onclick="showShift('${x.id}')"><span>${fDT(x.end)} · <b>${esc(x.outlet)}</b><div class="small muted">${esc(x.employee||'-')}${x.auto?' · otomatis':''}</div></span><b>${rp(x.omzet)}</b></div>`).join(''):'<p class="muted small">Belum ada shift yang tersinkron.</p>'}</div>`;
}
function stockCard(name, s){
  const B=BIZ[CUR];
  const rows = s ? s.items.map(i=>{ const st=!s.init?'':i.qty<=0?'<span class="pill out">Habis</span>':i.qty<=i.low?'<span class="pill low">Menipis</span>':''; return `<div class="kv"><span>${esc(i.name)}</span><span>${st} <b>${s.init?i.qty:'–'}</b> <span class="muted small">${esc(i.unit)}</span></span></div>`; }).join('')
                 : '<p class="muted small">HP outlet ini belum pernah mengirim data stok.</p>';
  const key = s ? s.outletKey : slugKey(name);
  return `<div class="card"><div class="outhead"><b>${esc(name)}</b>${s?`<span class="small muted">sinkron ${ago(s.updatedAt)}</span>`:''}</div>
    ${s && !s.init?'<p class="small" style="color:var(--red);margin:0 0 6px">Stok awal belum diisi</p>':''}${rows}
    <div style="display:flex;gap:8px;margin-top:10px">
      <button class="btn sm pri" style="flex:1" onclick="stockForm('${esc(key)}','${esc(name)}','in')">+ Tambah stok</button>
      <button class="btn sm" style="flex:1" onclick="stockForm('${esc(key)}','${esc(name)}','set',${s&&s.init?1:0})">${s&&s.init?'Koreksi stok':'Isi stok awal'}</button>
    </div></div>`;
}
/* ---------- perangkat (HP) yang mengirim data ---------- */
function devicesHtml(D){
  const dev={};
  D.daily.forEach(d=>{ const x=(dev[d.deviceId] ||= {outlet:d.outlet, omzet:0, cups:0, updatedAt:0}); x.omzet+=d.omzet||0; x.cups+=d.cups||0; x.updatedAt=Math.max(x.updatedAt,d.updatedAt||0); x.outlet=d.outlet; });
  (D.allStocks||D.stocks).forEach(s=>{ const x=(dev[s.deviceId] ||= {outlet:s.outlet, omzet:0, cups:0, updatedAt:0}); x.updatedAt=Math.max(x.updatedAt,s.updatedAt||0); });
  const list=Object.entries(dev).filter(([id])=>id && id!=='undefined');
  if(!list.length) return '';
  return `<h3 style="margin:18px 0 8px">Perangkat (HP) yang mengirim data</h3>
    <div class="card"><p class="small muted" style="margin:0 0 6px">Kode HP sama dengan yang tertulis di Pengaturan → Sinkron online di tiap HP. Kalau ada HP uji coba, hapus datanya di sini.</p>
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
window.setMode=m=>{ MODE=m; load(); };
window.showShift=id=>{ const x=DATA[CUR].shifts.find(s=>s.id===id); if(!x) return; sheet(shead('Ringkasan shift')+`<pre>${esc(x.text||'(ringkasan belum lengkap — menunggu isian susu dari outlet)')}</pre>`); };

/* ---------- kirim stok ke outlet ---------- */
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
    try{ await setDoc(doc(db,'biz',CUR,'outlets',key,'inbox',id), ev); closeSheet(); toast(`Terkirim ke ${name}. Masuk saat HP outlet online.`,3500); }
    catch(e){ $('#stSend').disabled=false; toast('Gagal mengirim: '+(e.code||e)); }
  };
};
