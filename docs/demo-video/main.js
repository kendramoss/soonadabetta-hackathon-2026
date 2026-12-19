import * as THREE from 'three';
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
chunks.forEach((c,i)=>{c.b=i+1<chunks.length?Math.min(chunks[i+1].a,L[c.li].t1+.45,chunks[i+1].a-.22):L[c.li].t1+.4;if(i+1<chunks.length&&chunks[i+1].li==c.li)c.b=chunks[i+1].a;});
const END=W(31,0)-.15;
function caption(t,dark){const C=$('cap');C.innerHTML='';if(t>END)return;const c=chunks.find(c=>t>=c.a-.03&&t<c.b);if(!c)return;
 const n=c.w.filter(w=>t>=w.t-.03).length;if(!n)return;
 const lay=n=>{const ws=c.w.slice(0,n).map((w,i)=>meas(w.w,i==n-1||w.k)+(w.k?14:0));const tot=ws.reduce((a,b)=>a+b,0)+22*(n-1);let x=960-tot/2;return ws.map(v=>{const r=[x,v];x+=v+22;return r})};
 const A=lay(n),B=n>1?lay(n-1):null,age=t-c.w[n-1].t+.03,e=Q(age,0,.2);
 c.w.slice(0,n).forEach((w,i)=>{let x=A[i][0];const bx=B?(i<n-1?B[i][0]:B[n-2][0]+B[n-2][1]+22):x;x=bx+(x-bx)*e;const last=i==n-1,s=document.createElement('span');s.textContent=w.w;
  const kx=w.k?7:0;s.style.cssText=`left:${x+kx}px;top:110px;font-weight:${last||w.k?800:500};color:${last||w.k?(dark?'#fff':'#0c0f14'):(dark?'#7f8894':'#8a929d')};`+(last?`filter:blur(${(1-e)*9}px);opacity:${.25+.75*e};transform:translateY(${(1-e)*10}px)`:'');
  if(w.k){const a=Q(t-w.t,.02,.28),q=document.createElement('i'),ww=A[i][1];q.style.cssText=`left:${x-3}px;top:112px;width:${(ww+6)*a}px;height:98px;`;C.append(q);for(const[px,py]of[[x-9,106],[x-3+(ww+6)*a-7,203]]){const b=document.createElement('b');b.style.cssText=`left:${px}px;top:${py}px`;C.append(b)}}
  C.append(s)})}
// ---------- windowed screenshots. focus=[cx,cy,zoom] in image px
const IM={board:['shift-board',2512,1970],turn:['take-the-turn',2512,2580],conf:['confluence-handover',1616,2526],ask:['vicis-answer',896,2640],agent:['studio-agent',2718,2420]};
for(const k in IM){const d=document.createElement('div');d.id='w_'+k;d.style.cssText=`position:absolute;left:0;top:0;transform-origin:0 0;width:${IM[k][1]}px;height:${IM[k][2]}px`;const i=new Image();i.src=`a/${IM[k][0]}.png`;await i.decode();d.append(i);$('win').append(d)}
{const c=document.createElement('div');c.style.cssText='position:absolute;left:1760px;top:1126px;width:690px;height:600px;background:url(a/take-the-turn.png) -1760px -1336px';$('w_turn').append(c)}
const HL=[];const hl=(im,x,y,w,h,a)=>{const d=document.createElement('div');d.className='hl';d.style.cssText+=`left:${x}px;top:${y}px;height:${h}px`;$('w_'+im).append(d);HL.push({d,w,a})};
const w=W;
hl('conf',36,292,800,52,w(10,8));
hl('board',1762,630,640,124,w(14,4));
hl('board',74,1584,1580,84,w(15,3));
hl('board',1770,1500,670,78,w(16,6));
hl('turn',1764,1064,510,50,w(17,2));
hl('ask',330,258,542,100,w(19,1));
hl('ask',128,1278,690,186,w(20,3));hl('ask',128,1480,690,132,w(20,5));
hl('agent',1360,526,1300,640,w(25,2));
hl('board',98,392,344,60,w(26,3));
// shots: [start,img,focus keys, source]
const cb=[1256,985,.56];
const SH=[
 [L[9].t0-.2,'board',[[0,[1256,700,.64]],[w(9,4)-.1,[820,1640,1.02],1]],'Vicis Works on the demo site, 18 Dec 2026'],
 [L[10].t0-.15,'conf',[[0,[808,420,.98]],[w(10,4),[808,900,.98],1.1],[w(10,7)-.15,[556,330,1.4],.7]],'The saved handover page in Confluence, demo site'],
 [L[11].t0-.2,'board',[[0,cb],[w(11,1),[780,850,.95],.8],[w(12,0),[860,980,1.28],1.1],[w(13,0)-.1,[2080,760,1.12],.8],[w(14,2)-.1,[2090,720,1.62],.6],[w(15,0),[860,1640,.97],.7],[w(16,0)-.05,[2090,1330,1.35],.7]],'Vicis Works Shift Board, demo data'],
 [L[17].t0-.12,'turn',[[0,[2080,1330,1.15]],[L[17].t0+.1,[2090,1290,1.5],1.2]],'Vicis Works Shift Board, demo data'],
 [L[18].t0-.2,'ask',[[0,[470,600,1.2]],[w(19,0),[470,480,1.5],.8],[w(20,1)-.2,[470,1400,1.5],.9]],'Ask Vicis, in Rovo chat, demo data'],
 [L[21].t0-.2,'agent',[[0,[1359,680,.62]],[L[21].t0+.2,[1990,520,1.1],1]],'A separate Rovo Studio agent using the Vicis Works tools'],
 [L[25].t0-.15,'agent',[[0,[2000,820,1.1]],[L[25].t0,[2010,850,1.18],1.2]],'A separate Rovo Studio agent using the Vicis Works tools'],
 [w(25,5)-.15,'turn',[[0,[2080,1330,1.25]],[w(25,5),[2090,1290,1.5],1.2]],'Vicis Works Shift Board, demo data'],
 [L[26].t0-.2,'board',[[0,[700,800,1.0]],[L[26].t0,[480,560,1.9],1]],'The demo photos say so too'],
 [L[27].t0-.15,'board',[[0,[780,850,.95]],[L[27].t0-.1,cb.map((v,i)=>i==1?680:i==2?.62:v),1]],'Vicis Works Shift Board, demo data'],
 [w(28,2)-.05,'board',[[0,[1256,700,.6]],[w(28,2),[1256,760,.64],2.2]],'Vicis Works Shift Board, demo data'],
];
const SC=[[0,'s1'],[L[6].t0-.2,'s2'],[L[8].t0-.2,'s3'],...SH.map((s,i)=>[s[0],'s4',i]),[L[22].t0-.15,'s6'],[L[28].t0-.15,'s7'],[L[29].t0-.2,'s1',1],[W(31,0)-.15,'s3',1]].sort((a,b)=>a[0]-b[0]);
const isDark=(s)=>['s1','s3','s6'].includes(s);
window.SCENES=SC.map(s=>s[0]);window.DUR=T.dur;
// ---------- 3D machine
const R=new THREE.WebGLRenderer({canvas:$('gl'),antialias:true,preserveDrawingBuffer:true});R.shadowMap.enabled=true;R.toneMapping=THREE.ACESFilmicToneMapping;R.toneMappingExposure=1.7;
const S=new THREE.Scene();S.background=new THREE.Color('#11151b');S.fog=new THREE.Fog('#11151b',11,28);const cam=new THREE.PerspectiveCamera(32,16/9,.1,60);
const std=(c,r=.5,m=.55)=>new THREE.MeshStandardMaterial({color:c,roughness:r,metalness:m});
const add=(g,m,x,y,z,p=S)=>{const o=new THREE.Mesh(g,m);o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;p.add(o);return o};
const box=(w,h,d,m,x,y,z)=>add(new THREE.BoxGeometry(w,h,d),m,x,y,z);
const cyl=(r,l,m,x,y,z,ax='x',r2=r)=>{const o=add(new THREE.CylinderGeometry(r2,r,l,40),m,x,y,z);if(ax=='x')o.rotation.z=Math.PI/2;if(ax=='z')o.rotation.x=Math.PI/2;return o};
const fl=add(new THREE.PlaneGeometry(60,60),std('#20262e',.85,.1),0,0,0);fl.rotation.x=-Math.PI/2;const gh=new THREE.GridHelper(60,60,'#2c3540','#222a33');gh.position.y=.004;S.add(gh);
const body=std('#3d4b5c',.45,.5),dk=std('#1b2129',.6,.4),st=std('#9aa5b1',.28,.9),blu=std('#2c62b8',.45,.35);
box(7.6,.95,1.9,body,0,.55,0);box(7.7,.1,2,dk,0,1.05,0);for(let i=0;i<7;i++)box(.75,.42,.03,dk,-3.2+i*1.06,.55,.96);
// clamp unit
box(.4,1.9,1.8,blu,-3.4,2.05,0);box(.35,1.7,1.6,st,-1.9,1.98,0);box(.4,1.9,1.8,blu,-.75,2.05,0);for(const y of[1.4,2.7])for(const z of[-.65,.65])cyl(.085,2.9,st,-2.05,y,z);cyl(.28,1.2,st,-2.7,2.05,0);box(.35,.9,.9,dk,-1.12,2.0,0);
// barrel
cyl(.27,2.9,st,.95,2.05,0);const bands=[];for(let i=0;i<4;i++)bands.push(cyl(.36,.46,new THREE.MeshStandardMaterial({color:'#4a5562',roughness:.5,metalness:.4,emissive:'#ff4a12',emissiveIntensity:0}),-.1+i*.62,2.05,0));
box(1.3,1.0,1.3,body,3.0,1.6,0);cyl(.12,.5,st,2.55,2.35,0,'y');cyl(.16,.75,st,2.55,2.85,0,'y',.55);box(.55,.75,1.0,dk,2.55,2.05,0);
// beacon
cyl(.05,.9,dk,3.45,2.5,-.3,'y');const bea=cyl(.11,.24,new THREE.MeshStandardMaterial({color:'#333',emissive:'#3ccf8e',emissiveIntensity:2}),3.45,3.05,-.3,'y');
// sign
const sc=document.createElement('canvas');sc.width=1400;sc.height=520;const sg=sc.getContext('2d'),tx=new THREE.CanvasTexture(sc);tx.colorSpace=THREE.SRGBColorSpace;tx.anisotropy=8;
box(3.9,1.52,.14,dk,.2,4.0,-.4);const sign=new THREE.Mesh(new THREE.PlaneGeometry(3.72,1.38),new THREE.MeshBasicMaterial({map:tx,toneMapped:false}));sign.position.set(.2,4.0,-.32);S.add(sign);for(const x of[-1.4,1.8])cyl(.05,2.2,dk,x,2.4,-.6,'y');
// background machines
for(const z of[-6,-10])for(const x of[-9,0,9]){box(7,.95,1.9,dk,x+2,.5,z);box(.4,1.9,1.8,dk,x-1,2,z);box(2.6,1.2,1.6,dk,x+4,1.7,z);}
S.add(new THREE.HemisphereLight('#c4d6f2','#2a323d',2.1));const key=new THREE.SpotLight('#ffffff',420,40,.6,.7);key.position.set(5,10,7);key.target.position.set(0,1.5,0);key.castShadow=true;key.shadow.mapSize.set(2048,2048);key.shadow.bias=-.0004;S.add(key,key.target);
const rim=new THREE.PointLight('#5b9bff',45,18);rim.position.set(-5,4,-3);S.add(rim);const hot=new THREE.PointLight('#ff5a1f',0,5);hot.position.set(1.14,2.5,.9);S.add(hot);
const gc=document.createElement('canvas');gc.width=gc.height=128;{const g=gc.getContext('2d'),q=g.createRadialGradient(64,64,0,64,64,64);q.addColorStop(0,'rgba(255,120,50,.9)');q.addColorStop(.35,'rgba(255,80,20,.3)');q.addColorStop(1,'rgba(255,60,0,0)');g.fillStyle=q;g.fillRect(0,0,128,128)}
const glow=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(gc),blending:THREE.AdditiveBlending,depthWrite:false,transparent:true}));glow.position.set(1.14,2.05,.45);glow.scale.set(2,2,1);S.add(glow);
function drawSign(a,b,col,big){sg.fillStyle='#07090c';sg.fillRect(0,0,1400,520);sg.textAlign='left';sg.fillStyle='#8d98a6';sg.font='700 62px F';sg.fillText(a,60,105);sg.fillStyle=col;sg.font=`800 ${big}px F`;sg.fillText(b,52,150+big*.92+ (250-big)*.35);tx.needsUpdate=true}
function three(t,end){let h,c;
 if(!end){h=Q(t,w(1,1),.5);
  const temp=Math.round(K(t,[[0,[0]],[w(2,0)+.2,[1],1.2]])[0]*37+231);
  if(t<w(1,1))drawSign('MOULDER-07','RUNNING','#3ccf8e',230);
  else if(t<w(2,2))drawSign('MOULDER-07','RUNNING','#ff7a3d',230);
  else if(t<w(3,5))drawSign('LAST SHIFT · ZONE 3','OVERHEATED','#ff6a45',200);
  else if(t<L[5].t0)drawSign('SPEED LIMIT UNTIL SENSOR CHECKED',Math.round(100-20*Q(t,w(3,5),.5))+'%','#ffffff',300);
  else drawSign('WHAT THE NEW SUPERVISOR WAS TOLD',t<w(5,2)?'':'NOTHING','#7d8794',230);
  c=K(t,[[0,[6.2,3.3,11.2,.2,2.85,0]],[.1,[4.6,3.1,10.2,.2,2.85,0],2],[w(2,0)-.1,[3.3,3.3,7.2,.9,3.2,0],.9],[w(3,0),[1.2,4.0,9.4,.2,3.0,0],1.2],[L[4].t0,[-5,2.6,11.5,-.1,2.8,0],1.8],[L[5].t0,[-2.2,3.7,9,.1,3.5,0],2]]);
 }else{h=.35;drawSign(t<L[30].t0?'SPEED LIMIT':'SENSOR CHECK DUE · READ AND TICKED',t<L[30].t0?'80%':'THEY KNOW',t<L[30].t0?'#ffffff':'#3ccf8e',t<L[30].t0?300:215);
  c=K(t,[[0,[-5,3.2,11.5,.1,2.9,0]],[L[29].t0-.3,[2.2,3.9,9,.2,3.35,0],4.6]]);}
 const pul=.85+.15*Math.sin(t*5);bands.forEach((b,i)=>b.material.emissiveIntensity=i==2?h*2.4*pul:h*.02);hot.intensity=h*6*pul;glow.material.opacity=h*.75*pul;
 bea.material.emissive.set(h>.5?'#ff5a2a':'#3ccf8e');
 cam.position.set(c[0],c[1],c[2]);cam.lookAt(c[3],c[4]+.62,c[5]);R.render(S,cam)}
// ---------- scene 2
const gx=$('grid').getContext('2d');
function s2(t){const f=cl((t-w(6,3))/(w(6,9)-w(6,3)));const n=Math.round(1095*(1-Math.pow(1-f,1.6))),out=P(t,L[7].t0-.2,.5);
 gx.clearRect(0,0,1920,1080);for(let i=0;i<1095;i++){const c=i%73,r=i/73|0;gx.fillStyle=i<n?(n-i<40&&f<1?'#5b9bff':'#1f2a3a'):'#d6dce4';gx.beginPath();gx.roundRect(160+c*22,560+r*29,17,22,4);gx.fill()}
 for(const i of['grid','cnt','cnt2'])$(i).style.cssText+=`;opacity:${1-out};transform:translateY(${-60*out}px)`;
 $('cnt').textContent=n.toLocaleString('en');$('cnt2').textContent='handovers a year: 3 shifts × 365 days';
 $('hse').style.opacity=out;$('hse').style.transform=`translateY(${70*(1-out)}px) scale(${.96+.04*out+.02*cl((t-L[7].t0)/4)})`;$('mk').style.backgroundSize=100*P(t,w(7,4)+.2,1.1)+'% 44%';
 $('s2src').textContent=out>.5?'hse.gov.uk/humanfactors/topics/shift-handover.htm':'Each box is one handover'}
function s3(t,end){const a=end?W(31,0)-.1:L[8].t0-.1,x=O((t-a)/.8),y=O((t-a-.1)/.8);$('m1').setAttribute('transform',`translate(${-14*(1-x)} 0)`);$('m2').setAttribute('transform',`translate(${14*(1-y)} 0)`);$('m1').style.opacity=x;$('m2').style.opacity=y;$('m3').style.opacity=cl((t-a-.55)/.25);
 const z=1+.04*cl((t-a)/4);$('mark').style.transform=`translateY(${end?-130:0}px) scale(${(end?.8:1)*z})`;
 $('nm').style.top=(end?690:800)+'px';$('tg').style.top=(end?835:945)+'px';$('nm').style.opacity=Q(t,a+(end?.25:.6),.5);$('nm').style.transform=`translateY(${26*(1-Q(t,a+(end?.25:.6),.5))}px)`;
 $('tg').textContent=end?'Your turn, fully briefed.':'Shift handover for factory lines, inside Jira';$('tg').style.color=end?'#fff':'#a9b4c2';$('tg').style.fontSize=end?'56px':'40px';$('tg').style.opacity=end?Q(t,W(32,0),.5):Q(t,a+1,.5)}
function shot(t,i){const[a,im,ks,src]=SH[i];for(const k in IM)$('w_'+k).style.display=k==im?'block':'none';const f=K(t,ks),q=O((t-a)/.6),z=f[2];
 const d=K(t+.02,ks),v=Math.hypot((d[0]-f[0])*z,(d[1]-f[1])*z);$('w_'+im).style.transform=`translate(${800-f[0]*z}px,${376-f[1]*z}px) scale(${z})`;$('w_'+im).style.filter=v>14?`blur(${Math.min(3,(v-14)/14)/z}px)`:'';
 $('win').style.transform=`perspective(2200px) translateY(${50*(1-q)}px) rotateX(${7*(1-q)}deg) scale(${.95+.05*q})`;$('s4src').textContent=src;
 for(const h of HL){const on=t>=h.a&&t<h.a+3.2;h.d.style.display=on?'block':'none';h.d.style.width=h.w*Q(t,h.a,.4)+'px'}}
const KEYS=[['PLANT-292','Hot glue splashing past the cover on Case-sealer-1'],['PLANT-291','Guard door switch loose on Moulder-11'],['PLANT-293','Forklift nearly hit someone at door 3'],['PLANT-346','Hydraulic oil leak on walkway beside Conveyor-2'],['PLANT-294','Press-3 will not build pressure, Line 5 stopped']];
$('lst').innerHTML=KEYS.map(k=>`<div style="white-space:nowrap"><span style="color:#7d8794">☐</span> <span style="color:#8db9ff">${k[0]}</span>  ${k[1]}</div>`).join('');
function s6(t){const s="I'm taking over. Take the turn for me.",f=cl((t-L[22].t0)/(L[22].t1-L[22].t0));$('ty').textContent=s.slice(0,Math.round(f*s.length));$('ca').style.opacity=(t*2%1)<.6?1:0;$('tl').style.opacity=Q(t,L[22].t1,.2);
 const n=Q(t,w(23,3)-.03,.25);$('no').style.opacity=n;$('no').style.transform=`scale(${1.25-.25*n})`;[...$('lst').children].forEach((e,i)=>{const q=Q(t,L[24].t0+.15+i*.16,.3);e.style.opacity=q;e.style.transform=`translateX(${30*(1-q)}px)`});
 $('term').style.transform=`scale(${.96+.04*O((t-L[22].t0+.15)/.6)+.015*cl((t-L[22].t0)/5)})`}
function cur(x,y,s=1){$('cur').style.display='block';$('cur').style.transform=`translate(${x}px,${y}px) scale(${s})`}
function s7(t){const c=w(28,1)+.05,d=t>c?Math.max(0,1-(t-c)/.2):cl((t-c+.1)/.1);$('btn').style.transform=`scale(${(.9+.1*Q(t,L[28].t0-.15,.4))*(1-.05*d)})`;const p=P(t,L[28].t0-.15,.4);cur(1500-360*p,900-290*p,1.4-.15*d)}
window.render=t=>{let i=0;while(i+1<SC.length&&t>=SC[i+1][0])i++;const[a,s,x]=SC[i];for(const k of['s1','s2','s3','s4','s6','s7'])$(k).style.display=k==s?'block':'none';$('cur').style.display='none';
 ({s1:()=>three(t,x),s2:()=>s2(t),s3:()=>s3(t,x),s4:()=>shot(t,x),s6:()=>s6(t),s7:()=>s7(t)})[s]();
 const b=SC[i+1]?.[0]??1e9,o=cl((t-b+.12)/.12),n=1-cl((t-a)/.16);const q=i?Math.max(o,n):o;$(s).style.filter=q>0.01?`blur(${q*14}px)`:'';$(s).style.opacity=1-.35*q;
 document.body.style.background=isDark(s)?'#0b0d10':'#f0f3f6';caption(t,isDark(s))};
window.READY=1;
