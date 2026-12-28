in vec3 vN,vW; in vec4 vS; in vec3 vC; in vec2 vI; out vec4 o; uniform vec3 uEye,uAccent; void main(){ float r=1.-abs(dot(normalize(vN),normalize(uEye-vW))); o=vec4(uAccent,(.05+r*.2)*vS.b); }
