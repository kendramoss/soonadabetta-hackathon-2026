import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';
import * as MX from './machine.js';
const $=i=>document.getElementById(i), T=await (await fetch('timing.json')).json(), L=T.lines;
const W=(l,w)=>L[l].words[w].t;
const cl=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)), E=x=>{x=cl(x);return x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2}, O=x=>1-Math.pow(1-cl(x),4);
const P=(t,a,d=.5)=>E((t-a)/d), Q=(t,a,d=.35)=>O((t-a)/d);
const K=(t,ks)=>{let v=ks[0][1];for(let i=1;i<ks.length;i++){const[at,to,d=.7]=ks[i];const e=E((t-at)/d);v=v.map((q,j)=>q+(to[j]-q)*e)}return v};
// ---------- captions
const cx=document.createElement('canvas').getContext('2d');
await Promise.all(['500 80px F','800 80px F','700 60px F','500 30px M','700 60px M'].map(f=>document.fonts.load(f)));
const meas=(s,b)=>{cx.font=(b?800:500)+' 80px F';return cx.measureText(s).width-1.5*s.length};
const chunks=[];L.forEach((l,li)=>{let c=[];l.words.forEach((w,i)=>{c.push(w);if(i==l.words.length-1||l.words[i+1].c!=w.c){chunks.push({w:c,a:c[0].t,li});c=[]}})});
// Fewer, longer chunks (#268 review): join a short chunk to the next one in the same line, up to 6 words.
for(let i=0;i<chunks.length-1;i++){const c=chunks[i],d=chunks[i+1];if(c.li==d.li&&c.w.length<4&&c.w.length+d.w.length<=6&&c.w.concat(d.w).map(w=>w.w).join(' ').length<=28){c.w=c.w.concat(d.w);chunks.splice(i+1,1);i--}}
chunks.forEach((c,i)=>{c.b=i+1<chunks.length?Math.min(chunks[i+1].a,L[c.li].t1+.45,chunks[i+1].a-.22):L[c.li].t1+.4;if(i+1<chunks.length&&chunks[i+1].li==c.li)c.b=chunks[i+1].a;});
const END=W(32,0)-.15;
// The whole phrase shows from its first word (#268 review): words already said in full colour, the word
// being said bold, words still to come faint. Laid out once at bold width, so nothing moves.
function caption(t,dark){const C=$('cap');C.innerHTML='';if(t>END)return;const c=chunks.find(c=>t>=c.a-.03&&t<c.b);if(!c)return;
 const n=c.w.filter(w=>t>=w.t-.03).length;if(!n)return;
 const ws=c.w.map(w=>meas(w.w,true)),tot=ws.reduce((a,b)=>a+b,0)+22*(ws.length-1);let x0=960-tot/2;const X=ws.map(v=>{const r=x0;x0+=v+22;return r});
 const intro=Q(t-c.a+.03,0,.22),fg=dark?'#fff':'#0c0f14',dim=dark?'#c9d1db':'#3a414b';
 c.w.forEach((w,i)=>{const said=i<n,cur=i==n-1,e=cur?Q(t-w.t+.03,0,.2):1,s=document.createElement('span');s.textContent=w.w;const kx=0;
  s.style.cssText=`left:${X[i]+kx}px;top:110px;font-weight:${cur||w.k&&said?800:600};color:${said?(cur||w.k?fg:dim):(dark?'#5d6672':'#a7aeb7')};opacity:${(said?1:.55)*intro};transform:translateY(${(1-intro)*12}px)`+(cur?`;opacity:${(.4+.6*e)*intro}`:'');
  if(w.k&&said){const a=Q(t-w.t,.02,.28),q=document.createElement('i');q.style.cssText=`left:${X[i]-9}px;top:112px;width:${(ws[i]+18)*a}px;height:98px;`;C.append(q);}
  C.append(s)})}
// ---------- windowed screenshots. focus=[cx,cy,zoom] in image px
const IM={board:['shift-board',2448,2440],turn:['take-the-turn',2448,2640],conf:['confluence-handover',1616,2378],ask:['vicis-answer',896,2640],agent:['studio-agent',2718,2420],phone:['phone',1920,1080],oil:['oil-photo',1000,750]};
for(const k in IM){const d=document.createElement('div');d.id='w_'+k;d.style.cssText=`position:absolute;left:0;top:0;transform-origin:0 0;width:${IM[k][1]}px;height:${IM[k][2]}px`;const i=new Image();i.src=`a/${IM[k][0]}.png`;await i.decode();d.append(i);$('win').append(d)}
{const c=document.createElement('div');c.style.cssText='position:absolute;left:1740px;top:1450px;width:700px;height:710px;background:url(a/take-the-turn.png) -1740px -1640px';$('w_turn').append(c)}
const HL=[];const hl=(im,x,y,w,h,a)=>{const d=document.createElement('div');d.className='hl';d.style.cssText+=`left:${x}px;top:${y}px;height:${h}px`;$('w_'+im).append(d);HL.push({d,w,a})};
const w=W;
// Line numbers follow gen.py (script v4, #268): 0-6 scene 1, 7-8 scene 2, 9-11 scene 3, 12-17 scene 4,
// 18-22 scene 5, 23-24 scene 6, 25-28 scene 7, 29 scene 8, 30-33 scene 9.
hl('conf',36,335,882,54,w(10,7));
hl('board',1745,405,690,100,w(13,5));
hl('board',1745,600,690,90,w(14,6));
hl('board',1752,918,672,172,w(15,2));
hl('board',1756,1300,440,68,w(16,1));
hl('turn',1748,1378,520,58,w(17,4));
// shots: [start,img,focus keys, source]
const cb=[1224,985,.56];
const SH=[
 [L[3].t0-.15,'oil',[[0,[480,400,1.6]],[L[3].t0,[420,430,1.9],2.5]],'Demo picture, AI-generated'],
 [w(9,10)-.15,'board',[[0,[1224,700,.6]],[w(9,10),[1224,760,.66],2.4]],'Vicis Works on the demo Jira site'],
 [L[10].t0-.15,'conf',[[0,[808,420,.98]],[w(10,3),[808,900,.98],1.1],[w(10,6)-.15,[556,378,1.4],.7]],'The handover page it built in Confluence, demo site'],
 [L[11].t0-.2,'board',[[0,[1224,760,.58]],[L[11].t0+.2,[1224,800,.66],4]],'Vicis Works Shift Board, demo data'],
 [L[12].t0-.2,'board',[[0,cb],[w(12,5),[695,820,.95],.8],[w(12,10),[600,800,1.28],1.1],[L[13].t0-.1,[2090,560,1.12],.8],[L[14].t0,[2090,620,1.25],.7],[L[15].t0,[2090,1080,1.5],.8],[L[16].t0-.05,[2090,1450,1.35],.7]],'Vicis Works Shift Board, demo data'],
 [L[27].t0-.15,'conf',[[0,[808,420,.9]],[L[27].t0,[808,760,.98],3]],'The posted handover page in Confluence, demo site'],
 [w(29,5)-.05,'board',[[0,[1224,700,.6]],[w(29,5),[1224,760,.64],2.2]],'The demo it sets up: Vicis Works Shift Board'],
];
const SC=[[0,'s1',2],[L[2].t0-.2,'s1'],[L[4].t0-.15,'s9',1],[L[5].t0-.45,'s9',2],[L[6].t0-.2,'s1'],[L[7].t0-.2,'s2'],[L[9].t0-.2,'s3'],...SH.map((s,i)=>[s[0],'s4',i]),[w(9,5)-.15,'s5',0],[L[11].t1+.4,'s5',1],[L[16].t0-.15,'s10',0],[L[18].t0-.15,'s6'],[L[22].t0-.15,'s10',1],[L[28].t0-.15,'s10',2],[L[23].t0-.15,'s8'],[L[25].t0-.15,'s7',0],[L[29].t0-.15,'s7',1],[L[30].t0-.2,'s1',1],[W(32,0)-.15,'s3',1]].sort((a,b)=>a[0]-b[0]);
const isDark=(s)=>['s1','s3','s6','s8','s9'].includes(s);
window.SCENES=SC.map(s=>s[0]);window.DUR=T.dur;
// ---------- 3D machine
const R=new THREE.WebGLRenderer({canvas:$('gl'),antialias:true,preserveDrawingBuffer:true});R.shadowMap.enabled=true;R.toneMapping=THREE.ACESFilmicToneMapping;R.toneMappingExposure=1.7;
const S=new THREE.Scene();S.background=new THREE.Color('#11151b');S.fog=new THREE.Fog('#11151b',11,28);const cam=new THREE.PerspectiveCamera(32,16/9,.1,60);
const std=(c,r=.5,m=.55)=>new THREE.MeshStandardMaterial({color:c,roughness:r,metalness:m});
const add=(g,m,x,y,z,p=S)=>{const o=new THREE.Mesh(g,m);o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;p.add(o);return o};
const box=(w,h,d,m,x,y,z)=>add(new THREE.BoxGeometry(w,h,d),m,x,y,z);
const cyl=(r,l,m,x,y,z,ax='x',r2=r)=>{const o=add(new THREE.CylinderGeometry(r2,r,l,40),m,x,y,z);if(ax=='x')o.rotation.z=Math.PI/2;if(ax=='z')o.rotation.x=Math.PI/2;return o};
// The machine itself is in machine.js: rounded parts, guard window, hoses, panel and stack light (#268).
{const pm=new THREE.PMREMGenerator(R);S.environment=pm.fromScene(new RoomEnvironment(),.04).texture;S.environmentIntensity=.32;}
MX.floor(S);MX.hall(S);const M=MX.build(true);S.add(M.group);const bands=M.bands;
// sign
const sc=document.createElement('canvas');sc.width=1400;sc.height=520;const sg=sc.getContext('2d'),tx=new THREE.CanvasTexture(sc);tx.colorSpace=THREE.SRGBColorSpace;tx.anisotropy=8;
const dk=new THREE.MeshStandardMaterial({color:'#1b2129',roughness:.6,metalness:.4});box(3.9,1.52,.14,dk,.2,4.0,-1.05);const sign=new THREE.Mesh(new THREE.PlaneGeometry(3.72,1.38),new THREE.MeshBasicMaterial({map:tx,toneMapped:false}));sign.position.set(.2,4.0,-.97);S.add(sign);{const pm=new THREE.MeshStandardMaterial({color:'#7d8794',roughness:.35,metalness:.85});for(const x of[-1.4,1.8]){cyl(.075,3.3,pm,x,1.85,-1.15,'y');box(.4,.06,.4,pm,x,1.08,-1.15);}box(3.4,.08,.08,pm,.2,3.22,-1.12);}
// background machines
{let k=0;for(const z of[-6,-10])for(const x of[-9,0,9]){const b=MX.build(false,['#1f5fbf','#2f7d5b','#c8792a','#6b7480'][k++%4]);b.group.position.set(x+1,0,z);S.add(b.group);MX.setLights(b.lights,0,0);}}
const hemi=new THREE.HemisphereLight('#c4d6f2','#2a323d',2.1);S.add(hemi);const key=new THREE.SpotLight('#ffffff',420,40,.6,.7);key.position.set(5,10,7);key.target.position.set(0,1.5,0);key.castShadow=true;key.shadow.mapSize.set(2048,2048);key.shadow.bias=-.0004;S.add(key,key.target);
const rim=new THREE.PointLight('#5b9bff',45,18);rim.position.set(-5,4,-3);S.add(rim);const hot=new THREE.PointLight('#ff5a1f',0,1.6,2);hot.position.set(1.14,2.05,.75);S.add(hot);
const gc=document.createElement('canvas');gc.width=gc.height=128;{const g=gc.getContext('2d'),q=g.createRadialGradient(64,64,0,64,64,64);q.addColorStop(0,'rgba(255,110,40,.85)');q.addColorStop(.3,'rgba(255,60,10,.28)');q.addColorStop(1,'rgba(255,60,0,0)');g.fillStyle=q;g.fillRect(0,0,128,128)}
const glow=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(gc),blending:THREE.AdditiveBlending,depthWrite:false,transparent:true}));glow.position.set(1.14,2.05,.45);glow.scale.set(.95,.95,1);S.add(glow);
function drawSign(a,b,col,big,side){sg.fillStyle='#07090c';sg.fillRect(0,0,1400,520);sg.textAlign='left';sg.fillStyle='#8d98a6';sg.font='700 62px F';sg.fillText(a,60,105);sg.fillStyle=col;sg.font=`800 ${big}px F`;sg.fillText(b,52,150+big*.92+ (250-big)*.35);if(side){sg.textAlign='right';sg.fillStyle='#2a323d';sg.fillRect(900,175,4,280);side.forEach((l,i)=>{sg.fillStyle=i==2?'#ffb020':'#c3ccd6';sg.font=`700 ${i?54:62}px F`;sg.fillText(l,1340,250+i*95)});sg.textAlign='left'}tx.needsUpdate=true}

// ---------- opening (#268): the factory through a whole day, busy. The clock runs from 7:00 AM round to
// 7:00 AM; the crew's vests change colour with each shift; at 7:00 AM the night worker hands a note to the morning one.
const OP={};
{const frame=std('#3a4350',.5,.7),belt=std('#15181d',.8,.1),card=std('#b88a5a',.85,0);
 box(18,.08,.9,belt,0,1.0,3.9);box(18,.14,.08,frame,0,1.0,3.42);box(18,.14,.08,frame,0,1.0,4.38);
 for(let x=-8;x<=8;x+=4)for(const z of[3.45,4.35])box(.08,1,.08,frame,x,.5,z);
 OP.boxes=[...Array(10)].map(()=>box(.5,.36,.5,card,0,1.22,3.9));
 // the back wall with a row of high windows: their light follows the time of day
 const wall=std('#1d232c',.9,.1);box(44,10,.3,wall,0,5,-16);
 OP.win=new THREE.MeshStandardMaterial({color:'#000',emissive:'#a9c8ee',emissiveIntensity:1});
 for(let x=-18;x<=18;x+=3){const g=add(new THREE.PlaneGeometry(2.3,1.6),OP.win,x,7.4,-15.84);g.castShadow=false}}
// the Vicis Works logo, painted faintly on the back wall
{const c=document.createElement('canvas');c.width=1024;c.height=256;const x=c.getContext('2d'),sq=(cy,f)=>{x.save();x.translate(128,cy);x.rotate(Math.PI/4);x.fillStyle=f;x.beginPath();x.roundRect(-50,-50,100,100,23);x.fill();x.restore()};
 sq(94,'#5b9bff');sq(160,'#3ccf8e');x.fillStyle='#e8eef6';x.font='800 124px F';x.textBaseline='middle';x.fillText('Vicis Works',262,134);
 const m=new THREE.CanvasTexture(c);m.colorSpace=THREE.SRGBColorSpace;m.anisotropy=8;const mt=new THREE.MeshBasicMaterial({map:m,transparent:true,opacity:.24,depthWrite:false,fog:false});
 for(const[x0,y0]of[[-9,4.9],[9.5,4.9]]){const g=add(new THREE.PlaneGeometry(6,1.5),mt,x0,y0,-15.8);g.castShadow=g.receiveShadow=false}}
// The crew (#268): big heads with eyes that show how they feel. CHAR picks the look: a round (eyes with whites
// and lids), b big-eyed cartoon (large shiny eyes, strong brows), c pebble (black oval eyes, no whites).
const QS=new URLSearchParams(location.search),HMODE=QS.get('hairmode')||'swoop',CHAR=QS.get('char')||'a',MOODQ=QS.get('mood');
// Faces are drawn, not modelled: a canvas painted on the front of the head, redrawn when the mood changes.
// a: dark oval eyes with a shine; b: white eyes with a brown iris.
const MOODS={neutral:{open:1,droop:0,tilt:0,up:0,bags:0,smile:0,mouth:0,o:0,hd:0},
 tired:{open:.42,droop:.6,tilt:.45,up:-.25,bags:.7,smile:0,mouth:-.35,o:0,hd:.16},
 exhausted:{open:.14,droop:.9,tilt:.7,up:-.45,bags:1,smile:0,mouth:-.15,o:.45,hd:.3},
 focused:{open:.72,droop:0,tilt:-.12,up:-.1,bags:0,smile:0,mouth:0,o:0,hd:.1},
 happy:{open:.9,droop:0,tilt:.1,up:.6,bags:0,smile:1,mouth:.95,o:0,hd:-.05},
 pleased:{open:.9,droop:0,tilt:0,up:.45,bags:0,smile:0,mouth:.85,o:0,hd:.13},
 worried:{open:1,droop:-.1,tilt:.95,up:.75,bags:0,smile:0,mouth:-.6,o:.25,hd:0}};
// fringe shapes (?hv=): top/drop/curve = how the fringe falls from the parting; tu = points cut into its edge [where, length, width]
const HV={top:{top:.96,drop:.52,curve:2,sharp:1,tu1:[[.06,.36,.2]],tu2:[[.06,.36,.2]]},
 a:{top:.96,drop:.52,curve:2,sharp:1,tu1:[[.32,.17,.14]],tu2:[[.05,.17,.14],[.5,.17,.14]]},
 b:{top:.96,drop:.52,curve:2,sharp:1,tu1:[[.75,.26,.2]],tu2:[[.8,.28,.22]]},
 c:{top:.98,drop:.42,curve:1.4,sharp:1,tu1:[[.15,.1,.09],[.32,.12,.09]],tu2:[[-.1,.1,.09],[.08,.12,.09]]},
 d:{top:.94,drop:.6,curve:2.4,sharp:1,tu1:[[-.55,.12,.12],[.55,.18,.15]],tu2:[[-.5,.12,.12],[.6,.18,.15]]},
 e:{top:1.04,drop:.36,curve:1.5,sharp:1,tu1:[[.4,.16,.16]],tu2:[[.35,.16,.16]]},
 f:{top:.96,drop:.5,curve:2,sharp:.5,tu1:[[.2,.16,.16],[.55,.13,.14]],tu2:[[.3,.16,.16]]}};
const mixMood=(a,b,f)=>{const o={};for(const k in a)o[k]=a[k]+(b[k]-a[k])*f;return o};
const moodOf=m=>typeof m=='object'?m:typeof m=='string'?MOODS[m]:m<.6?mixMood(MOODS.neutral,MOODS.tired,m/.6):mixMood(MOODS.tired,MOODS.exhausted,(m-.6)/.4);
// hair: colour, front (bangs painted on the face) and back (3D under the helmet)
// 0 and 1 are the handover pair; the background crew share the rest. back sets the cut, V (optional) its own fringe
const FLAT=(top,drop=0)=>({top,drop,curve:1.5,sharp:1,tu1:[],tu2:[]});
const HAIRS=[{col:'#141316',back:'short'},{col:'#141316',back:'long'},
 {col:'#17141a',back:'bob',V:FLAT(1.22)},{col:'#1d1512',back:'curly',V:FLAT(1.0)},{col:'#4a2c1a',back:'pony'},{col:'#8b8e92',back:'buzz',V:FLAT(1.0)},{col:'#7a3b1e',back:'bob'},
 {col:'#1b1716',back:'bun',V:FLAT(.96,.2)},{col:'#5b3d25',back:'short'},{col:'#c99c52',back:'pixie',V:{top:1.0,drop:.46,curve:1.3,sharp:1,tu1:[[.1,.2,.14]],tu2:[[.1,.2,.14]]}},{col:'#33201a',back:'long'}];
function drawBangs(c,W,H,hr){const m=W/2,col=hr.col;c.fillStyle=col;
 const shade=new THREE.Color(col).multiplyScalar(.6).getStyle();
 // sideburns at the edges of the face, joining the back hair
 const sb=hr.back=='buzz'?110:hr.back=='bob'||hr.back=='long'?260:180;c.fillRect(0,0,26,sb);c.fillRect(W-26,0,26,sb);c.fillRect(0,0,W,22);
 c.beginPath();
 if(hr.bang=='blunt'){c.moveTo(0,0);c.lineTo(0,92);for(let k=0;k<=12;k++){const x=20+(W-40)*k/12;c.lineTo(x,96+(k%2?-8:4))}c.lineTo(W,0)}
 else if(hr.bang=='side'){c.moveTo(0,0);c.lineTo(0,105);c.quadraticCurveTo(m-120,98,m-40,60);c.quadraticCurveTo(m+80,20,W,28);c.lineTo(W,0)}
 else if(hr.bang=='part'){c.moveTo(0,0);c.lineTo(0,110);c.quadraticCurveTo(m-120,70,m-8,6);c.lineTo(m+8,6);c.quadraticCurveTo(m+120,70,W,110);c.lineTo(W,0)}
 else if(hr.bang=='curly'){c.moveTo(0,0);c.lineTo(W,0);c.lineTo(W,40);for(let k=8;k>=0;k--){const x=20+(W-40)*k/8;c.arc(x,52+(k%2)*10,30,0,Math.PI)}}
 else{c.moveTo(0,0);c.lineTo(W,0);c.lineTo(W,14);c.lineTo(0,14)}
 c.closePath();c.fill();
 // a few strands so it reads as hair
 if(hr.bang!='none'&&hr.bang!='curly'){c.strokeStyle=shade;c.lineWidth=5;for(let k=-3;k<=3;k++){const x=m+k*52;c.beginPath();c.moveTo(x,4);c.quadraticCurveTo(x+(hr.bang=='side'?28:k*4),30,x+(hr.bang=='side'?46:k*7),hr.bang=='side'?Math.max(30,70-k*10):hr.bang=='part'?40+Math.abs(k)*14:78);c.stroke()}}}
function drawFace(c,W,H,st,skin,p,look,hr){c.clearRect(0,0,W,H);const ink='#1b1d22';c.lineCap=c.lineJoin='round';
 const B=st=='b',ey=H*.55,rx=B?40:36,ry=B?33:47,gap=B?84:94;
 for(const sd of[-1,1]){const x=W/2+sd*gap;
  if(p.smile>.5){c.strokeStyle=ink;c.lineWidth=15;c.beginPath();c.moveTo(x-rx*.95,ey+10);c.quadraticCurveTo(x,ey-ry*1.05,x+rx*.95,ey+10);c.stroke()}
  else{const lx=look*rx*.28;
   const lid=ey-ry+2*ry*(1-p.open),edge=xx=>{const u=(xx-x)/rx;return lid+p.droop*ry*.5*u*sd+(p.open<.97?ry*.16*(1-u*u):0)};
   c.save();c.beginPath();c.ellipse(x,ey,rx,ry,0,0,Math.PI*2);c.clip();
   if(p.open<.97){c.beginPath();c.moveTo(x-rx-6,ey+ry+6);c.lineTo(x+rx+6,ey+ry+6);for(let k=20;k>=0;k--){const xx=x-rx-6+(2*rx+12)*k/20;c.lineTo(xx,edge(xx))}c.closePath();c.clip()}
   if(!B){c.fillStyle=ink;c.fillRect(x-rx,ey-ry,2*rx,2*ry);}
   else{c.fillStyle='#fbfaf6';c.fillRect(x-rx,ey-ry,2*rx,2*ry);c.fillStyle='#6b4428';c.beginPath();c.arc(x+lx,ey+3,ry*.78,0,7);c.fill();c.fillStyle=ink;c.beginPath();c.arc(x+lx,ey+3,ry*.4,0,7);c.fill();c.fillStyle='#fff';c.beginPath();c.arc(x+lx-ry*.25,ey-ry*.2,ry*.2,0,7);c.fill()}
   c.restore();
   if(p.open<.97){
    // the lid line itself, only across the eye
    c.save();c.beginPath();c.ellipse(x,ey,rx+5,ry+5,0,0,Math.PI*2);c.clip();c.strokeStyle=ink;c.lineWidth=8;c.beginPath();for(let k=0;k<=20;k++){const xx=x-rx-4+(2*rx+8)*k/20;k?c.lineTo(xx,edge(xx)):c.moveTo(xx,edge(xx))}c.stroke();c.restore()}
   if(B){c.strokeStyle=ink;c.lineWidth=5;c.beginPath();c.ellipse(x,ey,rx,ry,0,Math.PI+.15,-.15);c.stroke()}}
  if(p.bags>.05){c.strokeStyle=`rgba(70,40,45,${.42*p.bags})`;c.lineWidth=6;c.beginPath();c.moveTo(x-rx*.75,ey+ry+8);c.quadraticCurveTo(x,ey+ry+22,x+rx*.75,ey+ry+8);c.stroke()}
  // brow: thick and short; inner end up when sad or tired, down when focused
  const by=ey-ry-30-p.up*16,bw=rx*1.55,inX=x-sd*bw/2,outX=x+sd*bw/2;c.strokeStyle=ink;c.lineWidth=B?11:16;c.beginPath();c.moveTo(inX,by-p.tilt*18);c.quadraticCurveTo(x,by-8-p.tilt*4,outX,by+p.tilt*15);c.stroke()}
 // mouth
 const my=ey+ry+60,mw=28;c.strokeStyle=ink;c.lineWidth=10;
 if(p.o>.15){c.fillStyle='#6a2c30';c.beginPath();c.ellipse(W/2,my+4,9+8*p.o,6+14*p.o,0,0,7);c.fill();c.lineWidth=7;c.stroke()}
 else{c.beginPath();c.moveTo(W/2-mw,my);c.quadraticCurveTo(W/2,my+p.mouth*28,W/2+mw,my);c.stroke()}}
const SKIN=['#c99a74','#8d5a3b','#e8c2a0','#b07c55'];let nP=0;
// Hard hats (?hat=): cap = front peak and one ridge, brim = brim all round and three ridges, vent = no peak, air slots and a chin strap
const HAT=QS.get('hat')||'brim';
function hardHat(head,R){const m=new THREE.MeshStandardMaterial({color:'#f4f4f2',roughness:.32,side:THREE.DoubleSide}),dk=std('#30353d',.7,.1),G=new THREE.Group();G.position.set(0,R*.95+.225,0);G.rotation.x=-.05;head.add(G);
 const A=.385,H=.285,C=.41,add=(geo,mt)=>{const o=new THREE.Mesh(geo,mt);o.castShadow=true;G.add(o);return o};
 add(new THREE.SphereGeometry(1,56,24,0,Math.PI*2,0,Math.PI/2).scale(A,H,C),m);
 // lip round the rim: w(a) is how far it sticks out at angle a (0 = front), dipping slightly outwards
 const lip=w=>{const n=96,pos=[],ix=[];for(let k=0;k<=n;k++){const a=k/n*Math.PI*2,sx=Math.sin(a),cz=Math.cos(a),q=w(a),d=q*.22;
   for(const[e,y]of[[-.012,.016],[q*.6,.012-d*.5],[q,.004-d],[q,-.012-d],[-.012,-.014]])pos.push(sx*(A+e),y,cz*(C+e))}
  for(let k=0;k<n;k++)for(let r=0;r<4;r++){const o=k*5+r;ix.push(o,o+5,o+1,o+1,o+5,o+6)}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setIndex(ix);g.computeVertexNormals();add(g,m)};
 // a line on the shell from front to back, x across (-1..1)
 const ridge=(x,r,f,b,mt,lift=0)=>{const pts=[];for(let k=0;k<=24;k++){const t=f+(b-f)*k/24,c=Math.sqrt(1-x*x);pts.push(new THREE.Vector3(x*A,Math.sin(t)*H*c+lift,Math.cos(t)*C*c))}
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),32,r,10),mt)};
 if(HAT=='cap'){lip(a=>.02+.13*Math.pow(Math.max(0,Math.cos(a)),1.3));ridge(0,.042,.35,2.75,m,.002)}
 if(HAT=='brim'){lip(()=>.095);for(const x of[-.36,0,.36])ridge(x,.03,.4,2.74,m,.004)}
 if(HAT=='vent'){lip(()=>.014);for(const x of[-.55,-.2,.2,.55])ridge(x,.014,.75,1.35,dk,-.004);
  const pts=[];for(let k=0;k<=30;k++){const a=-2.2+4.4*k/30;pts.push(new THREE.Vector3(Math.sin(a)*R*.975,-.225-Math.cos(a)*R*.975,.1))}add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),48,.011,8),dk)}}
// Bodies (?body=): vest = hi-vis vest over a dark work shirt, suit = one-piece overalls with reflective bands, bib = dungarees over a shirt.
// v is the shift colour, so every body still shows which shift the person is on.
const BODY=QS.get('body')||'vest';
function body(g,v,skin,dark){const refl=new THREE.MeshStandardMaterial({color:'#e9edf0',roughness:.3,emissive:'#e9edf0',emissiveIntensity:.22,side:THREE.DoubleSide}),shirt=std('#3b4a63',.85,0),denim=std('#2f4a78',.85,0),boot=std(BODY=='bib'?'#6b4527':'#1d2026',.6,0),sole=std('#0f1114',.9,0),glove=std('#3a3f47',.8,0);
 v.side=denim.side=THREE.DoubleSide;
 const mesh=(geo,m,par,x=0,y=0,z=0)=>{const o=new THREE.Mesh(geo,m);o.position.set(x,y,z);o.castShadow=true;par.add(o);return o};
 // torso: a smooth turned shape, flattened front to back; wrap() lays cloth on part of it (0 = front)
 const PR=[[.74,.02],[.75,.15],[.79,.2],[.88,.215],[1.0,.222],[1.14,.238],[1.26,.245],[1.35,.228],[1.42,.18],[1.47,.1],[1.5,.07]],
  rad=y=>{let k=0;while(k<PR.length-2&&y>PR[k+1][0])k++;const[a,b]=[PR[k],PR[k+1]],f=(y-a[0])/(b[0]-a[0]),q=f*f*(3-2*f);return a[1]+(b[1]-a[1])*(.5*f+.5*q)},
  wrap=(y0,y1,off,m,ph=0,half=Math.PI)=>{const pts=[];for(let k=0;k<=22;k++){const y=y0+(y1-y0)*k/22;pts.push(new THREE.Vector2(rad(y)+off,y))}const o=mesh(new THREE.LatheGeometry(pts,half>3?48:24,ph-half,half*2),m,g);o.scale.z=.84;return o};
 // limbs taper and swing from the top; y inside a limb runs down from 0
 const limb=(x,y,len,r0,r1,m)=>{const q=new THREE.Group();q.position.set(x,y,0);g.add(q);const pts=[new THREE.Vector2(0,r0*.9)];for(let k=0;k<=6;k++){const a=Math.PI/2*(1-k/6);pts.push(new THREE.Vector2(Math.cos(a)*r0,Math.sin(a)*r0*.9))}pts.push(new THREE.Vector2(r1,-len),new THREE.Vector2(0,-len));
   mesh(new THREE.LatheGeometry(pts.reverse(),20),m,q);q.cuff=(d,h,off,mt)=>{const f=d/len,r=r0+(r1-r0)*f+off;mesh(new THREE.CylinderGeometry(r,r,h,20,1),mt,q,0,-d,0)};return q};
 const top={vest:shirt,suit:v,bib:v}[BODY],low={vest:dark,suit:v,bib:denim}[BODY];
 const legs=[-1,1].map(d=>{const q=limb(d*.105,.8,.66,.105,.085,low);
  mesh(new THREE.SphereGeometry(1,20,10,0,Math.PI*2,0,Math.PI/2).scale(.092,.115,.15),boot,q,0,-.775,.045);mesh(new THREE.CylinderGeometry(1,1,.028,24).scale(.097,1,.156),sole,q,0,-.785,.045);mesh(new THREE.CylinderGeometry(.088,.088,.12,18),boot,q,0,-.68,0);
  if(BODY=='suit')q.cuff(.42,.05,.006,refl);if(BODY=='bib')q.cuff(.6,.06,.014,denim);if(BODY=='vest')q.cuff(.625,.06,.016,dark);return q});
 const arms=[-1,1].map(d=>{const q=limb(d*(BODY=='vest'?.243:.245),1.335,.4,.078,.056,top);q.rotation.z=d*(BODY=='vest'?.24:.17);
  mesh(new THREE.SphereGeometry(.07,22,16).scale(.92,1.08,1),BODY=='suit'?glove:skin,q,0,-.445,0);
  if(BODY=='vest'){q.cuff(.375,.05,.013,std('#4d5f7d',.85,0))}if(BODY=='suit'){q.cuff(.21,.045,.005,refl);q.cuff(.38,.05,.014,glove)}
  if(BODY=='bib')q.cuff(.21,.04,.012,v);return q});
 if(BODY=='bib')for(const q of arms)q.children[0].material=v;
 wrap(.74,1.5,0,top);
 if(BODY=='vest'){wrap(.74,.85,.006,dark);
  // the vest is cloth of its own: a loose shell with real thickness, open at the neck, with folds that grow towards the hem
  v.roughness=.92;const VR=[[.82,.272],[.95,.266],[1.1,.272],[1.24,.28],[1.34,.287],[1.39,.28],[1.425,.235],[1.45,.15],[1.47,.12]],cl=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
  const vr=y=>{let k=0;while(k<VR.length-2&&y>VR[k+1][0])k++;const a=VR[k],b=VR[k+1],f=cl((y-a[0])/(b[0]-a[0]));return a[1]+(b[1]-a[1])*f},
   at=(a,y,o)=>{const h=cl((1.22-y)/.4),r=vr(y)+o+h*(.009*Math.sin(a*5+.7)+.005*Math.sin(a*11+y*9))+.003*Math.sin(a*7+y*24);return new THREE.Vector3(Math.sin(a)*r,y,Math.cos(a)*r*(.84-.14*cl((y-1.28)/.16)))},
   neck=y=>.035+.5*Math.pow(cl((y-1.14)/.3),1.25);
  // a piece of cloth between two angles and two heights, t thick, with closed edges
  const cloth=(y0,y1,A,B,o,t,m)=>{const nu=Math.max(6,Math.ceil(Math.abs(B(y0)-A(y0))/.06)),nv=Math.max(3,Math.ceil((y1-y0)/.02)),pos=[],ix=[],P=(u,w,d)=>{const y=y0+(y1-y0)*w/nv,a=A(y),b=B(y);return at(a+(b-a)*u/nu,y,o-d)};
   const sheet=(N,M,f)=>{const b0=pos.length/3;for(let p=0;p<=N;p++)for(let q=0;q<=M;q++){const c=f(p,q);pos.push(c.x,c.y,c.z)}for(let p=0;p<N;p++)for(let q=0;q<M;q++){const a=b0+p*(M+1)+q;ix.push(a,a+M+1,a+1,a+1,a+M+1,a+M+2)}};
   sheet(nu,nv,(u,w)=>P(u,w,0));sheet(nu,nv,(u,w)=>P(nu-u,w,t));sheet(nu,1,(u,q)=>P(u,0,q?0:t));sheet(nu,1,(u,q)=>P(u,nv,q?t:0));sheet(1,nv,(q,w)=>P(0,w,q?0:t));sheet(1,nv,(q,w)=>P(nu,w,q?t:0));
   const ge=new THREE.BufferGeometry();ge.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));ge.setIndex(ix);ge.computeVertexNormals();return mesh(ge,m,g)};
  const L2=2*Math.PI,lo=y=>neck(y),hi=y=>L2-neck(y),trim=std('#2a2f38',.85,0),line=(pts,r,m)=>mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),pts.length*2,r,8),m,g);
  cloth(.82,1.45,lo,hi,0,.02,v);
  for(const[a,b]of[[.9,.952],[1.05,1.102]])cloth(a,b,lo,hi,.007,.009,refl);
  for(const c of[.8,-.8,Math.PI+.5,Math.PI-.5])cloth(1.102,1.43,()=>c-.095,()=>c+.095,.007,.009,refl);
  // edging: up one front edge, round the neck, down the other, and along the hem
  const ed=[],hem=[];for(let k=0;k<=24;k++){const y=.82+.63*k/24;ed.push(at(lo(y),y,-.006))}for(let k=1;k<24;k++)ed.push(at(lo(1.45)+(hi(1.45)-lo(1.45))*k/24,1.45,-.006));for(let k=24;k>=0;k--){const y=.82+.63*k/24;ed.push(at(hi(y),y,-.006))}
  for(let k=0;k<=90;k++)hem.push(at(lo(.82)+(hi(.82)-lo(.82))*k/90,.82,-.008));line(ed,.011,trim);line(hem,.011,trim);
  const zip=[];for(let k=0;k<=12;k++)zip.push(at(0,.83+.3*k/12,-.004));line(zip,.008,std('#aeb6bf',.35,.7));mesh(new THREE.BoxGeometry(.016,.045,.01),std('#aeb6bf',.35,.7),g,0,1.105,at(0,1.12,0).z+.008);}
 if(BODY=='suit'){wrap(.955,1.0,.008,dark);wrap(1.11,1.165,.005,refl);wrap(1.0,1.46,.006,dark,0,.025);wrap(1.4,1.5,.014,v);for(const d of[-1,1])wrap(1.22,1.31,.008,dark,d*.5,.2)}
 if(BODY=='bib'){wrap(.74,1.0,.014,denim);wrap(1.0,1.27,.016,denim,0,.72);wrap(1.08,1.19,.024,std('#3d5c90',.85,0),0,.34);for(const d of[-1,1]){wrap(1.24,1.46,.018,denim,d*.6,.13);wrap(1.0,1.46,.016,denim,Math.PI+d*.42,.13);wrap(1.225,1.265,.026,std('#d9b44a',.35,.6),d*.6,.07)}}
 return{legs,arms}}
function person(vest,hi){const g=new THREE.Group(),skin=std(SKIN[nP%4],.65,0),dark=std('#2b3038',.8,.1),v=std(vest,.6,0),me=nP++;
 const part=(geo,m,x,y,p=g,z=0)=>{const o=new THREE.Mesh(geo,m);o.position.set(x,y,z);o.castShadow=true;p.add(o);return o};
 const limb=(x,y,len,r,m)=>{const q=new THREE.Group();q.position.set(x,y,0);g.add(q);part(new THREE.CapsuleGeometry(r,len,4,8),m,0,-len/2-r,q);return q};
 // a short body under a big head
 const{legs,arms}=body(g,v,skin,dark);
 const R=.4,head=new THREE.Group();head.position.set(0,1.46,0);g.add(head);
 const hd=part(new THREE.SphereGeometry(R,32,24),skin,0,R*.95,head);
 hardHat(head,R);
 const hr=HAIRS[hi??2+me%(HAIRS.length-2)],hm=new THREE.MeshStandardMaterial({color:hr.col,roughness:.85,side:THREE.DoubleSide}),hc=R*.95;
 // hair modes (?hairmode=): none, cap (smooth hair showing under the helmet), tufts (cap plus rounded bangs)
 // swoop: one smooth piece of hair under the helmet; the fringe sweeps across the forehead,
 // longest on one side and stopping above the brows, and the hair covers the sides of the head
 if(HMODE=='swoop'){const side=me%2?1:-1,long=hr.back=='long'||hr.back=='bob',TH={long:2.75,bob:2.12}[hr.back]||2.25;
  const geo=new THREE.SphereGeometry(1,240,56,0,Math.PI*2,.5,TH-.5),P=geo.attributes.position,v=new THREE.Vector3();
  const lerp=(a,b,f)=>a+(b-a)*Math.min(1,Math.max(0,f)),sm=f=>{f=Math.min(1,Math.max(0,f));return f*f*(3-2*f)};
  // lower edge of the hair by angle round the head (0 = middle of the face): the fringe falls from the parting
  // to the far temple; at the sides and back it covers the head (short) or hangs straight down (long)
  const V=hr.V||HV[QS.get('hv')||'top'],TU=me%2?V.tu2:V.tu1,fr=d=>{const f=Math.min(1,Math.max(0,(d*side+1.0)/2.0));let e=V.top+V.drop*Math.pow(f,V.curve);for(const[c,dp,w]of TU){const x=d*side-c;e+=dp*Math.pow(Math.max(0,x<0?1-(-x)/(w*3.4):1-x/(w*.12)),V.sharp)}return e},sideE=long?TH:{buzz:1.45,pony:1.5,bun:1.5,curly:1.5,pixie:1.85}[hr.back]||1.72,nape=long?TH:{buzz:1.95,pixie:2.22}[hr.back]||2.1;
  const edge=d=>{const a=Math.abs(d);return a<1.0?fr(d):lerp(fr(Math.sign(d)*1.0),sideE,(a-1.0)/(long?.3:.5))+(nape-sideE)*sm((a-1.6)/.6)};
  for(let i=0;i<P.count;i++){v.fromBufferAttribute(P,i);const th0=Math.acos(Math.max(-1,Math.min(1,v.y))),ph=Math.atan2(v.z,-v.x);let d=ph-Math.PI/2;d=Math.atan2(Math.sin(d),Math.cos(d));
   const th=Math.min(th0,edge(d)),r=R*(1.03+({buzz:0,pony:.02,bun:.02,bob:.075}[hr.back]??.05)*sm((th-.88)/.45));
   if(th<=1.45||!long)P.setXYZ(i,-Math.cos(ph)*Math.sin(th)*r,Math.cos(th)*r,Math.sin(ph)*Math.sin(th)*r);
   else{const r0=r*Math.sin(1.45),y=Math.cos(1.45)*r-(th-1.45)*R*1.25,k=1-(hr.back=='bob'?.13*sm((th-1.75)/.4):hr.back=='long'?.12*sm((th-1.45)/1.2):.2*sm((th-1.45)/.5));P.setXYZ(i,-Math.cos(ph)*r0*k,y,Math.sin(ph)*r0*k)}}
  geo.computeVertexNormals();const hs=new THREE.Mesh(geo,hm);hs.position.y=hc;hs.castShadow=true;head.add(hs);
  const ball=(x,y,z,sx,sy=sx,sz=sx,m=hm)=>{const o=part(new THREE.SphereGeometry(1,20,14),m,x,hc+y,head,z);o.scale.set(sx,sy,sz);return o},tie=std(['#d8574a','#3f7fd0','#e0a63a'][me%3],.7,0);
  // ponytail: a tie at the back and one smooth tail that curves down and thins out
  if(hr.back=='pony'){ball(0,.02,-R*1.1,.062,.062,.05,tie);const c=new THREE.CatmullRomCurve3([[0,.03,-R*1.1],[0,.05,-R*1.32],[0,-.08,-R*1.46],[0,-.26,-R*1.42],[0,-.43,-R*1.3]].map(q=>new THREE.Vector3(...q))),tg=new THREE.TubeGeometry(c,40,1,16),Q=tg.attributes.position;
   for(let i=0;i<Q.count;i++){const u=Math.floor(i/17)/40,o=c.getPointAt(u),w=.03+.062*Math.sin(Math.PI*Math.pow(u,.65));v.fromBufferAttribute(Q,i).sub(o).multiplyScalar(u>.995?.004:w*(u>.9?Math.sqrt(Math.max(0,(1-u)/.1)):1)).add(o);Q.setXYZ(i,v.x,v.y,v.z)}
   tg.computeVertexNormals();part(tg,hm,0,hc,head)}
  if(hr.back=='bun'){ball(0,-.04,-R*1.1,.085,.085,.05,tie);ball(0,-.04,-R*1.32,.135,.125,.12)}
  // curls: round bumps along the fringe, sides and back
  if(hr.back=='curly'){const row=(th,n,d0,d1,q)=>{for(let k=0;k<n;k++){const d=d0+(d1-d0)*k/(n-1),a=Math.PI/2+d,rr=R*1.05;ball(-Math.cos(a)*Math.sin(th)*rr,Math.cos(th)*rr,Math.sin(a)*Math.sin(th)*rr,q*(1+.12*Math.sin(k*2.3)))}};
   row(1.16,7,-.85,.85,.062);row(1.28,11,1.1,5.18,.076);row(1.5,11,1.25,5.03,.085);row(1.78,8,1.85,4.43,.08)}}
 // tuft: a few pointed locks under the brim
 else if(HMODE=='tuft'){const n=2+me%2,off=((me*.37)%1-.5)*.5;
  for(let k=0;k<n;k++){const ph=Math.PI/2+off+(k-(n-1)/2)*.2,th=.93,r=R*1.01,tf=new THREE.Group();
   tf.position.set(-Math.cos(ph)*Math.sin(th)*r,hc+Math.cos(th)*r,Math.sin(ph)*Math.sin(th)*r);tf.lookAt(tf.position.clone().multiplyScalar(2).setY(tf.position.y*2-hc));head.add(tf);
   const c=new THREE.Mesh(new THREE.ConeGeometry(.045,.13,12),hm);c.rotation.x=Math.PI/2;c.position.y=-.05;c.rotateX(Math.PI);c.rotation.set(Math.PI,0,(k-(n-1)/2)*.35+off*.4);c.position.set(0,-.045,0);c.scale.z=.5;tf.add(c)}}
 else if(HMODE!='none'){const shell=(r,t0,t1,front)=>part(new THREE.SphereGeometry(r,40,16,front?0:Math.PI/2+.9,front?Math.PI*2:Math.PI*2-1.8,t0,t1-t0),hm,0,hc,head);
  shell(R*1.015,.6,1.06,1);
  const deep={short:1.55,bob:1.85,pony:1.5,curly:1.55,bun:1.5,buzz:1.35,long:1.9}[hr.back];shell(R*1.015,.6,deep,0);
  if(hr.back=='pony'){const q=part(new THREE.CapsuleGeometry(.075,.3,6,12),hm,0,hc-.1,head,-R*1.08);q.rotation.x=-.3}
  if(hr.back=='bun')part(new THREE.SphereGeometry(.14,20,14),hm,0,hc+R*Math.cos(1.25),head,-R*Math.sin(1.25)-.06);
  if(hr.back=='long'){const q=part(new THREE.CapsuleGeometry(.17,.34,6,14),hm,0,hc-.38,head,-R*.66);q.scale.set(1.6,1,.5)}
  if(HMODE=='tufts')for(let k=-3;k<=3;k++){const ph=Math.PI/2+k*.27,th=1.04+(k%2?0:.06),r=R*1.0,lk=new THREE.Mesh(new THREE.SphereGeometry(.075,16,12),hm);
   lk.position.set(-Math.cos(ph)*Math.sin(th)*r,hc+Math.cos(th)*r,Math.sin(ph)*Math.sin(th)*r);lk.lookAt(lk.position.clone().multiplyScalar(2).setY(lk.position.y*2-hc));lk.scale.set(1.1,1.25,.42);lk.castShadow=true;head.add(lk)}}
 const FW=512,FH=420,fc=document.createElement('canvas');fc.width=FW;fc.height=FH;const fx=fc.getContext('2d'),ftx=new THREE.CanvasTexture(fc);ftx.colorSpace=THREE.SRGBColorSpace;ftx.anisotropy=8;
 const fm=new THREE.MeshStandardMaterial({map:ftx,transparent:true,roughness:.6,metalness:0,polygonOffset:true,polygonOffsetFactor:-2});
 const fp=new THREE.Mesh(new THREE.SphereGeometry(R*1.003,40,24,Math.PI/2-.8,1.6,Math.PI/2-.62,1.3),fm);fp.position.set(0,R*.95,0);head.add(fp);
 const skinHex='#'+skin.color.getHexString();let key='';
 // mood: a name from MOODS, or tiredness 0..1; look: glance sideways (-1..1)
 const face=(t,mood='neutral',look=0)=>{let p={...moodOf(MOODQ&&MOODQ!='scene'?MOODQ:mood)};const bl=!MOODQ&&((t*.31+me*.613)%1)<.05;if(bl&&p.smile<.5)p.open=Math.min(p.open,.04);
  head.rotation.x=p.hd;head.rotation.z=.04*p.bags*Math.sin(t*.7+me);
  const k=JSON.stringify(p,(a,v)=>typeof v=='number'?Math.round(v*40)/40:v)+Math.round(look*10);if(k!=key){key=k;drawFace(fx,FW,FH,CHAR,skinHex,p,look,hr);ftx.needsUpdate=true}};
 S.add(g);return{g,legs,arms,v,face,head}}
const VEST=['#ffb020','#3ccf8e','#ff6a45']; // morning, afternoon, night
// walkers: [z, x from, x to, speed, start]; posts: [x, z, facing]
OP.walk=[[2.45,-9,9,1.15,0],[-3.1,8,-8,.95,.3],[-8.3,-9,9,1.05,.6],[2.95,8,-8,.85,.5],[-12.2,9,-9,1.2,.2]].map(w=>({w,p:person(VEST[0])}));
OP.post=[[1,-4.7,Math.PI],[-8,-4.7,Math.PI],[10,-4.7,Math.PI],[-5.2,1.2,Math.PI/2]].map(q=>({q,p:person(VEST[0])}));
OP.a=person(VEST[2],+(QS.get('hair')??0));OP.b=person(VEST[0],+(QS.get('hair2')??1));
OP.note=add(new THREE.BoxGeometry(.32,.42,.012),new THREE.MeshStandardMaterial({color:'#f4f1e8',roughness:.9,emissive:'#f4f1e8',emissiveIntensity:.5}),0,0,0);
const OPN=[OP.a,OP.b,OP.note,...OP.walk.map(w=>w.p),...OP.post.map(w=>w.p)];
const pose=(p,x,z,face,step,move)=>{p.g.position.set(x,0,z);p.g.rotation.y=face;const s=Math.sin(step)*.55*move;p.legs[0].rotation.x=s;p.legs[1].rotation.x=-s;p.arms[0].rotation.x=-s*.8;p.arms[1].rotation.x=s*.8};
// near the end: three of the new crew with the handover open on their phones
const CREW=[OP.b,OP.walk[1].p,OP.walk[4].p];
{const pc=document.createElement('canvas');pc.width=420;pc.height=820;const x=pc.getContext('2d'),rr=(a,b,c,d,r,f)=>{x.fillStyle=f;x.beginPath();x.roundRect(a,b,c,d,r);x.fill()},tt=(s,a,b,z,f,wt=700)=>{x.fillStyle=f;x.font=`${wt} ${z}px F`;x.fillText(s,a,b)};
 x.fillStyle='#f5f7fa';x.fillRect(0,0,420,820);rr(0,0,420,104,0,'#1868db');tt('Vicis Works',28,66,38,'#fff',800);tt('Must know',28,166,40,'#172b4d',800);
 [['Safety','Oil on the walkway'],['Quality','Batch on hold'],['Machine','Overheated last night']].forEach(([a,b],i)=>{const y=192+i*142;rr(22,y,376,124,18,'#fff');x.strokeStyle='#d5dbe3';x.lineWidth=3;x.stroke();rr(40,y+36,52,52,12,'#22a06b');x.strokeStyle='#fff';x.lineWidth=8;x.lineCap='round';x.beginPath();x.moveTo(53,y+63);x.lineTo(63,y+74);x.lineTo(80,y+50);x.stroke();tt(a,112,y+52,30,'#172b4d',800);tt(b,112,y+92,26,'#505f79',600)});
 rr(22,636,376,150,18,'#dcfff1');tt('Read 3 of 3',44,694,40,'#216e4e',800);tt('You know it all.',44,746,32,'#216e4e',600);
 const pt=new THREE.CanvasTexture(pc);pt.colorSpace=THREE.SRGBColorSpace;pt.anisotropy=8;const cs=std('#15181d',.4,.3),sm=new THREE.MeshBasicMaterial({map:pt,toneMapped:false});
 // the phone sits in the right hand, screen towards the holder's face
 CREW.forEach(p=>{const f=new THREE.Group(),b=new THREE.Mesh(new RoundedBoxGeometry(.215,.41,.022,4,.011),cs),q=new THREE.Mesh(new THREE.PlaneGeometry(.196,.383),sm);b.castShadow=true;q.position.z=-.0125;q.rotation.y=Math.PI;const ca=new THREE.Mesh(new THREE.CylinderGeometry(.02,.02,.008,16),std('#3a4048',.3,.6));ca.rotation.x=Math.PI/2;ca.position.set(.065,.15,.014);f.add(b,q,ca);f.visible=false;p.g.add(f);p.phone=f})}
function crewScene(t){dayReset();const d=.9,HZ=5.1,a=L[30].t0-.2,c1=L[30].t1+.12,c2=W(31,2)-.12;
 OP.win.emissive.copy(skyAt(7.6));OP.win.emissiveIntensity=2.1;const bg=new THREE.Color('#4d5c70');S.background=bg;S.fog.color.copy(bg);S.fog.far=46;hemi.intensity=4.2;hemi.color.set('#b9cdec');key.intensity=540;
 OP.boxes.forEach((b,i)=>{b.visible=true;b.position.x=((t*1.35+i*1.8)%18)-9});
 const X=[2.8,1.35,4.25],know=E(cl((t-c2)/.45));
 CREW.forEach((p,i)=>{p.g.visible=p.phone.visible=true;p.v.color.set(VEST[0]);const go=E(cl((t-a+.95-i*.12)/2.5)),turn=E(cl((t-a-1.0-i*.12)/.8)),x=X[i]+6.2*(1-go);
  pose(p,x,HZ+[.25,0,0][i],-Math.PI/2+(Math.PI/2+[0,.28,-.28][i])*turn,t*7,(1-go)*Math.min(1,4*(1-go)));
  p.arms[1].rotation.x=-1.12-.03*Math.sin(t*2+i);p.arms[1].rotation.z=-.18;p.phone.position.set(.16,t>=c1&&t<c2&&!i?1.37:1.3,.47);p.phone.rotation.set(.62,0,0);
  const m=mixMood(mixMood(MOODS.neutral,MOODS.pleased,E(cl((t-a-.9-i*.15)/.8))),MOODS.happy,know);m.hd+=.06*Math.sin(Math.max(0,t-c2)*7+i)*know*Math.exp(-Math.max(0,t-c2)*1.2);p.face(t,m,0);
  if(know>0)p.g.position.y=.05*Math.abs(Math.sin(Math.min(Math.PI,(t-c2-i*.08)*6)))*(t>c2+i*.08?1:0)});
 drawSign('','','#fff',200);CREW[0].head.visible=t<c1||t>=c2; // the middle shot is through their eyes
 MX.setLights(M.lights,0,t);MX.drawScreen(M.screen,0);bands.forEach(b=>{b.material.emissiveIntensity=0});hot.intensity=0;glow.material.opacity=0;
 const z1=cl((t-a)/(c1-a)),z2=cl((t-c1)/(c2-c1)),z3=cl((t-c2)/2.4),
  c=t<c1?[2.8,2.35,12.2-1.0*z1,2.8,1.75,5]:t<c2?[2.97,1.99-.03*z2,5.43+.01*z2,2.96,1.46,5.83]:[2.8,2.15,10.4-.6*z3,2.8,1.75,5];
 const eyes=t>=c1&&t<c2;cam.fov=eyes?50:32;cam.updateProjectionMatrix();cam.position.set(c[0],c[1],c[2]);cam.lookAt(c[3],c[4],c[5]);R.render(S,cam);if(eyes){cam.fov=32;cam.updateProjectionMatrix()}$('s1src').textContent='Illustration. The factory, its people and the phone screen are drawn.'}
// the clock: 7:00 AM at the start, round the whole day to 7:00 AM as line 1 starts
const hourAt=t=>7+24*E(cl(t/(L[1].t0-.25)));
const shiftOf=h=>{h=((h%24)+24)%24;return h>=7&&h<15?0:h>=15&&h<23?1:2};
const SKY=[[0,'#0c1426'],[5,'#0c1426'],[6.5,'#f0a060'],[8,'#a9c8ee'],[16.5,'#a9c8ee'],[18.2,'#e8834a'],[19.6,'#0c1426'],[24,'#0c1426']];
const skyAt=h=>{h=((h%24)+24)%24;let i=0;while(SKY[i+1][0]<h)i++;const[a,c0]=SKY[i],[b,c1]=SKY[i+1];return new THREE.Color(c0).lerp(new THREE.Color(c1),(h-a)/(b-a))};
const dayAt=h=>{h=((h%24)+24)%24;return h<5||h>19.6?0:h<8?(h-5)/3:h>16.5?(19.6-h)/3.1:1};
const fmt=h=>{h=((h%24)+24)%24;const H=Math.floor(h),m=Math.floor((h-H)*60/5)*5;return`${H%12||12}:${String(m).padStart(2,'0')} ${H<12?'AM':'PM'}`};
const NAMES=['Morning shift','Afternoon shift','Night shift'];
// how far into its shift the clock is, as tiredness: fresh for the first half, heavy-eyed by the end
const tiredAt=h=>{h=((h%24)+24)%24;const st=[7,15,23][shiftOf(h)];return E(cl(((((h-st)%24)+24)%24/8-.45)/.55))};
// vest colour: fades into the next shift's colour over the last 1.2 clock hours of a shift, never a jump
const vestAt=h=>{h=((h%24)+24)%24;const sh=shiftOf(h),end=[15,23,7][sh],left=((end-h)%24+24)%24,f=cl(1-left/1.2);return new THREE.Color(VEST[sh]).lerp(new THREE.Color(VEST[(sh+1)%3]),E(f))};
function opening(t){
 OP.walk.concat(OP.post).forEach(w=>{w.p.g.visible=true});
 const h=t<L[1].t0-.25?hourAt(t):31,d=dayAt(h),sky=skyAt(h),sh=shiftOf(h);
 OP.win.emissive.copy(sky);OP.win.emissiveIntensity=.35+2.2*d;
 const bg=new THREE.Color('#080b12').lerp(new THREE.Color('#56657a'),d);S.background=bg;S.fog.color.copy(bg);S.fog.far=46;
 hemi.intensity=1.3+3.2*d;hemi.color.set('#9fb4d8').lerp(sky,.45);key.intensity=300+260*d;
 for(const b of OP.boxes)b.visible=true;OP.boxes.forEach((b,i)=>{b.position.x=((t*1.35+i*1.8)%18)-9});
 for(const w of OP.walk){const[z,x0,x1,sp,st]=w.w,len=Math.abs(x1-x0),u=((t*sp/len)+st)%2,f=u<1?u:2-u,dir=(u<1?1:-1)*Math.sign(x1-x0);pose(w.p,x0+(x1-x0)*f,z,dir>0?Math.PI/2:-Math.PI/2,t*sp*5.5,1);w.p.v.color.copy(vestAt(h));w.p.face(t,'neutral')}
 OP.post.forEach((w,i)=>{const[x,z,f]=w.q;pose(w.p,x,z,f,0,0);w.p.arms[0].rotation.x=-.9-.25*Math.sin(t*3+i);w.p.arms[1].rotation.x=-.9-.25*Math.sin(t*3+i+1.5);w.p.v.color.copy(vestAt(h));w.p.face(t,'neutral',.4*Math.sin(t*.8+i))});
 // the handover: from line 1, the night worker meets the incoming morning worker by the machine and gives a note
 // the night worker is at the machine all day (vest follows the shift); the morning one walks in from off-screen
 const on=t>=L[1].t0-.6,ax=2.05,HZ=5.1;OP.a.g.visible=true;OP.b.g.visible=OP.note.visible=on;
 // the night worker turns round from the machine instead of jumping, and droops gradually
 const turn=E(cl((t-L[1].t0+.6)/.9));pose(OP.a,ax,HZ,Math.PI+(Math.PI/2-.95-Math.PI)*turn,0,0);OP.a.face(t,.6*E(cl((t-1.6)/(L[1].t0+.6-1.6))),.4*turn);if(on)OP.a.v.color.set(VEST[2]);else OP.a.v.color.copy(h>=29?new THREE.Color(VEST[2]):vestAt(h));
 for(const i of[0,1])OP.a.arms[i].rotation.x=(-.9-.25*Math.sin(t*3+1.5*i))*(1-turn);
 if(on){const gin=E(cl((t-L[1].t0+.6)/2.2)),bx=3.55;
  const bxw=12+(bx-12)*gin;pose(OP.b,bxw,HZ,-Math.PI/2+.95*gin,t*6,1-gin);OP.b.face(t,'neutral',-.4);
  const g=P(t,w(1,5),1.1);OP.a.arms[1].rotation.x+=-1.1*Q(t,w(1,2),.5)*(1-P(t,w(1,8),.6));OP.note.visible=turn>.6;OP.note.scale.setScalar(Math.max(.01,Q(t,L[1].t0+.0,.35)));OP.b.arms[0].rotation.x=-1.1*Q(t,w(1,4),.5);
  OP.note.position.set(ax+.4+(bxw-.4-(ax+.4))*g,1.12+.08*Math.sin(g*Math.PI),HZ+.28);OP.note.rotation.set(-.5,0,.1*Math.sin(g*6))}
 MX.setLights(M.lights,0,t);MX.drawScreen(M.screen,0);bands.forEach(b=>{b.material.emissiveIntensity=0});hot.intensity=0;glow.material.opacity=0;
 drawSign('MOULDER-07','RUNNING','#3ccf8e',230);
 const c=K(t,[[0,[10,4.4,15.5,0,2.9,-3]],[.2,[-3,4.2,15,0,2.9,-3],L[1].t0-.6],[L[1].t0-.5,[3.3,2.3,9.4,2.8,1.7,5.1],1.6],[L[1].t0+1.2,[2.95,2.05,8.2,2.8,1.75,5.1],L[1].t1-L[1].t0]]);
 if(QS.get('lineup')){const all=[...OP.walk.map(w=>w.p),...OP.post.map(w=>w.p)],ya={front:.35,back:Math.PI+.5}[QS.get('lineup')];OP.a.g.visible=OP.b.g.visible=OP.note.visible=false;all.forEach((p,i)=>{pose(p,-1.0+i*.95,5.4,ya,0,0);p.face(t,'neutral',0)});c.splice(0,6,2.8,2.3,14.6,2.8,1.3,5.4)} // preview: the background crew in a row
 if(MOODQ&&t>L[1].t0)c.splice(0,6,2.8,2.05,8.1,2.8,1.8,5.1); // preview of one mood: close on both faces
cam.position.set(c[0],c[1],c[2]);cam.lookAt(c[3],c[4],c[5]);R.render(S,cam);
 $('clk').style.display='block';$('ck_t').textContent=fmt(h);$('ck_s').textContent=t>=L[1].t0-.25?'Shift change':NAMES[sh];$('ck_s').style.color=t>=L[1].t0-.25?'#c3ccd6':VEST[sh];
 [0,1,2].forEach(i=>{$('ck'+i).style.background=i==sh&&t<L[1].t0-.25?VEST[i]:'#2b3440'});$('ck_m').style.left=(((h-7)%24+24)%24)/24*300+'px';$('s1src').textContent='Illustration. The factory and its people are made up.'}
function dayReset(){S.background.set('#11151b');S.fog.color.set('#11151b');S.fog.far=28;hemi.intensity=2.1;hemi.color.set('#c4d6f2');key.intensity=420;OP.win.emissive.set('#0c1426');OP.win.emissiveIntensity=.25;
 for(const o of OPN)(o.g||o).visible=false;for(const p of CREW){p.phone.visible=false;p.head.visible=true;p.g.position.y=0;p.arms[1].rotation.z=.24}OP.walk.concat(OP.post).forEach(w=>{w.p.g.visible=false});$('clk').style.display='none';$('s1src').textContent='Illustration. Machine and plant are made up.'}
function three(t,end){if(end===2)return opening(t);if(end===1)return crewScene(t);dayReset();let h,c;
 if(!end){h=Q(t,w(2,4),.5);
  if(t<L[6].t0-.3)drawSign('MOULDER-07',t<w(2,4)?'RUNNING':'OVERHEATED',t<w(2,4)?'#3ccf8e':'#ff6a45',t<w(2,4)?230:200);
  else drawSign('WHAT THE MORNING SHIFT WAS TOLD','NOTHING','#7d8794',230);
  c=K(t,[[0,[6.2,3.3,11.2,.2,2.85,0]],[L[2].t0-.2,[6.2,3.3,11.2,.2,2.85,0]],[L[2].t0,[3.3,3.3,7.2,.9,3.2,0],1.4],[L[6].t0-.3,[-5,2.6,11.5,-.1,2.8,0]],[L[6].t0-.2,[-2.2,3.7,9,.1,3.5,0],2.4]]);
 }else{h=.12;drawSign(t<L[31].t0?'MORNING SHIFT · HANDOVER':'MORNING SHIFT',t<L[31].t0?'READ 3 / 3':'ALL KNOWN',t<L[31].t0?'#ffffff':'#3ccf8e',t<L[31].t0?230:205);
  c=K(t,[[0,[-5,3.2,11.5,.1,2.9,0]],[L[30].t0-.3,[2.2,3.9,9,.2,3.35,0],4]]);}
 const pul=.85+.15*Math.sin(t*5);bands.forEach((b,i)=>{b.material.emissiveIntensity=i==2?(end?0:h*2.4*pul):0;b.material.emissive.set(end?'#ff8a3a':'#ffffff')});hot.color.set(end?'#ffb060':'#ff5a1f');hot.intensity=end?0:h*3*pul;glow.material.opacity=end?0:.22*h*pul; // the band itself glows; the sprite is only a faint haze
 MX.setLights(M.lights,h,t);MX.drawScreen(M.screen,end?0:h); // panel turns hot with the sign, at "It isn't."
 cam.position.set(c[0],c[1],c[2]);cam.lookAt(c[3],c[4]+.62,c[5]);R.render(S,cam)}
// ---------- scene 2
const gx=$('grid').getContext('2d');
function s2(t){const f=cl((t-w(7,1))/((w(7,7)-w(7,1))*.6));const n=Math.round(1095*(1-Math.pow(1-f,1.6))),out=P(t,L[8].t0-.2,.5);
 gx.clearRect(0,0,1920,1080);for(let i=0;i<1095;i++){const c=i%73,r=i/73|0;gx.fillStyle=i<n?(n-i<40&&f<1?'#5b9bff':'#1f2a3a'):'#d6dce4';gx.beginPath();gx.roundRect(160+c*22,560+r*29,17,22,4);gx.fill()}
 for(const i of['grid','cnt','cnt2'])$(i).style.cssText+=`;opacity:${1-out};transform:translateY(${-60*out}px)`;
 $('cnt').textContent=n.toLocaleString('en');$('cnt2').textContent='shift handovers a year';
 $('hse').style.opacity=out;$('hse').style.transform=`translateY(${70*(1-out)}px) scale(${.96+.04*out+.03*cl((t-L[8].t0)/9)})`;$('mk').style.backgroundSize=100*P(t,w(8,4)+.2,1.1)+'% 44%';
 $('s2src').textContent=out>.5?'Source: UK Health and Safety Executive (HSE), “Shift handover” · hse.gov.uk/humanfactors/topics/shift-handover.htm':'A factory running 3 shifts a day · each box is one handover'}
function s3(t,end){const a=end?W(32,0)-.1:L[9].t0-.1,x=O((t-a)/.8),y=O((t-a-.1)/.8);$('m1').setAttribute('transform',`translate(${-14*(1-x)} 0)`);$('m2').setAttribute('transform',`translate(${14*(1-y)} 0)`);$('m1').style.opacity=x;$('m2').style.opacity=y;$('m3').style.opacity=cl((t-a-.55)/.25);
 const z=1+.04*cl((t-a)/4);$('mark').style.transform=`translateY(${end?-130:0}px) scale(${(end?.8:1)*z})`;
 $('nm').style.top=(end?690:800)+'px';$('tg').style.top=(end?835:945)+'px';$('nm').style.opacity=Q(t,a+(end?.25:.6),.5);$('nm').style.transform=`translateY(${26*(1-Q(t,a+(end?.25:.6),.5))}px)`;
 $('tg').innerHTML=end?`Your turn, <b style="color:#57d9a3;font-weight:800;display:inline-block;opacity:${Q(t,W(33,2)-.04,.16)};transform:scale(${1.18-.18*Q(t,W(33,2)-.04,.3)})">fully known.</b>`:'Shift handover for factory lines, inside Jira';$('tg').style.color=end?'#fff':'#a9b4c2';$('tg').style.fontSize=end?'56px':'40px';$('tg').style.opacity=end?Q(t,W(33,0),.5):Q(t,a+1,.5)}
function shot(t,i){const[a,im,ks,src]=SH[i];for(const k in IM)$('w_'+k).style.display=k==im?'block':'none';const f=K(t,ks),q=O((t-a)/.6),z=f[2];
 const d=K(t+.02,ks),v=Math.hypot((d[0]-f[0])*z,(d[1]-f[1])*z);$('w_'+im).style.transform=`translate(${800-f[0]*z}px,${376-f[1]*z}px) scale(${z})`;$('w_'+im).style.filter=v>14?`blur(${Math.min(3,(v-14)/14)/z}px)`:'';
 $('win').style.transform=`perspective(2200px) translateY(${50*(1-q)}px) rotateX(${7*(1-q)}deg) scale(${.95+.05*q})`;$('s4src').textContent=src;
 for(const h of HL){const on=t>=h.a&&t<h.a+3.2;h.d.style.display=on?'block':'none';h.d.style.width=h.w*Q(t,h.a,.4)+'px'}}
// ---------- the real recordings (recframes.sh). A recording's own time follows the narrator: map is [video time, recording time].
const RN=await (await fetch('a/rec/n.json')).json(),RI={};
await Promise.all(['tick','agent','no','notes','rep','phone'].flatMap(k=>{RI[k]=[];return[...Array(RN[k])].map((_,i)=>new Promise(r=>{const q=new Image();q.onload=q.onerror=r;q.src=`a/rec/${k}/${String(i+1).padStart(4,'0')}.jpg`;RI[k].push(q)}))}));
const frameOf=(k,t,map)=>{let v=map[0][1];for(let i=1;i<map.length;i++){const[a,x]=map[i-1],[b,y]=map[i];if(t>=b)v=y;else{if(t>a)v=x+(y-x)*(t-a)/(b-a);break}}return RI[k][cl(Math.round(v*20),0,RN[k]-1)]};
// draws recording k into panel id; ys moves the view down the recording: [video time, [top, 1], seconds]
function rcd(id,t,k,map,ys,wd){const im=frameOf(k,t,map),c=$('r'+id),s=im.width/wd,H=760*s;if(c.width!=wd*2){c.width=wd*2;c.height=1520}
 const x=c.getContext('2d');x.imageSmoothingQuality='high';const y=cl(K(t,ys)[0],0,im.height-H);x.drawImage(im,0,y,im.width,H,0,0,c.width,c.height);$('rw'+id).style.width=wd+'px'}
// the panel sits in the middle, and moves left while there is something to show beside it
function place(id,t,wd,a,b){const m=P(t,a,.45)*(b?1-P(t,b,.45):1);$('rw'+id).style.left=(960-wd/2)+(420-(960-wd/2))*m+'px'}
function s6(t){const a=w(19,1),e=L[19].t1,n0=w(20,4);
 if(t<e+1.05)rcd('6',t,'agent',[[L[18].t0,1.0],[a,1.45],[e-.05,3.3],[e+.1,3.55],[e+.3,4.6],[e+.5,8.4],[e+1.05,8.6]],[[0,[330,1]],[e+.12,[20,1],.35]],700);
 else rcd('6',t,'no',[[e+1.05,.45],[e+1.5,1.4],[e+1.65,1.9],[e+1.75,3.5],[n0-.35,9.1],[n0+.25,10.1],[w(21,13),12.3]],[[0,[20,1]],[n0-.6,[125,1],.4]],700);
 const n=Q(t,n0-.03,.25);place('6',t,700,n0-.35);$('no').style.opacity=n;$('no').style.transform=`scale(${1.25-.25*n})`;
 // another AI agent over MCP: the app's real reply, word for word, drawn large enough to read
 const m0=w(21,14)-.1,m=P(t,m0,.45),on=t>=m0;$('rw6').style.opacity=1-m;if(on)$('no').style.opacity=1-m;$('mcp').style.opacity=m;$('mcp').style.transform=`translateY(${50*(1-m)}px)`;
 const pop=(i,a)=>{const q=Q(t,a,.35);$(i).style.opacity=q;$(i).style.transform=`translateY(${16*(1-q)}px)`};
 pop('mq',w(21,16));pop('mt',w(21,18));pop('mr',w(21,21)-.1);[0,1,2].forEach(i=>pop('mi'+i,w(21,21)+.45+i*.3));
 $('s6src').textContent=on?'The app’s real reply to an outside AI agent over MCP, 21 Dec 2026. Screen redrawn.':'Real recording: Vicis, the app’s AI agent, in Jira. Waiting sped up.'}
function s10(t,x){$('rw10').style.display=x==2?'none':'block';$('phf').style.display=x==2?'block':'none';
 $('s10src').textContent=x==2?'Real recording: the board on a phone, demo data':'Real recording on the demo Jira site. Name blurred, waiting sped up.';
 if(x==2){const c=$('rp').getContext('2d'),a=L[28].t0;c.drawImage(frameOf('phone',t,[[a+.2,.2],[L[28].t1+.6,4.2]]),0,0,585,1266);$('phf').style.transform=`translateY(${60*(1-O((t-a+.15)/.6))}px) scale(.76)`;return}
 place('10',t,800,1e9);
 if(x==0){const a=L[16].t0,d=L[17].t0-a,c=w(17,4);
  rcd('10',t,'tick',[[a-.15,1.9],[a+.25*d,3.5],[a+.29*d,4.1],[a+.5*d,7.1],[a+.54*d,7.7],[a+.8*d,11.4],[a+.92*d,12.7],[c,15.3],[c+.12,15.7],[w(17,5)+.15,18.9],[w(17,5)+.3,19.6],[L[18].t0,20.1]],[[0,[60,1]],[a+.54*d,[560,1],.35],[c-.45,[1013,1],.4]],800)}
 else if(t<w(22,6)-.08)rcd('10',t,'agent',[[L[22].t0,1.25],[L[22].t0+2,1.4]],[[0,[0,1]]],800);
 else{const c=w(22,14),e=w(22,16);rcd('10',t,'tick',[[w(22,6)-.08,9.2],[c,11.3],[c+.15,11.6],[c+.3,14.9],[c+.45,15.6],[e-.1,18.9],[e+.05,19.6],[L[23].t0,20.1]],[[0,[560,1]],[c+.1,[1013,1],.4]],800)}}
function cur(x,y,s=1){$('cur').style.display='block';$('cur').style.transform=`translate(${x}px,${y}px) scale(${s})`}
function s7(t,x){const st=x?L[29].t0:L[25].t0,c=x?w(29,3)+.05:w(25,4)+.05,d=t>c?Math.max(0,1-(t-c)/.2):cl((t-c+.1)/.1);
 $('btn').textContent=x?'Set up demo data':'Draft handover';$('s7src').textContent=x?'Illustration of the button on the Shift Board':'Illustration of the button on the Shift Board, end of shift';
 $('btn').style.transform=`scale(${(.9+.1*Q(t,st-.15,.4))*(1-.05*d)})`;const p=P(t,st-.15,.4);cur(1500-360*p,900-290*p,1.4-.15*d);
 const dn=x?0:Q(t,c+.25,.5);$('drf').style.opacity=dn;$('drf').style.transform=`translateY(${40*(1-dn)}px)`;$('btn').style.top=(500-200*dn)+'px'}
// opening: the shifts and the handover, the held batch, the empty handover note
{let h='';for(let r=0;r<3;r++)for(let c=0;c<4;c++)h+=`<div style="position:absolute;left:${60+c*122}px;top:${350-r*112}px;width:114px;height:104px;background:#c9a774;border:3px solid #a7854f;border-radius:6px"></div>`;$('i_boxes').innerHTML=h}
function s9(t,x){const show=(id,on)=>{$(id).style.display=on?'block':'none'};
 $('i_shifts').style.display=x==0?'flex':'none';show('i_note',x==0);document.querySelectorAll('.sha').forEach(e=>e.style.display=x==0?'block':'none');show('i_batch',x==1);show('i_empty',x==2);
 if(x==0){const on=Math.floor(cl((t-w(0,6))/((L[0].t1-w(0,6))/3+.001),0,2.99));
  [0,1,2].forEach(i=>{const e=$('sh'+i),hot=t>w(0,6)&&i==on||t>=L[1].t0&&i<2;e.style.borderColor=hot?'#5b9bff':'#2b3440';e.style.background=hot?'#1d3150':'#1b222c';e.style.transform=`translateY(${30*(1-Q(t,.1+i*.2,.6))}px)`;e.style.opacity=Q(t,.1+i*.2,.6)});
  const n=P(t,w(1,3),1.4),x0=375,x1=795;$('i_note').style.left=(x0+(x1-x0)*n)+'px';$('i_note').style.opacity=Q(t,L[1].t0,.4);$('i_note').style.transform=`rotate(${-4+4*n}deg)`;
  $('s9src').textContent='A factory running three shifts a day'}
 if(x==1){const a=L[4].t0;$('i_batch').style.transform=`scale(${.94+.06*Q(t,a-.15,.6)})`;$('i_batch').style.opacity=Q(t,a-.15,.4);const g=Q(t,w(4,6),.3);$('i_tag').style.opacity=g;$('i_tag').style.transform=`rotate(${-6}deg) scale(${1.4-.4*g})`;$('s9src').textContent='Illustration'}
 if(x==2){const a=L[5].t0-.45,q=Q(t,a,.8);$('i_empty').style.opacity=q;$('i_empty').style.transform=`translateY(${30*(1-q)}px) scale(${1+.03*cl((t-a)/3)})`;$('s9src').textContent=''}
}
// scene 6: rough notes into a clear report (recreated)
$('mb').innerHTML='<i style="display:block;width:9px;border-radius:5px;background:#fff"></i>'.repeat(9);
function s8(t){const a=L[23].t0,s=L[23].t1;
 // typed while the narrator talks about it, sent, then the report it wrote, then its Confirm button
 if(t<w(24,7))rcd('8',t,'notes',[[a,.6],[w(23,13)+.5,5.45],[s+.1,5.6],[s+.3,6.5],[w(24,2),11.2],[w(24,3),11.7],[w(24,7),14]],[[0,[330,1]],[s+.15,[40,1],.4]],700);
 else rcd('8',t,'rep',[[w(24,7),.5],[w(24,13),3.1],[w(24,14)+2,3.9]],[[0,[40,1]],[w(24,11),[98,1],.6]],700);
 const mi=Q(t,w(23,19)-.05,.3)*(1-P(t,s+.2,.3)),sp=t<s+.1?1:.25;place('8',t,700,w(23,19)-.35,s+.1);
 $('mic').style.opacity=mi;$('mic').style.transform=`scale(${.8+.2*mi})`;[...$('mb').children].forEach((e,i)=>e.style.height=10+sp*48*Math.abs(Math.sin(t*9+i*1.7)*Math.sin(t*5.3+i*.8))+'px')}
// Jira first, then Vicis Works; and the "How it works" card before the walkthrough (text only, no voice)
function s5(t,x){$('jv').style.display=x?'none':'flex';$('how').style.display=x?'block':'none';$('s5src').textContent=x?'':'Vicis Works is an independent app for Jira. Jira is a trademark of Atlassian.';
 const up=(id,a,dy=40)=>{const q=Q(t,a,.4);$(id).style.opacity=q;$(id).style.transform=`translateY(${dy*(1-q)}px) scale(${.9+.1*q})`};
 if(!x){up('jl',w(9,6)-.12);$('jd').style.opacity=Q(t,w(9,6)+.4,.25);up('vl',w(9,6)+.48)}
 else{const a=L[11].t1+.45;for(const i of[0,1,2]){$('h'+i).style.display='inline-block';up('h'+i,a+i*.14)}$('hu').style.width=800*P(t,a+.45,.5)+'px'}}
window.render=t=>{let i=0;while(i+1<SC.length&&t>=SC[i+1][0])i++;const[a,s,x]=SC[i];for(const k of['s1','s2','s3','s4','s5','s6','s7','s8','s9','s10'])$(k).style.display=k==s?'block':'none';$('cur').style.display='none';
 ({s1:()=>three(t,x),s2:()=>s2(t),s3:()=>s3(t,x),s4:()=>shot(t,x),s5:()=>s5(t,x),s6:()=>s6(t),s7:()=>s7(t,x),s8:()=>s8(t),s9:()=>s9(t,x),s10:()=>s10(t,x)})[s]();
 const b=SC[i+1]?.[0]??1e9,o=cl((t-b+.12)/.12),n=1-cl((t-a)/.16);const q=i?Math.max(o,n):o;$(s).style.filter=q>0.01?`blur(${q*14}px)`:'';$(s).style.opacity=1-.35*q;
 document.body.style.background=isDark(s)?'#0b0d10':'#f0f3f6';caption(t,isDark(s))};
window.READY=1;
