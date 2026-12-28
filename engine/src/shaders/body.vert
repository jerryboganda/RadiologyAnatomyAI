layout(location=0) in vec4 aP; layout(location=1) in vec4 aN;
uniform mat4 uVP; uniform vec3 uLo; uniform sampler2D uS,uO,uT;
out vec3 vN,vW; out vec4 vS; out vec3 vC; out vec2 vI;
void main(){ uint aId=uint(aP.w*65535.+.5),aC=uint(aN.w*127.+.5); ivec2 t=ivec2(int(aId)&63,int(aId)>>6); vS=texelFetch(uS,t,0); vec4 o=texelFetch(uO,t,0); vC=texelFetch(uT,t,0).rgb;
 vI=vec2(float(aId),aC==2u?1.:0.); if(aC==1u) vC=mix(vC,vec3(.9,.87,.79),.82); else if(aC==2u) vC=vec3(.95,.93,.87); else if(aC==3u) vC=vec3(.93,.89,.83); else if(aC==4u) vC=mix(vC,vec3(.84,.48,.45),.7);
 vec3 w=aP.xyz*2.+uLo; w+=o.xyz; vW=w; vN=aN.xyz; gl_Position=uVP*vec4(w,1.); }
