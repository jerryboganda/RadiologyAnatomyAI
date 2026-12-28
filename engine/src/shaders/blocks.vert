layout(location=0) in uvec4 a; uniform mat4 M; uniform vec3 D; uniform sampler2D T; uniform float X; out vec3 c; out vec3 w; out vec2 q;
const vec3 N[6]=vec3[6](vec3(1,0,0),vec3(-1,0,0),vec3(0,1,0),vec3(0,-1,0),vec3(0,0,1),vec3(0,0,-1));
void main(){ uint f=a.w&7u, ao=(a.w>>3)&3u, k=a.w>>8; uint corner=(a.w>>5)&3u; vec3 p=vec3(a.xyz); w=p; q=vec2(corner==1u||corner==2u?1.:0.,corner>=2u?1.:0.);
 vec4 t=texelFetch(T,ivec2(int(k),0),0); vec3 n=N[f]; vec3 L=normalize(vec3(.35,-.75,.62)); float d=.5+.36*max(dot(n,L),0.)+.2*max(n.z,0.); d*=mix(.52,1.,float(ao)/3.); c=t.rgb*d; gl_Position=M*vec4(p-D*.5,1.); }
