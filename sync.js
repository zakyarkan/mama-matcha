/* Sinkron online (Firebase) — dipakai bersama oleh aplikasi kasir Mamamatcha & Tahu Kocek.
   Aplikasi tetap bekerja offline: semua data ditulis dulu ke HP (localStorage),
   lalu modul ini mengirim antreannya ke Firestore saat ada internet,
   dan menerima menu terbaru + kiriman stok dari owner.
   Kontrak dengan app.js lewat window.SYNC_APP (lihat bagian "SINKRON ONLINE" di app.js). */
import {
  initializeApp, getAuth, signInAnonymously, onAuthStateChanged, GoogleAuthProvider,
  signInWithPopup, signInWithRedirect, getRedirectResult, signOut,
  getFirestore, doc, collection, setDoc, query, where, orderBy, limit, onSnapshot
} from './firebase.js';

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDhBWamVyb09mN3xOH6o0BgM4plzGIUtyY",
  authDomain: "kasir-usaha-92940.firebaseapp.com",
  projectId: "kasir-usaha-92940",
  storageBucket: "kasir-usaha-92940.firebasestorage.app",
  messagingSenderId: "625136089977",
  appId: "1:625136089977:web:a3aa47dc70674ca4d00da8"
};
// Daftar akun Google owner (harus sama dengan daftar di firestore.rules)
const OWNER_EMAILS = ['zakyarkant@gmail.com', 'uniquenunik44@gmail.com'];

const A = window.SYNC_APP;
const QKEY = A.prefix + 'syncq';
const INITKEY = A.prefix + 'sync_init';

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);

const ST = { user:null, owner:false, online:navigator.onLine, flushing:false, lastSync:+(localStorage.getItem(A.prefix+'sync_last')||0), error:'' };
function status(){ A.onStatus && A.onStatus({...ST, pending:readQ().length}); }

/* ---------- antrean kirim ---------- */
function readQ(){ try{ return JSON.parse(localStorage.getItem(QKEY)||'[]'); }catch(e){ return []; } }
function removeDone(done){ // hapus item yang terkirim, kecuali sudah diperbarui lagi (seq beda)
  const q=readQ().filter(x=>!done.some(d=>d.path===x.path && d.seq===x.seq));
  localStorage.setItem(QKEY, JSON.stringify(q));
}
// Ditolak server (mis. aturan keamanan belum dipasang): JANGAN dibuang, coba lagi 10 menit kemudian
function markDenied(items){
  const q=readQ();
  items.forEach(d=>{ const x=q.find(y=>y.path===d.path && y.seq===d.seq); if(x){ x.den=(x.den||0)+1; x.retryAt=Date.now()+10*60000; } });
  localStorage.setItem(QKEY, JSON.stringify(q.filter(x=>(x.den||0)<300)));   // ±2 hari ditolak terus baru dibuang
}
const eligible = () => readQ().filter(x=>!x.retryAt || x.retryAt<=Date.now());
const withTimeout = (p,ms) => Promise.race([p, new Promise((_,rej)=>setTimeout(()=>rej({code:'timeout'}),ms))]);

async function flush(){
  if(ST.flushing || !ST.user || !navigator.onLine) { status(); return; }
  ST.flushing=true; status();
  try{
    let q=eligible();
    while(q.length){
      const chunk=q.slice(0,20);
      const res=await Promise.allSettled(chunk.map(it=>withTimeout(setDoc(doc(db, ...it.path.split('/')), it.data, {merge:true}), 20000)));
      const done=[], denied=[]; let hardStop=false;
      res.forEach((r,i)=>{
        if(r.status==='fulfilled') done.push(chunk[i]);
        else if(r.reason && r.reason.code==='permission-denied'){ denied.push(chunk[i]); console.warn('[sync] ditolak', chunk[i].path); }
        else hardStop=true;     // offline / timeout: coba lagi nanti
      });
      removeDone(done);
      if(denied.length){ markDenied(denied); ST.error='Sebagian data belum diterima server (izin). Akan dicoba lagi otomatis.'; }
      if(done.length){ ST.lastSync=Date.now(); localStorage.setItem(A.prefix+'sync_last', ST.lastSync); }
      if(hardStop) break;
      q=eligible();
    }
    if(!readQ().some(x=>x.den)) ST.error='';
  }catch(e){ console.warn('[sync] flush', e); }
  ST.flushing=false; status();
}

/* ---------- terima data dari server ---------- */
let unsubCfg=null, unsubInbox=null, unsubBase=null, unsubPeers=null, inboxKey='';
function subscribe(){
  if(!ST.user) return;
  if(!unsubCfg){
    unsubCfg=onSnapshot(doc(db,'biz',A.biz,'meta','config'),
      s=>{ if(s.exists()) A.onConfig(s.data()); },
      e=>console.warn('[sync] config', e && e.code));
  }
  const key=A.outletKey();
  if(key!==inboxKey){
    [unsubInbox, unsubBase, unsubPeers].forEach(f=>f && f());
    inboxKey=key;
    unsubInbox=onSnapshot(query(collection(db,'biz',A.biz,'outlets',key,'inbox'), where('ts','>=',A.inboxSince())),
      s=>s.docChanges().forEach(c=>{ if(c.type==='added') A.onInbox({...c.doc.data(), id:c.doc.id, _ok:key}); }),
      e=>console.warn('[sync] inbox', e && e.code));
    // Stok bersama per outlet: stok awal/koreksi terbaru + perubahan dari HP lain di outlet yang sama
    unsubBase = A.onBase ? onSnapshot(query(collection(db,'biz',A.biz,'outlets',key,'stockbase'), orderBy('ts','desc'), limit(1)),
      s=>s.docs.forEach(d=>A.onBase({...d.data(), id:d.id}, key)),
      e=>console.warn('[sync] stockbase', e && e.code)) : null;
    unsubPeers = A.onPeers ? onSnapshot(query(collection(db,'biz',A.biz,'outletStock'), where('outletKey','==',key)),
      s=>A.onPeers(s.docs.map(d=>d.data()), key),
      e=>console.warn('[sync] outletStock', e && e.code)) : null;
  }
}
function unsubscribeAll(){ [unsubCfg, unsubInbox, unsubBase, unsubPeers].forEach(f=>f && f()); unsubCfg=unsubInbox=unsubBase=unsubPeers=null; inboxKey=''; }

/* ---------- login ---------- */
const isOwnerUser = u => !!(u && !u.isAnonymous && u.email && OWNER_EMAILS.includes(u.email.toLowerCase()));
onAuthStateChanged(auth, async u=>{
  if(u && !u.isAnonymous && !isOwnerUser(u)){   // akun Google lain: tolak, kembali anonim
    A.toast && A.toast('Akun '+u.email+' bukan akun owner.');
    await signOut(auth); return;
  }
  const wasOwner=ST.owner;
  ST.user=u; ST.owner=isOwnerUser(u);
  if(ST.owner && !wasOwner && A.onOwnerLogin) setTimeout(()=>A.onOwnerLogin(), 300);
  if(!u){ unsubscribeAll(); status(); ensureSignedIn(); return; }
  if(!localStorage.getItem(INITKEY)){ // pertama kali tersambung: unggah semua data lama sekali
    try{ A.initialUpload(); localStorage.setItem(INITKEY, String(Date.now())); }catch(e){ console.warn(e); }
  }
  unsubscribeAll(); subscribe(); status(); flush();
});
let signingIn=false;
async function ensureSignedIn(){
  if(auth.currentUser || signingIn || !navigator.onLine) return;
  signingIn=true;
  try{ await signInAnonymously(auth); }catch(e){ ST.error='Belum bisa tersambung ke server'; console.warn('[sync] anon', e && e.code); }
  signingIn=false; status();
}
getRedirectResult(auth).catch(()=>{});
auth.authStateReady ? auth.authStateReady().then(()=>{ if(!auth.currentUser) ensureSignedIn(); }) : ensureSignedIn();

async function loginOwner(){
  const p=new GoogleAuthProvider(); p.setCustomParameters({prompt:'select_account'});
  try{ await signInWithPopup(auth,p); }
  catch(e){
    if(e && (e.code==='auth/popup-blocked' || e.code==='auth/operation-not-supported-in-this-environment')) return signInWithRedirect(auth,p);
    if(e && e.code!=='auth/popup-closed-by-user' && e.code!=='auth/cancelled-popup-request') A.toast && A.toast('Login gagal: '+(e.code||e));
  }
}
async function logoutOwner(){ await signOut(auth); }

window.addEventListener('online', ()=>{ ST.online=true; ensureSignedIn(); flush(); });
window.addEventListener('offline', ()=>{ ST.online=false; status(); });
window.addEventListener('syncq', ()=>{ status(); setTimeout(flush, 300); });
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState==='visible') flush(); });
setInterval(flush, 30000);

window.SYNC = { flush, loginOwner, logoutOwner, isOwner:()=>ST.owner, resubscribe:()=>subscribe(), state:()=>({...ST, pending:readQ().length}), ownerEmails:OWNER_EMAILS };
status();
