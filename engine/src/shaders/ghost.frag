in vec3 vN,vW; in vec4 vS; in vec3 vC; in vec2 vI; out vec4 o; uniform vec3 uEye; uniform vec3 uInk; uniform float uClipOn; uniform vec4 uClip; float h3(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f); return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
void main(){ 
#if defined(FX)
 if(uClipOn>0.5 && dot(vec4(vW,1.),uClip)<0.) discard;
 float edge=0.; if(vS.r<.995){ float n=vn(vW*34.)*.86+vn(vW*88.)*.14; float d=vS.r*1.12-n; if(d<0.) discard; edge=1.-smoothstep(0.,.05,d); }
#endif
 vec3 N=normalize(vN),V=normalize(uEye-vW); float r=pow(1.-abs(dot(N,V)),1.7),k=uInk.g>.5?2.1:1.; o=vec4(mix(vC,uInk,.45),clamp((.035+r*.34)*k*vS.g,0.,1.)); }
