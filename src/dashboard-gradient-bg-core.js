// Живий фон «Мого дашборда»: шейдер і налаштування з AnimatedWebs Gradient Studio (стиль Plasma).
// Чиста частина без DOM і WebGL; показ — dashboard-gradient-bg.js. Малюється на відеокарті цього
// комп’ютера: жодних файлів, мережі чи сховища. Рядок шейдера не редагуємо — кольори, швидкість та
// інші параметри змінюються лише через PLASMA_BACKGROUND.

/** Налаштування, які власник вибрав у студії 2026-12-05. */
export const PLASMA_BACKGROUND = Object.freeze({"style": 6, "styleName": "Plasma", "cols": ["#2f0e16", "#d0254d", "#000000", "#000000"], "seed": 191, "loop": 0, "cursor": 0, "p": {"speed": 0.622, "scale": 1.23, "warp": 1.232, "angle": 29, "soft": 0.419, "detail": 4, "bands": 0, "flowX": 1, "flowY": -0.6, "mstr": 0.8, "grain": 0.306, "vig": 0, "pix": 1, "post": 0, "dither": 0, "glow": 0.992, "hue": 0, "sat": 1, "con": 1, "bri": 0}});

// Кольори «Плазми» за родом військ: [тінь, колір роду військ]; решта налаштувань — з експорту без змін.
// Світлі кольори (золото РВ, бурштин артилерії) трохи приглушені, щоб білий текст над фоном лишався читабельним.
export const BRANCH_PLASMA_COLORS = Object.freeze({
  air: Object.freeze(['#0b1f3d', '#2a78db']),
  pvk: Object.freeze(['#111b38', '#4b7bec']),
  rocket: Object.freeze(['#2a1f05', '#a87a12']),
  dshv: Object.freeze(['#2f0e16', '#d0254d']),
  army: Object.freeze(['#15260b', '#5a9230']),
  artillery: Object.freeze(['#2e2009', '#b9842a']),
  custom: Object.freeze(['#0c2925', '#2f9a8e']),
});

export function plasmaForBranch(branch) {
  const colors = BRANCH_PLASMA_COLORS[branch];
  if (!colors) return PLASMA_BACKGROUND;
  return Object.freeze({ ...PLASMA_BACKGROUND, cols: Object.freeze([...colors, '#000000', '#000000']) });
}

export const GRADIENT_VERTEX_SHADER = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';

export const GRADIENT_FRAGMENT_SHADER = "precision highp float;\nuniform vec2 u_res; uniform float u_time; uniform vec3 u_c[6]; uniform float u_n; uniform int u_style;\nuniform float u_scale; uniform float u_warp; uniform float u_angle; uniform float u_soft; uniform float u_seed; uniform float u_detail; uniform float u_bands;\nuniform float u_loop; uniform vec2 u_flow; uniform vec2 u_mouse; uniform float u_mstr; uniform int u_mmode;\nuniform float u_grain; uniform float u_vig; uniform float u_pix; uniform float u_post; uniform float u_dither; uniform float u_glow;\nuniform float u_hue; uniform float u_sat; uniform float u_con; uniform float u_bri;\n#define TAU 6.28318530718\nvec3 mod289(vec3 x){return x-floor(x*(1./289.))*289.;} vec2 mod289(vec2 x){return x-floor(x*(1./289.))*289.;}\nvec3 permute(vec3 x){return mod289(((x*34.)+1.)*x);}\nfloat snoise(vec2 v){const vec4 C=vec4(.211324865405187,.366025403784439,-.577350269189626,.024390243902439);\nvec2 i=floor(v+dot(v,C.yy));vec2 x0=v-i+dot(i,C.xx);vec2 i1=(x0.x>x0.y)?vec2(1.,0.):vec2(0.,1.);vec4 x12=x0.xyxy+C.xxzz;x12.xy-=i1;\ni=mod289(i);vec3 p=permute(permute(i.y+vec3(0.,i1.y,1.))+i.x+vec3(0.,i1.x,1.));vec3 m=max(.5-vec3(dot(x0,x0),dot(x12.xy,x12.xy),dot(x12.zw,x12.zw)),0.);\nm=m*m;m=m*m;vec3 x=2.*fract(p*C.www)-1.;vec3 h=abs(x)-.5;vec3 ox=floor(x+.5);vec3 a0=x-ox;m*=1.79284291400159-.85373472095314*(a0*a0+h*h);\nvec3 g;g.x=a0.x*x0.x+h.x*x0.y;g.yz=a0.yz*x12.xz+h.yz*x12.yw;return 130.*dot(m,g);}\nfloat fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<6;i++){if(float(i)>=u_detail)break;s+=a*snoise(p);p=p*2.02+11.3;a*=.5;}return s;}\nfloat hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}\nvec2 hash2(vec2 p){return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453);}\nvec3 ramp(float t){t=clamp(t,0.,1.);float f=t*(u_n-1.);vec3 col=u_c[0];\nfor(int i=1;i<6;i++){float k=float(i);if(k<u_n){float w=smoothstep(k-.5-u_soft*.5,k-.5+u_soft*.5,f);col=mix(col,u_c[i],w);}}return col;}\nvec3 rampB(float t){if(u_bands>1.5){t=floor(t*u_bands)/(u_bands-1.);}return ramp(t);}\nvec3 hueShift(vec3 c,float a){const vec3 k=vec3(.57735);float ca=cos(a);return c*ca+cross(k,c)*sin(a)+k*dot(k,c)*(1.-ca);}\nfloat bayer(vec2 p){vec2 q=mod(floor(p),4.);float b=0.;\n if(q.y==0.)b=q.x==0.?0.:q.x==1.?8.:q.x==2.?2.:10.;else if(q.y==1.)b=q.x==0.?12.:q.x==1.?4.:q.x==2.?14.:6.;\n else if(q.y==2.)b=q.x==0.?3.:q.x==1.?11.:q.x==2.?1.:9.;else b=q.x==0.?15.:q.x==1.?7.:q.x==2.?13.:5.;return b/16.-.5;}\nfloat vor(vec2 p,out float edge){vec2 n=floor(p),f=fract(p);float d1=8.,d2=8.;\n for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=vec2(float(i),float(j));vec2 o=hash2(n+g);o=.5+.45*sin(u_time*.4+TAU*o);float d=length(g+o-f);\n  if(d<d1){d2=d1;d1=d;}else if(d<d2){d2=d;}}edge=d2-d1;return d1;}\nvec3 field(vec2 p,vec2 T,float tt){vec3 col;\nif(u_style==1){col=vec3(0.);float tw=0.;\n for(int i=0;i<6;i++){float k=float(i);if(k<u_n){vec2 q=vec2(sin(tt+k*2.1+u_seed),cos(tt*1.+k*1.7-u_seed))*(.35+.25*u_warp)*u_scale;\n  q+=vec2(fbm(q+T+k),fbm(q-T-k))*.25*u_warp;float d=length(p-q);float w=exp(-d*d/(.18+.5*u_soft)/u_scale);col+=u_c[i]*w;tw+=w;}}col/=max(tw,1e-3);}\nelse if(u_style==2){float n=fbm(p*.6+T);col=rampB(.5+.5*sin((p.y+u_warp*1.4*n)*3.1415+tt));}\nelse if(u_style==3){vec2 q=p+u_warp*.35*vec2(fbm(p+T),fbm(p-T));float r=length(q)/(.55*u_scale+.2);col=rampB(clamp(r+.06*sin(tt),0.,1.));}\nelse if(u_style==4){float x=p.x*.9+u_warp*.6*fbm(vec2(p.x*.5,0.)+T);float curtain=0.;\n for(int i=0;i<3;i++){float k=float(i);curtain+=smoothstep(.0,1.,1.-abs(p.y-(.25*sin(x*2.+tt+k*2.)+.4*fbm(vec2(x*1.5+k,k)+T)-.1+k*.18)))*.55;}\n col=mix(u_c[0],rampB(clamp(curtain*.8+.15*p.y+.3,0.,1.)),clamp(curtain,0.,1.));}\nelse if(u_style==5){vec2 e=vec2(.02,0.);float h=fbm(p+u_warp*vec2(fbm(p+T),fbm(p-T)));\n float hx=fbm(p+e+u_warp*vec2(fbm(p+e+T),fbm(p+e-T)))-h,hy=fbm(p+e.yx+u_warp*vec2(fbm(p+e.yx+T),fbm(p+e.yx-T)))-h;\n vec3 nrm=normalize(vec3(-hx*18.,-hy*18.,1.));float fres=pow(1.-nrm.z,1.5);float spec=pow(max(dot(reflect(vec3(0.,0.,-1.),nrm),normalize(vec3(.4,.6,1.))),0.),24.);\n col=rampB(clamp(.5+nrm.y*.9+nrm.x*.3,0.,1.))+spec*u_glow*.9+fres*.25;}\nelse if(u_style==6){float v=sin(p.x*2.+tt)+sin(p.y*2.3+tt*2.)+sin((p.x+p.y)*1.7-tt)+sin(length(p+vec2(sin(tt),cos(tt)))*3.);v+=u_warp*fbm(p+T)*2.;col=rampB(.5+.125*v);}\nelse if(u_style==7){float v=fbm(p*.8+u_warp*vec2(fbm(p+T),fbm(p+3.1-T)));float lines=abs(fract(v*(6.+u_bands*.5)+tt/TAU)-.5);\n float l=1.-smoothstep(.0,.06*(.4+u_soft),lines);col=mix(ramp(.5+.6*v),ramp(1.-(.5+.6*v)),l*.85);}\nelse if(u_style==8){float ed;vec2 q=p*1.6+u_warp*.4*vec2(fbm(p+T),fbm(p-T));float d=vor(q,ed);col=rampB(clamp(d*1.1,0.,1.));col+=(1.-smoothstep(0.,.08,ed))*u_glow*.6;}\nelse if(u_style==9){float r=length(p);float a=atan(p.y,p.x)+u_warp*1.6/(r+.35)+tt;vec2 q=vec2(cos(a),sin(a))*r;col=rampB(.5+.55*fbm(q*1.3+T));}\nelse if(u_style==10){float a=atan(p.y,p.x)/TAU+.5;a+=u_warp*.25*fbm(p+T)+tt/TAU;col=rampB(fract(a));}\nelse if(u_style==11){vec2 g=p*(5.+u_bands);vec2 id=floor(g),f=fract(g)-.5;float v=.5+.6*fbm(id/(5.+u_bands)*1.2+T);float r=.5*clamp(v,0.,1.)*(.6+u_soft*.5);\n float dot_=1.-smoothstep(r-.04,r+.04,length(f));col=mix(u_c[0],rampB(v),dot_);}\nelse if(u_style==12){float v=0.;for(int i=0;i<4;i++){float k=float(i);v+=sin(p.x*(1.2+k*.4)+p.y*(.6-k*.25)+tt*(1.+k)+u_warp*1.5*fbm(p*.5+T+k))/(1.+k);}\n float sheen=pow(.5+.5*sin(v*2.2),6.)*u_glow;col=rampB(.5+.28*v)+sheen*.45;}\nelse if(u_style==13){float y=p.y;float layer=0.;for(int i=0;i<6;i++){float k=float(i);float wv=.18*sin(p.x*(1.3+k*.37)+tt+k*1.9)+u_warp*.12*fbm(vec2(p.x*.7,k)+T);if(y>wv-.9+k*.32)layer=k;}\n col=rampB(layer/5.);}\nelse if(u_style==14){float flutes=8.+u_bands*2.;float fx=fract(p.x*flutes/u_scale);float bend=(fx-.5)*u_warp*.6;vec2 q=p+vec2(bend,bend*.3);\n vec2 r=vec2(fbm(q+T),fbm(q+vec2(4.1,2.3)-T));col=rampB(.5+.6*fbm(q+1.6*r));col+=pow(1.-abs(fx-.5)*2.,8.)*u_glow*.25;}\nelse if(u_style==15){vec2 q=p;float d=(q.x+q.y)*.7+u_warp*.5*fbm(q*.6+T);float v=fract(d*(1.+u_bands*.4)+tt/TAU);col=rampB(step(.5,v)*.5+.5*smoothstep(0.,1.,fract(d*.5)));}\nelse{vec2 q=vec2(fbm(p+T),fbm(p+vec2(5.2,1.3)-T));vec2 r=vec2(fbm(p+u_warp*2.*q+vec2(1.7,9.2)+T*1.3),fbm(p+u_warp*2.*q+vec2(8.3,2.8)-T*1.1));\n col=rampB(.5+.62*fbm(p+u_warp*2.4*r));}\nreturn col;}\nvoid main(){vec2 fc=gl_FragCoord.xy;if(u_pix>1.){fc=(floor(fc/u_pix)+.5)*u_pix;}\nvec2 uv=fc/u_res;float mn=min(u_res.x,u_res.y);vec2 p=(fc-.5*u_res)/mn;vec2 m=(u_mouse-.5)*u_res/mn;\nfloat c=cos(u_angle),s=sin(u_angle);p=mat2(c,-s,s,c)*p;m=mat2(c,-s,s,c)*m;\nif(u_mmode>0){vec2 d=p-m;float fall=exp(-dot(d,d)*6.)*u_mstr;\n if(u_mmode==1)p-=d*fall*.6;else if(u_mmode==2)p+=d*fall*.6;else{float a=fall*2.2;float cs=cos(a),sn=sin(a);p=m+mat2(cs,-sn,sn,cs)*d;}}\np*=u_scale;p+=u_seed;\nvec2 T;float tt;if(u_loop>0.){float a=TAU*u_time/u_loop;T=vec2(cos(a),sin(a))*.6;tt=a;}else{T=u_flow*u_time*.12;tt=u_time;}\nvec3 col=field(p,T,tt);\ncol=hueShift(col,u_hue);float L=dot(col,vec3(.299,.587,.114));col=mix(vec3(L),col,u_sat);col=(col-.5)*u_con+.5+u_bri;\nif(u_post>1.5){col=floor(col*u_post+.5)/u_post;}\nif(u_dither>0.){col+=bayer(fc/max(u_pix,1.))*u_dither*.12;}\nfloat v=length(uv-.5);col*=mix(1.,smoothstep(.85,.2,v),u_vig);\ncol+=(hash(gl_FragCoord.xy+fract(u_time))-.5)*u_grain*.18;\ngl_FragColor=vec4(clamp(col,0.,1.),1.);}";

const DEGREES = Math.PI / 180;

/** Колір «#rrggbb» як три частки 0–1; некоректний рядок — чорний. */
export function hexToRgb(hex) {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/iu.exec(String(hex ?? ''));
  return match ? match.slice(1).map(part => parseInt(part, 16) / 255) : [0, 0, 0];
}

/** Шість кольорів для uniform `u_c`: коротший список добивається останнім кольором. */
export function gradientColors(config) {
  const cols = config.cols.length ? config.cols : ['#000000'];
  return Array.from({ length: 6 }, (_, index) => hexToRgb(cols[Math.min(index, cols.length - 1)])).flat();
}

/** Значення uniform-ів, які не змінюються між кадрами: `[назва, тип, ...значення]`. */
export function gradientUniforms(config) {
  const p = config.p;
  return [
    ['u_n', 'f', config.cols.length], ['u_style', 'i', config.style], ['u_scale', 'f', p.scale], ['u_warp', 'f', p.warp],
    ['u_angle', 'f', p.angle * DEGREES], ['u_soft', 'f', p.soft], ['u_seed', 'f', config.seed * 3.17], ['u_detail', 'f', p.detail],
    ['u_bands', 'f', p.bands], ['u_loop', 'f', config.loop], ['u_flow', '2f', p.flowX, p.flowY], ['u_mstr', 'f', p.mstr],
    ['u_mmode', 'i', 0], ['u_mouse', '2f', 0.5, 0.5], ['u_grain', 'f', p.grain], ['u_vig', 'f', p.vig], ['u_pix', 'f', p.pix],
    ['u_post', 'f', p.post], ['u_dither', 'f', p.dither], ['u_glow', 'f', p.glow], ['u_hue', 'f', p.hue * DEGREES],
    ['u_sat', 'f', p.sat], ['u_con', 'f', p.con], ['u_bri', 'f', p.bri],
  ];
}

/** Нерухомий запасний фон: видно до старту WebGL і там, де WebGL немає. */
export const gradientFallback = config => `linear-gradient(120deg,${config.cols.join(',')})`;

/** Наступне значення часу шейдера: крок не довший за 50 мс, зациклення за `loop`. */
export function advanceGradientTime(config, time, deltaMs) {
  const step = Math.min(0.05, Math.max(0, deltaMs) / 1000);
  if (config.loop) return (time + step) % config.loop;
  return time + step * config.p.speed;
}
