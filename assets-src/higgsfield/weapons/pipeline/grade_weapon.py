# Arma: panel blanco satinado, partes oscuras a grafito metálico, acento rojo que brilla suave.
import sys, json, numpy as np
from PIL import Image
from scipy import ndimage
d=sys.argv[1]; S=2048
j=json.load(open(f"{d}/w.gltf")); m=j["materials"][0]; pbr=m["pbrMetallicRoughness"]
uri=lambda ti: j["images"][j["textures"][ti]["source"]]["uri"]
bf=uri(pbr["baseColorTexture"]["index"]); nf=uri(m["normalTexture"]["index"]); mf=uri(pbr["metallicRoughnessTexture"]["index"])
a=np.asarray(Image.open(f"{d}/{bf}").convert("RGB").resize((S,S),Image.LANCZOS)).astype(np.float32)/255
L=a.mean(-1); sat=a.max(-1)-a.min(-1)
red=(a[...,0]>0.45)&(a[...,0]-a[...,1]>0.18)&(a[...,0]-a[...,2]>0.15)
white=np.clip((L-0.50)/0.12,0,1)*(sat<0.15)          # paneles blancos
dark=1-white
graph=np.clip(L*0.55,0.05,0.40)[...,None]*np.array([0.93,0.97,1.03])   # grafito frío
wcol=np.clip(a*0.97,0,1)*np.array([1.0,0.985,0.95])                     # blanco hueso
out=wcol*white[...,None]+graph*dark[...,None]
out=np.where(red[...,None],np.clip(a*np.array([1.05,0.6,0.55]),0,1),out)
Image.fromarray((np.clip(out,0,1)*255).astype(np.uint8)).save(f"{d}/base_g.png")
mr=np.asarray(Image.open(f"{d}/{mf}").convert("RGB").resize((S,S),Image.LANCZOS)).astype(np.float32)/255
rough=white*0.50+dark*0.32; metal=white*0.05+dark*0.85
rough=np.where(red,0.3,rough); metal=np.where(red,0.9,metal)
rough=np.clip(rough+(mr[...,1]-mr[...,1].mean())*0.4,0.18,0.9)
Image.fromarray((np.dstack([np.zeros_like(L),rough,metal])*255).astype(np.uint8)).save(f"{d}/mr_g.png")
Image.open(f"{d}/{nf}").resize((S,S),Image.LANCZOS).save(f"{d}/n_g.png")
glow=ndimage.binary_opening(red&(a[...,0]>0.55),iterations=1)
em=np.zeros_like(a); em[glow]=(1.0,0.12,0.06); em=ndimage.gaussian_filter(em,(1,1,0))
Image.fromarray((np.clip(em*1.5,0,1)*255).astype(np.uint8)).save(f"{d}/em_g.png")
ren={bf:"base_g.png",nf:"n_g.png",mf:"mr_g.png"}
for im in j["images"]: im["uri"]=ren.get(im["uri"],im["uri"])
j["images"].append({"uri":"em_g.png","mimeType":"image/png"}); t={"source":len(j["images"])-1}
if "sampler" in j["textures"][0]: t["sampler"]=j["textures"][0]["sampler"]
j["textures"].append(t); m["emissiveTexture"]={"index":len(j["textures"])-1}; m["emissiveFactor"]=[1,1,1]
m.setdefault("extensions",{})["KHR_materials_emissive_strength"]={"emissiveStrength":2.0}
eu=j.setdefault("extensionsUsed",[]); "KHR_materials_emissive_strength" in eu or eu.append("KHR_materials_emissive_strength")
pbr["metallicFactor"]=1.0; pbr["roughnessFactor"]=1.0
json.dump(j,open(f"{d}/w_g.gltf","w")); print("blanco %.0f%%  rojo px %d  brillo px %d"%(white.mean()*100,red.sum(),glow.sum()))
