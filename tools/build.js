// Builds docs/index.html: OBM Emergency Management dashboard + tracker (src/app.html + private/actions.json + logo), saving to Firebase,
// gzip + AES-256-GCM encrypted behind the team password (same scheme as the NMG trackers).
// Also writes private/preview.html (plain, browser-only storage) for local checks.
// Usage: node tools/build.js
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const PW = fs.readFileSync(path.join(ROOT, 'private', 'team-code.txt'), 'utf8').trim();
const FB = JSON.parse(fs.readFileSync(path.join(ROOT, 'private', 'firebase-config.json'), 'utf8'));
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'private', 'actions.json'), 'utf8'));
const EMAIL = 'obmem@obm-em-tracker.web.app';
const FBV = '10.14.1';
const logo = 'data:image/png;base64,' + fs.readFileSync(path.join(ROOT, 'src', 'obm-logo.png')).toString('base64');
let app = fs.readFileSync(path.join(ROOT, 'src', 'app.html'), 'utf8');
if (!app.includes('/*DATA*/null') || !app.includes('/*LOGO*/')) throw new Error('placeholders missing');
app = app.replace('/*DATA*/null', JSON.stringify(DATA).replace(/</g, '\\u003c')).replace('/*LOGO*/', logo);

const fbBackend = `<script>
(function(){
 var PW=window.__PHK||"";try{delete window.__PHK}catch(e){window.__PHK=undefined}
 var ready=Promise.resolve(false),root=null,aCb=null,lCb=null;
 try{
  if(!window.firebase)throw new Error("Firebase SDK not loaded");
  firebase.initializeApp(${JSON.stringify(FB)});
  var db=firebase.firestore();root=db.doc("apps/obmem");
  var auth=firebase.auth();
  ready=auth.setPersistence(firebase.auth.Auth.Persistence.NONE)
   .then(function(){return auth.signInWithEmailAndPassword(${JSON.stringify(EMAIL)},PW)})
   .then(function(){
     root.collection("actions").onSnapshot(function(q){var o={};q.forEach(function(d){o[d.id]=d.data()});aCb&&aCb(o)},function(e){console.warn("actions",e&&e.code)});
     root.collection("log").orderBy("at","desc").limit(200).onSnapshot(function(q){var a=[];q.forEach(function(d){a.push(d.data())});lCb&&lCb(a)},function(e){console.warn("log",e&&e.code)});
     return true},function(e){console.warn("sign-in failed",e&&e.code);return false});
 }catch(e){console.warn("firebase unavailable",e)}
 window.OBM_BACKEND={ready:ready,
  onActions:function(cb){aCb=cb},onLog:function(cb){lCb=cb},
  save:function(id,rec,entry){return ready.then(function(ok){if(!ok)throw new Error("not signed in");
    var b=root.firestore.batch();b.set(root.collection("actions").doc(id),rec);b.set(root.collection("log").doc(),entry);return b.commit()})}};
})();
</script>`;

const localBackend = `<script>
(function(){var K="obmem-preview",aCb=null,lCb=null;
 function load(){try{return JSON.parse(localStorage.getItem(K))||{a:{},l:[]}}catch(e){return{a:{},l:[]}}}
 window.OBM_BACKEND={ready:Promise.resolve(true),
  onActions:function(cb){aCb=cb;setTimeout(function(){cb(load().a)})},onLog:function(cb){lCb=cb;setTimeout(function(){cb(load().l)})},
  save:function(id,rec,entry){var s=load();s.a[id]=rec;s.l.unshift(entry);s.l=s.l.slice(0,200);localStorage.setItem(K,JSON.stringify(s));aCb&&aCb(s.a);lCb&&lCb(s.l);return Promise.resolve()}};
})();
</script>`;

const inject = (html, be) => html.replace('</head>', be + '\n</head>');
const inner = inject(app, fbBackend);
fs.writeFileSync(path.join(ROOT, 'private', 'preview.html'), inject(app, localBackend));
fs.writeFileSync(path.join(ROOT, 'private', 'plain.html'), inner);

const ITER = 310000, salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
const key = crypto.pbkdf2Sync(PW, salt, ITER, 32, 'sha256');
const c = crypto.createCipheriv('aes-256-gcm', key, iv);
const ct = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(inner, 'utf8'), { level: 9 })), c.final(), c.getAuthTag()]);
const payload = { v: 1, it: ITER, s: salt.toString('base64'), i: iv.toString('base64'), d: ct.toString('base64') };
const sdk = ['app', 'auth', 'firestore'].map(m => `<script src="https://www.gstatic.com/firebasejs/${FBV}/firebase-${m}-compat.js"></script>`).join('\n');
const loader = fs.readFileSync(path.join(__dirname, 'loader.html'), 'utf8')
  .replace('<!--FIREBASE-->', sdk).replace('/*PAYLOAD*/null', JSON.stringify(payload));
if (/Breathing apparatus|Lukas|Davyhurst Emergency Services Hub|SESO/i.test(loader)) throw new Error('plaintext leaked into the public page');
fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs', 'index.html'), loader);
console.log('plain', inner.length, 'bytes; encrypted page', loader.length, 'bytes;', DATA.actions.length, 'actions');
