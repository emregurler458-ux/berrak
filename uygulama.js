"use strict";
const $ = id => document.getElementById(id);
const clamp = (v,a,b) => Math.min(b,Math.max(a,v));
// Sekme arka plandayken de yavaşlamayan "nefes al" beklemesi
const chan = new MessageChannel(), waiters = [];
chan.port1.onmessage = () => waiters.shift()();
const breathe = () => new Promise(r => { waiters.push(r); chan.port2.postMessage(0); });

/* ---------- Netleştirme motoru (WebGL2) ---------- */
const VS = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0,1); }`;
const HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D t; uniform vec2 inS,outS; out vec4 o;
vec3 px(ivec2 p){ return texelFetch(t,clamp(p,ivec2(0),ivec2(inS)-1),0).rgb; }
`;
const DENOISE = HEAD + `uniform float s,sg; // sg: ölçülen kumlanma
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy); vec3 c=px(p);
  if(s<=0.){o=vec4(c,1);return;}
  float sr=.006+.05*s*s+sg*6.*s, k=.5/(sr*sr); vec3 a=vec3(0); float w=0.;
  for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){
    vec3 q=px(p+ivec2(x,y)), d=q-c;
    float g=exp(-float(x*x+y*y)*.12-dot(d,d)*k*.6); a+=q*g; w+=g; }
  o=vec4(a/w,1);
}`;
// Açılan karanlığın kumu: fotoğraf 2, 4 ve 8 kat küçültülür, kum en küçükten başlayıp her boyda kendi iriliğinde temizlenir.
// Eşik fotoğrafın kendi kumundan ölçülür (sy parlaklık, sc renk; √parlaklığa göre 5 nokta), silinen miktar ışığın o yerde kaç kat açıldığına bağlıdır.
const KUCULT = HEAD + `void main(){ ivec2 p=ivec2(gl_FragCoord.xy)*2; o=vec4((px(p)+px(p+ivec2(1,0))+px(p+ivec2(0,1))+px(p+ivec2(1,1)))*.25,1); }`;
const KUM = HEAD + `uniform sampler2D d; uniform vec2 dS; uniform float sy[5],sc[5],ust,son,s,lt,br,ct; // d: bir küçük boyun temizlenmişi ile hamının farkı (a: temizlenmiş parlaklık)
const vec3 Y=vec3(.299,.587,.114); const float HY=8.,HC=9.,HG=4.,TY=.003,TC=.001,RK=.05,SY=.1,SC=.05,GM=.2,BK=.5;
vec4 D(ivec2 p){ return ust>0.?vec4(0):texture(d,(vec2(clamp(p,ivec2(0),ivec2(inS)-1))+.5)*.5/dS); }
vec2 kum(float L){ float k=sqrt(clamp(L,0.,1.))*4.; int i=min(int(k),3); return mix(vec2(sy[i],sc[i]),vec2(sy[i+1],sc[i+1]),k-float(i)); }
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy); vec3 h=px(p); vec4 d0=D(p); vec3 c=h+d0.rgb; float cy=dot(c,Y),g0=ust>0.?cy:d0.a; vec2 n=max(kum(g0),vec2(.0012)); float cr=mix(cy,g0,GM);
  float ky=.5/(n.x*n.x*HY),kc=.5/(n.y*n.y*HC),kg=.5/(n.x*n.x*HG),wy=1e-4,wc=1e-4,ay=cy*wy; vec3 ac=(c-cy)*wc; // çevresine benzemeyen nokta kendisi kalır
  for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ if(abs(x)+abs(y)>3) continue;
    ivec2 r=p+ivec2(x,y); vec4 e=D(r); vec3 q=px(r)+e.rgb; float qy=dot(q,Y),u=qy-cr,g=ust>0.?0.:e.a-g0; vec3 z=(q-qy)-(c-cy); float f=float(x*x+y*y),m=dot(z,z)*kc;
    float a=exp(-f*SY-u*u*ky-g*g*kg-m*.35),b=exp(-f*SC-u*u*ky*.3-g*g*kg-m); ay+=qy*a; wy+=a; ac+=(q-qy)*b; wc+=b; }
  float F=ay/wy; vec3 C=ac/wc,R; float C2=dot(C,C); if(son>.5) C*=C2/(C2+n.y*n.y*RK+1e-8); R=C+F; if(son>.5){ vec3 b=vec3(n.y*.7,n.x,n.y*.7); R=max(vec3(0),R-BK*b*exp(-max(R,0.)/(b*2.))); F=dot(R,Y); } if(son<.5){ o=vec4(R-h,F); return; }
  float L=clamp(F,.001,1.),G=min(pow(max(L,.012),-lt*.95),12.),v=1.+L*(G-1.),t=clamp(L*G/v,.001,1.),P=exp(-br*.8),k=G/(v*v)*P*pow(t,P-1.)*(1.+max(ct,0.)*.9); // k: bu parlaklıkta ışık kaç kat açılıyor
  vec2 A=max(clamp(1.-vec2(TY,TC)/(n*k),0.,1.)*smoothstep(1.,1.5,k),s); float hy=dot(h,Y); o=vec4(clamp(mix(hy,F,A.x)+mix(h-hy,R-F,A.y),0.,1.),1);
}`;
const UPSCALE = HEAD + `
vec4 cr(float f){ float a=f*f,b=a*f; return .5*vec4(-b+2.*a-f,3.*b-5.*a+2.,-3.*b+4.*a+f,b-a); }
void main(){
  vec2 u=gl_FragCoord.xy/outS*inS-.5; ivec2 b=ivec2(floor(u)); vec2 f=fract(u);
  vec4 wx=cr(f.x),wy=cr(f.y); vec3 a=vec3(0),mn=vec3(1),mx=vec3(0);
  for(int y=0;y<4;y++)for(int x=0;x<4;x++){
    vec3 q=px(b+ivec2(x-1,y-1)); a+=q*wx[x]*wy[y];
    if(x>0&&x<3&&y>0&&y<3){mn=min(mn,q);mx=max(mx,q);} }
  o=vec4(clamp(a,mn-.02,mx+.02),1);
}`;
const FINISH = HEAD + `uniform float s,col,sc,sg,br,ct,sa,te,vi,lt,art,gr,rkv; uniform vec3 rk[8]; uniform vec3 lv; uniform vec4 vr; // vr: parçanın bütündeki yeri; lv: siyah, beyaz, gama
const vec3 Y=vec3(.299,.587,.114);
// Tek renk ayarı: Oklab'da çalışır (Björn Ottosson, kamu malı). Griye yakın renklere dokunmaz.
vec3 tekrenk(vec3 q){
  vec3 n=mix(q/12.92,pow((q+.055)/1.055,vec3(2.4)),step(.04045,q));
  vec3 k=pow(max(vec3(dot(n,vec3(.4122214708,.5363325363,.0514459929)),dot(n,vec3(.2119034982,.6806995451,.1073969566)),dot(n,vec3(.0883024619,.2817188376,.6299787005))),0.),vec3(1./3.));
  float L=dot(k,vec3(.2104542553,.7936177850,-.0040720468)),a=dot(k,vec3(1.9779984951,-2.4285922050,.4505937099)),b=dot(k,vec3(.0259040371,.7827717662,-.8086757660));
  float C=length(vec2(a,b)); if(C<.012) return q; float h=mod(degrees(atan(b,a))-29.+720.,360.);
  float M[9]=float[9](0.,29.,71.,113.,166.,231.,271.,310.,360.); vec3 d=vec3(0);
  for(int i=0;i<8;i++) if(h>=M[i]&&h<M[i+1]){ d=mix(rk[i],rk[i==7?0:i+1],smoothstep(.15,.85,(h-M[i])/(M[i+1]-M[i]))); }
  d*=smoothstep(.015,.06,C); float H=radians(h+29.+d.x*32.); C*=d.y>0.?1.+d.y*.9:1.+d.y; L*=1.+d.z*.24;
  a=C*cos(H); b=C*sin(H); k=vec3(L+.3963377774*a+.2158037573*b,L-.1055613458*a-.0638541728*b,L-.0894841775*a-1.2914855480*b); k=k*k*k;
  vec3 r=vec3(dot(k,vec3(4.0767416621,-3.3077115913,.2309699292)),dot(k,vec3(-1.2684380046,2.6097574011,-.3413193965)),dot(k,vec3(-.0041960863,-.7034186147,1.7076147010)));
  float g=clamp(L*L*L,0.,1.),t=1.; for(int i=0;i<3;i++){ if(r[i]>1.) t=min(t,(1.-g)/(r[i]-g)); if(r[i]<0.) t=min(t,g/(g-r[i])); } r=clamp(mix(vec3(g),r,t),0.,1.); // sığmayan renk griye doğru çekilir, tonu bozulmaz
  return mix(r*12.92,1.055*pow(r,vec3(1./2.4))-.055,step(.0031308,r));
}
float l(vec2 q){ return dot(texture(t,q/inS).rgb,Y); }
vec3 bl(vec2 q,float r){ vec3 a=vec3(0); float k=log2(max(r,1.)); for(int i=0;i<8;i++){ float g=float(i)*.7853982; a+=textureLod(t,(q+vec2(cos(g),sin(g))*r)/inS,k).rgb; } return a/8.; }
void main(){
  vec2 p=vec2(gl_FragCoord.x,outS.y-gl_FragCoord.y); vec3 c=texture(t,p/inS).rgb;
  vec2 full=outS/vr.zw,gp=p+vr.xy*full; float U=max(full.x,full.y)/1000.;
  if(art>3.5){ float k=U*15.; vec2 m=(floor(gp/k)+.5)*k-vr.xy*full; c=textureLod(t,clamp(m,vec2(0),outS-1.)/inS,log2(max(k*.6,1.))).rgb; }
  float L=dot(c,Y),mn=L,mx=L,b1=0.,b2=0.,r=max(1.,sc*.9);
  for(int i=0;i<8;i++){
    float a=float(i)*.7853982; vec2 d=vec2(cos(a),sin(a));
    float n=l(p+d*r); b1+=n; mn=min(mn,n); mx=max(mx,n); b2+=l(p+d*r*2.7); }
  b1/=8.; b2/=8.;
  float d1=L-b1,d2=L-b2;
  float g=smoothstep(.002+sg*1.6,.018+sg*5.,max(mx-mn,abs(d2)*2.));
  float D=s*g*(2.6*d1+1.1*d2),R=(mx-mn)*.45+.015,N=L+D*R/(R+abs(D)); // ek yumuşayarak sınıra yaklaşır, yoksa ten pul pul olur
  N=clamp(N,mn-.07*s,mx+.07*s);
  if(art<3.5) c+=N-L;
  if(lt>0.){ // çevresi karanlık yerleri açar, parlak yerlere dokunmaz
    float ld=max(0.,log2(max(inS.x,inS.y)/40.)),m=0.; vec2 st=exp2(ld)/inS*.5;
    for(int i=0;i<4;i++) m+=dot(textureLod(t,p/inS+st*vec2(i<2?-1.:1.,(i&1)==0?-1.:1.),ld).rgb,Y)*.25;
    float b=max(mix(L,m,.6),.012),G=min(pow(b,-lt*.95),12.); c=max(c,0.); c=c*G/(1.+c*(G-1.)); }
  vec3 e=pow(clamp((c-lv.x)/(lv.y-lv.x),0.,1.),vec3(lv.z));
  float E=dot(e,Y); e=mix(vec3(E),e,1.16);
  vec3 q=pow(clamp(mix(c,e,col),0.,1.),vec3(exp(-br*.8)));
  q=(q-.5)*(1.+ct*(ct>0.?.9:.6))+.5;
  q*=vec3(1.+.18*te,1.+.02*te,1.-.18*te);
  q=mix(vec3(dot(q,Y)),q,1.+sa);
  if(rkv>0.) q=tekrenk(clamp(q,0.,1.));
  q*=1.-vi*smoothstep(.3,.85,length(p/outS*vr.zw+vr.xy-.5)*1.2);
  if(art>.5&&art<3.5){ q=clamp(q,0.,1.); vec3 s1=texture(t,p/inS).rgb; float I=dot(s1,Y);
    if(art<1.5){ float B=dot(bl(p,U*7.),Y),b0=dot(bl(p,U*1.6),Y),v=clamp((b0*.6+I*.4+.02)/(B+.02),0.,1.); v=pow(v,3.6);
      float h=dot(q,Y),n=fract(sin(dot(floor(gp/max(1.,U*1.1)),vec2(12.9898,78.233)))*43758.5453); v*=mix(1.,.62+.38*smoothstep(0.,.62,h+(n-.5)*.22),.9); q=vec3(.985,.98,.965)*clamp(v*(.96+.08*n),0.,1.)+vec3(.03,.03,.035)*(1.-v); }
    else if(art<2.5){ vec3 m=bl(p,U*2.2); float M=dot(m,Y),h=dot(q,Y); vec3 z=q*(M+.02)/(I+.02); float z0=dot(z,Y),lv5=z0*6.,f=(floor(lv5)+smoothstep(.35,.65,fract(lv5)))/6.; z*=(f+.03)/(z0+.03); z=mix(vec3(dot(z,Y)),z,1.35);
      float e1=clamp((dot(bl(p,U*.9),Y)+.02)/(dot(bl(p,U*4.),Y)+.02),0.,1.); q=clamp(z,0.,1.)*smoothstep(.74,.9,e1); }
    else{ float k=U*6.5; vec2 g=mat2(.7071,-.7071,.7071,.7071)*gp/k,ce=floor(g)+.5; vec2 m=mat2(.7071,.7071,-.7071,.7071)*ce*k-vr.xy*full; float h=dot(textureLod(t,clamp(m,vec2(0),outS-1.)/inS,log2(max(k*.7,1.))).rgb,Y),rr=sqrt(1.-pow(clamp(h,0.,1.),.85))*.78,aa=.9/k; q=mix(vec3(.13,.12,.12),vec3(.955,.93,.87),smoothstep(rr-aa,rr+aa,length(g-ce))); } }
  if(gr>0.){ vec2 k=floor(gp/max(1.,U*.9)); float n=fract(sin(dot(k,vec2(12.9898,78.233)))*43758.5453)+fract(sin(dot(k,vec2(39.346,11.135)))*24634.6345)-1.; q+=n*gr*.16*(1.-.6*abs(2.*dot(q,Y)-1.)); }
  o=vec4(clamp(q,0.,1.),1);
}`;

const MESGUL="Ekran kartı şu an meşgul. Diğer uygulamaları kapatıp yeniden dene.";
class Engine{
  constructor(){
    this.canvas=document.createElement("canvas");
    const gl=this.gl=this.canvas.getContext("webgl2",{alpha:false,antialias:false,preserveDrawingBuffer:true});
    if(!gl) throw new Error("Tarayıcın ekran kartı hızlandırmasını (WebGL2) desteklemiyor. Chrome veya Edge ile dene.");
    this.max=gl.getParameter(gl.MAX_TEXTURE_SIZE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    this.p={d:this.prog(DENOISE),u:this.prog(UPSCALE),f:this.prog(FINISH.replace("lt,art,gr,rkv; uniform vec3 rk[8];","lt; const float art=0.,gr=0.;").replace(/\/\/ Tek renk[\s\S]*?\n}\n/,"").replace(/ *if\(rkv.*\n/,""))};
    gl.bindVertexArray(gl.createVertexArray());
    this.src=this.tex(); this.a=this.target(); this.b=this.target();
  }
  // hazirla: derlemeyi başlatır, sonucunu beklemez; ilk kullanan bekler
  prog(fs,hazirla){
    const gl=this.gl,Z=this.hz||=new Map(); let q=Z.get(fs);
    if(!q){ q={p:gl.createProgram(),h:[]}; for(const [k,s] of [[gl.VERTEX_SHADER,VS],[gl.FRAGMENT_SHADER,fs]]){ const h=gl.createShader(k); gl.shaderSource(h,s); gl.compileShader(h); gl.attachShader(q.p,h); q.h.push(h); } gl.linkProgram(q.p); Z.set(fs,q); }
    if(hazirla) return; Z.delete(fs); const p=q.p;
    for(const h of q.h) if(!gl.getShaderParameter(h,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)||MESGUL);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)||MESGUL);
    const cache={}; return {p,u:n=>n in cache?cache[n]:cache[n]=gl.getUniformLocation(p,n)};
  }
  tex(){
    const gl=this.gl,t=gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,t);
    for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,k,gl.LINEAR);
    for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
    return t;
  }
  target(){ return {t:this.tex(),fb:this.gl.createFramebuffer(),w:0,h:0}; }
  size(T,w,h,b=0){ // b: renk derinliği. 0: 8, 1: 10, 2: 16 bit
    if(T.w===w&&T.h===h&&T.b===b) return; const gl=this.gl; T.b=b;
    gl.bindTexture(gl.TEXTURE_2D,T.t);
    gl.texImage2D(gl.TEXTURE_2D,0,[gl.RGBA8,gl.RGB10_A2,gl.RGBA16F][b],w,h,0,gl.RGBA,[gl.UNSIGNED_BYTE,gl.UNSIGNED_INT_2_10_10_10_REV,gl.HALF_FLOAT][b],null);
    gl.bindFramebuffer(gl.FRAMEBUFFER,T.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,T.t,0);
    T.w=w;T.h=h;
  }
  passes(source,w,h,W,H,set,levels){
    const gl=this.gl;
    if(this.canvas.width!==W||this.canvas.height!==H){this.canvas.width=W;this.canvas.height=H;}
    if(gl.isContextLost()) throw new Error(MESGUL);
    if(gl.drawingBufferWidth!==W||gl.drawingBufferHeight!==H) throw new Error("Bu boyut cihazına ağır geldi. Büyütmeyi düşür.");
    gl.bindTexture(gl.TEXTURE_2D,this.src);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
    const kum=levels.kum&&this.kumlu(w,h),sg=levels[3]; this.size(this.a,w,h,kum?1:0);
    const up=W!==w||H!==h; if(up) this.size(this.b,W,H); else this.size(this.b,1,1);
    const L=kum?this.kumsuz(w,h,set,levels.kum):[{p:this.p.d,i:this.src,fb:this.a.fb,iw:w,ih:h,w,h,u:{s:Math.max(set.noise,levels.temiz?0:(set.lt||0)*.6),sg}}];
    if(up) L.push({p:this.p.u,i:this.a.t,fb:this.b.fb,iw:w,ih:h,w:W,h:H,u:{}});
    const fx=set.art||set.gr||set.rk; if(fx) this.p.x||=this.prog(FINISH); // efekt yoksa hafif sürüm çalışır
    L.push({p:fx?this.p.x:this.p.f,i:up?this.b.t:this.a.t,fb:null,iw:W,ih:H,w:W,h:H,u:{s:set.sharp,col:set.color,sc:W/w,sg:kum?Math.max(sg,levels.kum[0].sy[1]*.5):sg,br:set.br,ct:set.ct,sa:set.sa,te:set.te,vi:set.vi,lt:set.lt||0,art:set.art||0,gr:set.gr||0,...(fx?{rkv:set.rk?1:0}:{})},rk:set.rk,mip:set.lt>0||set.art>0,lv:levels.slice(0,3),vr:set.vr||[0,0,1,1]});
    return L;
  }
  // Kum temizliğinin küçük boyları 16 bit ister; veremeyen ekran kartında eski temizlik çalışır
  kumlu(w,h){ const gl=this.gl; this.p16??=!!(gl.getExtension("EXT_color_buffer_float")||gl.getExtension("EXT_color_buffer_half_float")); if(!this.p16||Math.min(w,h)<32) return false;
    this.p.k||=this.prog(KUCULT); this.p.n||=this.prog(KUM); return true; }
  kumsuz(w,h,set,kum){
    const T=this.boy||=[1,2,3].map(()=>[this.target(),this.target()]),B=[[w,h]],L=[]; for(let i=0;i<3;i++) B.push(B[i].map(v=>Math.ceil(v/2)));
    for(let i=1;i<4;i++){ const [a,b]=B[i]; for(const t of T[i-1]) this.size(t,a,b,2); L.push({p:this.p.k,i:i>1?T[i-2][0].t:this.src,fb:T[i-1][0].fb,iw:B[i-1][0],ih:B[i-1][1],w:a,h:b,u:{}}); }
    for(let i=3;i>=0;i--){ const [a,b]=B[i]; L.push({p:this.p.n,i:i?T[i-1][0].t:this.src,i2:i<3?T[i][1]:T[0][1],fb:i?T[i-1][1].fb:this.a.fb,iw:a,ih:b,w:a,h:b,vec:kum[i],u:{ust:i===3?1:0,son:i?0:1,s:Math.min(1,set.noise),lt:set.lt||0,br:set.br,ct:set.ct}}); }
    return L; }
  bind(q){
    const gl=this.gl; gl.useProgram(q.p.p); gl.bindFramebuffer(gl.FRAMEBUFFER,q.fb); gl.viewport(0,0,q.w,q.h);
    if(q.i2){ gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D,q.i2.t); gl.uniform1i(q.p.u("d"),1); gl.activeTexture(gl.TEXTURE0); gl.uniform2f(q.p.u("dS"),q.i2.w,q.i2.h); for(const k in q.vec) gl.uniform1fv(q.p.u(k),q.vec[k]); }
    gl.bindTexture(gl.TEXTURE_2D,q.i); if(q.mip&&!q.made){ gl.generateMipmap(gl.TEXTURE_2D); q.made=true; }
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,q.mip?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);
    gl.uniform2f(q.p.u("inS"),q.iw,q.ih); gl.uniform2f(q.p.u("outS"),q.w,q.h);
    for(const k in q.u) gl.uniform1f(q.p.u(k),q.u[k]);
    if(q.rk) gl.uniform3fv(q.p.u("rk"),q.rk);
    if(q.lv){ gl.uniform3fv(q.p.u("lv"),q.lv); gl.uniform4fv(q.p.u("vr"),q.vr); }
  }
  check(){
    const gl=this.gl;
    if(gl.isContextLost()) throw new Error(MESGUL);
    const e=gl.getError(); if(e) throw new Error("Görüntü işlenemedi (kod "+e+"). Daha düşük bir büyütme dene.");
  }
  // Fotoğraf: parça parça çizer, ekran donmaz
  async still(source,w,h,W,H,set,levels,onStep){
    const gl=this.gl,L=this.passes(source,w,h,W,H,set,levels),T=touch&&W*H>2.5e6?512:1024;
    const total=L.reduce((n,q)=>n+Math.ceil(q.w/T)*Math.ceil(q.h/T),0); let done=0;
    gl.enable(gl.SCISSOR_TEST);
    try{
      for(const q of L) for(let y=0;y<q.h;y+=T) for(let x=0;x<q.w;x+=T){
        this.bind(q); gl.scissor(x,y,T,T); gl.drawArrays(gl.TRIANGLES,0,3); gl.finish();
        onStep(++done/total); await breathe();
      }
    } finally { gl.disable(gl.SCISSOR_TEST); }
    this.check();
  }
  frame(source,w,h,W,H,set,levels){
    for(const q of this.passes(source,w,h,W,H,set,levels)){this.bind(q);this.gl.drawArrays(this.gl.TRIANGLES,0,3);}
  }
}
let engine=null;
function getEngine(){ if(!engine||engine.gl.isContextLost()) engine=new Engine(); return engine; }
// Ekran kartı bağlantısı başka uygulamalar yüzünden kopabilir; art arda üç kez, her seferinde daha uzun bekleyip yeniden dener
const koptu=()=>!!engine?.gl.isContextLost(), MOLA=[300,900,2200];

// Işık dağılımından yumuşak bir otomatik ton ayarı çıkarır
function measure(source,w,h){
  const k=Math.min(1,256/Math.max(w,h)),c=document.createElement("canvas");
  c.width=Math.max(1,w*k|0); c.height=Math.max(1,h*k|0);
  const x=c.getContext("2d",{willReadFrequently:true}); x.drawImage(source,0,0,c.width,c.height);
  const d=x.getImageData(0,0,c.width,c.height).data,H=new Uint32Array(256),n=d.length/4;
  for(let i=0;i<d.length;i+=4) H[(d[i]*.299+d[i+1]*.587+d[i+2]*.114)|0]++;
  const at=q=>{let s=0;for(let i=0;i<256;i++){s+=H[i];if(s>=n*q)return i/255}return 1};
  const lo=Math.min(at(.004),.12),hi=Math.max(at(.996),.8);
  const mid=clamp((at(.5)-lo)/(hi-lo),.05,.95);
  return [lo,hi,clamp(Math.log(.46)/Math.log(mid),.78,1.12),grain(source,w,h)];
}

// Kumlanma düzeyi: orta bölgedeki Laplace artıklarının ortancası (0..1 ölçeğinde standart sapma)
function grain(source,w,h){
  const W=Math.min(512,w),H=Math.min(512,h); if(W<8||H<8) return 0;
  const c=document.createElement("canvas"); c.width=W; c.height=H;
  const x=c.getContext("2d",{willReadFrequently:true}); x.drawImage(source,(W-w)/2,(H-h)/2,w,h);
  const d=x.getImageData(0,0,W,H).data,L=new Float32Array(W*H),hist=new Uint32Array(2048); let n=0;
  for(let i=0;i<L.length;i++) L[i]=d[i*4]*.299+d[i*4+1]*.587+d[i*4+2]*.114;
  for(let y=1;y<H-1;y++) for(let i=y*W+1,e=i+W-2;i<e;i++){
    const r=Math.abs(4*L[i]-2*(L[i-1]+L[i+1]+L[i-W]+L[i+W])+L[i-W-1]+L[i-W+1]+L[i+W-1]+L[i+W+1]);
    hist[Math.min(2047,r*2|0)]++; n++; }
  let k=0,m=0; while((k+=hist[m])<n/2) m++;
  return Math.min(.08,m/2/(.6745*6)/255);
}

// Kumun ayrıntılı ölçüsü: her boyda (1, 1/2, 1/4, 1/8) ve 5 parlaklıkta parlaklık ve renk sapması. Dokulu yer kum sanılmasın diye en düz parçalara bakılır.
function kumOlc(source,w,h){
  const N=128,n=3,[c,x]=(()=>{ const c=document.createElement("canvas"); c.width=c.height=N*n; return [c,c.getContext("2d",{willReadFrequently:source instanceof ImageBitmap})]; })(); if(Math.min(w,h)<N) return null; // ekran kartındaki tuvalden yalnız parçalar geri okunur
  for(let j=0;j<n;j++) for(let i=0;i<n;i++) x.drawImage(source,Math.round((w-N)*(i+.5)/n),Math.round((h-N)*(j+.5)/n),N,N,i*N,j*N,N,N);
  let S=N; const d=x.getImageData(0,0,N*n,N*n).data,P=[]; for(let t=0;t<n*n;t++){ const q=[0,1,2].map(()=>new Float32Array(N*N)); for(let y=0,k=0;y<N;y++) for(let i=((t/n|0)*N+y)*N*n*4+t%n*N*4,e=i+N*4;i<e;i+=4,k++){ const Y=d[i]*.299+d[i+1]*.587+d[i+2]*.114; q[0][k]=Y; q[1][k]=(d[i]-Y); q[2][k]=(d[i+2]-Y); } P.push(q); }
  const out=[]; for(let l=0;l<3;l++){
    const by=[[],[],[],[],[]],bc=[[],[],[],[],[]];
    for(const q of P) for(let b=0;b+8<=S;b+=8) for(let a=0;a+8<=S;a+=8){ let m=0; const s=[0,0,0]; for(let y=Math.max(1,b);y<Math.min(S-1,b+8);y++) for(let i=y*S+Math.max(1,a),e=y*S+Math.min(S-1,a+8);i<e;i++){ m+=q[0][i];
          for(let j=0;j<3;j++){ const L=q[j]; s[j]+=Math.abs(4*L[i]-2*(L[i-1]+L[i+1]+L[i-S]+L[i+S])+L[i-S-1]+L[i-S+1]+L[i+S-1]+L[i+S+1]); } }
        const k=(Math.min(S-1,b+8)-Math.max(1,b))*(Math.min(S-1,a+8)-Math.max(1,a)); m/=k; if(m<1.5||m>250) continue; const z=Math.round(Math.sqrt(m/255)*4),f=1.2533/6/k/255; by[z].push(s[0]*f); bc[z].push(Math.sqrt((s[1]*s[1]+s[2]*s[2]))*f); }
    const orta=L=>{ const v=L.map(b=>{ if(b.length<5) return null; b.sort((p,q)=>p-q); const a=b[b.length*.1|0]; return a*1.2*clamp((a/(b[b.length>>1]+1e-9)-.2)/.25,0,1); }); for(let i=3;i>=0;i--) if(v[i]!=null&&v[i+1]!=null) v[i]=Math.min(v[i],v[i+1]*2+.0027); /* kum her parlaklıkta yakındır, yalnız karanlıkta çıkan yüksek değer dokudur */ for(let i=0;i<5;i++) if(v[i]==null){ let e=null; for(let r=1;r<5&&e==null;r++) e=v[i-r]??v[i+r]; v[i]=e??0; } return v; }; // boş kalan parlaklık en yakınınkini alır
    out.push({sy:orta(by),sc:orta(bc)});
    S/=2; for(const q of P) for(let j=0;j<3;j++){ const a=q[j],b=new Float32Array(S*S); for(let y=0;y<S;y++) for(let i=0;i<S;i++){ const k=(y*2*S+i)*2; b[y*S+i]=(a[k]+a[k+1]+a[k+S*2]+a[k+S*2+1])/4; } q[j]=b; } }
  for(const l of [1,0]) for(const k of ["sy","sc"]) out[l][k]=out[l][k].map((v,i)=>Math.max(v,out[l+1][k][i]*1.6)); // telefon kumu kendi yumuşatınca lekeye döner: ince boyda az ölçülür, iri boydan anlaşılır
  const T=l=>l.reduce((a,b)=>a+b,0),r=T(out[0].sc)/(T(out[0].sy)+1e-9),g=r<.03?1:clamp((r-.17)/.1,0,1); for(const o of out) o.sy=o.sy.map(v=>v*g); // kum renkte de oynar (oran .28 üstü), yaprak ve kumaş dokusu yalnız parlaklıkta; siyah beyazda oran bakılmaz
  out.push({sy:out[2].sy.map(v=>v*.55),sc:out[2].sc.map(v=>v*.55)}); return out;
}
// Işık açılıyorsa kumu ölçer; açılınca görünecek kum yoksa fotoğrafa hiç dokunulmaz
function kumBak(S,w,h,set,lv){
  if(!(set.lt>0||set.br>.02)) return lv; const k=lv.olcu===undefined?lv.olcu=kumOlc(S,w,h):lv.olcu,o=[...lv]; if(!k) return o;
  const kat=L=>{ const T=L=>{ const G=Math.min(Math.max(L,.012)**(-(set.lt||0)*.95),12); return (L*G/(1+L*(G-1)))**Math.exp(-set.br*.8); }; return (T(L*1.05+.004)-T(L))/(L*.05+.004); };
  if([0,1,2,3,4].some(i=>k[0].sy[i]*kat((i/4)**2+.004)>.006||k[0].sc[i]*kat((i/4)**2+.004)>.004||k[2].sc[i]*kat((i/4)**2+.004)>.003)) o.kum=k; else o.temiz=true; return o;
}

/* ---------- Dosyalar ---------- */
// Açılmış son fotoğraf bellekte durur, her ayarda dosyayı yeniden çözmek gerekmez
let open1={}; const hold=(it,bmp,base)=>{ if(open1.bmp&&open1.bmp!==bmp) open1.bmp.close(); open1={it,bmp,base}; };
// Ayarlar küçük ön izlemede hemen görünür. Tam boy sonuç arka planda ya da Kaydet'e basınca hazırlanır.
const settled=it=>!it.video&&!!it.still&&it.wipe.every((_,n)=>it.wipes.has(wipeKey(it,n)))&&(!it.set.ai||aiCache.key===aiKey(it))&&(it.set.face!=="sharp"||it.scene?.pkey===spot(it)+JSON.stringify(it.mark));
const quiet=it=>!!(it.pv||it.cmp)&&!it.rush&&(it.state==="wait"||it.state==="run")&&settled(it);
function full(it){
  if(it.video) return it.out&&!it.dirty?Promise.resolve(it):Promise.reject(new Error("Önce İşle düğmesine dokun."));
  if(it.out&&!it.dirty&&it.state==="done") return Promise.resolve(it);
  return new Promise((ok,no)=>{ (it.wait1||=[]).push([ok,no]); it.rush=true; if(it.state!=="run"){ clearTimeout(it.timer); enqueue(it); } else render(it); });
}
const settle1=(it,e)=>{ const l=it.wait1||[]; it.wait1=[]; it.rush=false; for(const [ok,no] of l) e?no(e):ok(it); };
const items=[]; let cur=null, chain=YUKLU, soyNo=0; // soy: aynı fotoğraftan çıkan kopyalar aynı soyu taşır
const LOOK={br:0,ct:0,sa:0,te:0,vi:0,lt:0};
const START={sharp:0,noise:0,color:0,scale:1,fmt:"auto",q:.95,ai:false,aik:.85,eye:0,face:"none",bg:"none",bgc:"#ffffff",clr:0,kb:0,stab:false,leke:0,par:0,skin:0,teeth:0,gl:0,lip:0,lipc:"#b5283c",red:false,art:0,gr:0,mb:0,rk:0,...LOOK},defaults={...START};
const PRESETS={"Yok":{},"Canlı":{ct:.2,sa:.35},"Sıcak":{te:.45,sa:.1,br:.05},"Soğuk":{te:-.45,ct:.1},
  "Siyah beyaz":{sa:-1,ct:.25},"Eski film":{sa:-.35,te:.4,ct:-.2,vi:.5},"Sinema":{ct:.3,sa:-.15,te:-.12,vi:.4},"Yumuşak":{ct:-.25,br:.15,sa:-.1},"Gece":{br:.5,ct:.1,sa:.1}};
const newText=()=>({t:"",size:.08,pos:"bottom",col:"#ffffff"});
const touch=matchMedia("(pointer:coarse)").matches;
const PHOTO_MAX=touch?12.6e6:32e6, VIDEO_SIDE=1920;
const isVideo=f=>f.type.startsWith("video/")||/\.(mp4|mov|webm|m4v|mkv|avi)$/i.test(f.name);
const isPhoto=f=>f.type.startsWith("image/")||/\.(jpe?g|png|webp|bmp|gif|avif|hei[cf])$/i.test(f.name)||(!f.type&&!/\.\w+$/.test(f.name));

const KALAN=["ikirenk","minyatur","polaroid","dijital","pus","ayna","vesika","urun","onar"]; // sonuçtan sonra da açık kalan araçlar
function kokten(){ const i=cur,t=tool; if(i?.koken&&i.alet===t&&items.includes(i.koken)&&!degisti(i)&&plain(i.geo)){ select(i.koken); tool=t; toolView(); } }
let opening=YUKLU;
function addFiles(list,set,more){
  const files=[...list].filter(f=>isVideo(f)||isPhoto(f));
  if(!files.length){ if(list.length) alert("Yalnızca fotoğraf ve video dosyaları açılabilir."); return; }
  const {isci=more?.sonuc&&jobbing?job.it:null,...ek}=more||{},stu=!!document.querySelector(".studio"),gizli=isci&&(cur!==isci||$("work").hidden||!!crop||!!brushing)||!!isci&&(stu||!!document.querySelector("dialog[open]")); // kişi başka yere geçtiyse sonuç onu yerinden almaz
  const first=files.map(f=>{
    const it={ornek:!!(more?.made&&!more.sid&&(isci||cur)?.ornek),file:f,video:isVideo(f),url:URL.createObjectURL(f),set:{...defaults,...set},geo:newGeo(),text:newText(),deco:{frame:"none",st:[]},mark:{kind:"pixel",s:[]},wipe:[],wipes:new Map(),speed:1,mute:false,state:"wait",p:0,ver:0,soy:isci?.soy&&!ek.toplu?isci.soy:YBEN+"-"+soyNo++,giz:isci?jobbing&&job.it===isci?job.giz:gizIz(isci):"",...ek};
    it.hist=[snap(it)]; it.hi=0; if(it.sid) it.kayit=it.hist[0]; items.push(it); yarimSor(); return it;
  })[0];
  if(!gizli){ const ilk=$("work").hidden; $("home").hidden=true; $("work").hidden=false; scrollTo(0,0); if(ilk) odak(document.querySelector("[name=tab]:checked")); }
  for(const it of items) if(it.state==="wait"&&!it.queued){ it.queued=true; if(it.video) opening=opening.then(()=>openVideo(it)); else enqueue(it); }
  if(gizli){ grid(); strip(); if(stu) toast("Sonuç hazır. Stüdyo'dan çıkınca fotoğrafların arasında bulursun."); else toast(first.tip||"Sonuç hazır.","Aç",()=>{ document.querySelectorAll("dialog[open]").forEach(d=>d.close()); $("home").hidden=true; $("work").hidden=false; select(first); }); } else { const t=more?.sonuc&&isci&&KALAN.includes(tool)&&job.arac===tool&&!first.video?tool:null; select(first); if(t){ first.koken=isci; first.alet=tool=t; toolView(); } }
  return first;
}

// Düzenleme: r = 90° sağa dönüş sayısı, f = yatay çevirme, a = ince eğim (derece), x/y/w/h = dönmüş görüntüde kırpma oranı
const newGeo=()=>({r:0,f:0,a:0,x:0,y:0,w:1,h:1});
const plain=g=>!g.r&&!g.f&&!g.a&&g.w===1&&g.h===1;
// Kadraj değişince çıkartmalar fotoğraftaki yerini korur, yoksa yüzü kapatan çıkartma yüzden kayar
function kadraj(it,g){ const e=it.geo,l=it.deco.st; it.geo=g; if(!l.length||!it.w) return; const a=matrix(it.w,it.h,e),b=matrix(it.w,it.h,g),t=a.m.inverse(),k=Math.min(a.W,a.H)/a.z*b.z/Math.min(b.W,b.H);
  for(const q of l){ const n=b.m.transformPoint(t.transformPoint(new DOMPoint(q.x*a.W,q.y*a.H))); q.x=+(n.x/b.W).toFixed(5); q.y=+(n.y/b.H).toFixed(5); q.s=+(q.s*k).toFixed(5); } }
function dims(it,g=it.geo){ const s=g.r%2; return [Math.max(1,Math.round((s?it.h:it.w)*g.w)),Math.max(1,Math.round((s?it.w:it.h)*g.h))]; }
function matrix(w,h,g,k=1){
  const s=g.r%2,OW=s?h:w,OH=s?w:h,W=Math.max(1,Math.round(OW*g.w*k)),H=Math.max(1,Math.round(OH*g.h*k));
  // Tam piksele oturt, yoksa kırpma görüntüyü yumuşatır
  const X=clamp(Math.round(g.x*OW*k),0,Math.max(0,Math.round(OW*k)-W)),Y=clamp(Math.round(g.y*OH*k),0,Math.max(0,Math.round(OH*k)-H));
  const t=Math.abs(g.a)*Math.PI/180,z=Math.cos(t)+Math.sin(t)*Math.max(OW/OH,OH/OW); // eğimde boş köşe kalmasın
  const m=new DOMMatrix([k,0,0,k,-X,-Y]).translateSelf(OW/2,OH/2).scaleSelf(z,z).rotateSelf(g.r*90+g.a).scaleSelf(g.f?-1:1,1);
  return {m,W,H,z};
}
function place(src,w,h,g,c=document.createElement("canvas"),k=1){
  const {m,W,H}=matrix(w,h,g,k); if(c.width!==W||c.height!==H){c.width=W;c.height=H}
  const x=c.getContext("2d"); x.imageSmoothingQuality="high"; x.setTransform(m); x.drawImage(src,-w/2,-h/2,w,h); return c;
}
// Boyanan yerleri mozaikler veya bulanıklaştırır. Çizgiler özgün görüntünün oranlarıyla saklanır, kırpma ve döndürmeyi izler.
function censor(src,w,h,mark,b={}){
  if(!mark.s.length) return src;
  const M=Math.max(w,h);
  if(!b.out){
    for(const n of ["out","tmp","mask","small"]) b[n]=document.createElement("canvas");
    for(const n of ["out","tmp","mask"]){b[n].width=w;b[n].height=h}
    b.small.width=Math.max(1,Math.round(w/M*44)); b.small.height=Math.max(1,Math.round(h/M*44));
    const x=b.mask.getContext("2d"); x.lineCap=x.lineJoin="round";
    for(const q of mark.s){ x.lineWidth=q.r*2*M; x.beginPath(); x.moveTo(q.p[0][0]*w,q.p[0][1]*h); for(const p of q.p) x.lineTo(p[0]*w,p[1]*h); x.stroke(); }
  }
  const o=b.out.getContext("2d"),t=b.tmp.getContext("2d"),l=b.small.getContext("2d");
  o.drawImage(src,0,0,w,h); l.imageSmoothingQuality="high"; l.drawImage(src,0,0,b.small.width,b.small.height);
  t.globalCompositeOperation="copy"; t.imageSmoothingEnabled=mark.kind==="blur"; t.drawImage(b.small,0,0,w,h);
  t.globalCompositeOperation="destination-in"; t.drawImage(b.mask,0,0); o.drawImage(b.tmp,0,0); return b.out;
}
function outSize(it,limitPx,side){
  const [w,h]=dims(it);
  const k=Math.min(it.set.scale,Math.max(1,Math.sqrt(limitPx/(w*h))),side/Math.max(w,h));
  return [Math.max(1,Math.round(w*k)),Math.max(1,Math.round(h*k))];
}

// Sonucun üstüne yazıyı basar
const EMOJI='"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
const decoOf=it=>JSON.parse(JSON.stringify({...it.text,frame:it.deco.frame,st:it.deco.st,wm:it.deco.wm||"",zy:it.zy}));
const hasDeco=d=>!!(d.t.trim()||d.st.length||d.frame!=="none"||(d.wm||"").trim()||d.zy?.some(q=>q.t.trim()));
function drawFrame(x,W,H,f){
  if(f==="none") return; const m=Math.min(W,H),e=m*.045;
  x.fillStyle=x.strokeStyle=f==="black"?"#111":"#fff";
  if(f==="line"){ x.lineWidth=Math.max(1,m*.006); x.strokeRect(e,e,W-2*e,H-2*e); return; }
  const b=f==="polaroid"?m*.17:e; x.beginPath(); x.rect(0,0,W,H);
  if(f==="round") x.roundRect(e*.5,e*.5,W-e,H-e,m*.08); else x.rect(e,e,W-2*e,H-e-b);
  x.fill("evenodd");
}
function stamp(src,W,H,tx,c=document.createElement("canvas"),an=0){ // an: karenin videodaki saniyesi, zamanlı yazılar buna bakar
  if(c.width!==W||c.height!==H){c.width=W;c.height=H}
  const x=c.getContext("2d"); x.drawImage(src,0,0,W,H);
  if((tx.wm||"").trim()) AracFoto.watermark(x,W,H,tx.wm.trim()); drawFrame(x,W,H,tx.frame); x.textAlign="center"; x.textBaseline="middle"; x.fillStyle="#000";
  for(const q of tx.st){ x.font=`${q.s*Math.min(W,H)}px ${EMOJI}`; x.fillText(q.e,q.x*W,q.y*H); }
  const t=tx.t.trim(); if(!t){ if(tx.zy) AracVideo2.yazilar(x,W,H,tx.zy,an); return c; }
  let px=tx.size*Math.min(W,H),lines; for(;;px*=.92){ lines=[]; x.font=`700 ${px}px Bahnschrift,"Segoe UI",system-ui,sans-serif`; // sığmayan uzun yazı küçülür, kesilmez
    let l=""; for(const w of t.split(/\s+/)){ const n=l?l+" "+w:w; if(l&&x.measureText(n).width>W*.9){lines.push(l);l=w}else l=n } lines.push(l);
    if(px<7||(lines.length*px*1.18<=H-Math.min(W,H)*.1&&lines.every(q=>x.measureText(q).width<=W*.94))) break; }
  const lh=px*1.18,all=lh*lines.length,pad=Math.min(W,H)*.05;
  let y=(tx.pos==="top"?pad:tx.pos==="mid"?(H-all)/2:H-pad-all)+lh/2;
  x.textAlign="center"; x.textBaseline="middle"; x.lineJoin="round"; x.lineWidth=px*.12;
  x.strokeStyle=tx.col==="#111111"?"rgba(255,255,255,.75)":"rgba(0,0,0,.6)"; x.fillStyle=tx.col;
  for(const q of lines){ x.strokeText(q,W/2,y,W*.94); x.fillText(q,W/2,y,W*.94); y+=lh; } if(tx.zy) AracVideo2.yazilar(x,W,H,tx.zy,an,{pos:tx.pos,h:all});
  return c;
}
// Nesne silme: birlikte boyanan çizgiler tek bir yama üretir. Yamalar saklanır, ayar değişince yeniden hesaplanmaz.
const ringed=(P,R)=>{ const X=P.map(q=>q[0]),Y=P.map(q=>q[1]); return P.length>8&&Math.hypot(P[0][0]-P.at(-1)[0],P[0][1]-P.at(-1)[1])<Math.max(2.5*R,.2*Math.max(Math.max(...X)-Math.min(...X),Math.max(...Y)-Math.min(...Y))); }; // çevresi çizilen yer
const wipeKey=(it,i)=>JSON.stringify(it.wipe.slice(0,i+1));
function wiped(it,src,w,h){ // hazır yamaları görüntüye uygular
  if(!it.wipe.length||!it.wipes.has(wipeKey(it,0))) return src; const [c,x]=newCanvas(w,h); x.drawImage(src,0,0,w,h);
  for(let i=0;i<it.wipe.length;i++){ const q=it.wipes.get(wipeKey(it,i)); if(!q) break; x.drawImage(q.c,q.x*w,q.y*h,q.w*w,q.h*h); } return c;
}
const SILME_GENIS=230; // modelin 512'lik karesinde bundan geniş silmede dolgu büyütülür ve yumuşar, dokusu fotoğraftan gelir (doku.js); küçükte modelin sonucu olduğu gibi kalır
async function dokula(c,x,y,w,h,kaba,hole,soft){ // yamayı fotoğrafın tam boyunda verir; veremezse null
  try{ const X=Math.round(x),Y=Math.round(y),W=Math.min(c.width-X,Math.round(w)),H=Math.min(c.height-Y,Math.round(h)),[k,kx]=newCanvas(W,H); kx.drawImage(c,X,Y,W,H,0,0,W,H); /* JPG tuval değil resim olarak gelir */ const d=kx.getImageData(0,0,W,H).data; k.width=k.height=1; for(let i=3;i<d.length;i+=4) if(d[i]<250) return null; // saydam yeri olan fotoğraf
    const r=await AI.texture(d,W,H,kaba,hole,soft,512); if(!r) return null; const [o,q]=newCanvas(r.w,r.h); q.putImageData(new ImageData(r.d,r.w,r.h),0,0); return {c:o,x:X+r.x,y:Y+r.y,w:r.w,h:r.h}; }
  catch(e){ console.warn("Doku eklenemedi:",e.message); return null; }
}
async function wipe(it,src,w,h,alive){
  if(!it.wipe.length) return src; const N=512,M=Math.max(w,h); let c=null,x;
  for(let i=0;i<it.wipe.length;i++){
    const key=wipeKey(it,i); if(it.wipes.has(key)) continue; if(!alive()) return null;
    if(it===cur) $("msg").textContent="Seçtiğin yer siliniyor"; c=wiped({...it,wipe:it.wipe.slice(0,i)},src,w,h);
    const Q=it.wipe[i].s.map(s=>({R:s.r*M,P:s.p.map(q=>[q[0]*w,q[1]*h])})),edge=(j,g)=>g(...Q.map(({R,P})=>g(...P.map(q=>q[j]))+(g===Math.min?-R:R))),l=edge(0,Math.min),t=edge(1,Math.min),bw=edge(0,Math.max)-l,bh=edge(1,Math.max)-t;
    const side=Math.max(Math.max(bw,bh)*2.2,Math.min(N,M)),rw=Math.min(side,w),rh=Math.min(side,h),rx=clamp(l+bw/2-rw/2,0,w-rw),ry=clamp(t+bh/2-rh/2,0,h-rh),genis=Math.max(bw,bh)*N/Math.max(rw,rh)>SILME_GENIS;
    const [a,ax]=newCanvas(N,N); ax.drawImage(c,rx,ry,rw,rh,0,0,N,N);
    const draw=grow=>{ const [m,y]=newCanvas(N,N); y.lineCap=y.lineJoin="round"; y.setTransform(N/rw,0,0,N/rh,-rx*N/rw,-ry*N/rh); for(const {R,P} of Q){ y.lineWidth=R*2+grow*2*Math.max(rw,rh)/N; y.beginPath(); P.forEach((q,n)=>n?y.lineTo(...q):y.moveTo(...q)); if(P.length===1) y.lineTo(P[0][0]+.1,P[0][1]); if(ringed(P,R)){ y.closePath(); y.fill(); } y.stroke(); } const d=y.getImageData(0,0,N,N).data,o=new Float32Array(N*N); for(let k=0;k<o.length;k++) o[k]=d[k*4+3]>127?1:0; return o; };
    const hole=draw(8),out=await AI.erase(a,hole),soft=AI.box(AI.box(draw(4),N,N,2),N,N,2),ox=out.getContext("2d"),id=ox.getImageData(0,0,N,N); for(let k=0;k<soft.length;k++) id.data[k*4+3]=Math.min(1,soft[k])*255; ox.putImageData(id,0,0);
    const Y=genis&&await dokula(c,rx,ry,rw,rh,id.data,hole,soft);
    it.wipes.set(key,Y?{c:Y.c,x:Y.x/w,y:Y.y/h,w:Y.w/w,h:Y.h/h}:{c:out,x:rx/w,y:ry/h,w:rw/w,h:rh/h}); const use=new Set(it.wipe.map((_,n)=>wipeKey(it,n))); let yer=0; for(const q of it.wipes.values()) yer+=q.c.width*q.c.height; for(const [k,q] of it.wipes){ if(it.wipes.size<=40&&yer<=24e6) break; if(!use.has(k)){ it.wipes.delete(k); yer-=q.c.width*q.c.height; } }
  }
  return wiped(it,src,w,h);
}
// Dosyayı istenen KB sınırına indirir: önce kalite, yetmezse boyut düşer
async function encode(it,c,W,H,type,set){
  const lim=set.kb*1024&&set.kb*1024-240; /* tarih ve baskı ölçüsüne pay */ if(lim&&type==="image/png") type=set.bg==="clear"?"image/webp":"image/jpeg";
  const go=(c,q)=>new Promise(r=>c.toBlob(r,type,q)); let b=await go(c,set.q); if(!lim||!b||b.size<=lim) return [b,W,H];
  if(b.type==="image/png") throw new Error("Tarayıcın saydam fotoğrafı küçültemiyor. KB sınırını kaldır ya da düz renkli arka plan seç.");
  for(let n=0;n<10;n++){ let best=null,lo=.45,hi=set.q,low=await go(c,lo);
    if(low.size<=lim){ best=low; for(let i=0;i<5;i++){ const m=(lo+hi)/2,z=await go(c,m); if(z.size<=lim){ best=z; lo=m; } else hi=m; } it.note=(it.note?it.note.trim()+" ":"")+`Dosya ${Math.ceil(best.size/1024)} KB oldu.`; return [best,W,H]; }
    const k=clamp(Math.sqrt(lim/low.size)*.97,.3,.9),[d,x]=newCanvas(W*k,H*k); x.drawImage(c,0,0,d.width,d.height); c=d; W=d.width; H=d.height; if(Math.max(W,H)<48) break; }
  throw new Error("Bu fotoğraf bu kadar küçültülemiyor. Daha yüksek bir KB sınırı yaz.");
}
// Tarayıcının açamadığı iPhone fotoğrafını (HEIC) cihazın kendi çözücüsü açar; heic.js yalnız o zaman yüklenir
const YARIM="Bu fotoğraf yarım inmiş, açılamadı. Yeniden indir ya da gönder."; async function resimAc(f,enCok,kenar){ try{ return await createImageBitmap(f); }catch(e){ const b=new Uint8Array(await f.slice(0,64).arrayBuffer().catch(()=>new ArrayBuffer(0))),s=String.fromCharCode(...b),de=m=>Object.assign(new Error(m),{sade:true});
  if(!f.size) throw de("Bu dosya boş, içinde fotoğraf yok. Yarım inmiş olabilir, yeniden indir ya da gönder.");
  if(s.slice(4,8)==="ftyp"&&/hei[cxms]|hev[cx]|mif1|msf1|avi[fs]/.test(s.slice(8))){ const M=await import("./heic.js").catch(()=>{ throw de("iPhone fotoğrafını açan parça yüklenemedi. İnternete bağlanıp tekrar dene."); }); try{ const q=await M.ac(f,enCok,kenar); return Object.assign(q.bmp,{heic:true,kucuk:q.kucuk,exif:q.exif}); }catch(h){ console.warn("heic",h); throw de(h.message); } }
  if(b[0]===255&&b[1]===216&&f.size>4){ const son=new Uint8Array(await f.slice(-4096).arrayBuffer()); let var1=false; for(let i=0;i<son.length-1;i++) if(son[i]===255&&son[i+1]===217) var1=true; if(!var1){ const m=await createImageBitmap(new Blob([f,new Uint8Array([255,217])],{type:"image/jpeg"})).catch(()=>null); if(m) return Object.assign(m,{yarim:true}); throw de(YARIM); } }
  if(s.slice(1,4)==="PNG"&&!String.fromCharCode(...new Uint8Array(await f.slice(-4096).arrayBuffer())).includes("IEND")) throw de(YARIM);
  throw e; } }
// Dosyanın gerçek türü, çekim tarihi, baskı ölçüsü. Konum bilgisi hiç okunmaz.
async function kunyeAl(it,bmp){ try{ const k=await AracMedya.kunye(it.file),t=bmp.exif?AracMedya.exifTarih(bmp.exif):k.tarih; if(it.tarih===undefined) it.tarih=t; if(it.dpi===undefined&&k.dpi>=150) it.dpi=k.dpi; /* 72 ve 96 ekran içindir, baskı ölçüsü sayılmaz */
  if(k.tur&&it.file.type!==k.tur) it.file=new File([it.file],it.file.name,{type:k.tur,lastModified:it.file.lastModified}); /* uzantısı yanlış dosya */
  if(bmp.yarim) it.say={m:"Bu fotoğraf yarım inmiş, alt kısmı eksik olabilir."}; else if(k.hareket&&!it.made) it.say={m:"Hareketli resim. Yalnızca ilk karesi açıldı."}; }catch(e){ console.warn("künye",e); } }
// Fotoğrafı ayrı işçide açar: çözme, küçültme, küçük resim ve ışık ölçümü ekranı dondurmaz. Aşağıdaki işlevlerin kendisi işçiye verilir, sonuç aynıdır.
// İşçi yoksa ya da açamazsa null döner, eski yol çalışır ve hatayı o söyler.
let acW=null,acSon=0,acNo=0; const acKod=()=>`const clamp=${clamp},newGeo=${newGeo},document={createElement:()=>new OffscreenCanvas(1,1)};${matrix};${place};${measure};${grain};
onmessage=async({data:q})=>{ let b,o={no:q.no}; try{ b=await createImageBitmap(q.f); const k=Math.min(1,q.enc/Math.max(b.width,b.height),Math.sqrt(q.alan/(b.width*b.height))); o.kucuk=k<1;
  if(k<1){ const s=await createImageBitmap(b,{resizeWidth:Math.max(1,b.width*k|0),resizeHeight:Math.max(1,b.height*k|0),resizeQuality:"high"}); b.close(); b=s; }
  if(q.jpg){ const u=c=>Math.max(c.width,c.height),s=place(b,b.width,b.height,newGeo(),undefined,Math.min(1,1400/u(b))),t=place(s,s.width,s.height,newGeo(),undefined,Math.min(1,200/u(s))),m=q.pv<u(s)?place(s,s.width,s.height,newGeo(),undefined,q.pv/u(s)):s;
    o.t=new FileReaderSync().readAsDataURL(await t.convertToBlob({type:"image/jpeg",quality:.7})); o.lv=measure(m,m.width,m.height); o.s=s.transferToImageBitmap(); }
  o.b=b; postMessage(o,[o.b,...(o.s?[o.s]:[])]); }catch(e){ b?.close(); postMessage({no:q.no,hata:String(e)}); } };`;
const isciAc=(f,enc,alan)=>new Promise(son=>{ clearTimeout(acSon); const no=++acNo,bit=(o,oldur)=>{ clearTimeout(sure); acSon=setTimeout(()=>{ acW?.terminate(); acW=null; },20000); if(oldur){ acW?.terminate(); acW=null; } son(o); }; let sure=0;
  try{ if(typeof OffscreenCanvas==="undefined") return son(null); if(!acW){ const u=URL.createObjectURL(new Blob([acKod()],{type:"text/javascript"})); acW=new Worker(u); setTimeout(()=>URL.revokeObjectURL(u),5000); }
    sure=setTimeout(()=>bit(null,true),20000); acW.onerror=e=>{ e.preventDefault?.(); bit(null,true); }; acW.onmessage=({data:o})=>{ if(o.no!==no) return void [o.b,o.s].forEach(m=>m?.close()); bit(o.hata?null:o); }; acW.postMessage({no,f,enc,alan,pv:PV,jpg:/jpe?g|bmp/i.test(f.type||f.name)}); }catch(e){ console.warn("işçi",e); bit(null,true); } });
function enqueue(it){
  const v=++it.ver; it.state="wait"; it.p=0; render(it);
  chain=chain.then(async()=>{
    if(v!==it.ver) return;
    it.state="run"; render(it);
    let bmp;
    try{
      const e=getEngine();
      let base,hz=null; const ready=open1.it===it; if(ready){ bmp=open1.bmp; base=open1.base; it.w=bmp.width; it.h=bmp.height; } else {
      const alan=(touch?PHOTO_MAX:33e6); hz=it.still?null:await isciAc(it.file,e.max,alan); let heic=false; if(hz){ bmp=hz.b; it.shrunk=hz.kucuk; const tur=it.file.type; await kunyeAl(it,bmp); if(it.file.type!==tur){ hz.s?.close(); hz.s=hz.t=null; } } else {
      try{ bmp=await resimAc(it.file,touch?PHOTO_MAX:33e6,e.max); }
      catch(h){ throw h.sade?h:new Error("Bu dosya açılamadı. Bozuk olabilir ya da bu tarayıcı biçimini tanımıyor. Başka bir fotoğraf seç."); }
      heic=!!bmp.heic; const ufak=!!bmp.kucuk; if(!it.still) await kunyeAl(it,bmp);
      // Belleğe sığmayacak kadar büyük fotoğrafı baştan küçült
      const k=Math.min(1,e.max/Math.max(bmp.width,bmp.height),Math.sqrt(alan/(bmp.width*bmp.height)));
      it.shrunk=k<1||ufak;
      if(k<1){ const s=await createImageBitmap(bmp,{resizeWidth:Math.max(1,bmp.width*k|0),resizeHeight:Math.max(1,bmp.height*k|0),resizeQuality:"high"}); bmp.close(); bmp=s; } }
      it.w=bmp.width; it.h=bmp.height;
      // Saydam alanlar siyaha dönmesin diye beyaz zemine oturt
      base=bmp;
      if(!heic&&!/jpe?g|bmp/i.test(it.file.type||it.file.name)){ base=document.createElement("canvas"); base.width=it.w; base.height=it.h;
        const x=base.getContext("2d"); x.fillStyle="#fff"; x.fillRect(0,0,it.w,it.h); x.drawImage(bmp,0,0);
        if(it.alfa==null){ const [k,q]=newCanvas(48,48); q.drawImage(bmp,0,0,48,48); const d=q.getImageData(0,0,48,48).data; it.alfa=false; for(let i=3;i<d.length;i+=4) if(d[i]<250){ it.alfa=true; break; } if(it.alfa&&!it.made){ it.say={m:"Bu resmin zemini saydam. Düzenleyince zemin beyaz olur."}; if(it.ham==null&&!degisti(it)&&plain(it.geo)){ if(it.set.fmt==="jpeg"&&it.hist.length===1){ it.set.fmt="auto"; it.fmtOto=true; it.hist=[snap(it)]; it.hi=0; if(it===cur) pick("fmt","auto"); } if(it.set.fmt!=="jpeg") it.ham=snap(it); } } } }
      hold(it,bmp,base); open1.heic=heic; }
      if(!it.still){ // hızlı ön izleme ve otomatik bulma bu küçük kopyayla çalışır
        const hs=hz?.s; it.still=hs?place(hs,hs.width,hs.height,newGeo()):place(base,it.w,it.h,newGeo(),undefined,Math.min(1,1400/Math.max(it.w,it.h))); hs?.close(); it.olcu=hs&&{of:it.still,lv:hz.lv};
        if(!it.goz&&open1.heic){ it.goz=await toBlob(it.still); URL.revokeObjectURL(it.url); it.url=URL.createObjectURL(it.goz); } // tarayıcı HEIC gösteremez, Öncesi görünümü bu kopyayı kullanır
        it.thumb=hz?.t||place(it.still,it.still.width,it.still.height,newGeo(),undefined,Math.min(1,200/Math.max(it.still.width,it.still.height))).toDataURL("image/jpeg",.7);
        // Telefonda zaten büyük fotoğrafı büyütmek yalnızca yavaşlatır
        if(touch&&it.w*it.h>2.5e6&&it.hist.length===1&&it.set.scale>1){ it.set.scale=1; it.hist=[snap(it)]; it.hi=0; }
        if(it===cur&&it.todo){ const f=it.todo; it.todo=null; setTimeout(()=>it===cur&&f(),0); }
        isin(it);
        if(it.asis){ it.asis=false; it.ham=snap(it); it.blob=it.file; it.out=URL.createObjectURL(it.file); it.W=it.w; it.H=it.h; it.from=[it.w,it.h]; it.ext=/png/i.test(it.file.type)?"png":/webp/i.test(it.file.type)?"webp":"jpg"; it.dirty=false; it.state="done"; render(it); return; }
        it.dirty=true; it.state="wait"; render(it); preview(it); plan(it); return; // önce ön izleme görünsün
      }
      render(it);
      if(elsiz(it)){ if(it.cmp&&it.cmpKey!==JSON.stringify(it.geo)){ URL.revokeObjectURL(it.cmp); it.cmp=null; } it.from=[it.w,it.h]; let f=it.file; if(!it.made||(it.set.fmt!=="auto"&&!f.type.endsWith(it.set.fmt)&&it.ham!==snap(it))){ const b=await createImageBitmap(f),[k,x]=newCanvas(it.w,it.h); x.drawImage(b,0,0,it.w,it.h); b.close(); f=await toBlob(k,(it.set.fmt==="auto"?/webp/i.test(f.type):it.set.fmt==="webp")&&webpYaz?"image/webp":"image/png"); f=await AracMedya.damga(f,it.dpi,it.tarih,it.w,it.h); if(v!==it.ver) return; } return finish(it,f,it.w,it.h,/png/i.test(f.type)?"png":/webp/i.test(f.type)?"webp":"jpg"); }
const [W,H]=outSize(it,PHOTO_MAX,e.max),set={...it.set},text=decoOf(it);
      const q0=await wipe(it,base,it.w,it.h,()=>v===it.ver); if(!q0) return; base=q0;
      const edited=!plain(it.geo),[w,h]=dims(it); let src=edited?place(base,it.w,it.h,it.geo):base;
      const S0=it.still,ck=JSON.stringify(it.geo),same=!!it.cmp&&it.cmpKey===ck,before=same?null:await new Promise(r=>place(S0,S0.width,S0.height,it.geo).toBlob(r,"image/jpeg",.9));
      if(it.mark.s.length){ const q=censor(base,it.w,it.h,it.mark); src=edited?place(q,it.w,it.h,it.geo):q; }
      const res0=await develop(it,src,w,h,W,H,set,()=>v===it.ver); if(!res0) return; it.left=null;
      const res=hasDeco(text)?stamp(res0,W,H,text):res0; if(gizli(it)&&it.gkan!==gkAn(it)) gkYap(it,res,W,H,gkAn(it));
      const type="image/"+(set.bg==="clear"?(set.fmt==="webp"?"webp":"png"):set.fmt!=="auto"?set.fmt:/png/i.test(it.file.type)?"png":/webp/i.test(it.file.type)&&webpYaz?"webp":"jpeg");
      let [blob,fw,fh]=await encode(it,res,W,H,type,set); if(blob) blob=await AracMedya.damga(blob,it.dpi&&it.dpi*fw/w,it.tarih,fw,fh);
      if(!blob) throw new Error("Sonuç kaydedilemedi. Daha düşük bir büyütme seç.");
      if(v!==it.ver) return;
      it.again=false; if(!same){ if(it.cmp) URL.revokeObjectURL(it.cmp); it.cmp=before&&URL.createObjectURL(before); it.cmpKey=ck; } it.from=[w,h];
      finish(it,blob,fw,fh,{"image/png":"png","image/webp":"webp"}[blob.type]||"jpg");
    }catch(err){ if(v===it.ver){ if(koptu()&&(it.again|=0)<3) setTimeout(()=>v===it.ver&&enqueue(it),MOLA[it.again++]); else fail(it,err); } }
  });
}
// Yüzleri ve öndeki kişiyi bulur. Ayar değişince yeniden aranmasın diye sonucu dosyayla birlikte saklar.
const spot=it=>{ let n=0; while(n<it.wipe.length&&it.wipes.has(wipeKey(it,n))) n++; return JSON.stringify([it.geo,it.wipe.slice(0,n)]); };
// Yüzler bütün fotoğrafta bir kez aranır, yerleri döndürme, eğim ve kırpmayla birlikte taşınır. Her seferinde yeniden aranırsa yan duran yüz bulunamaz ve gizlenen yüz açılır.
function yuzTasi(F,w,h,g,geri){ const q=matrix(w,h,g),m=geri?q.m.inverse():q.m,[w0,h0,w1,h1]=geri?[q.W,q.H,w,h]:[w,h,q.W,q.H],s=geri?0:.5,e=geri?.5:0;
  const at=(x,y)=>{ const p=m.transformPoint(new DOMPoint((x-s)*w0,(y-s)*h0)); return [p.x/w1+e,p.y/h1+e]; };
  return F.map(f=>{ const a=f.w*w0/2,b=f.h*h0/2,L=Math.hypot(m.a,m.b)||1,pay=1+.15*Math.abs(2*m.a*m.b)/(L*L),W=Math.hypot(m.a*a,m.c*b)*2*pay/w1,H=Math.hypot(m.b*a,m.d*b)*2*pay/h1,[x,y]=at(f.x+f.w/2,f.y+f.h/2); return {...f,x:x-W/2,y:y-H/2,w:W,h:H,pts:f.pts.map(p=>at(...p))}; }); }
const yuzEkle=(F,G)=>{ for(const g of [...G].sort((a,b)=>b.score-a.score)) if(F.every(f=>{ const iw=Math.min(f.x+f.w,g.x+g.w)-Math.max(f.x,g.x),ih=Math.min(f.y+f.h,g.y+g.h)-Math.max(f.y,g.y); return !(iw>0&&ih>0)||iw*ih<.3*Math.min(f.w*f.h,g.w*g.h); })) F.push(g); return F; };
async function yuzler(it,S,gizle){ // gizlerken yan ve ters duran yüzler de aranır
  const w=S.width,h=S.height,key=JSON.stringify(it.wipe.filter((_,n)=>it.wipes.has(wipeKey(it,n)))); if(it.yuz?.key!==key) it.yuz={key,F:[],yon:new Set(),kadraj:new Set()}; const y=it.yuz;
  const bak=async r=>{ if(y.yon.has(r)) return; const g={...newGeo(),r}; yuzEkle(y.F,yuzTasi(await AI.faces(r?place(S,w,h,g):S),w,h,g,true)); y.yon.add(r); };
  await bak(0); if(it.geo.r) await bak(it.geo.r); if(gizle||!y.F.length) for(const r of [1,3,2]) if(gizle||!y.F.length) await bak(r);
  const g=it.geo,gk=JSON.stringify(g); if(gizle&&(g.w<.7||g.h<.7)&&!y.kadraj.has(gk)){ yuzEkle(y.F,yuzTasi(await AI.faces(place(S,w,h,g,undefined,Math.min(2,1/Math.max(g.w,g.h)))),w,h,g,true)); y.kadraj.add(gk); } // yakından kırpınca küçük yüzler de seçilir
  return (plain(g)?y.F:yuzTasi(y.F,w,h,g)).filter(f=>f.x+f.w>0&&f.y+f.h>0&&f.x<1&&f.y<1);
}
async function scene(it,set){
  const key=spot(it); if(it.scene?.key!==key) it.scene={key}; const q=it.scene,S=wiped(it,it.still,it.still.width,it.still.height);
  const look=()=>place(S,S.width,S.height,it.geo), say=m=>{ if(it===cur) $("msg").textContent=m; };
  const gizle=["pixel","blur","black"].includes(set.face); if((set.face!=="none"||care(set)>0)&&(!q.faces||gizle&&!q.gizle)){ say("Yüzler aranıyor"); q.faces=await yuzler(it,S,gizle); q.gizle=gizle; }
  if(set.bg!=="none"&&q.mask===undefined){ say("Öndeki kişi ya da nesne ayrılıyor"); q.mask=await AI.subject(look()); }
  if(set.clr>0&&!q.tint){ say("Renkler tahmin ediliyor"); const L=look(); q.tint=await AI.colorize(L,q.faces||await AI.faces(L).catch(()=>[])); }
  return q;
}
const newCanvas=(w,h)=>{ const c=document.createElement("canvas"); c.width=Math.max(1,Math.round(w)); c.height=Math.max(1,Math.round(h)); const x=c.getContext("2d"); x.imageSmoothingQuality="high"; return [c,x]; };
function hideFaces(src,w,h,faces,kind){
  const [c,x]=newCanvas(w,h); x.drawImage(src,0,0,w,h);
  for(const f of faces){
    const fw=f.w*w*1.35,fh=f.h*h*1.35,l=(f.x+f.w/2)*w-fw/2,t=(f.y+f.h*.46)*h-fh/2; x.save(); x.beginPath(); x.ellipse(l+fw/2,t+fh/2,fw/2,fh/2,0,0,7);
    if(kind==="black"){ x.fillStyle="#000"; x.fill(); }
    else{ const n=kind==="pixel"?8:5,[s,y]=newCanvas(n,Math.max(n,n*fh/fw)); y.drawImage(c,l,t,fw,fh,0,0,s.width,s.height); // yüzden geriye yalnızca birkaç renk kalır, geri çevrilemez
      if(kind==="blur"){ y.globalCompositeOperation="destination-over"; y.fillStyle="#777"; y.fillRect(0,0,99,99); }
      x.clip(); x.imageSmoothingEnabled=kind==="blur"; x.drawImage(s,l,t,fw,fh); }
    x.restore(); }
  return c;
}
// Göz altı: morluğu yanağın rengine yaklaştırır, torbanın gölgesini yumuşatır, cilt dokusunu korur.
// c: kanvas (yerinde değişir), R: kanvasın fotoğraftaki yeri (oran)
function eyeFix(c,faces,s,R={x:0,y:0,w:1,h:1}){
  const W=c.width,H=c.height,x=c.getContext("2d",{willReadFrequently:true}),at=p=>[(p[0]-R.x)/R.w*W,(p[1]-R.y)/R.h*H];
  for(const f of faces){
    const [a,b,,m1,m2]=f.pts.map(at),d=Math.hypot(b[0]-a[0],b[1]-a[1]); if(d<16) continue;
    const u=[(b[0]-a[0])/d,(b[1]-a[1])/d]; let v=[-u[1],u[0]]; if(((m1[0]+m2[0]-a[0]-b[0])*v[0]+(m1[1]+m2[1]-a[1]-b[1])*v[1])<0) v=[-v[0],-v[1]];
    for(const [e,side] of [[a,-1],[b,1]]){
      const cx=e[0]+v[0]*.3*d,cy=e[1]+v[1]*.3*d,r=.46*d,l=Math.max(0,Math.floor(cx-r)),t=Math.max(0,Math.floor(cy-r)),w=Math.min(W,Math.ceil(cx+r))-l,h=Math.min(H,Math.ceil(cy+r))-t; if(w<8||h<8) continue;
      const id=x.getImageData(l,t,w,h),D=id.data,n=w*h,M=new Float32Array(n),A=new Float32Array(n),ref=[0,0,0]; let rn=0;
      const soft=(q,lo,hi)=>{ q=clamp((q-lo)/(hi-lo),0,1); return q*q*(3-2*q); };
      for(let i=0;i<n;i++){ const X=(l+i%w-e[0])/d,Y=(t+(i/w|0)-e[1])/d,p=X*u[0]+Y*u[1],q=X*v[0]+Y*v[1]; // p: göz boyunca, q: aşağı doğru
        const lid=.1-.5*p*p, k=((p+side*-.02)/.27)**2+((q-.22)/.15)**2; // lid: alt kapağın altı
        M[i]=q>lid?1:0; A[i]=(1-soft(k,.35,1))*soft(q,lid,lid+.05);
        const z=((p-side*.02)/.14)**2+((q-.5)/.08)**2; if(z<1){ for(let j=0;j<3;j++) ref[j]+=D[i*4+j]; rn++; } }
      if(rn<4) continue; for(let j=0;j<3;j++) ref[j]/=rn;
      const Y3=(p,q,z)=>p*.299+q*.587+z*.114,ry=Y3(...ref),blur=(g,rad)=>AI.box(AI.box(g,w,h,rad),w,h,rad),r1=Math.max(1,Math.round(d*.012)),r2=Math.max(2,Math.round(d*.06));
      // Kirpik, kapalı göz ve gözlük tene göre çok koyudur: onlara ve hemen çevrelerine dokunulmaz, yoksa sert kenarlı açık yama çıkar
      let ten=new Float32Array(n); for(let i=0;i<n;i++) ten[i]=Y3(D[i*4],D[i*4+1],D[i*4+2]); ten=AI.box(ten,w,h,r1); for(let i=0;i<n;i++) ten[i]=soft((ten[i]+6)/(ry+6),.42,.62); ten=blur(ten,Math.max(1,Math.round(d*.025))); for(let i=0;i<n;i++){ const g=soft(ten[i],.5,.95); M[i]*=g; A[i]*=g; }
      const n1=blur(M,r1),n2=blur(M,r2),I=[],S=[],L=[];
      for(let j=0;j<3;j++){ const g=I[j]=new Float32Array(n),m=new Float32Array(n); for(let i=0;i<n;i++){ g[i]=D[i*4+j]; m[i]=g[i]*M[i]; } S[j]=blur(m,r1); L[j]=blur(m,r2); }
      for(let i=0;i<n;i++){ if(A[i]<=0||!M[i]) continue; const k=A[i],lo=[0,1,2].map(j=>L[j][i]/Math.max(.001,n2[i])),ly=Y3(...lo),up=clamp((ry-ly)*.8*s,0,56*s);
        for(let j=0;j<3;j++){ const sm=S[j][i]/Math.max(.001,n1[i]),tint=((ref[j]-ry)-(lo[j]-ly))*.7*s,out=lo[j]+up+tint+(sm-lo[j])*(1-.7*s)+(I[j][i]-sm); D[i*4+j]=I[j][i]+(out-I[j][i])*k; } }
      x.putImageData(id,l,t); } }
  return c;
}
// Yalnızca yüzlerin olduğu parçaları yapay zekâdan geçirir, bütün fotoğrafı işlemekten çok daha hızlıdır
async function facePatches(it,src,w,h,faces,alive,quick){
  const q=it.scene,key=spot(it)+JSON.stringify(it.mark); if(q.pkey===key) return q.patches; if(quick) return [];
  const out=[],cap=touch?224:448,t0=performance.now(); let n=0;
  for(const f of faces.slice(0,12)){
    const s=Math.max(f.w*w,f.h*h)*1.7,l=clamp((f.x+f.w/2)*w-s/2,0,w),t=clamp((f.y+f.h/2)*h-s/2,0,h),pw=Math.min(s,w-l),ph=Math.min(s,h-t); if(pw<8||ph<8) continue;
    const k=Math.min(1,cap/Math.max(pw,ph)),[c,x]=newCanvas(pw*k,ph*k); x.drawImage(src,l,t,pw,ph,0,0,c.width,c.height);
    const all=Math.min(12,faces.length),i=n++,big=await AI.upscale(c,alive,p=>{ const f=(i+p)/all; it.p=f*.6; it.left=f>.05?(performance.now()-t0)/f*(1-f)/1000:null; progress(it); },touch?128:192); if(!big) return null;
    if(k<.95){ const [z,y]=newCanvas(pw,ph); y.drawImage(big,0,0,z.width,z.height); if(!await doku(z,src,c.width,c.height,alive,pw,ph,l,t)) return null; out.push({c:z,x:l/w,y:t/h,w:pw/w,h:ph/h}); continue; } // net yüz yumuşamasın
    out.push({c:big,x:l/w,y:t/h,w:pw/w,h:ph/h}); }
  it.left=null; q.pkey=key; return q.patches=out;
}
// Renk tahmini fotoğrafın aslından yapılır; gizlenen yerin rengi de aynı kabalıkta kalmalı, yoksa mozaiğin altındaki ayrıntı renkten okunur
function gizTon(it,q,set,faces){ const hide=["pixel","blur","black"].includes(set.face)&&faces.length; if(!it.mark.s.length&&!hide) return q.tint; const k=JSON.stringify([it.mark,hide?[set.face,faces]:0]); if(q.tonT===q.tint&&q.tonK===k) return q.ton; let T=q.tint;
  if(it.mark.s.length){ const S=it.still,w=S.width,h=S.height,[o,x]=newCanvas(w,h),{m,W,H}=matrix(w,h,it.geo); x.drawImage(T,0,0,w,h); x.setTransform(new DOMMatrix([1,0,0,1,w/2,h/2]).multiplySelf(m.inverse())); x.drawImage(T,0,0,W,H); const b={}; censor(o,w,h,it.mark,b); const [c,y]=newCanvas(T.width,T.height); y.drawImage(T,0,0); y.drawImage(place(b.tmp,w,h,it.geo),0,0,c.width,c.height); T=c; }
  if(hide) T=hideFaces(T,T.width,T.height,faces,set.face); q.tonT=q.tint; q.tonK=k; return q.ton=T; }
const care=set=>Math.max(set.eye,set.leke||0,set.par||0,set.skin,set.teeth,set.gl||0,set.lip||0,set.red?1:0), beauty=(c,faces,set,R)=>{ if(set.leke) AracFoto.skin(c,faces,set.leke,R,"leke"); if(set.par) AracFoto.skin(c,faces,set.par,R,"par"); if(set.skin) AracFoto.skin(c,faces,set.skin,R); if(set.teeth) AracFoto.teeth(c,faces,set.teeth,R); if(set.lip) AracFoto2.lips(c,faces,set.lipc,set.lip,R); if(set.red) AracFoto2.redEye(c,faces,R); if(set.gl) AracFoto2.eyesBright(c,faces,set.gl,R); if(set.eye) eyeFix(c,faces,set.eye,R); return c; };
async function develop(it,src,w,h,W,H,set,alive,quick){
  let e=getEngine(); const fx=set.face!=="none"||set.bg!=="none"||care(set)>0||set.clr>0; let q=null; it.note="";
  if(fx){ q=await scene(it,set); if(!alive()) return null; }
  const faces=set.face!=="none"||care(set)>0?q.faces:[],hide=faces.length&&set.face!=="sharp"&&set.face!=="none",eye=!hide&&faces.length?care(set):0,bg=set.bg!=="none"&&q.mask&&(set.bg!=="photo"||it.bgi)?set.bg:"none";
  if(set.face!=="none") it.note=!faces.length?"Fotoğrafta yüz bulunamadı.":hide?`${faces.length} yüz gizlendi. Kaydetmeden önce kontrol et.`:`${faces.length} yüz netleştirildi.`;
  if(care(set)>0&&set.face==="none"&&!faces.length) it.note="Fotoğrafta yüz bulunamadı.";
  if(set.bg!=="none"&&!q.mask) it.note+=" Öne çıkan bir kişi ya da nesne bulunamadı, arka plan değişmedi.";
  if(hide) src=hideFaces(src,w,h,faces,set.face);
  let S=src,sw=w,sh=h,use=bg==="sharp"?{...set,sharp:Math.max(.95,set.sharp)}:set,ai=false;
  if(set.ai&&(!quick||aiCache.key===aiKey(it))){ S=await smart(it,src,w,h,W,H,set.aik,alive); if(!S) return null; ai=true; sw=S.width; sh=S.height; use={...use,noise:0,sharp:use.sharp*.35}; }
  const dye=(z,w,h,R={x:0,y:0,w:1,h:1})=>{ const [c,x]=newCanvas(w,h); x.drawImage(z,0,0,w,h); x.globalCompositeOperation="color"; x.globalAlpha=set.clr; const T=gizTon(it,q,set,faces); x.drawImage(T,R.x*T.width,R.y*T.height,R.w*T.width,R.h*T.height,0,0,w,h); return c; };
  const src0=src; if(set.clr>0){ const one=S===src; src=dye(src,w,h); S=one?src:dye(S,sw,sh); }
  let soft=src; if(eye){ const fix=(z,w,h)=>{ const [c,x]=newCanvas(w,h); x.drawImage(z,0,0,w,h); return beauty(c,faces,set); }; soft=ai&&bg!=="sharp"?src:fix(src,w,h); S=ai?fix(S,sw,sh):soft; if(set.lip&&!AracFoto2.lips.n&&!it.note) it.note="Dudak tenden net ayrılmadığı için ruj sürülmedi."; }
  const patches=set.face==="sharp"&&faces.length&&!ai?await facePatches(it,src0,w,h,faces,alive,quick):[]; if(!patches||!alive()) return null;
  e=getEngine(); const p0=it.p||0,lv=kumBak(S,sw,sh,use,quick&&S===it.raw?.c?it.raw.lv||=measure(S,sw,sh):measure(S,sw,sh)),part=bg==="sharp"?.5:1;
  await e.still(S,sw,sh,W,H,use,lv,p=>{ if(!quick&&!alive()) throw new Error("eskidi"); it.p=set.ai?.95+p*.05*part:p0+(1-p0)*p*part; if(!quick) progress(it); }); // ayar değiştiyse eski işi bırak
  if(!patches.length&&bg==="none") return e.canvas;
  const [out,o]=newCanvas(W,H); o.drawImage(e.canvas,0,0);
  const cut=(c,x)=>{ x.globalCompositeOperation="destination-in"; x.drawImage(q.mask,0,0,W,H); x.globalCompositeOperation="source-over"; return c; };
  if(bg==="sharp"){ // kişi olduğu gibi kalır, yalnızca arkası netleşir
    await e.still(soft,w,h,W,H,{...set,sharp:0,noise:0},lv,p=>{ it.p=.5+p*.5; if(!quick) progress(it); });
    const [f,y]=newCanvas(W,H); y.drawImage(e.canvas,0,0); o.drawImage(cut(f,y),0,0); }
  for(const r of patches){
    const pw=Math.max(1,Math.round(r.w*W)),ph=Math.max(1,Math.round(r.h*H)),mix=.85*Math.min(1,r.c.width/pw),[s0,y]=newCanvas(Math.min(r.c.width,pw),Math.min(r.c.height,ph)); y.drawImage(r.c,0,0,s0.width,s0.height); const s=set.clr>0?dye(s0,s0.width,s0.height,r):s0; if(eye) beauty(s,faces,set,r);
    await e.still(s,s.width,s.height,pw,ph,{...set,noise:0,sharp:set.sharp*.35,vr:[r.x,r.y,r.w,r.h]},[...lv.slice(0,3),0],()=>{});
    const [c,x]=newCanvas(pw,ph); x.drawImage(e.canvas,0,0); x.globalCompositeOperation="destination-in"; x.save(); x.scale(pw,ph);
    const g=x.createRadialGradient(.5,.5,.3,.5,.5,.5); g.addColorStop(0,"#000"); g.addColorStop(1,"transparent"); x.fillStyle=g; x.fillRect(0,0,1,1); x.restore();
    o.globalAlpha=mix; o.drawImage(c,r.x*W,r.y*H); o.globalAlpha=1; }
  if(bg==="none"||bg==="sharp") return out;
  if(bg==="blur"){ // önce kişiyi çıkar, yoksa çevresinde kendi renginden hale kalır
    const m=Math.max(W,H),[s,y]=newCanvas(W/m*56,H/m*56); y.drawImage(out,0,0,s.width,s.height); y.globalCompositeOperation="destination-out"; y.drawImage(q.mask,0,0,s.width,s.height); y.globalCompositeOperation="source-over";
    let [b,bx]=newCanvas(s.width,s.height); for(let k=8;k>=1;k/=2){ const [d,dx]=newCanvas(s.width/k,s.height/k); dx.drawImage(s,0,0,d.width,d.height); for(let i=0;i<5;i++) dx.drawImage(d,0,0); bx.drawImage(d,0,0,b.width,b.height); }
    for(let k=4;k<=m/56/2;k*=4){ const [d,dx]=newCanvas(s.width*k,s.height*k); dx.drawImage(b,0,0,d.width,d.height); b=d; }
    cut(out,o); o.globalCompositeOperation="destination-over"; o.drawImage(b,0,0,W,H); return out; }
  if(bg==="gray"){ const [g,y]=newCanvas(W,H); y.drawImage(out,0,0); y.globalCompositeOperation="saturation"; y.fillStyle="#808080"; y.fillRect(0,0,W,H); cut(out,o); o.globalCompositeOperation="destination-over"; o.drawImage(g,0,0); return out; }
  quick?cut(out,o):cutOut(out,q.mask,true); if(bg==="photo") return AracFoto.replaceBg(out,it.bgi); if(bg==="color"){ o.globalCompositeOperation="destination-over"; o.fillStyle=set.bgc; o.fillRect(0,0,W,H); }
  return out;
}
// Model fotoğrafın küçültülmüş hâlini görür. Küçülürken yiten gerçek ayrıntı (doku, gözenek, saç) fotoğrafın kendisinden geri alınır:
// ince ayrıntı hangisinde güçlüyse o kalır, böylece net fotoğraf yumuşamaz, bulanık olan yine netleşir. Bellek dolmasın diye şerit şerit.
async function doku(c,src,kw,kh,alive,w=src.width,h=src.height,sx=0,sy=0){ // c: modelin sonucu (yerinde değişir), kw x kh: modelin gördüğü boy
  const W=c.width,H=c.height,kucuk=q=>{ const [z,x]=newCanvas(kw,kh); q===c?x.drawImage(q,0,0,kw,kh):x.drawImage(q,sx,sy,w,h,0,0,kw,kh); return z; },ls=kucuk(src),la=kucuk(c),x=c.getContext("2d"),buf=document.createElement("canvas"); buf.width=W; buf.height=Math.min(264,H);
  const bx=buf.getContext("2d",{willReadFrequently:true}); bx.imageSmoothingQuality="high";
  for(let y0=0;y0<H;y0+=256){ const a=Math.max(0,y0-4),b=Math.min(H,y0+260),hh=b-a,al=(q,f)=>{ bx.clearRect(0,0,W,buf.height); f?bx.drawImage(q,sx,sy,w,h,0,-a,W,H):bx.drawImage(q,0,-a,W,H); return bx.getImageData(0,0,W,hh); };
    const A=al(c),d=A.data,S=al(src,1).data,LS=al(ls).data,LA=al(la).data,n=W*hh,es=new Float32Array(n),ea=new Float32Array(n);
    for(let i=0,o=0;i<n;i++,o+=4){ es[i]=Math.abs((S[o]-LS[o])*.299+(S[o+1]-LS[o+1])*.587+(S[o+2]-LS[o+2])*.114); ea[i]=Math.abs((d[o]-LA[o])*.299+(d[o+1]-LA[o+1])*.587+(d[o+2]-LA[o+2])*.114); }
    const ms=AI.box(es,W,hh,2),ma=AI.box(ea,W,hh,2);
    for(let i=0,o=0;i<n;i++,o+=4){ const p=ms[i]*ms[i],q=ma[i]*ma[i],t=p/(p+q+.05)*.9; for(let j=0;j<3;j++) d[o+j]=d[o+j]+(S[o+j]-LS[o+j]-(d[o+j]-LA[o+j]))*t; }
    x.putImageData(A,0,a,0,y0-a,W,Math.min(256,H-y0)); if(W*H>1e6){ await breathe(); if(!alive()) return null; } }
  return c;
}
// Yapay zekâ adımı. Aynı görüntüde ayar değişince modeli yeniden çalıştırmamak için son sonucu saklar.
let aiCache={}; const aiKey=it=>it.url+JSON.stringify([it.geo,it.mark,it.wipe,["pixel","blur","black"].includes(it.set.face)?it.set.face:""]);
async function smart(it,src,w,h,W,H,mix,alive){
  const key=aiKey(it);
  if(aiCache.key!==key){
    aiCache={}; const k=Math.min(1,Math.sqrt((touch?.35e6:1.5e6)/(w*h))),c=document.createElement("canvas");
    c.width=Math.max(1,Math.round(w*k)); c.height=Math.max(1,Math.round(h*k)); const x=c.getContext("2d",{willReadFrequently:true}); x.imageSmoothingQuality="high"; x.drawImage(src,0,0,c.width,c.height);
    it.left=null; $("msg").textContent=it===cur?"Yapay zekâ hazırlanıyor":$("msg").textContent;
    const out=await AI.upscale(c,alive,(p,left)=>{ it.p=p*.95; it.left=left; progress(it); },touch?128:192);
    if(!out) return null; aiCache={key,out,k,kw:c.width,kh:c.height};
  }
  const q=aiCache,a=q.out,ince=q.k<.95&&mix>0,f=ince?Math.min(Math.max(1,w/a.width),W/a.width,Math.sqrt(PHOTO_MAX/(a.width*a.height))):Math.min(1,Math.max(W/a.width,H/a.height)),c=document.createElement("canvas");
  c.width=Math.max(1,Math.round(a.width*f)); c.height=Math.max(1,Math.round(a.height*f));
  const x=c.getContext("2d"); x.imageSmoothingQuality="high"; x.drawImage(a,0,0,c.width,c.height); if(ince&&!await doku(c,src,q.kw,q.kh,alive,w,h)) return null;
  if(mix<1){ x.globalAlpha=1-mix; x.drawImage(src,0,0,w,h,0,0,c.width,c.height); }
  return c;
}
// Ayarın etkisini küçük kopyada hemen gösterir
const PV=touch?960:1400;
function kucuk(it){ const T=it.still,k=PV/Math.max(T.width,T.height); if(k<1&&it.mini?.of!==T) it.mini={of:T,c:place(T,T.width,T.height,newGeo(),undefined,k)};
  const S=k<1?it.mini.c:T,gk=JSON.stringify(it.geo); if(it.raw?.S!==S||it.raw.gk!==gk) it.raw={S,gk,c:place(S,S.width,S.height,it.geo),lv:it.olcu?.of===T&&plain(it.geo)?it.olcu.lv:null}; return S; }
// Fotoğraf açılınca, boş anda: kum ölçülür ve temizliğin derlemesi başlar ki ilk ayar hareketi beklemesin
const isin=it=>setTimeout(()=>(window.requestIdleCallback||setTimeout)(()=>{ if(it!==cur||!it.still||koptu()) return; try{ const e=getEngine(); if(!e.p.n){ e.prog(KUCULT,true); e.prog(KUM,true); } kucuk(it); const r=it.raw,c=r.c,lv=r.lv||=measure(c,c.width,c.height); if(lv.olcu===undefined) lv.olcu=kumOlc(c,c.width,c.height); }catch(x){ console.error(x); } }),150);
function preview(it){ it.pvw=true; if(it.pvq) return; it.pvq=true;
  setTimeout(()=>{ chain=chain.then(async()=>{ it.pvq=false; if(!it.pvw||!it.still) return; it.pvw=false; const n=it.pvn=(it.pvn||0)+1,an=gkAn(it);
      try{ const e=getEngine(),S=kucuk(it);
        const raw=it.raw.c,W=raw.width,H=raw.height,Z=wiped(it,S,S.width,S.height),src=it.mark.s.length||Z!==S?place(censor(Z,S.width,S.height,it.mark),S.width,S.height,it.geo):raw;
        let res=e.canvas;
        if(it.video) await e.still(src,W,H,W,H,{...it.set},[...it.levels.slice(0,3),grain(src,W,H)],()=>{});
        else{ res=await develop(it,src,W,H,W,H,{...it.set},()=>n===it.pvn,true); if(!res) return; }
        it.pv=stamp(res,W,H,decoOf(it),undefined,it.kareAn); it.pvb=raw; it.pvid=n; it.pvre=false; gkYap(it,it.pv,W,H,an); render(it);
      }catch(x){ if(koptu()&&(it.pvre|=0)<3){ setTimeout(()=>preview(it),MOLA[it.pvre++]); return; } console.error(x); if(!it.video&&later(it)<0) enqueue(it); } // hata varsa tam işlem gösterir
    });
  },it.video?60:0);
}
function finish(it,blob,W,H,ext){
  if(it.out) URL.revokeObjectURL(it.out);
  if(!it.video){ it.dirty=false; it.pvn=(it.pvn||0)+1; it.pvw=false; it.pv=null; } it.blob=blob; it.out=URL.createObjectURL(blob); it.W=W; it.H=H; it.ext=ext; it.state="done"; settle1(it); render(it);
}
function fail(it,err){ console.error(err); it.state="error"; it.error=err.message||String(err); settle1(it,err); render(it); if(it===cur&&!it.w&&!$("work").hidden) toast(it.video?"Video açılamadı.":"Fotoğraf açılamadı.","Kapat",()=>kaldir(it)); }

/* ---------- Video ---------- */
const once=(el,ok)=>new Promise((res,rej)=>{
  const off=()=>{el.removeEventListener(ok,a);el.removeEventListener("error",b)};
  const a=()=>{off();res()},b=()=>{off();rej(new Error("Tarayıcı bu videoyu açamıyor. MP4 (H.264) olarak dene."))};
  el.addEventListener(ok,a);el.addEventListener("error",b);
});
// İlk açılan videoda sarma bitse de kare bir an siyah gelebiliyor: görüntü gelene dek kısa süre beklenir
async function kareGelsin(v){ const [c,x]=newCanvas(16,16); for(let i=0;i<4;i++){ x.drawImage(v,0,0,16,16); const d=x.getImageData(0,0,16,16).data; for(let k=0;k<d.length;k+=4) if(d[k]+d[k+1]+d[k+2]>24) return; await new Promise(r=>setTimeout(r,120)); } }
// Bitmiş videodan küçük resim: gizlenen yer burada da kapalı, kırpma ve renk doğru görünür
async function kare(blob){ const v=document.createElement("video"),u=URL.createObjectURL(blob),en=(p,n)=>{ p.catch(()=>{}); return Promise.race([p,new Promise((_,j)=>setTimeout(()=>j(new Error("süre")),n))]); };
  try{ v.muted=true; v.playsInline=true; v.preload="auto"; v.src=u; const r=once(v,"loadeddata"); v.load(); v.play().then(()=>v.pause()).catch(()=>{}); await en(r,8000); v.pause();
    if(isFinite(v.duration)&&v.duration>.5){ const s=once(v,"seeked"); v.currentTime=v.duration*.2; await en(s,4000); } await kareGelsin(v);
    const [c,x]=newCanvas(184,136),w=v.videoWidth,h=v.videoHeight,k=Math.max(184/w,136/h); x.drawImage(v,(184-w*k)/2,(136-h*k)/2,w*k,h*k); return c.toDataURL("image/jpeg",.7);
  }catch(e){ console.warn("küçük resim",e); return ""; } finally{ v.removeAttribute("src"); v.load(); URL.revokeObjectURL(u); } }
async function openVideo(it){
  try{
    const v=document.createElement("video"); v.muted=true; v.playsInline=true; v.preload="auto"; v.src=it.url;
    const ready=once(v,"loadeddata"); v.load(); v.play().then(()=>v.pause()).catch(()=>{}); let late; await Promise.race([ready,new Promise((_,j)=>late=setTimeout(()=>j(new Error("Video açılamadı. Sayfayı yenileyip tekrar dene.")),20000))]); clearTimeout(late); v.pause();
    it.w=v.videoWidth; it.h=v.videoHeight; if(!isFinite(v.duration)&&it.asis){ const s=once(v,"seeked"); v.currentTime=1e7; await Promise.race([s,new Promise(r=>setTimeout(r,4000))]); } it.dur=isFinite(v.duration)?v.duration:it.len||v.duration; if(isFinite(it.dur)){it.start=0;it.end=it.dur}
    if(!it.w) throw new Error("Bu dosyada görüntü bulunamadı.");
    if(isFinite(v.duration)&&v.duration>.5){ const s=once(v,"seeked"); v.currentTime=v.duration*.2; await s; } it.kareAn=v.currentTime; await kareGelsin(v);
    it.levels=measure(v,it.w,it.h);
    it.still=place(v,it.w,it.h,newGeo(),undefined,Math.min(1,1600/Math.max(it.w,it.h)));
    const c=document.createElement("canvas"); c.width=184; c.height=136;
    const k=Math.max(184/it.w,136/it.h); c.getContext("2d").drawImage(v,(184-it.w*k)/2,(136-it.h*k)/2,it.w*k,it.h*k);
    it.thumb=c.toDataURL("image/jpeg",.7);
    v.removeAttribute("src"); v.load();
    it.state="ready"; it.hist=[snap(it)]; it.hi=0; if(it.sid) it.kayit=it.hist[0];
    if(it.asis&&isFinite(it.dur)){ it.blob=it.file; it.out=URL.createObjectURL(it.file); it.W=it.w; it.H=it.h; it.from=[it.w,it.h]; it.ext=/webm/.test(it.file.type)?"webm":"mp4"; it.used={g:newGeo(),from:0,speed:1,len:it.dur}; it.dirty=false; it.state="done"; }
    render(it); preview(it);
  }catch(e){ fail(it,e); }
}
function pickMime(){
  return ["video/mp4;codecs=avc1.640033,mp4a.40.2","video/mp4;codecs=avc1.640033,opus","video/mp4","video/webm;codecs=vp9,opus","video/webm"].find(m=>MediaRecorder.isTypeSupported(m));
}
// Titremeyi azaltma: önce videoyu izleyip kameranın yolunu ölçer, sonra her kareyi yumuşatılmış yola kaydırır
async function steady(it,v,from,to,len){
  const LV=[48,96,192].map(w=>{ const h=Math.max(8,Math.round(w*it.h/it.w)),c=Object.assign(document.createElement("canvas"),{width:w,height:h}); return {w,h,x:c.getContext("2d",{willReadFrequently:true})}; });
  const gray=src=>LV.map(q=>{ q.x.drawImage(src,0,0,q.w,q.h); const d=q.x.getImageData(0,0,q.w,q.h).data,g=new Float32Array(q.w*q.h); for(let i=0;i<g.length;i++) g[i]=d[i*4]*.299+d[i*4+1]*.587+d[i*4+2]*.114; return g; });
  // Kesik mutlak fark: önde hareket eden kişi ölçümü bozmasın
  const cost=(a,b,w,h,dx,dy)=>{ let s=0,n=0; for(let y=Math.max(0,-dy),Y=Math.min(h,h-dy);y<Y;y++) for(let x=Math.max(0,-dx),X=Math.min(w,w-dx);x<X;x++){ s+=Math.min(24,Math.abs(a[y*w+x]-b[(y+dy)*w+x+dx])); n++; } return n?s/n:99; };
  const move=(A,B)=>{ let bx=0,by=0,best=99; LV.forEach((q,l)=>{ const cx=bx*(l?2:1),cy=by*(l?2:1),r=l?1:5; best=99; for(let dy=cy-r;dy<=cy+r;dy++) for(let dx=cx-r;dx<=cx+r;dx++){ const c=cost(A[l],B[l],q.w,q.h,dx,dy)+(Math.abs(dx)+Math.abs(dy))*1e-3; if(c<best){best=c;bx=dx;by=dy} } });
    if(best>15) return [0,0]; const q=LV[2],f=(x,y)=>cost(A[2],B[2],q.w,q.h,x,y),sub=(l,c,r)=>{ const d=l-2*c+r; return d>1e-4?clamp((l-r)/(2*d),-.5,.5):0; },c=f(bx,by);
    return [(bx+sub(f(bx-1,by),c,f(bx+1,by)))/q.w,(by+sub(f(bx,by-1),c,f(bx,by+1)))/q.h]; };
  const P=[]; let last=null,x=0,y=0,vis; v.muted=true; v.playbackRate=1;
  { const s=once(v,"seeked"); v.currentTime=from; await s; }
  try{
    await new Promise((ok,no)=>{ let done=false,idle; const end=()=>{ done=true; clearInterval(idle); ok(); };
      let seen=performance.now(); idle=setInterval(()=>{ if(document.hidden){ seen=performance.now(); return; } if(performance.now()-seen>8000){ clearInterval(idle); done=true; no(new Error("Titreme ölçülemedi. Video titremesini azaltmayı kapatıp dene.")); } },1000);
      const see=(_,m)=>{ if(done) return; if(it.halt){ clearInterval(idle); done=true; return no(new Error("Durduruldu")); } seen=performance.now(); if(m.mediaTime>=to) return end(); const g=gray(v); if(last){ const [a,b]=move(last,g); x+=a; y+=b; } last=g; P.push([m.mediaTime,x,y]);
        it.p=isFinite(len)?clamp((m.mediaTime-from)/len,0,1)/2:0; progress(it); if(it===cur) $("msg").textContent="Titreme ölçülüyor: %"+Math.round(it.p*200); v.requestVideoFrameCallback(see); };
      v.addEventListener("ended",end,{once:true}); v.requestVideoFrameCallback(see);
      vis=()=>document.hidden?v.pause():v.play().catch(()=>{}); document.addEventListener("visibilitychange",vis); v.play().catch(no); });
  } finally{ document.removeEventListener("visibilitychange",vis); v.pause(); }
  const M=.05,S=P.map(([t])=>{ let a=0,b=0,n=0; for(const q of P){ const d=(q[0]-t)/.45; if(Math.abs(d)>3) continue; const k=Math.exp(-d*d/2); a+=q[1]*k; b+=q[2]*k; n+=k; } return [a/n,b/n]; });
  const D=P.map((p,i)=>[p[0],clamp(S[i][0]-p[1],-M,M),clamp(S[i][1]-p[2],-M,M)]),[c,cx]=newCanvas(it.w,it.h),z=1/(1-2*M); it.shake={P,D};
  return (src,t)=>{ let i=D.findIndex(q=>q[0]>=t-1e-4); if(i<0) i=D.length-1; let dx=0,dy=0; if(D.length){ const b=D[i],a=D[Math.max(0,i-1)],k=b[0]>a[0]?clamp((t-a[0])/(b[0]-a[0]),0,1):1; dx=a[1]+(b[1]-a[1])*k; dy=a[2]+(b[2]-a[2])*k; }
    cx.drawImage(src,((dx-.5)*z+.5)*it.w,((dy-.5)*z+.5)*it.h,it.w*z,it.h*z); return c; };
}
function runVideo(it){
  if(!HTMLVideoElement.prototype.requestVideoFrameCallback) return toast("Bu tarayıcı video işleyemiyor. Tarayıcını güncelle.");
  const ver=++it.ver; it.state="wait"; it.p=0; it.halt=false; it.stop=()=>{ it.ver++; it.halt=true; it.dirty=true; if(it.state==="wait"){ it.state=it.out?"done":"ready"; render(it); } else v.dispatchEvent(new Event("berrakstop")); };
  // Ses bağlamı tıklama anında açılmalı, yoksa tarayıcı susturur
  const ac=new AudioContext(),v=document.createElement("video");
  v.playsInline=true; v.preload="auto"; v.src=it.url; v.load(); render(it);
  chain=chain.then(async()=>{
    if(ver!==it.ver){ac.close();v.removeAttribute("src");v.load();return}
    it.state="run"; const speed=it.speed; let rec,onVis,stream,wake,over=false;
    try{
      const e=getEngine();
      let [W,H]=outSize(it,Infinity,touch?VIDEO_SIDE:Math.max(VIDEO_SIDE,...dims(it)));
      const sec=((it.end||it.dur)-(it.start||0))/speed,lim=it.set.mb&&isFinite(sec)?AracMedya.bitrate(it.set.mb,Math.max(.5,sec),W,H):null; if(lim&&!lim.ok) throw new Error("Bu video "+it.set.mb+" MB'a sığmaz. Daha büyük bir sınır seç ya da videoyu kısalt."); if(lim){ W=Math.round(W*lim.scale); H=Math.round(H*lim.scale); }
      W=Math.max(2,W-W%2); H=Math.max(2,H-H%2);
      const [w,h]=dims(it),g={...it.geo},buf=plain(g)?null:document.createElement("canvas");
      const from=it.start||0,to=it.end<it.dur-.05?it.end:Infinity,len=(it.end||it.dur)-from;
      const set={...it.set},text=decoOf(it),mark=JSON.parse(JSON.stringify(it.mark)),cb={},comp=hasDeco(text)?document.createElement("canvas"):null,view=comp||e.canvas;
      let still=null; const paint=(t=v.currentTime)=>{ let q=censor(v,it.w,it.h,mark,cb); if(still) q=still(q,t); e.frame(buf?place(q,it.w,it.h,g,buf):q,w,h,W,H,set,it.levels); if(comp) stamp(e.canvas,W,H,text,comp,t); };
      if(v.error) throw new Error("Tarayıcı bu videoyu açamıyor. MP4 (H.264) olarak dene.");
      if(v.readyState<2) await once(v,"loadeddata");
      const dest=ac.createMediaStreamDestination(); ac.createMediaElementSource(v).connect(dest);
      // Bazı iPhone sürümlerinde resume() hiç dönmeyebiliyor, kuyruğu kilitlemesin
      await Promise.race([ac.resume(),new Promise(r=>setTimeout(r,2000))]);
      if(ac.state!=="running"&&!it.mute) throw new Error("Ses açılamadı. Düzen sekmesinden sesi kapat ya da uygulamayı yeniden aç.");
      v.playbackRate=speed; v.muted=it.mute;
      if(set.stab){ still=await steady(it,v,from,to,len); v.playbackRate=speed; v.muted=it.mute; }
      if(from||set.stab){const s=once(v,"seeked");v.currentTime=from;await s}
      paint(); e.check();
      it.live=view; render(it);
      stream=new MediaStream([...view.captureStream().getVideoTracks(),...(it.mute?[]:dest.stream.getAudioTracks())]);
      const mime=pickMime(); if(!mime) throw new Error("Tarayıcın video kaydını desteklemiyor.");
      rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:Math.min(lim?lim.video:Infinity,clamp(W*H*30*.137*set.q*set.q,2e6,40e6)),audioBitsPerSecond:lim?lim.audio:192e3});
      const parts=[]; rec.ondataavailable=x=>x.data.size&&parts.push(x.data);
      const stopped=new Promise((r,j)=>{rec.onstop=r;rec.onerror=x=>j(x.error||new Error("Video kaydedilemedi."))});
      let drawn=0,seen=0,base=null,drawErr=null;
      const draw=(_,m)=>{
        if(v.ended) return;
        if(m.mediaTime>=to){ v.pause(); v.dispatchEvent(new Event("berrakdone")); return; }
        try{ paint(m.mediaTime); if(e.gl.isContextLost()) e.check(); }
        catch(x){ drawErr=x; v.pause(); v.dispatchEvent(new Event("berrakstop")); return; }
        drawn++; base??=m.presentedFrames-1; seen=m.presentedFrames-base;
        it.p=isFinite(len)?clamp((v.currentTime-from)/len,0,1):0; if(set.stab) it.p=.5+it.p/2; progress(it);
        v.requestVideoFrameCallback(draw);
      };
      const ended=new Promise((r,j)=>{v.addEventListener("ended",r);v.addEventListener("berrakdone",r);v.addEventListener("berrakstop",()=>j(drawErr));v.addEventListener("error",()=>j(new Error("Video okunurken hata oluştu.")))});
      ended.catch(()=>{}); stopped.catch(()=>{});
      // Sekme gizlenince kare atlamamak için duraklat
      ended.then(()=>over=true,()=>over=true);
      onVis=()=>{ if(over||rec.state==="inactive")return;
        if(document.hidden){v.pause();if(rec.state==="recording")rec.pause()}
        else{awake();ac.resume().catch(()=>{});if(rec.state==="paused")rec.resume();go()} };
      const go=()=>v.play().catch(x=>{ if(document.hidden||over) return; drawErr=x; v.dispatchEvent(new Event("berrakstop")); });
      const awake=()=>navigator.wakeLock?.request("screen").then(l=>{ if(over) l.release(); else wake=l; }).catch(()=>{});
      v.addEventListener("pause",()=>setTimeout(()=>{ if(!over&&!v.ended&&!document.hidden&&rec.state!=="inactive"){ac.resume().catch(()=>{});go()} },300));
      awake();
      document.addEventListener("visibilitychange",onVis);
      v.requestVideoFrameCallback(draw);
      rec.start(1000);
      if(it.halt) throw new Error("Durduruldu");
      await v.play();
      if(document.hidden) onVis();
      await Promise.race([ended,stopped]);
      if(rec.state!=="inactive") rec.stop();
      await stopped;
      it.used={g,from,speed,len:Math.max(.01,(Math.min(v.currentTime,to)-from)/speed)}; it.from=[w,h];
      it.drop=seen?Math.max(0,1-drawn/seen):0;
      const type=mime.split(";")[0]; if(!parts.length) throw new Error("Video kaydedilemedi, sonuç boş çıktı. Ekran açıkken yeniden dene.");
      finish(it,new Blob(parts,{type}),W,H,type.endsWith("mp4")?"mp4":"webm");
    }catch(err){ if(rec&&rec.state!=="inactive") rec.stop(); if(it.halt) it.state=it.out?"done":"ready"; else fail(it,err); }
    finally{
      onVis&&document.removeEventListener("visibilitychange",onVis);
      it.live=null; ac.close(); over=true; wake?.release(); stream?.getTracks().forEach(t=>t.stop());
      v.pause();v.removeAttribute("src");v.load();
      render(it);
    }
  });
}

/* ---------- Arayüz ---------- */
let shown="";
let crop=null, brushing=false;
// Görüntüde öncesiyle karşılaştırılacak bir değişiklik var mı (kırpma öncesine de uygulanır, sayılmaz)
const iz=s=>JSON.stringify({...s,fmt:0,q:0,kb:0,mb:0,aik:0,lipc:0,bgc:0});
const degisti=i=>iz(i.set)!==iz(START)||!!i.text.t||!!i.deco.wm||i.deco.frame!=="none"||!!i.deco.st.length||!!i.mark.s.length||!!i.wipe.length||!!i.zy?.some(q=>q.t.trim());
// Kaydedilmemiş ya da telefona indirilmemiş iş. Örnek fotoğrafla yapılan denemeler sayılmaz.
const kirli=i=>!i.ornek&&!!i.w&&(!!i.made||(i.video&&!!i.out)||degisti(i)||!plain(i.geo)||i.speed!==1||i.mute)&&i.kayit!==snap(i)&&!(i.koken&&!degisti(i)&&plain(i.geo)&&items.some(x=>x!==i&&x.koken===i.koken&&x.alet===i.alet&&x.kayit));
const emanet=()=>items.some(i=>kirli(i)||(i.video&&i.state==="run")||i.dilim?.yeni)||(typeof Studio!=="undefined"&&Studio.degisti);
let yalniz=null; const own=l=>{ if(yalniz) return l.filter(x=>yalniz.includes(x)); const k=l.filter(x=>!x.ornek); return k.length?k:l; }; // denenen örnek, kişinin kolajına ya da PDF'ine karışmasın
addEventListener("beforeunload",e=>{ if(emanet()){ e.preventDefault(); e.returnValue=true; } });
const clock=t=>`${Math.floor(t/60)}:${(t%60).toFixed(1).padStart(4,"0")}`;
function select(it){ if(cur&&cur!==it&&$("tpanels")) tool=null; if(cur&&cur!==it) cur.say=null; cur=it; $("duzBaslik").textContent="Düzenleniyor: "+it.file.name; showOrig(false); crop=null; setBrush(false); shown=""; setZoom(false); render(it); }
function progress(it){
  if(it===cur&&!quiet(it)){ $("prog").value=it.p; if(it.state==="run") $("msg").textContent=(it.video?"Video işleniyor, uygulamayı kapatma: %":it.set.ai?"Yapay zekâ çalışıyor: %":"Hazırlanıyor: %")+Math.round(it.p*100)+(it.left>3?`, yaklaşık ${it.left>90?Math.round(it.left/60)+" dakika":Math.round(it.left)+" saniye"} kaldı`:""); }
}
function media(tag,src){ const m=document.createElement(tag); if(tag==="video"){m.playsInline=true;m.preload="auto";m.loop=false}else m.alt=""; m.src=src; if(tag==="video"&&ios) m.load(); return m; }
function render(it){ if(it===cur){ kayCiz(); perCiz(); }
  strip();
  if(it!==cur) return;
  const i=cur, calm1=quiet(i), working=!calm1&&(i.state==="wait"||i.state==="run"), hasOut=!!i.out, broken=i.state==="error"&&!i.w;
  const pv=!!i.pv&&!i.live&&(i.video?!working&&(i.dirty||!hasOut):!!i.dirty);
  $("work").classList.toggle("cropping",!!crop); $("name").textContent=i.file.name;
  $("dims").textContent=!i.w?"":hasOut&&!pv?`${i.from.join("×")} → ${i.W}×${i.H} piksel`:`${dims(i).join("×")} piksel`;
  const [dw,dh]=!i.w?[3,2]:pv?[i.pv.width,i.pv.height]:hasOut&&!i.live?[i.W,i.H]:i.video?dims(i):[i.w,i.h];
  $("frame").style.setProperty("--ar",dw/dh); yerAc();
  const kirpma=!$("cropbar").hidden; $("frame").hidden=!!crop; $("cropper").hidden=$("cropbar").hidden=!crop; if(kirpma!==!!crop) setTimeout(odak,0,crop?document.querySelector("#cropbar input:checked,#cropbar input"):$("crop").offsetParent?$("crop"):document.querySelector("[name=tab]:checked"));
  controls(i,i.video&&working);

  const kaynak=!!i.once&&!degisti(i)&&plain(i.geo),oncesi=()=>{ const m=media("img",i.once); m.className="kaynak"; return m; };
  // Görüntü alanını yalnızca içerik değişince yenile
  const mode=(kaynak?"k":"")+(broken?"broken:"+i.url:i.live?"live":pv?"pv"+i.pvid:hasOut?i.out:"orig:"+i.url+(i.still?JSON.stringify(i.geo):""));
  if(shown!==mode){
    shown=mode; $("after").replaceChildren(); $("before").replaceChildren(); $("player").hidden=true;
    if(broken){}
    else if(i.live) $("after").append(i.live);
    else if(pv){ $("after").append(i.pv); $("before").append(kaynak?oncesi():i.pvb); }
    else if(hasOut){
      const t=i.video?"video":"img",a=media(t,i.out),b=kaynak?oncesi():media(t,i.cmp||i.url);
      $("after").append(a); if(i.video) sync(a,b,i); else $("before").append(b);
    } else if(i.still) $("after").append(place(i.still,i.still.width,i.still.height,i.geo));
    else if(!i.video) $("after").append(media("img",i.url));
  }
  $("after").classList.toggle("checker",!i.video&&i.set.bg==="clear"&&(hasOut||pv));
  const compare=!i.live&&!broken&&(hasOut||pv),farkli=compare&&(kaynak||degisti(i)); if(!farkli||crop||brushing) showOrig(false); $("ba").hidden=!farkli||!!crop||!!brushing;
  $("frame").classList.toggle("busy",!compare); $("split").disabled=!compare;
  $("prog").hidden=!working; $("prog").value=i.p;
  const m=$("msg"); m.className=i.state==="error"?"err":"";
  if(i.state==="error") m.textContent=i.error;
  else if(i.say){ m.className=i.say.bad?"err":""; m.textContent=i.say.m; }
  else if(working&&i.state==="wait") m.textContent=i.w&&items.some(q=>q!==i&&q.video&&q.state==="run")?"Önce video bitecek, sonra bu fotoğraf hazırlanacak.":!i.w?(i.video?"Video açılıyor":"Fotoğraf açılıyor"):i.rush?"Tam boy hazırlanıyor":"Hazırlanıyor";
  else if(working) progress(i);
  else if(brushing) m.textContent=brushTip();
  else if(i.video&&(i.dirty||!hasOut)) m.textContent=tool==="zamanli"?"Yazıların bitince Videoyu hazırla düğmesine dokun.":"Şimdilik tek kare görüyorsun. Ayarların bitince İşle düğmesine dokun, yaklaşık video süresi kadar sürer.";
  else if(beyazladi(i)) m.textContent="Zemin beyaz oldu. Saydam hâli için Geri al düğmesine dokun.";
else m.textContent=i.drop>.05?`Video hazır ama karelerin %${Math.round(i.drop*100)} kadarı atlandı. ${i.set.scale>1?"Büyütmeyi 1× yapıp":"Açık uygulamaları kapatıp"} tekrar dene.`
    :(i.note||i.tip?[i.note,i.tip].filter(Boolean).join(" ").trim():i.video?"Video hazır.":"")+(i.shrunk?" Fotoğraf çok büyüktü, biraz küçültüldü.":"");
  const again=!i.video&&i.state==="error"&&!!i.w; $("run").hidden=!i.w||!(i.video||again); $("run").disabled=!!crop; $("run").textContent=again?"Tekrar dene":working?"Durdur":hasOut?"Tekrar işle":"İşle";
  $("run").className="btn"+(!again&&(working||hasOut&&!i.dirty)?" alt":"");
  if(narrow.matches&&i.video&&!working){ $("run").textContent="İşle"; if(hasOut&&!i.dirty) $("run").hidden=true; }
  $("save").hidden=again||i.video&&(!hasOut||(narrow.matches&&(i.dirty||working))); $("save").disabled=broken||!i.w||!!crop||!!i.rush||(i.video&&(!hasOut||working||!!i.dirty));
  $("down").hidden=$("save").hidden; $("down").disabled=$("save").disabled; $("studio").hidden=i.video; $("studio").disabled=broken||!i.w||!!crop||!!i.rush;
  $("zoom").disabled=!!brushing;
  $("share").hidden=ios||!canShare||broken||(i.video&&(!hasOut||working));
  $("applyAll").hidden=items.length<2; $("applyAll").disabled=!!crop;
  for(const b of document.querySelectorAll(".bar button")) b.disabled=b.id==="goHome"||b.hasAttribute("data-pick")?!!crop:b.disabled;
}
// Kaydırıcının dolu kısmı. Eksi değer alanlarda ortadan başlar.
function paintRange(x){ const a=+x.min||0,b=+x.max||0,p=v=>b>a?(v-a)/(b-a)*100:0,q=v=>`calc(${p(v)}% + ${(11-p(v)*.22).toFixed(2)}px)`,z=a<0?0:a,v=+x.value; x.style.setProperty("--a",a<0?q(Math.min(z,v)):"0%"); x.style.setProperty("--b",q(Math.max(z,v))); }
document.addEventListener("input",e=>{ if(e.target.type==="range") paintRange(e.target); });
// Telefonda ayar çubukları yalnızca yana sürükleyince değişir. Listeyi kaydırırken çubuğa değmek değeri bozmaz.
if(touch){ document.documentElement.classList.add("dokun"); let d=null;
  const send=(x,n)=>x.dispatchEvent(new Event(n,{bubbles:true}));
  addEventListener("pointerdown",e=>{ if(d||!e.isPrimary) return; const l=e.target.closest?.("label.ctl"),x=l?.querySelector("input[type=range]"); if(!x||x.disabled) return; d={x,id:e.pointerId,X:e.clientX,Y:e.clientY,v:+x.value,on:false}; });
  addEventListener("pointermove",e=>{ if(!d||e.pointerId!==d.id) return; const dx=e.clientX-d.X,dy=e.clientY-d.Y;
    if(!d.on){ if(Math.abs(dy)>10&&Math.abs(dy)>=Math.abs(dx)){ d=null; return; } if(Math.abs(dx)<8||Math.abs(dx)<Math.abs(dy)*1.3) return; d.on=true; d.X+=Math.sign(dx)*8; d.x.classList.add("tut"); }
    d.enc=Math.max(d.enc||0,Math.abs(e.clientX-d.X)); if(d.enc<20&&Math.abs(e.clientY-d.Y)>30&&Math.abs(e.clientY-d.Y)>Math.abs(e.clientX-d.X)*1.3) return birak(); // daha yana gitmeden aşağı döndü: kişi listeyi kaydırıyor
    if(d.x.disabled) return; const x=d.x,o=x.value; x.value=d.v+(e.clientX-d.X)/Math.max(60,x.getBoundingClientRect().width-22)*(x.max-x.min); if(x.value!==o) send(x,"input"); });
  const end=e=>{ if(!d||e.pointerId!==d.id) return; const q=d; d=null; if(q.on){ q.x.classList.remove("tut"); send(q.x,"change"); } };
  const birak=()=>{ const q=d; d=null; if(!q?.on) return; q.x.classList.remove("tut"); if(+q.x.value!==q.v){ q.x.value=q.v; send(q.x,"input"); } send(q.x,"change"); }; // değer eski yerine döner
  addEventListener("pointerup",end); addEventListener("pointercancel",e=>{ if(d&&e.pointerId===d.id) birak(); }); }
// Etiketin içindeki sayı kutusu çubuğun adını kapıyor; ekran okuyucu için ad ayrıca verilir
function gecKur(){ document.querySelectorAll("label.ctl").forEach(l=>{ const x=l.querySelector("input[type=range]"),s=l.querySelector("span"); if(x&&s) x.setAttribute("aria-label",s.firstChild.textContent.trim()); }); webpBak(); } // yalnız düzenleyicide gerekir: ilk görüntüden sonra, fotoğraf açılmadan önce çalışır (index.html)
const odak=e=>e?.focus({preventScroll:true});
// Filtre düğmelerinde dosyanın kendi küçük hali görünür
function swatches(it){
  if(!it.still||document.querySelector("[name=tab]:checked").value!=="renk"||swatches.it===it) return; swatches.it=it;
  chain=chain.then(async()=>{ if(swatches.it!==it) return;
    try{ const e=getEngine(),S=it.still,W=120,H=104,k=Math.max(W/S.width,H/S.height),[c,x]=newCanvas(W,H); x.drawImage(S,(W-S.width*k)/2,(H-S.height*k)*.3,S.width*k,S.height*k);
      for(const b of $("presets").children){ await e.still(c,W,H,W,H,{...START,sharp:0,noise:0,color:0,...PRESETS[b.dataset.n]},[0,1,1,0],()=>{}); const y=b.firstChild.getContext("2d"); y.clearRect(0,0,W,H); y.drawImage(e.canvas,0,0,W,H); } swatches.re=0; }
    catch(x){ swatches.it=null; if(koptu()&&(swatches.re|=0)<3){ setTimeout(()=>{ if(cur) swatches(cur); },MOLA[swatches.re++]); return; } console.error(x); } });
}
const pick=(n,v)=>document.querySelectorAll(`[name=${n}]`).forEach(r=>r.checked=r.value===String(v));
// Senâ'nın Yeri: yüz rötuşunun bütün ayarları. Doğal: hiçbiri yarıyı çok geçmeyen, makyajsız başlangıç
const SENA0={leke:0,par:0,skin:0,eye:0,teeth:0,gl:0,lip:0,red:false},DOGAL={...SENA0,leke:.6,par:.35,skin:.3,eye:.4,teeth:.3,gl:.2},senaMi=(i,q)=>Object.keys(q).every(k=>(i.set[k]||0)==(q[k]||0));
const look=x=>Object.keys(LOOK).map(k=>x[k]||0).join();
function controls(i,lock){
  document.querySelectorAll(".side [data-p] input,.side [data-p] button,#clear").forEach(x=>x.disabled=lock||!!crop||!i.w);
  document.querySelectorAll("[data-k]").forEach(x=>{ const v=Math.round(i.set[x.dataset.k]*100); x.value=v; x.parentElement.querySelector("output").textContent=v; });
  pick("scale",i.set.scale); pick("fmt",i.set.fmt); pick("speed",i.speed); pick("tpos",i.text.pos); pick("tcol",i.text.col);
  for(const b of $("presets").children) b.setAttribute("aria-pressed",look(PRESETS[b.dataset.n])===look(i.set)); swatches(i);
  rkGoster(); pick("face",i.set.face); pick("lipc",i.set.lipc); $("lipbox").hidden=!i.set.lip; $("red").checked=!!i.set.red; $("senaDogal").setAttribute("aria-pressed",senaMi(i,DOGAL)); $("senaSil").disabled=$("senaSil").disabled||senaMi(i,SENA0); pick("bg",i.set.bg); $("bgc").value=i.set.bgc; $("bgcbox").hidden=i.set.bg!=="color"; $("bgpick").hidden=i.set.bg!=="photo"; $("bgpick").textContent=i.bgi?"Başka fotoğraf seç":"Arka plan fotoğrafını seç"; pick("art",i.set.art); pick("mb",i.set.mb); if(document.activeElement!==$("wm")) $("wm").value=i.deco.wm||""; toolView();
  $("tYuz").hidden=$("tArka").hidden=i.video; const tab=document.querySelector("[name=tab]:checked"); if(i.video&&(tab.value==="yuz"||tab.value==="arka")){ const n=document.querySelector("[name=tab][value=net]"); n.checked=true; n.onchange(); }
  $("kbbox").hidden=$("clrbox").hidden=$("pngsoz").hidden=i.video; $("stab").checked=i.set.stab; if(document.activeElement!==$("kb")) $("kb").value=i.set.kb||"";
  if(!lock&&!crop&&i.w) wipeLabels(); const own=[...$("presets").children].find(b=>b.getAttribute("aria-pressed")==="true"); $("fsave").disabled=$("fsave").disabled||!!own; $("fdel").disabled=$("fdel").disabled||!own||!(own.dataset.n in mine);
  $("fmtbox").hidden=i.video; $("vidopts").hidden=!i.video; $("mute").checked=i.mute;
  $("ai").checked=i.set.ai; $("aibox").hidden=i.video; $("aikbox").hidden=!i.set.ai;
  fixView(i);
  pick("fr",i.deco.frame); pick("mk",i.mark.kind); undoState(); handles();
  $("mclear").disabled=$("mclear").disabled||!i.mark.s.length;
  const st=i.deco.st[i.sel]; $("ssize").disabled=$("ssize").disabled||!st; $("sdel").disabled=$("sdel").disabled||!st; { const e=$("ssize"); if(e.st!==st){ e.st=st; e.max=60; } if(st) e.max=Math.max(+e.max,Math.ceil(st.s*100)); } /* sürüklerken çubuğun ucu kaymasın */ if(st) $("ssize").value=st.s*100;
  if(plain(i.geo)) $("reset").disabled=true;
  $("tilt").value=i.geo.a; $("oTilt").textContent=i.geo.a.toLocaleString("tr")+"°";
  if($("text").value!==i.text.t) $("text").value=i.text.t;
  $("tsize").value=i.text.size*100; $("oSize").textContent=Math.round(i.text.size*100);
  $("trim").hidden=!(i.end&&i.dur>.5);
  if(i.end){ for(const k of ["start","end"]){ $(k).max=i.dur; $(k).value=i[k]; } $("oStart").textContent=clock(i.start); $("oEnd").textContent=clock(i.end); }
  document.querySelectorAll(".side input[type=range]").forEach(paintRange);
}
const label=it=>it.state==="error"?"Hata":it.video?({wait:"Sırada",run:"İşleniyor"}[it.state]||""):it.still?"":"Açılıyor";
const gkAn=it=>JSON.stringify([it.geo,it.deco.st,it.wipe,it.mark,it.set.face]),gkOz=it=>JSON.stringify([it.wipe,it.mark.s.length,it.set.face]);
function gkYap(it,c,W,H,an){ if(!gizli(it)||an!==gkAn(it)||!it.wipe.every((_,n)=>it.wipes.has(wipeKey(it,n)))) return; it.gk=place(c,W,H,newGeo(),undefined,Math.min(1,200/Math.max(W,H))).toDataURL("image/jpeg",.7); it.gkst=JSON.stringify(it.deco.st); it.gkan=an; it.gkoz=gkOz(it); if(it.yid&&!it.yt) yarimSor(); } // silme bitmeden küçük resim alınmaz
const gizli=it=>it.mark.s.length||veiled(it)||it.deco.st.length||it.wipe.length||!plain(it.geo),kapak=it=>gizli(it)?it.gk||"":it.look||it.thumb; // gizlenen yer küçük resimde de gizli kalır
const gizIz=i=>gizli(i)?i.mark.s.reduce((n,s)=>n+s.p.length,0)+"."+i.mark.s.length+"."+veiled(i)+"."+i.deco.st.map(s=>[s.e,s.x,s.y,s.s].join()).join("|"):""; // kopya çıkarılırken neyin gizli olduğu; sonradan gizlenen yer eski kopyada açıktır
function strip(){ grid(); topluCiz();
  $("downAll").hidden=$("saveAll").hidden=items.filter(x=>x.out||(!x.video&&x.still)).length<2;
  const box=$("strip"); box.hidden=items.length<2; if(box.hidden) return;
  while(box.children.length<items.length){
    const it=items[box.children.length],b=document.createElement("button");
    b.title=it.file.name; b.setAttribute("aria-label",it.file.name);
    b.onclick=()=>select(it); b.append(document.createElement("span")); box.append(b);
  }
  items.forEach((it,n)=>{
    const b=box.children[n]; b.setAttribute("aria-current",it===cur);
    const src=gizli(it)?it.gk:it.thumb; let im=b.querySelector("img");
    if(!src) im?.remove(); else if(im?.getAttribute("src")!==src){ if(!im){ im=new Image(); im.alt=""; im.decoding="async"; b.prepend(im); } im.src=src; }
    b.querySelector("span").textContent=label(it);
  });
}
function sync(a,b,it){
  b.muted=true; const seek=$("seek"),btn=$("toggle"); $("player").hidden=false; btn.textContent="Oynat"; seek.value=0;
  const {g,from,speed,len:real}=it.used, src=()=>a.currentTime*speed+from;
  if(plain(g)) $("before").append(b);
  else{
    const c=document.createElement("canvas"); $("before").append(c);
    const draw=()=>{ if(!c.isConnected) return; if(b.readyState>1) place(b,it.w,it.h,g,c); b.requestVideoFrameCallback(draw); };
    b.onloadeddata=b.onseeked=()=>place(b,it.w,it.h,g,c); b.requestVideoFrameCallback?.(draw);
  }
  b.currentTime=from;
  const len=()=>isFinite(a.duration)&&a.duration?a.duration:real;
  btn.onclick=()=>{ if(a.paused){b.playbackRate=speed;b.currentTime=src();a.play();b.play().catch(()=>{})}else{a.pause();b.pause()} };
  a.onplay=()=>btn.textContent="Duraklat";
  a.onpause=()=>{btn.textContent="Oynat";b.pause()};
  paintRange(seek); a.ontimeupdate=()=>{ seek.value=a.currentTime/len(); paintRange(seek); if(!b.seeking&&Math.abs(src()-b.currentTime)>(a.paused?.05:.35)) b.currentTime=src(); };
  seek.oninput=()=>{ a.currentTime=seek.value*len(); b.currentTime=src(); };
}
// Geri al / yinele
const KEEP=["set","geo","text","deco","mark","wipe","speed","mute","start","end","zem","zy"];
let zemNo=0; function zemKoy(it,c){ it.zem=Date.now().toString(36)+zemNo++; it.zemler={...it.zemler,[it.zem]:c}; const k=Object.keys(it.zemler); if(k.length>(touch?3:6)){ const e=k[0],q=it.zemler[e]; q.toBlob(b=>{ if(b){ (it.zemB||={})[e]=b; delete it.zemler[e]; } },"image/png"); } it.bgi=c; } // bellek dolmasın diye eskiler sıkıştırılır
async function zemAc(it,z){ const b=await createImageBitmap(it.zemB[z]),c=place(b,b.width,b.height,newGeo()); b.close(); it.zemler={...it.zemler,[z]:c}; for(const e of Object.keys(it.zemler)) if(e!==z&&e!==it.zem&&it.zemB[e]) delete it.zemler[e]; }
function snap(it){ return JSON.stringify(Object.fromEntries(KEEP.map(k=>[k,it[k]]))); }
function commit(it){ clearTimeout(it.lt); yarimSor(); const q=snap(it); if(q===it.hist[it.hi]) return; it.hist=it.hist.slice(Math.max(0,it.hi-60),it.hi+1); it.hist.push(q); it.hi=it.hist.length-1; if(it===cur) undoState(); }
function log(it){ clearTimeout(it.lt); it.lt=setTimeout(()=>commit(it),350); }
const locked=i=>!!crop||(i.video&&(i.state==="run"||i.state==="wait"))||!i.w;
function undoState(){ $("undo").disabled=locked(cur)||!cur.hi; $("redo").disabled=locked(cur)||cur.hi>=cur.hist.length-1; }
async function step(d){ const it=cur; if(!it||locked(it)) return; if(it.adimda) return void it.adimda.push(d); commit(it); const q=it.hist[it.hi+d]; if(!q) return; const z=JSON.parse(q).zem; let bek=[]; if(z&&!it.zemler?.[z]&&it.zemB?.[z]){ const su=it.hist[it.hi]; it.adimda=bek; try{ await zemAc(it,z); }catch(e){ console.warn("arka plan",e); } finally{ it.adimda=null; } if(it!==cur||locked(it)||snap(it)!==su) return; /* beklerken yapılan değişiklik kaybolmaz */ } it.hi+=d; it.zem=it.zy=undefined; Object.assign(it,JSON.parse(it.hist[it.hi])); if(it.zemler) it.bgi=it.zem?it.zemler[it.zem]||it.bgi:null; changed(); undoState(); for(const e of bek) step(e); }
$("undo").onclick=()=>step(-1); $("redo").onclick=()=>step(1);
addEventListener("keydown",e=>{ if(e.key==="Escape"&&crop) $("cropCancel").click(); });
addEventListener("keydown",e=>{ if(!(e.ctrlKey||e.metaKey)||$("work").hidden||e.target.type==="text"||document.querySelector("dialog[open]")) return; const k=e.key.toLowerCase();
  if(k==="z"||k==="y"){ e.preventDefault(); step(k==="y"||e.shiftKey?1:-1); } });
const bicimsiz=q=>q.replace(/"fmt":"\w+"/,""),elsiz=i=>!!i.ham&&(i.ham===snap(i)||(!!i.alfa&&i.set.fmt!=="jpeg"&&bicimsiz(i.ham)===bicimsiz(snap(i)))); // yalnızca PNG ya da WebP seçmek düzenleme sayılmaz
const beyazladi=i=>!!i.ham&&!!i.alfa&&i.set.bg!=="clear"&&!elsiz(i); // saydam açılan resim düzenlenince zemini beyaz olur
function changed(){
  const it=cur; it.say=null; showOrig(false); log(it); if(!it.made) for(const k of it.fmtOto?["q"]:["fmt","q"]) defaults[k]=it.set[k]; // yalnız dosya biçimi sonraki fotoğrafa taşınır, görüntü ayarları taşınmaz
  calm(it); if(it.video){ if(it.out||it.state==="run") it.dirty=true; render(it); preview(it); return; }
  soon(it);
}
const calm=it=>{ if(it.video&&it.state==="error"&&it.w) it.state=it.out?"done":"ready"; }; // ayar değişince eski hata yazısı kalmasın
// Önce küçük ön izleme, parmak durunca tam boy
function soon(it){ if(it.gk&&it.gkoz!==gkOz(it)) it.gk=""; it.dirty=true; it.ver++; it.state="wait"; it.p=0; render(it); if(it.still) preview(it); plan(it); }
const later=it=>it.rush||(it.made&&it.ham&&it.ham===snap(it))?30:settled(it)?(touch?-1:1100):(touch?600:350); // telefonda tam boy yalnızca Kaydet, İndir ya da bir araç isteyince hazırlanır
const plan=it=>{ clearTimeout(it.timer); const ms=it.still?later(it):0; if(ms>=0) it.timer=setTimeout(()=>enqueue(it),ms); };
const RKAD=["Kırmızı","Turuncu","Sarı","Yeşil","Turkuaz","Mavi","Mor","Pembe"],rkGoster=()=>{ const s=cur?.set.rk,r=+val("rkr"); $("rkAd").textContent=RKAD[r]; document.querySelectorAll("[data-rk]").forEach(x=>{ const v=Math.round((s?s[r*3+ +x.dataset.rk]:0)*100); x.value=v; x.parentElement.querySelector("output").textContent=v; paintRange(x); }); document.querySelectorAll("[name=rkr]").forEach((x,i)=>x.nextElementSibling.classList.toggle("var",!!s&&[0,1,2].some(j=>s[i*3+j]))); };
document.querySelectorAll("[name=rkr]").forEach(r=>r.onchange=rkGoster);
document.querySelectorAll("[data-rk]").forEach(x=>x.oninput=()=>{ const a=cur.set.rk?[...cur.set.rk]:Array(24).fill(0); a[+val("rkr")*3+ +x.dataset.rk]=x.value/100; cur.set.rk=a.some(v=>v)?a:0; changed(); });
document.querySelectorAll("[data-k]").forEach(x=>x.oninput=()=>{cur.set[x.dataset.k]=x.value/100;changed()});
const radio=(n,f)=>document.querySelectorAll(`[name=${n}]`).forEach(r=>r.onchange=()=>{f(r.value);changed()});
radio("scale",v=>cur.set.scale=+v); radio("fmt",v=>{ cur.set.fmt=v; cur.fmtOto=false; }); radio("speed",v=>cur.speed=+v);
radio("face",v=>cur.set.face=v); radio("lipc",v=>cur.set.lipc=v); $("red").onchange=e=>{ cur.set.red=e.target.checked; changed(); }; radio("bg",v=>{ cur.set.bg=v; if(v==="photo"&&!cur.bgi) $("bgfile").click(); }); radio("art",v=>cur.set.art=+v); radio("mb",v=>cur.set.mb=+v);
$("senaDogal").onclick=()=>{ Object.assign(cur.set,senaMi(cur,DOGAL)?SENA0:DOGAL); changed(); }; $("senaSil").onclick=()=>{ Object.assign(cur.set,SENA0); changed(); }; $("senaGit").onclick=()=>{ document.querySelector("[name=tab][value=arac]").click(); showTool("sena"); };
$("bgpick").onclick=()=>$("bgfile").click();
$("bgfile").onchange=async e=>{ const f=e.target.files[0],it=cur; e.target.value=""; if(!f) return; try{ const b=await resimAc(f,PHOTO_MAX); if(!it.zem&&it.hi&&JSON.parse(it.hist[it.hi]).set.bg==="photo"&&JSON.parse(it.hist[it.hi-1]).set.bg!=="photo") it.hi--; /* fotoğraf seçilmeden önceki boş adım */ zemKoy(it,place(b,b.width,b.height,newGeo(),undefined,Math.min(1,2400/Math.max(b.width,b.height)))); b.close(); if(it===cur) changed(); else soon(it); }catch(h){ toast(h.sade?h.message:"Bu fotoğraf açılamadı."); } };
$("wm").oninput=e=>{ cur.deco.wm=e.target.value; changed(); }; $("bgc").oninput=e=>{cur.set.bgc=e.target.value;changed()};
radio("tpos",v=>cur.text.pos=v); radio("tcol",v=>cur.text.col=v);
$("stab").onchange=e=>{cur.set.stab=e.target.checked;changed()}; $("kb").onchange=e=>{ const n=parseInt(e.target.value,10)||0; cur.set.kb=n?clamp(n,5,99999):0; e.target.value=cur.set.kb||""; changed(); }; $("kb").onkeydown=e=>{ if(e.key==="Enter") e.target.blur(); };
$("ai").onchange=e=>{cur.set.ai=e.target.checked;changed()};
$("mute").onchange=e=>{cur.mute=e.target.checked;changed()};
/* yazı */ $("text").oninput=e=>{cur.text.t=e.target.value;changed()};
$("tsize").oninput=e=>{cur.text.size=e.target.value/100;changed()};
$("tilt").oninput=e=>{kadraj(cur,{...cur.geo,a:+e.target.value});changed()};
document.querySelectorAll("[name=tab]").forEach(r=>r.onchange=()=>{ if(document.activeElement?.name==="tab") odak(r); document.querySelectorAll("[data-p]").forEach(p=>p.hidden=p.dataset.p!==r.value); setBrush(false); tool=null; toolView(); handles(); document.querySelector(".panels").scrollTop=0; r.parentElement.scrollIntoView({block:"nearest",inline:"center"}); layout(); cur&&swatches(cur); if(r.value==="arka"&&cur&&!cur.video) YUKLU.then(()=>AI.ready()); });
// Dar ekranda İndir üst çubuğa, yakınlaştırma fotoğrafın üstüne taşınır; diğer işlemler Çıktı bölümünde durur
const narrow=matchMedia("(max-width:900px),(max-height:520px)"),home=[...$("acts").children];
function layout(){ const n=narrow.matches,tab=document.querySelector("[name=tab]:checked").value;
  if(n!==layout.on){ layout.on=n; if(n){ document.querySelector(".bar").append($("run"),$("down"),$("save")); document.querySelector(".stage").append($("zoom")); } else{ $("acts").append(...home); document.querySelector(".side").append($("run"),$("save"),$("down")); } }
  $("acts").hidden=n&&tab!=="cikti"; }
narrow.addEventListener("change",()=>{ layout(); cur&&render(cur); }); layout();
// Öncesi ve Yakınlaştır fotoğrafa değecekse altta onlara yer ayrılır, değmeyecekse fotoğraf küçülmez
function yerAc(){ const s=document.querySelector(".stage"),W=s.clientWidth,H=s.clientHeight,ar=+$("frame").style.getPropertyValue("--ar")||1.5; if(!W||!H) return; const w=Math.min(W,H*ar); s.classList.toggle("ayir",(H-w/ar)/2<60&&(W-w)/2<132); }
new ResizeObserver(()=>{ yerAc(); cur&&handles(); brushing==="wipe"&&draft.length&&taslak(); }).observe(document.querySelector(".stage"));
/* Tek dokunuşla düzeltme */
const wear=(it,q)=>{ Object.assign(it.set,q); it.auto||={}; for(const k in q) (it.auto[k]||=[]).push(q[k]); if(it===cur) changed(); else{ log(it); if(it.video){ if(it.out) it.dirty=true; preview(it); } else soon(it); } };
function fixView(i){ const box=$("fixes"),f=i.fix; $("fix").disabled=$("fix").disabled||!i.still||!!i.fixing; $("fix").querySelector("span").textContent=i.fixing?"Fotoğrafa bakılıyor":f?"Yeniden düzelt":"Benim için düzelt"; box.hidden=!f; $("fixnote").textContent=i.fixsay||"";
  if(box.f!==f){ box.f=f; box.replaceChildren(); if(f) for(const [n,q,c] of f.sets){ const b=document.createElement("button"); b.append(c,n); b.onclick=()=>{ if(cur.fix===f) wear(cur,q); }; box.append(b); } }
  if(f) [...box.children].forEach((b,n)=>{ const q=f.sets[n][1]; b.disabled=$("fix").disabled; b.setAttribute("aria-pressed",Object.keys(q).every(k=>q[k]===i.set[k])); }); }
$("fix").onclick=()=>{ const it=cur; if(it.fixing||!it.still) return; it.fixing=true; it.fixsay=""; render(it);
  chain=chain.then(async()=>{ await breathe();
    try{ const S=it.still,k=Math.min(1,900/Math.max(S.width,S.height)),big=place(S,S.width,S.height,it.geo),m=Duzelt.measure(big,grain(big,big.width,big.height)),c=Duzelt.small(big,320),lv=measure(c,c.width,c.height); lv[3]=m.noise*.5;
      const draw=async q=>{ const e=getEngine(); await e.still(c,c.width,c.height,c.width,c.height,{...START,...q,noise:0,sharp:0},lv,()=>{}); return e.canvas; };
      const r=await Duzelt.choose(m,async q=>Duzelt.small(await draw(q),256));
      for(const s of r.sets){ const W=168,H=126,[t,x]=newCanvas(W,H),e=await draw(s[1]),z=Math.max(W/e.width,H/e.height); x.drawImage(e,(W-e.width*z)/2,(H-e.height*z)*.3,e.width*z,e.height*z); s[2]=t; }
      it.fix=r; const l=r.said.slice(0,3).join(", "); it.fixsay=l?l[0].toLocaleUpperCase("tr")+l.slice(1)+".":"Fotoğraf zaten iyi görünüyor, az dokunuldu."; if(m.blur>.9&&!it.video) it.fixsay+=" Çok bulanık; aşağıdaki yapay zekâ ile netleştirmeyi de deneyebilirsin.";
      it.fixing=false; wear(it,r.sets[1][1]);
    }catch(x){ console.error(x); it.fixing=false; it.fixsay="Fotoğraf incelenemedi. Tekrar dene."; render(it); } }); };
/* Filtreler ve kişinin kendi filtreleri */
const mine={}; try{ const q=JSON.parse(localStorage.getItem("filtrelerim")||"{}"); for(const n in q) if(!(n in PRESETS)) mine[n]=Object.fromEntries(Object.keys(LOOK).map(k=>[k,clamp(+q[n][k]||0,-1,1)])); }catch{}
function addPreset(n){ const b=document.createElement("button"); b.dataset.n=n; b.append(Object.assign(document.createElement("canvas"),{width:120,height:104}),n); b.onclick=()=>{Object.assign(cur.set,LOOK,PRESETS[n]);changed()}; $("presets").append(b); }
Object.assign(PRESETS,mine); for(const n in PRESETS) addPreset(n);
function keepMine(){ try{ localStorage.setItem("filtrelerim",JSON.stringify(mine)); return true; }catch{ $("msg").textContent="Tarayıcı kaydetmeye izin vermiyor. Filtre yalnızca bu oturumda kalır."; return false; } }
$("fsave").onclick=()=>{ let k=1; while("Filtrem "+k in PRESETS) k++; const n="Filtrem "+k; PRESETS[n]=mine[n]=Object.fromEntries(Object.keys(LOOK).map(q=>[q,cur.set[q]||0])); addPreset(n); swatches.it=null; render(cur); if(keepMine()) $("msg").textContent=n+" kaydedildi. Sonraki fotoğraflarda da kullanabilirsin."; $("presets").lastChild.scrollIntoView({block:"nearest",inline:"center"}); };
$("fdel").onclick=()=>{ const b=[...$("presets").children].find(b=>b.getAttribute("aria-pressed")==="true"),n=b?.dataset.n; if(!(n in mine)) return; delete mine[n]; delete PRESETS[n]; b.remove(); keepMine(); render(cur); };
/* Çıkartmalar */
radio("fr",v=>cur.deco.frame=v); radio("mk",v=>cur.mark.kind=v);
for(const e of ["❤️","😍","😂","😎","🥳","👍","🌸","⭐","✨","🎉","🎂","🌙","☀️","🔥","👑","🐱","🦋","💐"]){
  const b=document.createElement("button"); b.textContent=e; b.setAttribute("aria-label",e+" ekle");
  b.onclick=()=>{ const n=cur.deco.st.length; cur.deco.st.push({e,x:.5+(n%3-1)*.12,y:.5+(n%2)*.12,s:.2}); cur.sel=n; changed(); }; $("emoji").append(b);
}
$("ssize").oninput=e=>{ cur.deco.st[cur.sel].s=e.target.value/100; changed(); };
$("sdel").onclick=()=>{ cur.deco.st.splice(cur.sel,1); cur.sel=cur.deco.st.length-1; changed(); };
function handles(){
  const box=$("stickers"); if(!cur) return;
  const on=!document.querySelector("[data-p=yazi]").hidden&&!cur.live&&!crop&&!brushing&&cur.w&&!$("zoom").dataset.on;
  box.hidden=!on; if(!on||box.querySelector(".drag")) return;
  const had=box.contains(document.activeElement), r=$("frame").getBoundingClientRect(),m=Math.min(r.width,r.height); box.replaceChildren();
  cur.deco.st.forEach((q,n)=>{
    const b=document.createElement("button"),pos=()=>{b.style.left=q.x*100+"%";b.style.top=q.y*100+"%"}; const ex=q.s*m*.5/r.width,ey=q.s*m*.5/r.height; b.hidden=q.x<-ex||q.x>1+ex||q.y<-ey||q.y>1+ey; // tamamı kırpmanın dışında kalan
    b.textContent=q.e; b.setAttribute("aria-label",q.e+" çıkartması, ok tuşlarıyla taşı"); b.setAttribute("aria-pressed",n===cur.sel);
    b.style.width=q.s*m*1.35+"px"; b.style.font=`${q.s*m}px ${EMOJI}`; pos();
    b.onpointerdown=e=>{ e.stopPropagation(); if(b.onpointermove&&!e.isPrimary) return; cur.sel=n; b.setPointerCapture(e.pointerId); const f=$("frame").getBoundingClientRect(),dx=e.clientX-q.x*f.width,dy=e.clientY-q.y*f.height; let moved=false;
      b.onpointermove=p=>{ if(p.pointerId!==e.pointerId) return; moved=true; b.classList.add("drag"); q.x=clamp((p.clientX-dx)/f.width,0,1); q.y=clamp((p.clientY-dy)/f.height,0,1); pos(); };
      b.onpointerup=b.onpointercancel=p=>{ if(p.pointerId!==e.pointerId) return; b.onpointermove=null; b.classList.remove("drag"); if(moved) changed(); else render(cur); }; };
    b.onkeydown=e=>{ const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]; if(!d) return; e.preventDefault(); cur.sel=n; q.x=clamp(q.x+d[0]*.01,0,1); q.y=clamp(q.y+d[1]*.01,0,1); changed(); };
    box.append(b); if(had&&n===cur.sel) b.focus({preventScroll:true});
  });
}
addEventListener("resize",()=>cur&&handles());

/* Sansür ve silme fırçası. Silmede önce her yer boyanır, sonra hepsi birden silinir. */
let draft=[];
function wipeLabels(){ const on=brushing==="wipe",n=draft.length; $("erase").textContent=!on?"Silinecek yeri boya":n?"Boyananı sil":"Vazgeç"; $("erase").setAttribute("aria-pressed",on&&n>0); $("eclear").textContent=on&&n?"Boyamayı temizle":"Silmeleri kaldır"; $("eclear").disabled=!(on&&n)&&!cur?.wipe.length; }
const brushTip=()=>brushing==="wipe"?"Silmek istediğin her yeri boya, sonra Boyananı sil düğmesine dokun.":"Gizlemek istediğin yeri fotoğrafın üstünde boya.";
function setBrush(on){ const was=brushing; brushing=on; draft=[]; $("paint").onpointermove=$("paint").onpointerup=$("paint").onpointercancel=null; $("paint").width=1; $("paint").hidden=!on; $("frame").classList.toggle("painting",!!on); $("zoom").disabled=!!on; if((was||on)&&cur) render(cur); if(on&&cur&&(cur.state==="done"||quiet(cur))){ $("msg").className=""; $("msg").textContent=brushTip(); } $("brush").setAttribute("aria-pressed",on==="mark"); $("brush").textContent=on==="mark"?"Boyamayı bitir":"Boyamaya başla"; wipeLabels(); if(on) setZoom(false); handles(); }
$("brush").onclick=()=>setBrush(!brushing&&"mark"); $("erase").onclick=()=>{ if(brushing!=="wipe"){ AI.readyErase(); /* boyanırken model hazırlansın */ return setBrush("wipe"); } const s=draft; setBrush(false); if(s.length){ cur.wipe=[...cur.wipe,{s}]; changed(); } };
$("eclear").onclick=()=>{ if(draft.length) return setBrush("wipe"); cur.wipe=[]; changed(); };
$("mclear").onclick=()=>{ cur.mark.s=[]; changed(); };
const dolu=new WeakSet(); function taslak(){ const c=$("paint"),f=c.getBoundingClientRect(),x=c.getContext("2d"); c.width=Math.round(f.width); c.height=Math.round(f.height); if(!draft.length) return; const {m,W,z}=matrix(cur.w,cur.h,cur.geo),k=f.width/W; x.lineCap=x.lineJoin="round"; x.strokeStyle=x.fillStyle="#b9546a";
  for(const q of draft){ x.lineWidth=q.r*2*Math.max(cur.w,cur.h)*z*k; x.beginPath(); for(const p of q.p){ const s=m.transformPoint(new DOMPoint((p[0]-.5)*cur.w,(p[1]-.5)*cur.h)); x.lineTo(s.x*k,s.y*k); } if(q.p.length<2){ const s=m.transformPoint(new DOMPoint((q.p[0][0]-.5)*cur.w,(q.p[0][1]-.5)*cur.h)); x.lineTo(s.x*k+.01,s.y*k); } x.stroke(); if(dolu.has(q)){ x.closePath(); x.fill(); } } }
$("paint").onpointerdown=e=>{
  e.stopPropagation(); e.preventDefault(); if($("paint").onpointermove&&!e.isPrimary) return; /* ikinci parmak süren çizgiyi bozmaz */ const it=cur,c=$("paint"),f=c.getBoundingClientRect(),x=c.getContext("2d"),R=+$(brushing==="wipe"?"esize":"bsize").value/2,to=brushing;
  if(locked(it)) return;
  if(!draft.length||c.width!==Math.round(f.width)) taslak(); x.lineWidth=R*2; x.lineCap=x.lineJoin="round"; x.strokeStyle="#b9546a"; c.style.opacity=.7; if(e.isTrusted) c.setPointerCapture(e.pointerId);
  const {m,W,H,z}=matrix(it.w,it.h,it.geo),inv=m.inverse(),pts=[],scr=[];
  const add=q=>{ const X=q.clientX-f.left,Y=q.clientY-f.top; scr.push([X,Y]); const s=inv.transformPoint(new DOMPoint(X/f.width*W,Y/f.height*H));
    pts.push([+(s.x/it.w+.5).toFixed(4),+(s.y/it.h+.5).toFixed(4)]); if(pts.length===1){x.beginPath();x.moveTo(X,Y)} x.lineTo(X,Y); x.stroke(); };
  add(e); c.onpointermove=q=>q.pointerId===e.pointerId&&add(q);
  c.onpointerup=c.onpointercancel=b=>{ if(b.pointerId!==e.pointerId) return; c.onpointermove=c.onpointerup=c.onpointercancel=null; const q={r:+(R/f.width*W/z/Math.max(it.w,it.h)).toFixed(5),p:pts}; if(to==="wipe"){ if(it!==cur||brushing!==to) return; if(ringed(scr,R)){ x.fillStyle="#b9546a"; x.closePath(); x.fill(); dolu.add(q); } draft.push(q); wipeLabels(); return; } c.width=c.width; it.mark.s.push(q); if(it===cur) changed(); };
};

/* Araç ızgarası */
let tool=null; const topluCiz=()=>{ if(typeof Toplu!=="undefined") Toplu.ciz(); }; const JUMP={zemin:"arka"},FORV=["durum","zamanli","dikey","sabit","gif","ses","kucult","geri","bumerang","birles","muzik"],BOTH=["efekt","filigran"];
function toolView(){ const v=!!cur?.video; if(tool&&!BOTH.includes(tool)&&FORV.includes(tool)!==v) tool=null; $("thead").hidden=!tool; $("tsoz").hidden=!tool; $("tsoz").textContent=tool&&Kesfet.SOZ[tool]||""; $("photoTools").hidden=!!tool||v; $("videoTools").hidden=!!tool||!v; for(const b of $("tpanels").children){ b.hidden=b.dataset.t!==tool; if(!b.hidden) $("tname").textContent=b.dataset.title; } if(tool==="vesika") vbYaz(); if(tool==="dijital"&&$("dijT").value===dijOto) dijOto=$("dijT").value=AracPaylas.bugun(); kayCiz(); perCiz(); topluCiz(); if(typeof VideoPanel!=="undefined") VideoPanel.goster(); }
function showTool(n){ const eski=tool; if(brushing) setBrush(false); if(JUMP[n]){ document.querySelector(`[name=tab][value=${JUMP[n]}]`).click(); return; } tool=n; if(n==="perspektif") perKim=null; if(cur?.video&&n==="kucult"&&!cur.set.mb){ cur.set.mb=16; pick("mb",16); changed(); } if(cur?.video&&n==="sabit"&&!cur.set.stab){ cur.set.stab=true; $("stab").checked=true; changed(); } toolView(); document.querySelector(".panels").scrollTop=0; odak(n?$("tback"):eski&&[...document.querySelectorAll(`button[data-tool="${eski}"]`)].find(b=>b.offsetParent)); }
document.querySelectorAll("[data-tool]").forEach(b=>b.onclick=()=>showTool(b.dataset.tool)); $("tback").onclick=()=>showTool(null);
const photos=()=>own(items.filter(x=>!x.video&&x.still&&x.state!=="error"));
$("pdf").onclick=async()=>{ const kim=cur; let l,soz; try{ ({blob:l,soz}=await Toplu.topla("pdf")); }catch(e){ return toast(e.message); } job("PDF hazırlanıyor",async(it,say)=>{ give(await AracMedya.pdf(l,say,+val("pdfb")*1e6),stem(it)+".pdf"); return l.length+" sayfalık PDF hazır."+soz; },false,false,kim); };
$("slide").onclick=async()=>{ const kim=cur; let l,soz,ornek; const [W,H]=document.querySelector("[name=ssize2]:checked").value.split("x").map(Number),sec=+document.querySelector("[name=ssec]:checked").value; try{ const q=await Toplu.topla("slayt"); l=q.blob; soz=q.soz; ornek=q.l.every(i=>i.ornek); }catch(e){ return toast(e.message); }
  job("Slayt hazırlanıyor",async(it,say)=>{ const q=await AracMedya.slideshow(l,{W,H,sec,zoom:true},say,alive1); newClip(q,"slayt","Slayt videosu hazır."+soz,{ornek}); },true,false,kim); };
$("wav").onclick=()=>job("Ses ayrılıyor",async(it,say)=>{ const [f,x,y]=it.speed!==1?span(it):[it.file,it.start||0,it.end||it.dur],b=await AracMedya.audio(f,x,y,say); /* hız değiştiyse işlenmiş videonun sesi */ give(b,stem(it)+"-ses.wav"); return "Ses dosyası hazır."; });
document.querySelectorAll("[data-size]").forEach(b=>b.onclick=async()=>{ const it0=cur,[W,H]=b.dataset.size.split("x").map(Number),fill=document.querySelector("[name=fill]:checked").value; try{ await full(it0); }catch{ return; } if(cur!==it0) return;
  job("Boyut ayarlanıyor",async it=>{ const q=await createImageBitmap(it.blob),c=AracFoto.fit(q,W,H,fill); q.close(); await handOver(c,stem(it)+"-"+b.dataset.size+".png",{tip:b.textContent+" boyutu hazır: "+W+"×"+H+"."}); }); });
// Düzenlenmiş fotoğraftan yeni bir fotoğraf yapar
const val=n=>document.querySelector(`[name=${n}]:checked`).value;
async function done1(it){ const q=await createImageBitmap(it.blob),[c,x]=newCanvas(q.width,q.height); x.fillStyle="#fff"; x.fillRect(0,0,c.width,c.height); x.drawImage(q,0,0); q.close(); await breathe(); return c; }
const fresh=async fn=>{ const it=cur; try{ await full(it); }catch{ return; } if(cur===it) fn(it); };
const remake=(id,text,suf,make,tip)=>$(id).onclick=()=>{ if(!jobbing&&id!=="mirGo"&&id!=="perGo") kokten(); fresh(()=>job(text,async it=>{ const c=await make(await done1(it)); if(c.ayni) return c.ayni; await handOver(c,stem(it)+suf+".png",{tip}); })); };
remake("haze","Sis azaltılıyor","-pussuz",c=>AracFoto2.dehaze(c,+val("pusk")),"Sis azaltıldı. Karşılaştırmak için Öncesi düğmesine dokun.");
remake("perGo","Perspektif düzeltiliyor","-duz",c=>+$("perD").value||+$("perY").value?AracFoto2.perspektif(c,$("perD").value/100,$("perY").value/100):{ayni:"Önce çubuklardan birini kaydır."},"Perspektif düzeldi. Karşılaştırmak için Öncesi düğmesine dokun.");
$("imzGo").onclick=()=>fresh(()=>job("İmza ayrılıyor",async it=>{ await handOver(AracFoto2.imza(smaller(await done1(it),2400),val("imzR")),stem(it)+"-imza.png",{asis:true,tip:"İmza hazır. İndirince saydam PNG olur."},"png"); }));
remake("onarGo","Eski fotoğraf onarılıyor","-onarildi",async c=>{ const cz=$("onarC").checked,F=cz?await AI.faces(smaller(c,1000)).catch(()=>[]):[],r=AracEski.onar(c,{cizik:cz,yuzler:F}); return r.soldu||r.cizik?c:{ayni:"Solma ya da ince çizik bulunamadı. Kalan izler için Nesne sil aracını dene."}; },"Fotoğraf onarıldı. Karşılaştırmak için Öncesi düğmesine dokun.");
remake("duoGo","Renkler uygulanıyor","-iki-renk",c=>AracFoto2.duo(c,...val("duo").split(",")),"İki renkli fotoğraf hazır.");
remake("tiltGo","Maket görünümü hazırlanıyor","-minyatur",c=>AracFoto2.tilt(c,+val("tiltY"),.12,1),"Maket görünümü hazır.");
remake("mirGo","Ayna hazırlanıyor","-ayna",c=>AracFoto2.mirror(c,val("mir")),"Ayna hazır.");
remake("polGo","Çerçeve ekleniyor","-polaroid",c=>AracFoto2.polaroid(c,$("polT").value.trim(),"Georgia, 'Noto Serif', serif"),"Çerçeve hazır.");
// Doğrudan indirilen sonuçlar. iPhone'da paylaşım penceresi için ikinci dokunuş gerekir.
const toBlob=(c,type="image/jpeg")=>new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(new Error("Sonuç hazırlanamadı. Bellek yetmemiş olabilir.")),type,.95));
const handBack=(id,key,text,make)=>$(id).onclick=()=>fresh(it0=>{ const k=key()+snap(it0); if(ios&&it0.gift?.k===k) return shareNow(it0.gift.f); job(text,async(it,say)=>{ const f=await make(it,say); it.gift={k,f}; if(ios) return "Hazır. İndirmek için düğmeye bir kez daha dokun."; for(const q of f){ give(q,q.name); if(f.length>1) await new Promise(r=>setTimeout(r,350)); } return f.length+" parça indirildi."; }); });
$("stick").onclick=()=>fresh(()=>job("Çıkartma hazırlanıyor",async it=>{ const c=smaller(await done1(it),1024),m=await AI.subject(c); if(!m) throw new Error("Öne çıkan bir kişi ya da nesne bulunamadı."); const [q,x]=newCanvas(c.width,c.height); x.drawImage(m,0,0,q.width,q.height); const s=AracFoto2.sticker(cutOut(c,q)); if(!s) throw new Error("Öne çıkan bir kişi ya da nesne bulunamadı."); await handOver(s,stem(it)+"-cikartma.png",{asis:true,tip:"Çıkartma hazır. İndirip WhatsApp'ta kullanabilirsin."},"png"); }));
handBack("splitGo",()=>"p"+val("grid9")+val("gorn"),"Parçalar hazırlanıyor",async it=>{ const [a,b]=val("grid9").split("x").map(Number),o=[]; for(const [n,q] of AracFoto2.split(await done1(it),a,b,val("gorn")==="1:1"?1:3/4).entries()) o.push(new File([await toBlob(q)],`${stem(it)}-parca-${n+1}.jpg`,{type:"image/jpeg"})); return o; });
// Yana kayan gönderi: panelde parmakla kaydırılarak denenir
const kayAyar=()=>[+val("kayN"),...val("kayO").split("x").map(Number),val("kayD")==="blur"];
// Perspektif: fotoğrafın üstünde, ince kılavuz çizgilerle anında görünür
let perSrc=null,perKim=null,perNo=0; const perGor=Object.assign(document.createElement("canvas"),{id:"perGor",className:"pergor"});
async function perCiz(){ const it=cur; if(tool!=="perspektif"||!it||it.video||crop){ perGor.remove(); perSrc=null; return; } if(it!==perKim){ perKim=it; for(const i of ["perD","perY"]){ $(i).value=0; paintRange($(i)); } }
  for(const i of ["perD","perY"]) $(i).parentElement.querySelector("output").textContent=$(i).value; const d=$("perD").value/100,y=$("perY").value/100;
  const kaynak=it.pv||(it.state==="done"&&!it.dirty?it.blob:null),kim=it.pv?"p"+it.pvid:it.out; if(!kaynak) return; const no=++perNo;
  if(perSrc?.kim!==kim){ let b; try{ b=await createImageBitmap(kaynak); }catch{ return; } if(no!==perNo) return b.close(); const z=Math.min(1,Math.sqrt(4.5e5/(b.width*b.height))),[c,x]=newCanvas(b.width*z,b.height*z); x.drawImage(b,0,0,c.width,c.height); b.close(); perSrc={kim,c}; }
  const o=d||y?AracFoto2.perspektif(perSrc.c,d,y):perSrc.c,W=perSrc.c.width,H=perSrc.c.height; perGor.width=W; perGor.height=H; const g=perGor.getContext("2d"); g.imageSmoothingQuality="high"; g.drawImage(o,0,0,W,H); g.lineWidth=Math.max(1,W/700);
  for(const [r,s] of [["rgba(0,0,0,.35)",g.lineWidth],["rgba(255,255,255,.75)",0]]){ g.strokeStyle=r; g.beginPath(); for(let i=1;i<8;i++){ const X=W*i/8+s; g.moveTo(X,0); g.lineTo(X,H); } for(let i=1;i<4;i++){ const Y=H*i/4+s; g.moveTo(0,Y); g.lineTo(W,Y); } g.stroke(); } if(perGor.parentElement!==$("frame")) $("frame").append(perGor); }
for(const i of ["perD","perY"]) $(i).oninput=e=>{ paintRange(e.target); perCiz(); };
let kayNo=0,kaySon="",kayKim=null; async function kayCiz(){ const it=cur,k=$("kayGor"); if(tool!=="kaydirma"||!it||it.video) return; const kaynak=it.pv||(it.state==="done"&&!it.dirty?it.blob:null),[n,W,H,d]=kayAyar(),iz1=[it.pv?"p"+it.pvid:it.out,n,W,H,d].join(); if(!kaynak||(it===kayKim&&iz1===kaySon)) return; kaySon=iz1; kayKim=it; const no=++kayNo; let b; try{ b=await createImageBitmap(kaynak); }catch{ return kaySon=""; } if(no!==kayNo) return b.close(); const h=360; k.replaceChildren(...AracPaylas.kaydir(b,n,Math.round(W/H*h),h,d)); b.close(); }
for(const n of ["kayN","kayO","kayD"]) document.querySelectorAll(`[name=${n}]`).forEach(r=>r.addEventListener("change",kayCiz));
handBack("kayGo",()=>"k"+kayAyar(),"Kareler hazırlanıyor",async it=>{ const o=[]; for(const [n,q] of AracPaylas.kaydir(await done1(it),...kayAyar()).entries()) o.push(new File([await toBlob(q)],`${stem(it)}-kare-${n+1}.jpg`,{type:"image/jpeg"})); return o; });
let dijOto=$("dijT").value=AracPaylas.bugun(); $("dijT").onchange=e=>e.target.value=AracPaylas.tarihSade(e.target.value);
remake("dijGo","Görünüm hazırlanıyor","-dijital",c=>AracPaylas.dijital(c,{flas:val("dijF")==="1",tarih:$("dijT").value}),"Eski makine görünümü hazır.");
$("serGo").onclick=async()=>{ const isci=cur; let l,B,soz; if(jobbing) return; try{ ({l,blob:B,soz}=await Toplu.topla("serit")); }catch(e){ return toast(e.message); } // iş kuyruğunun dışında beklenir, içinde beklenirse kilitlenir
  job("Şerit hazırlanıyor",async it=>{ const b=[]; try{ for(const q of B) b.push(await createImageBitmap(q)); const c=AracPaylas.serit(b,{kagit:val("serK"),gri:val("serR")==="gri",not:$("serT").value}); addFiles([new File([await toBlob(c)],"fotograf-seridi.jpg",{type:"image/jpeg"})],{...CLEAN},{made:true,toplu:true,isci:it,ornek:l.every(q=>q.ornek),tip:"Fotoğraf şeridi hazır."+soz}); hazirSil(); }finally{ b.forEach(q=>q.close()); } },false,false,isci); };
// Öncesi tarafı ekrandaki Öncesi ile aynıdır, yalnızca gizlenen yerler ve yüzler burada da kapalı tutulur
const gorunur=i=>iz({...i.set,face:START.face})!==iz(START)||i.set.face==="sharp"||!!i.text.t||!!i.deco.wm||i.deco.frame!=="none"||!!i.wipe.length; // gizleme ve çıkartma öncesinde de durur, fark sayılmaz
async function onceki(it,yeter){ if(it.once&&!degisti(it)&&plain(it.geo)) return createImageBitmap(await (await fetch(it.once)).blob()); if(!yeter&&!gorunur(it)) throw new Error(degisti(it)?"Çıkartma ve gizleme öncesinde de durur. Önce renk, netlik gibi görünen bir değişiklik yap.":"Önce fotoğrafta bir değişiklik yap, sonra buraya dön."); const S=it.still,p=place(it.mark.s.length?censor(S,S.width,S.height,it.mark):S,S.width,S.height,it.geo),F=await veil(it); const g=F.length?hideFaces(p,p.width,p.height,F,it.set.face):p; return cikartmali(it,g); }
$("onGo").onclick=()=>fresh(()=>job("Video hazırlanıyor",async(it,say)=>{ const [W,H]=val("onB").split("x").map(Number),a=await onceki(it),s=await done1(it); const [x,y]=[a,s].map(q=>AracFoto.fit(q,W,H,"blur")); newClip(await AracVideo2.compare(x,y,{yazi:$("onY").checked,alt:(H+Math.min(H,W*s.height/s.width))/2},say,alive1),stem(it)+"-oncesi-sonrasi","Öncesi ve sonrası videosu hazır.",{ornek:it.ornek}); },true));
// Video araçları: sonuç yeni bir video olarak açılır, Kaydet ve İndir ile alınır
let halted=false; const alive1=()=>!halted; $("halt").onclick=()=>{ halted=true; $("halt").hidden=true; };
const newClip=(q,name,tip,ek)=>{ addFiles([new File([q.blob],name+"."+q.ext,{type:q.blob.type.split(";")[0]})],{...CLEAN},{made:true,sonuc:true,asis:true,len:q.dur,tip,...ek}); };
const clipJob=(text,suf,tip,make,ek)=>job(text,async(it,say)=>newClip(await make(it,say),stem(it)+suf,tip,ek),true,true);
const oynandi=i=>degisti(i)||!plain(i.geo)||i.speed!==1||i.mute;
const clip=i=>{ const ok=i.out&&!i.dirty,ad=i===cur?"Bu videoda":i.file.name+" videosunda"; if(i.mark.s.length&&!ok) throw new Error(ad+" gizlenen yer var. Önce o videoda İşle düğmesine dokun."); if(!ok&&(oynandi(i)||i.start>.05||i.end<i.dur-.05)) throw new Error(ad+" işlenmemiş değişiklik var. Önce o videoda İşle düğmesine dokun."); return ok?new File([i.blob],i.file.name,{type:i.blob.type}):i.file; };
const span=i=>oynandi(i)?[clip(i),0,i.used?.len||i.dur]:[i.file,i.start||0,i.end||i.dur]; // değişiklik varsa işlenmiş video, yoksa özgünü
$("revGo").onclick=()=>clipJob("Video ters çevriliyor","-geri","Geriye oynayan video hazır.",async(it,say)=>{ const [f,a,b]=span(it); return AracVideo2.reverse(f,a,b,{},say,alive1); });
$("boomGo").onclick=()=>clipJob("Video hazırlanıyor","-bumerang","İleri geri oynayan video hazır.",async(it,say)=>{ const [f,a,b]=span(it); return AracVideo2.boomerang(f,a,b,{},say,alive1); });
$("dikGo").onclick=()=>{ const [W,H]=val("dikB").split("x").map(Number),kirp=val("dikD")==="crop"; clipJob("Video hazırlanıyor","-dik","Videon hazır.",async(it,say)=>AracVideo2.reshape(clip(it),{W,H,kirp},say,alive1)); };
$("mergeGo").onclick=()=>{ const l=own(items.filter(i=>i.video&&i.w)).filter(i=>!i.kay?.every(u=>items.some(q=>q.url===u))); /* parçaları hâlâ açık olan birleştirme ikinci kez girmez */ if(l.length<2) return toast("Önce en az 2 video aç."); if(l.length>10) return toast("En çok 10 video birleştirebilirsin."); clipJob("Videolar birleştiriliyor","-birlesik","Birleştirilmiş video hazır.",async(it,say)=>AracVideo2.merge(l.map(clip),{},say,alive1),{kay:l.map(i=>i.url)}); };
$("musicGo").onclick=()=>$("musicFile").click(); $("musicFile").onchange=e=>{ const f=e.target.files[0]; e.target.value=""; if(!f) return; const vol=$("mvol").value/100,orig=$("ovol").value/100; clipJob("Müzik ekleniyor","-muzikli","Müzikli video hazır.",async(it,say)=>AracVideo2.music(clip(it),f,{vol,orig},say,alive1)); };
/* Belge tarama */
let quad=null; function drawQuad(){ $("scanBox").querySelector("polygon").setAttribute("points",quad.map(p=>p[0]*100+","+p[1]*100).join(" ")); document.querySelectorAll("[data-q]").forEach(b=>{ const p=quad[b.dataset.q]; b.style.left=p[0]*100+"%"; b.style.top=p[1]*100+"%"; }); }
$("doc").onclick=async()=>{ const it=cur; if(!it.still) return; let F=[]; if(veiled(it)){ try{ F=await veil(it); }catch(e){ return toast(e.message); } if(it!==cur||$("scan").open) return; } let S=wiped(it,it.still,it.still.width,it.still.height); if(it.mark.s.length) S=censor(S,S.width,S.height,it.mark); const c=place(S,S.width,S.height,it.geo,$("scanBox").querySelector("canvas")); if(F.length){ const h=hideFaces(c,c.width,c.height,F,it.set.face),x=c.getContext("2d"); x.resetTransform(); x.drawImage(h,0,0); } if(it.deco.st.length){ const x=c.getContext("2d"); x.resetTransform(); x.drawImage(cikartmali(it,c),0,0); } $("scanBox").style.setProperty("--ar",c.width/c.height); quad=AracFoto.findQuad(c); drawQuad(); $("scan").showModal(); };
document.querySelectorAll("[data-q]").forEach(b=>{ const n=+b.dataset.q,put=(x,y)=>{ quad[n]=[clamp(x,0,1),clamp(y,0,1)]; drawQuad(); };
  b.onpointerdown=e=>{ e.preventDefault(); b.focus(); if(e.isTrusted) b.setPointerCapture(e.pointerId); const f=$("scanBox").getBoundingClientRect(),dx=e.clientX-quad[n][0]*f.width,dy=e.clientY-quad[n][1]*f.height; b.onpointermove=p=>put((p.clientX-dx)/f.width,(p.clientY-dy)/f.height); b.onpointerup=b.onpointercancel=()=>b.onpointermove=null; };
  b.onkeydown=e=>{ const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]; if(!d) return; e.preventDefault(); put(quad[n][0]+d[0]*.005,quad[n][1]+d[1]*.005); }; });
$("scanNo").onclick=()=>$("scan").close();
$("scanOk").onclick=()=>{ if(jobbing) return toast("Önceki işlem sürüyor. Bitince tekrar dene."); const q=quad.map(p=>[...p]),mode=document.querySelector("[name=dmode]:checked").value; $("scan").close(); job("Belge düzeltiliyor",async it=>{ const src=cikartmali(it,await original(it)); await breathe(); await handOver(AracFoto.flatten(src,q,mode),stem(it)+"-belge.png",{tip:"Belge hazır. İstersen PDF olarak da indirebilirsin."}); }); };

/* Araçlar: vesikalık, ürün fotoğrafı, GIF */
let jobbing=false;
function job(text,fn,stop,now,kim=cur){ if(jobbing){ $("msg").textContent="Önceki işlem sürüyor. Bitince tekrar dene."; return; } const it=job.it=kim; job.arac=kim===cur?tool:null; job.giz=gizIz(it); const say=(m,bad)=>{ it.say={m,bad}; if(it===cur){ $("msg").className=bad?"err":""; $("msg").textContent=m; } }; jobbing=true; halted=false; if(kim===cur) setBrush(false); say(text); let run=null; if(now){ $("halt").hidden=false; run=fn(it,say); run.catch(()=>{}); } // iPhone sesi yalnızca dokunuş anında açar
  chain=chain.then(async()=>{ say(text); $("halt").hidden=!stop; try{ const end=await (run||fn(it,say)); it.say=typeof end==="string"?{m:end}:null; render(it); }catch(e){ console.error(e); say(e.message||String(e),true); } finally{ jobbing=false; $("halt").hidden=true; } }); }
// Fotoğrafın filtresiz, tam boy hali. Yalnızca kırpma, döndürme ve silinen nesneler uygulanır.
const veiled=it=>["pixel","blur","black"].includes(it.set.face);
const veil=async it=>veiled(it)?(await scene(it,{...it.set,bg:"none",clr:0})).faces:[];
async function clean1(it,c,w,h){ const q=await wipe(it,c,w,h,()=>true)||c,p=place(it.mark.s.length?censor(q,w,h,it.mark):q,w,h,it.geo),F=await veil(it); return F.length?hideFaces(p,p.width,p.height,F,it.set.face):p; }
const cikartmali=(it,c)=>it.deco.st.length?stamp(c,c.width,c.height,decoOf({text:newText(),deco:{frame:"none",st:it.deco.st}})):c; // çıkartmayla kapatılan yer belgede ve üründe de kapalı kalır
async function original(it){ if(open1.it===it){ const w=open1.base.width,h=open1.base.height,[c,x]=newCanvas(w,h); x.drawImage(open1.base,0,0); const r=await clean1(it,c,w,h); c.width=c.height=1; return r; } let b; try{ b=await resimAc(it.file,PHOTO_MAX); }catch{ throw new Error("Bu dosya açılamadı."); }
  const k=Math.min(1,Math.sqrt(PHOTO_MAX/(b.width*b.height))),w=Math.max(1,Math.round(b.width*k)),h=Math.max(1,Math.round(b.height*k)),[c,x]=newCanvas(w,h); x.fillStyle="#fff"; x.fillRect(0,0,w,h); x.drawImage(b,0,0,w,h); b.close(); const r=await clean1(it,c,w,h); c.width=c.height=1; return r; }
const smaller=(c,n)=>place(c,c.width,c.height,newGeo(),undefined,Math.min(1,n/Math.max(c.width,c.height)));
const alphaOf=m=>{ const d=m.getContext("2d").getImageData(0,0,m.width,m.height).data,w=m.width,h=m.height; return (x,y)=>d[((clamp(y|0,0,h-1))*w+clamp(x|0,0,w-1))*4+3]; };
// Kişiyi veya ürünü temiz keser: kenara karışmış eski zemin rengini tahmin edip çıkarır. c: görüntü, m: maske
// soft: maskenin kenarı olduğu gibi kalır, yoksa ince saçlar kopar. Bellek dolmasın diye şerit şerit işlenir.
function cutOut(c,m,soft){
  const W=c.width,H=c.height,k=Math.min(1,96/Math.max(W,H)),w=Math.max(4,Math.round(W*k)),h=Math.max(4,Math.round(H*k)),px=(q,W,H)=>{ const [z,x]=newCanvas(W,H); x.drawImage(q,0,0,W,H); return x.getImageData(0,0,W,H).data; };
  const s=px(c,w,h),a=px(m,w,h),n=w*h,wt=new Float32Array(n),G=[0,1,2].map(()=>new Float32Array(n)); for(let i=0;i<n;i++){ wt[i]=s[i*4+3]>250&&a[i*4+3]<6?1:0; for(let j=0;j<3;j++) G[j][i]=s[i*4+j]*wt[i]; }
  const near=[3,12].map(r=>[AI.box(AI.box(wt,w,h,r),w,h,r),G.map(g=>AI.box(AI.box(g,w,h,r),w,h,r))]),[bc,bx]=newCanvas(w,h),bi=bx.createImageData(w,h); // yakında zemin yoksa daha uzağa bak
  for(let i=0;i<n;i++){ const q=near.find(z=>z[0][i]>.02); for(let j=0;j<3;j++) bi.data[i*4+j]=q?q[1][j][i]/q[0][i]:s[i*4+j]; bi.data[i*4+3]=q?255:0; } bx.putImageData(bi,0,0);
  const x=c.getContext("2d"); for(let y0=0;y0<H;y0+=512){ const hh=Math.min(512,H-y0),row=q=>{ const [z,g]=newCanvas(W,hh); g.drawImage(q,0,-y0,W,H); return g.getImageData(0,0,W,hh).data; },b=row(bc),md=row(m),id=x.getImageData(0,y0,W,hh),d=id.data;
  for(let i=0;i<d.length;i+=4){ let v=md[i+3]/255; if(!soft){ v=clamp((v-.3)/.6,0,1); v=v*v*(3-2*v); } if(v>0&&v<1&&b[i+3]>200){ const q=Math.max(v,.2); for(let j=0;j<3;j++) d[i+j]=(d[i+j]-(1-q)*b[i+j])/q; } d[i+3]=Math.min(d[i+3],v*255); }
  x.putImageData(id,0,y0); } return c;
}
// Vesikalık: 50×60 mm, 600 nokta/inç. Çene ile saç başlangıcı arası yaklaşık 32-33 mm olur (istenen 32-36).
const MM=600/25.4;
// w,h: mm. em: göz ile ağız arası; yüz boyunu belirler. lo,hi: gözün üst kenardan uzaklığı. ABD: baş 25-35 mm, göz alttan 28-35 mm. Vize: baş 32-36 mm. r: 10x15 dizilişi, a: A4 dizilişi, g: ara
const VB={"50x60":{w:50,h:60,em:11.9,lo:24.5,hi:31,r:[2,1,12],a:[3,4,8]},"35x45":{w:35,h:45,em:10.9,lo:19,hi:24,r:[4,2,2],a:[5,5,5]},"51x51":{w:50.8,h:50.8,em:9.7,lo:15.8,hi:22.8,r:[2,1,12],a:[3,4,8],kb:234}},vbSec=()=>cur?.passport?cur.vb||"50x60":val("vbo");
const vbYaz=()=>{ const v=VB[vbSec()]; for(const b of document.querySelectorAll("[data-sheet]")){ const [c,r]=b.dataset.sheet==="a4"?v.a:v.r; b.textContent=(b.dataset.sheet==="a4"?"A4":"10×15")+" baskı, "+c*r+" adet"; } }; document.querySelectorAll("[name=vbo]").forEach(r=>r.onchange=vbYaz);
async function makePassport(it,say,vb="50x60",beyaz=true){ const B=VB[vb];
  if(veiled(it)) throw new Error("Vesikalık için önce Yüz sekmesinde yüz gizlemeyi kapat.");
  const src=cikartmali(it,await original(it)),small=smaller(src,1400); say("Yüz aranıyor");
  const F=(await AI.faces(small)).sort((a,b)=>b.w*b.h-a.w*a.h); if(!F.length) throw new Error("Fotoğrafta yüz bulunamadı. Karşıdan çekilmiş bir fotoğraf seç.");
  if(F.length>1&&F[1].w*F[1].h>F[0].w*F[0].h*.3) throw new Error("Fotoğrafta birden fazla kişi var. Önce Düzen sekmesinden tek kişi kalacak şekilde kırp.");
  const w=src.width,h=src.height,[a,b,n,m1,m2]=F[0].pts.map(p=>[p[0]*w,p[1]*h]),E=[(a[0]+b[0])/2,(a[1]+b[1])/2],M=[(m1[0]+m2[0])/2,(m1[1]+m2[1])/2],ang=Math.atan2(b[1]-a[1],b[0]-a[0]),em=Math.hypot(M[0]-E[0],M[1]-E[1]),eye=Math.hypot(b[0]-a[0],b[1]-a[1]);
  const k=B.em*MM/em,W=Math.round(B.w*MM),H=Math.round(B.h*MM),tx=W/2;
  say(beyaz?"Zemin beyaz yapılıyor":"Kişi bulunuyor"); const mask=await AI.subject(small); if(!mask) throw new Error("Kişi arka plandan ayrılamadı. Daha sade zeminli bir fotoğraf dene.");
  const A=alphaOf(mask),on=(x,y)=>A(x/w*mask.width,y/h*mask.height)>128;
  // Saçın tepesini bul, üstte en az 3 mm boşluk kalsın
  let up=0; for(let d=em;d<em*3;d+=em*.02) for(const o of [-.5,0,.5]){ const X=E[0]+Math.sin(ang)*d+o*em,Y=E[1]-Math.cos(ang)*d; if(Y>=0&&on(X,Y)) up=Math.max(up,d); }
  const ty=clamp(up*k+3*MM,B.lo*MM,B.hi*MM),T=new DOMMatrix().translateSelf(tx,ty).rotateSelf(-ang*180/Math.PI).scaleSelf(k,k).translateSelf(-E[0],-E[1]),I=T.inverse(),at=(x,y)=>I.transformPoint(new DOMPoint(x,y));
  let cut=0; for(let i=0;i<=20;i++){ const p=at(W*(.1+.8*i/20),H-1); if(p.y>h) cut++; }
  if(cut>10) throw new Error("Omuzların altı fotoğrafta yok. Daha geniş çekilmiş bir fotoğraf seç.");
  const tips=[]; let side=false; for(let i=0;i<=30;i++) for(const X of [0,W]){ const p=at(X,H*i/30); if((p.x<0&&on(1,p.y))||(p.x>w&&on(w-1,p.y))) side=true; } if(side) tips.push("Omuz kenarda kesik kalmış.");
  if(k>2.2) tips.push("Yüz küçük olduğu için baskı bulanık çıkabilir."); if(Math.abs((n[0]-E[0])*Math.cos(ang)+(n[1]-E[1])*Math.sin(ang))>eye*.2) tips.push("Yüz tam karşıya bakmıyor gibi görünüyor.");
  const lay=q=>{ const [c,x]=newCanvas(W,H); x.setTransform(T); x.drawImage(q,0,0,w,h); return c; },[c,x]=newCanvas(W,H); x.fillStyle="#fff"; x.fillRect(0,0,W,H); x.drawImage(beyaz?cutOut(lay(src),lay(mask)):lay(src),0,0);
  if(!beyaz&&[[1,1],[W-2,1]].some(q=>{ const p=at(...q); return p.x<0||p.y<0||p.x>w||p.y>h; })) tips.push("Üstte ya da yanda fotoğraf yetmedi, orası beyaz kaldı.");
  return {c,tip:tips.join(" ")||"Vesikalık hazır. Saç kenarlarını ve yüz ölçüsünü kontrol et."};
}
const CLEAN={...START,sharp:0,noise:0,color:0,scale:1};
async function handOver(c,name,more,fmt="jpeg",ayar){ const b=await new Promise(r=>c.toBlob(r,"image/png")); if(!b) throw new Error("Sonuç kaydedilemedi. Bellek yetmemiş olabilir."); const k=job.it,hazir=k?.out&&!k.dirty,kap=k&&!k.video&&!hazir&&k.still&&k.deco.st.length&&!(k.mark.s.length||veiled(k)||k.wipe.length)&&plain(k.geo)?await toBlob(await onceki(k,true)):null,once=kap?URL.createObjectURL(kap):k&&!k.video&&(hazir||!(k.mark.s.length||veiled(k)||k.deco.st.length||k.wipe.length||!plain(k.geo)))?URL.createObjectURL(hazir?k.blob:k.goz||k.file):null; // gizlenen, silinen ya da kırpılan yer varsa yalnızca işlenmiş hâli gösterilir
  addFiles([new File([b],name,{type:"image/png"})],{...CLEAN,fmt,...ayar},{made:true,sonuc:true,once,tarih:k?.tarih,...more}); }
const stem=it=>it.file.name.replace(/\.[^.]+$/,"");
$("passport").onclick=()=>{ if(!jobbing){ kokten(); if(cur.passport) kokten(); } job("Vesikalık hazırlanıyor",async(it,say)=>{ const vb=val("vbo"),{c,tip}=await makePassport(it,say,vb,$("vbz").checked); await handOver(c,stem(it)+"-vesikalik"+(vb==="50x60"?"":"-"+vb)+".png",{tip,dpi:600,passport:true,vb},"jpeg",VB[vb].kb?{kb:VB[vb].kb}:null); }); };
document.querySelectorAll("[data-sheet]").forEach(b=>b.onclick=async()=>{ if(!jobbing&&!cur.passport) kokten(); const it0=cur; if(it0.passport){ try{ await full(it0); }catch{ return; } if(cur!==it0) return; } job("Baskı sayfası hazırlanıyor",async(it,say)=>{
  const big=b.dataset.sheet==="a4",dpi=big?300:600,mm=dpi/25.4,[PW,PH]=big?[210,297]:[150,100],vb=it.passport?it.vb||"50x60":val("vbo"),{w:VW,h:VH}=VB[vb],[cols,rows,g]=big?VB[vb].a:VB[vb].r; let one,tip="";
  if(it.passport){ if(!it.blob||it.state!=="done"||it.dirty) throw new Error("Vesikalık henüz hazır değil, bitince tekrar dene."); one=await createImageBitmap(it.blob); if(Math.abs(one.width*VH/(one.height*VW)-1)>.015){ one.close(); throw new Error("Vesikalık kırpılmış ya da döndürülmüş, baskıda esner. Geri alıp yeniden dene."); } } else ({c:one,tip}=await makePassport(it,say,vb,$("vbz").checked));
  const [c,x]=newCanvas(PW*mm,PH*mm),l=(PW-cols*VW-(cols-1)*g)/2,t=(PH-rows*VH-(rows-1)*g)/2; x.fillStyle="#fff"; x.fillRect(0,0,c.width,c.height);
  for(let i=0;i<cols*rows;i++){ const X=(l+i%cols*(VW+g))*mm,Y=(t+(i/cols|0)*(VH+g))*mm; x.drawImage(one,X,Y,VW*mm,VH*mm); x.strokeStyle="#b5b5b5"; x.lineWidth=Math.max(1,mm*.1); x.strokeRect(X,Y,VW*mm,VH*mm); }
  await handOver(c,stem(it).replace(/-vesikalik(-\d+x\d+)?$/,"")+(big?"-a4-baski.png":"-10x15-baski.png"),{dpi,tip:"Yazdırırken ölçeklemeyi kapat, %100 ya da gerçek boyut seç."+(it.passport?"":" "+tip)}); }); });
$("product").onclick=()=>{ if(!jobbing) kokten(); urunYap(); }; const urunAyar=()=>({boy:val("psize").split("x").map(Number),golge:$("pshadow").checked}),bosalt=(...l)=>{ for(const c of l) c.width=c.height=1; }; // iPhone tuval belleğini geç bırakıyor
const urunYap=()=>job("Ürün ayrılıyor",async it=>{ const {c,tip}=await urunKes(it,urunAyar()); await handOver(c,stem(it)+"-urun.png",{tip,urun:true}); });
async function urunKes(it,{boy:[W,H],golge}){ const ham=await original(it),src=cikartmali(it,ham); if(src!==ham) bosalt(ham); try{
  const kucuk=smaller(src,1400),mask=await AI.subject(kucuk); bosalt(kucuk); if(!mask) throw new Error("Ürün arka plandan ayrılamadı. Sade zeminde çekilmiş bir fotoğraf dene.");
  const A=alphaOf(mask),mw=mask.width,mh=mask.height; let l=mw,t=mh,r=-1,b=-1; for(let y=0;y<mh;y++) for(let x=0;x<mw;x++) if(A(x,y)>100){ l=Math.min(l,x); r=Math.max(r,x); t=Math.min(t,y); b=Math.max(b,y); } if(r<0) throw new Error("Ürün arka plandan ayrılamadı.");
  const edge=l<2||t<2||r>mw-3||b>mh-3,bw=(r-l+1)/mw*src.width,bh=(b-t+1)/mh*src.height,k=Math.min(W*.84/bw,H*.84/bh),dw=bw*k,dh=bh*k,X=(W-dw)/2,Y=(H-dh)/2;
  const put=q=>{ const [c,y]=newCanvas(W,H); y.drawImage(q,X-l/mw*src.width*k,Y-t/mh*src.height*k,src.width*k,src.height*k); return c; },m1=put(mask),p=cutOut(put(src),m1);
  const [c,x]=newCanvas(W,H); x.fillStyle="#fff"; x.fillRect(0,0,W,H);
  if(golge){ x.save(); x.translate(W/2,Y+dh-dw*.008); x.scale(dw*.54,Math.max(10,dw*.05)); const g=x.createRadialGradient(0,0,0,0,0,1); g.addColorStop(0,"rgba(0,0,0,.42)"); g.addColorStop(.55,"rgba(0,0,0,.2)"); g.addColorStop(1,"rgba(0,0,0,0)"); x.fillStyle=g; x.fillRect(-1,-1,2,2); x.restore(); }
  x.drawImage(p,0,0); bosalt(p,m1); const acik=veiled(it)&&!(await veil(it)).length; return {c,uyar:edge||k>1.6||acik,tip:(acik?"Fotoğrafta yüz bulunamadığı için gizlenmedi, kontrol et. ":"")+(edge?"Ürün fotoğrafın kenarında kesik görünüyor. Daha geniş çekilmiş bir fotoğraf daha iyi olur.":k>1.6?"Fotoğraftaki ürün küçük olduğu için sonuç biraz yumuşak olabilir.":"Ürün fotoğrafı hazır. Kenarları kontrol et.")};
  } finally{ bosalt(src); } }
$("gif").onclick=()=>{ if(ios&&cur.gif?.key===snap(cur)) return give(cur.gif.blob,stem(cur)+"-last-touch.gif"); job("GIF hazırlanıyor",async(it,say)=>{
  const {GIFEncoder,quantize,applyPalette}=await import("./gifenc.esm.js").catch(()=>{ throw new Error("GIF parçası yüklenemedi. İnternete bağlanıp tekrar dene."); }),e=getEngine(),v=document.createElement("video"); v.muted=true; v.playsInline=true; v.preload="auto"; v.src=it.url; v.load();
  try{
    if(v.readyState<2){ let gec; await Promise.race([once(v,"loadeddata"),new Promise((_,j)=>gec=setTimeout(()=>j(new Error("Video açılamadı. Bir kez daha dene.")),20000))]); clearTimeout(gec); } const g={...it.geo},[w,h]=dims(it),k=Math.min(1,480/Math.max(w,h)),from=it.start||0,len=Math.min(8*it.speed,Math.max(.1,(it.end||it.dur)-from)),FPS=10,n=Math.max(1,Math.floor((isFinite(len)?len:8)/it.speed*FPS)),set={...it.set,scale:1},text=decoOf(it),mark=JSON.parse(JSON.stringify(it.mark)),cb={},buf=document.createElement("canvas"),gif=GIFEncoder(); let c=null,x,made=0;
    for(let i=0;i<n;i++){ if(!alive1()) throw new Error("Durduruldu"); const t=Math.min(from+i/FPS*it.speed,(it.dur||1e9)-.02); if(Math.abs(v.currentTime-t)>.001){ const s=once(v,"seeked"); v.currentTime=t; let lim; const ok=await Promise.race([s.then(()=>1),new Promise(r=>lim=setTimeout(r,4000))]); clearTimeout(lim); if(!ok) break; }
      place(censor(v,it.w,it.h,mark,cb),it.w,it.h,g,buf,k); const W=buf.width,H=buf.height; e.frame(buf,W,H,W,H,set,[...it.levels.slice(0,3),0]); if(!c) [c,x]=(()=>{ const q=Object.assign(document.createElement("canvas"),{width:W,height:H}); return [q,q.getContext("2d",{willReadFrequently:true})]; })(); if(hasDeco(text)) stamp(e.canvas,W,H,text,c,t); else x.drawImage(e.canvas,0,0);
      const d=c.getContext("2d").getImageData(0,0,W,H).data,pal=quantize(d,256); gif.writeFrame(applyPalette(d,pal),W,H,{palette:pal,delay:1000/FPS}); made++; say("GIF hazırlanıyor: %"+Math.round((i+1)/n*100)); await breathe(); }
    if(!made) throw new Error("Videodan kare okunamadı."); gif.finish(); const blob=new Blob([gif.bytes()],{type:"image/gif"}); it.gif={blob,key:snap(it)}; if(!ios) give(blob,stem(it)+"-last-touch.gif"); return `${ios?"İndirmek için GIF yap düğmesine bir kez daha dokun. ":""}GIF hazır: ${(made/FPS).toLocaleString("tr")} saniye, ${blob.size<1e6?Math.ceil(blob.size/1024)+" KB":(blob.size/1048576).toLocaleString("tr",{maximumFractionDigits:1})+" MB"}.`;
  } finally{ v.removeAttribute("src"); v.load(); } },true); };

/* Videodan kare ve kolaj */
function give(blob,name){ const f=new File([blob],name,{type:blob.type}); if(ios&&navigator.canShare?.({files:[f]})) return navigator.share({files:[f]}).catch(e=>{ if(e.name==="AbortError") return; toast("Hazır.","İndir",()=>shareNow([f])); clearTimeout(tt); }); const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),60000); toast(SAVED); }
$("grab").onclick=()=>{ const v=$("after").querySelector("video"); if(!v) return; if(v.readyState<2) return toast("Video daha açılmadı. Önce Oynat düğmesine dokun."); const c=document.createElement("canvas"); c.width=v.videoWidth; c.height=v.videoHeight; c.getContext("2d").drawImage(v,0,0);
  const n=cur.file.name.replace(/\.[^.]+$/,""); c.toBlob(b=>give(b,`${n}-kare-${v.currentTime.toFixed(1)}.png`),"image/png"); };
$("studyoAc").onclick=()=>$("studio").click();
let studyoAd="",studyoOlcu=null; $("studio").onclick=async()=>{ const it=cur; try{ await full(it); }catch{ return; } if(it!==cur||$("work").hidden) return; const n=studyoAd=it.file.name.replace(/\.[^.]+$/,"")+"-stüdyo.png";
  const ves=it.passport&&{passport:true,vb:it.vb},[VW,VH,kb]=[it.W,it.H,it.set.kb],ol=studyoOlcu={dpi:it.dpi&&it.dpi*it.W/it.from[0],tarih:it.tarih}; // baskı ölçüsü: Stüdyo fotoğrafı küçültürse nokta sayısı da aynı oranda düşer
  Studio.open(it.blob,async(b,clear,w,h,k)=>{ // sonuç zaten işlendi, ikinci kez keskinleştirme
    const dpi=ol.dpi&&ol.dpi*k,ayni=ves&&w===VW&&h===VH; b=await AracMedya.damga(b,dpi,ol.tarih,w,h);
    addFiles([new File([b],ayni?n:n.replace("-vesikalik","-vesika"),{type:"image/png"})],{...START,sharp:0,noise:0,color:0,scale:1,...(dpi&&!clear?{fmt:"jpeg",kb:ayni?kb:0}:{})},{made:true,soy:it.soy,giz:gizIz(it),dpi,tarih:ol.tarih,...(ayni?ves:{}),...(clear?{asis:true,tip:"Saydam zemin korunuyor. İndirince PNG olur."}:{})});
  },()=>yarimSor(0)).catch(e=>{ $("msg").textContent="Stüdyo açılamadı. Tekrar dene."; console.error(e); }); };
let gluing=false; $("makeCollage").onclick=async()=>{ if(gluing) return; gluing=true; const t=Date.now(); try{ await collage(); } finally{ setTimeout(()=>gluing=false,Math.max(0,500-(Date.now()-t))); } }; // ilk dokunuştan sonraki yarım saniye çift dokunuş sayılır
async function collage(){
  const isci=cur; let src,B,soz; try{ ({l:src,blob:B,soz}=await Toplu.topla("kolaj")); }catch(e){ return toast(e.message); } const kind=document.querySelector("[name=clay]:checked").value,G=24,n=src.length,R=[]; let W,H;
  const ar=src.map(q=>q.W/q.H);
  if(kind==="grid"){ const cols=Math.ceil(Math.sqrt(n)),rows=Math.ceil(n/cols); W=2400; const ch=(W-G*(cols+1))/cols; H=Math.round(G+rows*(ch+G));
    for(let i=0;i<n;i++){ const row=i/cols|0,m=Math.min(cols,n-row*cols),cw=(W-G*(m+1))/m; R.push([G+(i-row*cols)*(cw+G),G+row*(ch+G),cw,ch]); } }
  else{ const row=kind==="row",sum=ar.reduce((a,b)=>a+(row?b:1/b),0),S=Math.min(row?1200:1600,(4000-G*(n+1))/sum); let p=G;
    for(const a of ar){ const l=S*(row?a:1/a); R.push(row?[p,G,l,S]:[G,p,S,l]); p+=l+G; } W=Math.round(row?p:S+2*G); H=Math.round(row?S+2*G:p); }
  const c=document.createElement("canvas"); c.width=W; c.height=H; const x=c.getContext("2d"); x.fillStyle="#fff"; x.fillRect(0,0,W,H); x.imageSmoothingQuality="high";
  for(let i=0;i<n;i++){ const b=await createImageBitmap(B[i]),[l,t,w,h]=R[i],k=Math.max(w/b.width,h/b.height),sw=w/k,sh=h/k; x.drawImage(b,(b.width-sw)/2,(b.height-sh)/2,sw,sh,l,t,w,h); b.close(); }
  // Fotoğraflar zaten işlendi, kolajı ikinci kez keskinleştirme
  let b; try{ b=await toBlob(c); }catch(e){ return toast(e.message); } addFiles([new File([b],"kolaj.jpg",{type:"image/jpeg"})],{...START,sharp:0,noise:0,color:0,scale:1},{made:true,toplu:true,isci,ornek:src.every(q=>q.ornek),tip:"Kolaj hazır."+soz}); hazirSil();
};
$("clear").onclick=()=>{ cur.set={...START,...(cur.made?{fmt:cur.set.fmt}:{})}; cur.geo=newGeo(); cur.text=newText(); cur.deco={frame:"none",st:[]}; cur.mark={kind:"pixel",s:[]}; cur.wipe=[]; cur.zy=undefined; cur.speed=1; cur.mute=false; if(cur.end){cur.start=0;cur.end=cur.dur} changed(); };
function edited(){ const it=cur; it.say=null; showOrig(false); log(it); calm(it); if(it.video){ if(it.out) it.dirty=true; render(it); preview(it); } else soon(it); }
$("rotate").onclick=()=>{ const g=cur.geo; kadraj(cur,{r:(g.r+1)%4,f:g.f,a:g.a,x:Math.max(0,1-g.y-g.h),y:g.x,w:g.h,h:g.w}); edited(); };
$("flip").onclick=()=>{ const g=cur.geo; kadraj(cur,{...g,a:-g.a||0,r:(4-g.r)%4,f:g.f?0:1,x:Math.max(0,1-g.x-g.w)}); edited(); };
$("reset").onclick=()=>{ kadraj(cur,newGeo()); edited(); };
$("start").oninput=e=>{ cur.start=Math.min(+e.target.value,cur.end-.5); if(cur.start<0)cur.start=0; trimmed(); };
$("end").oninput=e=>{ cur.end=+e.target.value>cur.dur-.1?cur.dur:Math.max(+e.target.value,cur.start+.5); trimmed(); };
function trimmed(){ log(cur); calm(cur); if(cur.out) cur.dirty=true; render(cur); }
$("applyAll").onclick=()=>{ for(const it of items) if(it!==cur){ it.set={...cur.set,...(it.video&&!cur.video?{face:"none",bg:"none"}:{})}; if(it.set.bg==="photo"&&cur.bgi) zemKoy(it,cur.bgi); log(it); if(!it.video) soon(it); else{ if(it.out||it.state==="run") it.dirty=true; preview(it); } } render(cur); toast("Ayarlar "+(items.length-1)+" dosyaya daha uygulandı."+(!cur.video&&veiled(cur)&&items.some(i=>i.video)?" Videodaki yüzler gizlenmedi, Araçlar'daki Parmağınla gizle'yi kullan.":"")); };

/* Kırpma */
$("crop").onclick=async()=>{ setBrush(false);
  const it=cur; let src=it.still,tmp;
  if(!src){ const k=Math.min(1,1600/Math.max(it.w,it.h));
    try{ src=tmp=await createImageBitmap(it.file,{resizeWidth:Math.max(1,it.w*k|0),resizeHeight:Math.max(1,it.h*k|0),resizeQuality:"high"}); }catch(e){ return fail(it,e); }
    if(it!==cur) return tmp.close(); }
  const v=place(src,src.width,src.height,{...it.geo,x:0,y:0,w:1,h:1},$("cropView")); tmp&&tmp.close();
  const {x,y,w,h}=it.geo; crop={x,y,w,h,ar:v.width/v.height,lock:0};
  document.querySelector("[name=ratio][value='0']").checked=true;
  $("cropper").style.setProperty("--ar",crop.ar); drawBox(); render(it);
};
function drawBox(){ const b=$("box").style; b.left=crop.x*100+"%"; b.top=crop.y*100+"%"; b.width=crop.w*100+"%"; b.height=crop.h*100+"%"; }
document.querySelectorAll("[name=ratio]").forEach(r=>r.onchange=()=>{
  crop.lock=+r.value; if(crop.lock){ const q=crop.lock/crop.ar; crop.w=Math.min(1,q); crop.h=crop.w/q; crop.x=(1-crop.w)/2; crop.y=(1-crop.h)/2; } drawBox();
});
const MIN=.05;
function corner(c,px,py){ // karşı köşe sabit kalır
  const L=c.includes("w"),T=c.includes("n"),ax=L?crop.x+crop.w:crop.x,ay=T?crop.y+crop.h:crop.y;
  const mw=L?ax:1-ax,mh=T?ay:1-ay;
  let w=clamp(L?ax-px:px-ax,MIN,mw),h=clamp(T?ay-py:py-ay,MIN,mh);
  if(crop.lock){ const q=crop.lock/crop.ar; w=Math.min(Math.max(w,h*q),mw,mh*q); h=w/q; }
  Object.assign(crop,{w,h,x:L?ax-w:ax,y:T?ay-h:ay}); drawBox();
}
$("box").onpointerdown=e=>{
  e.preventDefault(); if($("box").onpointermove&&!e.isPrimary) return; $("box").setPointerCapture(e.pointerId);
  const c=e.target.dataset.c,r=$("cropper").getBoundingClientRect(),at=q=>[(q.clientX-r.left)/r.width,(q.clientY-r.top)/r.height];
  const [sx,sy]=at(e),{x,y}=crop;
  $("box").onpointermove=q=>{ if(!crop||q.pointerId!==e.pointerId) return; const [px,py]=at(q);
    if(c) corner(c,px,py); else{ crop.x=clamp(x+px-sx,0,1-crop.w); crop.y=clamp(y+py-sy,0,1-crop.h); drawBox(); } };
  $("box").onpointerup=$("box").onpointercancel=q=>{ if(q.pointerId===e.pointerId) $("box").onpointermove=null; };
};
$("box").onkeydown=e=>{ const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key],c=e.target.dataset.c; if(!d||!c) return;
  e.preventDefault();
  if(crop.lock){ const L=c.includes("w"),T=c.includes("n"),q=crop.lock/crop.ar,ax=L?crop.x+crop.w:crop.x,ay=T?crop.y+crop.h:crop.y;
    const W=Math.max(MIN,crop.w+(d[0]?d[0]*(L?-1:1)*.01:d[1]*(T?-1:1)*.01*q)); return corner(c,L?ax-W:ax+W,T?ay-W/q:ay+W/q); }
  corner(c,(c.includes("w")?crop.x:crop.x+crop.w)+d[0]*.01,(c.includes("n")?crop.y:crop.y+crop.h)+d[1]*.01); };
$("cropCancel").onclick=()=>{crop=null;render(cur)};
$("cropOk").onclick=()=>{ const {x,y,w,h}=crop; crop=null; kadraj(cur,w>.998&&h>.998?{...cur.geo,x:0,y:0,w:1,h:1}:{...cur.geo,x,y,w,h}); edited(); };
$("run").onclick=()=>{ if(!cur.video) return soon(cur); if(cur.state==="wait"||cur.state==="run") return cur.stop?.(); cur.dirty=false; runVideo(cur); };
const outName=it=>it.file.name.replace(/\.[^.]+$/,"").replace(/-(son-dokunus|last-touch)$/,"")+"-last-touch."+it.ext;
const asFile=it=>new File([it.blob],outName(it),{type:it.blob.type});
const ios=/iP(hone|ad|od)/.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
const canShare=touch&&!!navigator.share&&(()=>{ try{ return !!navigator.canShare?.({files:[new File(["x"],"x.png",{type:"image/png"})]}); }catch{ return false; } })();
let tt=0,tz=1e12; const hazirSil=()=>{ if(/hazırlanıyor/.test($("toast").textContent)) $("toast").hidden=true; };
function toast(m,ad,is){ const b=$("toast"),yer=[...document.querySelectorAll("dialog[open]")].at(-1)||document.body; if(b.parentElement!==yer) yer.append(b); b.textContent=m; if(ad){ const d=document.createElement("button"); d.textContent=ad; d.onclick=()=>{ b.hidden=true; is(); }; b.append(d); } b.hidden=false; clearTimeout(tt); tt=setTimeout(()=>b.hidden=true,ad?6500:3200); tz=ad?performance.now():1e12; }
  addEventListener("pointerdown",e=>{ const b=$("toast"); if(!b.hidden&&performance.now()-tz>900&&!b.contains(e.target)) b.hidden=true; }); // düğmeli bildirim, işine dönünce önünü kapatmasın
document.querySelectorAll("dialog").forEach(d=>d.addEventListener("close",()=>{ if(d.contains($("toast"))) document.body.append($("toast")); }));
const SAVED="İndirildi. İndirilenler klasöründe.";
function save(it){ const a=document.createElement("a"),u=a.href=URL.createObjectURL(it.blob); a.download=outName(it); a.click(); setTimeout(()=>URL.revokeObjectURL(u),60000); }
// iPhone paylaşım penceresini yalnızca dokunuştan hemen sonra açar. Hazırlık uzarsa ikinci dokunuş gerekir.
const shareNow=(files,late)=>navigator.share({files}).then(()=>true).catch(e=>{ if(e.name!=="AbortError") toast(late?"Hazır. Bir kez daha dokun.":"Paylaşım penceresi açılamadı."); });
// Kaydet ve İndir sıraya girer: biri sürerken başka fotoğrafta basılan da yapılır, aynı fotoğrafa ikinci dokunuş sayılmaz
const sirada=(k,list)=>{ list=list.filter(i=>!k.S.has(i)); if(!list.length) return null; for(const i of list) k.S.add(i); const once=k.son; let bitti; k.son=new Promise(r=>bitti=r); return {list,once,bitti:()=>{ for(const i of list) k.S.delete(i); bitti(); }}; };
const hazirla=async i=>{ for(let n=0;!i.video&&!i.still&&i.state!=="error"&&n<1200;n++) await new Promise(r=>setTimeout(r,50)); if(i.state==="error"&&!i.w) throw new Error(i.error); await full(i); };
const kalanSoz=(l,ne)=>l.length?` ${l.length} dosya ${ne}: ${l.map(q=>q[0].file.name).slice(0,2).join(", ")}${l.length>2?" ve başkaları":""}. ${l[0][1].message}`:"", tekHata=(i,it,e,ne)=>{ if(i===cur&&i.state==="error") return; console.error(e); toast((i===cur?"":i.file.name+" "+ne+". ")+e.message); };
let sending=false; const inis={S:new Set(),son:Promise.resolve()};
async function deliver(list0,share){ const k=sirada(inis,list0); if(!k) return; let list=k.list; sending=true; await k.once; const it=cur,kalan=[];
  try{ const late=list.some(i=>!(i.out&&!i.dirty&&i.state==="done")); const an=[],l=[]; for(const i of list){ try{ await hazirla(i); an.push(snap(i)); l.push(i); }catch(e){ if(list.length===1) return tekHata(i,it,e,"indirilemedi"); console.error(e); kalan.push([i,e]); } } list=l; if(!l.length) return toast("Hiçbiri indirilemedi."+kalanSoz(kalan,"açılamadı")); const files=list.map(asFile);
    if((share||ios)&&navigator.canShare?.({files})) return shareNow(files,late).then(ok=>{ if(ok){ list.forEach((i,n)=>i.kayit=an[n]); yarimSor(0); } });
    for(const [n,i] of list.entries()){ save(i); i.kayit=an[n]; if(list.length>1) await new Promise(r=>setTimeout(r,350)); } toast((list.length>1||kalan.length?list.length+" dosya indirildi.":SAVED)+kalanSoz(kalan,"indirilemedi"),canShare&&!ios?"Paylaş":"",()=>deliver(list,true));
  }catch(e){ tekHata(list[0],it,e,"indirilemedi"); } finally{ k.bitti(); sending=inis.S.size>0; yarimSor(0); } }
const tiny=async it=>{ if(it.video) return it.blob===it.file?it.thumb:await kare(it.blob)||(gizli(it)?"":it.thumb); const b=await createImageBitmap(it.blob),k=240/Math.max(b.width,b.height),[c,x]=newCanvas(b.width*Math.min(1,k),b.height*Math.min(1,k)); x.fillStyle="#fff"; x.fillRect(0,0,c.width,c.height); x.drawImage(b,0,0,c.width,c.height); b.close(); return c.toDataURL("image/jpeg",.75); };
// Uygulamanın içine kaydeder. Aynı fotoğraf yeniden kaydedilince eskisinin yerine geçer.
let busy=false; const kayitS={S:new Set(),son:Promise.resolve()};
async function keep(list0){ const k=sirada(kayitS,list0); if(!k) return; const list=k.list,kalan=[]; busy=true; showOrig(false); const it=cur; await k.once; let n=0,beyaz=false; // saydam kaydın üstüne beyaz zeminlisi yazılmaz
  try{ for(const i of list) try{ await hazirla(i); const an=snap(i),th=await tiny(i); const by=beyazladi(i),ayri=i.sid&&by&&!i.ayrildi; if(ayri) beyaz=1; else if(by&&!i.ayrildi) beyaz=2; i.ayrildi=ayri||(by&&i.ayrildi); i.sid=await Depo.save({id:ayri?undefined:i.sid,blob:i.blob,name:outName(i),video:i.video,w:i.W,h:i.H,thumb:th}); i.look=th; i.kayit=an; n++; }catch(e){ if(list.length===1) return tekHata(i,it,e,"kaydedilemedi"); console.error(e); kalan.push([i,e]); } n>1||kalan.length?toast((n?n+" dosya kaydedildi. İşlerim bölümünde.":"Hiçbiri kaydedilemedi.")+kalanSoz(kalan,"kaydedilemedi")):toast(beyaz===1?"Kaydedildi, zemini beyaz. Saydam olanı da İşlerim'de duruyor.":beyaz===2?"Kaydedildi, zemini beyaz. Saydam hâli için Geri al, sonra yeniden kaydet.":"Kaydedildi.",touch?"Telefona indir":"İndir",()=>deliver(list)); }
  catch(e){ tekHata(list[0],it,e,"kaydedilemedi"); } finally{ k.bitti(); busy=kayitS.S.size>0; shelf(); yarimSor(0); } }
const ready=()=>own(items.filter(i=>i.video?i.out&&!i.dirty:i.state!=="error"));
$("save").onclick=()=>keep([cur]); $("down").onclick=()=>deliver([cur]); $("downAll").onclick=()=>deliver(ready()); $("share").onclick=()=>deliver([cur],true);
$("saveAll").onclick=()=>keep(ready());
/* Öncesi/sonrası düğmesi */
function showOrig(on){ $("frame").classList.toggle("orig",on); $("ba").setAttribute("aria-pressed",on); }
$("ba").onclick=()=>showOrig(!$("frame").classList.contains("orig"));
function setZoom(on){ $("frame").style.touchAction=on?"none":""; $("frame").style.setProperty("--z",on?3:1); on?$("zoom").dataset.on=1:delete $("zoom").dataset.on; $("zoom").textContent=on?"Uzaklaştır":"Yakınlaştır"; handles(); }
$("zoom").onclick=()=>setZoom(!$("zoom").dataset.on);
$("frame").onpointermove=e=>{ const r=$("frame").getBoundingClientRect(); $("frame").style.setProperty("--ox",(e.clientX-r.left)/r.width*100+"%"); $("frame").style.setProperty("--oy",(e.clientY-r.top)/r.height*100+"%"); };
document.querySelectorAll(".compare>input").forEach(i=>i.oninput=()=>i.parentElement.style.setProperty("--x",i.value+"%"));
document.querySelectorAll(".compare").forEach(c=>{ // iPhone kaydırıcıyı yalnızca topuzdan tutuyor, bu yüzden dokunuşu alanın kendisi alır
  let held=false; const i=c.querySelector("input"),mv=e=>{ if(i.disabled||!held) return; const r=c.getBoundingClientRect(); i.value=clamp((e.clientX-r.left)/r.width*100,0,100); i.oninput(); };
  c.addEventListener("pointerup",()=>held=false); c.addEventListener("pointercancel",()=>held=false);
  c.addEventListener("pointerdown",e=>{ held=true; if(e.isTrusted) c.setPointerCapture(e.pointerId); mv(e); }); c.addEventListener("pointermove",mv);
});
/* Telefon ana ekranı: her kart doğru dosyayı seçtirir, ilgili sekmeyi açar ve işi başlatır */
let want=null,picking=false; $("file").addEventListener("cancel",()=>picking=false); const press=id=>()=>$(id).click();
const GO={net:{tab:"net",set:{sharp:.5,noise:.25,scale:2}},yuz:{tab:"yuz"},renk:{tab:"renk"},video:{tab:"duzen",v:1},pus:{tab:"arac",tool:"pus",run:press("haze")},bulanik:{tab:"arka",set:{bg:"blur"}},sicak:{tab:"renk",set:{...PRESETS["Sıcak"]}},gizle:{tab:"yuz",set:{face:"pixel"}},sil:{tab:"arac",tool:"sil",run:()=>setBrush("wipe")},
  vesika:{tab:"arac",tool:"vesika",run:press("passport")},urun:{tab:"arac",tool:"urun",cok:true,run:press("product")},renkli:{tab:"renk",set:{clr:1}},isik:{tab:"renk",set:{lt:.6}},arka:{tab:"arka",set:{bg:"clear"}},goz:{tab:"arac",tool:"sena",set:{eye:.7}},gif:{tab:"arac",tool:"gif",v:1},belge:{tab:"arac",tool:"belge",run:()=>$("doc").click()},cizim:{tab:"arac",tool:"efekt",set:{art:1}},araclar:{tab:"arac"},sabit:{tab:"arac",tool:"sabit",v:1,set:{stab:true}}};
function ask(w){ want=w; const f=$("file"); f.multiple=!w?.run||!!w.cok; f.accept=(w?(w.v?"video/*":"image/*"):"image/*,video/*")+(touch||w?.v?"":",.heic,.heif"); picking=true; f.click(); }
document.querySelectorAll("[data-pick]").forEach(b=>b.onclick=()=>ask(null));
document.querySelectorAll("[data-ekle]").forEach(b=>b.onclick=()=>ask({tab:"arac",tool:b.dataset.ekle,v:b.dataset.ekle==="birles"}));
document.querySelectorAll("[data-hazirla]").forEach(b=>b.onclick=()=>$("run").click());
$("file").onchange=e=>{ picking=false; const w=want,l=[...e.target.files]; want=null; e.target.value=""; basla(l,w); };
const goster2=id=>{ const p=document.querySelector(".panels"),e=$(id); if(e.offsetParent) p.scrollTop+=e.getBoundingClientRect().top-p.getBoundingClientRect().top-12; };
// Başlatılan işin ayarı panelde görünür yere gelsin
const goster1=s=>{ const l=Object.keys(s||{}).filter(k=>s[k]!==START[k]); if(!l.length||l.length>3||Object.values(PRESETS).some(p=>JSON.stringify(p)===JSON.stringify(s))) return; const k=l[0],e=document.querySelector(`[data-k=${k}]`)||document.querySelector(`[name=${k}]`)||$(k),q=e?.closest("label.ctl,fieldset,label.check"),p=document.querySelector(".panels"); if(q?.offsetParent) p.scrollTop+=q.getBoundingClientRect().top-p.getBoundingClientRect().top-16; };
function basla(l,w){ if(l.length&&$("ornek").open) $("ornek").close(); const evden=$("work").hidden; if(evden) $("polT").value=""; const fit=w&&l.length&&l.every(f=>isVideo(f)===!!w.v),it=addFiles(l,fit?w.set:undefined); if(it&&!fit&&evden){ document.querySelector(`[name=tab][value=${it.video?"duzen":"net"}]`).click(); document.querySelector(".panels").scrollTop=0; } if(!it||!fit) return; document.querySelector(`[name=tab][value=${w.tab}]`).click(); if(w.tool) showTool(w.tool); if(w.run&&!(w.cok&&l.length>1)) it.todo=w.run; requestAnimationFrame(()=>it===cur&&goster1(w.set)); return it; }
$("goHome").onclick=()=>{$("work").hidden=true;$("home").hidden=false;grid();odak(document.querySelector(".mnav [aria-current]"))};
function kaldir(it){ const n=items.indexOf(it); if(n<0) return; items.splice(n,1); if(it.yid) yarimSil(it.yid); if(it.video&&(it.state==="run"||it.state==="wait")) it.stop?.(); for(const i of items) if(i.koken===it) i.koken=null; if(open1.it===it) hold(); setTimeout(()=>{ for(const u of new Set([it.url,it.out,it.cmp,it.once])) if(u) URL.revokeObjectURL(u); },5000); $("strip").replaceChildren(); if(it===cur){ if(items.length) select(items[Math.min(n,items.length-1)]); else if(!$("work").hidden) $("goHome").click(); } strip(); }
$("kapatBu").onclick=()=>{ if(jobbing||cur.state==="run") return toast("İşlem sürüyor. Bitince tekrar dene."); if((kirli(cur)||cur.dilim?.yeni)&&!confirm("Kaydetmediğin değişiklikler silinecek. Kapatılsın mı?")) return; kaldir(cur); };
$("gizleAc").onclick=()=>{ document.querySelector("[name=tab][value=yazi]").click(); setBrush("mark"); $("brush").scrollIntoView({block:"nearest"}); };
// Safari tuvalden WebP veremez; o cihazda seçenek görünmez
document.querySelectorAll(".seg").forEach(s=>{ if(s.closest("fieldset")?.querySelector("legend")) return; const p=s.previousElementSibling,ad=p?.matches(".ctl")&&(p.querySelector("span")||p).firstChild.textContent.trim()||s.closest("[data-title]")?.dataset.title||s.closest("dialog")?.getAttribute("aria-label"); if(ad){ s.setAttribute("role","radiogroup"); s.setAttribute("aria-label",ad); } }); // ekran okuyucu seçeneklerin neyle ilgili olduğunu söyler
let webpYaz=true; function webpBak(){ webpYaz=newCanvas(1,1)[0].toDataURL("image/webp").startsWith("data:image/webp"); if(!webpYaz) document.querySelector("[name=fmt][value=webp]").parentElement.hidden=true; }
let kind="photo",kept=[];
/* Yarım kalan iş: kaydedilmemiş fotoğraf, ayarlarıyla birlikte cihazda durur; telefon uygulamayı kapatsa da geri gelir */
let yarimlar=[],yz=0,yis=Promise.resolve(); const YBEN=Date.now().toString(36)+Math.random().toString(36).slice(2,8),YEN=60e6,YKAC=12,YGUN=14*864e5;
navigator.locks?.request("yarim-"+YBEN,()=>new Promise(()=>{})).catch(()=>{}); // açık sekmenin işi başka sekmede "yarım kalmış" görünmesin
const yarimSor=(ms=900)=>{ clearTimeout(yz); yz=setTimeout(yarimYaz,ms); };
const yarimSil=id=>{ yarimlar=yarimlar.filter(q=>q.id!==id); return yis=yis.then(()=>Yarim.sil(id)).catch(e=>console.warn("yarım",e)); };
function yarimYaz(){ clearTimeout(yz); return yis=yis.then(async()=>{ let n=0,top=0; for(const i of [...items]){ if(i.video||i.ornek||!i.w) continue; try{
  if(!kirli(i)){ if(i.yid){ const id=i.yid; i.yid=i.yq=null; await Yarim.sil(id); } continue; }
  if(i.file.size>YEN||++n>YKAC||(top+=i.file.size)>200e6) continue; const q=snap(i),th=i.mark.s.length||veiled(i)?"":i.wipe.length||!plain(i.geo)?i.gkan===gkAn(i)&&i.gk||"":i.deco.st.length?i.gkst===JSON.stringify(i.deco.st)&&i.gk||"":i.thumb||""; if(i.yid&&i.yq===q&&i.yb===i.bgi&&!(th&&!i.yt)) continue;
  const yeni=!i.yid||i.yb!==i.bgi,z=i.bgi,zemin=yeni&&z?await new Promise(r=>z.toBlob(r,"image/jpeg",.92)):null; if(!items.includes(i)) continue; const id=i.yid||YBEN+"-"+(yarimYaz.n=(yarimYaz.n||0)+1);
  await Yarim.yaz({id,ben:YBEN,name:i.file.name,type:i.file.type,thumb:th,snap:q,ilk:i.hist[0],zaman:Date.now(),ek:{made:i.made,sid:i.sid,dpi:i.dpi,passport:i.passport,vb:i.vb,ham:i.ham,soy:i.soy,giz:i.giz,urun:i.urun,tarih:i.tarih,tip:i.tip,toplu:i.toplu}},yeni?{ana:i.file,zemin}:null); i.yid=id; i.yq=q; i.yb=z; i.yt=!!th; if(!items.includes(i)) await Yarim.sil(id); }catch(e){ console.warn("yarım",e); } } await studyoYaz(); }).catch(e=>console.warn("yarım",e)); }
// Stüdyo açıkken uygulama kapanırsa oradaki iş de durur; Stüdyo kapanınca silinir
const saydamMi=c=>{ const [k,q]=newCanvas(48,48); q.drawImage(c,0,0,48,48); return q.getImageData(0,0,48,48).data.some((v,i)=>i%4===3&&v<250); };
let sid1=null,san=null; async function studyoYaz(){ if(typeof Studio==="undefined") return; if(!Studio.degisti){ if(sid1){ const id=sid1; sid1=san=null; await Yarim.sil(id); } return; } if(san===Studio.an) return; const an=Studio.an,c=Studio.yedek(),ana=await toBlob(c,"image/png"),id=sid1||YBEN+"-s"+Date.now().toString(36);
  await Yarim.yaz({id,ben:YBEN,name:studyoAd,type:"image/png",thumb:place(c,c.width,c.height,newGeo(),undefined,Math.min(1,200/Math.max(c.width,c.height))).toDataURL("image/png"),snap:"",ilk:"",zaman:Date.now(),ek:{made:true,dpi:studyoOlcu?.dpi&&studyoOlcu.dpi*Studio.olcek,tarih:studyoOlcu?.tarih,...(saydamMi(c)?{asis:true}:{})}},{ana,zemin:null}); sid1=id; san=an; }
document.addEventListener("visibilitychange",()=>{ if(document.hidden) yarimYaz(); }); addEventListener("pagehide",yarimYaz);
async function yarimBul(){ try{ const l=await Yarim.liste(); if(!l.length) return; const h=new Set((await navigator.locks?.query?.())?.held?.map(k=>k.name)); yarimlar=[]; for(const q of l.sort((a,b)=>b.zaman-a.zaman)){ if(h.has("yarim-"+q.ben)) continue; if(Date.now()-q.zaman>YGUN) yarimSil(q.id); else yarimlar.push({...q,video:false}); }
  if(!yarimlar.length) return; grid(); if(!$("home").hidden&&!items.length&&!document.querySelector("dialog[open]")) toast(yarimlar.length>1?"Kaydetmediğin "+yarimlar.length+" fotoğraf duruyor.":"Kaydetmediğin fotoğraf duruyor.","Devam et",()=>yarimAc(yarimlar[0])); }catch(e){ console.warn("yarım",e); } }
async function yarimAc(q){ if(!q||q.aciliyor) return; q.aciliyor=true; try{ const d=await Yarim.dosya(q.id); if(!d?.ana){ yarimSil(q.id).then(grid); return toast("Bu fotoğraf açılamadı."); } let bgi=null; if(d.zemin) try{ const b=await createImageBitmap(new Blob([d.zemin])); bgi=place(b,b.width,b.height,newGeo()); b.close(); }catch(e){ console.warn("yarım zemin",e); }
  const tam=z=>{ if(!z) return z; const o=JSON.parse(z); o.set={...START,...o.set}; return JSON.stringify(o); }; q.snap=tam(q.snap); q.ilk=tam(q.ilk); /* eski sürümde olmayan ayarlar */ const s=q.snap?JSON.parse(q.snap):{},ham=tam(q.ek.ham),eski=q.ek.sid&&kept.find(k=>k.id===q.ek.sid),sid=eski&&eski.time<=q.zaman&&!items.some(i=>i.sid===eski.id)?eski.id:undefined,it=addFiles([new File([d.ana],q.name,{type:q.type})],{...CLEAN},{...q.ek,sid,ornek:false,...(ham&&ham===q.snap?{asis:true}:{})}); yarimlar=yarimlar.filter(x=>x!==q);
  Object.assign(it,s,{yid:q.id,yq:q.snap,yb:bgi,kayit:null}); if(bgi){ it.bgi=bgi; if(it.zem) it.zemler={[it.zem]:bgi}; } if(q.snap) it.hist=q.ilk===q.snap?[q.snap]:[q.ilk,q.snap]; it.hi=it.hist.length-1; select(it); undoState(); }catch(e){ console.warn("yarım",e); q.aciliyor=false; toast("Bu fotoğraf şimdi açılamadı. Bir daha dene."); } }
function kutular(uygun){ const o=[],ac=(ad,src,yazi,is)=>{ const b=document.createElement("button"),s=document.createElement("span"); b.setAttribute("aria-label",ad+(yazi?", "+yazi.toLocaleLowerCase("tr"):"")); if(src){ const m=new Image(); m.alt=""; m.src=src; b.append(m); } s.textContent=yazi; b.append(s); b.onclick=is; return b; };
  for(const it of items) if(uygun(it)) o.push([ac(it.file.name+(it.state==="done"?", hazır":""),kapak(it),label(it)||(kirli(it)?"Kaydedilmedi":it.ornek?"Örnek":""),()=>{ $("home").hidden=true; $("work").hidden=false; select(it); }),it.sid]);
  for(const q of yarimlar) if(uygun(q)) o.push([ac(q.name,q.thumb,"Kaydedilmedi",()=>yarimAc(q)),"yarim:"+q.id]);
for(const q of kept) if(uygun(q)&&!items.some(i=>i.sid===q.id)) o.push([ac(q.name,q.thumb,"",()=>reopen(q)),q.id]); return o; }
function grid(){ if($("home").hidden) return; const v=kind==="video",add=document.createElement("button"),l=kutular(i=>i.video===v); add.className="add"; add.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'; add.append(v?"Video seç":"Fotoğraf seç"); add.onclick=()=>ask(v?GO.video:{tab:"net"});
  $("grid").replaceChildren(add,...l.map(([b,id])=>tile(b,id))); $("isNot").textContent=l.length?"Kaydettiklerin uygulamanın içinde durur. "+(touch?"Telefonuna almak için aç, İndir okuna dokun."+(ios&&!navigator.standalone?" Safari bir hafta açılmayan sitenin kayıtlarını silebilir: önemli olanı indir ya da uygulamayı ana ekrana ekle.":""):"Bilgisayarına almak için aç, İndir düğmesine bas."):"Kaydettiğin "+(v?"videolar":"fotoğraflar")+" burada birikir, sonra kaldığın yerden sürdürürsün.";
  const d=kutular(()=>true).slice(0,8); $("devam").hidden=!d.length; $("devamListe").replaceChildren(...d.map(q=>q[0])); }
const shelf=()=>Depo.list().then(l=>{ kept=l; grid(); kapakYenile(); },e=>console.error(e));
// Eski sürümde kaydedilen videoların küçük resmi işlenmemiş kareden alınmıştı: boşken bir kez yenilenir
let yenileniyor=false; async function kapakYenile(){ if(yenileniyor||!kept.some(k=>k.eskiKapak)) return; yenileniyor=true; try{ await new Promise(r=>setTimeout(r,1500)); for(const k of kept.filter(k=>k.eskiKapak)){ try{ const th=await kare(await Depo.file(k.id)),yaz=th&&await Depo.kapak(k.id,th); /* kare alınamadıysa kayıt bozulmaz, sonraki açılışta yeniden denenir */ if(!th||yaz){ k.thumb=th; for(const i of items) if(i.sid===k.id) i.look=th; } if(th) k.eskiKapak=false; grid(); }catch(e){ console.warn("küçük resim",e); } } } finally{ yenileniyor=false; } }
function tile(b,id){ const d=document.createElement("div"); d.className="tile"; d.append(b); if(id==null) return d; const x=document.createElement("button"); x.className="bin"; x.setAttribute("aria-label",((id+"").startsWith("yarim:")?"Kaydedilmemiş işi sil: ":"Kayıtlı dosyayı sil: ")+(b.getAttribute("aria-label")||"")); x.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>';
  x.onclick=async()=>{ if((id+"").startsWith("yarim:")){ if(confirm("Kaydetmediğin bu iş silinsin mi? Geri alınamaz.")){ await yarimSil(id.slice(6)); grid(); } return; } if(!confirm("Bu dosya uygulamadan silinsin mi? Geri alınamaz.")) return; try{ await Depo.remove(id); for(const i of items.filter(i=>i.sid===id)) kaldir(i); }catch(e){ toast(e.message); } shelf(); }; d.append(x); return d; }
async function reopen(q){ try{ const f=await Depo.file(q.id); if(!items.some(i=>i.sid===q.id)) { const v=/-vesikalik/.test(q.name),h=new Uint8Array(await f.slice(0,18).arrayBuffer()),dpi=h[0]===255&&h[3]===224&&h[13]===1&&h[14]*256+h[15]||(v?600:0); if(items.some(i=>i.sid===q.id)) return; addFiles([f],{...CLEAN},{made:true,sid:q.id,asis:true,look:q.thumb,...(dpi?{dpi}:{}),...(v?{passport:true,vb:/-(35x45|51x51)/.exec(q.name)?.[1]}:{})}); } }catch(e){ toast(e.message); shelf(); } }
document.querySelectorAll("[data-kind]").forEach(b=>b.onclick=()=>{ kind=b.dataset.kind; document.querySelectorAll("[data-kind]").forEach(q=>q.setAttribute("aria-pressed",q===b)); grid(); });
addEventListener("dragover",e=>{e.preventDefault();document.body.classList.add("over")});
addEventListener("dragleave",e=>{if(!e.relatedTarget)document.body.classList.remove("over")});
addEventListener("drop",e=>{e.preventDefault();document.body.classList.remove("over");if(document.querySelector("#scan[open],.studio")) return toast("Önce açık olan işi bitir."); document.querySelectorAll("dialog[open]").forEach(d=>d.close()); addFiles(e.dataTransfer.files)});

