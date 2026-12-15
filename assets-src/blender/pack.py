"""Package Killpot GLBs and validate gameplay nodes, triangle limits and UVs.
Usage: python3 assets-src/blender/pack.py [map_arena|gun|gun_fp|gun_gold|gun_fp_gold ...]
Process: compress Blender sources with meshopt, validate, then replace runtime files.
"""
import json
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

SRC = Path(__file__).resolve().parent
DST = SRC.parents[1]/'client/public/models'
DST.mkdir(exist_ok=True,parents=True)


def pack(name):
    with tempfile.TemporaryDirectory() as tmp:
        result = Path(tmp)/f'{name}.glb'
        subprocess.run(['gltf-transform','optimize',SRC/result.name,result,
                        '--compress','meshopt','--simplify','false','--join','false',
                        '--flatten','false','--palette','false','--prune-attributes','false',
                        '--prune','false'],check=True)
        raw = result.read_bytes()
        data = json.loads(raw[20:20+struct.unpack_from('<I',raw,12)[0]])
        primitives = [p for m in data['meshes'] for p in m['primitives']]
        tris = sum(data['accessors'][p['indices']]['count']//3 for p in primitives)
        assert 'EXT_meshopt_compression' in data['extensionsUsed']
        if name=='map_arena':
            assert all('TEXCOORD_1' in p['attributes'] for p in primitives)
            assert tris < 100000 and len(raw)<6000000
            for p in primitives:
                uv=data['accessors'][p['attributes']['TEXCOORD_1']]
                assert uv['type']=='VEC2' and uv['count']==data['accessors'][p['attributes']['POSITION']]['count']
        else:
            assert {'muzzle','readout'} <= {n.get('name') for n in data['nodes']}
            assert tris <= (12000 if '_fp' in name else 5000) and len(raw)<1000000
        print(name,tris,'triangles',len(primitives),'batches',len(raw),'bytes')
        (DST/result.name).write_bytes(raw)


for asset in sys.argv[1:] or ['map_arena','gun','gun_fp','gun_gold','gun_fp_gold']:
    pack(asset)
