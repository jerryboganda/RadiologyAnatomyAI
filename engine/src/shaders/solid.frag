in vec3 vN,vW; in vec4 vS; in vec3 vC; in vec2 vI; out vec4 o;
uniform vec3 uEye,uAccent,uSky; uniform float uFocus,uClipOn; uniform vec4 uClip; float h3(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f); return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
void main(){ 
#if defined(FX)
 if(uClipOn>0.5 && dot(vec4(vW,1.),uClip)<0.) discard;
 float edge=0.; if(vS.r<.995){ float n=vn(vW*34.)*.86+vn(vW*88.)*.14; float d=vS.r*1.12-n; if(d<0.) discard; edge=1.-smoothstep(0.,.05,d); }
#endif

 vec3 N=normalize(vN); vec3 V=normalize(uEye-vW); if(dot(N,V)<0.) N=-N;
#if defined(FX)
 if(uClipOn>.5 && !gl_FrontFacing){ vec3 c=vC*vC*.92; c=mix(c,uAccent*uAccent,vS.b*.5); o=vec4(sqrt(c),1.-.98*vS.b); return; }
#endif
 vec3 b=vC*vC; float l=dot(b,vec3(.3,.6,.1)); b=mix(b,mix(vec3(l),b,.45)*.92,uFocus*(1.-vS.b));
 vec3 A=uAccent*uAccent; b=mix(b,A*.9,vS.b*.62); b*=1.+vS.a*.55;
 vec3 K=normalize(V+vec3(-.35*V.y-.2,.35*V.x,.75)); float k=dot(N,K)*.5+.5; k=k*k; float f=max(0.,N.z*.5+.5);
 vec3 c=b*(k*1.02+.05)*vec3(1.05,1.01,.96)+b*f*.2*uSky; c+=b*vec3(.1,.02,.01)*(1.-k);
 float r=pow(1.-max(0.,dot(N,V)),3.4); c+=r*(.13*uSky*(.4+b)+A*vS.b*.5);
 float s=pow(max(0.,dot(N,normalize(K+V))),42.); c+=s*mix(.075,.35,vI.y);
#if defined(FX)
 c=mix(c,vC*vC*1.5+.04,edge*.6);
#endif
 o=vec4(sqrt(clamp(c,0.,1.)),1.-.98*vS.b); }
