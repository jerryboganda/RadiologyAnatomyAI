in vec2 uv; out vec4 o; uniform float uCT;
float dec(float v){ float x=v*255.; if(uCT<.5) return x; return x<45.?mix(-1024.,-200.,x/45.):x<205.?mix(-200.,300.,(x-45.)/160.):x<245.?mix(300.,1500.,(x-205.)/40.):mix(1500.,3000.,(x-245.)/10.); }
uniform sampler3D uV,uV2; uniform usampler3D uL; uniform sampler2D uPal; uniform vec3 uDim; uniform vec3 uO,uU,uW; uniform vec2 uWin; uniform int uSel,uHov,uAx,uTwo; uniform float uAll,uSwipe,uPxv; uniform int uSlab,uMip; uniform vec3 uAccent,uBg;
float samp(vec3 p){ // Catmull-Rom in the plane, linear through it
 int a=uAx==0?1:0,b=uAx==2?1:2; vec2 q=vec2(p[a],p[b]); vec2 c=floor(q-.5)+.5,f=q-c; vec2 w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f); vec2 w12=w1+w2,t0=c-1.,t3=c+2.,t12=c+w2/w12; float s=0.,ws=0.;
 vec2 T[3]; T[0]=t0; T[1]=t12; T[2]=t3; vec2 K[3]; K[0]=w0; K[1]=w12; K[2]=w3; bool two=uTwo==1&&uv.x>uSwipe;
 for(int i=0;i<3;i++)for(int j=0;j<3;j++){ if(i!=1&&j!=1) continue; float w=K[i].x*K[j].y; vec3 r=p; r[a]=T[i].x; r[b]=T[j].y; r/=uDim; s+=w*(two?texture(uV2,r).r:texture(uV,r).r); ws+=w; } return clamp(s/ws,0.,1.); }
// a thick slab looks through `uSlab` voxels on each side: their mean (0), the brightest (1) or the darkest (2)
float slab(vec3 p){ bool two=uTwo==1&&uv.x>uSwipe; float top=0.,low=1.,sum=0.,n=0.; for(int k=-uSlab;k<=uSlab;k++){ vec3 r=p; r[uAx]+=float(k); if(r[uAx]<0.||r[uAx]>uDim[uAx]) continue; r/=uDim; float s=two?texture(uV2,r).r:texture(uV,r).r; top=max(top,s); low=min(low,s); sum+=dec(s); n+=1.; } return uMip==1?dec(top):uMip==2?dec(low):sum/max(n,1.); }
void main(){ vec3 p=uO+uU*uv.x+uW*uv.y; if(any(lessThan(p,vec3(0.)))||any(greaterThan(p,uDim))){ o=vec4(uBg,1.); return; }
 float h=uSlab>0?slab(p):dec(samp(p)); float g=clamp((h-(uWin.x-uWin.y*.5))/uWin.y,0.,1.); vec3 c=vec3(g);
 int a=uAx==0?1:0,b=uAx==2?1:2; vec2 q=vec2(p[a],p[b])-.5; ivec2 ci=ivec2(floor(q+.5)); vec2 f=q-vec2(ci); vec2 K[3]; K[0]=.5*(.5-f)*(.5-f); K[1]=.75-f*f; K[2]=.5*(.5+f)*(.5+f);
 int L[9]; float W[9]; ivec3 base=ivec3(floor(p)); ivec3 mx=ivec3(uDim)-1; float ws=0.,wh=0.;
 for(int i=0;i<9;i++){ ivec3 r=base; r[a]=ci.x+i%3-1; r[b]=ci.y+i/3-1; r=clamp(r,ivec3(0),mx); int l=int(texelFetch(uL,r,0).r); L[i]=l; W[i]=K[i%3].x*K[i/3].y; if(l==uSel) ws+=W[i]; if(l==uHov) wh+=W[i]; }
 if(uAll>.001){ float t1=0.,t2=0.; int l1=0; for(int i=0;i<9;i++){ float s=0.; bool dup=false; for(int j=0;j<9;j++) if(L[j]==L[i]){ if(j<i) dup=true; s+=W[j]; } if(dup) continue; if(s>t1){ t2=t1; t1=s; l1=L[i]; } else if(s>t2) t2=s; } vec4 k=texelFetch(uPal,ivec2(l1,0),0); float e=1.-smoothstep(0.,1.5*uPxv,t1-t2); if(l1>0) c=mix(c,k.rgb*(.25+.95*g),k.a*uAll*.42); c=mix(c,k.a>0.?k.rgb:vec3(.8),e*uAll*.5*step(.01,t2)*max(k.a,.35)); }
 if(uHov>0&&uHov!=uSel){ c=mix(c,vec3(1.),smoothstep(.5-uPxv,.5+uPxv,wh)*.13); c=mix(c,vec3(1.),(1.-smoothstep(.6*uPxv,1.5*uPxv,abs(wh-.5)))*.75); }
 if(uSel>0){ c=mix(c,uAccent*(.3+.9*g),smoothstep(.5-uPxv,.5+uPxv,ws)*.3); c=mix(c,uAccent,1.-smoothstep(.9*uPxv,1.9*uPxv,abs(ws-.5))); }
 if(uTwo==1&&abs(uv.x-uSwipe)<fwidth(uv.x)*1.) c=uAccent;
 o=vec4(c,1.); }
