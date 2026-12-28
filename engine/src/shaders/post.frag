in vec2 uv; out vec4 o; uniform sampler2D uC,uD; uniform vec2 uPx; uniform vec2 uNF; uniform vec3 uA,uB,uAccent; uniform float uAO,uRad; uniform vec2 uFocusAt;
float Z(vec2 p){ float d=texture(uD,p).r; return uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x)); }
void main(){ vec4 c=texture(uC,uv); float d=texture(uD,uv).r; vec2 q=(uv-uFocusAt)*vec2(1.,.8); vec3 bg=mix(uA,uB,smoothstep(.05,.85,length(q))); bg+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5)-.5)/255.;
 if(d>=1.){ o=vec4(bg,1.); }
 else { float a=1.; if(uAO>.5){ float z=Z(uv),oc=0.; float R=uRad/z; for(int i=0;i<12;i++){ float t=float(i)*2.39996+.6; float rr=(i<5?.32:1.); vec2 p=uv+vec2(cos(t),sin(t))*R*rr*uPx*(.55+.45*fract(float(i)*.618)); float dz=z-Z(p); float rg=i<5?.012:.04; oc+=clamp(dz/rg,0.,1.)*(1.-smoothstep(rg*2.,rg*6.,dz)); } a=1.-oc/12.*.86; }
  vec3 k=c.rgb*mix(vec3(1.),vec3(a*.94+.06,a,a),1.); o=vec4(k,1.); }
 float m=0.; for(int i=0;i<8;i++){ float t=float(i)*.785398; m+=1.-texture(uC,uv+vec2(cos(t),sin(t))*uPx*1.6).a; } m/=8.; float self=1.-c.a; float e=smoothstep(.02,.4,m)*(1.-smoothstep(.55,.98,min(m,self))); o.rgb=mix(o.rgb,uAccent,e*.95); }
