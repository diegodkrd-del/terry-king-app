'use strict';
const PRACTICE=document.documentElement.dataset.practice==='1',DBN=PRACTICE?'terry-practice':'terry-king';
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const clock=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
const store={get(k,d){try{return JSON.parse(localStorage.getItem(DBN+k))??d}catch{return d}},set(k,v){try{localStorage.setItem(DBN+k,JSON.stringify(v))}catch{}}};
const helper=()=>store.get('helper','Diego');
let toastT;function toast(m,err){const t=$('#toast');t.textContent=m;t.className=err?'err':'';t.hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>t.hidden=true,err?9000:4000)}
const guard=f=>async(...a)=>{try{return await f(...a)}catch(e){console.warn(e);toast(e.message||'Something went wrong. Please try again.',true)}};

// ---------- storage on the phone: every few seconds of a recording are written at once
let db;
const openDb=()=>new Promise((ok,no)=>{const r=indexedDB.open(DBN,1);r.onupgradeneeded=()=>{r.result.createObjectStore('items',{keyPath:'id'});r.result.createObjectStore('chunks')};r.onsuccess=()=>ok(db=r.result);r.onerror=()=>no(Error('This phone does not allow the app to save. Is Private Browsing on?'))});
const tx=(s,mode,f)=>new Promise((ok,no)=>{const t=db.transaction(s,mode);let r=f(t);t.oncomplete=()=>ok(r&&'result'in r?r.result:r);t.onerror=t.onabort=()=>no(Error('The phone could not save. Its memory may be full. Please call '+helper()+'.'))});
const put=i=>tx(['items'],'readwrite',t=>t.objectStore('items').put(i));
const all=async()=>(await tx(['items'],'readonly',t=>t.objectStore('items').getAll())).sort((a,b)=>a.id<b.id?1:-1);
const range=id=>IDBKeyRange.bound([id,0],[id,1e9]);
const addChunk=(id,n,buf)=>tx(['chunks'],'readwrite',t=>{t.objectStore('chunks').put(buf,[id,n])});
const sound=async i=>new Blob(await tx(['chunks'],'readonly',t=>t.objectStore('chunks').getAll(range(i.id))),{type:i.mime.split(';')[0]});
const drop=id=>tx(['items','chunks'],'readwrite',t=>{t.objectStore('items').delete(id);t.objectStore('chunks').delete(range(id))});
const newId=()=>{const d=new Date(),p=(n,l=2)=>String(n).padStart(l,'0');return `${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${Math.random().toString(16).slice(2,8)}`};

// ---------- recorder, used for real stories, lessons and permissions
const MIME=()=>['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg'].find(m=>window.MediaRecorder&&MediaRecorder.isTypeSupported(m));
let level=0,live=null;
async function askMic(){if(!navigator.mediaDevices||!MIME())throw Error('This phone is too old, or the page was not opened with https.');
 try{return await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:true,autoGainControl:true}})}
 catch(e){throw Error(e.name==='NotAllowedError'?'The microphone is closed. Close the app, open it again, and touch Allow when the phone asks.':'I cannot find the microphone. Is another app using it?')}}
async function record({onTick,onChunk}){hush();const stream=await askMic(),mr=new MediaRecorder(stream,{mimeType:MIME(),audioBitsPerSecond:96000}),R={mr,secs:0,quiet:0,parts:[],fail:null,chain:Promise.resolve()};
 const AC=window.AudioContext||window.webkitAudioContext,ac=new AC(),an=ac.createAnalyser(),buf=new Uint8Array(1024);ac.createMediaStreamSource(stream).connect(an);ac.resume?.();
 navigator.wakeLock?.request('screen').then(l=>R.lock=l).catch(()=>{});
 mr.ondataavailable=e=>{if(!e.data.size)return;const n=R.parts.push(e.data)-1;if(onChunk)R.chain=R.chain.then(async()=>onChunk(n,await e.data.arrayBuffer())).catch(x=>R.fail=x)};
 let last=Date.now();R.timer=setInterval(()=>{const now=Date.now(),dt=(now-last)/1000;last=now;if(mr.state!=='recording'){level=0;return}an.getByteTimeDomainData(buf);let m=0;for(const v of buf)m+=((v-128)/128)**2;level=level*.6+Math.sqrt(m/buf.length)*.4;R.secs+=dt;R.quiet=level<.006?R.quiet+dt:0;onTick?.(R)},100);
 R.stop=()=>R.done||(R.done=(async()=>{clearInterval(R.timer);level=0;live=null;if(mr.state!=='inactive')await new Promise(ok=>{mr.addEventListener('stop',ok,{once:true});mr.stop()});
  stream.getTracks().forEach(t=>t.stop());ac.close();R.lock?.release().catch(()=>{});await R.chain;if(R.fail)throw R.fail;return new Blob(R.parts,{type:mr.mimeType.split(';')[0]})})());
 stream.getAudioTracks()[0].onended=()=>{if(live===R)R.onlost?.()};mr.start(3000);live=R;return R}
const player=new Audio();let playUrl;
function play(blob,btn,label){if(!player.paused){player.pause();btn.textContent=label;return}hush();URL.revokeObjectURL(playUrl);player.src=playUrl=URL.createObjectURL(blob);btn.textContent='Stop';player.onended=player.onerror=()=>btn.textContent=label;return player.play()}
const quietPlayer=()=>player.pause();

// ---------- the voice that reads the lessons aloud
const hush=()=>{try{speechSynthesis.cancel()}catch{}};
function say(t){hush();if(!store.get('voice',true)||!window.speechSynthesis)return;const u=new SpeechSynthesisUtterance(t);u.lang='en-US';u.rate=.9;speechSynthesis.speak(u)}

// ---------- screens
const app=$('#app');let leave=null;
function screen(html,cls=''){leave?.();leave=null;quietPlayer();app.innerHTML=html;const m=app.querySelector('main');if(m&&cls)m.className=cls;scrollTo(0,0)}
const on=(s,f)=>{const e=app.querySelector(s);if(e)e.onclick=guard(f)};
const head=(t,b='← Back')=>`<div class="head"><button id="back">${b}</button><h1>${t}</h1></div>`;
const STAGE=`<div id="stage"><canvas></canvas><button id="rec">Tell a story</button></div><p class="hint" id="hint" role="status"></p><button id="pause" hidden>Pause</button>`;
const calm=matchMedia('(prefers-reduced-motion: reduce)').matches;
(function draw(t){const cv=$('#stage canvas');if(cv){const r=cv.getBoundingClientRect(),d=devicePixelRatio,cx=cv.getContext('2d');if(cv.width!==Math.round(r.width*d)){cv.width=Math.round(r.width*d);cv.height=Math.round(r.height*d)}
 cx.setTransform(d,0,0,d,0,0);cx.clearRect(0,0,r.width,r.height);for(let i=0;i<4;i++){const y=r.height*(.23+i*.18),a=calm?0:Math.min(22,level*150)*(1-i*.12);cx.beginPath();cx.lineWidth=1.5+i*1.1;cx.strokeStyle='#8fa39b';for(let x=0;x<=r.width;x+=5){const p=x/r.width;cx.lineTo(x,y+Math.sin(p*Math.PI)*a*Math.sin((t||0)/38+i*1.7)*Math.sin(p*Math.PI*(2+i)))}cx.stroke()}}requestAnimationFrame(draw)})();
const hint=(m,w)=>{const h=$('#hint');if(h){h.textContent=m;h.className='hint'+(w?' warn':'')}};
const tick=R=>hint(R.fail?R.fail.message:R.quiet>8?'I cannot hear you. Come a little closer.':'I am listening.  '+clock(R.secs),R.fail||R.quiet>8);
function pauseBtn(){on('#pause',()=>{const m=live?.mr;if(!m)return;if(m.state==='recording'){m.pause();$('#pause').textContent='Go on';hint('Paused. Take your time.')}else{m.resume();$('#pause').textContent='Pause'}})}
function busy(yes){$('#rec').textContent=yes?"I'm finished":'Tell a story';$('#rec').className=yes?'on':'';$('#pause').hidden=!yes;$('#pause').textContent='Pause';app.querySelectorAll('.idle').forEach(e=>e.hidden=yes)}

// ---------- home
let question='',part='',skipped=new Set();
async function pick(from){const told=new Set((await all()).map(i=>i.prompt)),free=p=>p.q.find(x=>!told.has(x)&&!skipped.has(x));let p=LIFE.find(p=>p.id===(from||part))||LIFE.find(free)||LIFE[0];
 if(!free(p)){const i=LIFE.indexOf(p);p=[...LIFE.slice(i+1),...LIFE.slice(0,i)].find(free)}
 if(!p){if(skipped.size){skipped.clear();return pick(from)}question=part='';return}part=p.id;question=free(p)}
async function home(msg){const own=home.own;if(!own&&!question)await pick();const p=LIFE.find(p=>p.id===part),n=(await all()).filter(i=>!i.sent).length;
 screen(`<div class="head idle"><h1>Terry King</h1><button id="help">Teach me</button></div><main><div style="text-align:center;display:grid;gap:6px;flex:1;align-content:center">${own||!question?'<p style="font-size:29px;font-weight:700">Tell any story you like.</p>':`<p class="where">${p.name}</p><p style="font-size:28px;font-weight:700;line-height:1.25;text-wrap:balance">${question}</p>`}</div>
 <div class="two idle"><button id="other">Another question</button><button id="own">My own story</button></div>${STAGE}</main><nav class="idle"><button id="parts">My life</button><button id="list">My stories</button><button id="send"${n?' class="main"':''}>Send${n?` (${n})`:''}</button></nav>`);
 hint(msg||'Touch the red circle and start talking.');pauseBtn();
 on('#rec',async()=>{if(live)return finish();$('#rec').disabled=true;try{const it={id:newId(),kind:'story',prompt:own?'':question,part:own?'':part,created:new Date().toISOString(),mime:MIME()||'',secs:0,status:'rec',sent:false};
   const R=await record({onTick:tick,onChunk:async(n,b)=>{await addChunk(it.id,n,b)}});it.mime=R.mr.mimeType||it.mime;await put(it);R.item=it;R.onlost=()=>finish('The phone stopped the recording.');busy(true)}catch(e){hint(e.message,true)}finally{const b=$('#rec');if(b)b.disabled=false}});
 on('#other',async()=>{home.own=false;if(question)skipped.add(question);await pick();home()});on('#own',()=>{home.own=true;home()});
 on('#parts',parts);on('#list',list);on('#send',send);on('#help',lessons)}
async function finish(why){const R=live;if(!R||!R.item)return;$('#rec').disabled=true;hint('Saving…');const it=R.item;let err;try{await R.stop()}catch(e){err=e}
 it.secs=Math.round(R.secs);it.status='ok';const size=(await sound(it)).size;if(!size){await drop(it.id);await home();return hint(err?.message||'Nothing was recorded. Please try again.',true)}
 await put(it);home.own=false;if(it.prompt)skipped.add(it.prompt);await pick();await home(why?why+' What you said is saved.':'Saved. Thank you, Terry.');if(err)hint(err.message,true)}
// Leaving the app closes the microphone, so what was said is saved at that moment.
document.addEventListener('visibilitychange',()=>{if(document.hidden){hush();if(live?.item)finish('You left the app.').catch(()=>{});else live?.onlost?.()}});

async function parts(){const told=new Set((await all()).map(i=>i.prompt));screen(head('My life')+`<main>${LIFE.map((p,i)=>{const n=p.q.filter(q=>told.has(q)).length;return `<button data-p="${p.id}" style="text-align:left">${i+1}. ${p.name}<br><span class="small" style="font-weight:400">${n?`${n} of ${p.q.length} answered`:'Not started yet'}</span></button>`}).join('')}</main>`);
 on('#back',()=>home());app.querySelector('main').onclick=guard(async e=>{const b=e.target.closest('[data-p]');if(!b)return;const p=LIFE.find(p=>p.id===b.dataset.p);p.q.forEach(q=>skipped.delete(q));home.own=false;await pick(p.id);home()})}
const when=i=>new Date(i.created).toLocaleDateString('en-US',{month:'long',day:'numeric'});
const name=i=>i.kind==='consent'?'My permission: '+(i.which==='book'?'books':'my voice'):i.prompt||'My own story';
async function list(){const L=await all();screen(head('My stories')+`<main>${L.map(i=>`<div class="card"><b>${esc(name(i))}</b><span class="small">${when(i)}, ${clock(i.secs)} ${i.sent?'<span class="ok">✓ Sent</span>':'· Not sent yet'}</span><button data-i="${i.id}">Listen</button></div>`).join('')||'<p>No stories yet. Go back and touch the red circle.</p>'}</main>`);
 on('#back',()=>home());app.querySelector('main').onclick=guard(async e=>{const i=L.find(x=>x.id===e.target.dataset.i);if(i)await play(await sound(i),e.target,'Listen')})}

// ---------- sending: one file with the recordings and their questions
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^c>>>1:c>>>1;t[n]=c>>>0}return t})();
function zip(files){const out=[],dir=[];let at=0,dl=0;for(const [nm,data] of files){let c=~0;for(let i=0;i<data.length;i++)c=CRC[(c^data[i])&255]^c>>>8;c=~c>>>0;const n=new TextEncoder().encode(nm),h=(sig,extra)=>{const b=new DataView(new ArrayBuffer(sig===0x04034b50?30:46)),o=extra?2:0;b.setUint32(0,sig,true);if(extra)b.setUint16(4,20,true);b.setUint16(4+o,20,true);b.setUint16(12+o,0x21,true);b.setUint32(14+o,c,true);b.setUint32(18+o,data.length,true);b.setUint32(22+o,data.length,true);b.setUint16(26+o,n.length,true);if(extra)b.setUint32(42,at,true);return new Uint8Array(b.buffer)};
  out.push(h(0x04034b50),n,data);dir.push(h(0x02014b50,1),n);dl+=46+n.length;at+=30+n.length+data.length}
 const e=new DataView(new ArrayBuffer(22));e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,dl,true);e.setUint32(16,at,true);return new Blob([...out,...dir,new Uint8Array(e.buffer)],{type:'application/zip'})}
async function pack(){const files=[],items=[];let size=0;for(const i of (await all()).filter(i=>!i.sent&&i.status==='ok').reverse()){const b=new Uint8Array(await (await sound(i)).arrayBuffer());if(items.length&&size+b.length>80e6)break;size+=b.length;const f=i.id+(/mp4/.test(i.mime)?'.m4a':/ogg/.test(i.mime)?'.ogg':'.webm');files.push([f,b]);items.push({...i,file:f})}
 if(!items.length)return null;files.unshift(['stories.json',new TextEncoder().encode(JSON.stringify({app:'terry-king',v:1,practice:PRACTICE,items}))]);const s=items[items.length-1].id.slice(0,15);
 return {items,file:new File([zip(files)],`Terry ${PRACTICE?'PRACTICE ':''}stories ${s}.zip`,{type:'application/zip'})}}
async function send(){screen(head('Send')+'<main><p>One moment…</p></main>');on('#back',()=>home());const m=app.querySelector('main'),P=await pack(),h=esc(helper());if(!m.isConnected)return;
 if(!P){m.innerHTML=`<p>There is nothing new to send. ${h} has everything.</p>`;return}
 const n=P.items.length,can=!!navigator.canShare?.({files:[P.file]});m.innerHTML=`<p>You have <b>${n} ${n===1?'new recording':'new recordings'}</b> for ${h}.</p><ol class="steps"><li><span>Touch the green button below.</span></li>${can?`<li><span>Touch <b>WhatsApp</b>. If you do not see it, slide the row of small pictures to the left.</span></li><li><span>Touch <b>${h}</b>, then <b>Next</b> or the arrow, to send.</span></li>`:`<li><span>Open <b>WhatsApp</b> and the chat with <b>${h}</b>.</span></li><li><span>Touch the paper clip, then <b>Document</b>.</span></li><li><span>Choose the file that begins with <b>Terry</b>, and send it.</span></li>`}</ol><button class="main" id="go">${can?`Send to ${h}`:'Save the file'}</button><div id="did" hidden class="card"><b>Do you see it in WhatsApp?</b><button class="main" id="yes">Yes, it is sent</button><button id="no">Not yet</button></div>`;
 on('#go',async()=>{if(can){try{await navigator.share({files:[P.file]})}catch(e){if(e.name!=='AbortError')throw Error('The phone could not open the sending window. Please try again.')}}
  else{const a=document.createElement('a');a.href=URL.createObjectURL(P.file);a.download=P.file.name;a.click();toast('Saved in Downloads. Now open WhatsApp.')}$('#did').hidden=false;$('#did').scrollIntoView({block:'end'})});
 on('#yes',async()=>{for(const i of P.items){const {file,...x}=i;await put({...x,sent:true})}home('Wonderful. Your stories are on their way.')});on('#no',()=>{$('#did').hidden=true;toast('No problem. Touch the green button and try again.')})}

// ---------- permissions
async function perms(){const L=(await all()).filter(i=>i.kind==='consent'),T={book:'Books of my stories',voice:'A computer copy of my voice'};
 screen(head('My permissions')+`<main><p>These are your choices. Say yes only if you want to. You can say no, or change your mind later.</p>${Object.keys(T).map(k=>{const c=L.find(i=>i.which===k);return `<div class="card"><h2>${T[k]}</h2>${c?`<p class="ok">✓ You recorded your yes on ${when(c)}.</p><p class="small">${c.sent?'':'It still has to be sent. Go back and touch Send. '}To take it back, tell ${esc(helper())}.</p>`:`<button data-k="${k}">Read it and decide</button>`}</div>`}).join('')}</main>`);
 on('#back',lessons);app.querySelector('main').onclick=guard(e=>{const k=e.target.dataset.k;if(k)permit(k,T[k])})}
function permit(k,title){const words=PRACTICE?CONSENT.practice:CONSENT[k];screen(head(title)+`<main><p>If you agree, write your name, touch the button, and read these words aloud:</p><blockquote>${esc(words)}</blockquote><label>Your full name<input id="nm" autocomplete="off" autocapitalize="words"></label><button class="main" id="yes">Record my yes</button><p class="hint" id="hint"></p></main>`);
 on('#back',async()=>{if(live)await live.stop();perms()});let R;
 on('#yes',async()=>{const b=$('#yes');if(!R){const nm=$('#nm').value.trim();if(!nm||(!PRACTICE&&nm.toLowerCase()!=='terry king'))throw Error('Please write your full name: Terry King.');b.disabled=true;try{R=await record({onTick:tick});R.onlost=()=>{live?.stop();R=null;perms()}}finally{b.disabled=false}b.textContent="I'm finished reading";return}
  const X=R,blob=await X.stop();R=null;if(X.secs<4){b.textContent='Record my yes';throw Error('That was very short. Please read all the words aloud.')}
  const it={id:newId(),kind:'consent',which:k,name:$('#nm').value.trim(),words,prompt:'',part:'',created:new Date().toISOString(),mime:blob.type,secs:Math.round(X.secs),status:'ok',sent:false};await addChunk(it.id,0,await blob.arrayBuffer());await put(it);toast('Thank you. Your yes is saved.');perms()})}

// ---------- for the helper
async function helperPage(){const L=await all(),u=await navigator.storage?.estimate?.().catch(()=>null);screen(head('For the helper')+`<main><label>Who receives the stories?<input id="hn" value="${esc(helper())}"></label><button class="main" id="sv">Save the name</button><p class="small">${L.length} recordings on this phone${u?`, ${(u.usage/1e6).toFixed(0)} MB used`:''}.</p><button id="cl">Remove the recordings already sent</button><button id="ls">Start the lessons from the beginning</button><button id="inst"${installer?'':' hidden'}>Put the app on the Home Screen</button><button class="bad" id="er">Erase everything on this phone</button><p class="small">Before you remove or erase, check that the recordings arrived and play on your computer.</p></main>`);
 on('#back',lessons);const sure=(s,m,f)=>on(s,async()=>{const b=$(s);if(!b.dataset.sure){b.dataset.sure=1;b.textContent=m;return}await f()});
 on('#sv',()=>{store.set('helper',$('#hn').value.trim()||'Diego');toast('Saved.')});on('#ls',()=>{store.set('done',[]);hello()});on('#inst',addApp);
 sure('#cl','Touch again to remove them',async()=>{for(const i of L)if(i.sent&&i.kind==='story')await drop(i.id);toast('Done.');helperPage()});
 sure('#er',`Touch again: ${L.filter(i=>!i.sent).length} not sent will be lost`,async()=>{for(const i of L)await drop(i.id);store.set('done',[]);skipped.clear();question=part='';hello()})}

// ---------- start
const ua=navigator.userAgent,IOS=/iPhone|iPad|iPod/.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1),SOLO=navigator.standalone===true||matchMedia('(display-mode: standalone)').matches;
let installer;async function addApp(){if(!installer)return;const e=installer;installer=null;e.prompt();await e.userChoice;const b=$('#inst');if(b)b.hidden=true}
addEventListener('beforeinstallprompt',e=>{e.preventDefault();installer=e;const b=$('#inst');if(b)b.hidden=false});
const SHARE='<svg viewBox="0 0 48 48" fill="none" stroke="#1c5244" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M16 19h-5v23h26V19h-5M24 30V6M16 13l8-8 8 8"/></svg>',PLUS='<svg viewBox="0 0 48 48" fill="none" stroke="#1c5244" stroke-width="3.5" stroke-linecap="round"><rect x="7" y="7" width="34" height="34" rx="8"/><path d="M24 16v16M16 24h16"/></svg>';
function install(){screen(`<main><h1>Put Terry King Stories on this phone</h1><p>Do this only once. Go slowly, one step at a time.</p><ol class="steps">
 <li><span>Touch this sign at the bottom or top of the screen: ${SHARE}<br><span class="small">If you do not see it, touch the three dots first, then Share.</span></span></li>
 <li><span>Slide the list up with your finger until you see <b>Add to Home Screen</b> ${PLUS} and touch it.<br><span class="small">If it is not there, touch More or View More.</span></span></li>
 <li><span>Touch <b>Add</b>, at the top right.</span></li>
 <li><span>This page closes. Look for this picture on your phone and touch it:<br><img src="icon-180.png" alt="A red circle on four strings" width="84" height="84" style="border-radius:19px;margin-top:8px"></span></li></ol><button id="rd">Read this to me</button><p class="small">Nothing is recorded on this page. The recording starts in the app with the red circle.</p></main>`);
 on('#rd',()=>say('Step one. Touch the sign with a square and an arrow pointing up. Step two. Slide the list up, and touch, Add to Home Screen. Step three. Touch Add, at the top right. Step four. Look for the red circle on your phone, and touch it.'))}
async function recover(){for(const i of await all())if(i.status==='rec'){const s=(await sound(i)).size;if(s>2000)await put({...i,status:'ok',secs:Math.round(s/12000)});else await drop(i.id)}}
