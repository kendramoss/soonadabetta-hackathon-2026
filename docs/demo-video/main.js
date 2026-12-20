import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/RoomEnvironment.js';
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
hl('conf',36,284,870,54,w(10,7));
hl('board',1745,405,690,100,w(13,5));
hl('board',1745,600,690,90,w(14,6));
hl('board',1752,918,672,172,w(15,2));
hl('board',1756,1300,440,68,w(16,1));
hl('turn',1748,1378,520,58,w(17,4));
// shots: [start,img,focus keys, source]
const cb=[1224,985,.56];
const SH=[
 [L[3].t0-.15,'oil',[[0,[480,400,1.6]],[L[3].t0,[420,430,1.9],2.5]],'Demo picture, AI-generated'],
 [w(9,5)-.15,'board',[[0,[1224,700,.6]],[w(9,6),[1224,760,.66],2.4]],'Vicis Works on the demo Jira site'],
 [L[10].t0-.15,'conf',[[0,[808,420,.98]],[w(10,3),[808,900,.98],1.1],[w(10,6)-.15,[556,330,1.4],.7]],'The handover page it built in Confluence, demo site'],
 [L[11].t0-.2,'board',[[0,[1224,760,.58]],[L[11].t0+.2,[1224,800,.66],4]],'Vicis Works Shift Board, demo data'],
 [L[12].t0-.2,'board',[[0,cb],[w(12,5),[695,820,.95],.8],[w(12,10),[600,800,1.28],1.1],[L[13].t0-.1,[2090,560,1.12],.8],[L[14].t0,[2090,620,1.25],.7],[L[15].t0,[2090,1080,1.5],.8],[L[16].t0-.05,[2090,1450,1.35],.7]],'Vicis Works Shift Board, demo data'],
 [L[17].t0-.12,'turn',[[0,[2080,1620,1.15]],[L[17].t0+.1,[2090,1600,1.5],1.2]],'Vicis Works Shift Board, demo data'],
 [L[22].t0-.15,'turn',[[0,[2080,1620,1.25]],[L[22].t0+.2,[2090,1600,1.5],1.4]],'The take-over step on the Shift Board, demo data'],
 [L[27].t0-.15,'conf',[[0,[808,420,.9]],[L[27].t0,[808,760,.98],3]],'The posted handover page in Confluence, demo site'],
 [L[28].t0-.15,'phone',[[0,[960,560,.8]],[L[28].t0,[960,540,.86],4]],'Wireframe: the phone layout is not in the released app yet'],
 [w(29,6)-.05,'board',[[0,[1224,700,.6]],[w(29,6),[1224,760,.64],2.2]],'The demo it sets up: Vicis Works Shift Board'],
];
const SC=[[0,'s9',0],[L[2].t0-.2,'s1'],[L[4].t0-.15,'s9',1],[L[5].t0-.45,'s9',2],[L[6].t0-.2,'s1'],[L[7].t0-.2,'s2'],[L[9].t0-.2,'s3'],...SH.map((s,i)=>[s[0],'s4',i]),[L[18].t0-.15,'s6'],[L[23].t0-.15,'s8'],[L[25].t0-.15,'s7',0],[L[29].t0-.15,'s7',1],[L[30].t0-.2,'s1',1],[W(32,0)-.15,'s3',1]].sort((a,b)=>a[0]-b[0]);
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
S.add(new THREE.HemisphereLight('#c4d6f2','#2a323d',2.1));const key=new THREE.SpotLight('#ffffff',420,40,.6,.7);key.position.set(5,10,7);key.target.position.set(0,1.5,0);key.castShadow=true;key.shadow.mapSize.set(2048,2048);key.shadow.bias=-.0004;S.add(key,key.target);
const rim=new THREE.PointLight('#5b9bff',45,18);rim.position.set(-5,4,-3);S.add(rim);const hot=new THREE.PointLight('#ff5a1f',0,1.6,2);hot.position.set(1.14,2.05,.75);S.add(hot);
const gc=document.createElement('canvas');gc.width=gc.height=128;{const g=gc.getContext('2d'),q=g.createRadialGradient(64,64,0,64,64,64);q.addColorStop(0,'rgba(255,110,40,.85)');q.addColorStop(.3,'rgba(255,60,10,.28)');q.addColorStop(1,'rgba(255,60,0,0)');g.fillStyle=q;g.fillRect(0,0,128,128)}
const glow=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(gc),blending:THREE.AdditiveBlending,depthWrite:false,transparent:true}));glow.position.set(1.14,2.05,.45);glow.scale.set(.95,.95,1);S.add(glow);
function drawSign(a,b,col,big,side){sg.fillStyle='#07090c';sg.fillRect(0,0,1400,520);sg.textAlign='left';sg.fillStyle='#8d98a6';sg.font='700 62px F';sg.fillText(a,60,105);sg.fillStyle=col;sg.font=`800 ${big}px F`;sg.fillText(b,52,150+big*.92+ (250-big)*.35);if(side){sg.textAlign='right';sg.fillStyle='#2a323d';sg.fillRect(900,175,4,280);side.forEach((l,i)=>{sg.fillStyle=i==2?'#ffb020':'#c3ccd6';sg.font=`700 ${i?54:62}px F`;sg.fillText(l,1340,250+i*95)});sg.textAlign='left'}tx.needsUpdate=true}
function three(t,end){let h,c;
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
 $('tg').textContent=end?'Your turn, fully known.':'Shift handover for factory lines, inside Jira';$('tg').style.color=end?'#fff':'#a9b4c2';$('tg').style.fontSize=end?'56px':'40px';$('tg').style.opacity=end?Q(t,W(33,0),.5):Q(t,a+1,.5)}
function shot(t,i){const[a,im,ks,src]=SH[i];for(const k in IM)$('w_'+k).style.display=k==im?'block':'none';const f=K(t,ks),q=O((t-a)/.6),z=f[2];
 const d=K(t+.02,ks),v=Math.hypot((d[0]-f[0])*z,(d[1]-f[1])*z);$('w_'+im).style.transform=`translate(${800-f[0]*z}px,${376-f[1]*z}px) scale(${z})`;$('w_'+im).style.filter=v>14?`blur(${Math.min(3,(v-14)/14)/z}px)`:'';
 $('win').style.transform=`perspective(2200px) translateY(${50*(1-q)}px) rotateX(${7*(1-q)}deg) scale(${.95+.05*q})`;$('s4src').textContent=src;
 for(const h of HL){const on=t>=h.a&&t<h.a+3.2;h.d.style.display=on?'block':'none';h.d.style.width=h.w*Q(t,h.a,.4)+'px'}}
const KEYS=[['PLANT-346','Hydraulic oil leak on walkway beside Conveyor-2'],['PLANT-347','Quality hold: short shots on batch 4471'],['PLANT-345','Moulder-07 overheating, barrel zone 3 alarm']];
$('lst').innerHTML=KEYS.map(k=>`<div style="white-space:nowrap"><span style="color:#7d8794">☐</span> <span style="color:#8db9ff">${k[0]}</span>  ${k[1]}</div>`).join('');
function s6(t){const s="Take over the shift for me.",f=cl((t-w(19,1))/(L[19].t1-w(19,1)));$('ty').textContent=s.slice(0,Math.round(f*s.length));$('ca').style.opacity=(t*2%1)<.6?1:0;$('tl').style.opacity=Q(t,L[19].t1,.2);
 $('again').style.opacity=0;$('term').style.opacity=1;
 const n=Q(t,w(20,4)-.03,.25);$('no').style.opacity=n;$('no').style.transform=`scale(${1.25-.25*n})`;[...$('lst').children].forEach((e,i)=>{const q=Q(t,L[21].t0+.3+i*.35,.3);e.style.opacity=q;e.style.transform=`translateX(${30*(1-q)}px)`});
 $('term').style.transform=`scale(${.96+.04*O((t-L[18].t0+.15)/.6)+.015*cl((t-L[18].t0)/8)})`}
function cur(x,y,s=1){$('cur').style.display='block';$('cur').style.transform=`translate(${x}px,${y}px) scale(${s})`}
function s7(t,x){const st=x?L[29].t0:L[25].t0,c=x?w(29,1)+.05:w(25,4)+.05,d=t>c?Math.max(0,1-(t-c)/.2):cl((t-c+.1)/.1);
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
const RAW="c2 leaking again oil under belt told maint they said tmrw. running slow, dont run fast";
function s8(t){const f=cl((t-L[23].t0-.3)/1.6);$('raw').textContent=RAW.slice(0,Math.round(f*RAW.length));
 const r=Q(t,L[24].t0-.1,.6);$('rep').style.opacity=r;$('rep').style.transform=`translateY(${50*(1-r)}px)`;$('raw').parentNode.style.opacity=1-.45*r;
 const y=Q(t,w(24,14),.4);$('save').style.opacity=y;$('save').style.transform=`scale(${1.15-.15*y})`}
window.render=t=>{let i=0;while(i+1<SC.length&&t>=SC[i+1][0])i++;const[a,s,x]=SC[i];for(const k of['s1','s2','s3','s4','s6','s7','s8','s9'])$(k).style.display=k==s?'block':'none';$('cur').style.display='none';
 ({s1:()=>three(t,x),s2:()=>s2(t),s3:()=>s3(t,x),s4:()=>shot(t,x),s6:()=>s6(t),s7:()=>s7(t,x),s8:()=>s8(t),s9:()=>s9(t,x)})[s]();
 const b=SC[i+1]?.[0]??1e9,o=cl((t-b+.12)/.12),n=1-cl((t-a)/.16);const q=i?Math.max(o,n):o;$(s).style.filter=q>0.01?`blur(${q*14}px)`:'';$(s).style.opacity=1-.35*q;
 document.body.style.background=isDark(s)?'#0b0d10':'#f0f3f6';caption(t,isDark(s))};
window.READY=1;
