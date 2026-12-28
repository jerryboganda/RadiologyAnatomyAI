in vec2 uv; out vec4 o; uniform sampler2D uT; void main(){ o=vec4(texture(uT,uv).rgb,1.); }
