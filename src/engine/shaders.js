// GLSL 300 es AAA Shaders for SHIFT // NEON (PBR + Shadows + Eldritch Warp + Void Sky + Particles + HDR Post-FX)

export const FULLSCREEN_VS = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 pos[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  vec2 p = pos[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

export const SHADOW_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;

uniform mat4 uModel;
uniform mat4 uLightVP;
uniform float uTime;
uniform float uWarpStrength;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  if (uWarpStrength > 0.001) {
    float w = uWarpStrength;
    wp.x += sin(wp.y * 1.9 + uTime * 2.1 + wp.z * 0.7) * 0.14 * w;
    wp.z += cos(wp.y * 1.5 - uTime * 1.7 + wp.x * 0.6) * 0.14 * w;
  }
  gl_Position = uLightVP * wp;
}
`;

export const SHADOW_FS = `#version 300 es
precision highp float;
void main() {
  // Depth written automatically
}
`;

export const PBR_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aTangent;

uniform mat4 uModel;
uniform mat4 uViewProj;
uniform mat4 uLightVP;
uniform mat3 uNormalMat;
uniform vec2 uUvScale;
uniform vec2 uUvOffset;
uniform float uTime;
uniform float uWarpStrength;

out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vTangent;
out float vBitangentSign;
out vec2 vUv;
out vec4 vShadowCoord;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  if (uWarpStrength > 0.001) {
    float w = uWarpStrength;
    wp.x += sin(wp.y * 1.9 + uTime * 2.1 + wp.z * 0.7) * 0.14 * w;
    wp.z += cos(wp.y * 1.5 - uTime * 1.7 + wp.x * 0.6) * 0.14 * w;
    wp.y += sin(wp.x * 1.2 + wp.z * 1.2 + uTime * 1.3) * 0.05 * w;
  }
  vWorldPos = wp.xyz;
  vNormal = normalize(uNormalMat * aNormal);
  vTangent = normalize(uNormalMat * aTangent.xyz);
  vBitangentSign = aTangent.w;
  vUv = aUv * uUvScale + uUvOffset;
  vShadowCoord = uLightVP * wp;
  gl_Position = uViewProj * wp;
}
`;

export const PBR_FS = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vTangent;
in float vBitangentSign;
in vec2 vUv;
in vec4 vShadowCoord;

uniform vec3 uCamPos;
uniform float uTime;
uniform float uInsight;

// Material properties
uniform vec3 uBaseColor;
uniform vec3 uEmissiveColor;
uniform float uRoughness;
uniform float uMetallic;
uniform float uOpacity;
uniform float uUnlit;
uniform float uHasAlbedoMap;
uniform float uHasNormalMap;
uniform float uHasRoughMap;
uniform float uHasEmissiveMap;
uniform float uNormalStrength;
uniform vec3 uRimColor;
uniform float uRimPower;
uniform float uReceiveShadow;
uniform float uEldritchPulse;

uniform sampler2D uAlbedoMap;
uniform sampler2D uNormalMap;
uniform sampler2D uRoughMap;
uniform sampler2D uEmissiveMap;
uniform sampler2D uShadowMap;

// Lighting
uniform vec3 uDirLightDir;
uniform vec3 uDirLightColor;

uniform vec3 uSpotPos;
uniform vec3 uSpotDir;
uniform vec3 uSpotColor;
uniform vec2 uSpotAngles; // cosOuter, cosInner

uniform vec3 uPointPos[4];
uniform vec3 uPointColor[4];
uniform float uPointRadius[4];

uniform vec3 uAmbientSky;
uniform vec3 uAmbientGround;
uniform vec3 uFogColor;
uniform float uFogDensity;

out vec4 fragColor;

const float PI = 3.14159265359;

float DistributionGGX(vec3 N, vec3 H, float roughness) {
  float a = roughness * roughness;
  float a2 = a * a;
  float NdotH = max(dot(N, H), 0.0);
  float NdotH2 = NdotH * NdotH;
  float denom = NdotH2 * (a2 - 1.0) + 1.0;
  return a2 / max(PI * denom * denom, 0.0001);
}

float GeometrySchlickGGX(float NdotV, float roughness) {
  float r = roughness + 1.0;
  float k = (r * r) / 8.0;
  return NdotV / max(NdotV * (1.0 - k) + k, 0.0001);
}

float GeometrySmith(vec3 N, vec3 V, vec3 L, float roughness) {
  float NdotV = max(dot(N, V), 0.0);
  float NdotL = max(dot(N, L), 0.0);
  return GeometrySchlickGGX(NdotV, roughness) * GeometrySchlickGGX(NdotL, roughness);
}

vec3 FresnelSchlick(float cosTheta, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

vec3 evalLight(vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 albedo, float roughness, float metallic, vec3 F0) {
  float NdotL = max(dot(N, L), 0.0);
  if (NdotL <= 0.0001) return vec3(0.0);
  vec3 H = normalize(V + L);
  float NDF = DistributionGGX(N, H, roughness);
  float G = GeometrySmith(N, V, L, roughness);
  vec3 F = FresnelSchlick(max(dot(H, V), 0.0), F0);

  vec3 spec = (NDF * G * F) / max(4.0 * max(dot(N, V), 0.0) * NdotL, 0.001);
  vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
  return (kD * albedo / PI + spec) * radiance * NdotL;
}

float calcShadow(vec4 sc, vec3 N, vec3 L) {
  if (uReceiveShadow < 0.5) return 1.0;
  vec3 proj = sc.xyz / max(sc.w, 0.0001);
  proj = proj * 0.5 + 0.5;
  if (proj.x < 0.01 || proj.x > 0.99 || proj.y < 0.01 || proj.y > 0.99 || proj.z > 0.999) {
    return 1.0;
  }
  float bias = max(0.0032 * (1.0 - dot(N, L)), 0.0011);
  vec2 texel = vec2(1.0 / 1536.0);
  float shadow = 0.0;
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      float depth = texture(uShadowMap, proj.xy + vec2(x, y) * texel).r;
      shadow += (proj.z - bias > depth) ? 0.18 : 1.0;
    }
  }
  return shadow / 9.0;
}

void main() {
  vec4 albedoSample = vec4(1.0);
  if (uHasAlbedoMap > 0.5) {
    albedoSample = texture(uAlbedoMap, vUv);
  }
  vec3 albedo = pow(max(albedoSample.rgb, vec3(0.0001)), vec3(2.2)) * uBaseColor;
  float alpha = albedoSample.a * uOpacity;
  if (alpha < 0.01) discard;

  vec3 emissive = uEmissiveColor;
  if (uHasEmissiveMap > 0.5) {
    vec3 em = texture(uEmissiveMap, vUv).rgb;
    emissive += pow(max(em, vec3(0.0)), vec3(2.0)) * 2.4;
  }

  if (uUnlit > 0.5) {
    vec3 outCol = albedo + emissive;
    float dist = length(uCamPos - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity * 0.55, 1.5));
    outCol = mix(outCol, uFogColor, clamp(fogFactor, 0.0, 0.85));
    fragColor = vec4(outCol, alpha);
    return;
  }

  float roughness = uRoughness;
  float metallic = uMetallic;
  if (uHasRoughMap > 0.5) {
    vec3 rm = texture(uRoughMap, vUv).rgb;
    roughness = clamp(roughness * (0.45 + rm.r * 0.85), 0.06, 0.98);
    metallic = clamp(metallic * (0.5 + rm.g * 0.7), 0.0, 1.0);
  } else {
    roughness = clamp(roughness, 0.06, 0.98);
  }

  vec3 N = normalize(vNormal);
  if (uHasNormalMap > 0.5) {
    vec3 T = normalize(vTangent - dot(vTangent, N) * N);
    vec3 B = cross(N, T) * vBitangentSign;
    vec3 nSample = texture(uNormalMap, vUv).xyz * 2.0 - 1.0;
    nSample.xy *= uNormalStrength;
    N = normalize(mat3(T, B, N) * nSample);
  }
  if (!gl_FrontFacing) N = -N;

  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 F0 = mix(vec3(0.04), albedo, metallic);

  vec3 Lo = vec3(0.0);

  // 1) Directional Key Light + Soft Shadow
  vec3 Ldir = normalize(-uDirLightDir);
  float shadow = calcShadow(vShadowCoord, N, Ldir);
  Lo += evalLight(N, V, Ldir, uDirLightColor * shadow, albedo, roughness, metallic, F0);

  // 2) Desk / Hall Spot Light
  vec3 toSpot = uSpotPos - vWorldPos;
  float spotDist = length(toSpot);
  if (spotDist < 24.0) {
    vec3 Lspot = toSpot / max(spotDist, 0.001);
    float theta = dot(Lspot, normalize(-uSpotDir));
    float spotCone = smoothstep(uSpotAngles.x, uSpotAngles.y, theta);
    float atten = 1.0 / (1.0 + 0.16 * spotDist + 0.065 * spotDist * spotDist);
    // Spot also softened slightly by shadow for desk grounding
    float spotShadow = mix(1.0, shadow, 0.45);
    Lo += evalLight(N, V, Lspot, uSpotColor * spotCone * atten * spotShadow, albedo, roughness, metallic, F0);
  }

  // 3) 4 Dynamic Point Lights
  for (int i = 0; i < 4; i++) {
    float rad = uPointRadius[i];
    if (rad <= 0.01) continue;
    vec3 diff = uPointPos[i] - vWorldPos;
    float d = length(diff);
    if (d < rad) {
      vec3 Lp = diff / max(d, 0.001);
      float fade = clamp(1.0 - d / rad, 0.0, 1.0);
      float atten = (fade * fade) / (1.0 + 0.22 * d * d);
      Lo += evalLight(N, V, Lp, uPointColor[i] * atten, albedo, roughness, metallic, F0);
    }
  }

  // 4) Procedural Hemisphere Ambient + Analytic Environment Specular (Wet/Metallic sheen!)
  float hemi = N.y * 0.5 + 0.5;
  vec3 ambColor = mix(uAmbientGround, uAmbientSky, hemi);
  vec3 kS = FresnelSchlick(max(dot(N, V), 0.0), F0);
  vec3 kD = (1.0 - kS) * (1.0 - metallic);
  vec3 ambient = kD * albedo * ambColor;

  // Fake studio/industrial overhead reflection strips for metallic & polished surfaces
  vec3 R = reflect(-V, N);
  float strip = smoothstep(0.65, 0.96, sin(R.x * 5.0 + R.z * 2.0) * 0.5 + 0.5) * smoothstep(0.0, 0.7, R.y);
  vec3 envTint = mix(vec3(0.95, 0.88, 0.75), vec3(0.20, 0.95, 0.75), uInsight * 0.85);
  vec3 envSpec = kS * mix(ambColor * 0.9, envTint * (0.45 + strip * 1.1), 1.0 - roughness) * (1.0 - roughness * 0.75);
  ambient += envSpec * 0.65;

  // 5) Rim / Eldritch Fresnel Glow
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), max(uRimPower, 1.0));
  vec3 rim = uRimColor * fresnel;
  if (uEldritchPulse > 0.01) {
    float wave = 0.55 + 0.45 * sin(uTime * 3.1 + vWorldPos.y * 2.4 + vWorldPos.z * 1.2);
    vec3 abyssGlow = mix(vec3(0.14, 0.90, 0.68), vec3(0.95, 0.74, 0.24), wave);
    rim += abyssGlow * fresnel * uEldritchPulse * (0.65 + 0.65 * uInsight);
  }

  vec3 color = ambient + Lo + emissive + rim;

  // 6) Atmospheric Distance + Low-Lying Height Fog
  float dist = length(uCamPos - vWorldPos);
  float heightFog = exp(-max(vWorldPos.y + 1.2, 0.0) * 0.28) * (0.18 + uInsight * 0.32);
  float fogAmount = 1.0 - exp(-pow(dist * uFogDensity, 1.38));
  fogAmount = clamp(fogAmount + heightFog * clamp(dist * 0.055, 0.0, 0.65), 0.0, 0.96);
  color = mix(color, uFogColor, fogAmount);

  fragColor = vec4(color, alpha);
}
`;

export const SKY_VS = `#version 300 es
precision highp float;
out vec2 vNdc;
void main() {
  vec2 pos[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  vec2 p = pos[gl_VertexID];
  vNdc = p;
  gl_Position = vec4(p, 0.9999, 1.0);
}
`;

export const SKY_FS = `#version 300 es
precision highp float;

in vec2 vNdc;
uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uInsight;
uniform float uBossMode;

out vec4 fragColor;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = m * p * 2.04;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec4 wp = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(wp.xyz / wp.w - uCamPos);

  // Base industrial ceiling/horizon dusk
  float y = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 corpBot = vec3(0.04, 0.048, 0.055);
  vec3 corpTop = vec3(0.07, 0.085, 0.095);
  vec3 col = mix(corpBot, corpTop, y);

  // Eldritch abyssal sky (appears strongly with Insight and in True Shift / Boss)
  float eldritch = clamp(uInsight * 0.85 + uBossMode * 0.9, 0.0, 1.0);
  if (eldritch > 0.02) {
    float ang = atan(dir.x, -dir.z);
    float elev = dir.y;
    // Swirling non-Euclidean vortex overhead
    float r = length(dir.xz) / max(abs(dir.y) + 0.35, 0.35);
    float swirl = ang + r * (1.2 + uBossMode * 0.9) - uTime * (0.14 + uBossMode * 0.16);
    vec2 uv = vec2(cos(swirl), sin(swirl)) * (1.4 + r * 0.7) + vec2(uTime * 0.04, -uTime * 0.03);
    float n1 = fbm(uv * 1.8);
    float n2 = fbm(uv * 3.5 + vec2(n1 * 2.0, -uTime * 0.08));

    vec3 deepAbyss = vec3(0.015, 0.038, 0.042);
    vec3 jadeMist = vec3(0.05, 0.28, 0.25);
    vec3 goldVein = vec3(0.88, 0.64, 0.19);
    vec3 crimsonRift = vec3(0.65, 0.09, 0.14);

    vec3 voidCol = mix(deepAbyss, jadeMist, smoothstep(0.28, 0.78, n1));
    float vein = smoothstep(0.66, 0.76, n2) * smoothstep(0.86, 0.74, n2);
    voidCol += mix(goldVein, crimsonRift, uBossMode * 0.45) * vein * 1.9;

    // Celestial ritual rings in the sky
    float ringCoord = length(vec2(dir.x, dir.y - 0.28));
    float ring1 = smoothstep(0.018, 0.0, abs(ringCoord - 0.52));
    float ring2 = smoothstep(0.012, 0.0, abs(ringCoord - 0.74));
    float ticks = smoothstep(0.88, 0.98, cos(atan(dir.y - 0.28, dir.x) * 13.0 + uTime * 0.3));
    float skyDial = (ring1 + ring2 * 0.6) * (0.35 + ticks * 1.2) * smoothstep(-0.2, 0.3, -dir.z + uBossMode);
    voidCol += vec3(0.95, 0.72, 0.25) * skyDial * (0.35 + uBossMode * 0.9);

    // Distant cold pinpoint stars
    vec2 starUv = vec2(ang * 26.0, elev * 26.0);
    vec2 starCell = floor(starUv);
    vec2 starLocal = fract(starUv) - 0.5;
    float s = hash(starCell);
    if (s > 0.955) {
      float starDist = length(starLocal);
      float dotMask = smoothstep(0.14, 0.02, starDist);
      float twinkle = 0.55 + 0.45 * sin(uTime * 3.2 + s * 200.0);
      voidCol += vec3(0.82, 0.98, 0.92) * dotMask * twinkle * 1.35;
    }

    col = mix(col, voidCol, eldritch);
  }

  fragColor = vec4(col, 1.0);
}
`;

export const PARTICLE_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec3 aCenter;
layout(location = 2) in float aSize;
layout(location = 3) in vec4 aColor;
layout(location = 4) in float aShape; // 0 = soft spark, 1 = ring, 2 = diamond/shard

uniform mat4 uViewProj;
uniform vec3 uCamRight;
uniform vec3 uCamUp;

out vec2 vUv;
out vec4 vColor;
out float vShape;

void main() {
  vec3 worldPos = aCenter + (uCamRight * aCorner.x + uCamUp * aCorner.y) * aSize;
  vUv = aCorner * 0.5 + 0.5;
  vColor = aColor;
  vShape = aShape;
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
`;

export const PARTICLE_FS = `#version 300 es
precision highp float;

in vec2 vUv;
in vec4 vColor;
in float vShape;

out vec4 fragColor;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float mask = 0.0;
  if (vShape < 0.5) {
    // Glowing spark / ember
    mask = exp(-r * r * 4.5) * smoothstep(1.0, 0.15, r);
  } else if (vShape < 1.5) {
    // Shockwave ring
    mask = smoothstep(0.18, 0.0, abs(r - 0.72)) * smoothstep(1.0, 0.85, r);
  } else {
    // Sharp shard / rune diamond
    float d = abs(p.x) + abs(p.y);
    mask = smoothstep(0.95, 0.45, d);
  }
  float a = mask * vColor.a;
  if (a < 0.01) discard;
  fragColor = vec4(vColor.rgb * (0.85 + mask * 0.9), a);
}
`;

export const BLOOM_EXTRACT_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform float uThreshold;
out vec4 fragColor;

void main() {
  vec3 c = texture(uScene, vUv).rgb;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float knee = 0.35;
  float soft = lum - uThreshold + knee;
  soft = clamp(soft, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 0.0001);
  float contrib = max(soft, lum - uThreshold) / max(lum, 0.0001);
  fragColor = vec4(c * max(contrib, 0.0), 1.0);
}
`;

export const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDirection;
out vec4 fragColor;

void main() {
  vec2 texel = uDirection / vec2(textureSize(uTex, 0));
  vec3 sum = texture(uTex, vUv).rgb * 0.227027;
  sum += texture(uTex, vUv + texel * 1.384615).rgb * 0.316216;
  sum += texture(uTex, vUv - texel * 1.384615).rgb * 0.316216;
  sum += texture(uTex, vUv + texel * 3.230769).rgb * 0.070270;
  sum += texture(uTex, vUv - texel * 3.230769).rgb * 0.070270;
  fragColor = vec4(sum, 1.0);
}
`;

export const COMPOSITE_FS = `#version 300 es
precision highp float;

in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uBloom1;
uniform sampler2D uBloom2;
uniform float uTime;
uniform float uInsight;
uniform float uChromatic;
uniform float uHitFlash;
uniform float uDamageFlash;
uniform float uTimeSlow;
uniform float uComboGlow;
uniform float uBloomStrength;

out vec4 fragColor;

vec3 acesFilm(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 centered = vUv - 0.5;
  float dist = length(centered);

  // Subtle peripheral non-Euclidean breathing warp at high Insight
  vec2 uv = vUv;
  if (uInsight > 0.25) {
    float warpAmt = (uInsight - 0.25) * 0.011 * smoothstep(0.18, 0.72, dist);
    uv.x += sin(vUv.y * 12.0 + uTime * 2.2) * warpAmt;
    uv.y += cos(vUv.x * 10.0 - uTime * 1.7) * warpAmt;
  }

  // Chromatic aberration (ramps with Insight, impacts & damage)
  float ca = (0.0009 + uChromatic * 0.012 + uInsight * 0.0022) * dist;
  vec2 dir = dist > 0.0001 ? centered / dist : vec2(0.0);
  vec3 col;
  col.r = texture(uScene, clamp(uv + dir * ca, 0.001, 0.999)).r;
  col.g = texture(uScene, clamp(uv, 0.001, 0.999)).g;
  col.b = texture(uScene, clamp(uv - dir * ca, 0.001, 0.999)).b;

  // Multi-scale HDR Bloom
  vec3 bloom = texture(uBloom1, uv).rgb * 0.55 + texture(uBloom2, uv).rgb * 0.75;
  col += bloom * uBloomStrength;

  // Time-slow (Chronostasis eye relic) cool teal tint
  if (uTimeSlow > 0.01) {
    float lum = dot(col, vec3(0.3, 0.59, 0.11));
    col = mix(col, vec3(lum * 0.65, lum * 1.15, lum * 1.12), uTimeSlow * 0.52);
  }

  // Filmic ACES Tone Mapping + Exposure
  col *= 1.06;
  col = acesFilm(col);

  // Subtle Split-Tone Color Grading (warm tungsten corp -> eldritch jade/gold)
  vec3 shadowShift = mix(vec3(0.96, 0.98, 1.02), vec3(0.84, 1.04, 1.02), uInsight);
  vec3 hiShift = mix(vec3(1.03, 0.99, 0.94), vec3(1.05, 0.97, 0.84), uInsight);
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col *= mix(shadowShift, hiShift, smoothstep(0.15, 0.85, luma));

  // Gamma 2.2
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));

  // Edge Golden Combo Pulse
  if (uComboGlow > 0.01) {
    float edge = smoothstep(0.38, 0.82, dist);
    col += vec3(0.95, 0.72, 0.22) * edge * uComboGlow * 0.24;
  }

  // Hit / Perfect Flash & Damage Flash
  col += vec3(0.95, 0.86, 0.58) * uHitFlash * 0.34;
  if (uDamageFlash > 0.01) {
    float edge = smoothstep(0.22, 0.78, dist);
    col = mix(col, vec3(0.85, 0.10, 0.14), uDamageFlash * (0.25 + edge * 0.55));
  }

  // Cinematic Vignette (deepens with Insight)
  float vig = smoothstep(0.92, 0.28 - uInsight * 0.06, dist);
  col *= mix(0.42 - uInsight * 0.12, 1.0, vig);

  // Subtle analog scanlines & fine film grain
  float scan = 1.0 - (0.018 + uInsight * 0.025) * (0.5 + 0.5 * sin(gl_FragCoord.y * 1.8));
  float grain = (hash(vUv * 913.7 + fract(uTime * 17.3)) - 0.5) * (0.024 + uInsight * 0.028);
  col = col * scan + grain;

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
